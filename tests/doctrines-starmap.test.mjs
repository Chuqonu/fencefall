import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/state.js';
import { STAGES_PER_CHAPTER, TOTAL_STAGES } from '../src/shared.js';
import { totalStarsEarned, getRecordedStars, chapterStarsEarned, stageClearRecord } from '../src/data/expeditions.js';
import { isRematchUnlocked } from '../src/data/rematch.js';
import { isFrontierTrialUnlocked } from '../src/data/frontier.js';
import { claimChapterStarChest, computeNextMilestone, getChapterStars, settleRun } from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';

const fresh = () => createProfile('zh', { nowMs: 1700000000000 });
function roundTrip(p) {
  const entries = new Map();
  const result = importSave(exportSave(p, null), {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  });
  assert.ok(result.ok, result.reason);
  return result.profile;
}

test('a lower canonical entry and a higher numeric one count as one clear in the map, chest and save', () => {
  const p = fresh();
  Object.assign(p.campaign, {
    highestCleared: 10, selectedStage: 10,
    stars: { stage_1: 3, 1: 3, stage_2: 2, 2: 1, 3: 2, stage_10: 0, 10: 3 },
    firstCleared: { stage_1: false, 1: true, 2: false, stage_2: true, 3: false, 10: true },
    claimedChapterChests: { '1_10': true }, claimedStageKeys: { 5: true },
  });
  for (const q of [p, roundTrip(p)]) {
    assert.equal(getRecordedStars(q, 10), 3);
    assert.equal(stageClearRecord(q, 10).stars, 3);
    assert.equal(totalStarsEarned(q), 10);
    assert.equal(chapterStarsEarned(q, 0), 10);
    assert.equal(getChapterStars(q, 0), 10);
    assert.ok(isRematchUnlocked(q, 10));
    assert.ok(computeNextMilestone(q, 10).starChest.claimable);
    assert.equal(claimChapterStarChest(q, 0, 20).reason, 'insufficientStars');
    assert.ok(claimChapterStarChest(q, 0, 10).ok);
    assert.equal(claimChapterStarChest(roundTrip(q), 0, 10).reason, 'alreadyClaimed');
  }
  const merged = roundTrip(p);
  assert.deepEqual(merged.campaign.stars, { stage_1: 3, stage_2: 2, stage_3: 2, stage_10: 3 });
  assert.deepEqual(merged.campaign.firstCleared, { stage_1: true, stage_2: true, stage_3: false, stage_10: true });
  assert.deepEqual(merged.campaign.claimedStageKeys, { 5: true });
  assert.deepEqual(merged.campaign.claimedChapterChests, { '1_10': true, '0_10': true });
  assert.deepEqual(roundTrip(merged), merged);
});

test('victory keeps the historic high star count and removes only that stage’s numeric aliases', () => {
  const p = fresh();
  p.campaign.highestCleared = 200;
  p.campaign.stars = { 1: 3, stage_1: 1, 200: 3, stage_200: 0 };
  p.campaign.firstCleared = { 1: true, stage_200: false, 200: true };
  const result = settleRun(p, {
    runId: 'preserve-best', stageNumber: 200, phase: 'victory', time: 121,
    wave: { current: 20, cleared: 20 }, fence: { hp: 10, maxHp: 100 },
  });
  assert.equal(result.isFirstClear, false);
  assert.equal(result.firstClearBonus, null);
  assert.ok(result.stars < 3);
  assert.equal(p.campaign.stars.stage_200, 3);
  assert.ok(p.campaign.firstCleared.stage_200);
  assert.equal(p.campaign.stars[200], undefined);
  assert.equal(p.campaign.firstCleared[200], undefined);
  assert.equal(p.campaign.stars[1], 3);
  assert.equal(getChapterStars(p, 19), 3);
  assert.equal(totalStarsEarned(p), 6);
});

test('a maximum mixed-key campaign survives compact transfer without enabling extra rewards or invented stars', () => {
  const p = fresh();
  p.campaign.highestCleared = TOTAL_STAGES;
  assert.equal(getChapterStars(p, 0), 0);
  assert.equal(claimChapterStarChest(p, 0, 10).reason, 'insufficientStars');
  assert.equal(totalStarsEarned(p), 0);
  for (let stage = 1; stage <= TOTAL_STAGES; ++stage) {
    p.campaign.stars['stage_' + stage] = 0;
    p.campaign.stars[stage] = 3;
    p.campaign.firstCleared['stage_' + stage] = false;
    p.campaign.firstCleared[stage] = false;
    if (stage % STAGES_PER_CHAPTER === 0) {
      if (stage <= 200) {
        assert.ok(isRematchUnlocked(p, stage));
        (p.campaign.rematches ??= {})[stage] = 3;
      } else {
        assert.ok(isFrontierTrialUnlocked(p, stage));
        p.campaign.frontierTrials.push(stage);
        p.campaign.frontierFeats[stage] = 3;
      }
    }
  }
  const clean = roundTrip(p);
  assert.equal(Object.keys(clean.campaign.stars).length, TOTAL_STAGES);
  assert.equal(totalStarsEarned(clean), TOTAL_STAGES * 3);
  for (let i = 0; i < TOTAL_STAGES / STAGES_PER_CHAPTER; ++i) assert.equal(getChapterStars(clean, i), 30);
  const token = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(token.ok);
  for (const data of [compactTransferProfile(p), token.profile]) {
    assert.deepEqual(validateProfile(data).value.campaign, clean.campaign);
  }
  for (const invalid of [-1, 4, Infinity, 1.5, '2', true, []]) {
    const bad = structuredClone(p);
    bad.campaign.stars.stage_200 = invalid;
    assert.equal(validateProfile(bad).ok, false);
  }
});

test('v1 to v3 merge sparse expedition records and never fabricate one star from clears alone', () => {
  for (const version of [1, 2, 3]) {
    const loaded = validateProfile({
      version, currency: 7,
      expeditions: {
        stage_1: { clears: 1 }, stage_2: { stars: 2 }, 2: { stars: 3 },
        stage_4: { clears: 0, stars: 4 }, stage_5: { stars: 1.5 }, stage_6: { stars: '3' },
        10: { clears: 1 }, stage_20: { clears: 0, stars: 2 }, 20: { stars: 1 },
        stage_200: { clears: 'Infinity' }, stage_299: { clears: true },
      },
    });
    assert.ok(loaded.ok);
    const p = loaded.value;
    assert.equal(totalStarsEarned(p), 5);
    assert.equal(getChapterStars(p, 0), 3);
    assert.equal(getChapterStars(p, 1), 2);
    assert.ok(isRematchUnlocked(p, 10));
    assert.ok(isRematchUnlocked(p, 20));
    assert.equal(p.campaign.highestCleared, 20);
    assert.equal(stageClearRecord(p, 1).stars, 0);
    assert.deepEqual(roundTrip(p), p);
  }
});
