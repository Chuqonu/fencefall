import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, exportRun, triggerOverdrive } from '../src/engine.js';
import { getSlotReinforceCost } from '../src/data/meta-catalog.js';
import { TOTAL_STAGES, GEAR_SLOTS } from '../src/shared.js';
import {
  configureDoctrine, getDoctrineView, getDoctrineRewardPreview, createDoctrines, DOCTRINE_IDS, DOCTRINES,
} from '../src/systems/doctrines.js';
import {
  settleRun, computeMetaStats, previewTraining, applyTraining, reinforceGearSlot,
  upgradeBastion, upgradeSkill, getStageBaseRewards, claimStageKeyMilestone, claimChapterStarChest,
  previewAutoEquipGear, autoEquipBestGear, autoFillGemPage, clearGemPage, createGearItem, createGemItem, equipGem, getActionableBadges,
  salvageAllLowerGear, setActiveGemPage, unequipGem, getTrialRewardPreview, GEM_BAG_LIMIT,
} from '../src/systems/progression.js';
import {
  PROFILE_KEY, RUN_KEY, exportSave, importSave, loadProfile, loadRun, validateProfile, migrateProfile,
} from '../src/storage.js';
import { encodeSyncToken, decodeSyncToken } from '../src/account.js';

const timestamp = 1700000000000;
function store() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
}

function completed(profile, stage, runId, result = 'victory', uses = 2) {
  const s = startRun({ profile, stage, runId, seed: 42, difficulty: 'normal' });
  if (uses >= 2 && stage >= 101) {
    s.learnedSkills = ['armored_car', 'dry_ice'];
    uses = 4;
  }
  for (let i = 0; i < uses; i++) {
    s.wave.current = uses === 4 ? (i + 1) * 5 : i === 0 ? 15 : 20;
    s.overdrive.charge = 100;
    s.overdrive.activeTimer = 0;
    assert.ok(triggerOverdrive(s).ok);
  }
  s.time = 121;
  s.kills = 132;
  s.phase = result;
  s.wave.current = s.wave.cleared = 20;
  return s;
}

function funds() {
  const p = createProfile('zh', { nowMs: timestamp });
  p.commander.level = 150;
  for (const k of Object.keys(p.currencies)) p.currencies[k] = 1e9;
  p.currency = p.currencies.coins;
  return p;
}

test('v1–v4 synthetic saves migrate idempotently, preserving star history and the old ending', () => {
  for (const version of [1, 2, 3]) {
    const v = { version, currency: 230, language: 'zh', muted: true, speed: 2,
      expeditions: { stage_1: { clears: 1, stars: 3 }, stage_200: { clears: 2, stars: 2 } },
      permanent: { damage: 3 }, settledRuns: ['paid-11'] };
    const a = migrateProfile(v);
    assert.equal(a.campaign.highestCleared, 200);
    assert.deepEqual(a.doctrines, createDoctrines());
    assert.deepEqual(migrateProfile(a), a);
    const b = validateProfile(a);
    assert.equal(b.ok, true, b.reason);
    assert.deepEqual(validateProfile(b.value).value, b.value);
  }
  const p = funds();
  p.campaign.highestCleared = p.campaign.selectedStage = 200;
  p.campaign.stars.stage_200 = 3;
  p.campaign.firstCleared.stage_200 = true;
  delete p.doctrines;
  delete p.campaign.frontierMedals;
  delete p.campaign.frontierTrials;
  const memory = store();
  memory.setItem(PROFILE_KEY, JSON.stringify(p));
  const loaded = loadProfile(memory);
  const info = getDoctrineView(loaded, 201);
  assert.equal(info.active, null);
  assert.equal(info.unlocked, true);
  assert.deepEqual(info.routes[0].nodes.map((n) => n.unlocked), [true, true, true, false]);
  assert.deepEqual(loaded.campaign, { ...p.campaign, frontierMedals: [], frontierTrials: [] });
  assert.deepEqual(loaded.currencies, p.currencies);
  assert.equal(computeMetaStats(loaded).baseAtk, computeMetaStats(p).baseAtk);
  assert.equal(settleRun(loaded, completed(loaded, 200, 'repeat200')).isFirstClear, false);
  assert.equal(loaded.campaign.selectedStage, 201);
});

test('only a finished battle unlocks doctrine use, and a defeat never issues a medal', () => {
  const p = createProfile();
  settleRun(p, completed(p, 1, 'leave', 'abandon'));
  assert.equal(getDoctrineView(p, 1).unlocked, false);
  settleRun(p, completed(p, 1, 'loss', 'defeat'));
  assert.ok(configureDoctrine(p, { id: 'guard' }).ok);
  assert.deepEqual(computeMetaStats(p).doctrine.picks, [-1, -1, -1, -1]);
  const lost = settleRun(p, completed(p, 1, 'loss2', 'defeat'));
  assert.equal(lost.doctrine.earned, false);
  assert.equal(lost.doctrine.medals, 0);
  const miss = settleRun(p, completed(p, 1, 'miss', 'victory', 1));
  assert.equal(miss.doctrine.earned, false);
  assert.equal(miss.isFirstClear, true);
  const hit = settleRun(p, completed(p, 1, 'hit'));
  assert.equal(hit.doctrine.isNew, true);
  assert.equal(hit.isFirstClear, false);
  assert.deepEqual(hit.doctrine.unlockedNodes, [0]);
  assert.equal(hit.doctrine.gemId, hit.gemDrops[0].id);
  assert.equal(hit.doctrine.affixId, hit.gemDrops[0].affixId);
});

test('medal, 5/10 chapter focus, first clear and frontier branch persist exactly once through export, retry and transfer', () => {
  const p = funds();
  p.campaign.highestCleared = 200;
  p.campaign.selectedStage = 201;
  assert.ok(configureDoctrine(p, { id: 'guard', page: 2, picks: [1, 1, 1, 0] }).ok);
  let last;
  for (let stage = 201; stage <= 210; ++stage) {
    last = completed(p, stage, 'medal-' + stage);
    const s = settleRun(p, last);
    assert.equal(s.isFirstClear, true);
    assert.equal(s.doctrine.isNew, true);
    assert.equal(s.doctrine.chapterMedals, stage - 200);
    assert.equal(s.doctrine.chapterComplete, stage === 210);
    assert.equal(s.doctrine.gemId, s.gemDrops[0].id);
    assert.ok(DOCTRINES.guard.affixes.includes(s.doctrine.affixId));
    if (stage === 205 || stage === 210) assert.equal(s.doctrine.gemRarity, 'supreme');
    if (stage === 203) assert.deepEqual(s.doctrine.unlockedNodes, [3]);
    assert.equal(configureDoctrine(p, { id: 'guard', picks: [1, 1, 1, 1] }).ok, stage >= 203);
    assert.deepEqual(settleRun(p, last), s);
  }
  assert.ok(claimChapterStarChest(p, 20, 30).ok);
  assert.ok(claimStageKeyMilestone(p, 210).ok);
  const memory = store();
  const payload = exportSave(p, exportRun(last));
  assert.equal(importSave(payload, memory).ok, true);
  const loaded = loadProfile(memory);
  const victory = loadRun(memory);
  const saved = structuredClone(loaded);
  assert.equal(settleRun(loaded, victory).doctrine.medals, 10);
  assert.deepEqual(loaded, saved);
  assert.equal(claimChapterStarChest(loaded, 20, 30).ok, false);
  assert.equal(claimStageKeyMilestone(loaded, 210).ok, false);
  const token = encodeSyncToken(null, loaded);
  const transfer = decodeSyncToken(token);
  assert.ok(transfer.ok);
  const next = validateProfile(transfer.profile).value;
  assert.deepEqual(next.doctrines, p.doctrines);
  const duplicate = settleRun(next, completed(next, 210, 'medal-210'));
  assert.equal(duplicate.coins, 0);
  assert.deepEqual(next.currencies, p.currencies);
  const replay = settleRun(next, completed(next, 210, 'repeat-210'));
  assert.equal(replay.doctrine.isNew, false);
  assert.equal(replay.doctrine.gemId, null);
  assert.equal(replay.doctrine.medals, 10);
  assert.equal(replay.isFirstClear, false);
  assert.ok(replay.coins > 0);
});

test('endless runs keep the original reward or skip settlement entirely, even with no ledger', () => {
  const p = createProfile();
  const win = completed(p, 1, 'win');
  const paid = settleRun(p, win);
  const before = structuredClone(p);
  win.endless = true;
  win.phase = 'defeat';
  assert.equal(settleRun(p, win), paid);
  const orphan = completed(p, 2, 'orphan');
  orphan.endless = true;
  assert.equal(settleRun(p, orphan).coins, 0);
  assert.deepEqual(p, before);
});

test('malformed doctrine imports are atomic and retain the good run and profile byte-for-byte', () => {
  const p = createProfile();
  p.campaign.highestCleared = 12;
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  const memory = store();
  const valid = exportSave(p, exportRun(startRun({ profile: p, stage: 12 })));
  assert.ok(importSave(valid, memory).ok);
  const before = [memory.getItem(PROFILE_KEY), memory.getItem(RUN_KEY)];
  for (const mutate of [
    (d) => { d.active = 'constructor'; }, (d) => { d.active = 1; },
    (d) => { d.routes.breach.stages = [1, 1]; }, (d) => { d.routes.arc.stages = [13]; },
    (d) => { d.routes.arc.stages = [TOTAL_STAGES + 1]; }, (d) => { d.routes.guard.picks = [0, 0, 0, 1]; },
    (d) => { d.routes.arc.picks = [0, 1, 2]; }, (d) => { d.routes.arc.page = -1; },
    (d) => { d.routes.arc.page = 0.5; }, (d) => { d.debriefed = 'yes'; },
    (d) => { delete d.routes.guard; },
  ]) {
    const copy = JSON.parse(valid);
    mutate(copy.profile.doctrines);
    assert.equal(importSave(JSON.stringify(copy), memory).ok, false);
    assert.deepEqual([memory.getItem(PROFILE_KEY), memory.getItem(RUN_KEY)], before);
  }
  for (const id of DOCTRINE_IDS) {
    const route = getDoctrineView(p, 10).routes.find((r) => r.id === id);
    route.picks[0] = 1;
    assert.equal(p.doctrines.routes[id].picks[0], 0);
  }
});

test('gear, skill and wall batches cost exactly the same as legal single upgrades, changing actual combat stats', () => {
  for (const req of [
    { kind: 'gear', id: 'boots', count: 150 }, { kind: 'wall', count: 150 },
    { kind: 'skill', id: 'gun', count: 50 }, { kind: 'skill', id: 'dry_ice', count: 14 },
    { kind: 'squad', count: 10 },
  ]) {
    const p = funds();
    const original = structuredClone(p);
    const quote = previewTraining(p, req);
    assert.ok(quote.ok);
    assert.deepEqual(p, original);
    const before = computeMetaStats(p);
    assert.deepEqual(applyTraining(p, { ...req, expected: quote }), quote);
    assert.equal(computeMetaStats(p).combatPower - before.combatPower, quote.powerGain);
    assert.ok(quote.powerGain > 0);
    for (const [id, slot] of Object.entries(quote.slots)) {
      for (let i = 0; i < slot.count; i++) {
        const single = req.kind === 'skill' ? upgradeSkill(original, id)
          : req.kind === 'wall' ? upgradeBastion(original) : reinforceGearSlot(original, id);
        assert.ok(single.ok);
      }
    }
    assert.deepEqual(p, original);
    assert.ok(validateProfile(p).ok);
  }
});

test('squad training balances lowest slots, honors commander and resource caps, and rejects stale or invalid quotes', () => {
  const p = createProfile();
  p.commander.level = 4;
  Object.assign(p.currencies, { coins: 50000, blueprints: 2 });
  p.currency = p.currencies.coins;
  for (const slot of GEAR_SLOTS) p.gear.slotLevels[slot] = 3;
  p.gear.slotLevels.boots = 0;
  const req = { kind: 'squad', count: 5 };
  const quote = previewTraining(p, req);
  assert.equal(quote.count, 2);
  assert.equal(quote.slots.boots.to, 2);
  p.currencies.blueprints = 50;
  const before = structuredClone(p);
  assert.equal(applyTraining(p, { ...req, expected: quote }).reason, 'staleTraining');
  for (const bad of [NaN, -1, 0, 1.2, 151, '2', Infinity]) {
    assert.equal(applyTraining(p, { ...req, count: bad }).ok, false);
  }
  assert.equal(applyTraining(p, { kind: 'gear', id: 'constructor', count: 1 }).ok, false);
  assert.deepEqual(before, p);
  const batch = applyTraining(p, req);
  assert.equal(batch.count, 9);
  assert.ok(GEAR_SLOTS.every((slot) => p.gear.slotLevels[slot] === 4));
  assert.equal(applyTraining(p, req).reason, 'commanderLevelCap');
  assert.ok(getStageBaseRewards(TOTAL_STAGES).coins > 0);
});

test('auto equip reflects each tactic and quick salvage keeps best alternative equipment plus manual locks', () => {
  const p = funds();
  p.campaign.highestCleared = 30;
  const parts = {};
  for (const [id, stat, value] of [
    ['breach', 'critChance', 0.05], ['arc', 'elem_electric', 0.14], ['guard', 'eliteBossDmgPct', 0.15],
  ]) {
    const part = createGearItem(p, { slot: 'helmet', rarity: 'epic' });
    part.subAffixes = [{ id: 'sub_' + stat, stat, value }];
    parts[id] = part;
  }
  const locked = createGearItem(p, { slot: 'helmet', rarity: 'common' });
  locked.locked = true;
  const spare = createGearItem(p, { slot: 'helmet', rarity: 'common' });
  for (const id of ['guard', 'arc', 'breach']) {
    assert.ok(configureDoctrine(p, { id }).ok);
    assert.equal(getActionableBadges(p).armoryGear, previewAutoEquipGear(p).gearChanged);
    const expected = previewAutoEquipGear(p, { mode: 'route' });
    assert.ok(expected.gearChanged > 0);
    assert.ok(autoEquipBestGear(p, { mode: 'route', expected }).ok);
    assert.equal(p.gear.equipped.helmet, parts[id].id);
    assert.equal(getActionableBadges(p).armoryGear, 0);
    salvageAllLowerGear(p);
    assert.ok(Object.values(parts).every((part) => p.gear.bag.includes(part)));
    assert.ok(p.gear.bag.includes(locked));
    assert.equal(p.gear.bag.includes(spare), false);
  }
});

test('linked gem presets remember deliberate page switches; invalid pages never clear or edit a neighboring preset', () => {
  const p = funds();
  p.campaign.highestCleared = 30;
  assert.ok(configureDoctrine(p, { id: 'breach', page: 0 }).ok);
  const gun = createGemItem(p, { rarity: 'epic', affixId: 'gun_pierce' });
  const status = createGemItem(p, { rarity: 'epic', affixId: 'debuff_dmg' });
  const ids = [];
  for (let i = 0; i < 4; ++i) {
    const g = createGemItem(p, { rarity: 'common', affixId: 'crit_rate' });
    g.locked = true;
    ids.push(g.id);
    assert.ok(equipGem(p, 'mark', i, g.id).ok);
  }
  assert.ok(autoFillGemPage(p).ok);
  assert.deepEqual(p.gems.pages[0].sockets.mark, [...ids, gun.id]);
  assert.equal(autoFillGemPage(p).reason, 'already_optimal');
  assert.ok(configureDoctrine(p, { id: 'arc', page: 0 }).ok);
  assert.ok(autoFillGemPage(p).ok);
  assert.deepEqual(p.gems.pages[0].sockets.mark, [...ids, status.id]);
  assert.ok(setActiveGemPage(p, 1).ok);
  assert.equal(p.doctrines.routes.arc.page, 1);
  assert.equal(p.doctrines.routes.breach.page, 0);
  assert.ok(configureDoctrine(p, { id: 'guard' }).ok);
  assert.ok(setActiveGemPage(p, 2).ok);
  assert.equal(p.doctrines.routes.guard.page, null);
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  assert.equal(p.gems.activePageIndex, 1);
  const valid = validateProfile(p);
  assert.ok(valid.ok);
  assert.equal(getDoctrineView(valid.value, 31).routes[1].page, 1);
  const before = structuredClone(p.gems);
  for (const invalid of [-1, 0.25, 3, '1', NaN, Infinity]) {
    assert.equal(setActiveGemPage(p, invalid).ok, false);
    assert.equal(clearGemPage(p, invalid).ok, false);
    assert.equal(autoFillGemPage(p, invalid).ok, false);
    assert.equal(equipGem(p, 'mark', 0, gun.id, invalid).ok, false);
    assert.equal(unequipGem(p, 'mark', 1, invalid).ok, false);
    assert.deepEqual(p.gems, before);
  }
});

test('elapsed time alone does not grant salvage and capped resources report only gains', () => {
  const p = funds();
  const idle = startRun({ profile: p, stage: 200 });
  idle.phase = 'abandon';
  idle.time = 20;
  const empty = settleRun(p, idle);
  assert.equal(empty.coins + empty.exp + empty.blueprints + empty.wallMats + empty.manuals, 0);
  const before = structuredClone(p.currencies);
  assert.equal(claimStageKeyMilestone(p, 5.5).ok, false);
  assert.equal(claimChapterStarChest(p, 0.1, 10).ok, false);
  assert.deepEqual(p.currencies, before);
  for (const key of Object.keys(p.currencies)) p.currencies[key] = 1e15;
  p.currency = p.currencies.coins;
  p.totalRuns = 1e10;
  p.totalKills = 1e15;
  const s = settleRun(p, completed(p, 5, 'cap'));
  for (const key of ['coins', 'blueprints', 'manuals', 'wallMats', 'keys', 'washSolvent', 'diamonds', 'exp']) {
    assert.equal(s[key], 0, key);
  }
  assert.ok(validateProfile(p).ok);
});

test('late slot costs are strictly increasing, protect the opening curve and never refund an existing level', () => {
  let previous = 0, total = 0;
  for (let level = 0; level < 150; ++level) {
    const price = getSlotReinforceCost(level).coins;
    const legacy = Math.round(60 + 35 * level + 2.6 * level * level);
    assert.ok(price > previous);
    if (level <= 15) assert.equal(price, legacy);
    else assert.ok(price <= legacy);
    previous = price;
    total += price;
  }
  assert.equal(total * 6, 15882672);
  assert.equal(getSlotReinforceCost(100).coins, 23780);
  const p = funds();
  p.gear.slotLevels.gloves = 150;
  const loaded = validateProfile(p).value;
  assert.equal(loaded.gear.slotLevels.gloves, 150);
  assert.equal(loaded.currencies.coins, p.currencies.coins);
  assert.equal(applyTraining(loaded, { kind: 'gear', id: 'gloves', count: 1 }).reason, 'maxLevel');
});

test('trial forecast is pure, handles a same-affix medal and reserves the final bag slot for the Supreme prize', () => {
  const p = createProfile();
  p.campaign.highestCleared = 250;
  assert.equal(getTrialRewardPreview(p, 249), null);
  assert.equal(getTrialRewardPreview(p, 250).unlocked, false);
  p.campaign.firstCleared.stage_250 = true;
  assert.ok(configureDoctrine(p, { id: 'guard' }).ok);
  const before = structuredClone(p);
  const preview = getTrialRewardPreview(p, 250);
  assert.deepEqual(preview, {
    stage: 250, routeId: 'guard', unlocked: true, claimed: false, rarity: 'supreme',
    affixId: 'skill_cdr', withMedalAffixId: 'wall_immunity', medalAffixId: 'skill_cdr',
    freeSlots: GEM_BAG_LIMIT, full: false, convertedCoins: 0,
  });
  assert.equal(getDoctrineRewardPreview(p, 'guard', 250).chapterMedals, 1);
  assert.deepEqual(p, before);
  const miss = completed(p, 250, 'miss', 'victory', 0);
  miss.trial = true;
  const single = settleRun(p, miss);
  assert.equal(single.trial.affixId, preview.affixId);
  assert.equal(single.doctrine.isNew, false);
  assert.equal(getTrialRewardPreview(p, 250).claimed, true);
  while (before.gems.bag.length < GEM_BAG_LIMIT - 1) createGemItem(before, { rarity: 'epic' });
  assert.equal(getTrialRewardPreview(before, 250).freeSlots, 1);
  const win = completed(before, 250, 'double');
  win.trial = true;
  const double = settleRun(before, win);
  assert.equal(double.trial.affixId, preview.withMedalAffixId);
  assert.equal(double.doctrine.affixId, preview.medalAffixId);
  assert.equal(double.trial.gemId, before.gems.bag.at(-1).id);
  assert.equal(double.doctrine.gemId, null);
  assert.ok(double.doctrine.convertedCoins > 0);
  assert.equal(getDoctrineRewardPreview(before, 'guard', 250), null);
  const full = getTrialRewardPreview(before, 260);
  assert.equal(full.full, true);
  assert.equal(full.convertedCoins, 350);
  before.currency = before.currencies.coins = 1e15 - 30;
  assert.equal(getTrialRewardPreview(before, 260).convertedCoins, 30);
});

test('all legal run IDs are payable once and serializable even when unsuitable for JSON ledger keys', () => {
  const p = createProfile();
  for (const id of ['prototype', '__proto__', 'constructor', 'toString', 'a'.repeat(96)]) {
    const win = completed(p, 1, id);
    const fresh = structuredClone(win);
    assert.ok(settleRun(p, win).coins > 0);
    const checked = validateProfile(p);
    assert.ok(checked.ok, checked.reason);
    assert.ok(checked.value.settledRuns.includes(id));
    const before = structuredClone(checked.value);
    settleRun(checked.value, fresh);
    assert.deepEqual(checked.value, before);
  }
  for (const fields of [
    { runId: '' }, { runId: 'x'.repeat(97) }, { runId: 'id with spaces' }, { runId: {} },
    { stageNumber: 0 }, { stageNumber: 1.5 }, { stageNumber: TOTAL_STAGES + 1 }, { stageNumber: Infinity },
  ]) {
    const bad = Object.assign(completed(p, 1, 'invalid'), fields);
    const before = structuredClone(p);
    assert.equal(settleRun(p, bad).coins, 0);
    assert.deepEqual(p, before);
  }
});
