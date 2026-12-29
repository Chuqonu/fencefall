import assert from 'node:assert/strict';
import test from 'node:test';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {createController} from '../src/boot.js';
import {advance, takeEvents} from '../src/engine.js';
import {loadProfile, loadRun, PROFILE_KEY, RUN_KEY} from '../src/storage.js';
import {getTrialRewardPreview} from '../src/systems/progression.js';

function memoryStorage(initial = []) {
  const raw = new Map(initial);
  return {
    getItem(key) { return raw.get(key) ?? null; },
    setItem(key, val) { raw.set(key, String(val)); },
    removeItem(key) { raw.delete(key); },
  };
}

function savedAt(stage) {
  const legacy = buildLegacyProfile(stage, {highest: stage, selected: stage});
  delete legacy.campaign.frontierMedals;
  delete legacy.campaign.frontierTrials;
  const store = memoryStorage([[PROFILE_KEY, JSON.stringify(legacy)]]);
  return store;
}

const launch = storage => createController({storage, fetch: () => assert.fail('No network')});
function doAction(api, action, args = {}) {
  const result = api.act(action, args);
  assert.equal(result.ok, true, action + ' failed · ' + result.reason);
  return result;
}

test('v4 legacy campaign selection, unauthorized trials and failed starts preserve the current fight', async () => {
  const storage = savedAt(200);
  const game = await launch(storage);
  const profile = game.getProfile();
  assert.equal(profile.campaign.selectedStage, 200);
  assert.equal(profile.campaign.highestCleared, 200);
  assert.deepEqual(profile.campaign.frontierTrials, []);
  assert.deepEqual(profile.campaign.frontierMedals, []);
  doAction(game, 'start', {stage: 201, seed: 123, runId: 'bridge'});
  const record = storage.getItem(RUN_KEY);
  const before = storage.getItem(PROFILE_KEY);
  for (const stage of [0, 261, 301, -1, 9.5, 'stage_261', 'stage_301', '', {}, [], Infinity, NaN]) {
    for (const action of ['selectStage', 'start']) {
      assert.equal(game.act(action, {stage}).ok, false, action + ' allowed ' + stage);
    }
  }
  for (const stage of [200, 201, 210, 260]) {
    assert.equal(game.act('start', {stage, trial: true, difficulty: 'hard'}).ok, false);
  }
  for (const trial of [0, 1, 'false', 'true', {}, null]) {
    assert.equal(game.act('start', {stage: 201, trial}).ok, false);
  }
  assert.equal(game.getState().runId, 'bridge');
  assert.equal(storage.getItem(RUN_KEY), record);
  assert.equal(storage.getItem(PROFILE_KEY), before);
});

test('mid-fight tactics remain a snapshot across load, backup before resume and retry', async () => {
  const storage = savedAt(200);
  const first = await launch(storage);
  doAction(first, 'configureDoctrine', {id: 'breach', page: 0});
  doAction(first, 'start', {stage: 201, seed: 51, runId: 'snapshot-51'});
  const r = first.getState();
  assert.equal(r.metaStats.doctrine.id, 'breach');
  r.manualAim.active = true;
  first.saveCheckpoint();
  doAction(first, 'configureDoctrine', {id: 'guard', page: 1});
  assert.equal(r.metaStats.doctrine.id, 'breach');
  const reload = await launch(storage);
  assert.equal(reload.getProfile().doctrines.active, 'guard');
  const transfer = doAction(reload, 'exportSave').text;
  const packed = JSON.parse(transfer);
  assert.equal(packed.run.runId, r.runId);
  assert.equal(packed.run.metaStats.doctrine.id, 'breach');
  const copy = await launch(memoryStorage());
  doAction(copy, 'importSave', {text: transfer});
  assert.equal(copy.getState().manualAim.active, false);
  doAction(reload, 'resume');
  assert.equal(reload.getState().manualAim.active, false);
  assert.equal(reload.getState().metaStats.doctrine.id, 'breach');
  doAction(reload, 'restart', {seed: 52});
  assert.equal(reload.getState().seed, 52);
  assert.notEqual(reload.getState().runId, r.runId);
  assert.equal(reload.getState().metaStats.doctrine.id, 'guard');
  assert.equal(reload.getState().stageNumber, 201);
  assert.equal(reload.getState().trial, false);
});

test('each cleared chapter finale offers a real opt-in rematch. Trial choice survives restart and transfer', async () => {
  for (const stage of [210, 220, 230, 240, 250, 260, 270, 280, 290, 300]) {
    const storage = savedAt(stage);
    const game = await launch(storage);
    assert.equal(getTrialRewardPreview(game.getProfile(), stage).unlocked, true);
    doAction(game, 'start', {stage});
    assert.equal(game.getState().trial, false);
    doAction(game, 'start', {stage, trial: true, seed: stage});
    const id = game.getState().runId;
    assert.equal(game.getState().trial, true);
    doAction(game, 'restart');
    assert.notEqual(game.getState().runId, id);
    assert.equal(game.getState().stageNumber, stage);
    assert.equal(game.getState().trial, true);
    const restored = await launch(storage);
    assert.equal(restored.getState()?.trial, true);
    const transfer = doAction(restored, 'exportSave').text;
    const copied = await launch(memoryStorage());
    doAction(copied, 'importSave', {text: transfer});
    assert.equal(copied.getState().trial, true);
    assert.equal(copied.getState().stageNumber, stage);
    const damaged = JSON.parse(transfer);
    damaged.run.trial = 'true';
    assert.equal(copied.act('importSave', {text: JSON.stringify(damaged)}).ok, false);
    assert.equal(copied.getState().runId, game.getState().runId);
    assert.deepEqual(copied.getProfile().campaign.frontierTrials, []);
  }
});

// Use real fixed steps and controller actions. This test is intentionally
// independent of synthetic win fixtures, the DOM and the balance scripts.
function playUntil(game, stop) {
  const state = game.getState();
  const last = state.time + 340;
  let guard = 5000;
  while (!stop(state)) {
    assert.ok(--guard && state.time < last && state.phase !== 'defeat', 'Stalled near wave ' + state.wave.current);
    if (state.eliteRoulette && !state.eliteRoulette.resolved) doAction(game, 'claimEliteRoulette');
    if (state.phase === 'draft') {
      const choices = state.draft.options;
      const pick = choices.findIndex(c => ['gun_burst', 'gun_volley', 'learn_thermobaric', 'learn_electro_pierce'].includes(c.id));
      doAction(game, 'chooseDraft', {index: Math.max(0, pick)});
      continue;
    }
    if (state.overdrive.charge >= 100) game.act('triggerOverdrive');
    advance(state, .1);
    takeEvents(state);
  }
}

test('trial victory pays once through reload, exported victory, Endless, debrief and abandonment', async () => {
  const storage = savedAt(260);
  const game = await launch(storage);
  doAction(game, 'configureDoctrine', {id: 'breach'});
  doAction(game, 'start', {stage: 260, trial: true, seed: 314, runId: 'eclipse314'});
  playUntil(game, s => s.phase === 'victory');
  const first = game.settleTerminal({immediate: true});
  assert.equal(first.settlement.trial.isNew, true);
  assert.equal(game.getProfile().campaign.highestCleared, 260);
  assert.deepEqual(game.getProfile().campaign.frontierTrials, [260]);
  const coins = {...game.getProfile().currencies};
  const items = game.getProfile().gems.bag.length;
  const ledger = game.getProfile().settledRuns.slice();
  game.settleTerminal({immediate: true});
  assert.deepEqual(game.getProfile().currencies, coins);
  assert.equal(loadRun(storage)?.phase, 'victory');
  const reloaded = await launch(storage);
  const restoredStore = memoryStorage();
  const copy = await launch(restoredStore);
  doAction(copy, 'importSave', {text: doAction(reloaded, 'exportSave').text});
  assert.equal(copy.getUI().screen, 'results');
  doAction(copy, 'endless');
  assert.equal(copy.getState().trial, false);
  assert.equal(copy.getState().endless, true);
  assert.equal(copy.act('endless').ok, false);
  playUntil(copy, s => s.wave.current >= 21);
  copy.saveCheckpoint();
  assert.equal(loadRun(restoredStore)?.wave.current, 21);
  const ongoing = await launch(restoredStore);
  doAction(ongoing, 'abandon');
  assert.equal(ongoing.getUI().screen, 'results');
  assert.equal(ongoing.getProfile().best.endless.wave, 21);
  assert.deepEqual(ongoing.getProfile().settledRuns, ledger);
  assert.deepEqual(ongoing.getProfile().currencies, coins);
  assert.equal(ongoing.getProfile().gems.bag.length, items);
  assert.deepEqual(loadProfile(restoredStore).campaign.frontierTrials, [260]);
  assert.equal(loadRun(restoredStore).phase, 'abandon');
});
