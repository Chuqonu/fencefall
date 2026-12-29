import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, prepare, triggerOverdrive, setManualAim } from '../src/engine.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { getFrontierMarkers, readSluice, readSluiceSplash, GATE_XS } from '../src/data/frontier-restart-signals.js';
import { STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { spawnEnemy, updateMovement, applyKnockback } from '../src/systems/movement.js';
import { applyStatus } from '../src/systems/status.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { finishFrontierEncounter, getFrontierCue, getTrialFeats, updateFrontier } from '../src/systems/frontier.js';
import { SLUICE_WAVES } from '../src/systems/frontier-sluice.js';
import { updateWaves } from '../src/systems/waves.js';

const zone = s => s.systems.frontier;
const mine = s => zone(s).mine;
function tick(s, n = 1) {
  while (n-- > 0) {
    s.time += STEP;
    updateFrontier(s, STEP, applyWallDamage, addProjectile, damageEnemy);
  }
}
function wave(s, number) {
  s.time = getStagePhases(s.stageNumber)[number - 1].from + 2;
  s.enemies.length = s.director.queue.length = 0;
  s.director.nextWave = number - 1;
  s.wave.current = number;
  updateWaves(s, STEP);
  s.enemies.length = 0;
  tick(s);
}
function fresh(stage = 321, trial = false) {
  const p = createProfile();
  p.campaign.highestCleared = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile: p, stage, trial, seed: 42, runId: 'river-' + stage });
  wave(s, 2);
  assert.equal(s.trial, trial);
  return s;
}
function addEnemy(s, x, kind = 'walker', y = 140) {
  const e = spawnEnemy(s, kind, { x, y, waveNum: s.wave.current, hp: 1e7, exactStats: true });
  Object.assign(e, { everHit: true, driftAmp: 0, driftAnchor: x });
  return e;
}
function hold(s) {
  const right = mine(s).side === 1;
  setManualAim(s, true, right ? 360 : 0, 50);
}
function resume(s) {
  const result = validateRun(exportRun(s));
  assert.ok(result.ok, result.reason);
  const restored = prepare(result.value);
  assert.ok(restored.paused);
  assert.deepEqual(zone(restored), zone(s));
  assert.deepEqual(getFrontierCue(restored, 'zh'), getFrontierCue(s, 'zh'));
  assert.deepEqual(getFrontierMarkers(restored), getFrontierMarkers(s));
  restored.paused = false;
  return restored;
}
function invalid(s, change) {
  const data = exportRun(s);
  change(zone(data), data);
  assert.equal(validateRun(data).ok, false);
}

test('a free-floating mine has its own position, steering inertia and one bank of electric hits', () => {
  let s = fresh();
  const info = readSluice(s);
  assert.equal(info.gateX, GATE_XS[1]);
  assert.equal(mine(s).prevY, 70);
  assert.deepEqual(getFrontierMarkers(s).map(m => m.kind), ['target', 'objective']);
  assert.deepEqual(getFrontierMarkers({ ...s, endless: true }), []);
  assert.equal(readSluice({ ...s, endless: true }), null);
  addEnemy(s, 50);
  addEnemy(s, 300);
  const start = mine(s).x;
  tick(s, 60);
  assert.ok(mine(s).x < start);
  hold(s);
  tick(s);
  assert.ok(mine(s).x < mine(s).prevX);
  tick(s, 100);
  assert.ok(mine(s).x > start);
  s = resume(s);
  hold(s);
  tick(s, 284);
  assert.equal(mine(s), null);
  assert.equal(zone(s).interrupts, 1);
  assert.equal(zone(s).steered, 1);
  assert.equal(zone(s).shocks, 1);
  assert.equal(zone(s).flow, 0);
  assert.equal(s.enemies[0].hp, 1e7);
  assert.ok(s.enemies[1].hp < 1e7);
  assert.deepEqual(readSluiceSplash(s).points, [{ x: 300, y: 140 }]);
  assert.equal(readSluiceSplash({ ...s, endless: true }), null);
  s = resume(s);
  tick(s, 120);
  assert.equal(readSluiceSplash(s), null);
  assert.equal(zone(s).shocks, 1);
});

test('off-bank fire and damage over time cannot steer, sustained direct hits can', () => {
  const s = fresh();
  const left = addEnemy(s, 50);
  const right = addEnemy(s, 300);
  const shot = (e, isDot = false) => damageEnemy(s, e, 100, {
    skillId: 'gun', damageType: 'electric', isDot, noCrit: true, allowProcs: false,
  });
  shot(left);
  shot(right, true);
  assert.equal(mine(s).pumpUntil, 0);
  for (let i = 0; i < 20; ++i) {
    shot(right);
    tick(s, 22);
  }
  assert.equal(zone(s).interrupts, 1);
  assert.equal(zone(s).steered, 0);
  assert.equal(zone(s).volleys, 0);
});

test('missed mine launches one real volley. Locking at the literal last step cannot teleport the mine', () => {
  const s = fresh();
  setManualAim(s, true, 0, 160);
  tick(s, 430);
  assert.ok(mine(s).x < 100);
  s.overdrive.charge = s.overdrive.maxCharge;
  assert.ok(triggerOverdrive(s).ok);
  tick(s);
  assert.ok(mine(s).locked);
  tick(s, 8);
  assert.equal(zone(s).volleys, 1);
  assert.equal(s.projectiles.filter(p => p.owner === 'enemy').length, 3);
  assert.equal(zone(s).shocks, 0);
  assert.equal(readSluiceSplash(s).ok, false);
  resume(s);
  tick(s, 240);
  assert.equal(zone(s).volleys, 1);
});

test('flow turns walking ground units within their travel budget, while air, stun and knockback keep real positions', () => {
  const s = fresh();
  hold(s);
  tick(s, 120);
  const ground = addEnemy(s, 170);
  const air = addEnemy(s, 170, 'crow');
  const buried = addEnemy(s, 170, 'burrower', 30);
  const boss = addEnemy(s, 170, 'boss_abyssal');
  for (let i = 0; i < 60; i++) updateMovement(s, STEP);
  assert.ok(ground.x > 174);
  assert.ok(Math.abs(ground.strideDistance - ground.speed) < 1e-5);
  assert.ok(ground.facingX > .4);
  assert.ok(ground.prevX < ground.x && ground.prevY < ground.y);
  assert.equal(air.x, 170);
  assert.equal(buried.x, 170);
  assert.equal(boss.x, 170);
  assert.ok(applyKnockback(ground, 30));
  applyStatus(s, ground, { type: 'freeze', duration: 1, skillId: 'gun' });
  const before = [ground.x, ground.y, ground.facingX, ground.strideDistance];
  updateMovement(s, STEP);
  assert.deepEqual([ground.x, ground.y, ground.facingX, ground.strideDistance], before);
  for (const blocking of [{ paused: true }, { hiddenPaused: true }, { phase: 'draft' }]) {
    const old = structuredClone(zone(s));
    updateFrontier({ ...s, ...blocking }, 1, applyWallDamage, addProjectile, damageEnemy);
    assert.deepEqual(zone(s), old);
  }
});

test('the trial telegraphs every other backwash. A steady rudder catches all six and earns both feats', () => {
  let s = fresh(330, true);
  for (let i = 0; i < SLUICE_WAVES.length; ++i) {
    if (i) wave(s, SLUICE_WAVES[i]);
    hold(s);
    const m = mine(s);
    assert.equal(!!m.reverseAt, i % 2 === 1);
    if (m.reverseAt) {
      tick(s, Math.floor((m.reverseAt - s.time - .15) / STEP));
      assert.ok(readSluice(s).reversing > 0);
      assert.equal(readSluice(s).surge, false);
      assert.equal(getFrontierCue(s, 'en').tone, 'danger');
      s = resume(s);
      hold(s);
      tick(s, 40);
      assert.ok(zone(s).flow * m.side < 0);
      assert.equal(readSluice(s).surge, true);
    }
    tick(s, Math.ceil((mine(s).until - s.time) / STEP) + 2);
    assert.equal(zone(s).interrupts, i + 1);
    assert.equal(zone(s).steered, i + 1);
  }
  wave(s, 20);
  s.phase = 'victory';
  assert.equal(zone(s).backwashes, 3);
  assert.ok(getTrialFeats(s).every(goal => goal.achieved));
});

test('valid saves retain the exact mine state and reject fake trajectory, steering, surge and review counters', () => {
  const s = fresh(330, true);
  hold(s);
  tick(s, 45);
  resume(s);
  for (const patch of [
    { side: -mine(s).side }, { id: 'other' }, { x: 400 }, { prevX: -3 }, { held: 4 }, { input: -2 },
    { y: 210 }, { radius: 8 }, { reverseAt: s.time }, { until: s.time }, { locked: true },
  ]) invalid(s, f => Object.assign(f.mine, patch));
  for (const patch of [{ flow: 3 }, { launched: 3 }, { steered: 1 }, { shocks: 5 },
    { backwashes: 4 }, { mine: null }, { splash: { ok: true } }]) invalid(s, f => Object.assign(f, patch));
});

test('last mine never grants credit before a surge or after wall loss, even on a simultaneous kill', () => {
  const s = fresh(330, true);
  for (let i = 1; i < SLUICE_WAVES.length; ++i) {
    hold(s);
    tick(s, 460);
    wave(s, SLUICE_WAVES[i]);
  }
  hold(s);
  tick(s, 185);
  assert.equal(zone(s).interrupts, 5);
  s.wave.current = zone(s).wave = 20;
  s.director.done = true;
  s.director.queue.length = 0;
  finishFrontierEncounter(s);
  assert.equal(zone(s).interrupts, 5);
  tick(s, 220);
  s.fence.hp = 0;
  finishFrontierEncounter(s);
  assert.equal(zone(s).interrupts, 5);
  s.fence.hp = 1;
  finishFrontierEncounter(s);
  finishFrontierEncounter(s);
  assert.equal(zone(s).interrupts, 6);
});

test('catching a mine floods both banks for four seconds, with entry protection and no second launch', () => {
  let s = fresh(324);
  hold(s);
  addEnemy(s, 50, 'burrower', 95);
  addEnemy(s, 310, 'burrower', 100);
  addEnemy(s, 100, 'burrower', 6);
  tick(s, 440);
  assert.equal(zone(s).flushed, 2);
  assert.ok(s.enemies[2].burrowed);
  assert.ok(!s.enemies[0].burrowed && !s.enemies[1].burrowed);
  s = resume(s);
  s.enemies[2].y = 32;
  tick(s, 120);
  assert.equal(zone(s).flushed, 3);
  assert.ok(!s.enemies[2].burrowed);
  tick(s, 121);
  const late = addEnemy(s, 156, 'burrower', 95);
  tick(s, 60);
  assert.ok(late.burrowed);
  assert.equal(zone(s).flushed, 3);
  resume(s);
  invalid(s, f => { f.flushUntil = s.time + 4.01; });
});
