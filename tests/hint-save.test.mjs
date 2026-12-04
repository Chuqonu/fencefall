import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun, exportRun, step} from '../src/engine.js';
import {getStagePhases} from '../src/data/expeditions.js';
import {bossApproaching, getWaveInfo, updateWaves} from '../src/systems/waves.js';
import {exportSave, importSave} from '../src/storage.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key)
  };
}

test('saving a mid-wave run with active enemies and boss warning survives import and steps cleanly', () => {
  const profile = createProfile();
  const state = createRun({seed: 7, difficulty: 'normal', stage: 5, profile, runId: 'hint-save'});
  state.nextDraftXp = 1e12;

  // Advance until Wave 1 has started and spawned living enemies
  for (let i = 0; i < 600 && (state.director.nextWave < 1 || state.enemies.length === 0); i += 1) {
    step(state);
  }
  assert.ok(state.director.nextWave >= 1, 'Wave 1 started');
  assert.ok(state.enemies.length > 0, 'living enemies spawned');
  const fenceHpBefore = state.fence.hp;
  const waveBefore = getWaveInfo(state);

  const text = exportSave(profile, exportRun(state));
  const imported = importSave(text, memoryStorage());
  assert.equal(imported.ok, true, imported.reason);
  assert.equal(imported.run.paused, true);
  assert.ok(imported.run.fence.hp <= fenceHpBefore, `import fence HP ${imported.run.fence.hp} above ${fenceHpBefore}`);
  assert.equal(imported.run.stageId, 'stage_5');
  assert.equal(imported.run.wave.current, waveBefore.wave);
  assert.equal(imported.run.enemies.length, state.enemies.length);

  // Resume and step — must advance tick cleanly without raising fence HP or throwing
  imported.run.paused = false;
  const tickBefore = imported.run.tick;
  step(imported.run);
  assert.equal(imported.run.tick, tickBefore + 1);
  assert.ok(imported.run.fence.hp <= fenceHpBefore, `next step fence HP ${imported.run.fence.hp} above ${fenceHpBefore}`);

  // Also verify saving right after boss_warning preserves bossApproaching state across import
  const phases = getStagePhases(5);
  const bossPhase = phases[19];
  state.director.nextWave = 19;
  state.wave.current = 19;
  state.time = Math.max(0, bossPhase.from - 1.0);
  state.systems.waves.waveStartedAt = bossPhase.from - 15;
  state.systems.waves.bossWarned = false;
  updateWaves(state, 1 / 60);
  assert.equal(bossApproaching(state), true);

  const bossSave = exportSave(profile, exportRun(state));
  const restoredBoss = importSave(bossSave, memoryStorage());
  assert.equal(restoredBoss.ok, true, restoredBoss.reason);
  assert.equal(bossApproaching(restoredBoss.run), true);
  restoredBoss.run.paused = false;
  step(restoredBoss.run);
  assert.equal(bossApproaching(restoredBoss.run), true);
});
