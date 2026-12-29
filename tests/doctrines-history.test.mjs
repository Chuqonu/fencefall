import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, enterEndless, exportRun, startRun, step } from '../src/engine.js';
import { settleRun } from '../src/systems/progression.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import { validateProfile, exportSave, importSave, STORAGE_LIMITS } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';

const nowMs = 1700000000000;
const merge = (p) => [...(p.settledArchive || []), ...p.settledRuns];
function load(profile, state = null) {
  const data = new Map();
  const store = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
  const result = importSave(exportSave(profile, state && exportRun(state)), store);
  assert.ok(result.ok, result.reason);
  return result;
}
function history(count = 0) {
  const p = createProfile('zh', { nowMs });
  p.campaign.highestCleared = p.campaign.selectedStage = 300;
  p.campaign.firstCleared.stage_300 = true;
  p.campaign.stars.stage_300 = 3;
  p.settings.expedition = 'stage_300';
  p.settledRuns = Array.from({ length: count }, (_, i) =>
    'run-' + (nowMs + i * 120000) + '-00000000-0000-4000-a000-' + String(i).padStart(12, '0'));
  assert.ok(configureDoctrine(p, { id: 'guard', page: 1 }).ok);
  return p;
}
function battle(profile, runId) {
  return startRun({ profile, stage: 300, trial: true, runId, seed: 73 });
}
function won(state) {
  state.phase = 'victory';
  state.wave.current = state.wave.cleared = 20;
  state.kills = 345;
  state.time = 150;
  return state;
}

test('a sparse legacy receipt remains proof after the receipt body is removed locally or in transfer', () => {
  const original = history(2000);
  const runId = 'sparse-history';
  original.settlementLedger[runId] = { runId, currency: 180, result: 'victory', coins: 180 };
  const before = structuredClone(original);
  for (const source of [
    original, compactTransferProfile(original), decodeSyncToken(encodeSyncToken(null, original)).profile,
  ]) {
    const p = load(source).profile;
    assert.equal(p.settledRuns.at(-1), runId);
    assert.equal(p.settledArchive.length, 1);
    const expected = structuredClone(p);
    settleRun(p, won(battle(p, runId)));
    assert.deepEqual(p, expected);
  }
  assert.deepEqual(original, before);
});

test('the existing 2,000 recent IDs stay readable while one more payment rotates into a bounded archive', () => {
  const p = history(2000);
  const older = p.settledRuns[0];
  assert.ok(settleRun(p, won(battle(p, 'new-trial'))).trial.isNew);
  assert.equal(p.settledRuns.length, 2000);
  assert.deepEqual(p.settledArchive, [older]);
  const local = load(p).profile;
  assert.deepEqual(merge(local), merge(p));
  assert.equal(local.settlementLedger['new-trial'].runId, 'new-trial');
  const first = structuredClone(local);
  assert.equal(settleRun(local, won(battle(local, older))).coins, 0);
  assert.deepEqual(local, first);
  const duplicate = structuredClone(local);
  duplicate.settledArchive.unshift(duplicate.settledRuns[8]);
  assert.deepEqual(validateProfile(duplicate).value, local);
});

test('maximum local history stays exact and transfer cuts only the oldest ID prefix', () => {
  const count = STORAGE_LIMITS.MAX_PAID_HISTORY;
  const source = history(count);
  const expected = source.settledRuns.slice();
  const p = load(source).profile;
  assert.deepEqual(merge(p), expected);
  assert.equal(p.settledRuns.length, 2000);
  assert.equal(p.settledArchive.length, 6192);
  assert.deepEqual(validateProfile(p).value, p);
  const cloud = compactTransferProfile(p);
  const token = decodeSyncToken(encodeSyncToken(null, p)).profile;
  for (const packed of [cloud, token]) {
    const canonical = validateProfile(packed);
    assert.ok(canonical.ok);
    const ids = merge(canonical.value);
    assert.ok(ids.length > 2000 && ids.length < count);
    assert.deepEqual(ids, expected.slice(-ids.length));
    assert.ok(Buffer.byteLength(JSON.stringify(packed)) <= (packed === cloud ? 255 * 1024 : 384000));
  }
  assert.deepEqual(merge(p), expected);
  const next = won(battle(p, 'after-rotation'));
  settleRun(p, next);
  assert.deepEqual(merge(p), [...expected.slice(1), next.runId]);
  assert.ok(validateProfile(p).ok);
});

test('history does not affect seeds or a trial and a trimmed link cannot pay its active archived run again', () => {
  const p = load(history(8192)).profile;
  const compact = validateProfile(compactTransferProfile(p)).value;
  const previous = p.settledArchive[0];
  assert.ok(!merge(compact).includes(previous));
  const fresh = battle(p, 'fresh');
  const other = battle(compact, 'fresh');
  assert.equal(fresh.profileSnapshot.settledArchive, undefined);
  for (let i = 0; i < 120; i++) {
    step(fresh);
    step(other);
  }
  assert.deepEqual(exportRun(fresh), exportRun(other));
  const resumed = load(compact, battle(p, previous));
  assert.ok(resumed.profile.settledRuns.includes(previous));
  const restored = structuredClone(resumed.profile);
  const report = settleRun(resumed.profile, won(resumed.run));
  assert.equal(report.coins, 0);
  assert.deepEqual(resumed.profile, restored);
});

test('a paired debrief and Endless wave 21 restore missing payment proof without granting a second prize', () => {
  const original = load(history(8192)).profile;
  const id = 'last-win';
  const terminal = won(battle(original, id));
  const first = settleRun(original, terminal);
  assert.ok(first.trial.isNew);
  const legacy = structuredClone(original);
  // An original V14 sync code stripped both payment fields.
  delete legacy.settledArchive;
  legacy.settledRuns = [];
  legacy.settlementLedger = {};
  for (const endless of [false, true]) {
    const state = structuredClone(terminal);
    if (endless) assert.ok(enterEndless(state).ok);
    const resumed = load(legacy, state);
    assert.ok(resumed.profile.settledRuns.includes(id));
    const before = structuredClone(resumed.profile);
    if (endless) {
      step(resumed.run);
      assert.ok(resumed.run.endless);
    }
    settleRun(resumed.profile, resumed.run);
    assert.deepEqual(resumed.profile, before);
    const again = load(resumed.profile, resumed.run);
    settleRun(again.profile, won(battle(again.profile, id)));
    assert.deepEqual(again.profile, before);
  }
});

test('archive field validation never converts arbitrary objects or missing IDs to paid entries', () => {
  for (const bad of [null, {}, 'id', [1], [''], ['bad key'], ['x'.repeat(97)], Array(8193).fill('a')]) {
    const p = history();
    p.settledArchive = bad;
    assert.ok(!validateProfile(p).ok);
    assert.equal(compactTransferProfile(p), null);
  }
});
