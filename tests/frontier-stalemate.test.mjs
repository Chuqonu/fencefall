import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun, exportRun, prepare, advance, takeEvents } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { applyKnockback, pullEnemyToward, spawnEnemy, updateMovement } from '../src/systems/movement.js';
import { isIncapacitated, applyStatus } from '../src/systems/status.js';
import { STEP, ARENA } from '../src/shared.js';

test('knockback and vortex cannot bury an in-bounds target or advance a new spawn', () => {
  const s = startRun({ stage: 23, seed: 22942 });
  const e = spawnEnemy(s, 'bandage', { y: 380, _spawnedInWave: true });
  for (let i = 0; i < 20; i++) {
    applyKnockback(e, 32);
    pullEnemyToward(e, e.x, -100, 1000, STEP);
    assert.ok(e.y >= 8);
  }
  assert.equal(e.y, 8);
  const fresh = spawnEnemy(s, 'walker', { _spawnedInWave: true });
  applyKnockback(fresh, 200);
  pullEnemyToward(fresh, fresh.x, -100, 1000, STEP);
  assert.equal(fresh.y, ARENA.spawnY);
});

test('continuous spawn control freezes in place, defers repeated locks through entry, resumes them on the field', () => {
  const s = startRun({ stage: 23, seed: 22942 });
  const e = spawnEnemy(s, 'walker', { y: -4, _spawnedInWave: true });
  for (let i = 0; i < 120; i++) {
    applyStatus(s, e, { type: 'freeze', duration: 1 });
    applyKnockback(e, 200);
    updateMovement(s, STEP);
    assert.equal(e.y, -4);
    assert.equal(e.strideDistance, 0);
  }
  updateMovement(s, STEP);
  assert.ok(e.y > -4 && e.y < 0);
  assert.ok(e.entryControls.freeze);
  const saved = validateRun(exportRun(s));
  assert.equal(saved.ok, true, saved.reason);
  const loaded = prepare(saved.value);
  loaded.paused = false;
  const mob = loaded.enemies[0];
  for (let i = 0; i < 60 && mob.y < 0; ++i) {
    applyStatus(loaded, mob, { type: 'paralyze', duration: 1.5 });
    applyKnockback(mob, 40);
    updateMovement(loaded, STEP);
  }
  assert.ok(mob.y >= 0);
  assert.ok(isIncapacitated(mob));
  assert.ok(mob.statuses.freeze && mob.statuses.paralyze);
  assert.equal(mob.entryControls, undefined);
  const position = mob.y;
  updateMovement(loaded, STEP);
  assert.equal(mob.y, position);
});

test('campaign recovery is limited to prolonged final holds, never ongoing waves or endless', () => {
  for (const phase of ['early', 'final', 'extended', 'endless']) {
    const s = startRun({ stage: 23, seed: 22942 });
    const e = spawnEnemy(s, 'bandage', { isElite: true, eliteModifiers: ['regenerating'], y: 140 });
    const ally = spawnEnemy(s, 'walker', { y: 140, x: e.x });
    s.wave.current = phase === 'early' ? 15 : 20;
    s.wave.time = phase === 'final' ? 20 : 50;
    s.director.done = phase !== 'early';
    s.endless = phase === 'endless';
    e.hp = ally.hp = 80;
    updateMovement(s, STEP);
    assert.equal(e.hp > 80, phase !== 'extended');
    assert.equal(ally.hp > 80, phase !== 'extended');
  }
});

test('V14 stage 23 synthetic late save recovers an off-field regenerating medic without granting a free kill', () => {
  const s = startRun({ stage: 23, seed: 22942, runId: 'legacy-medic' });
  s.time = 240;
  s.tick = s.time * 60;
  s.wave = { ...s.wave, current: 20, total: 20, cleared: 19, done: true, time: 121.7 };
  s.director = { nextWave: 20, queue: [], done: true };
  s.nextDraftXp = 1186;
  s.kills = 376;
  s.metaStats.baseAtk = 837;
  s.profileSnapshot.skills.gun = s.metaStats.skillLevels.gun = 8;
  s.upgrades = { gun_volley: 2, gun_burst: 2, gun_dmg_amp: 2 };
  const e = spawnEnemy(s, 'bandage', { x: 198, y: -4, hp: 26991, isElite: true,
    eliteModifiers: ['regenerating'], everHit: true, _spawnedInWave: true });
  e.hp = 20051;
  e.summonsSpawned = 9; // Exhaust the summon budget to isolate the final medic.
  delete e.entryHold;
  applyStatus(s, e, { type: 'paralyze', duration: 1 });
  const checkpoint = validateRun(exportRun(s));
  assert.ok(checkpoint.ok, checkpoint.reason);
  const loaded = prepare(checkpoint.value);
  loaded.paused = false;
  advance(loaded, STEP);
  assert.equal(loaded.enemies.length, 1);
  assert.equal(loaded.enemies[0].y, 8);
  assert.equal(loaded.enemies[0].hp, 20051);
  for (let i = 0; i < 600 && loaded.phase === 'playing'; ++i) {
    advance(loaded, .1);
    takeEvents(loaded);
  }
  assert.equal(loaded.phase, 'victory');
  assert.equal(loaded.kills, 377);
  assert.ok(loaded.skillDamage.gun >= 20051);
});

test('medical auras use the strongest source, even in a packed lane with 45 medics', () => {
  for (const reverse of [false, true]) {
    const s = startRun({ stage: 208, seed: 42 });
    const spawn = (kind) => {
      const e = spawnEnemy(s, kind, { x: 180, y: 140, hp: 1000, exactStats: true });
      e.speed = 0;
      e.hp = 500;
      return e;
    };
    const ally = spawn('walker');
    const medics = Array.from({ length: 45 }, () => spawn('bandage'));
    const healthy = medics.pop();
    for (const m of medics) applyStatus(s, m, { type: 'burn', dps: 1, duration: 4 });
    if (reverse) s.enemies.reverse();
    updateMovement(s, 1);
    assert.equal(ally.hp, 525);
    assert.equal(healthy.hp, 536.25, 'self regen and one adjacent reduced aura');
    assert.equal(medics[0].hp, 532.5, 'reduced self regen plus one healthy aura');
    applyStatus(s, healthy, { type: 'freeze', duration: 1 });
    updateMovement(s, 1);
    assert.equal(ally.hp, 531.25, 'burning aura only');
    for (const m of medics) m.y += 120;
    updateMovement(s, 1);
    assert.equal(ally.hp, 531.25);
  }
});
