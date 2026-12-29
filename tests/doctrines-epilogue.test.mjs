import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, enterEndless, exportRun, startRun, step } from '../src/engine.js';
import { TOTAL_STAGES, STAGES_PER_CHAPTER } from '../src/shared.js';
import { getGemAffixValue } from '../src/data/meta-catalog.js';
import { getStageSpec, highestUnlockedStage } from '../src/data/expeditions.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import { configureDoctrine, DOCTRINE_IDS, getDoctrineRewardPreview } from '../src/systems/doctrines.js';
import { getImprintView, getTrialRewardPreview, settleRun, claimChapterStarChest,
  claimStageKeyMilestone, computeNextMilestone } from '../src/systems/progression.js';
import { validateRun, validateProfile, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile } from '../src/account.js';

const first = 261;
const last = 300;
function history(prior) {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = p.campaign.selectedStage = prior;
  p.settings.expedition = 'stage_' + prior;
  p.best.endless = { wave: 37, kills: 1024 };
  for (let n = 1; n <= prior; n++) {
    p.campaign.stars['stage_' + n] = 3;
    p.campaign.firstCleared['stage_' + n] = true;
    if (n % 5 === 0) p.campaign.claimedStageKeys[n] = true;
    if (n % STAGES_PER_CHAPTER === 0) {
      for (const stars of [10, 20, 30]) p.campaign.claimedChapterChests[(n / 10 - 1) + '_' + stars] = true;
    }
  }
  if (prior === 200) {
    delete p.doctrines;
    delete p.blueprints;
    delete p.campaign.frontierTrials;
    delete p.campaign.frontierMedals;
  }
  delete p.campaign.frontierFeats;
  return p;
}

function pass(p, n, runId, trial = false) {
  // A terminal fixture checks transition boundaries independently of the
  // live continuation script, which actually plays all 20 waves.
  const s = startRun({ stage: n, profile: p, runId, seed: 42, trial });
  s.phase = 'victory';
  s.wave.current = s.wave.cleared = 20;
  s.time = 150;
  s.kills = 345;
  return s;
}

function reload(profile, run = null) {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  };
  const imported = importSave(exportSave(profile, run), storage);
  assert.ok(imported.ok, imported.reason);
  return imported;
}

test('both old endings remain replayable, preserve their Endless records and unlock the immediate successor', () => {
  for (const prior of [200, 260]) {
    const old = history(prior);
    const migrated = validateProfile(old);
    assert.ok(migrated.ok);
    assert.deepEqual(migrated.value.campaign.frontierFeats, {});
    const p = reload(migrated.value).profile;
    assert.deepEqual(p, migrated.value);
    assert.equal(highestUnlockedStage(p), prior + 1);
    assert.equal(p.campaign.selectedStage, prior);
    const repeat = settleRun(p, pass(p, prior, 'replay-' + prior));
    assert.equal(repeat.isFirstClear, false);
    assert.equal(repeat.firstClearBonus, null);
    const earned = settleRun(p, pass(p, prior + 1, 'advance-' + prior));
    assert.equal(earned.isFirstClear, true);
    assert.ok(earned.firstClearBonus.coins > 0);
    assert.equal(p.campaign.highestCleared, prior + 1);
    assert.deepEqual(p.best.endless, old.best.endless);
  }
});

test('the four later chapters each pay three chests and two key milestones once, and catch-up unlocks every pattern', () => {
  assert.ok(TOTAL_STAGES >= last);
  let p = validateProfile(history(first - 1)).value;
  const expectedAdvanced = [265, 270, 275, 280, 290, 300];
  for (let stage = first; stage <= last; stage++) {
    assert.equal(highestUnlockedStage(p), stage);
    assert.equal(getStageSpec(stage).stage, stage);
    // The lobby keeps an old active selection until the player chooses
    // the newly unlocked stage, then the normal clear advances the picker.
    if (stage === first) {
      p.campaign.selectedStage = stage;
      p.settings.expedition = 'stage_' + stage;
    }
    assert.equal(p.campaign.selectedStage, stage);
    assert.equal(getTrialRewardPreview(p, stage)?.unlocked ?? false, false);
    const id = 'expansion-clear-' + stage;
    const s = pass(p, stage, id);
    const firstClear = settleRun(p, s);
    assert.ok(firstClear.isFirstClear && firstClear.firstClearBonus.coins > 0);
    assert.equal(p.campaign.stars['stage_' + stage], 3);
    assert.equal(p.campaign.selectedStage, Math.min(TOTAL_STAGES, stage + 1));
    assert.equal(getImprintView(p).patterns.filter((pattern) => pattern.advanced).length,
      expectedAdvanced.filter((n) => n <= stage).length);
    assert.equal(p.campaign.frontierTrials.length, 0);
    const after = structuredClone(p);
    assert.equal(settleRun(p, s), firstClear);
    assert.deepEqual(p, after);
    if (stage % 5 === 0) {
      assert.equal(computeNextMilestone(p, stage).stageKey.targetStage, stage);
      assert.ok(claimStageKeyMilestone(p, stage).ok);
      assert.equal(claimStageKeyMilestone(p, stage).reason, 'alreadyClaimed');
    }
    if (stage % STAGES_PER_CHAPTER === 0) {
      assert.ok(getFrontierTrial(stage));
      assert.equal(getTrialRewardPreview(p, stage).unlocked, true);
      const chapter = stage / STAGES_PER_CHAPTER - 1;
      for (const stars of [10, 20, 30]) {
        assert.ok(claimChapterStarChest(p, chapter, stars).ok);
        assert.equal(claimChapterStarChest(p, chapter, stars).reason, 'alreadyClaimed');
      }
      p = reload(p, exportRun(s)).profile;
      const compact = validateProfile(compactTransferProfile(p));
      assert.ok(compact.ok);
      const duplicate = settleRun(compact.value, pass(compact.value, stage, id));
      assert.equal(duplicate.coins, 0);
      assert.deepEqual(compact.value.campaign, p.campaign);
    }
  }
  if (TOTAL_STAGES === last) assert.deepEqual(computeNextMilestone(p, last), { starChest: null, stageKey: null });
});

test('each later trial awards a distinct non-overlapping Supreme affix for each loadout', () => {
  for (const id of [null, ...DOCTRINE_IDS]) {
    const p = validateProfile(history(last)).value;
    assert.ok(configureDoctrine(p, { id }).ok);
    const received = new Set();
    for (const stage of [270, 280, 290, 300]) {
      const forecast = getTrialRewardPreview(p, stage);
      assert.ok(forecast.unlocked && !forecast.claimed);
      assert.notEqual(getGemAffixValue(forecast.affixId, 'supreme'), null);
      assert.ok(!received.has(forecast.affixId));
      received.add(forecast.affixId);
      const medal = getDoctrineRewardPreview(p, id, stage);
      if (medal) assert.notEqual(forecast.withMedalAffixId, medal.affixId);
      const run = pass(p, stage, 'trial-open-' + stage, true);
      const won = settleRun(p, run);
      assert.ok(won.trial.isNew);
      assert.equal(won.trial.affixId, forecast.affixId);
      const repeated = settleRun(p, pass(p, stage, 'trial-again-' + stage, true));
      assert.equal(repeated.trial.isNew, false);
      assert.equal(repeated.trial.gemId, null);
    }
    assert.equal(received.size, 4);
    assert.ok(validateProfile(p).ok);
  }
});

test('the new final trial survives a refresh, then Endless wave 21 cannot reopen the reward', () => {
  const p = validateProfile(history(last)).value;
  assert.ok(configureDoctrine(p, { id: 'guard', picks: [0, 1, 0, 1] }).ok);
  const victory = pass(p, last, 'final-endless', true);
  const firstReward = settleRun(p, victory);
  assert.ok(firstReward.trial.isNew);
  const loaded = reload(p, exportRun(victory));
  const before = structuredClone(loaded.profile);
  assert.ok(enterEndless(loaded.run).ok);
  assert.equal(loaded.run.trial, false);
  for (let i = 0; i < 180; i++) step(loaded.run);
  assert.ok(loaded.run.wave.current >= 21);
  assert.ok(validateRun(exportRun(loaded.run)).ok);
  assert.equal(settleRun(loaded.profile, loaded.run).trial.gemId, firstReward.trial.gemId);
  assert.deepEqual(loaded.profile, before);
  delete loaded.run.settlement;
  assert.equal(settleRun(null, loaded.run).coins, 0);
  const detached = validateProfile(compactTransferProfile(loaded.profile)).value;
  const held = structuredClone(detached);
  assert.equal(settleRun(detached, loaded.run).coins, 0);
  assert.deepEqual(detached, held);
});
