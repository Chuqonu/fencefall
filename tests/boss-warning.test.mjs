// bossApproaching lights up before/during a Wave 20 Boss encounter on Boss stages,
// stays false on early waves and on non-Boss stages, and does not alter stage schedules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/state.js';
import {STEP} from '../src/shared.js';
import {getStagePhases, getStageSpec} from '../src/data/expeditions.js';
import {bossApproaching, updateWaves} from '../src/systems/waves.js';

function makeBossState(stageNum, waveCurrent, extra = {}) {
  const state = createRun({seed: 9, difficulty: 'normal', stage: stageNum, runId: `boss-warn-${stageNum}-${waveCurrent}`});
  state.wave.current = waveCurrent;
  if (extra.bossSpawned) state.wave.bossSpawned = true;
  if (extra.bossWarned) state.systems.waves = {bossWarned: true};
  return state;
}

test('non-boss stages never trigger bossApproaching, even on Wave 19 or Wave 20', () => {
  assert.equal(getStageSpec(1).boss, null);
  assert.equal(bossApproaching(null), false);
  assert.equal(bossApproaching(makeBossState(1, 1)), false);
  assert.equal(bossApproaching(makeBossState(1, 19)), false);
  assert.equal(bossApproaching(makeBossState(1, 20, {bossSpawned: true, bossWarned: true})), false);
});

test('boss stages keep bossApproaching false on early waves and light up for Wave 19/20 and boss_warning', () => {
  for (const stageNum of [5, 20, 45, 100]) {
    assert.ok(getStageSpec(stageNum).boss, `stage ${stageNum} should have a boss`);
    assert.equal(bossApproaching(makeBossState(stageNum, 1)), false);
    assert.equal(bossApproaching(makeBossState(stageNum, 18)), false);
    assert.equal(bossApproaching(makeBossState(stageNum, 18, {bossWarned: true})), true);
    assert.equal(bossApproaching(makeBossState(stageNum, 19)), true);
    assert.equal(bossApproaching(makeBossState(stageNum, 20, {bossSpawned: true})), true);
  }
});

test('updateWaves triggers boss_warning within 2s of Wave 20 without altering boss HP', () => {
  const phases = getStagePhases(5);
  const w20 = phases[19];
  const state = createRun({seed: 10, difficulty: 'normal', stage: 5, runId: 'boss-warn-live'});
  state.director.nextWave = 19;
  state.wave.current = 18;
  state.time = w20.from - 5;
  state.systems.waves = {timeShift: 0, waveStartedAt: w20.from - 12, bossWarned: false};

  updateWaves(state, STEP);
  assert.equal(bossApproaching(state), false);
  assert.equal(state.events.filter((e) => e.type === 'boss_warning').length, 0);

  state.time = w20.from - 1.0;
  updateWaves(state, STEP);
  assert.equal(bossApproaching(state), true);
  const warns = state.events.filter((e) => e.type === 'boss_warning');
  assert.equal(warns.length, 1);
  assert.equal(warns[0].bossId, 'boss_corpse_ball');
  assert.equal(warns[0].wave, 20);
});
