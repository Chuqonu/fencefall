import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun, exportRun, prepare } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { TOTAL_STAGES, STEP } from '../src/shared.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { updateWaves } from '../src/systems/waves.js';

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
