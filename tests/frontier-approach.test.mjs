import { TOTAL_STAGES } from '../src/shared.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, exportRun } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { beginFrontierWave } from '../src/systems/frontier.js';
import { getStageSpec, getStagePhases } from '../src/data/expeditions.js';
import { updateWaves } from '../src/systems/waves.js';
import { applyKnockback, spawnEnemy, updateMovement } from '../src/systems/movement.js';
import { STEP, ARENA } from '../src/shared.js';

function approach(stage, difficulty) {
  const state = createRun({ stage, seed: 21, difficulty });
  const last = getStagePhases(stage).at(-1);
  state.director.nextWave = 19;
  state.wave.current = 19;
  state.systems.waves = { waveStartedAt: last.from - 4, timeShift: 0, bossWarned: false };
  state.time = last.from - 1.5;
  if (stage > 200) beginFrontierWave(state, getStageSpec(stage), getStagePhases(stage)[18]);
  updateWaves(state, STEP);
  return state;
}

test('a single off-field approach hands its actual lane, speed and stride to a live boss after reload', () => {
  for (const stage of [5, 28, 100, ...Array.from({ length: TOTAL_STAGES / 10 - 19 }, (_, i) => 200 + i * 10)]) {
    for (const difficulty of ['normal', 'nightmare']) {
      let state = approach(stage, difficulty);
      const a = state.systems.waves.approach;
      assert.equal(state.events.filter(e => e.type === 'boss_warning').length, 1);
      assert.equal(a.spawnAt - a.at, 2);
      assert.equal(a.distance, 0);
      assert.ok(a.y < ARENA.spawnY);
      assert.equal(state.enemies.length, 0);
      for (let i = 1; i <= 120; i++) {
        state.time = a.at + i * STEP;
        updateWaves(state, STEP);
        if (i === 60) {
          const saved = validateRun(exportRun(state));
          assert.equal(saved.ok, true, saved.reason);
          state = saved.value;
          state.paused = false;
        }
        if (i < 120) {
          assert.equal(state.enemies.some(e => e.isBoss), false);
          const now = state.systems.waves.approach;
          assert.ok(Math.abs(now.prevY + now.speed * STEP - now.y) < 1e-6);
          assert.ok(Math.abs(now.prevDistance + now.speed * STEP - now.distance) < 1e-6);
        }
      }
      const boss = state.enemies.find(e => e.isBoss);
      assert.equal(boss.kind, a.kind);
      assert.equal(boss.x, a.x);
      assert.equal(boss.y, ARENA.spawnY);
      assert.equal(boss.stridePhase, a.phase);
      assert.ok(Math.abs(boss.strideDistance - 2 * a.speed) < 1e-6);
      assert.equal(state.systems.waves.approach, null);
      assert.equal(state.systems.waves.bossAt, state.time);
      const checkpoint = exportRun(state);
      assert.equal(validateRun(checkpoint).ok, true);
      checkpoint.systems.waves.bossAt += 10;
      assert.equal(validateRun(checkpoint).ok, false);
      assert.equal(state.events.filter(e => e.type === 'boss_spawn').length, 1);
      updateMovement(state, STEP);
      assert.ok(Math.abs(boss.strideDistance - (2 + STEP) * a.speed) < 1e-6);
    }
  }
});

test('stride distance measures approach only, never knockback, pause, attack or freeze', () => {
  const s = createRun({ seed: 44 });
  const e = spawnEnemy(s, 'walker', { x: 180, y: 220 });
  updateMovement(s, STEP);
  const distance = e.strideDistance;
  assert.equal(e.prevX, 180);
  assert.equal(e.prevY, 220);
  assert.equal(e.prevStrideDistance, 0);
  assert.ok(distance > 0);
  applyKnockback(e, 50);
  s.hiddenPaused = true;
  updateMovement(s, STEP);
  s.hiddenPaused = false;
  assert.equal(e.strideDistance, distance);
  e.statuses.freeze = { remaining: 0.6 };
  updateMovement(s, STEP);
  assert.equal(e.strideDistance, distance);
  assert.equal(e.prevStrideDistance, distance);
  delete e.statuses.freeze;
  e.y = ARENA.fenceY - e.radius;
  updateMovement(s, STEP);
  assert.equal(e.attacking, true);
  assert.equal(e.strideDistance, distance);
});

test('endless waves retain their number after spawn, award marked elites and stay within save bounds', () => {
  for (const idx of [1, 2, 3, 40, 50000, 99980]) {
    const s = createRun({ seed: 7, stage: 200 });
    s.director.nextWave = 20;
    s.wave.current = 20 + idx - 1;
    s.systems.waves = {endlessIndex: idx - 1, endlessNextAt: 0};
    s.endless = true;
    updateWaves(s, STEP);
    const lead = s.enemies[0];
    assert.equal(lead.dropsRoulette, idx % 3 === 0);
    assert.equal(lead.isElite, idx % 2 === 0 || idx % 3 === 0);
    updateWaves(s, STEP);
    assert.equal(s.wave.total, idx + 20);
    assert.equal(s.wave.current, idx + 20);
    const saved = validateRun(exportRun(s));
    assert.equal(saved.ok, true, saved.reason);
    assert.equal(saved.value.wave.total, s.wave.total);
  }
});

test('flying attackers preserve wing time through pauses, freezes and knockback', () => {
  const s = createRun({ seed: 81 });
  const e = spawnEnemy(s, 'wasp', { x: 145, y: ARENA.fenceY - 105 });
  updateMovement(s, STEP);
  assert.equal(e.activeHoverSec, STEP);
  s.paused = true;
  updateMovement(s, STEP);
  s.paused = false;
  e.statuses.freeze = { remaining: .8 };
  updateMovement(s, STEP);
  assert.equal(e.activeHoverSec, STEP);
  delete e.statuses.freeze;
  applyKnockback(e, 90);
  updateMovement(s, STEP);
  assert.equal(e.activeHoverSec, STEP);
  assert.ok(e.strideDistance > 0);
  e.y = ARENA.fenceY - 105;
  updateMovement(s, STEP);
  assert.equal(e.activeHoverSec, STEP * 2);
});
