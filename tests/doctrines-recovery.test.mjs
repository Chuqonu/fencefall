// Terminal fixtures isolate payout and migration. Live moves, damage, route
// selection and full runs are exercised separately by doctrines-recovery.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, enterEndless, exportRun, startRun, step } from '../src/engine.js';
import { TOTAL_STAGES, STAGES_PER_CHAPTER } from '../src/shared.js';
import { getGemBucketForAffix } from '../src/data/meta-catalog.js';
import { highestUnlockedStage } from '../src/data/expeditions.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import {
  GEM_BAG_LIMIT, MAX_CURRENCY_AMOUNT, getTrialRewardPreview, getRecoveryTrialChoices, settleRun, claimChapterStarChest, claimStageKeyMilestone,
  getDoctrineRewardSources, computeNextMilestone, createGemItem,
} from '../src/systems/progression.js';
import { validateProfile, validateRun, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';

const last = Math.min(360, TOTAL_STAGES);
const trials = Array.from({ length: (last - 300) / STAGES_PER_CHAPTER }, (_, i) => 310 + i * 10);

function loaded(until = last) {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = p.campaign.selectedStage = until;
  p.settings.expedition = 'stage_' + until;
  p.best.endless = { wave: 58, kills: 1500 };
  for (let n = 1; n <= until; ++n) {
    p.campaign.stars['stage_' + n] = 3;
    p.campaign.firstCleared['stage_' + n] = true;
    if (n % 5 === 0) p.campaign.claimedStageKeys[n] = true;
    if (n % 10 === 0) {
      for (const stars of [10, 20, 30]) p.campaign.claimedChapterChests[(n / 10 - 1) + '_' + stars] = true;
    }
  }
  const valid = validateProfile(p);
  assert.ok(valid.ok);
  return valid.value;
}

function terminal(p, stage, runId, trial = false) {
  const s = startRun({ stage, runId, seed: 42, profile: p, trial });
  assert.equal(Boolean(s.trial), trial);
  s.phase = 'victory';
  s.wave.current = s.wave.cleared = 20;
  s.time = 115;
  s.kills = 400;
  return s;
}

function reload(profile, run = null) {
  const contents = new Map();
  const restored = importSave(exportSave(profile, run ? exportRun(run) : null), {
    getItem: key => contents.get(key) ?? null,
    setItem: (key, value) => contents.set(key, value),
    removeItem: key => contents.delete(key),
  });
  assert.ok(restored.ok, restored.reason);
  return restored;
}

test('existing 300-stage archives reach the next city, retain Endless and claim each new key and chest once', () => {
  assert.ok(last >= 310);
  let p = reload(loaded(300)).profile;
  assert.equal(p.campaign.selectedStage, 300);
  assert.equal(highestUnlockedStage(p), 301);
  assert.equal(settleRun(p, terminal(p, 300, 'repeat-old')).firstClearBonus, null);
  p.settings.expedition = 'stage_301';
  p.campaign.selectedStage = 301;
  for (let n = 301; n <= last; n++) {
    assert.equal(p.campaign.selectedStage, n);
    assert.equal(highestUnlockedStage(p), n);
    assert.equal(getTrialRewardPreview(p, n)?.unlocked ?? false, false);
    const snapshot = terminal(p, n, 'recover-' + n);
    const receipt = settleRun(p, snapshot);
    assert.ok(receipt.isFirstClear && receipt.firstClearBonus.coins > 0);
    assert.equal(p.campaign.stars['stage_' + n], 3);
    assert.equal(p.campaign.selectedStage, Math.min(n + 1, TOTAL_STAGES));
    assert.deepEqual(p.best.endless, { wave: 58, kills: 1500 });
    if (n % 5 === 0) {
      assert.ok(claimStageKeyMilestone(p, n).ok);
      assert.equal(claimStageKeyMilestone(p, n).reason, 'alreadyClaimed');
    }
    if (n % 10 === 0) {
      assert.ok(getTrialRewardPreview(p, n).unlocked);
      for (const stars of [10, 20, 30]) {
        const chapter = (n / 10) - 1;
        assert.ok(claimChapterStarChest(p, chapter, stars).ok);
        assert.equal(claimChapterStarChest(p, chapter, stars).reason, 'alreadyClaimed');
      }
      p = reload(p, snapshot).profile;
    }
  }
  if (TOTAL_STAGES === last) assert.deepEqual(computeNextMilestone(p, last), { starChest: null, stageKey: null });
});

test('first trial prizes use the starting loadout, never pay again on a switched route and cover the core pool', () => {
  const ids = [null, ...DOCTRINE_IDS];
  const all = new Map(), byStage = new Map(trials.map(n => [n, new Set()]));
  for (const [index, id] of ids.entries()) {
    let p = loaded();
    const picked = new Set();
    for (const n of trials) {
      assert.ok(configureDoctrine(p, { id }).ok);
      const q = getTrialRewardPreview(p, n);
      assert.ok(q.unlocked && !q.claimed);
      assert.equal(q.routeId, id);
      assert.equal(q.rarity, 'supreme');
      assert.equal(getGemBucketForAffix(q.affixId), 'quint');
      assert.equal(q.affixId, q.withMedalAffixId);
      assert.ok(!picked.has(q.affixId));
      picked.add(q.affixId);
      const choices = getDoctrineRewardSources(p, { affixId: q.affixId, minRarity: 'supreme' });
      assert.ok(choices.trials.some(r => r.stage === n && r.routeId === id && r.condition === 'win'));
      all.set(q.affixId, (all.get(q.affixId) || 0) + 1);
      byStage.get(n).add(q.affixId);
      const abandoned = terminal(p, n, 'abandon-' + n, true);
      abandoned.phase = 'abandon';
      assert.equal(settleRun(p, abandoned).trial.isNew, false);
      assert.equal(getTrialRewardPreview(p, n).claimed, false);
      const start = terminal(p, n, 'trial-' + n, true);
      assert.ok(configureDoctrine(p, { id: ids[(index + 1) % ids.length] }).ok);
      assert.notEqual(getTrialRewardPreview(p, n).affixId, q.affixId);
      const original = settleRun(p, start);
      assert.ok(original.trial.isNew);
      assert.equal(original.trial.affixId, q.affixId);
      assert.equal(original.trial.gemId, original.gemDrops[0].id);
      assert.equal(original.gemDrops[0].rarity, 'supreme');
      const loadedAgain = reload(p, start);
      p = loadedAgain.profile;
      const before = structuredClone(p);
      assert.equal(settleRun(p, loadedAgain.run).trial.gemId, original.trial.gemId);
      assert.deepEqual(p, before);
      const duplicate = settleRun(p, terminal(p, n, 'other-trial-' + n, true));
      assert.equal(duplicate.trial.isNew, false);
      assert.equal(duplicate.trial.gemId, null);
      assert.ok(getTrialRewardPreview(p, n).claimed);
      assert.ok(!getDoctrineRewardSources(p, { affixId: q.affixId }).trials.some(r => r.stage === n));
    }
  }
  for (const set of byStage.values()) assert.equal(set.size, 4);
  if (last === 360) {
    assert.equal(all.size, 8);
    for (const count of all.values()) assert.equal(count, 3);
  }
});

test('the last free bag slot is reserved for a first trial core and capped conversions never repeat', () => {
  const original = loaded();
  for (let i = 0; i < GEM_BAG_LIMIT; ++i) createGemItem(original, { rarity: 'common', affixId: 'flat_atk' });
  for (const [slots, room, coins] of [[1, 0, 0], [0, 500, 350], [0, 10, 10], [0, 0, 0]]) {
    const p = structuredClone(original);
    p.gems.bag.length -= slots;
    p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT - room;
    const q = getTrialRewardPreview(p, last);
    assert.equal(q.freeSlots, slots);
    assert.equal(q.convertedCoins, coins);
    const r = settleRun(p, terminal(p, last, 'trial-limits', true));
    assert.ok(r.trial.isNew);
    assert.equal(Boolean(r.trial.gemId), Boolean(slots));
    assert.equal(r.trial.convertedCoins ?? 0, coins);
    assert.equal(p.gems.bag.length, GEM_BAG_LIMIT);
    assert.equal(getTrialRewardPreview(p, last).convertedCoins, 0);
    const again = reload(p).profile;
    again.gems.bag.shift();
    const replay = settleRun(again, terminal(again, last, 'trial-repeat', true));
    assert.equal(replay.trial.isNew, false);
    assert.equal(replay.trial.gemId, null);
  }
});

test('full city records fit synthetic save and transfer budgets without dropping route marks or enabling another payout', () => {
  const p = loaded();
  for (let n = 1; n <= last; ++n) {
    for (const id of DOCTRINE_IDS) p.doctrines.routes[id].stages.push(n);
    if (n > 200) {
      p.campaign.frontierMedals.push(n);
      if (n % 10 === 0 && n !== last) {
        p.campaign.frontierTrials.push(n);
        p.campaign.frontierFeats[n] = 3;
      }
    }
  }
  p.campaign.rematches = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [(i + 1) * 10, 3]));
  const s = terminal(p, last, 'trial-endless', true);
  assert.ok(settleRun(p, s).trial.isNew);
  p.campaign.frontierFeats[last] = 3;
  const restored = reload(p, s);
  assert.ok(enterEndless(restored.run).ok);
  for (let i = 0; i < 180; ++i) step(restored.run);
  assert.ok(validateRun(exportRun(restored.run)).ok);
  const token = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(token.ok);
  for (const original of [restored.profile, token.profile, compactTransferProfile(p)]) {
    const clean = validateProfile(original);
    assert.ok(clean.ok);
    const q = clean.value;
    assert.deepEqual(q.doctrines, p.doctrines);
    assert.deepEqual(q.campaign, p.campaign);
    const before = structuredClone(q);
    const state = structuredClone(restored.run);
    delete state.settlement;
    settleRun(q, state);
    assert.deepEqual(q, before);
  }
  for (const change of [
    q => q.campaign.frontierTrials.push(last), q => q.campaign.frontierTrials.push(last - 1),
    q => q.campaign.frontierMedals.push(last + 1), q => { q.campaign.frontierFeats[last] = 4; },
    q => { q.campaign.frontierFeats[last - 1] = 1; }, q => q.doctrines.routes.guard.stages.push(last),
  ]) {
    const invalid = structuredClone(p);
    change(invalid);
    assert.equal(validateProfile(invalid).ok, false);
  }
});

test('compare all four first-win recovery cores without changing gear, active route or entitlement', () => {
  const p = loaded();
  for (const n of [10, 210, 300, 301, '310', NaN, 999]) assert.equal(getRecoveryTrialChoices(p, n), null);
  const ids = [null, ...DOCTRINE_IDS];
  for (const stage of trials) {
    for (const active of ids) {
      assert.ok(configureDoctrine(p, { id: active }).ok);
      const previous = structuredClone(p);
      const choices = getRecoveryTrialChoices(p, stage);
      assert.deepEqual(p, previous);
      assert.deepEqual(choices.map(q => q.routeId), ids);
      assert.equal(choices.filter(q => q.selected).length, 1);
      assert.deepEqual(choices.find(q => q.selected), { ...getTrialRewardPreview(p, stage), selected: true });
      assert.equal(new Set(choices.map(q => q.affixId)).size, 4);
      assert.equal(new Set(choices.map(q => q.withMedalAffixId)).size, 4);
      for (const q of choices) {
        assert.ok(q.unlocked && !q.claimed && !q.full);
        const other = structuredClone(p);
        assert.ok(configureDoctrine(other, { id: q.routeId }).ok);
        assert.deepEqual(q, { ...getTrialRewardPreview(other, stage), selected: active === q.routeId });
      }
    }
    const s = terminal(p, stage, 'one-of-four-' + stage, true);
    const before = getTrialRewardPreview(p, stage);
    assert.ok(configureDoctrine(p, { id: null }).ok);
    const result = settleRun(p, s);
    assert.equal(result.trial.affixId, before.affixId);
    assert.ok(getRecoveryTrialChoices(p, stage).every(q => q.claimed && !q.convertedCoins));
  }
  const locked = loaded(300);
  assert.ok(getRecoveryTrialChoices(locked, 310).every(q => !q.unlocked));
});
