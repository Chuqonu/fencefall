import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, step } from '../src/engine.js';
import { validateProfile, validateRun, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, decodeSyncToken, encodeSyncToken } from '../src/account.js';
import { settleRun } from '../src/systems/progression.js';

function veteran() {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = p.campaign.selectedStage = 260;
  for (let n = 210; n <= 260; n += 10) {
    p.campaign.firstCleared['stage_' + n] = true;
    p.campaign.stars['stage_' + n] = 2;
  }
  return p;
}

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, text) => values.set(key, text),
    removeItem: (key) => values.delete(key),
  };
}

test('pre-feat 260-stage trial records migrate without additional ranks or retroactive loot', () => {
  const p = veteran();
  p.campaign.frontierTrials = [210, 220, 230, 240, 250, 260];
  delete p.campaign.frontierFeats;
  const current = validateProfile(p);
  assert.ok(current.ok);
  assert.deepEqual(current.value.campaign.frontierFeats, {});
  assert.deepEqual(validateProfile(current.value).value, current.value);
  assert.deepEqual(current.value.currencies, p.currencies);
  assert.deepEqual(current.value.gear, p.gear);
  assert.deepEqual(current.value.gems, p.gems);
  const s = startRun({ profile: current.value, stage: 260, seed: 23, runId: 'legacy-260', trial: true });
  s.phase = 'victory';
  const receipt = settleRun(current.value, s);
  assert.equal(receipt.trial.isNew, false);
  assert.equal(receipt.trial.gemId, null);
  assert.equal(receipt.trial.affixId, null);
  const frozen = structuredClone(current.value);
  settleRun(current.value, s);
  assert.deepEqual(current.value, frozen);
});

test('trial achievements require exact stage numbers, a recorded trial clear and a nonempty two-bit mask', () => {
  const p = veteran();
  p.campaign.frontierTrials = [210, 220, 230];
  p.campaign.frontierFeats = { 210: 1, 220: 2, 230: 3 };
  const plain = importSave(exportSave(p, null), storage());
  const encoded = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(plain.ok && encoded.ok);
  for (const raw of [plain.profile, encoded.profile, compactTransferProfile(p)]) {
    const checked = validateProfile(raw);
    assert.ok(checked.ok);
    assert.deepEqual(checked.value.campaign.frontierFeats, p.campaign.frontierFeats);
  }
  for (const invalid of [null, [], 0, '210', { 210: 0 }, { 210: -1 }, { 210: 4 },
    { 210: 0.25 }, { 210: true }, { 210: '1' }, { 200: 3 }, { 211: 3 }, { 240: 3 },
    { '0210': 1 }, { '210.0': 1 }, { '2.1e2': 1 }, { stage_210: 1 }, { constructor: 1 }]) {
    const raw = structuredClone(p);
    raw.campaign.frontierFeats = invalid;
    assert.ok(!validateProfile(raw).ok);
  }
});

test('a restored trial receipt cannot advertise impossible or unearned achievement bits', () => {
  const p = veteran();
  const s = startRun({ profile: p, stage: 210, seed: 42, trial: true, runId: 'medal-210' });
  s.phase = 'victory';
  s.wave.current = s.wave.cleared = 20;
  settleRun(p, s);
  const raw = exportRun(s);
  assert.ok(validateRun(raw).ok);
  const trial = raw.settlement.trial;
  delete trial.feats;
  delete trial.newFeats;
  assert.ok(validateRun(raw).ok);
  for (const [feats, newFeats] of [[0, 0], [1, 1], [2, 0], [3, 2]]) {
    Object.assign(trial, { feats, newFeats });
    assert.ok(validateRun(raw).ok);
  }
  for (const [feats, newFeats] of [[0, 1], [1, 2], [3, 4], [4, 0], [-1, 0], [3, '1'], [false, true], [3, null]]) {
    Object.assign(trial, { feats, newFeats });
    assert.ok(!validateRun(raw).ok);
  }
});

function stagedTrial(p, runId, { counter = false, mastery = false, phase = 'victory', trial = true } = {}) {
  const s = startRun({ profile: p, stage: 210, seed: 42, trial, runId });
  for (let i = 0; i < 40; i++) step(s);
  // Synthesized terminal counters isolate settlement from the field test.
  s.wave.current = s.wave.cleared = s.systems.frontier.wave = 20;
  s.systems.frontier.breaks = mastery ? 12 : 0;
  s.systems.frontier.volleys = 0;
  if (counter) {
    s.systems.frontier.interrupts = 3;
    s.systems.frontier.review = { discharged: { count: 3, wave: 15 } };
  }
  s.phase = phase;
  return s;
}

test('new trial honors accumulate across different victories and never repeat a Supreme or another resource', () => {
  const p = veteran();
  p.campaign.frontierMedals = [210];
  const first = stagedTrial(p, 'first', { counter: true });
  const win = settleRun(p, first);
  assert.equal(win.trial.isNew, true);
  assert.ok(win.trial.gemId);
  assert.equal(win.trial.newFeats, 1);
  assert.equal(win.trial.feats, 1);
  assert.deepEqual(p.campaign.frontierFeats, { 210: 1 });
  const imported = importSave(exportSave(p, exportRun(first)), storage());
  assert.ok(imported.ok);
  const restored = imported.profile;
  const afterFirst = structuredClone(restored);
  settleRun(restored, imported.run);
  assert.deepEqual(restored, afterFirst);

  // Pair the same second victory with a no-feat control. Only the record
  // and its receipt should differ.
  const control = structuredClone(restored);
  const second = stagedTrial(restored, 'second', { mastery: true });
  const replay = stagedTrial(control, 'second');
  const awarded = settleRun(restored, second);
  const plain = settleRun(control, replay);
  assert.equal(awarded.trial.isNew, false);
  assert.equal(awarded.trial.gemId, null);
  assert.equal(awarded.trial.newFeats, 2);
  assert.equal(awarded.trial.feats, 3);
  assert.equal(plain.trial.newFeats, 0);
  assert.equal(plain.trial.feats, 1);
  for (const key of ['currencies', 'gear', 'gems', 'commander']) assert.deepEqual(restored[key], control[key]);
  assert.deepEqual(restored.campaign.frontierTrials, [210]);
  assert.deepEqual(restored.campaign.frontierFeats, { 210: 3 });
  const again = settleRun(restored, stagedTrial(restored, 'third', { counter: true, mastery: true }));
  assert.equal(again.trial.newFeats, 0);
  assert.equal(again.trial.feats, 3);
  assert.equal(again.trial.gemId, null);
  const packed = validateProfile(compactTransferProfile(restored));
  assert.ok(packed.ok);
  const fullyPaid = structuredClone(packed.value);
  const saved = settleRun(packed.value, stagedTrial(packed.value, 'second', { counter: true, mastery: true }));
  assert.equal(saved.coins, 0);
  assert.deepEqual(packed.value, fullyPaid);
});

test('incomplete, abandoned, ordinary and endless snapshots grant no new trial honors', () => {
  for (const kind of ['defeat', 'abandon', 'ordinary', 'endless', 'early']) {
    const p = veteran();
    const run = stagedTrial(p, kind, {
      counter: true, mastery: true, trial: kind !== 'ordinary',
      phase: ['defeat', 'abandon'].includes(kind) ? kind : 'victory',
    });
    if (kind === 'endless') run.endless = true;
    if (kind === 'early') run.systems.frontier.wave = 1;
    const receipt = settleRun(p, run);
    assert.deepEqual(p.campaign.frontierFeats, {});
    assert.equal(receipt.trial?.newFeats || 0, 0);
    if (kind !== 'early') assert.deepEqual(p.campaign.frontierTrials, []);
  }
});
