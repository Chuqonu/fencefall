import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile } from '../src/state.js';
import { TOTAL_STAGES } from '../src/shared.js';
import { GEM_AFFIX_IDS, RARITY_INDEX } from '../src/data/meta-catalog.js';
import { DOCTRINE_IDS, configureDoctrine, getDoctrineGoal, getDoctrineRewardPreview } from '../src/systems/doctrines.js';
import {
  getDoctrineRewardSources, getTrialRewardPreview, getTargetWashOptions, createGemItem, equipGem, GEM_BAG_LIMIT,
} from '../src/systems/progression.js';

function history(highest = TOTAL_STAGES, completed = false) {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = highest;
  p.campaign.selectedStage = Math.min(TOTAL_STAGES, highest + 1);
  for (let n = 1; n <= highest; ++n) {
    p.campaign.firstCleared['stage_' + n] = true;
    p.campaign.stars['stage_' + n] = 3;
    if (completed) for (const id of DOCTRINE_IDS) p.doctrines.routes[id].stages.push(n);
  }
  return p;
}
function checkPath(p, affixId, row) {
  const copy = structuredClone(p);
  const paid = copy.doctrines.routes[row.routeId].stages;
  assert.ok(!paid.includes(row.stage));
  assert.equal(row.nextStage, row.prerequisites[0] ?? row.stage);
  for (const stage of row.prerequisites) {
    assert.ok(stage !== row.stage && !paid.includes(stage));
    assert.equal(Math.ceil(stage / 10), row.chapter);
    assert.ok(stage <= Math.min(TOTAL_STAGES, p.campaign.highestCleared + 1));
    paid.push(stage);
  }
  const forecast = getDoctrineRewardPreview(copy, row.routeId, row.stage);
  assert.equal(forecast.affixId, affixId);
  assert.equal(forecast.gemRarity, row.gemRarity);
  assert.equal(forecast.chapterMedals, row.chapterMedals);
  assert.deepEqual(row.goal, getDoctrineGoal(row.routeId, row.stage).goal);
  paid.push(row.stage);
  assert.equal(getDoctrineRewardPreview(copy, row.routeId, row.stage), null);
}

test('all possible last medals can be found directly at exactly the advertised grade', () => {
  const p = history(TOTAL_STAGES, true);
  const targets = new Set();
  let checked = 0;
  for (const id of DOCTRINE_IDS) {
    const medals = p.doctrines.routes[id].stages;
    for (let stage = 1; stage <= TOTAL_STAGES; ++stage) {
      medals.splice(stage - 1, 1);
      const expected = getDoctrineRewardPreview(p, id, stage);
      const view = getDoctrineRewardSources(p, { affixId: expected.affixId, minRarity: expected.gemRarity });
      assert.ok(view.ok);
      assert.equal(view.immediateCount, 1);
      assert.equal(view.immediate.stage, stage);
      assert.equal(view.immediate.routeId, id);
      assert.equal(view.immediate.gemRarity, expected.gemRarity);
      assert.equal(view.immediate.chapterMedals, 10);
      assert.equal(view.planned, null);
      assert.equal(view.nextUnlock, null);
      targets.add(expected.affixId);
      ++checked;
      medals.splice(stage - 1, 0, stage);
    }
  }
  assert.equal(checked, TOTAL_STAGES * DOCTRINE_IDS.length);
  assert.equal(targets.size, 14);
  for (const affixId of targets) {
    const q = getDoctrineRewardSources(p, { affixId });
    assert.equal(q.immediate, null);
    assert.equal(q.planned, null);
  }
});

test('reserve a map for the fifth or tenth route medal and recompute immediately after the milestone', () => {
  const p = history(TOTAL_STAGES, true);
  p.doctrines.routes.breach.stages = p.doctrines.routes.breach.stages.filter((n) => n < 191 || n > 200);
  const earned = p.doctrines.routes.breach.stages;
  const request = { affixId: 'gun_pierce' };
  const q = getDoctrineRewardSources(p, request);
  assert.equal(q.immediate.gemRarity, 'mythic');
  assert.equal(q.planned.gemRarity, 'supreme');
  assert.equal(q.planned.chapterMedals, 5);
  assert.deepEqual(q.planned.prerequisites, [192, 193, 194, 195]);
  checkPath(p, request.affixId, q.planned);
  const onlySupreme = getDoctrineRewardSources(p, { ...request, minRarity: 'supreme' });
  assert.equal(onlySupreme.immediate, null);
  assert.deepEqual(onlySupreme.planned, q.planned);
  earned.push(...q.planned.prerequisites);
  const fifth = getDoctrineRewardSources(p, request);
  assert.equal(fifth.immediate.chapterMedals, 5);
  assert.equal(fifth.immediate.gemRarity, 'supreme');
  assert.equal(fifth.immediate.stage, 191);
  assert.equal(fifth.planned, null);
  earned.push(191);
  const after = getDoctrineRewardSources(p, request);
  assert.equal(after.immediate.stage, 196);
  assert.equal(after.immediate.gemRarity, 'mythic');
  assert.equal(after.planned.chapterMedals, 10);
  assert.deepEqual(after.planned.prerequisites, [197, 198, 199, 200]);
  checkPath(p, request.affixId, after.planned);
});

test('a fifth medal can change the entire pool and a sixth can restore the requested affix', () => {
  const p = history(TOTAL_STAGES, true);
  p.doctrines.routes.breach.stages = p.doctrines.routes.breach.stages.filter((n) => n > 10 || [2, 3, 4, 8].includes(n));
  const q = getDoctrineRewardSources(p, { affixId: 'crit_rate' });
  assert.equal(q.immediate, null);
  assert.equal(q.planned.chapterMedals, 6);
  assert.equal(q.planned.stage, 1);
  assert.deepEqual(q.planned.prerequisites, [5]);
  checkPath(p, 'crit_rate', q.planned);
  assert.equal(getDoctrineRewardPreview(p, 'breach', 1).affixId, 'gun_pierce');
  p.doctrines.routes.breach.stages.push(5);
  assert.equal(getDoctrineRewardSources(p, { affixId: 'crit_rate' }).immediate.stage, 1);
});

test('rank by guaranteed grade, selected map, active route and earliest remaining stage', () => {
  const p = history(210);
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  p.campaign.selectedStage = 205;
  const view = () => getDoctrineRewardSources(p, { affixId: 'skill_cdr' });
  assert.equal(view().immediate.stage, 205);
  assert.equal(view().immediate.routeId, 'guard');
  p.campaign.selectedStage = 40;
  assert.equal(view().immediate.routeId, 'arc');
  assert.equal(view().immediate.stage, 151);
  p.doctrines.routes.guard.stages.push(161, 162, 163, 164);
  const q = view();
  assert.equal(q.immediate.gemRarity, 'supreme');
  assert.equal(q.immediate.routeId, 'guard');
  checkPath(p, 'skill_cdr', q.immediate);
});

test('a rookie must first finish a battle, and a route cannot recommend an inaccessible stage', () => {
  const p = history(0);
  const fresh = getDoctrineRewardSources(p, { affixId: 'crit_rate' });
  assert.equal(fresh.unlocked, false);
  assert.equal(fresh.immediate, null);
  assert.equal(fresh.planned, null);
  assert.equal(fresh.nextUnlock.nextStage, null);
  p.doctrines.debriefed = true;
  const firstLoss = getDoctrineRewardSources(p, { affixId: 'crit_rate' });
  assert.equal(firstLoss.unlocked, true);
  assert.equal(firstLoss.immediate.stage, 1);
  assert.equal(firstLoss.planned, null);
  assert.ok(firstLoss.nextUnlock.requiredClears > 0);
  const mid = history(2);
  const q = getDoctrineRewardSources(mid, { affixId: 'gun_volley' });
  assert.equal(q.minRarity, 'rare');
  assert.equal(q.immediate, null);
  assert.equal(q.planned, null);
  assert.equal(q.nextUnlock.chapterMedals, 5);
  assert.equal(q.nextUnlock.unlockAfter, 4);
  assert.equal(q.nextUnlock.requiredClears, 2);
  assert.equal(q.nextUnlock.nextStage, null);
});

test('trial rewards distinguish winning, same-run medals and collecting the medal in an ordinary clear first', () => {
  const p = history(250);
  const find = (affixId) => getDoctrineRewardSources(p, { affixId }).trials
    .find((row) => row.stage === 250 && row.routeId === 'breach');
  assert.equal(find('crit_dmg').condition, 'medalFirst');
  assert.equal(find('gun_pierce').condition, 'withMedal');
  p.doctrines.routes.breach.stages.push(250);
  assert.equal(find('crit_dmg').condition, 'win');
  assert.equal(find('gun_pierce'), undefined);
  p.campaign.frontierTrials.push(250);
  assert.equal(find('crit_dmg'), undefined);
  const old = history(200);
  const future = getDoctrineRewardSources(old, { affixId: 'opening_draft' });
  assert.equal(future.trials.length, 0);
  assert.equal(future.trialUnlock.stage, 210);
  assert.equal(future.trialUnlock.routeId, null);
  assert.equal(future.trialUnlock.requiredClears, 10);
  assert.equal(future.wash.nextStage, 201);
  const completed = history(TOTAL_STAGES);
  for (const id of [null, ...DOCTRINE_IDS]) {
    assert.ok(configureDoctrine(completed, { id }).ok);
    for (let stage = 210; stage <= TOTAL_STAGES; stage += 10) {
      const forecast = getTrialRewardPreview(completed, stage);
      for (const affixId of [forecast.affixId, forecast.withMedalAffixId]) {
        const row = getDoctrineRewardSources(completed, { affixId }).trials
          .find((r) => r.routeId === id && r.stage === stage);
        assert.equal(row?.gemRarity, 'supreme');
        assert.equal(row?.withMedalAffixId, forecast.withMedalAffixId);
      }
    }
  }
});

test('all 36 workshop targets use a matching spare and the exact existing confirmation offer', () => {
  const p = history(TOTAL_STAGES, true);
  for (const key of Object.keys(p.currencies)) p.currencies[key] = 1e7;
  p.currency = p.currencies.coins;
  for (const affixId of GEM_AFFIX_IDS) createGemItem(p, { affixId, rarity: 'supreme' });
  const original = structuredClone(p);
  for (const affixId of GEM_AFFIX_IDS) {
    const q = getDoctrineRewardSources(p, { affixId, minRarity: 'supreme' });
    assert.equal(q.owned, 1);
    assert.equal(q.ownedAtTier, 1);
    assert.ok(q.wash.unlocked && q.wash.offer.affordable);
    assert.equal(q.wash.offer.affixId, affixId);
    const expected = getTargetWashOptions(p, q.wash.offer.gemId).options.find((item) => item.affixId === affixId);
    assert.deepEqual(q.wash.offer, expected);
  }
  assert.deepEqual(p, original);
});

test('a full bag is flagged without changing prize forecasts or suggesting equipped, locked, or pending stones', () => {
  const p = history(201);
  const request = { affixId: 'opening_draft', minRarity: 'epic' };
  const marked = [];
  for (let i = 0; i < 3; ++i) marked.push(createGemItem(p, { affixId: 'skill_cdr', rarity: 'supreme' }));
  assert.ok(equipGem(p, 'glyph', 0, marked[0].id, 2).ok);
  marked[1].locked = true;
  marked[2].pendingWash = { affixId: 'opening_draft', value: 1 };
  const empty = getDoctrineRewardSources(p, request);
  assert.equal(empty.wash.offer, null);
  assert.equal(empty.wash.minRarity, 'mythic');
  assert.equal(empty.wash.routeId, 'guard');
  assert.equal(empty.wash.frontier, true);
  assert.equal(empty.wash.required, 3);
  assert.equal(empty.wash.unlocked, false);
  const spare = createGemItem(p, { affixId: 'skill_cdr', rarity: 'mythic' });
  while (p.gems.bag.length < GEM_BAG_LIMIT) createGemItem(p, { affixId: 'crit_rate', rarity: 'common' });
  const before = structuredClone(p);
  const q = getDoctrineRewardSources(p, request);
  assert.ok(q.full);
  assert.equal(q.freeSlots, 0);
  assert.equal(q.wash.sourceCount, 1);
  assert.equal(q.wash.offer.gemId, spare.id);
  assert.equal(q.wash.offer.reason, 'doctrineLocked');
  assert.ok(RARITY_INDEX[q.minRarity] >= RARITY_INDEX.mythic);
  assert.deepEqual(q.trialUnlock, { ...empty.trialUnlock, freeSlots: 0, full: true, convertedCoins: 350 });
  assert.deepEqual(p, before);
});

test('invalid grade, inherited keys and invalid progression cannot generate a path', () => {
  const p = history(200);
  for (const affixId of ['__proto__', 'toString', null, '', true]) {
    assert.equal(getDoctrineRewardSources(p, { affixId }).reason, 'invalidAffix');
  }
  for (const minRarity of ['bad', 'constructor', 1, null, []]) {
    assert.equal(getDoctrineRewardSources(p, { affixId: 'crit_rate', minRarity }).reason, 'invalidRarity');
  }
  p.doctrines.routes.arc.stages = [1, 1];
  assert.equal(getDoctrineRewardSources(p, { affixId: 'crit_rate' }).reason, 'invalidProfile');
});
