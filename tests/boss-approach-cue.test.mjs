// Wave 20 Boss warning emits boss_warning once shortly before entry without any legacy boss_enter flash.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {getStagePhases, getStageSpec} from '../src/data/expeditions.js';
import {updateWaves, bossApproaching} from '../src/systems/waves.js';

const BOSS_STAGE = 5;
const spec = getStageSpec(BOSS_STAGE);
const phases = getStagePhases(BOSS_STAGE);
const bossPhaseIndex = phases.findIndex((p) => p.isBossWave === true);
const bossPhase = phases[bossPhaseIndex];

function parked(nextWave, time, currentWave) {
  const state = prepare(createRun({
    seed: 9,
    difficulty: 'normal',
    stage: BOSS_STAGE,
    runId: `boss-cue-${nextWave}-${Math.round(time)}`,
  }));
  state.time = time;
  state.director.nextWave = nextWave;
  state.wave.current = currentWave;
  state.systems.waves = {
    timeShift: 0,
    waveStartedAt: Math.max(0, time - 5),
    bossWarned: false,
    endlessIndex: 0,
    endlessNextAt: 0,
    pendingWaveClears: 0,
  };
  return state;
}

test('the Wave 20 boss window emits boss_warning once and never emits legacy boss_enter', () => {
  assert.equal(spec.boss, 'boss_corpse_ball');
  assert.equal(bossPhaseIndex, 19);
  assert.ok(bossPhase && bossPhase.wave === 20 && bossPhase.isBossWave === true);

  // Earlier wave (Wave 17, active enemy on field): no early pull to Wave 19, no boss warning, bossApproaching is false
  const early = parked(17, phases[17].from - 4, 17);
  early.enemies.push({id: 'e_hold', kind: 'walker', hp: 100, maxHp: 100, dead: false});
  updateWaves(early, STEP);
  assert.equal(bossApproaching(early), false);
  assert.equal(early.events.filter((e) => e.type === 'boss_enter').length, 0);
  assert.equal(early.events.filter((e) => e.type === 'boss_warning').length, 0);

  // Within BOSS_WARNING_LEAD (2.0s) before Wave 20 on Wave 19: emits boss_warning once
  const state = parked(bossPhaseIndex, bossPhase.from - 1.5, 19);
  updateWaves(state, STEP);
  updateWaves(state, STEP);
  assert.equal(bossApproaching(state), true);
  assert.equal(state.events.filter((e) => e.type === 'boss_enter').length, 0);
  const warnings = state.events.filter((e) => e.type === 'boss_warning');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].bossId, spec.boss);
  assert.equal(warnings[0].wave, 20);

  // Entering Wave 20 spawns the boss (delay 0.5s) without duplicating boss_warning or emitting boss_enter
  state.time = bossPhase.from;
  updateWaves(state, STEP);
  state.time = bossPhase.from + 0.55;
  updateWaves(state, STEP);

  assert.ok(state.enemies.some((e) => e.kind === spec.boss && e.isBoss === true));
  assert.equal(state.wave.bossSpawned, true);
  assert.equal(bossApproaching(state), true);
  assert.equal(state.events.filter((e) => e.type === 'boss_enter').length, 0);
  assert.equal(state.events.filter((e) => e.type === 'boss_warning').length, 1);
  const bossWaveStart = state.events.find((e) => e.type === 'wave_start' && e.wave === 20);
  assert.ok(bossWaveStart);
  assert.equal(bossWaveStart.isBossWave, true);
  assert.equal(bossWaveStart.bossId, spec.boss);
});
