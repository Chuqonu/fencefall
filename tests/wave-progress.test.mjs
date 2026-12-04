import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, simulate} from '../src/engine.js';
import {getStagePhases} from '../src/data/expeditions.js';
import {getWaveInfo} from '../src/systems/waves.js';

test('wave progress stays inside 0 to 1 and does not move backward across waves', () => {
  const state = createRun({seed: 7, difficulty: 'normal', runId: 'wave-progress'});
  state.nextDraftXp = 1e9;
  const phases = getStagePhases(1);
  assert.equal(phases.length, 20);

  const initial = getWaveInfo(state);
  assert.equal(initial.wave, 1);
  assert.equal(initial.cleared, 0);
  assert.equal(initial.total, 20);
  assert.equal(initial.done, false);

  const opening = phases[0].from;
  assert.ok(opening > 0);
  simulate(state, opening + 0.5);
  const first = getWaveInfo(state);
  assert.equal(first.wave, 1);
  assert.ok(first.remaining > 0, 'Wave 1 enemies spawned/queued');

  let prevCleared = first.cleared;
  let prevWave = first.wave;
  for (let i = 0; i < 6; i += 1) {
    simulate(state, 4.0);
    const info = getWaveInfo(state);
    const ratio = info.cleared / info.total;
    assert.ok(ratio >= 0 && ratio <= 1, `cleared ratio ${ratio} out of [0,1]`);
    assert.ok(info.cleared >= prevCleared, `cleared moved backward: ${prevCleared} -> ${info.cleared}`);
    assert.ok(info.wave >= prevWave, `wave moved backward: ${prevWave} -> ${info.wave}`);
    prevCleared = info.cleared;
    prevWave = info.wave;
  }
  assert.ok(prevWave >= 3, `expected progression to at least wave 3, got ${prevWave}`);
  assert.ok(prevCleared >= 2, `expected at least 2 waves cleared, got ${prevCleared}`);
});
