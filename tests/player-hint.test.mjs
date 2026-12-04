// Stage intel (name, focus, summary) stays bilingual across all 200 stages,
// and the 20-wave director exposes accurate wave, elite, and boss signals.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, simulate} from '../src/engine.js';
import {getStagePhases, getStageSpec} from '../src/data/expeditions.js';
import {bossApproaching, getWaveInfo, updateWaves} from '../src/systems/waves.js';

const FRAME = 1 / 60;

function assertBilingualText(obj, label) {
  assert.ok(obj && typeof obj === 'object' && !Array.isArray(obj), `${label} must be an object`);
  assert.equal(typeof obj.en, 'string', `${label}.en`);
  assert.equal(typeof obj.zh, 'string', `${label}.zh`);
  assert.ok(obj.en.trim().length > 0, `${label}.en is empty`);
  assert.ok(obj.zh.trim().length > 0, `${label}.zh is empty`);
}

test('stage intel provides distinct bilingual name, focus, and summary across all 200 stages', () => {
  const milestones = [1, 4, 5, 6, 8, 9, 10, 20, 35, 40, 45, 50, 100, 150, 200];
  for (const s of milestones) {
    const spec = getStageSpec(s);
    assert.ok(spec, `stage ${s}`);
    assert.equal(spec.stage, s);
    assertBilingualText(spec.name, `stage ${s} name`);
    assertBilingualText(spec.focus, `stage ${s} focus`);
    assertBilingualText(spec.summary, `stage ${s} summary`);
    assert.ok(Array.isArray(spec.enemies) && spec.enemies.length >= 2);
  }

  // Distinct handcrafted stages describe their own threat rather than duplicating copy
  assert.notEqual(getStageSpec(4).focus.en, getStageSpec(6).focus.en);
  assert.notEqual(getStageSpec(4).focus.zh, getStageSpec(6).focus.zh);
  assert.notEqual(getStageSpec(5).summary.en, getStageSpec(20).summary.en);
  assert.notEqual(getStageSpec(5).summary.zh, getStageSpec(20).summary.zh);
});

test('a fresh run transitions cleanly into Wave 1 and reports live wave info', () => {
  const state = createRun({seed: 402, difficulty: 'normal', stage: 1, runId: 'wave-info-fresh'});
  assert.equal(state.phase, 'playing');
  assert.equal(state.endless, false);
  assert.equal(state.director.nextWave, 0);

  const phases = getStagePhases(1);
  assert.equal(phases.length, 20);
  const opening = phases[0].from;
  assert.ok(Number.isFinite(opening) && opening >= 0);

  const before = getWaveInfo(state);
  assert.equal(before.stageNum, 1);
  assert.equal(before.wave, 1);
  assert.equal(before.total, 20);
  assert.equal(before.isEliteWave, false);
  assert.equal(before.isBossWave, false);

  // Advance past Wave 1 start
  state.nextDraftXp = 1e12;
  let sawWave1Start = false;
  for (let i = 0; i < 600 && state.director.nextWave < 1; i += 1) {
    simulate(state, FRAME);
    if (state.events.some((e) => e.type === 'wave_start' && e.wave === 1)) sawWave1Start = true;
  }
  assert.equal(state.director.nextWave >= 1, true);
  assert.equal(sawWave1Start, true, 'wave_start emitted for Wave 1');

  const active = getWaveInfo(state);
  assert.equal(active.wave, 1);
  assert.ok(active.remaining > 0, 'Wave 1 has living or queued zombies');
});

test('elite waves (5/10/15) and Stage 5 Wave 20 boss emit accurate wave and boss_warning cues', () => {
  const state = createRun({seed: 405, difficulty: 'normal', stage: 5, runId: 'wave-info-boss'});
  const phases = getStagePhases(5);
  assert.equal(phases.length, 20);
  assert.equal(phases[4].isEliteWave, true, 'Wave 5 is an Elite wave');
  assert.equal(phases[9].isEliteWave, true, 'Wave 10 is an Elite wave');
  assert.equal(phases[14].isEliteWave, true, 'Wave 15 is an Elite wave');
  assert.equal(phases[19].isBossWave, true, 'Wave 20 is a Boss wave on Stage 5');

  // Elite wave check
  state.wave.current = 5;
  assert.equal(getWaveInfo(state).isEliteWave, true);
  assert.equal(bossApproaching(state), false);

  // Approaching Wave 20 Boss triggers boss_warning and bossApproaching()
  const bossPhase = phases[19];
  state.director.nextWave = 19;
  state.wave.current = 19;
  state.time = Math.max(0, bossPhase.from - 1.0);
  state.systems = {waves: {timeShift: 0, waveStartedAt: bossPhase.from - 15, bossWarned: false, endlessIndex: 0, endlessNextAt: 0, pendingWaveClears: 0}};
  state.events = [];
  updateWaves(state, FRAME);

  assert.equal(bossApproaching(state), true);
  assert.ok(state.events.some((e) => e.type === 'boss_warning' && e.bossId === 'boss_corpse_ball'));

  // Entering Wave 20 starts the Boss wave
  state.time = bossPhase.from;
  state.events = [];
  updateWaves(state, FRAME);
  const bossInfo = getWaveInfo(state);
  assert.equal(bossInfo.wave, 20);
  assert.equal(bossInfo.isBossWave, true);
  assert.equal(bossInfo.bossId, 'boss_corpse_ball');
  assert.ok(state.events.some((e) => e.type === 'wave_start' && e.wave === 20 && e.isBossWave === true));
});
