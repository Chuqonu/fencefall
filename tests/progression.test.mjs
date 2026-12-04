import test from 'node:test';
import assert from 'node:assert/strict';
import {CONTRACT_VERSION, GEAR_SLOTS, MAX_ACTIVE_SKILLS} from '../src/shared.js';
import {createProfile, createRun} from '../src/state.js';
import {exportRun, prepare, simulate} from '../src/engine.js';
import {createController} from '../src/boot.js';
import {DRAFT_CARD_MAP, getCard} from '../src/data/skills.js';
import {
  getBastionUpgradeCost,
  getSkillUpgradeCost,
  getSlotReinforceCost,
} from '../src/data/meta-catalog.js';
import {applyDraftCard, getGunStats, getHeroStats} from '../src/systems/hero.js';
import {chooseDraft, draftXpCost, updateDrafts} from '../src/systems/drafts.js';
import {
  addCommanderExp,
  autoSynthesizeAllGems,
  claimChapterStarChest,
  claimIdlePatrol,
  claimStageKeyMilestone,
  claimStarterPack,
  computeMetaStats,
  createGearItem,
  createGemItem,
  equipGearItem,
  equipGem,
  forgeGearSlot,
  performQuickSweep,
  reinforceGearSlot,
  salvageGearItem,
  settleRun,
  upgradeBastion,
  upgradeSkill,
  washGem,
} from '../src/systems/progression.js';
import {
  PROFILE_KEY,
  RUN_KEY,
  SAVE_FORMAT,
  clearRun,
  exportSave,
  importSave,
  loadProfile,
  loadRun,
  saveProfile,
  saveRun,
} from '../src/storage.js';

let paySeq = 0;

function memoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    }
  };
}

function openDraft(state, extraXp = 0) {
  state.phase = 'playing';
  state.draft = null;
  state.xp = state.nextDraftXp + extraXp;
  const opened = updateDrafts(state);
  assert.equal(opened.ok, true, opened.reason);
  return opened;
}

function assertOptions(state) {
  const options = state.draft && state.draft.options;
  assert.ok(Array.isArray(options));
  assert.equal(options.length, 3);
  assert.equal(new Set(options.map(card => card.id)).size, 3);
  for (const option of options) {
    const spec = DRAFT_CARD_MAP[option.id];
    assert.ok(spec, option.id);
    const rank = Number(state.upgrades?.[option.id] || 0);
    assert.ok(rank < spec.maxRank, option.id);
  }
}

function award(stage, phase, {time = 250, kills = 132, wavesCleared = 20, fenceRatio = 1} = {}, profile = createProfile()) {
  paySeq += 1;
  const state = createRun({
    seed: 1000 + paySeq,
    difficulty: 'normal',
    stage,
    profile,
    runId: `pay-${paySeq}`,
  });
  state.phase = phase;
  state.time = time;
  state.kills = kills;
  state.wave.current = Math.max(1, Math.min(20, wavesCleared));
  state.wave.cleared = wavesCleared;
  state.fence.hp = Math.round(state.fence.maxHp * fenceRatio);
  return {profile, state, settlement: settleRun(profile, state)};
}

test('opening a draft spends the Run XP threshold once and offers exactly three distinct choices', () => {
  const state = createRun({seed: 7, difficulty: 'normal', stage: 1, runId: 'draft-spend'});
  assert.equal(state.level, 1);
  assert.equal(state.nextDraftXp, draftXpCost(1));
  openDraft(state, 2);
  assert.equal(state.phase, 'draft');
  assert.equal(state.xp, 2);
  assert.equal(state.level, 2);
  assert.equal(state.draftLevel, 1);
  assert.equal(state.nextDraftXp, draftXpCost(2));
  assertOptions(state);
});

test('draft cards stop at maxRank, 4-active-skill cap rejects a 5th learn card, and a capped option is rejected', () => {
  const state = createRun({seed: 12, difficulty: 'normal', stage: 1, runId: 'card-caps'});
  prepare(state);
  const untouched = JSON.stringify(state);
  assert.equal(applyDraftCard(state, 'nope').reason, 'unknown_card');
  assert.equal(JSON.stringify(state), untouched);

  const dmgCard = getCard('gun_dmg_amp');
  const baseGun = getHeroStats(state.slots[2].unit, state);
  for (let i = 0; i < dmgCard.maxRank; i += 1) {
    assert.equal(applyDraftCard(state, 'gun_dmg_amp').ok, true);
  }
  assert.equal(applyDraftCard(state, 'gun_dmg_amp').reason, 'card_capped');
  assert.equal(state.upgrades.gun_dmg_amp, dmgCard.maxRank);
  assert.ok(getHeroStats(state.slots[2].unit, state).damage > baseGun.damage);
  assert.equal(getGunStats(state).bulletVisualScale, Number((1 + 0.15 * dmgCard.maxRank).toFixed(4)));

  // Learn 4 active skills -> 5th learn card must be rejected with slots_full
  for (const learnId of ['learn_thermobaric', 'learn_dry_ice', 'learn_electro_pierce', 'learn_fuel_bomb']) {
    assert.equal(applyDraftCard(state, learnId).ok, true, learnId);
  }
  assert.equal(state.learnedSkills.length, MAX_ACTIVE_SKILLS);
  assert.equal(applyDraftCard(state, 'learn_armored_car').reason, 'slots_full');

  // Injecting a capped card into draft options must fail cleanly without mutating run state
  openDraft(state);
  const xpBefore = state.xp;
  const upgradesBefore = JSON.stringify(state.upgrades);
  state.draft.options[0] = {id: 'gun_dmg_amp', cardId: 'gun_dmg_amp', skillId: 'gun', kind: 'upgrade'};
  const rejected = chooseDraft(state, 0);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, 'card_capped');
  assert.equal(state.xp, xpBefore);
  assert.equal(state.phase, 'draft');
  assert.equal(JSON.stringify(state.upgrades), upgradesBefore);
});

test('v6 6-slot gear, 30-socket gems, skill research, bastion, patrol, and milestones enforce exact rules and costs', () => {
  const profile = createProfile('zh');
  const baseMeta = computeMetaStats(profile);

  // Starter pack grants calibrated Day-1 currencies and equips Rare Crit Helmet Gem
  const pack = claimStarterPack(profile);
  assert.equal(pack.ok, true);
  assert.equal(claimStarterPack(profile).reason, 'alreadyClaimed');
  assert.ok(computeMetaStats(profile).critChance > baseMeta.critChance);

  // Slot reinforcement is capped at Commander Level
  const cost0 = getSlotReinforceCost(0);
  assert.equal(reinforceGearSlot(profile, 'helmet').ok, true);
  assert.equal(profile.gear.slotLevels.helmet, 1);
  assert.equal(reinforceGearSlot(profile, 'helmet').reason, 'commanderLevelCap');

  // Level commander up to unlock further slot reinforcements and active skills
  const expRes = addCommanderExp(profile, 5000);
  assert.equal(expRes.ok, true);
  assert.ok(profile.commander.level >= 8, 'commander leveled up');
  assert.ok(expRes.newlyUnlockedSkills.length > 0);
  assert.equal(reinforceGearSlot(profile, 'helmet').ok, true);
  assert.equal(profile.gear.slotLevels.helmet, 2);
  assert.ok(cost0.coins > 0 && cost0.blueprints > 0);

  // Gear equip / salvage / forge ascension
  profile.currencies.coins = 100000;
  profile.currency = 100000;
  profile.currencies.forgingStones = 200;
  profile.currencies.manuals = 200;
  profile.currencies.wallMats = 200;
  profile.currencies.washSolvent = 20;

  const spare = createGearItem(profile, {slot: 'armor', tier: 2, rarity: 'fine', rng: () => 0.4});
  const metaBeforeEquip = computeMetaStats(profile);
  assert.equal(equipGearItem(profile, spare.id).ok, true);
  assert.ok(computeMetaStats(profile).wallMaxHp > metaBeforeEquip.wallMaxHp);

  const salvageable = createGearItem(profile, {slot: 'boots', tier: 1, rarity: 'common', rng: () => 0.4});
  assert.equal(salvageGearItem(profile, spare.id).reason, 'itemEquipped');
  const sal = salvageGearItem(profile, salvageable.id);
  assert.equal(sal.ok, true);
  assert.ok(sal.forgingStones > 0);

  const forged = forgeGearSlot(profile, 'armor', {rng: () => 0.5});
  assert.equal(forged.ok, true);
  assert.equal(forged.oldRarity, 'fine');
  assert.equal(forged.newRarity, 'rare');

  // 30-socket gems: 5-to-1 synthesis + Epic wash + anti-duplicate affix
  for (let i = 0; i < 5; i += 1) {
    createGemItem(profile, {slot: 'gloves', rarity: 'common', affixId: 'flat_atk'});
  }
  const synth = autoSynthesizeAllGems(profile, {rng: () => 0.5});
  assert.equal(synth.ok, true);
  assert.equal(synth.created.length, 1);
  assert.equal(synth.created[0].rarity, 'fine');

  const epicGem = createGemItem(profile, {slot: 'boots', rarity: 'epic', affixId: 'skill_cdr'});
  const washed = washGem(profile, epicGem.id, {rng: () => 0.5});
  assert.equal(washed.ok, true);
  assert.notEqual(washed.newAffixId, washed.oldAffixId);
  assert.equal(washGem(profile, synth.created[0].id).reason, 'rarityTooLow');

  // Skill upgrade grants +2% Global Crit DMG per level
  const critBeforeSkill = computeMetaStats(profile).critDamage;
  const skCost = getSkillUpgradeCost('gun', 1);
  const coinsBeforeSkill = profile.currencies.coins;
  const upSk = upgradeSkill(profile, 'gun');
  assert.equal(upSk.ok, true);
  assert.equal(upSk.globalCritDmgGain, 0.02);
  assert.equal(profile.currencies.coins, coinsBeforeSkill - skCost.coins);
  assert.equal(computeMetaStats(profile).critDamage, Number((critBeforeSkill + 0.02).toFixed(4)));

  // Bastion upgrade scales Wall HP & unlocks wall skills at milestones (Lv.3 reinforced_armor)
  const bCost = getBastionUpgradeCost(1);
  assert.ok(bCost.coins > 0 && bCost.wallMats > 0);
  const wallBefore = computeMetaStats(profile).wallMaxHp;
  assert.equal(upgradeBastion(profile).ok, true);
  const b3 = upgradeBastion(profile);
  assert.equal(b3.ok, true);
  assert.equal(b3.level, 3);
  assert.equal(b3.newlyUnlockedSkill, 'reinforced_armor');
  assert.ok(computeMetaStats(profile).wallMaxHp > wallBefore);

  // Chapter Star Chest (10★), Stage Key Milestone (Stage 5), Patrol (4h), and Quick Sweep
  for (let s = 1; s <= 5; s += 1) {
    profile.campaign.stars[`stage_${s}`] = 3;
  }
  profile.campaign.highestCleared = 5;
  assert.equal(claimChapterStarChest(profile, 0, 10, {rng: () => 0.5}).ok, true);
  assert.equal(claimChapterStarChest(profile, 0, 10).reason, 'alreadyClaimed');
  assert.equal(claimStageKeyMilestone(profile, 5).ok, true);
  assert.equal(claimStageKeyMilestone(profile, 5).reason, 'alreadyClaimed');
  const now = profile.patrol.lastClaimMs + 4 * 3600_000;
  const patrolRes = claimIdlePatrol(profile, now, {rng: () => 0.5});
  assert.equal(patrolRes.ok, true);
  assert.ok(patrolRes.rewards.coins > 0 && patrolRes.rewards.gems.length >= 1);
  const sweepRes = performQuickSweep(profile, now, {rng: () => 0.5});
  assert.equal(sweepRes.ok, true);
  assert.equal(sweepRes.stage, 5);
  assert.equal(GEAR_SLOTS.length, 6);
});

test('settlement scales by stage and stars, pays partial defeat loot, and settles each runId strictly once', async () => {
  const s1_1star = award(1, 'victory', {fenceRatio: 0.2});
  const s1_3star = award(1, 'victory', {fenceRatio: 1.0});
  const s10_3star = award(10, 'victory', {fenceRatio: 1.0});

  assert.equal(s1_1star.settlement.stars, 1);
  assert.equal(s1_3star.settlement.stars, 3);
  assert.ok(s1_3star.settlement.coins > s1_1star.settlement.coins, '3-star pays more than 1-star');
  assert.ok(s10_3star.settlement.coins > s1_3star.settlement.coins, 'Stage 10 pays more than Stage 1');
  assert.equal(Object.isFrozen(s1_3star.settlement), true);

  // Idempotency even when run.settlement is cleared
  const coinsAfterFirst = s1_3star.profile.currencies.coins;
  assert.equal(settleRun(s1_3star.profile, s1_3star.state), s1_3star.settlement);
  assert.equal(s1_3star.profile.currencies.coins, coinsAfterFirst);
  const token = s1_3star.settlement;
  s1_3star.state.settlement = null;
  assert.equal(settleRun(s1_3star.profile, s1_3star.state), token);
  assert.equal(s1_3star.profile.currencies.coins, coinsAfterFirst);
  assert.equal(s1_3star.profile.best.normal.victories, 1);

  // Defeat fail-safe partial rewards scale with waves survived
  const defEarly = award(5, 'defeat', {time: 40, kills: 15, wavesCleared: 3, fenceRatio: 0});
  const defLate = award(5, 'defeat', {time: 180, kills: 90, wavesCleared: 16, fenceRatio: 0});
  assert.ok(defEarly.settlement.coins > 0);
  assert.ok(defLate.settlement.coins > defEarly.settlement.coins);

  // Controller abandon settles partial loot cleanly and persists terminal phase
  const store = memoryStorage();
  const ctrl = await createController({storage: store});
  assert.equal(ctrl.act('start', {seed: 55, stage: 1, runId: 'ctrl-abandon'}).ok, true);
  simulate(ctrl.getState(), 6);
  const coinsBefore = ctrl.getProfile().currencies.coins;
  const ab = ctrl.act('abandon');
  assert.equal(ab.ok, true, ab.reason);
  assert.equal(ab.settlement.result, 'abandon');
  assert.ok(ctrl.getProfile().currencies.coins > coinsBefore);
  assert.equal(loadRun(store).phase, 'abandon');
});

test('a valid v4 profile and run save independently and reload paused without mutating live state', () => {
  const store = memoryStorage();
  const profile = createProfile('en');
  profile.currencies.coins = 21;
  profile.currency = 21;
  const state = createRun({seed: 42, difficulty: 'hard', stage: 1, profile, runId: 'run-live'});
  prepare(state);
  assert.equal(applyDraftCard(state, 'gun_dmg_amp').ok, true);
  assert.equal(applyDraftCard(state, 'gun_dmg_amp').ok, true);
  state.xp = state.nextDraftXp;
  assert.equal(updateDrafts(state).ok, true);
  assert.equal(state.upgrades.gun_dmg_amp, 2);
  state.hiddenPaused = true;
  state.accumulator = 0.25;
  state.events.push({type: 'ui', time: 1});
  state.systems = {progression: {marked: true}};
  state.director.queue.push({kind: 'walker', at: 1.25});

  assert.equal(saveProfile(profile, store).ok, true);
  assert.equal(saveRun(exportRun(state), store).ok, true);
  assert.equal(state.paused, false);
  assert.equal(state.hiddenPaused, true);
  assert.equal(state.accumulator, 0.25);
  assert.ok(state.events.length >= 1);

  const loaded = loadRun(store);
  assert.equal(loaded.runId, 'run-live');
  assert.equal(loaded.seed, 42);
  assert.equal(loaded.rng, state.rng);
  assert.equal(loaded.difficulty, 'hard');
  assert.equal(loaded.phase, 'draft');
  assert.equal(loaded.paused, true);
  assert.equal(loaded.hiddenPaused, false);
  assert.equal(loaded.accumulator, 0);
  assert.deepEqual(loaded.events, []);
  assert.equal(loaded.draft.options.length, 3);
  assert.deepEqual(loaded.draft.options.map(card => card.id), state.draft.options.map(card => card.id));
  assert.equal(loaded.upgrades.gun_dmg_amp, 2);
  assert.equal(loaded.slots.filter(slot => slot.unit?.kind === 'hero').length, 1);
  assert.equal(loaded.systems.progression.marked, true);
  assert.equal(loaded.director.queue[0].kind, 'walker');
  assert.equal(loaded.profileSnapshot.currencies.coins, 21);
  assert.equal(loaded.profileSnapshot.settings.language, 'en');
  assert.equal(loadProfile(store).currencies.coins, 21);
  assert.notEqual(PROFILE_KEY, RUN_KEY);

  profile.language = 'zh';
  profile.settings.language = 'zh';
  profile.currencies.coins = 80;
  profile.currency = 80;
  assert.equal(saveProfile(profile, store).ok, true);
  assert.equal(loadRun(store).runId, 'run-live');
  assert.equal(loadRun(store).profileSnapshot.currencies.coins, 21);
  assert.equal(loadRun(store).profileSnapshot.settings.language, 'en');
  assert.equal(loadProfile(store).currencies.coins, 80);
  assert.equal(loadProfile(store).settings.language, 'zh');
  assert.equal(clearRun(store).ok, true);
  assert.equal(loadRun(store), null);
  assert.equal(loadProfile(store).currencies.coins, 80);

  const exported = exportSave(profile, exportRun(state));
  const other = memoryStorage();
  other.setItem(PROFILE_KEY, 'old-profile');
  other.setItem(RUN_KEY, 'old-run');
  assert.equal(importSave('not-json', other).ok, false);
  assert.equal(other.getItem(PROFILE_KEY), 'old-profile');
  assert.equal(other.getItem(RUN_KEY), 'old-run');
  const imported = importSave(exported, other);
  assert.equal(imported.ok, true);
  assert.equal(importSave('{', other).ok, false);
  assert.equal(loadProfile(other).currencies.coins, 80);
  assert.equal(loadProfile(other).settings.language, 'zh');
  assert.equal(loadRun(other).runId, 'run-live');
  assert.equal(loadRun(other).paused, true);
  assert.equal(loadRun(other).profileSnapshot.currencies.coins, 21);
  assert.equal(loadRun(other).profileSnapshot.settings.language, 'en');
});

test('invalid imports and rejected writes preserve the bytes already stored', () => {
  const store = memoryStorage();
  const profile = createProfile('en');
  profile.currencies.coins = 15;
  profile.currency = 15;
  const state = createRun({seed: 11, difficulty: 'hard', stage: 2, profile, runId: 'kept-run'});
  prepare(state);
  assert.equal(applyDraftCard(state, 'learn_dry_ice').ok, true);
  state.accumulator = 0.5;
  state.events.push({type: 'ui'});
  assert.equal(saveProfile(profile, store).ok, true);
  assert.equal(saveRun(exportRun(state), store).ok, true);
  assert.equal(state.paused, false);
  assert.equal(state.accumulator, 0.5);

  const rawProfile = store.getItem(PROFILE_KEY);
  const rawRun = store.getItem(RUN_KEY);
  const savedProfile = JSON.parse(rawProfile);
  const savedRun = JSON.parse(rawRun);
  assert.equal(loadProfile(store).currencies.coins, 15);
  assert.equal(loadRun(store).runId, 'kept-run');
  assert.equal(loadRun(store).paused, true);
  assert.equal(loadRun(store).accumulator, 0);
  assert.deepEqual(loadRun(store).events, []);
  assert.deepEqual(loadRun(store).learnedSkills, ['dry_ice']);

  const twoHeroes = JSON.parse(rawRun);
  twoHeroes.slots[0].unit = {...twoHeroes.slots[2].unit, id: 'u99'};
  const samples = [
    null,
    '',
    '{',
    '[]',
    JSON.stringify({format: SAVE_FORMAT, version: 999, profile: savedProfile, run: savedRun}),
    JSON.stringify({format: SAVE_FORMAT, version: CONTRACT_VERSION, profile: savedProfile, run: null, extra: true}),
    JSON.stringify({format: SAVE_FORMAT, version: CONTRACT_VERSION, profile: savedProfile, run: twoHeroes}),
  ];
  for (const sample of samples) {
    const result = importSave(sample, store);
    assert.equal(result.ok, false);
    assert.equal(typeof result.reason, 'string');
    assert.equal(store.getItem(PROFILE_KEY), rawProfile);
    assert.equal(store.getItem(RUN_KEY), rawRun);
  }
  assert.equal(loadProfile(store).currencies.coins, 15);
  assert.equal(loadRun(store).runId, 'kept-run');

  const broken = createRun({seed: 1, difficulty: 'normal', runId: 'missing-hero'});
  broken.slots[2].unit = null;
  const missingHeroRes = saveRun(exportRun(broken), store);
  assert.equal(missingHeroRes.ok, false);
  assert.equal(missingHeroRes.reason, 'invalid_hero');

  const brokeProfile = createProfile();
  brokeProfile.settings.language = 'nope';
  assert.equal(saveProfile(brokeProfile, store).reason, 'invalid_enum');
  assert.equal(store.getItem(PROFILE_KEY), rawProfile);
  assert.equal(store.getItem(RUN_KEY), rawRun);

  store.setItem(PROFILE_KEY, '{');
  store.setItem(RUN_KEY, '[]');
  assert.equal(loadProfile(store), null);
  assert.equal(loadRun(store), null);
  assert.equal(importSave('[]', store).ok, false);
  assert.equal(store.getItem(PROFILE_KEY), '{');
  assert.equal(store.getItem(RUN_KEY), '[]');
});
