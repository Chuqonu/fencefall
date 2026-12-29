import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun, exportRun, prepare } from '../src/engine.js';
import { STEP, ARENA } from '../src/shared.js';
import { getStageSpec, getStagePhases } from '../src/data/expeditions.js';
import { addProjectile, updateCombat } from '../src/systems/combat.js';
import { updateWaves } from '../src/systems/waves.js';
import { validateRun } from '../src/storage.js';
import {
  spawnEnemy, updateMovement, applyKnockback, pullEnemyToward, teleportEnemyToSpawn,
} from '../src/systems/movement.js';

function setup(stage = 204) {
  const s = startRun({ stage, seed: 20261229, runId: 'formation-' + stage });
  const wave = 8;
  s.director.nextWave = wave - 1;
  s.time = getStagePhases(stage)[wave - 1].from;
  updateWaves(s, STEP);
  s.enemies.length = 0;
  return s;
}

function walker(s, x, extra = {}) {
  return spawnEnemy(s, 'walker', { x, y: 0, speed: 48, waveNum: 8,
    _spawnedInWave: true, everHit: true, ...extra });
}

function move(s, steps) {
  for (let i = 0; i < steps; i++) {
    s.time += STEP;
    updateMovement(s, STEP);
  }
}

test('flight and ground formations reach meaningful firing lines without collapsing the squad', () => {
  for (const stage of [201, 202, 203, 204, 206]) {
    const s = setup(stage);
    const info = getStageSpec(stage).frontier;
    assert.ok(info.formationHint.zh && info.formationHint.zh.length <= 18);
    assert.ok(info.formationHint.en && info.formationHint.en.length <= 42);
    const left = walker(s, 70);
    const pair = walker(s, 96);
    const right = walker(s, 290);
    const initialSpread = right.x - left.x;
    move(s, 500);
    assert.ok(Math.abs(left.x - pair.x) > 16, info.formation);
    if (info.formation === 'cross') {
      assert.ok(left.x > 200 && right.x < 160);
    } else if (info.formation === 'pincer') {
      assert.ok(right.x > left.x && right.x - left.x < initialSpread / 2);
    } else if (info.formation === 'sweep') {
      assert.ok(left.x > 140 && right.x > 290);
    } else {
      assert.ok(left.x > 110 && right.x < 250);
    }
    for (const e of [left, pair, right]) {
      assert.ok(e.march.through === e.march.endY);
      assert.ok(e.strideDistance >= 390 && e.strideDistance <= 410, 'speed follows path length');
      assert.ok(Math.abs(e.facingX) <= 1);
    }
  }
});

test('a frozen crossing holds facing, route, pose and world position through a validated reload', () => {
  const s = setup();
  const e = walker(s, 70);
  move(s, 180);
  assert.ok(e.facingX > .22);
  e.statuses.freeze = { remaining: 1.5, bossElapsed: 0, skillId: 'dry_ice', shatterPctHp: 0 };
  const pose = u => [u.x, u.y, u.facingX, u.strideDistance, u.march.through];
  const held = pose(e);
  move(s, 15);
  assert.equal(e.prevFacingX, e.facingX);
  assert.deepEqual(pose(e), held);
  const saved = validateRun(exportRun(s));
  assert.ok(saved.ok, saved.reason);
  const loaded = prepare(saved.value);
  const copy = loaded.enemies[0];
  assert.deepEqual(pose(copy), held);
  loaded.paused = false;
  delete e.statuses.freeze;
  delete copy.statuses.freeze;
  move(s, 120);
  move(loaded, 120);
  assert.deepEqual(pose(copy), pose(e));
});

test('forced displacement never replays a bend, and movement eases straight at the fence', () => {
  const s = setup();
  const e = walker(s, 70);
  move(s, 240);
  const progress = e.march.through;
  const step = e.strideDistance;
  const facing = e.facingX;
  applyKnockback(e, 110);
  pullEnemyToward(e, 140, 48, 600, STEP);
  teleportEnemyToSpawn(s, e);
  assert.equal(e.strideDistance, step);
  assert.equal(e.facingX, facing);
  const anchor = e.driftAnchor;
  move(s, 80);
  assert.equal(e.driftAnchor, anchor);
  assert.equal(e.march.through, progress);
  s.hiddenPaused = true;
  const still = [e.x, e.y, e.strideDistance, e.facingX];
  move(s, 60);
  assert.deepEqual([e.x, e.y, e.strideDistance, e.facingX], still);
  s.hiddenPaused = false;
  for (let i = 0; i < 720; ++i) {
    const x = e.x;
    const y = e.y;
    move(s, 1);
    assert.ok(Math.abs(e.x - x) <= 1.1);
    assert.ok(Math.abs(e.y - y) <= 1.35);
    assert.ok(e.x >= ARENA.enemyMinX && e.x <= ARENA.enemyMaxX);
  }
  assert.ok(e.attacking);
  assert.ok(Math.abs(e.facingX) < .0001);
});

test('formation turns exclude old stages, endless, bosses, captains, burrowers and early waves', () => {
  const s = setup();
  const options = [
    { waveNum: 5 }, { waveNum: 7 }, { isElite: true }, { isBoss: true },
    { _spawnedInWave: false },
  ];
  for (const opt of options) assert.equal(walker(s, 64, opt).march, undefined);
  assert.equal(spawnEnemy(s, 'burrower', { _spawnedInWave: true, waveNum: 8 }).march, undefined);
  s.endless = true;
  assert.equal(walker(s, 70).march, undefined);
  assert.equal(walker(setup(200), 70).march, undefined);
});

test('imported movement data has bounded progress, shift and facing', () => {
  const s = setup();
  walker(s, 70);
  for (const change of [
    e => { e.facingX = 1.1; },
    e => { e.prevFacingX = -1.1; },
    e => { e.march.endY = 1; },
    e => { e.march.through = -3; },
    e => { e.march.shift = -1400; },
  ]) {
    const data = exportRun(s);
    assert.ok(validateRun(data).ok);
    change(data.enemies[0]);
    assert.equal(validateRun(data).ok, false);
  }
});


test('the real bullet collision volume follows both airborne and ground crossings at 3x', () => {
  for (const kind of ['walker', 'crow']) {
    const s = setup();
    s.speed = 3;
    const e = spawnEnemy(s, kind, { x: 70, y: 0, speed: 48, waveNum: 8,
      hp: 50000, exactStats: true, _spawnedInWave: true, everHit: true });
    move(s, 360);
    assert.ok(e.x > 165);
    const shoot = (x) => addProjectile(s, {
      kind: 'gun_bullet', owner: 'player', skillId: 'gun', sourceId: 'gun',
      x, y: e.y + 8, vx: 0, vy: -300, speed: 300, angle: -Math.PI / 2,
      radius: 4, damageType: 'physical', element: 'physical', isBallistic: true,
      hitsAir: true, coeff: 1, inRunTotalMult: 1, pierceLeft: 0, bouncesLeft: 0,
      hitIds: [], life: 1,
    });
    shoot(70);
    updateCombat(s, STEP);
    assert.equal(e.hp, e.maxHp);
    shoot(e.x);
    updateCombat(s, STEP);
    assert.ok(e.hp < e.maxHp);
  }
});
