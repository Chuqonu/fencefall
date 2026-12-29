import test from 'node:test';
import assert from 'node:assert/strict';
import { enterEndless, startRun, exportRun, prepare } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { TOTAL_STAGES, STEP } from '../src/shared.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { getWaveInfo, updateWaves } from '../src/systems/waves.js';
import { spawnEnemy } from '../src/systems/movement.js';

test('a partial wave extension resumes on its first scheduled wave instead of spawning the entire stage', () => {
  for (const stage of [1, 200, 300, TOTAL_STAGES]) {
    const initial = startRun({ stage, seed: 11 });
    initial.systems.waves = {};
    const checked = validateRun(exportRun(initial));
    assert.ok(checked.ok, checked.reason);
    const s = prepare(checked.value);
    s.paused = false;
    s.time = .03;
    updateWaves(s, STEP);
    assert.equal(s.systems.waves.timeShift, 0);
    assert.equal(s.systems.waves.endlessNextAt, 0);
    assert.equal(s.director.nextWave, 0);
    assert.equal(s.enemies.length + s.director.queue.length, 0);
    s.time = getStagePhases(stage)[0].from;
    updateWaves(s, STEP);
    assert.equal(s.director.nextWave, 1);
    assert.ok([...s.enemies, ...s.director.queue].every(e => e.waveNum === 1));
    assert.ok(validateRun(exportRun(s)).ok);
  }
});

test('forged scheduler values fail validation before they reach wave or queue arithmetic', () => {
  for (const patch of [
    { timeShift: 'invalid' }, { timeShift: -2 }, { timeShift: .5 }, { timeShift: 3000 },
    { waveStartedAt: 60 }, { endlessNextAt: {} }, { bossWarned: 7 },
  ]) {
    const data = exportRun(startRun({ stage: 1, seed: 11 }));
    data.systems.waves = patch;
    assert.equal(validateRun(data).ok, false);
  }
  const s = startRun({ stage: 1, seed: 11 });
  s.time = .7;
  updateWaves(s, STEP);
  s.systems.waves.timeShift = 150;
  assert.equal(validateRun(exportRun(s)).ok, false);
});

test('a numeric v4 wave or a stale total of twenty resumes from the live wave without losing progress', () => {
  for (const numeric of [true, false]) for (const counter of [undefined, 0, 44]) {
    const s = startRun({ stage: 1, seed: 42 });
    s.endless = true;
    s.time = 512;
    s.waveTime = 7.5;
    s.wave = numeric ? 64 : { current: 64, total: 20, time: 7.5, cleared: 63 };
    s.director.nextWave = 20;
    s.systems.waves = counter == null ? {} : { endlessIndex: counter };
    const input = exportRun(s);
    const validated = validateRun(input);
    assert.ok(validated.ok, validated.reason);
    const restored = prepare(validated.value);
    const preview = getWaveInfo(restored);
    assert.equal(preview.current, 64);
    assert.equal(preview.total, 64);
    assert.equal(preview.cleared, 63);
    restored.paused = false;
    updateWaves(restored, STEP);
    assert.equal(restored.wave.current, 65);
    assert.equal(restored.wave.total, 65);
    assert.equal(restored.wave.cleared, 64);
    assert.equal(restored.systems.waves.endlessIndex, 45);
    assert.equal(restored.systems.waves.endlessSignal.wave, 65);
    assert.ok(restored.enemies.every(e => e.waveNum === 65));
    const second = validateRun(exportRun(restored));
    assert.ok(second.ok, second.reason);
    assert.equal(second.value.wave.current, 65);
  }
});

test('numeric campaign waves do not regress to the first wave after restoring a partial schedule', () => {
  const s = startRun({ stage: 50, seed: 42 });
  s.wave = 7;
  s.waveTime = .4;
  s.time = getStagePhases(50)[6].from + .4;
  s.director.nextWave = 7;
  const saved = validateRun(exportRun(s));
  assert.ok(saved.ok, saved.reason);
  const restored = prepare(saved.value);
  restored.paused = false;
  updateWaves(restored, STEP);
  assert.equal(restored.wave.current, 7);
  assert.equal(restored.wave.cleared, 6);
  assert.ok(Math.abs(restored.wave.time - (.4 + STEP)) < 1e-8);
});

test('a stale endless index or timer cannot skip a wave or turn a campaign victory into wave 100000', () => {
  for (const [endless, wave, patch] of [
    [false, 20, { endlessIndex: 99980 }], [false, 20, { endlessNextAt: 1 }],
    [true, 20, { endlessIndex: 1 }], [true, 64, { endlessIndex: 45 }],
    [true, 64, { endlessIndex: -1 }], [true, 64, { endlessIndex: '44' }],
    [true, 64, { endlessIndex: 44.1 }], [true, 64, { endlessNextAt: 20000 }],
  ]) {
    const s = startRun({ stage: 1, seed: 11 });
    s.time = 500;
    s.endless = endless;
    s.wave.current = wave;
    s.director.nextWave = 20;
    s.systems.waves = patch;
    assert.equal(validateRun(exportRun(s)).ok, false, JSON.stringify(patch));
  }
  const live = startRun({ stage: 1, seed: 11 });
  live.wave.current = live.director.nextWave = 20;
  live.phase = 'victory';
  live.systems.waves = { endlessIndex: 0 };
  const initial = validateRun(exportRun(live));
  assert.ok(initial.ok);
  const restored = prepare(initial.value);
  assert.ok(enterEndless(restored).ok);
  assert.ok(validateRun(exportRun(restored)).ok);
  restored.systems.waves.endlessIndex = 99980;
  updateWaves(restored, STEP);
  assert.equal(restored.wave.current, 21);
  assert.equal(restored.systems.waves.endlessIndex, 1);
});

test('a missing timer respects the old wave age when enemies remain on the road', () => {
  const s = startRun({ stage: 1, seed: 42 });
  s.time = 512;
  s.endless = true;
  s.wave.current = 64;
  s.wave.time = s.waveTime = 7.5;
  s.director.nextWave = 20;
  spawnEnemy(s, 'walker', { waveNum: 64, x: 160, y: 100 });
  delete s.systems.waves;
  const checked = validateRun(exportRun(s));
  assert.ok(checked.ok, checked.reason);
  const restored = prepare(checked.value);
  restored.paused = false;
  updateWaves(restored, STEP);
  assert.equal(restored.wave.current, 64);
  assert.equal(restored.wave.total, 64);
  assert.equal(restored.systems.waves.endlessIndex, 44);
  assert.equal(restored.systems.waves.endlessNextAt, 514.5);
  restored.time = 514.49;
  updateWaves(restored, STEP);
  assert.equal(restored.wave.current, 64);
  restored.time = 514.5;
  updateWaves(restored, STEP);
  assert.equal(restored.wave.current, 65);
});
