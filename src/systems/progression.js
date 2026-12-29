import {
  ACTIVE_SKILL_IDS,
  CURRENCIES,
  DAMAGE_TYPES,
  DIFFICULTIES,
  GEAR_SLOTS,
  RARITIES,
  SKILL_IDS,
  STAGES_PER_CHAPTER,
  TOTAL_STAGES,
  WAVES_PER_STAGE,
  clamp,
  clone,
  createSeededRng,
  hashSeed,
} from '../shared.js';
import { DOCTRINES, DOCTRINE_IDS, FRONTIER_START, applyDoctrineStats, getDoctrineRewardPreview, readDoctrines, settleDoctrine } from './doctrines.js';
import { TARGET_WASH_ROUTES } from '../data/doctrines.js';
import { createLoadoutActions, getSavedGearRoutes, savedGearIds, sameQuote } from './doctrines-loadouts.js';
import { recordBlueprints } from './blueprints.js';
import { getFrontierObjective, getTrialFeats } from './frontier.js';
import { getRecordedStars } from '../data/expeditions.js';
import { getFrontierTrial, isFrontierTrialUnlocked } from '../data/frontier.js';
import { activeGearAffixes, validImprintedPart } from './doctrines-imprint.js';
import { createRematches } from './rematch-ledger.js';
import { isRematchUnlocked, validateRematchState } from './rematch.js';
import { createGemFit } from './doctrines-gems.js';
import { createGearExchange } from './doctrines-exchange.js';
import { createGearPlanner } from './doctrines-safe-fit.js';
import { countWashCopies, randomWashPreview, washKeep } from './doctrines-wash.js';
import { createRewardSources, workshopAccess } from './doctrines-sources.js';
import { accruePatrol } from './doctrines-patrol.js';
import { appendPaidId, hasPaidId } from './doctrines-history.js';
import { createGemSynthesis, createGemRecycle, hasLooseRecipe } from './doctrines-synthesis.js';
import { getImprintView, createImprintActions } from './doctrines-engraving.js';
import { computeGearSetBonuses } from './runes.js';
import {
  ACTIVE_SKILL_UNLOCK_LEVELS,
  BASTION_MAX_LEVEL,
  CHAPTER_CHEST_MILESTONES,
  COMMANDER_MAX_LEVEL,
  FEATURE_UNLOCK_LEVELS,
  GEAR_SLOT_INFO,
  GEAR_SLOT_MAX_LEVEL,
  GEAR_SUB_AFFIXES,
  gearAffixSpec,
  GEM_AFFIXES,
  GEM_BUCKET_INFO,
  GEM_BUCKET_ORDER,
  GEM_PAGE_COUNT,
  GEM_SOCKETS_PER_SLOT,
  MAX_SWEEPS_PER_DAY,
  NEXT_RARITY,
  PATROL_MAX_HOURS,
  RARITY_INDEX,
  RARITY_INFO,
  ROOKIE_MISSIONS,
  ROOKIE_MISSION_MAP,
  STAGE_KEY_MILESTONE_STEP,
  STARTER_PACK,
  SUPPLY_CRATES,
  SYNTHESIS_COUNT,
  WALL_SKILLS,
  createDefaultGemPages,
  createEmptyGemPageSockets,
  getBastionStats,
  getBastionUpgradeCost,
  getCommanderBaseStats,
  getCommanderExpNeeded,
  getEligibleGemAffixes,
  getEligibleGemAffixesByBucket,
  getGearBaseStats,
  getGearForgeCost,
  getGearSalvageYield,
  getGemAffixCapMult,
  getGemAffixValue,
  getGemBucketForAffix,
  getGemWashCost,
  getSkillMaxMetaLevel,
  getSkillUpgradeCost,
  getSlotReinforceAtk,
  getSlotReinforceBonus,
  getSlotReinforceCost,
  getSlotReinforceHp,
  getStageDropRarityWeights,
  getStageFirstClearGemRarity,
} from '../data/meta-catalog.js';

export const MAX_CURRENCY_AMOUNT = 1e15;
export const UNLIMITED_DIAMONDS = 999_999_999;
export const GEAR_BAG_LIMIT = 512;
export const GEM_BAG_LIMIT = 1024;
const LEDGER_LIMIT = 128;

export function hasUnlimitedDiamonds(profile) {
  return Boolean(profile && profile.unlimitedDiamonds === true);
}

export const PROGRESSION_RULES = Object.freeze({
  commanderMaxLevel: COMMANDER_MAX_LEVEL,
  gearSlotMaxLevel: GEAR_SLOT_MAX_LEVEL,
  bastionMaxLevel: BASTION_MAX_LEVEL,
  gemSocketsPerSlot: GEM_SOCKETS_PER_SLOT,
  patrolMaxHours: PATROL_MAX_HOURS,
  maxSweepsPerDay: MAX_SWEEPS_PER_DAY,
  settledRunLimit: LEDGER_LIMIT,
  maxCurrency: MAX_CURRENCY_AMOUNT,
  defeatMinRatio: 0.15,
  defeatMaxRatio: 0.75,
});

function fail(reason) {
  return { ok: false, reason };
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function cleanNonNeg(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function todayKey(nowMs = Date.now()) {
  const ts = Number.isFinite(nowMs) ? nowMs : Date.now();
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const validRewardTime = (ts) => Number.isFinite(ts) && ts >= 0 && ts <= 1e15;

// A loaded profile can cross midnight or move between time zones. Start a
// fresh allowance only on a newer local day, never twice on clock rollback.
function sweepWindow(profile, now) {
  const day = todayKey(now);
  const previous = profile.patrol?.lastSweepDay;
  const count = profile.patrol?.sweepsToday;
  if (!Number.isInteger(count) || count <= 0 || typeof previous !== 'string'
    || !/^\d{4,5}-\d{2}-\d{2}$/.test(previous)
    || Number(day.replaceAll('-', '')) > Number(previous.replaceAll('-', ''))) return { day, used: 0 };
  return { day: previous, used: count };
}

function ensureCurrencies(profile) {
  if (!isPlainObject(profile.currencies)) profile.currencies = {};
  for (const key of CURRENCIES) {
    if (!Number.isFinite(profile.currencies[key]) || profile.currencies[key] < 0) {
      profile.currencies[key] = 0;
    }
  }
  if (hasUnlimitedDiamonds(profile)) {
    profile.currencies.diamonds = UNLIMITED_DIAMONDS;
  }
  if (typeof profile.currency === 'number' && Number.isFinite(profile.currency) && profile.currency >= 0) {
    if (profile.currencies.coins === 0 && profile.currency > 0) {
      profile.currencies.coins = profile.currency;
    }
  }
  profile.currency = profile.currencies.coins;
  return profile.currencies;
}

function addCurrency(profile, key, amount) {
  const bag = ensureCurrencies(profile);
  const delta = Math.max(0, Math.floor(Number(amount) || 0));
  if (delta <= 0 || !CURRENCIES.includes(key)) return 0;
  if (key === 'diamonds' && hasUnlimitedDiamonds(profile)) {
    bag.diamonds = UNLIMITED_DIAMONDS;
    return delta;
  }
  const before = bag[key] || 0;
  const after = Math.min(MAX_CURRENCY_AMOUNT, before + delta);
  bag[key] = after;
  if (key === 'coins') profile.currency = after;
  return after - before;
}

function spendCurrency(profile, key, amount) {
  const bag = ensureCurrencies(profile);
  const cost = Math.max(0, Math.floor(Number(amount) || 0));
  if (!CURRENCIES.includes(key)) return false;
  if (key === 'diamonds' && hasUnlimitedDiamonds(profile)) {
    bag.diamonds = UNLIMITED_DIAMONDS;
    return true;
  }
  if ((bag[key] || 0) < cost) return false;
  bag[key] -= cost;
  if (key === 'coins') profile.currency = bag[key];
  return true;
}

function nextProfileRng(profile) {
  let s = Number.isInteger(profile.metaRng) && profile.metaRng > 0 ? (profile.metaRng >>> 0) : 133791;
  s = (s + 0x6D2B79F5) >>> 0;
  profile.metaRng = s || 1;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function makeRng(profile, customRng) {
  if (typeof customRng === 'function') return customRng;
  return () => nextProfileRng(profile);
}

function weightedPick(items, weightFn, rng) {
  if (!items.length) return null;
  let total = 0;
  for (const item of items) total += Math.max(0, Number(weightFn(item)) || 0);
  if (total <= 0) return items[0];
  let roll = rng() * total;
  for (const item of items) {
    roll -= Math.max(0, Number(weightFn(item)) || 0);
    if (roll <= 0) return item;
  }
  return items[items.length - 1];
}

function rollRarity(weights, rng) {
  const entries = RARITIES.map((id) => ({ id, w: Number(weights[id]) || 0 })).filter((e) => e.w > 0);
  const picked = weightedPick(entries, (e) => e.w, rng);
  return picked ? picked.id : 'common';
}

function ensureProfileMeta(profile) {
  ensureCurrencies(profile);
  if (!isPlainObject(profile.commander)) profile.commander = { level: 1, exp: 0 };
  profile.commander.level = clamp(Math.floor(Number(profile.commander.level) || 1), 1, COMMANDER_MAX_LEVEL);
  profile.commander.exp = Math.max(0, Math.floor(Number(profile.commander.exp) || 0));

  if (!isPlainObject(profile.gear)) {
    profile.gear = { slotLevels: {}, equipped: {}, bag: [], nextGearId: 1 };
  }
  if (!isPlainObject(profile.gear.slotLevels)) profile.gear.slotLevels = {};
  if (!isPlainObject(profile.gear.equipped)) profile.gear.equipped = {};
  if (!Array.isArray(profile.gear.bag)) profile.gear.bag = [];
  if (!Number.isInteger(profile.gear.nextGearId) || profile.gear.nextGearId < 1) {
    profile.gear.nextGearId = profile.gear.bag.length + 1;
  }
  for (const slot of GEAR_SLOTS) {
    if (!Number.isInteger(profile.gear.slotLevels[slot]) || profile.gear.slotLevels[slot] < 0) {
      profile.gear.slotLevels[slot] = 0;
    }
    if (profile.gear.equipped[slot] === undefined) profile.gear.equipped[slot] = null;
  }

  if (!isPlainObject(profile.gems)) {
    profile.gems = { sockets: {}, pages: createDefaultGemPages(), activePageIndex: 0, bag: [], nextGemId: 1 };
  }
  if (!isPlainObject(profile.gems.sockets)) profile.gems.sockets = {};
  if (!Array.isArray(profile.gems.bag)) profile.gems.bag = [];
  if (!Number.isInteger(profile.gems.nextGemId) || profile.gems.nextGemId < 1) {
    profile.gems.nextGemId = profile.gems.bag.length + 1;
  }
  for (const gem of profile.gems.bag) {
    if (isPlainObject(gem) && typeof gem.affixId === 'string') {
      gem.bucket = getGemBucketForAffix(gem.affixId);
    }
  }
  for (const slot of GEAR_SLOTS) {
    if (!Array.isArray(profile.gems.sockets[slot]) || profile.gems.sockets[slot].length !== GEM_SOCKETS_PER_SLOT) {
      const existing = Array.isArray(profile.gems.sockets[slot]) ? profile.gems.sockets[slot] : [];
      profile.gems.sockets[slot] = Array.from({ length: GEM_SOCKETS_PER_SLOT }, (_, i) => existing[i] ?? null);
    }
  }
  const hadPages = Array.isArray(profile.gems.pages) && profile.gems.pages.length > 0;
  if (!hadPages) {
    profile.gems.pages = createDefaultGemPages();
    // Seamlessly migrate any legacy slot-bound socketed gems into Page 1's LoL buckets!
    const bagById = new Map(profile.gems.bag.filter((g) => isPlainObject(g) && g.id).map((g) => [g.id, g]));
    const migrated = new Set();
    for (const slot of GEAR_SLOTS) {
      for (const gid of profile.gems.sockets[slot]) {
        if (typeof gid !== 'string' || migrated.has(gid)) continue;
        const g = bagById.get(gid);
        if (!g) continue;
        const b = getGemBucketForAffix(g.affixId);
        const arr = profile.gems.pages[0].sockets[b];
        const emptyIdx = arr.indexOf(null);
        if (emptyIdx !== -1) {
          arr[emptyIdx] = gid;
          migrated.add(gid);
        }
      }
    }
  }
  while (profile.gems.pages.length < GEM_PAGE_COUNT) {
    const idx = profile.gems.pages.length;
    profile.gems.pages.push({ id: `page_${idx + 1}`, name: '', sockets: createEmptyGemPageSockets() });
  }
  for (let p = 0; p < profile.gems.pages.length; p += 1) {
    const pg = profile.gems.pages[p];
    if (!isPlainObject(pg)) {
      profile.gems.pages[p] = { id: `page_${p + 1}`, name: '', sockets: createEmptyGemPageSockets() };
      continue;
    }
    if (typeof pg.id !== 'string' || !pg.id) pg.id = `page_${p + 1}`;
    if (typeof pg.name !== 'string') pg.name = '';
    if (!isPlainObject(pg.sockets)) pg.sockets = createEmptyGemPageSockets();
    for (const b of GEM_BUCKET_ORDER) {
      const cap = GEM_BUCKET_INFO[b].cap;
      const prev = Array.isArray(pg.sockets[b]) ? pg.sockets[b] : [];
      pg.sockets[b] = Array.from({ length: cap }, (_, i) => (typeof prev[i] === 'string' ? prev[i] : null));
    }
  }
  const activePg = Number.isInteger(profile.gems.activePageIndex) ? profile.gems.activePageIndex : 0;
  profile.gems.activePageIndex = clamp(activePg, 0, profile.gems.pages.length - 1);

  if (!isPlainObject(profile.skills)) profile.skills = {};
  for (const id of SKILL_IDS) {
    const maxLv = getSkillMaxMetaLevel(id);
    if (!Number.isInteger(profile.skills[id]) || profile.skills[id] < 1) {
      profile.skills[id] = 1;
    } else if (profile.skills[id] > maxLv) {
      profile.skills[id] = maxLv;
    }
  }

  if (!isPlainObject(profile.bastion)) profile.bastion = { level: 1 };
  profile.bastion.level = clamp(Math.floor(Number(profile.bastion.level) || 1), 1, BASTION_MAX_LEVEL);

  if (!isPlainObject(profile.campaign)) {
    profile.campaign = {
      highestCleared: 0,
      selectedStage: 1,
      stars: {},
      firstCleared: {},
      claimedChapterChests: {},
      claimedStageKeys: {},
    };
  }
  if (!Array.isArray(profile.campaign.frontierMedals)) profile.campaign.frontierMedals = [];
  if (!Array.isArray(profile.campaign.frontierTrials)) profile.campaign.frontierTrials = [];
  if (!isPlainObject(profile.campaign.frontierFeats)) profile.campaign.frontierFeats = {};
  if (!isPlainObject(profile.campaign.stars)) profile.campaign.stars = {};
  if (!isPlainObject(profile.campaign.firstCleared)) profile.campaign.firstCleared = {};
  if (!isPlainObject(profile.campaign.claimedChapterChests)) profile.campaign.claimedChapterChests = {};
  if (!isPlainObject(profile.campaign.claimedStageKeys)) profile.campaign.claimedStageKeys = {};
  profile.campaign.highestCleared = clamp(Math.floor(Number(profile.campaign.highestCleared) || 0), 0, TOTAL_STAGES);
  profile.campaign.selectedStage = clamp(Math.floor(Number(profile.campaign.selectedStage) || 1), 1, TOTAL_STAGES);

  if (!isPlainObject(profile.patrol)) {
    const now = Date.now();
    profile.patrol = { lastClaimMs: now, sweepsToday: 0, lastSweepDay: todayKey(now) };
  }
  if (!isPlainObject(profile.cratePity)) {
    profile.cratePity = { ordinary: 0, radiant: 0, radiantMythic: 0 };
  }
  if (!Number.isInteger(profile.totalCratesOpened) || profile.totalCratesOpened < 0) {
    profile.totalCratesOpened = 0;
  }
  if (!isPlainObject(profile.claimedMissions)) {
    profile.claimedMissions = {};
  }
}

export function parseStageNumber(stageRef) {
  if (typeof stageRef === 'number' && Number.isFinite(stageRef)) {
    return clamp(Math.floor(stageRef), 1, TOTAL_STAGES);
  }
  if (typeof stageRef === 'string') {
    const m = /(?:^stage_)?(\d+)$/.exec(stageRef.trim());
    if (m) return clamp(Number(m[1]), 1, TOTAL_STAGES);
  }
  return 1;
}

// =============================================================================
// 1. Commander Leveling & Unlocks
// =============================================================================
export function commanderExpNeeded(lv) {
  return getCommanderExpNeeded(lv);
}

export function getUnlockedActiveSkills(profile) {
  const lv = isPlainObject(profile?.commander)
    ? clamp(Math.floor(Number(profile.commander.level) || 1), 1, COMMANDER_MAX_LEVEL)
    : 1;
  return ACTIVE_SKILL_IDS.filter((id) => (ACTIVE_SKILL_UNLOCK_LEVELS[id] ?? 1) <= lv);
}

export function getUnlockedSkills(profile) {
  return ['gun', ...getUnlockedActiveSkills(profile)];
}

export function getUnlockedFeatures(profile) {
  const lv = isPlainObject(profile?.commander)
    ? clamp(Math.floor(Number(profile.commander.level) || 1), 1, COMMANDER_MAX_LEVEL)
    : 1;
  const out = {};
  for (const [feature, req] of Object.entries(FEATURE_UNLOCK_LEVELS)) {
    out[feature] = lv >= req;
  }
  return out;
}

export function addCommanderExp(profile, exp) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (!Number.isFinite(exp) || exp < 0 || exp > MAX_CURRENCY_AMOUNT) return fail('invalidAmount');
  ensureProfileMeta(profile);
  const amount = Math.floor(exp);
  const oldLevel = profile.commander.level;
  if (amount === 0 || oldLevel >= COMMANDER_MAX_LEVEL) {
    if (oldLevel >= COMMANDER_MAX_LEVEL) profile.commander.exp = 0;
    return {
      ok: true,
      oldLevel,
      newLevel: oldLevel,
      levelsGained: 0,
      expAdded: 0,
      newlyUnlockedSkills: [],
    };
  }
  const prevUnlocked = new Set(getUnlockedActiveSkills(profile));
  profile.commander.exp += amount;
  while (profile.commander.level < COMMANDER_MAX_LEVEL) {
    const needed = commanderExpNeeded(profile.commander.level);
    if (needed <= 0 || profile.commander.exp < needed) break;
    profile.commander.exp -= needed;
    profile.commander.level += 1;
  }
  let expAdded = amount;
  if (profile.commander.level >= COMMANDER_MAX_LEVEL) {
    expAdded = Math.max(0, amount - profile.commander.exp);
    profile.commander.level = COMMANDER_MAX_LEVEL;
    profile.commander.exp = 0;
  }
  const nowUnlocked = getUnlockedActiveSkills(profile);
  const newlyUnlockedSkills = nowUnlocked.filter((id) => !prevUnlocked.has(id));
  return {
    ok: true,
    oldLevel,
    newLevel: profile.commander.level,
    levelsGained: profile.commander.level - oldLevel,
    expAdded,
    newlyUnlockedSkills,
  };
}

// =============================================================================
// 2. 6-Slot Gear System
// =============================================================================
function rollSubAffixValue(spec, rarity) {
  const idx = RARITY_INDEX[rarity] ?? 0;
  const base = spec.values[idx] ?? 0;
  if (base <= 0) return 0;
  if (spec.unit === '') {
    return Math.round(base);
  }
  return round4(base);
}

function rollGearSubAffixes(rarity, tier, rng, existing = []) {
  const targetCount = RARITY_INFO[rarity]?.subAffixCount ?? 0;
  if (targetCount <= 0) return [];
  const out = [];
  const used = new Set();
  for (const prev of existing) {
    if (out.length >= targetCount) break;
    const spec = gearAffixSpec(prev);
    if (!spec || used.has(spec.id)) continue;
    used.add(spec.id);
    out.push({
      id: spec.id,
      stat: spec.stat,
      value: rollSubAffixValue(spec, rarity, tier),
    });
  }
  const candidates = GEAR_SUB_AFFIXES.filter((s) => !used.has(s.id));
  while (out.length < targetCount && candidates.length > 0) {
    const pickIdx = clamp(Math.floor(rng() * candidates.length) || 0, 0, candidates.length - 1);
    const [spec] = candidates.splice(pickIdx, 1);
    used.add(spec.id);
    out.push({
      id: spec.id,
      stat: spec.stat,
      value: rollSubAffixValue(spec, rarity, tier),
    });
  }
  return out;
}

const SUB_AFFIX_SCORE_WEIGHTS = Object.freeze({
  critChance: 950,
  gunDmgPct: 680,
  critDamage: 520,
  eliteBossDmgPct: 480,
  elem_fire: 420,
  elem_ice: 420,
  elem_electric: 420,
  elem_wind: 420,
  elem_energy: 420,
  elem_physical: 440,
  baseAtk: 9.5,
  wallMaxHp: 0.75,
});

// Flat ATK and wall HP carry an opening build. On late parts, 180 ATK
// should not automatically outweigh matching gun or elemental bonuses.
const GEAR_FIT = {
  breach: { bonus: [0, 70, 95, 135, 300, 450, 700], flatDiscount: [0, 0, 0, 0, 0.50, 0.75, 0.90] },
  arc: { bonus: [0, 70, 95, 135, 220, 360, 570], flatDiscount: [0, 0, 0, 0, 0.25, 0.50, 0.70] },
  guard: { bonus: [0, 135, 135, 135, 135, 135, 135], flatDiscount: [0, 0, 0, 0, 0, 0, 0] },
};

export function getGearItemScore(item, doctrineId = null) {
  if (!isPlainObject(item)) return 0;
  const rIdx = Math.max(0, RARITIES.indexOf(item.rarity));
  const fit = DOCTRINE_IDS.includes(doctrineId) ? GEAR_FIT[doctrineId] : null;
  let subBonus = 0, preference = 0;
  if (Array.isArray(item.subAffixes)) {
    for (const sub of activeGearAffixes(item)) {
      if (!isPlainObject(sub)) continue;
      const val = cleanNonNeg(sub.value);
      const w = Object.hasOwn(SUB_AFFIX_SCORE_WEIGHTS, sub.stat) ? SUB_AFFIX_SCORE_WEIGHTS[sub.stat] : 300;
      subBonus += 35 + val * w;
      if (!fit) continue;
      if (sub.stat === 'baseAtk' || sub.stat === 'wallMaxHp') preference -= val * w * fit.flatDiscount[rIdx];
      if (DOCTRINES[doctrineId].gearStats.includes(sub.stat)) preference += fit.bonus[rIdx];
    }
  }
  const base = Math.round(
    cleanNonNeg(item.baseAtk) * 10 + cleanNonNeg(item.baseHp) * 0.8 + rIdx * 120 + subBonus
  );
  return Math.round(base + preference);
}

// Imported counters can be stale after inventory salvage or old migrations.
// Probe only on allocation so loading a save never changes an existing item ID.
function newItemId(inventory, counter, prefix, reserved = null) {
  let n = inventory[counter];
  if (!Number.isInteger(n) || n < 1 || n >= 1e9) n = 1;
  while (reserved?.has(prefix + n) || inventory.bag.some((item) => item.id === prefix + n)) {
    n = n >= 1e9 - 1 ? 1 : n + 1;
  }
  inventory[counter] = n + 1;
  return prefix + n;
}

export function createGearItem(profile, { slot, rarity = 'common', rng } = {}) {
  if (!isPlainObject(profile)) return null;
  ensureProfileMeta(profile);
  const nextRng = makeRng(profile, rng);
  const chosenSlot = GEAR_SLOTS.includes(slot)
    ? slot
    : GEAR_SLOTS[Math.floor(nextRng() * GEAR_SLOTS.length)];
  const chosenTier = 1;
  const chosenRarity = RARITIES.includes(rarity) ? rarity : 'common';
  const { baseAtk, baseHp } = getGearBaseStats(chosenSlot, chosenTier, chosenRarity);
  const subAffixes = rollGearSubAffixes(chosenRarity, chosenTier, nextRng);
  const item = {
    id: newItemId(profile.gear, 'nextGearId', 'gear_', savedGearIds(profile)),
    slot: chosenSlot,
    tier: chosenTier,
    rarity: chosenRarity,
    baseAtk,
    baseHp,
    subAffixes,
    locked: false,
  };
  if (profile.gear.bag.length >= GEAR_BAG_LIMIT) {
    const salvage = getGearSalvageYield(chosenTier, chosenRarity);
    const forgingStones = addCurrency(profile, 'forgingStones', salvage.forgingStones);
    const coins = addCurrency(profile, 'coins', salvage.coins);
    return { ...item, autoSalvaged: true, salvageYield: { forgingStones, coins } };
  }
  profile.gear.bag.push(item);
  return item;
}

export function reinforceGearSlot(profile, slot) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (!GEAR_SLOTS.includes(slot)) return fail('invalidSlot');
  ensureProfileMeta(profile);
  const currentLv = profile.gear.slotLevels[slot] || 0;
  if (currentLv >= GEAR_SLOT_MAX_LEVEL) return fail('maxLevel');
  if (currentLv >= profile.commander.level) return fail('commanderLevelCap');
  const cost = getSlotReinforceCost(currentLv);
  if ((profile.currencies.coins || 0) < cost.coins) return fail('insufficientCoins');
  if ((profile.currencies.blueprints || 0) < cost.blueprints) return fail('insufficientBlueprints');
  spendCurrency(profile, 'coins', cost.coins);
  spendCurrency(profile, 'blueprints', cost.blueprints);
  const prevBonus = getSlotReinforceBonus(slot, currentLv);
  const nextLv = currentLv + 1;
  profile.gear.slotLevels[slot] = nextLv;
  const nextBonus = getSlotReinforceBonus(slot, nextLv);
  return {
    ok: true,
    slot,
    level: nextLv,
    cost,
    atkGain: nextBonus.atk - prevBonus.atk,
    hpGain: nextBonus.hp - prevBonus.hp,
    specialty: nextBonus.specialty,
    specialtyGain: round4((nextBonus.specialtyValue || 0) - (prevBonus.specialtyValue || 0)),
    bonus: nextBonus,
  };
}

export function equipGearItem(profile, itemId) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);
  const item = profile.gear.bag.find((g) => g && g.id === itemId);
  if (!item) return fail('itemNotFound');
  const previousItemId = profile.gear.equipped[item.slot] ?? null;
  profile.gear.equipped[item.slot] = item.id;
  return {
    ok: true,
    slot: item.slot,
    itemId: item.id,
    previousItemId,
  };
}

export function toggleGearLock(profile, itemId) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);
  const item = profile.gear.bag.find((g) => g && g.id === itemId);
  if (!item) return fail('itemNotFound');
  item.locked = !item.locked;
  return { ok: true, itemId: item.id, locked: item.locked };
}

export function salvageGearItem(profile, itemId) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);
  const idx = profile.gear.bag.findIndex((g) => g && g.id === itemId);
  if (idx === -1) return fail('itemNotFound');
  const item = profile.gear.bag[idx];
  if (profile.gear.equipped[item.slot] === item.id) return fail('itemEquipped');
  if (item.locked === true) return fail('itemLocked');
  if (item.imprint) return fail('imprintedGear');
  if (getSavedGearRoutes(profile, itemId).length) return fail('savedGear');
  profile.gear.bag.splice(idx, 1);
  const yieldVal = getGearSalvageYield(1, item.rarity);
  const stonesGained = addCurrency(profile, 'forgingStones', yieldVal.forgingStones);
  const coinsGained = addCurrency(profile, 'coins', yieldVal.coins);
  return {
    ok: true,
    itemId: item.id,
    forgingStones: stonesGained,
    coins: coinsGained,
  };
}

// Reuse the equipment comparison for every route, even on a returning
// player's first visit. Salvaging must not silently remove a future upgrade.
export function previewSalvageAllLowerGear(profile, options = {}) {
  const slots = selectedGearSlots(options);
  if (!slots) return fail('invalid_slots');
  const gear = profile?.gear;
  if (!Array.isArray(gear?.bag) || !isPlainObject(gear.equipped)
      || !isPlainObject(profile.currencies)) return fail('invalidProfile');
  const byId = new Map(gear.bag.map((item) => [item.id, item]));
  const exclusions = options.keepIds === undefined ? [] : options.keepIds;
  if (!Array.isArray(exclusions) || exclusions.length > gear.bag.length) return fail('invalid_items');
  const excluded = new Set(exclusions);
  if (excluded.size !== exclusions.length) return fail('invalid_items');
  for (const id of excluded) if (typeof id !== 'string' || !byId.has(id)) return fail('invalid_items');
  const keepIds = gear.bag.filter((item) => excluded.has(item.id)).map((item) => item.id);
  const reserved = new Set([...Object.values(gear.equipped), ...keepIds, ...savedGearIds(profile)]);
  // A safer alternative may differ from the top single-slot score. Keep
  // both proposals for every route, including its linked gem page.
  for (const route of [null, ...DOCTRINE_IDS]) {
    const page = profile.doctrines?.routes?.[route]?.page ?? profile.gems?.activePageIndex;
    const candidate = { ...profile, doctrines: { ...profile.doctrines, active: route },
      gems: { ...profile.gems, activePageIndex: page } };
    const proposal = previewAutoEquipGear(candidate);
    for (const change of proposal.replacements || []) reserved.add(change.to);
  }
  const byRarity = Object.fromEntries(RARITIES.map((rarity) => [rarity, 0]));
  const salvagedIds = [], itemDetails = [];
  let protectedCount = 0;
  let stones = 0, coins = 0;
  for (const slot of slots) {
    const equipped = byId.get(gear.equipped[slot]);
    for (const route of [null, ...DOCTRINE_IDS]) {
      const best = bestUpgrade(gear.bag, slot, equipped, route);
      if (best) reserved.add(best.to);
    }
    const score = equipped ? getGearItemScore(equipped) : 0;
    for (const item of gear.bag) {
      if (item.slot !== slot) continue;
      // A lower score alone is insufficient to discard a rarer part.
      if (reserved.has(item.id) || item.imprint || item.setId || item.locked === true || (equipped
          && (RARITY_INDEX[item.rarity] > RARITY_INDEX[equipped.rarity] || getGearItemScore(item) >= score))) {
        protectedCount++;
        continue;
      }
      const reward = getGearSalvageYield(1, item.rarity);
      stones += reward.forgingStones;
      coins += reward.coins;
      byRarity[item.rarity]++;
      salvagedIds.push(item.id);
      // IDs are stable during play. Also compare the proposed parts' values
      // to handle a loaded backup with the same local counters.
      itemDetails.push(JSON.stringify([slot, item.rarity, item.baseAtk, item.baseHp,
        item.subAffixes?.map((sub) => [sub.id, sub.stat, sub.value])]));
    }
  }
  const available = (key) => Math.max(0, MAX_CURRENCY_AMOUNT - cleanNonNeg(profile.currencies[key]));
  const actualCoins = Math.min(coins, available('coins'));
  const forgingStones = Math.min(stones, available('forgingStones'));
  return {
    ok: true, slots, keepIds, salvagedIds, itemDetails, byRarity, protectedCount,
    count: salvagedIds.length, forgingStones, coins: actualCoins,
    capped: coins !== actualCoins || stones !== forgingStones,
  };
}

function matchesSalvageQuote(expected, current) {
  return expected?.ok === true
    && ['count', 'coins', 'forgingStones', 'protectedCount', 'capped'].every((k) => expected[k] === current[k])
    && ['slots', 'keepIds', 'salvagedIds', 'itemDetails'].every((k) => sameItems(expected[k], current[k]))
    && RARITIES.every((key) => expected.byRarity?.[key] === current.byRarity[key]);
}

export function salvageAllLowerGear(profile, options = {}) {
  const quote = previewSalvageAllLowerGear(profile, options);
  if (!quote.ok) return quote;
  if (options.expected !== undefined && !matchesSalvageQuote(options.expected, quote)) return fail('staleGear');
  if (quote.count) {
    const remove = new Set(quote.salvagedIds);
    profile.gear.bag = profile.gear.bag.filter((item) => !remove.has(item.id));
    addCurrency(profile, 'forgingStones', quote.forgingStones);
    addCurrency(profile, 'coins', quote.coins);
  }
  return quote;
}

export function forgeGearSlot(profile, slot, options = {}) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (!GEAR_SLOTS.includes(slot)) return fail('invalidSlot');
  ensureProfileMeta(profile);
  const equippedId = profile.gear.equipped[slot];
  const item = profile.gear.bag.find((g) => g && g.id === equippedId);
  if (!item) return fail('noEquippedItem');
  const nextRarity = NEXT_RARITY[item.rarity];
  if (!nextRarity) return fail('maxRarity');
  const cost = getGearForgeCost(1, item.rarity);
  if (!cost) return fail('maxRarity');
  if ((profile.currencies.forgingStones || 0) < cost.forgingStones) return fail('insufficientForgingStones');
  if ((profile.currencies.coins || 0) < cost.coins) return fail('insufficientCoins');

  const prior = item.subAffixes ?? [];
  if (!Array.isArray(prior) || prior.some((sub) => !gearAffixSpec(sub)) || !validImprintedPart(item, profile)) {
    return fail('invalidProfile');
  }
  const oldRarity = item.rarity;
  const rng = makeRng(profile, options.rng);
  const nextAffixes = rollGearSubAffixes(nextRarity, 1, rng, prior);
  // Keep the paid-for improvement. Hide the same stat after forging, even
  // if the new grade grants an additional sub-affix at the end.
  const hidden = item.imprint ? nextAffixes.findIndex((sub) => sub.stat === prior[item.imprint.index].stat) : -1;
  if (item.imprint && hidden < 0) return fail('imprintedGear');
  spendCurrency(profile, 'forgingStones', cost.forgingStones);
  spendCurrency(profile, 'coins', cost.coins);
  item.tier = 1;
  item.rarity = nextRarity;
  const stats = getGearBaseStats(item.slot, 1, nextRarity);
  item.baseAtk = stats.baseAtk;
  item.baseHp = stats.baseHp;
  item.subAffixes = nextAffixes;
  if (item.imprint) item.imprint.index = hidden;
  return {
    ok: true,
    slot,
    itemId: item.id,
    oldRarity,
    newRarity: nextRarity,
    item,
    cost,
  };
}

// =============================================================================
// 3. Standalone Archero 2 / LoL-Style 18-Socket Gem Page System
//    5 Marks / 5 Seals / 5 Glyphs / 3 Quintessences x 3 Preset Pages
//    (Plus backward-compatible legacy gear-slot API syncing into active page)
// =============================================================================
function isGemBucket(value) {
  return typeof value === 'string' && GEM_BUCKET_ORDER.includes(value);
}

export function getActiveGemPage(profile) {
  if (!isPlainObject(profile?.gems)) return null;
  const pages = Array.isArray(profile.gems.pages) ? profile.gems.pages : [];
  if (!pages.length) return null;
  const idx = clamp(Math.floor(Number(profile.gems.activePageIndex) || 0), 0, pages.length - 1);
  return pages[idx] || null;
}

function getGemPageAt(profile, pageIdx) {
  const pages = Array.isArray(profile?.gems?.pages) ? profile.gems.pages : [];
  if (!pages.length) return { pageIndex: 0, page: null };
  const idx = pageIdx === undefined ? (profile?.gems?.activePageIndex ?? 0) : pageIdx;
  if (!Number.isInteger(idx) || idx < 0 || idx >= pages.length) return { pageIndex: -1, page: null };
  return { pageIndex: idx, page: pages[idx] || null };
}

export function isGemEquippedAnyPage(profile, gemId) {
  if (!isPlainObject(profile?.gems) || typeof gemId !== 'string') return false;
  if (Array.isArray(profile.gems.pages)) {
    for (const pg of profile.gems.pages) {
      if (!isPlainObject(pg?.sockets)) continue;
      for (const b of GEM_BUCKET_ORDER) {
        const arr = pg.sockets[b];
        if (Array.isArray(arr) && arr.includes(gemId)) return true;
      }
    }
  }
  if (isPlainObject(profile.gems.sockets)) {
    for (const slot of GEAR_SLOTS) {
      const arr = profile.gems.sockets[slot];
      if (Array.isArray(arr) && arr.includes(gemId)) return true;
    }
  }
  return false;
}

export function findGemSocket(profile, gemId, pageIdx) {
  if (!isPlainObject(profile?.gems) || typeof gemId !== 'string') return null;
  const { pageIndex, page } = getGemPageAt(profile, pageIdx);
  if (page && isPlainObject(page.sockets)) {
    for (const bucket of GEM_BUCKET_ORDER) {
      const arr = page.sockets[bucket];
      if (!Array.isArray(arr)) continue;
      const idx = arr.indexOf(gemId);
      if (idx !== -1) return { pageIndex, bucket, socketIdx: idx };
    }
  }
  if (isPlainObject(profile.gems.sockets)) {
    for (const slot of GEAR_SLOTS) {
      const arr = profile.gems.sockets[slot];
      if (!Array.isArray(arr)) continue;
      const idx = arr.indexOf(gemId);
      if (idx !== -1) return { slot, socketIdx: idx };
    }
  }
  return null;
}

function findLegacyGemSocket(profile, gemId) {
  if (!isPlainObject(profile?.gems?.sockets) || typeof gemId !== 'string') return null;
  for (const slot of GEAR_SLOTS) {
    const arr = profile.gems.sockets[slot];
    if (!Array.isArray(arr)) continue;
    const idx = arr.indexOf(gemId);
    if (idx !== -1) return { slot, socketIdx: idx };
  }
  return null;
}

function removeGemFromPage(page, gemId) {
  if (!page || !isPlainObject(page.sockets) || typeof gemId !== 'string') return null;
  for (const bucket of GEM_BUCKET_ORDER) {
    const arr = page.sockets[bucket];
    if (!Array.isArray(arr)) continue;
    const idx = arr.indexOf(gemId);
    if (idx !== -1) {
      arr[idx] = null;
      return { bucket, socketIdx: idx };
    }
  }
  return null;
}

const gemOverflowCoins = (rarity) => 50 * ((RARITY_INDEX[rarity] ?? 0) + 1);

export function createGemItem(profile, { bucket, slot, rarity = 'common', affixId, rng } = {}) {
  if (!isPlainObject(profile)) return null;
  ensureProfileMeta(profile);
  const nextRng = makeRng(profile, rng);
  const chosenRarity = RARITIES.includes(rarity) ? rarity : 'common';
  const requestedBucket = isGemBucket(bucket) ? bucket : null;
  const requestedSlot = GEAR_SLOTS.includes(slot) ? slot : null;

  let chosenAffixId = null;
  if (typeof affixId === 'string' && Object.hasOwn(GEM_AFFIXES, affixId)) {
    const spec = GEM_AFFIXES[affixId];
    const val = getGemAffixValue(affixId, chosenRarity);
    const slotOk = !requestedSlot || spec.eligibleSlots.includes(requestedSlot);
    const bucketOk = !requestedBucket || getGemBucketForAffix(affixId) === requestedBucket;
    if (val !== null && slotOk && bucketOk) {
      chosenAffixId = affixId;
    }
  }

  if (!chosenAffixId && requestedBucket) {
    let pool = getEligibleGemAffixesByBucket(requestedBucket, chosenRarity);
    if (requestedSlot) {
      const slotPool = pool.filter((a) => a.eligibleSlots.includes(requestedSlot));
      if (slotPool.length > 0) pool = slotPool;
    }
    const picked = weightedPick(pool, (a) => a.weight ?? 1, nextRng);
    chosenAffixId = picked ? picked.id : null;
  }

  if (!chosenAffixId) {
    const fallbackSlot = requestedSlot || GEAR_SLOTS[Math.floor(nextRng() * GEAR_SLOTS.length)];
    const pool = getEligibleGemAffixes(fallbackSlot, chosenRarity);
    const picked = weightedPick(pool, (a) => a.weight ?? 1, nextRng);
    chosenAffixId = picked ? picked.id : 'flat_atk';
  }

  const spec = GEM_AFFIXES[chosenAffixId] || GEM_AFFIXES.flat_atk;
  const chosenBucket = getGemBucketForAffix(chosenAffixId);
  const chosenSlot = (requestedSlot && spec.eligibleSlots.includes(requestedSlot))
    ? requestedSlot
    : (spec.eligibleSlots[0] || 'helmet');
  const value = getGemAffixValue(chosenAffixId, chosenRarity);
  const gem = {
    id: newItemId(profile.gems, 'nextGemId', 'gem_'),
    bucket: chosenBucket,
    slot: chosenSlot,
    rarity: chosenRarity,
    affixId: chosenAffixId,
    value,
    locked: false,
  };

  if (profile.gems.bag.length >= GEM_BAG_LIMIT) {
    const bonusCoins = gemOverflowCoins(chosenRarity);
    const coins = addCurrency(profile, 'coins', bonusCoins);
    return { ...gem, autoConverted: true, coins };
  }
  profile.gems.bag.push(gem);
  return gem;
}

export function equipGem(profile, target, socketIdx, gemId, pageIdx) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);

  // Mode A: Standalone S3/S4 LoL Gem Page socketing (mark / seal / glyph / quint)
  if (isGemBucket(target)) {
    const cap = GEM_BUCKET_INFO[target].cap;
    if (!Number.isInteger(socketIdx) || socketIdx < 0 || socketIdx >= cap) {
      return fail('invalidSocket');
    }
    const gem = profile.gems.bag.find((g) => g && g.id === gemId);
    if (!gem) return fail('gemNotFound');
    const gemBucket = getGemBucketForAffix(gem.affixId);
    if (gemBucket !== target) return fail('bucketMismatch');

    const { pageIndex, page } = getGemPageAt(profile, pageIdx);
    if (!page) return fail('invalidPage');
    const sockets = page.sockets[target];
    if (sockets[socketIdx] === gemId) {
      return { ok: true, pageIndex, bucket: target, socketIdx, gemId, replacedGemId: null, alreadyEquipped: true };
    }

    // Move gem if it was already socketed elsewhere on this same page
    const prevIdx = sockets.indexOf(gemId);
    if (prevIdx !== -1) sockets[prevIdx] = null;

    const replacedGemId = sockets[socketIdx] ?? null;
    sockets[socketIdx] = gemId;
    return { ok: true, pageIndex, bucket: target, socketIdx, gemId, replacedGemId };
  }

  // Mode B: Backward-compatible legacy gear-slot socketing (also syncs into active Gem Page)
  const slot = target;
  if (!GEAR_SLOTS.includes(slot)) return fail('invalidSlot');
  if (!Number.isInteger(socketIdx) || socketIdx < 0 || socketIdx >= GEM_SOCKETS_PER_SLOT) {
    return fail('invalidSocket');
  }
  const gem = profile.gems.bag.find((g) => g && g.id === gemId);
  if (!gem) return fail('gemNotFound');
  if (gem.slot !== slot) return fail('slotMismatch');

  const sockets = profile.gems.sockets[slot];
  if (sockets[socketIdx] === gemId) {
    return { ok: true, slot, socketIdx, gemId, replacedGemId: null, alreadyEquipped: true };
  }

  // Anti-duplicate affix rule for legacy gear-slot calls
  const gemById = new Map(profile.gems.bag.map((g) => [g.id, g]));
  for (let i = 0; i < GEM_SOCKETS_PER_SLOT; i += 1) {
    if (i === socketIdx) continue;
    const otherId = sockets[i];
    if (!otherId || otherId === gemId) continue;
    const other = gemById.get(otherId);
    if (other && other.affixId === gem.affixId) {
      return fail('duplicateAffixInSlot');
    }
  }

  const prevLegacy = findLegacyGemSocket(profile, gemId);
  if (prevLegacy) {
    profile.gems.sockets[prevLegacy.slot][prevLegacy.socketIdx] = null;
  }

  const replacedGemId = sockets[socketIdx] ?? null;
  sockets[socketIdx] = gemId;

  // Keep active Gem Page synced so computeMetaStats reflects legacy calls transparently
  const activePage = getActiveGemPage(profile);
  if (activePage) {
    if (replacedGemId) removeGemFromPage(activePage, replacedGemId);
    const b = getGemBucketForAffix(gem.affixId);
    const pageArr = activePage.sockets[b];
    if (Array.isArray(pageArr) && !pageArr.includes(gemId)) {
      const emptyIdx = pageArr.indexOf(null);
      if (emptyIdx !== -1) pageArr[emptyIdx] = gemId;
    }
  }

  return { ok: true, slot, socketIdx, gemId, replacedGemId };
}

export function unequipGem(profile, targetOrGemId, socketIdx, pageIdx) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);

  // Mode A: Standalone Gem Page bucket + socketIdx
  if (isGemBucket(targetOrGemId) && Number.isInteger(socketIdx)) {
    const cap = GEM_BUCKET_INFO[targetOrGemId].cap;
    if (socketIdx < 0 || socketIdx >= cap) return fail('invalidSocket');
    const { pageIndex, page } = getGemPageAt(profile, pageIdx);
    if (!page) return fail('invalidPage');
    const removedGemId = page.sockets[targetOrGemId][socketIdx] ?? null;
    page.sockets[targetOrGemId][socketIdx] = null;
    if (removedGemId && pageIndex === profile.gems.activePageIndex) {
      const leg = findLegacyGemSocket(profile, removedGemId);
      if (leg) profile.gems.sockets[leg.slot][leg.socketIdx] = null;
    }
    return { ok: true, pageIndex, bucket: targetOrGemId, socketIdx, removedGemId };
  }

  // Mode B: Legacy gear slot + socketIdx
  if (GEAR_SLOTS.includes(targetOrGemId) && Number.isInteger(socketIdx)) {
    if (socketIdx < 0 || socketIdx >= GEM_SOCKETS_PER_SLOT) return fail('invalidSocket');
    const removedGemId = profile.gems.sockets[targetOrGemId][socketIdx] ?? null;
    profile.gems.sockets[targetOrGemId][socketIdx] = null;
    if (removedGemId) {
      removeGemFromPage(getActiveGemPage(profile), removedGemId);
    }
    return { ok: true, slot: targetOrGemId, socketIdx, removedGemId };
  }

  // Mode C: By gemId directly (clears from active/specified page + legacy slot)
  if (typeof targetOrGemId === 'string' && socketIdx === undefined) {
    const { pageIndex, page } = getGemPageAt(profile, pageIdx);
    if (!page) return fail('invalidPage');
    const removedFromPage = removeGemFromPage(page, targetOrGemId);
    const leg = findLegacyGemSocket(profile, targetOrGemId);
    if (leg) profile.gems.sockets[leg.slot][leg.socketIdx] = null;
    if (removedFromPage) {
      return {
        ok: true,
        pageIndex,
        bucket: removedFromPage.bucket,
        socketIdx: removedFromPage.socketIdx,
        removedGemId: targetOrGemId,
      };
    }
    if (leg) {
      return { ok: true, slot: leg.slot, socketIdx: leg.socketIdx, removedGemId: targetOrGemId };
    }
    return { ok: true, bucket: null, slot: null, socketIdx: -1, removedGemId: null };
  }

  return fail('invalidSocket');
}

export function setActiveGemPage(profile, pageIndex) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);
  const idx = pageIndex;
  if (!Number.isInteger(idx) || idx < 0 || idx >= profile.gems.pages.length) {
    return fail('invalidPage');
  }
  profile.gems.activePageIndex = idx;
  // An explicit switch updates this tactic's linked preset. An unbound
  // tactic keeps following whichever page the player last chose.
  const route = profile.doctrines?.routes?.[profile.doctrines?.active];
  if (route && route.page !== null) route.page = idx < GEM_PAGE_COUNT ? idx : null;
  return { ok: true, pageIndex: idx, page: profile.gems.pages[idx] };
}

export function clearGemPage(profile, pageIdx) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);
  const { pageIndex, page } = getGemPageAt(profile, pageIdx);
  if (!page) return fail('invalidPage');
  let cleared = 0;
  for (const bucket of GEM_BUCKET_ORDER) {
    const arr = page.sockets[bucket];
    for (let i = 0; i < arr.length; i += 1) {
      if (arr[i] !== null) {
        if (pageIndex === profile.gems.activePageIndex) {
          const leg = findLegacyGemSocket(profile, arr[i]);
          if (leg) profile.gems.sockets[leg.slot][leg.socketIdx] = null;
        }
        arr[i] = null;
        cleared += 1;
      }
    }
  }
  return { ok: true, pageIndex, cleared };
}

const gemFit = createGemFit(computeMetaStats, gemAutoScore);
const gemSynthesis = createGemSynthesis(gemFit, synthesizeGems);
const gemRecycle = createGemRecycle(gemFit, {
  gemLimit: GEM_BAG_LIMIT, coinLimit: MAX_CURRENCY_AMOUNT, overflowValue: gemOverflowCoins,
  addCoins: (profile, amount) => addCurrency(profile, 'coins', amount),
});
export const previewGemFit = gemFit.preview;
export const applyGemFit = gemFit.apply;
export const restoreGemFit = gemFit.restore;
export const previewGemSynthesis = gemSynthesis.preview;
export const applyGemSynthesis = gemSynthesis.apply;
export const previewGemRecycle = gemRecycle.preview;
export const applyGemRecycle = gemRecycle.apply;
export const getDoctrineRewardSources = createRewardSources({
  previewTrial: getTrialRewardPreview, getWashOptions: getTargetWashOptions,
  equipped: isGemEquippedAnyPage, gemLimit: GEM_BAG_LIMIT,
});

export function autoFillGemPage(profile, pageIdx) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (!Array.isArray(profile.gems?.pages)) ensureProfileMeta(profile);
  const result = gemFit.recommend(profile, { pageIndex: pageIdx });
  if (!result.ok) return fail(result.reason);
  if (!result.gemsChanged) return fail('already_optimal');
  profile.gems.pages[result.pageIndex].sockets = result.next;
  return { ok: true, pageIndex: result.pageIndex, gemsChanged: result.gemsChanged };
}

export function toggleGemLock(profile, gemId) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);
  const gem = profile.gems.bag.find((g) => g && g.id === gemId);
  if (!gem) return fail('gemNotFound');
  gem.locked = !gem.locked;
  return { ok: true, gemId: gem.id, locked: gem.locked };
}

export function synthesizeGems(profile, { bucket, slot, rarity, all = false, rng } = {}) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (bucket !== undefined && !isGemBucket(bucket)) return fail('invalidBucket');
  if (slot !== undefined && !GEAR_SLOTS.includes(slot)) return fail('invalidSlot');
  if (rarity !== undefined && !RARITIES.includes(rarity)) return fail('invalidRarity');
  if (rarity === 'supreme') return fail('maxRarity');
  ensureProfileMeta(profile);

  const nextRng = makeRng(profile, rng);
  const equippedIds = new Set();
  for (const pg of profile.gems.pages) {
    for (const b of GEM_BUCKET_ORDER) {
      for (const id of pg.sockets[b]) {
        if (id) equippedIds.add(id);
      }
    }
  }
  for (const s of GEAR_SLOTS) {
    for (const id of profile.gems.sockets[s]) {
      if (id) equippedIds.add(id);
    }
  }

  const raritiesToCheck = rarity ? [rarity] : RARITIES.slice(0, RARITIES.length - 1);
  const consumed = [];
  const created = [];

  if (slot !== undefined && bucket === undefined) {
    // Explicit legacy gear-slot grouping
    for (const r of raritiesToCheck) {
      const nextRarity = NEXT_RARITY[r];
      if (!nextRarity) continue;
      while (true) {
        const eligible = profile.gems.bag.filter(
          (g) => g && g.slot === slot && g.rarity === r && !g.locked && !g.pendingWash && !equippedIds.has(g.id)
        );
        if (eligible.length < SYNTHESIS_COUNT) break;
        const batch = eligible.slice(0, SYNTHESIS_COUNT);
        const batchIds = new Set(batch.map((g) => g.id));
        profile.gems.bag = profile.gems.bag.filter((g) => !batchIds.has(g.id));
        for (const g of batch) consumed.push(g.id);
        const fresh = createGemItem(profile, { slot, rarity: nextRarity, rng: nextRng });
        if (fresh) created.push(fresh);
        if (!all) {
          return {
            ok: true,
            count: created.length,
            consumedCount: consumed.length,
            consumed,
            created,
          };
        }
      }
    }
  } else {
    // Primary S3/S4 LoL category (bucket) grouping: 5 Marks -> 1 higher-rarity Mark, etc.
    const bucketsToCheck = bucket ? [bucket] : GEM_BUCKET_ORDER;
    for (const r of raritiesToCheck) {
      const nextRarity = NEXT_RARITY[r];
      if (!nextRarity) continue;
      for (const b of bucketsToCheck) {
        while (true) {
          const eligible = profile.gems.bag.filter(
            (g) => g
              && getGemBucketForAffix(g.affixId) === b
              && g.rarity === r
              && !g.locked && !g.pendingWash
              && !equippedIds.has(g.id)
          );
          if (eligible.length < SYNTHESIS_COUNT) break;
          const batch = eligible.slice(0, SYNTHESIS_COUNT);
          const batchIds = new Set(batch.map((g) => g.id));
          const commonSlot = batch.every((g) => g.slot === batch[0].slot) ? batch[0].slot : undefined;
          profile.gems.bag = profile.gems.bag.filter((g) => !batchIds.has(g.id));
          for (const g of batch) consumed.push(g.id);
          const fresh = createGemItem(profile, {
            bucket: b,
            slot: commonSlot,
            rarity: nextRarity,
            rng: nextRng,
          });
          if (fresh) created.push(fresh);
          if (!all) {
            return {
              ok: true,
              count: created.length,
              consumedCount: consumed.length,
              consumed,
              created,
            };
          }
        }
      }
    }
  }

  if (created.length === 0) return fail('insufficientGems');
  return {
    ok: true,
    count: created.length,
    consumedCount: consumed.length,
    consumed,
    created,
  };
}

export function autoSynthesizeAllGems(profile, options = {}) {
  return synthesizeGems(profile, { all: true, bucket: options.bucket, rng: options.rng });
}

export function getGemWashPreview(profile, gemId, options = {}) {
  return randomWashPreview(profile, gemId, options, findLegacyGemSocket, MAX_CURRENCY_AMOUNT);
}

export function washGem(profile, gemId, options = {}) {
  const quote = getGemWashPreview(profile, gemId, options);
  if (!quote.ok || !quote.affordable) return fail(quote.reason);
  if (options.expected !== undefined && !sameQuote(options.expected, quote)) return fail('staleWash');
  const gem = profile.gems.bag.find(g => g.id === gemId);
  const { cost, oldAffixId, oldValue } = quote;
  if (!spendCurrency(profile, 'washSolvent', cost)) return fail('insufficientWashSolvent');
  const picked = weightedPick(quote.options, a => a.weight, makeRng(profile, options.rng));
  const newAffixId = picked.affixId, newValue = picked.value;
  if (options.previewOnly === true) {
    gem.pendingWash = { affixId: newAffixId, value: newValue };
    return { ok: true, preview: true, gemId, oldAffixId, oldValue, newAffixId, newValue, cost };
  }
  gem.affixId = newAffixId;
  gem.bucket = quote.bucket;
  const slots = GEM_AFFIXES[newAffixId].eligibleSlots;
  if (!slots.includes(gem.slot)) gem.slot = slots[0] || gem.slot;
  gem.value = newValue;
  return { ok: true, gemId, oldAffixId, newAffixId, newValue, cost };
}

export function resolveGemWash(profile, gemId, accept = true, options = {}) {
  if (!Array.isArray(profile?.gems?.bag)) return fail('invalidProfile');
  if (typeof accept !== 'boolean') return fail('staleWash');
  const gem = profile.gems.bag.find((g) => g && g.id === gemId);
  if (!gem) return fail('gemNotFound');
  if (!isPlainObject(gem.pendingWash)) return fail('noPendingWash');
  const oldAffixId = gem.affixId;
  const { affixId: nextAffixId, value: nextValue } = gem.pendingWash;
  if (options?.expected !== undefined && !sameQuote(options.expected, gem.pendingWash)) return fail('staleWash');
  if (accept) {
    if (gem.locked) return fail('gemLocked');
    const keep = washKeep(profile.gems.bag, options);
    if (!keep) return fail('invalidKeepIds');
    if (keep.has(gemId)) return fail('gemProtected');
    // A legacy socket can change after the paid preview, including on a
    // different device. Preserve the pending choice if it no longer fits.
    if (nextAffixId === oldAffixId || !Object.hasOwn(GEM_AFFIXES, nextAffixId)
      || getGemAffixValue(nextAffixId, gem.rarity) == null
      || getGemBucketForAffix(nextAffixId) !== getGemBucketForAffix(oldAffixId)) return fail('noAlternativeAffix');
    const location = findLegacyGemSocket(profile, gemId);
    if (location) {
      if (!GEM_AFFIXES[nextAffixId].eligibleSlots.includes(location.slot)) return fail('slotMismatch');
      const used = profile.gems.sockets[location.slot];
      if (profile.gems.bag.some((other) => other.id !== gemId && used.includes(other.id)
          && other.affixId === nextAffixId)) return fail('duplicateAffixInSlot');
    }
  }
  delete gem.pendingWash;
  if (accept) {
    gem.affixId = nextAffixId;
    gem.bucket = getGemBucketForAffix(nextAffixId);
    const nextSpec = GEM_AFFIXES[nextAffixId];
    if (!nextSpec.eligibleSlots.includes(gem.slot)) {
      gem.slot = nextSpec.eligibleSlots[0] || gem.slot;
    }
    gem.value = getGemAffixValue(nextAffixId, gem.rarity);
  }
  return {
    ok: true,
    accepted: Boolean(accept),
    gemId: gem.id,
    oldAffixId,
    newAffixId: gem.affixId,
    newValue: gem.value ?? nextValue,
  };
}

const WASH_COINS = { epic: 1500, legendary: 4500, mythic: 15000, supreme: 45000 };

// A quote never changes a gem, a page, a wallet, a lock or the RNG state.
// The full list also explains how to unlock recipes on inactive routes.
export function getTargetWashOptions(profile, gemId, settings = {}) {
  const reject = (reason) => ({ ok: false, reason, options: [] });
  if (!Array.isArray(profile?.gems?.bag) || !isPlainObject(profile.currencies)) return reject('invalidProfile');
  const gem = profile.gems.bag.find((g) => g?.id === gemId);
  if (!gem) return reject('gemNotFound');
  if (!Object.hasOwn(WASH_COINS, gem.rarity)) return reject('rarityTooLow');
  if (gem.locked) return reject('gemLocked');
  if (gem.pendingWash) return reject('pendingWash');
  const keep = washKeep(profile.gems.bag, settings);
  if (!keep) return reject('invalidKeepIds');
  if (keep.has(gemId)) return reject('gemProtected');
  if (isGemEquippedAnyPage(profile, gemId)) return reject('gemEquipped');
  const highest = profile.campaign?.highestCleared;
  if (!Number.isInteger(highest) || highest < 0 || highest > TOTAL_STAGES) return reject('invalidProfile');
  const dossier = readDoctrines(profile.doctrines, highest);
  if (!dossier || !Object.hasOwn(GEM_AFFIXES, gem.affixId)) return reject('invalidProfile');
  const bucket = getGemBucketForAffix(gem.affixId);
  const unit = getGemWashCost(gem.rarity);
  const copies = countWashCopies(profile.gems.bag)(gem);
  const options = [];
  for (const routeId of DOCTRINE_IDS) {
    const { material, missing, regular, frontier: rare } = TARGET_WASH_ROUTES[routeId];
    const cost = { coins: WASH_COINS[gem.rarity], washSolvent: unit * 3, [material]: 12 * unit * unit };
    for (const key of Object.keys(cost)) {
      const n = profile.currencies[key];
      if (!Number.isSafeInteger(n) || n < 0 || n > MAX_CURRENCY_AMOUNT) return reject('invalidProfile');
    }
    const funds = profile.currencies;
    const resource = funds.coins < cost.coins ? 'insufficientCoins'
      : funds.washSolvent < cost.washSolvent ? 'insufficientWashSolvent'
      : funds[material] < cost[material] ? missing : null;
    for (const frontier of [false, true]) {
      const { earned, required, unlocked } = workshopAccess(dossier, highest, routeId, frontier);
      for (const affixId of frontier ? rare : regular) {
        if (affixId === gem.affixId || getGemBucketForAffix(affixId) !== bucket) continue;
        const value = getGemAffixValue(affixId, gem.rarity);
        if (value === null) continue;
        options.push({
          gemId, rarity: gem.rarity, bucket, oldAffixId: gem.affixId, oldValue: gem.value,
          affixId, value, routeId, frontier, earned, required, unlocked, ...copies,
          cost: { ...cost }, affordable: !resource, reason: unlocked ? resource : 'doctrineLocked',
        });
      }
    }
  }
  if (!options.length) return reject('noAlternativeAffix');
  return { ok: true, options };
}

export function applyTargetWash(profile, request) {
  if (!isPlainObject(request) || !isPlainObject(request.expected)) return fail('staleWash');
  const { gemId, affixId, expected } = request;
  const offer = getTargetWashOptions(profile, gemId, request);
  if (!offer.ok) return fail(offer.reason);
  const quote = offer.options.find((option) => option.affixId === affixId);
  if (!quote) return fail('staleWash');
  if (!quote.unlocked || !quote.affordable) return fail(quote.reason);
  const fields = [
    'gemId', 'rarity', 'bucket', 'oldAffixId', 'oldValue', 'affixId', 'value', 'routeId', 'frontier',
    'ownedAtTier', 'remainingAtTier', 'pendingAtTier', 'lastCopy', 'stableSameTier',
  ];
  if (!expected.unlocked || !expected.affordable || fields.some((field) => expected[field] !== quote[field])
      || Object.keys(quote.cost).some((key) => expected.cost?.[key] !== quote.cost[key])) return fail('staleWash');
  const gem = profile.gems.bag.find((g) => g.id === gemId);
  // All preconditions are checked before spending. A confirmed result is
  // protected from one-click synthesis until the player explicitly unlocks it.
  for (const [key, amount] of Object.entries(quote.cost)) spendCurrency(profile, key, amount);
  gem.affixId = affixId;
  gem.value = quote.value;
  const slots = GEM_AFFIXES[affixId].eligibleSlots;
  if (!slots.includes(gem.slot)) gem.slot = slots[0];
  gem.locked = true;
  return { ok: true, ...quote, locked: true };
}

function minRarityOf(a, b) {
  return (RARITY_INDEX[a] ?? 0) >= (RARITY_INDEX[b] ?? 0) ? a : b;
}

// Read only public costs and capacity. No roll, item or future random
// state is exposed. Gear can drop zero to one time per draw, gems once.
export function previewSupplyCrate(profile, tier = 'ordinary', count = 1, options = {}) {
  if (!isPlainObject(profile) || !isPlainObject(profile.currencies)) return fail('invalidProfile');
  if (typeof tier !== 'string' || !Object.hasOwn(SUPPLY_CRATES, tier)) return fail('invalidCrateTier');
  if (!isPlainObject(options) || (options.currency !== undefined
      && options.currency !== 'diamonds' && options.currency !== 'keys')) return fail('invalidCurrency');
  if (!Number.isInteger(count) || count < 1 || count > 10) return fail('invalidCount');
  const gems = profile.gems?.bag, gear = profile.gear?.bag;
  if (!Array.isArray(gems) || !Array.isArray(gear) || gems.length > GEM_BAG_LIMIT || gear.length > GEAR_BAG_LIMIT) {
    return fail('invalidProfile');
  }
  const spec = SUPPLY_CRATES[tier];
  const keyCost = spec.costKeys * count;
  const diamondCost = spec.costDiamonds * count;
  const unlimited = hasUnlimitedDiamonds(profile);
  const balance = {};
  for (const key of ['keys', 'diamonds', 'coins', 'manuals', 'washSolvent', 'forgingStones']) {
    const n = profile.currencies[key] ?? 0;
    if (!Number.isFinite(n) || n < 0 || n > MAX_CURRENCY_AMOUNT) return fail('invalidProfile');
    balance[key] = n;
  }
  if (unlimited) balance.diamonds = UNLIMITED_DIAMONDS;
  if (balance.coins === 0 && Number.isFinite(profile.currency) && profile.currency > 0) {
    if (profile.currency > MAX_CURRENCY_AMOUNT) return fail('invalidProfile');
    balance.coins = profile.currency;
  }
  let paidWith = options.currency;
  if (!paidWith) {
    if (unlimited) paidWith = 'diamonds';
    else if (balance.keys >= keyCost) paidWith = 'keys';
    else if (balance.diamonds >= diamondCost) paidWith = 'diamonds';
    else return fail('insufficientCurrency');
  }
  const cost = paidWith === 'keys' ? keyCost : diamondCost;
  const actualCost = paidWith === 'diamonds' && unlimited ? 0 : cost;
  if (balance[paidWith] < actualCost) return fail(paidWith === 'keys' ? 'insufficientKeys' : 'insufficientDiamonds');

  const stage = profile.campaign?.highestCleared ?? 0;
  const opened = profile.totalCratesOpened ?? 0;
  const pity = {};
  for (const key of ['ordinary', 'radiant', 'radiantMythic']) {
    const v = profile.cratePity?.[key] ?? 0;
    if (!Number.isInteger(v) || v < 0 || v > 1000) return fail('invalidProfile');
    pity[key] = v;
  }
  if (!Number.isInteger(stage) || stage < 0 || stage > TOTAL_STAGES
      || !Number.isInteger(opened) || opened < 0 || opened > 1e10) return fail('invalidProfile');

  const baseStage = Math.max(1, stage);
  const gemFree = GEM_BAG_LIMIT - gems.length;
  const gearFree = GEAR_BAG_LIMIT - gear.length;
  const convertedGems = Math.max(0, count - gemFree);
  const maxSalvagedGear = Math.max(0, count - gearFree);
  const baseCoins = count * (tier === 'radiant' ? 220 + 25 * baseStage : 90 + 12 * baseStage);
  const maxTier = weights => RARITIES.filter(id => weights[id] > 0).at(-1);
  const topGem = maxTier(spec.gemWeights);
  const topGear = getGearSalvageYield(1, maxTier(getStageDropRarityWeights(baseStage)));
  const capBounds = {
    coins: baseCoins + convertedGems * gemOverflowCoins(topGem) + maxSalvagedGear * topGear.coins,
    manuals: count * spec.manualsRange[1],
    washSolvent: count * spec.solventRange[1],
    forgingStones: maxSalvagedGear * topGear.forgingStones,
  };
  const capRisk = Object.keys(capBounds).filter(key => capBounds[key] > MAX_CURRENCY_AMOUNT - balance[key]);
  return {
    ok: true, tier, count, paidWith, cost, actualCost, unlimited, keyCost, diamondCost,
    baseStage, baseCoins, gemFree, gearFree, gemsAdded: count - convertedGems,
    convertedGems, maxSalvagedGear, atRisk: convertedGems > 0 || maxSalvagedGear > 0,
    capRisk, balance, pity, opened,
    // A quote cannot be reused, even at a capped lifetime counter with
    // unlimited diamonds and two full inventories. Every draw creates an ID.
    nextGemId: profile.gems.nextGemId ?? 1,
  };
}

export function openSupplyCrate(profile, tier = 'ordinary', count = 1, options = {}) {
  const quote = previewSupplyCrate(profile, tier, count, options);
  if (!quote.ok) return quote;
  if (options.expected !== undefined) {
    if (!sameQuote(options.expected, quote)) return fail('staleCrate');
    if ((quote.atRisk || quote.capRisk.length) && options.confirmed !== true) return fail('confirmCrateOverflow');
  } else if (options.confirmed !== undefined) return fail('staleCrate');
  const { paidWith, cost, actualCost, baseStage, baseCoins } = quote;
  const draws = count;
  const spec = SUPPLY_CRATES[tier];
  ensureProfileMeta(profile);
  if (!spendCurrency(profile, paidWith, cost)) return fail('insufficientCurrency');
  profile.totalCratesOpened = Math.min(1e10, (Number(profile.totalCratesOpened) || 0) + draws);
  const rng = makeRng(profile, options.rng);
  const gearTier = clamp(Math.ceil(baseStage / STAGES_PER_CHAPTER), 1, 20);

  const gems = [];
  const gear = [];
  const currencies = { coins: 0, manuals: 0, washSolvent: 0, forgingStones: 0 };
  const gross = { coins: baseCoins, manuals: 0, washSolvent: 0, forgingStones: 0 };

  for (let i = 0; i < draws; i += 1) {
    let rarity = rollRarity(spec.gemWeights, rng);

    if (tier === 'ordinary') {
      profile.cratePity.ordinary = (profile.cratePity.ordinary || 0) + 1;
      if (profile.cratePity.ordinary >= spec.pityEpicAt) {
        rarity = minRarityOf(rarity, 'epic');
        profile.cratePity.ordinary = 0;
      } else if ((RARITY_INDEX[rarity] ?? 0) >= RARITY_INDEX.epic) {
        profile.cratePity.ordinary = 0;
      }
    } else {
      profile.cratePity.radiant = (profile.cratePity.radiant || 0) + 1;
      profile.cratePity.radiantMythic = (profile.cratePity.radiantMythic || 0) + 1;
      if (profile.cratePity.radiantMythic >= spec.pityMythicAt) {
        rarity = minRarityOf(rarity, 'mythic');
        profile.cratePity.radiantMythic = 0;
        profile.cratePity.radiant = 0;
      } else if (profile.cratePity.radiant >= spec.pityLegendaryAt) {
        rarity = minRarityOf(rarity, 'legendary');
        profile.cratePity.radiant = 0;
      } else if (profile.cratePity.radiant % spec.pityEpicAt === 0) {
        rarity = minRarityOf(rarity, 'epic');
      }
      if ((RARITY_INDEX[rarity] ?? 0) >= RARITY_INDEX.mythic) {
        profile.cratePity.radiantMythic = 0;
        profile.cratePity.radiant = 0;
      } else if ((RARITY_INDEX[rarity] ?? 0) >= RARITY_INDEX.legendary) {
        profile.cratePity.radiant = 0;
      }
    }

    const gem = createGemItem(profile, { rarity, rng });
    if (gem) gems.push(gem);

    const [minM, maxM] = spec.manualsRange;
    const manuals = minM + Math.floor(rng() * (maxM - minM + 1));
    const coins = baseCoins / draws;
    gross.manuals += manuals;
    if (gem?.autoConverted) gross.coins += gemOverflowCoins(gem.rarity);
    currencies.manuals += addCurrency(profile, 'manuals', manuals);
    currencies.coins += addCurrency(profile, 'coins', coins);

    const [minS, maxS] = spec.solventRange;
    if (maxS > 0) {
      const solvent = minS + Math.floor(rng() * (maxS - minS + 1));
      gross.washSolvent += solvent;
      currencies.washSolvent += addCurrency(profile, 'washSolvent', solvent);
    }

    if (rng() < spec.gearDropChance) {
      const gRarity = tier === 'radiant'
        ? minRarityOf(rollRarity(getStageDropRarityWeights(baseStage), rng), 'rare')
        : rollRarity(getStageDropRarityWeights(baseStage), rng);
      const item = createGearItem(profile, { tier: gearTier, rarity: gRarity, rng });
      if (item?.autoSalvaged) {
        const salvage = getGearSalvageYield(item.tier, item.rarity);
        gross.coins += salvage.coins;
        gross.forgingStones += salvage.forgingStones;
      }
      if (item) gear.push(item);
    }
  }

  const received = receivedDrops(currencies.coins, gems, gear);
  currencies.coins = received.coins;
  currencies.forgingStones = received.forgingStones;
  const lost = {};
  for (const key of Object.keys(gross)) lost[key] = Math.max(0, gross[key] - currencies[key]);
  return {
    ok: true,
    tier,
    count: draws,
    paidWith,
    cost,
    actualCost,
    ...received,
    currencies,
    lost,
    pity: { ...profile.cratePity },
  };
}

// =============================================================================
// 4. Skill Leveling & Gun Research + Bastion Wall Upgrades
// =============================================================================
export function upgradeSkill(profile, skillId) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (!SKILL_IDS.includes(skillId)) return fail('unknownSkill');
  if (!getUnlockedSkills(profile).includes(skillId)) return fail('skillLocked');
  ensureProfileMeta(profile);
  const currentLv = profile.skills[skillId] || 1;
  const maxLv = getSkillMaxMetaLevel(skillId);
  if (currentLv >= maxLv) return fail('maxLevel');
  const cost = getSkillUpgradeCost(skillId, currentLv);
  if ((profile.currencies.coins || 0) < cost.coins) return fail('insufficientCoins');
  if ((profile.currencies.manuals || 0) < cost.manuals) return fail('insufficientManuals');
  spendCurrency(profile, 'coins', cost.coins);
  spendCurrency(profile, 'manuals', cost.manuals);
  profile.skills[skillId] = currentLv + 1;
  return {
    ok: true,
    skillId,
    level: currentLv + 1,
    cost,
    globalCritDmgGain: 0.02,
  };
}

export function upgradeBastion(profile) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);
  const currentLv = profile.bastion.level || 1;
  if (currentLv >= BASTION_MAX_LEVEL) return fail('maxLevel');
  const cost = getBastionUpgradeCost(currentLv);
  if ((profile.currencies.coins || 0) < cost.coins) return fail('insufficientCoins');
  if ((profile.currencies.wallMats || 0) < cost.wallMats) return fail('insufficientWallMats');
  spendCurrency(profile, 'coins', cost.coins);
  spendCurrency(profile, 'wallMats', cost.wallMats);
  const nextLv = currentLv + 1;
  profile.bastion.level = nextLv;
  const newlyUnlockedSkill = WALL_SKILLS.find((s) => s.unlockLevel === nextLv)?.id ?? null;
  return {
    ok: true,
    level: nextLv,
    cost,
    newlyUnlockedSkill,
    bastionStats: getBastionStats(nextLv),
  };
}

// One quote for gear / skill / wall and for balancing all six gear slots.
// No equipment changes, forging, salvage or other implicit spending. The
// quote stops at the first level we cannot afford and never mutates a profile.
export function previewTraining(profile, request) {
  if (!isPlainObject(request) || !isPlainObject(profile?.currencies)) return fail('invalidProfile');
  const { kind, id, count } = request;
  if (!Number.isInteger(count) || count < 1 || count > GEAR_SLOT_MAX_LEVEL) return fail('invalidCount');
  const isGear = kind === 'gear' || kind === 'squad';
  if (!isGear && kind !== 'wall' && kind !== 'skill') return fail('invalidTraining');
  if (kind === 'gear' && !GEAR_SLOTS.includes(id)) return fail('invalidSlot');
  if (kind === 'skill' && !SKILL_IDS.includes(id)) return fail('unknownSkill');
  if (kind === 'skill' && !getUnlockedSkills(profile).includes(id)) return fail('skillLocked');

  const material = isGear ? 'blueprints' : kind === 'wall' ? 'wallMats' : 'manuals';
  const missing = isGear ? 'insufficientBlueprints' : kind === 'wall' ? 'insufficientWallMats' : 'insufficientManuals';
  const cap = isGear ? Math.min(GEAR_SLOT_MAX_LEVEL, profile.commander?.level)
    : kind === 'wall' ? BASTION_MAX_LEVEL : getSkillMaxMetaLevel(id);
  const ids = kind === 'squad' ? GEAR_SLOTS : [kind === 'wall' ? 'wall' : id];
  const slots = {};
  const canUse = (v) => Number.isSafeInteger(v) && v >= 0 && v <= MAX_CURRENCY_AMOUNT;
  if (!Number.isInteger(cap) || cap < 1 || !canUse(profile.currencies.coins)
    || !canUse(profile.currencies[material])) return fail('invalidProfile');
  let from = 0;
  for (const key of ids) {
    const level = isGear ? profile.gear?.slotLevels?.[key]
      : kind === 'wall' ? profile.bastion?.level : profile.skills?.[key];
    if (!Number.isInteger(level) || level < (isGear ? 0 : 1)) return fail('invalidProfile');
    slots[key] = { from: level, to: level, count: 0 };
    from += level;
  }

  const cost = { coins: 0, [material]: 0 };
  let gained = 0;
  let reason;
  while (gained < count * ids.length) {
    let lowest;
    for (const key of ids) {
      const slot = slots[key];
      if (slot.to < cap && slot.count < count && (!lowest || slot.to < lowest.to)) lowest = slot;
    }
    if (!lowest) {
      reason = isGear && cap < GEAR_SLOT_MAX_LEVEL ? 'commanderLevelCap' : 'maxLevel';
      break;
    }
    const next = isGear ? getSlotReinforceCost(lowest.to)
      : kind === 'wall' ? getBastionUpgradeCost(lowest.to) : getSkillUpgradeCost(id, lowest.to);
    if (cost.coins + next.coins > profile.currencies.coins) reason = 'insufficientCoins';
    else if (cost[material] + next[material] > profile.currencies[material]) reason = missing;
    if (reason) break;
    cost.coins += next.coins;
    cost[material] += next[material];
    lowest.count += 1;
    lowest.to += 1;
    gained += 1;
  }
  const quote = { ok: gained > 0, kind, id, from, to: from + gained, count: gained, cost, slots };
  if (!gained) return { ...quote, reason, powerGain: 0 };
  const preview = {
    ...profile,
    gear: { ...profile.gear, slotLevels: { ...profile.gear.slotLevels } },
    skills: { ...profile.skills },
    bastion: { ...profile.bastion },
  };
  applyQuotedLevels(preview, quote);
  quote.powerGain = computeCombatPower(preview) - computeCombatPower(profile);
  if (kind === 'wall') {
    quote.newSkills = WALL_SKILLS.filter((sk) => sk.unlockLevel > from && sk.unlockLevel <= quote.to).map((sk) => sk.id);
  }
  return quote;
}

function applyQuotedLevels(profile, quote) {
  if (quote.kind === 'wall') profile.bastion.level = quote.to;
  else if (quote.kind === 'skill') profile.skills[quote.id] = quote.to;
  else {
    for (const [key, slot] of Object.entries(quote.slots)) profile.gear.slotLevels[key] = slot.to;
  }
}

function matchesTrainingQuote(expected, quote) {
  if (!isPlainObject(expected) || !expected.ok || expected.kind !== quote.kind || expected.id !== quote.id
      || expected.count !== quote.count || expected.from !== quote.from || expected.to !== quote.to
      || expected.powerGain !== quote.powerGain || !isPlainObject(expected.cost) || !isPlainObject(expected.slots)) return false;
  const keys = Object.keys(quote.cost);
  if (Object.keys(expected.cost).length !== keys.length || keys.some((key) => expected.cost[key] !== quote.cost[key])) return false;
  const slots = Object.keys(quote.slots);
  if (Object.keys(expected.slots).length !== slots.length) return false;
  return slots.every((key) => {
    const first = expected.slots[key], current = quote.slots[key];
    return isPlainObject(first) && first.from === current.from && first.to === current.to && first.count === current.count;
  });
}

export function applyTraining(profile, request) {
  const quote = previewTraining(profile, request);
  if (!quote.ok) return quote;
  // Optional preconditions let a confirmation screen reject an outdated quote.
  const expected = request.expected;
  if (expected !== undefined && !matchesTrainingQuote(expected, quote)) return fail('staleTraining');
  ensureProfileMeta(profile);
  for (const [key, amount] of Object.entries(quote.cost)) spendCurrency(profile, key, amount);
  applyQuotedLevels(profile, quote);
  return quote;
}

// =============================================================================
// 5. Unified computeMetaStats(profile) & computeCombatPower(profile)
//    Zero artificial caps on ATK, Wall HP, Crit DMG, Elemental DMG, %HP!
// =============================================================================
export function computeMetaStats(profile) {
  const elemDmg = {
    physical: 0,
    fire: 0,
    ice: 0,
    electric: 0,
    wind: 0,
    energy: 0,
  };
  const specialGems = {
    thermoBurnSec: 0,
    arcPathParalyzeAtk: 0,
    windPctBurn: 0,
    thermoPctBurn: 0,
    elecPctBurn: 0,
    laserPctBurn: 0,
    freezeBurnStacks: 0,
  };

  const cmdLv = isPlainObject(profile?.commander)
    ? clamp(Math.floor(Number(profile.commander.level) || 1), 1, COMMANDER_MAX_LEVEL)
    : 1;
  const cmdBase = getCommanderBaseStats(cmdLv);

  const bastionLv = isPlainObject(profile?.bastion)
    ? clamp(Math.floor(Number(profile.bastion.level) || 1), 1, BASTION_MAX_LEVEL)
    : 1;
  const bastionStats = getBastionStats(bastionLv);

  let baseAtk = cmdBase.baseAtk;
  let wallMaxHp = cmdBase.baseWallHp + bastionStats.wallHpBonus;
  let wallFlatDr = bastionStats.flatDr;
  let wallPctDr = bastionStats.pctDr;
  const wallSkills = [...bastionStats.unlockedSkills];

  let critChance = 0.05;
  let critDamage = 1.50;
  let cdr = 0;
  let gunVolleyBonus = 0;
  let gunPierceBonus = 0;
  let allPierceBonus = 0;
  let gunMagBonus = 0;
  let openingExtraDrafts = 0;
  const startSkills = [];
  let gunDmgPct = 0;
  let eliteBossDmgPct = 0;
  let highHpDmgPct = 0;
  let debuffDmgPct = 0;
  let early5WaveDmgPct = 0;
  let perLearnedSkillDmgPct = 0;
  let debuffDurationPct = 0;
  let ignoreResistChance = 0;
  let critMaxHpPct = 0;
  let critMaxHpCapMult = 0;
  let hitMaxHpPct = 0;
  let hitMaxHpCapMult = 0;
  let instakillChance = 0;
  let instakillCapMult = 0;
  let teleportChance = 0;
  let wallImmunityHits = 0;
  let wallCounterMult = 0;
  let eliteKillHealPct = 0;
  let killHealFlat = 0;
  let waveHealPct = 0;

  // 1) Skill Levels (all 14 skills; every level above 1 grants +2% Global Crit DMG)
  const skillLevels = {};
  let totalSkillUpgrades = 0;
  const rawSkills = isPlainObject(profile?.skills) ? profile.skills : {};
  for (const id of SKILL_IDS) {
    const maxLv = getSkillMaxMetaLevel(id);
    const lv = clamp(Math.floor(Number(rawSkills[id]) || 1), 1, maxLv);
    skillLevels[id] = lv;
    totalSkillUpgrades += lv - 1;
  }
  critDamage += totalSkillUpgrades * 0.02;

  // 2) 6-Part Gatling Assembly: Part Reinforcements (distinct part specialties!) + Equipped Parts + Sub-Affixes
  const rawGear = isPlainObject(profile?.gear) ? profile.gear : {};
  const slotLevels = isPlainObject(rawGear.slotLevels) ? rawGear.slotLevels : {};
  const equippedGear = isPlainObject(rawGear.equipped) ? rawGear.equipped : {};
  const gearBag = Array.isArray(rawGear.bag) ? rawGear.bag : [];
  const gearById = new Map();
  for (const item of gearBag) {
    if (isPlainObject(item) && typeof item.id === 'string') gearById.set(item.id, item);
  }

  for (const slot of GEAR_SLOTS) {
    const sLv = clamp(Math.floor(Number(slotLevels[slot]) || 0), 0, GEAR_SLOT_MAX_LEVEL);
    const rBonus = getSlotReinforceBonus(slot, sLv);
    baseAtk += rBonus.atk;
    wallMaxHp += rBonus.hp;
    critChance += rBonus.critChance;
    wallFlatDr += rBonus.wallFlatDr;
    gunDmgPct += rBonus.gunDmgPct;
    cdr += rBonus.cdr;
    eliteBossDmgPct += rBonus.eliteBossDmgPct;
    gunMagBonus += rBonus.gunMagBonus;
    critDamage += rBonus.critDamage;

    const itemId = equippedGear[slot];
    const item = typeof itemId === 'string' ? gearById.get(itemId) : null;
    if (!item || item.slot !== slot) continue;
    baseAtk += cleanNonNeg(item.baseAtk);
    wallMaxHp += cleanNonNeg(item.baseHp);

    if (Array.isArray(item.subAffixes)) {
      for (const sub of activeGearAffixes(item)) {
        if (!isPlainObject(sub) || !Number.isFinite(sub.value) || sub.value <= 0) continue;
        switch (sub.stat) {
          case 'gunDmgPct': gunDmgPct += sub.value; break;
          case 'critDamage': critDamage += sub.value; break;
          case 'critChance': critChance += sub.value; break;
          case 'eliteBossDmgPct': eliteBossDmgPct += sub.value; break;
          case 'wallMaxHp': wallMaxHp += sub.value; break;
          case 'baseAtk': baseAtk += sub.value; break;
          case 'elem_fire': elemDmg.fire += sub.value; break;
          case 'elem_ice': elemDmg.ice += sub.value; break;
          case 'elem_electric': elemDmg.electric += sub.value; break;
          case 'elem_wind': elemDmg.wind += sub.value; break;
          case 'elem_energy': elemDmg.energy += sub.value; break;
          case 'elem_physical': elemDmg.physical += sub.value; break;
          default: break;
        }
      }
    }
  }

  // 3) Active 18-socket gem page (5 marks / 5 seals / 5 glyphs / 3 quints)
  //    Falls back cleanly to legacy profile.gems.sockets only if pages array is absent on a raw object.
  const rawGems = isPlainObject(profile?.gems) ? profile.gems : {};
  const gemBag = Array.isArray(rawGems.bag) ? rawGems.bag : [];
  const gemById = new Map();
  for (const gem of gemBag) {
    if (isPlainObject(gem) && typeof gem.id === 'string') gemById.set(gem.id, gem);
  }

  const activeGemsToApply = [];
  const seenGemIds = new Set();
  const hasPages = Array.isArray(rawGems.pages) && rawGems.pages.length > 0;
  if (hasPages) {
    const pgIdx = clamp(Math.floor(Number(rawGems.activePageIndex) || 0), 0, rawGems.pages.length - 1);
    const pg = rawGems.pages[pgIdx];
    const pgSockets = isPlainObject(pg?.sockets) ? pg.sockets : {};
    for (const bucket of GEM_BUCKET_ORDER) {
      const cap = GEM_BUCKET_INFO[bucket].cap;
      const arr = Array.isArray(pgSockets[bucket]) ? pgSockets[bucket] : [];
      for (let i = 0; i < Math.min(arr.length, cap); i += 1) {
        const gemId = arr[i];
        if (typeof gemId !== 'string' || seenGemIds.has(gemId)) continue;
        const gem = gemById.get(gemId);
        if (!gem) continue;
        const spec = GEM_AFFIXES[gem.affixId];
        if (!spec || getGemBucketForAffix(gem.affixId) !== bucket) continue;
        const val = getGemAffixValue(gem.affixId, gem.rarity);
        if (val === null) continue;
        seenGemIds.add(gemId);
        activeGemsToApply.push({ gem, spec, val });
      }
    }
  } else {
    const gemSockets = isPlainObject(rawGems.sockets) ? rawGems.sockets : {};
    for (const slot of GEAR_SLOTS) {
      const arr = Array.isArray(gemSockets[slot]) ? gemSockets[slot] : [];
      const seenAffixInSlot = new Set();
      for (let i = 0; i < Math.min(arr.length, GEM_SOCKETS_PER_SLOT); i += 1) {
        const gemId = arr[i];
        if (typeof gemId !== 'string' || seenGemIds.has(gemId)) continue;
        const gem = gemById.get(gemId);
        if (!gem || gem.slot !== slot) continue;
        const spec = GEM_AFFIXES[gem.affixId];
        if (!spec || !spec.eligibleSlots.includes(slot)) continue;
        if (seenAffixInSlot.has(gem.affixId)) continue;
        const val = getGemAffixValue(gem.affixId, gem.rarity);
        if (val === null) continue;
        seenGemIds.add(gemId);
        seenAffixInSlot.add(gem.affixId);
        activeGemsToApply.push({ gem, spec, val });
      }
    }
  }

  for (const { gem, spec, val } of activeGemsToApply) {
    switch (gem.affixId) {
      case 'gun_volley':
        gunVolleyBonus += spec.volleyAdd || 1;
        gunDmgPct += val;
        break;
      case 'gun_pierce':
        gunPierceBonus += spec.pierceAdd || 1;
        gunDmgPct += val;
        break;
      case 'all_pierce':
        allPierceBonus += val;
        break;
      case 'opening_draft':
        openingExtraDrafts += val;
        break;
      case 'crit_rate':
        critChance += val;
        break;
      case 'crit_dmg':
        critDamage += val;
        break;
      case 'crit_max_hp':
        critMaxHpPct += val;
        critMaxHpCapMult = Math.max(critMaxHpCapMult, getGemAffixCapMult(gem.affixId, gem.rarity));
        break;
      case 'hit_max_hp':
        hitMaxHpPct += val;
        hitMaxHpCapMult = Math.max(hitMaxHpCapMult, getGemAffixCapMult(gem.affixId, gem.rarity));
        break;
      case 'instakill':
        instakillChance += val;
        instakillCapMult = Math.max(instakillCapMult, getGemAffixCapMult(gem.affixId, gem.rarity));
        break;
      case 'teleport':
        teleportChance += val;
        break;
      case 'wall_immunity':
        wallImmunityHits += val;
        wallCounterMult = Math.max(wallCounterMult, spec.counterMult || 0.70);
        break;
      case 'skill_cdr':
        cdr += val;
        break;
      case 'elite_kill_heal':
        eliteKillHealPct += val;
        break;
      case 'kill_heal':
        killHealFlat += val;
        break;
      case 'wave_heal':
        waveHealPct += val;
        break;
      case 'elite_boss_dmg':
        eliteBossDmgPct += val;
        break;
      case 'early_5_dmg':
        early5WaveDmgPct += val;
        break;
      case 'high_hp_dmg':
        highHpDmgPct += val;
        break;
      case 'per_skill_dmg':
        perLearnedSkillDmgPct += val;
        break;
      case 'debuff_duration':
        debuffDurationPct += val;
        break;
      case 'debuff_dmg':
        debuffDmgPct += val;
        break;
      case 'ignore_resist':
        ignoreResistChance += val;
        break;
      case 'thermo_burn_zone':
        specialGems.thermoBurnSec += val;
        break;
      case 'arc_path_paralyze':
        specialGems.arcPathParalyzeAtk = Math.max(specialGems.arcPathParalyzeAtk, val);
        break;
      case 'wind_pct_burn':
        specialGems.windPctBurn += val;
        break;
      case 'thermo_pct_burn':
        specialGems.thermoPctBurn += val;
        break;
      case 'elec_pct_burn':
        specialGems.elecPctBurn += val;
        break;
      case 'laser_pct_burn':
        specialGems.laserPctBurn += val;
        break;
      case 'freeze_burn_stacks':
        specialGems.freezeBurnStacks += val;
        break;
      case 'flat_atk':
        baseAtk += val;
        break;
      default:
        if (spec.damageType && Object.hasOwn(elemDmg, spec.damageType)) {
          elemDmg[spec.damageType] += val;
        }
        if (spec.startSkill && !startSkills.includes(spec.startSkill)) {
          startSkills.push(spec.startSkill);
        }
        break;
    }
  }

  for (const dt of DAMAGE_TYPES) elemDmg[dt] = round4(elemDmg[dt]);
  for (const key of Object.keys(specialGems)) specialGems[key] = round4(specialGems[key]);

  const gearSets = computeGearSetBonuses(profile);
  if (gearSets.active.length > 0) {
    const st = gearSets.totals;
    critChance += st.critChance;
    critDamage += st.critDamage;
    cdr += st.cdr;
    ignoreResistChance += st.ignoreResistChance;
    gunDmgPct += st.gunDmgPct;
    gunPierceBonus += st.gunPierce;
    eliteBossDmgPct += st.eliteBossDmgPct;
    highHpDmgPct += st.highHpDmgPct;
    debuffDurationPct += st.debuffDurationPct;
    debuffDmgPct += st.debuffDmgPct;
    elemDmg.fire += st.fireDmgPct;
    elemDmg.ice += st.iceDmgPct;
    elemDmg.electric += st.elecDmgPct;
    elemDmg.energy += st.energyDmgPct;
    elemDmg.wind += st.windDmgPct;
    wallImmunityHits += st.wallImmunityHits;
    waveHealPct += st.waveHealPct;
    if (st.wallCounterMult) wallCounterMult = (wallCounterMult || 0.70) + st.wallCounterMult;
    if (st.wallHpPct > 0) wallMaxHp = Math.round(wallMaxHp * (1 + st.wallHpPct));
    if (st.wallPctDr > 0) wallPctDr = Math.min(0.75, wallPctDr + st.wallPctDr);
  }

  const finalCritChance = clamp(round4(critChance), 0, 1);
  const finalCritDamage = round4(critDamage);
  const finalCdr = clamp(round4(cdr), 0, 0.70);
  const finalIgnoreResist = clamp(round4(ignoreResistChance), 0, 1);
  const finalInstakill = clamp(round4(instakillChance), 0, 0.50);
  const finalTeleport = clamp(round4(teleportChance), 0, 0.50);

  const unlockedSkills = getUnlockedSkills({ commander: { level: cmdLv } });

  const stats = {
    baseAtk: Math.round(baseAtk),
    wallMaxHp: Math.round(wallMaxHp),
    wallFlatDr: Math.round(wallFlatDr),
    wallPctDr: round4(clamp(wallPctDr, 0, 0.75)),
    wallSkills,
    critChance: finalCritChance,
    critDamage: finalCritDamage,
    cdr: finalCdr,
    gunVolleyBonus: clamp(Math.floor(gunVolleyBonus), 0, 4),
    gunPierceBonus: Math.floor(gunPierceBonus),
    allPierceBonus: Math.floor(allPierceBonus),
    gunMagBonus: Math.floor(gunMagBonus),
    openingExtraDrafts: clamp(Math.floor(openingExtraDrafts), 0, 3),
    startSkills,
    elemDmg,
    gunDmgPct: round4(gunDmgPct),
    eliteBossDmgPct: round4(eliteBossDmgPct),
    highHpDmgPct: round4(highHpDmgPct),
    debuffDmgPct: round4(debuffDmgPct),
    early5WaveDmgPct: round4(early5WaveDmgPct),
    perLearnedSkillDmgPct: round4(perLearnedSkillDmgPct),
    debuffDurationPct: round4(debuffDurationPct),
    ignoreResistChance: finalIgnoreResist,
    critMaxHpPct: round4(critMaxHpPct),
    critMaxHpCapMult: round4(critMaxHpCapMult),
    hitMaxHpPct: round4(hitMaxHpPct),
    hitMaxHpCapMult: round4(hitMaxHpCapMult),
    instakillChance: finalInstakill,
    instakillCapMult: Math.round(instakillCapMult),
    teleportChance: finalTeleport,
    wallImmunityHits: Math.floor(wallImmunityHits),
    wallCounterMult: round4(wallCounterMult),
    eliteKillHealPct: round4(eliteKillHealPct),
    killHealFlat: Math.round(killHealFlat),
    waveHealPct: round4(waveHealPct),
    specialGems,
    skillLevels,
    unlockedSkills,
    combatPower: 0,
  };

  if (gearSets.active.some((set) => set.tier === 4)) {
    const { reloadReduction, steamBurstMult, steamRadiusPct, frostburnMaxStacks, shatterMult,
      overloadMult, overdriveChargePct } = gearSets.totals;
    stats.resonance = { reloadReduction, steamBurstMult, steamRadiusPct, frostburnMaxStacks,
      shatterMult, overloadMult, overdriveChargePct };
  }
  applyDoctrineStats(profile, stats);
  stats.combatPower = computePowerFromStats(stats, totalSkillUpgrades);
  return stats;
}

export function computeGemPageStats(profile, pageIdx) {
  const summary = {
    socketedCount: 0,
    byBucket: { mark: 0, seal: 0, glyph: 0, quint: 0 },
    totals: {},
  };
  if (!isPlainObject(profile?.gems)) return summary;
  const { pageIndex, page } = getGemPageAt(profile, pageIdx);
  if (!page || !isPlainObject(page.sockets)) return summary;
  const gemBag = Array.isArray(profile.gems.bag) ? profile.gems.bag : [];
  const gemById = new Map(gemBag.filter((g) => isPlainObject(g) && g.id).map((g) => [g.id, g]));
  const seen = new Set();

  for (const bucket of GEM_BUCKET_ORDER) {
    const cap = GEM_BUCKET_INFO[bucket].cap;
    const arr = Array.isArray(page.sockets[bucket]) ? page.sockets[bucket] : [];
    for (let i = 0; i < Math.min(arr.length, cap); i += 1) {
      const gid = arr[i];
      if (typeof gid !== 'string' || seen.has(gid)) continue;
      const gem = gemById.get(gid);
      if (!gem) continue;
      const spec = GEM_AFFIXES[gem.affixId];
      if (!spec || getGemBucketForAffix(gem.affixId) !== bucket) continue;
      const val = getGemAffixValue(gem.affixId, gem.rarity);
      if (val === null) continue;
      seen.add(gid);
      summary.socketedCount += 1;
      summary.byBucket[bucket] += 1;
      const cur = summary.totals[gem.affixId] || { affixId: gem.affixId, count: 0, value: 0, rawValue: 0, extra: 0, unit: spec.unit || '' };
      cur.count += 1;
      cur.rawValue = round4(cur.rawValue + val);
      cur.value = gem.affixId === 'arc_path_paralyze' ? Math.max(cur.value, val) : cur.rawValue;
      if (gem.affixId === 'gun_volley') cur.extra += spec.volleyAdd || 1;
      if (gem.affixId === 'gun_pierce') cur.extra += spec.pierceAdd || 1;
      summary.totals[gem.affixId] = cur;
    }
  }
  gemFit.applyPageCaps(profile, pageIndex, summary.totals);
  return summary;
}

function computePowerFromStats(stats, totalSkillUpgrades = 0) {
  const elem = stats.elemDmg;
  const avgElem = (elem.physical + elem.fire + elem.ice + elem.electric + elem.wind + elem.energy) / 6;
  const critFactor = 1 + stats.critChance * Math.max(0, stats.critDamage - 1) * 0.45;
  const dmgFactor = 1
    + avgElem * 0.8
    + Math.max(-0.5, stats.gunDmgPct) * 0.35
    + stats.eliteBossDmgPct * 0.2
    + stats.highHpDmgPct * 0.15
    + stats.debuffDmgPct * 0.15
    + stats.perLearnedSkillDmgPct * 0.9;
  const utilFactor = 1
    + stats.cdr * 0.65
    + stats.gunVolleyBonus * 0.22
    + stats.gunPierceBonus * 0.10
    + stats.allPierceBonus * 0.12
    + stats.openingExtraDrafts * 0.15
    + stats.ignoreResistChance * 0.20;
  const sg = stats.specialGems;
  const procScore =
    (stats.critMaxHpPct * 1200
      + stats.hitMaxHpPct * 1600
      + stats.instakillChance * 5500
      + stats.teleportChance * 2800
      + (sg.windPctBurn + sg.thermoPctBurn + sg.elecPctBurn + sg.laserPctBurn) * 9000
      + sg.thermoBurnSec * 25
      + sg.freezeBurnStacks * 20)
    * (stats.baseAtk / 100);
  const defenseScore =
    stats.wallMaxHp * 0.015
    + stats.wallFlatDr * 0.4
    + stats.wallPctDr * 200
    + stats.wallImmunityHits * 25
    + stats.wallSkills.length * 10;
  const skillScore = totalSkillUpgrades * 12;
  return Math.max(1, Math.round(stats.baseAtk * critFactor * dmgFactor * utilFactor * 1.6 + procScore + defenseScore + skillScore));
}

export function computeCombatPower(profile) {
  return computeMetaStats(profile).combatPower;
}

// Compatibility shim for callers referencing getProfileBonuses.
export function getProfileBonuses(profile) {
  const meta = computeMetaStats(profile);
  return {
    ...meta,
    damage: meta.gunDmgPct,
    haste: meta.cdr,
    range: 0,
    fence: meta.wallMaxHp,
    reward: 0,
  };
}

// =============================================================================
// 6. Campaign Settlement, Chapter Star Chests, Stage Key Milestones, Patrol & Starter Pack
// =============================================================================
export function getStageBaseRewards(stageNum) {
  const s = clamp(Math.floor(Number(stageNum) || 1), 1, TOTAL_STAGES);
  return {
    stage: s,
    gearTier: clamp(Math.ceil(s / STAGES_PER_CHAPTER), 1, 20),
    coins: Math.round(140 + 42 * s + 1.15 * s * s),
    exp: Math.round(95 + 32 * s + 0.95 * s * s),
    blueprints: Math.max(2, Math.round(2 + 0.55 * s + 0.006 * s * s)),
    manuals: Math.max(2, Math.round(2 + 0.48 * s + 0.005 * s * s)),
    wallMats: Math.max(2, Math.round(2 + 0.45 * s + 0.005 * s * s)),
  };
}

function readDifficulty(state) {
  const diff = typeof state?.difficulty === 'string' ? state.difficulty : 'normal';
  return Object.hasOwn(DIFFICULTIES, diff) ? diff : 'normal';
}

function resolveResult(state) {
  if (state?.phase === 'victory') return 'victory';
  if (state?.phase === 'defeat') return 'defeat';
  return 'abandon';
}

function readWavesCleared(state, result) {
  if (result === 'victory') return WAVES_PER_STAGE;
  if (isPlainObject(state?.wave)) {
    if (Number.isFinite(state.wave.cleared) && state.wave.cleared >= 0) {
      return clamp(Math.floor(state.wave.cleared), 0, WAVES_PER_STAGE);
    }
    if (Number.isFinite(state.wave.current) && state.wave.current >= 1) {
      return clamp(Math.floor(state.wave.current) - 1, 0, WAVES_PER_STAGE);
    }
  }
  if (typeof state?.wave === 'number' && Number.isFinite(state.wave)) {
    return clamp(Math.floor(state.wave), 0, WAVES_PER_STAGE);
  }
  return 0;
}

function readCurrentWave(state) {
  if (isPlainObject(state?.wave) && Number.isFinite(state.wave.current)) {
    return clamp(Math.floor(state.wave.current), 0, WAVES_PER_STAGE);
  }
  if (typeof state?.wave === 'number' && Number.isFinite(state.wave)) {
    return clamp(Math.floor(state.wave), 0, WAVES_PER_STAGE);
  }
  return 0;
}

function computeVictoryStars(state) {
  const hp = Number.isFinite(state?.fence?.hp) ? state.fence.hp : 0;
  const maxHp = Number.isFinite(state?.fence?.maxHp) && state.fence.maxHp > 0 ? state.fence.maxHp : 1;
  if (hp <= 0) return 0;
  const ratio = hp / maxHp;
  if (ratio >= 0.999) return 3;
  if (ratio >= 0.5) return 2;
  return 1;
}

// The historical high-water mark records that specific stage. Older
// expeditions could skip intermediate stages, so a lower missing entry
// needs a matching victory receipt before we suppress its first-clear prize.
function hadRecordedVictory(profile, stage, key) {
  const c = profile.campaign;
  if (c.highestCleared === stage || c.firstCleared[key] || c.firstCleared[stage]
      || getRecordedStars(profile, stage) > 0) return true;
  if (c.highestCleared < stage) return false;
  return Object.values(profile.settlementLedger || {}).some(receipt =>
    isSettlement(receipt) && receipt.result === 'victory'
    && (receipt.stageNumber === stage || receipt.stageId === key));
}

function isSettlement(value) {
  return isPlainObject(value)
    && typeof value.runId === 'string'
    && typeof value.result === 'string'
    && typeof value.currency === 'number' && Number.isFinite(value.currency);
}

function ensureLedger(profile) {
  if (!Array.isArray(profile.settledRuns)) profile.settledRuns = [];
  if (!isPlainObject(profile.settlementLedger)) profile.settlementLedger = {};
}

function rememberSettlement(profile, settlement) {
  const id = settlement.runId;
  if (typeof id !== 'string' || !id) return;
  ensureLedger(profile);
  if (!hasPaidId(profile, id)) appendPaidId(profile, id);
  // A valid run ID may be 96 characters. Serialized object keys have a
  // separate, stricter 64-character limit, so keep those IDs only in the
  // paid-run list. Special object names must never become ledger properties.
  if (id.length <= 64 && id !== '__proto__' && id !== 'prototype' && id !== 'constructor'
      && !Object.hasOwn(profile.settlementLedger, id)) {
    profile.settlementLedger[id] = settlement;
  }
  const keep = new Set(profile.settledRuns.slice(-LEDGER_LIMIT));
  for (const key of Object.keys(profile.settlementLedger)) {
    if (!keep.has(key)) delete profile.settlementLedger[key];
  }
}

function extractCombatStats(runState) {
  return {
    maxCombo: Math.max(
      Math.floor(cleanNonNeg(runState?.stats?.maxCombo)),
      Math.floor(cleanNonNeg(runState?.combo?.best))
    ),
    reactions: Math.floor(cleanNonNeg(runState?.stats?.reactions)),
    overdriveUses: Math.max(
      Math.floor(cleanNonNeg(runState?.stats?.overdriveUses)),
      Math.floor(cleanNonNeg(runState?.overdrive?.uses))
    ),
    crits: Math.floor(cleanNonNeg(runState?.stats?.crits)),
    instakills: Math.floor(cleanNonNeg(runState?.stats?.instakills)),
  };
}

export function computeNextMilestone(profile, stageNum = 1) {
  if (!isPlainObject(profile)) return { starChest: null, stageKey: null };
  const totalChapters = TOTAL_STAGES / STAGES_PER_CHAPTER;
  const stage = Number.isInteger(stageNum) ? stageNum : 1;
  const startCh = clamp(Math.floor((stage - 1) / STAGES_PER_CHAPTER), 0, totalChapters - 1);
  const claimedChests = isPlainObject(profile.campaign?.claimedChapterChests)
    ? profile.campaign.claimedChapterChests
    : {};

  // Show an unclaimed reward before a locked objective. Within each
  // group, prefer the selected chapter, then continue in campaign order.
  let starChest = null;
  let nextLocked = null;
  for (let offset = 0; offset < totalChapters && !starChest; offset += 1) {
    const chIdx = (startCh + offset) % totalChapters;
    const stars = getChapterStars(profile, chIdx);
    for (const targetStars of CHAPTER_CHEST_MILESTONES) {
      if (!claimedChests[`${chIdx}_${targetStars}`]) {
        const chest = {
          chapter: chIdx + 1,
          chapterIdx: chIdx,
          stars,
          targetStars,
          claimable: stars >= targetStars,
        };
        if (chest.claimable) starChest = chest;
        else nextLocked ??= chest;
        break;
      }
    }
  }

  const highest = clamp(Math.floor(Number(profile.campaign?.highestCleared) || 0), 0, TOTAL_STAGES);
  const claimedKeys = isPlainObject(profile.campaign?.claimedStageKeys)
    ? profile.campaign.claimedStageKeys
    : {};
  let stageKey = null;
  for (let targetStage = STAGE_KEY_MILESTONE_STEP; targetStage <= TOTAL_STAGES; targetStage += STAGE_KEY_MILESTONE_STEP) {
    if (!claimedKeys[String(targetStage)]) {
      stageKey = {
        stageNum: highest,
        targetStage,
        claimable: highest >= targetStage,
      };
      break;
    }
  }

  return { starChest: starChest ?? nextLocked, stageKey };
}

const rematches = createRematches({
  limit: GEM_BAG_LIMIT, coinMax: MAX_CURRENCY_AMOUNT, convert: gemOverflowCoins, createGem: createGemItem,
});
export const getRematchView = rematches.preview;

const TRIAL_AFFIXES = ['opening_draft', 'crit_max_hp', 'all_pierce', 'thermo_pct_burn', 'skill_cdr', 'hit_max_hp'];

// The later trial catalog is a separate rotation. Extending it never
// changes a returning player's previously announced 210–260 prizes.
const LATE_TRIAL_AFFIXES = {
  standard: ['gun_pierce', 'laser_pct_burn', 'freeze_burn_stacks', 'ignore_resist'],
  breach: ['all_pierce', 'hit_max_hp', 'high_hp_dmg', 'crit_max_hp'],
  arc: ['arc_path_paralyze', 'laser_pct_burn', 'freeze_burn_stacks', 'elec_pct_burn'],
  guard: ['teleport', 'instakill', 'debuff_duration', 'ignore_resist'],
};

// City recovery trials use the actual loadout brought to the fight. Each
// column offers four distinct cores, each route rotates six different cores
// and each of the eight core effects occurs three times across the six trials.
// A win still uses the one original trial receipt, regardless of later swaps.
const RECOVERY_TRIAL_AFFIXES = {
  standard: ['laser_pct_burn', 'elec_pct_burn', 'gun_volley', 'wind_pct_burn', 'instakill', 'crit_max_hp'],
  breach: ['gun_volley', 'crit_max_hp', 'elec_pct_burn', 'hit_max_hp', 'thermo_pct_burn', 'instakill'],
  arc: ['elec_pct_burn', 'thermo_pct_burn', 'laser_pct_burn', 'gun_volley', 'wind_pct_burn', 'hit_max_hp'],
  guard: ['hit_max_hp', 'wind_pct_burn', 'instakill', 'thermo_pct_burn', 'crit_max_hp', 'laser_pct_burn'],
};

function trialAffix(stage, route, medalAffixId) {
  const id = DOCTRINE_IDS.includes(route) ? route : 'standard';
  const recovery = stage >= 301;
  const pool = recovery ? RECOVERY_TRIAL_AFFIXES[id]
    : stage >= 261 ? LATE_TRIAL_AFFIXES[id] : DOCTRINES[id]?.affixes || TRIAL_AFFIXES;
  const firstStage = recovery ? 301 : stage >= 261 ? 261 : FRONTIER_START;
  const index = Math.floor((stage - firstStage) / STAGES_PER_CHAPTER);
  const first = pool[index % pool.length];
  return first === medalAffixId ? pool[(index + 1) % pool.length] : first;
}

function trialRewardFor(profile, stage, route) {
  const medalAffixId = getDoctrineRewardPreview(profile, route, stage)?.affixId ?? null;
  const freeSlots = Math.max(0, GEM_BAG_LIMIT - (profile?.gems?.bag?.length || 0));
  const room = Math.max(0, MAX_CURRENCY_AMOUNT - (profile?.currencies?.coins || 0));
  const claimed = Boolean(profile?.campaign?.frontierTrials?.includes(stage));
  return {
    stage, routeId: DOCTRINE_IDS.includes(route) ? route : null, unlocked: isFrontierTrialUnlocked(profile, stage), claimed,
    rarity: 'supreme',
    affixId: trialAffix(stage, route, null),
    withMedalAffixId: trialAffix(stage, route, medalAffixId),
    medalAffixId, freeSlots, full: freeSlots === 0,
    convertedCoins: freeSlots || claimed ? 0 : Math.min(room, gemOverflowCoins('supreme')),
  };
}

export function getTrialRewardPreview(profile, stage) {
  if (!getFrontierTrial(stage)) return null;
  return trialRewardFor(profile, stage, profile?.doctrines?.active);
}

// The four choices share a single first-win entitlement. This read-only
// comparison never equips a different gear set, gem page or doctrine.
export function getRecoveryTrialChoices(profile, stage) {
  if (stage < 301 || !getFrontierTrial(stage)) return null;
  const active = profile?.doctrines?.active;
  const current = DOCTRINE_IDS.includes(active) ? active : null;
  return [null, ...DOCTRINE_IDS].map(id => ({
    ...trialRewardFor(profile, stage, id), selected: current === id,
  }));
}

function trialReward(profile, state, stage, result, doctrine, drops, rng) {
  if (!profile || state.trial !== true || state.endless) return null;
  const medals = profile.campaign.frontierTrials;
  const isNew = result === 'victory' && !medals.includes(stage);
  const records = profile.campaign.frontierFeats;
  const prior = records[stage] ?? 0;
  let feats = prior;
  // Clear, counterplay and mastery are independent records. The latter
  // two grant recognition only, even on a player's first qualifying run.
  if (result === 'victory') {
    for (const goal of getTrialFeats(state) || []) {
      if (goal.achieved && (goal.bit === 1 || goal.bit === 2)) feats |= goal.bit;
    }
  }
  const newFeats = feats & ~prior;
  if (newFeats) records[stage] = feats;
  const trial = { stage, isNew, medals: medals.length, feats, newFeats, gemId: null, affixId: null };
  if (!isNew) return trial;
  const affixId = trialAffix(stage, doctrine?.id, doctrine?.affixId);
  const gem = createGemItem(profile, { rarity: 'supreme', affixId, rng });
  medals.push(stage);
  trial.medals = medals.length;
  trial.affixId = gem.affixId;
  if (gem.autoConverted) trial.convertedCoins = gem.coins;
  else trial.gemId = gem.id;
  drops.push(gem);
  return trial;
}

export function settleRun(profile, runState) {
  if (!isPlainObject(runState) || typeof runState.runId !== 'string'
    || !/^[A-Za-z0-9._:-]{1,96}$/.test(runState.runId)
    || (runState.stageNumber !== undefined && (!Number.isInteger(runState.stageNumber)
        || runState.stageNumber < 1 || runState.stageNumber > TOTAL_STAGES))) {
    return {
      runId: '',
      stageId: 'stage_1',
      stageNumber: 1,
      difficulty: 'normal',
      result: 'abandon',
      stars: 0,
      isFirstClear: false,
      time: 0,
      kills: 0,
      wave: 0,
      wavesCleared: 0,
      currency: 0,
      coins: 0,
      exp: 0,
      levelsGained: 0,
      newlyUnlockedSkills: [],
      nextMilestone: null,
      combatStats: { maxCombo: 0, reactions: 0, overdriveUses: 0, crits: 0, instakills: 0 },
      blueprints: 0,
      masteredCards: [],
      manuals: 0,
      wallMats: 0,
      diamonds: 0,
      keys: 0,
      washSolvent: 0,
      forgingStones: 0,
      gearDrops: [],
      gemDrops: [],
      firstClearBonus: null,
    };
  }

  // Idempotency guard 1: run already carries its settlement.
  if (isSettlement(runState.settlement) && runState.settlement.runId === runState.runId) {
    if (isPlainObject(profile) && !hasPaidId(profile, runState.runId)) {
      rememberSettlement(profile, runState.settlement);
    }
    return runState.settlement;
  }

  const runId = typeof runState.runId === 'string' ? runState.runId : '';
  const contract = runState.systems?.rematch;
  const invalidRematch = contract !== undefined && (!isRematchUnlocked(profile, runState.stageNumber)
    || !validateRematchState(contract, runState));
  const invalidTrial = runState.trial !== undefined && (
    typeof runState.trial !== 'boolean'
    || (runState.trial && (!isFrontierTrialUnlocked(profile, runState.stageNumber)
      || !isFrontierTrialUnlocked(runState.profileSnapshot, runState.stageNumber)))
  );

  // Idempotency guard 2: runId already paid on this profile.
  if (isPlainObject(profile) && runId) {
    ensureLedger(profile);
    const saved = Object.hasOwn(profile.settlementLedger, runId) ? profile.settlementLedger[runId] : null;
    const paid = isSettlement(saved) && saved.runId === runId;
    const restoredStage = parseStageNumber(runState.stageNumber ?? runState.stageId ?? runState.expedition);
    const difficulty = readDifficulty(runState);
    if (paid && !invalidTrial && !invalidRematch
        && (runState.endless || Boolean(saved.rematch) === Boolean(contract))
        && (saved.stageNumber === undefined || saved.stageNumber === restoredStage)
        && (saved.stageId === undefined || saved.stageId === 'stage_' + restoredStage)
        && (saved.difficulty === undefined || saved.difficulty === difficulty)
        && (runState.endless || saved.result === resolveResult(runState))
        && (!saved.trial || runState.trial || runState.endless)) {
      // Sparse historical receipts retain the original award display. Fill
      // only missing live-run fields, without modifying the owner's ledger.
      const complete = saved.time !== undefined && saved.kills !== undefined
        && saved.wave !== undefined && saved.difficulty !== undefined;
      runState.settlement = complete ? saved : Object.freeze({
        stageNumber: restoredStage, stageId: 'stage_' + restoredStage,
        difficulty, time: 0, kills: 0, wave: 0, ...saved,
      });
      return runState.settlement;
    }
    if (paid || hasPaidId(profile, runId) || hasPaidId(runState.profileSnapshot, runId)
        || runState.endless === true || invalidTrial || invalidRematch) {
      const restored = Object.freeze({
        runId,
        stageId: `stage_${restoredStage}`,
        stageNumber: restoredStage,
        difficulty: readDifficulty(runState),
        result: resolveResult(runState),
        stars: 0,
        isFirstClear: false,
        time: cleanNonNeg(runState.time),
        kills: Math.floor(cleanNonNeg(runState.kills)),
        wave: readCurrentWave(runState),
        wavesCleared: readWavesCleared(runState, resolveResult(runState)),
        currency: 0,
        coins: 0,
        exp: 0,
        levelsGained: 0,
        newlyUnlockedSkills: [],
        nextMilestone: computeNextMilestone(profile, restoredStage),
        combatStats: extractCombatStats(runState),
        blueprints: 0,
        masteredCards: [],
        manuals: 0,
        wallMats: 0,
        diamonds: 0,
        keys: 0,
        washSolvent: 0,
        forgingStones: 0,
        gearDrops: [],
        gemDrops: [],
        firstClearBonus: null,
      });
      runState.settlement = restored;
      return restored;
    }
  }

  // A standalone endless snapshot is never a second campaign reward. The
  // original victory settlement remains available when it was preserved.
  if (runState.endless === true || invalidTrial || invalidRematch) return settleRun(null, null);

  const stageNum = parseStageNumber(runState.stageNumber ?? runState.stageId ?? runState.expedition);
  const stageKey = `stage_${stageNum}`;
  const difficulty = readDifficulty(runState);
  const result = resolveResult(runState);
  const time = cleanNonNeg(runState.time);
  const kills = Math.floor(cleanNonNeg(runState.kills));
  const wave = readCurrentWave(runState);
  const wavesCleared = readWavesCleared(runState, result);
  const stars = result === 'victory' ? computeVictoryStars(runState) : 0;
  const base = getStageBaseRewards(stageNum);

  const lootRng = createSeededRng(
    hashSeed(`${runState.seed ?? 1}:${stageNum}:${wavesCleared}:${kills}:${result}`)
  );

  const hasProfile = isPlainObject(profile);
  if (hasProfile) ensureProfileMeta(profile);
  const priorCoins = profile?.currencies?.coins || 0;
  const priorStones = profile?.currencies?.forgingStones || 0;

  const isFirstClear = result === 'victory'
    && hasProfile
    && !hadRecordedVictory(profile, stageNum, stageKey);

  const doctrine = hasProfile ? settleDoctrine(profile, runState, result, stageNum) : null;
  const masteredCards = hasProfile && result === 'victory' ? recordBlueprints(profile, runState) : [];
  const objective = getFrontierObjective(runState);
  let frontier = null;
  if (objective && hasProfile) {
    const medals = profile.campaign.frontierMedals;
    const isNew = objective.achieved && !medals.includes(stageNum);
    if (isNew) medals.push(stageNum);
    frontier = { ...objective, isNew, medals: medals.length };
  }

  let coins = 0;
  let exp = 0;
  let blueprints = 0;
  let manuals = 0;
  let wallMats = 0;
  let diamonds = 0;
  let keys = 0;
  let washSolvent = frontier?.isNew ? 2 : 0;
  let forgingStones = 0;
  const gearDrops = [];
  const gemDrops = [];
  let firstClearBonus = null;

  // Reserve the last free slot for an announced operation or trial prize
  // before rolling ordinary rewards.
  const rematch = rematches.settle(profile, runState, result, gemDrops, lootRng);
  const trial = trialReward(profile, runState, stageNum, result, doctrine, gemDrops, lootRng);
  const dropWeights = getStageDropRarityWeights(stageNum);

  if (result === 'victory') {
    const starMult = stars === 3 ? 1.25 : stars === 2 ? 1.1 : 1.0;
    coins = Math.round(base.coins * starMult);
    exp = Math.round(base.exp * starMult);
    blueprints = base.blueprints;
    manuals = base.manuals;
    wallMats = base.wallMats;

    const gearCount = lootRng() < 0.45 ? 2 : 1;
    for (let i = 0; i < gearCount; i += 1) {
      const rarity = rollRarity(dropWeights, lootRng);
      if (hasProfile) {
        const dropped = createGearItem(profile, { tier: base.gearTier, rarity, rng: lootRng });
        if (dropped) gearDrops.push(dropped);
      }
    }

    const gemCount = lootRng() < 0.45 ? 2 : 1;
    for (let i = 0; i < gemCount; i += 1) {
      const rarity = rollRarity(dropWeights, lootRng);
      if (hasProfile) {
        // A new medal focuses one existing drop. Replaying never pays the
        // same medal twice and doesn't add another item to a crowded bag.
        const focus = i === 0 && doctrine?.isNew;
        const dropped = createGemItem(profile, focus
          ? { rarity: minRarityOf(rarity, doctrine.gemRarity), affixId: doctrine.affixId, rng: lootRng }
          : { rarity, rng: lootRng });
        if (dropped) {
          gemDrops.push(dropped);
          if (focus) {
            doctrine.gemId = dropped.autoConverted ? null : dropped.id;
            doctrine.gemRarity = dropped.rarity;
            if (dropped.autoConverted) doctrine.convertedCoins = dropped.coins;
          }
        }
      }
    }

    if (isFirstClear) {
      const fcCoins = base.coins;
      const fcManuals = 3 + Math.floor(stageNum / 10);
      const fcBlueprints = 3 + Math.floor(stageNum / 10);
      const fcDiamonds = 30 + (stageNum % 5 === 0 ? 50 : 0) + (stars === 3 ? 20 : 0);
      const fcKeys = stageNum % 5 === 0 ? 1 : 0;
      const fcSolvent = stars === 3 ? 1 : 0;
      const fcGemRarity = getStageFirstClearGemRarity(stageNum);
      let fcGem = null;
      if (hasProfile) {
        fcGem = createGemItem(profile, { rarity: fcGemRarity, rng: lootRng });
        if (fcGem) gemDrops.push(fcGem);
      }
      coins += fcCoins;
      manuals += fcManuals;
      blueprints += fcBlueprints;
      diamonds += fcDiamonds;
      keys += fcKeys;
      washSolvent += fcSolvent;
      firstClearBonus = {
        coins: fcCoins,
        manuals: fcManuals,
        blueprints: fcBlueprints,
        diamonds: fcDiamonds,
        keys: fcKeys,
        washSolvent: fcSolvent,
        gemId: fcGem?.autoConverted ? null : (fcGem?.id ?? null),
        gemRarity: fcGemRarity,
        ...(fcGem?.autoConverted ? { convertedCoins: fcGem.coins } : {}),
      };
    }
  } else {
    // Fail-safe partial rewards on defeat (or non-empty abandon) proportional to wavesCleared / 20.
    const unpaidInstantAbandon = result === 'abandon' && kills <= 0 && wavesCleared <= 0;
    if (!unpaidInstantAbandon) {
      const rawRatio = (wavesCleared / WAVES_PER_STAGE) * PROGRESSION_RULES.defeatMaxRatio;
      const ratio = result === 'defeat'
        ? Math.max(PROGRESSION_RULES.defeatMinRatio, rawRatio)
        : Math.max(Math.min(10, kills) * 0.002, rawRatio * 0.75);
      coins = Math.max(1, Math.round(base.coins * ratio));
      exp = Math.max(1, Math.round(base.exp * ratio));
      const minimum = result === 'defeat' ? 1 : 0;
      blueprints = Math.max(minimum, Math.round(base.blueprints * ratio));
      manuals = Math.max(minimum, Math.round(base.manuals * ratio));
      wallMats = Math.max(minimum, Math.round(base.wallMats * ratio));

      const lootChance = (wavesCleared / WAVES_PER_STAGE) * 0.6;
      if (hasProfile && lootRng() < lootChance) {
        const rarity = rollRarity(dropWeights, lootRng);
        const dropped = createGearItem(profile, { tier: base.gearTier, rarity, rng: lootRng });
        if (dropped) gearDrops.push(dropped);
      }
      if (hasProfile && lootRng() < lootChance) {
        const rarity = rollRarity(dropWeights, lootRng);
        const dropped = createGemItem(profile, { rarity, rng: lootRng });
        if (dropped) gemDrops.push(dropped);
      }
    }
  }

  let levelsGained = 0;
  let newlyUnlockedSkills = [];
  let coinsAdded = coins;

  if (hasProfile) {
    addCurrency(profile, 'coins', coins);
    // Include overflow conversions and report actual gains at resource caps.
    coinsAdded = profile.currencies.coins - priorCoins;
    forgingStones = profile.currencies.forgingStones - priorStones;
    blueprints = addCurrency(profile, 'blueprints', blueprints);
    manuals = addCurrency(profile, 'manuals', manuals);
    wallMats = addCurrency(profile, 'wallMats', wallMats);
    diamonds = addCurrency(profile, 'diamonds', diamonds);
    keys = addCurrency(profile, 'keys', keys);
    washSolvent = addCurrency(profile, 'washSolvent', washSolvent);

    const expRes = addCommanderExp(profile, exp);
    exp = expRes.expAdded || 0;
    levelsGained = expRes.ok ? expRes.levelsGained : 0;
    newlyUnlockedSkills = expRes.ok && Array.isArray(expRes.newlyUnlockedSkills)
      ? [...expRes.newlyUnlockedSkills]
      : [];

    profile.totalRuns = Math.min(1e10, (Number(profile.totalRuns) || 0) + 1);
    profile.totalKills = Math.min(1e15, (Number(profile.totalKills) || 0) + kills);

    if (result === 'victory') {
      if (stageNum > profile.campaign.highestCleared) {
        profile.campaign.highestCleared = stageNum;
      }
      const prevStars = getRecordedStars(profile, stageNum);
      profile.campaign.stars[stageKey] = Math.max(prevStars, stars);
      profile.campaign.firstCleared[stageKey] = true;
      delete profile.campaign.stars[stageNum];
      delete profile.campaign.firstCleared[stageNum];
      if (!rematch && profile.campaign.selectedStage === stageNum && stageNum < TOTAL_STAGES) {
        profile.campaign.selectedStage = stageNum + 1;
        if (isPlainObject(profile.settings)) {
          profile.settings.expedition = `stage_${profile.campaign.selectedStage}`;
        }
      }
    }

    if (!isPlainObject(profile.best)) profile.best = {};
    const prevBest = isPlainObject(profile.best[difficulty]) ? profile.best[difficulty] : {};
    profile.best[difficulty] = {
      wave: Math.max(cleanNonNeg(prevBest.wave), wavesCleared),
      kills: Math.max(cleanNonNeg(prevBest.kills), kills),
      time: Math.max(cleanNonNeg(prevBest.time), time),
      currency: Math.max(cleanNonNeg(prevBest.currency), coinsAdded),
      victories: Math.min(1e15, cleanNonNeg(prevBest.victories) + (result === 'victory' ? 1 : 0)),
      bestVictoryTime: result === 'victory'
        ? (prevBest.bestVictoryTime == null ? time : Math.min(prevBest.bestVictoryTime, time))
        : (prevBest.bestVictoryTime ?? null),
    };
  }

  const nextMilestone = hasProfile ? computeNextMilestone(profile, stageNum) : null;
  const combatStats = extractCombatStats(runState);

  const settlement = Object.freeze({
    runId,
    stageId: stageKey,
    stageNumber: stageNum,
    difficulty,
    result,
    stars,
    isFirstClear,
    time,
    kills,
    wave,
    wavesCleared,
    currency: coinsAdded,
    coins: coinsAdded,
    exp,
    levelsGained,
    newlyUnlockedSkills,
    nextMilestone,
    combatStats,
    doctrine,
    masteredCards,
    frontier,
    trial,
    ...(rematch ? { rematch } : {}),
    blueprints,
    manuals,
    wallMats,
    diamonds,
    keys,
    washSolvent,
    forgingStones,
    // Inventory objects can change as soon as the player locks, forges,
    // or washes a drop. Keep the original receipt for a later reload.
    gearDrops: clone(gearDrops),
    gemDrops: clone(gemDrops),
    firstClearBonus,
    skillDamage: isPlainObject(runState.skillDamage) ? { ...runState.skillDamage } : { gun: 0, wall: 0 },
  });

  runState.settlement = settlement;
  if (hasProfile) rememberSettlement(profile, settlement);
  return settlement;
}

export function getChapterStars(profile, chapterIdx) {
  if (!isPlainObject(profile)) return 0;
  const idx = chapterIdx;
  if (!Number.isInteger(idx) || idx < 0 || idx >= TOTAL_STAGES / STAGES_PER_CHAPTER) return 0;
  const start = idx * STAGES_PER_CHAPTER + 1;
  const end = start + STAGES_PER_CHAPTER - 1;
  let total = 0;
  for (let s = start; s <= end; s += 1) {
    total += getRecordedStars(profile, s);
  }
  return total;
}

export function claimChapterStarChest(profile, chapterIdx, milestone, options = {}) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  const idx = chapterIdx;
  if (!Number.isInteger(idx) || idx < 0 || idx >= TOTAL_STAGES / STAGES_PER_CHAPTER) {
    return fail('invalidChapter');
  }
  if (!CHAPTER_CHEST_MILESTONES.includes(milestone)) return fail('invalidMilestone');
  ensureProfileMeta(profile);

  const claimKey = `${idx}_${milestone}`;
  if (profile.campaign.claimedChapterChests[claimKey]) return fail('alreadyClaimed');

  const earned = getChapterStars(profile, idx);
  if (earned < milestone) return fail('insufficientStars');

  profile.campaign.claimedChapterChests[claimKey] = true;
  const chapterNum = idx + 1;
  const repStage = chapterNum * STAGES_PER_CHAPTER;
  const base = getStageBaseRewards(repStage);
  const rng = makeRng(profile, options.rng);

  let coins = 0;
  let manuals = 0;
  let blueprints = 0;
  let washSolvent = 0;
  let keys = 0;
  let diamonds = 0;
  const gems = [];
  const gear = [];

  if (milestone === 10) {
    coins = Math.round(base.coins * 1.5);
    manuals = Math.round(base.manuals * 2.5);
    blueprints = Math.round(base.blueprints * 2.5);
    diamonds = 50 + chapterNum * 5;
    const gRarity = chapterNum >= 11 ? 'epic' : 'rare';
    const g = createGemItem(profile, { rarity: gRarity, rng });
    if (g) gems.push(g);
  } else if (milestone === 20) {
    coins = Math.round(base.coins * 2.5);
    manuals = Math.round(base.manuals * 3.5);
    blueprints = Math.round(base.blueprints * 3.5);
    washSolvent = 2 + Math.floor(chapterNum / 5);
    keys = 1;
    diamonds = 80 + chapterNum * 8;
    const gRarity = chapterNum >= 15 ? 'legendary' : 'epic';
    const g = createGemItem(profile, { rarity: gRarity, rng });
    if (g) gems.push(g);
  } else {
    // 30★ Perfect Chapter Chest
    coins = Math.round(base.coins * 4.0);
    manuals = Math.round(base.manuals * 5.0);
    blueprints = Math.round(base.blueprints * 5.0);
    washSolvent = 4 + Math.floor(chapterNum / 4);
    keys = 2;
    diamonds = 150 + chapterNum * 12;
    const gemRarity = chapterNum >= 16 ? 'mythic' : chapterNum >= 6 ? 'legendary' : 'epic';
    const g = createGemItem(profile, { rarity: gemRarity, rng });
    if (g) gems.push(g);
    const gearRarity = chapterNum >= 15 ? 'mythic' : chapterNum >= 8 ? 'legendary' : chapterNum >= 3 ? 'epic' : 'rare';
    const eq = createGearItem(profile, { tier: chapterNum, rarity: gearRarity, rng });
    if (eq) gear.push(eq);
  }

  coins = addCurrency(profile, 'coins', coins);
  manuals = addCurrency(profile, 'manuals', manuals);
  blueprints = addCurrency(profile, 'blueprints', blueprints);
  washSolvent = addCurrency(profile, 'washSolvent', washSolvent);
  keys = addCurrency(profile, 'keys', keys);
  diamonds = addCurrency(profile, 'diamonds', diamonds);

  return {
    ok: true,
    chapterIdx: idx,
    milestone,
    rewards: { ...receivedDrops(coins, gems, gear), manuals, blueprints, washSolvent, keys, diamonds },
  };
}

export function claimStageKeyMilestone(profile, stageMilestone) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  const m = stageMilestone;
  if (!Number.isInteger(m) || m < STAGE_KEY_MILESTONE_STEP || m > TOTAL_STAGES || m % STAGE_KEY_MILESTONE_STEP !== 0) {
    return fail('invalidMilestone');
  }
  ensureProfileMeta(profile);
  const key = String(m);
  if (profile.campaign.claimedStageKeys[key]) return fail('alreadyClaimed');
  if (profile.campaign.highestCleared < m) return fail('milestoneNotReached');

  profile.campaign.claimedStageKeys[key] = true;
  const keys = addCurrency(profile, 'keys', m % 50 === 0 ? 5 : m % 10 === 0 ? 3 : 2);
  const diamonds = addCurrency(profile, 'diamonds', 40 + Math.floor(m / 10) * 10);
  return {
    ok: true,
    stageMilestone: m,
    keys,
    diamonds,
  };
}

function patrolQuote(profile, nowMs) {
  if (!isPlainObject(profile) || !validRewardTime(nowMs)) {
    return { pending: {
      elapsedMs: 0,
      hours: 0,
      maxHours: PATROL_MAX_HOURS,
      capReached: false,
      baseStage: 1,
      coins: 0,
      exp: 0,
      blueprints: 0,
      manuals: 0,
      wallMats: 0,
      gemCount: 0,
      gearCount: 0,
      gemProgressMs: 0, gearProgressMs: 0,
      gemOverflowCount: 0, gearOverflowCount: 0,
      claimable: false,
    } };
  }
  const now = nowMs;
  const lastMs = validRewardTime(profile.patrol?.lastClaimMs) ? profile.patrol.lastClaimMs : now;
  const maxMs = PATROL_MAX_HOURS * 3600_000;
  const elapsedMs = clamp(Math.floor(now) - Math.floor(lastMs), 0, maxMs);
  const hours = elapsedMs / 3600_000;
  const baseStage = parseStageNumber(profile.campaign?.highestCleared);
  const base = getStageBaseRewards(baseStage);
  const { earned, carry, drops, gemProgressMs, gearProgressMs } =
    accruePatrol(base, elapsedMs, profile.patrol?.carry);
  const amount = (key) => Math.min(earned[key],
    Math.max(0, MAX_CURRENCY_AMOUNT - (profile.currencies?.[key] || 0)));
  const coins = amount('coins');
  const potential = earned.exp;
  const level = clamp(Math.floor(Number(profile.commander?.level) || 1), 1, COMMANDER_MAX_LEVEL);
  let needed = -(profile.commander?.exp || 0);
  for (let n = level; n < COMMANDER_MAX_LEVEL && needed < potential; ++n) needed += commanderExpNeeded(n);
  const exp = Math.max(0, Math.min(potential, needed));
  const blueprints = amount('blueprints');
  const manuals = amount('manuals');
  const wallMats = amount('wallMats');
  const gemCount = drops.filter((item) => item === 'gem').length;
  const gearCount = drops.length - gemCount;

  const pending = {
    elapsedMs,
    hours: round4(hours),
    maxHours: PATROL_MAX_HOURS,
    capReached: elapsedMs >= maxMs,
    baseStage,
    coins,
    exp,
    blueprints,
    manuals,
    wallMats,
    gemCount,
    gearCount,
    gemProgressMs, gearProgressMs,
    gemOverflowCount: Math.max(0, gemCount - Math.max(0, GEM_BAG_LIMIT - (profile.gems?.bag?.length || 0))),
    gearOverflowCount: Math.max(0, gearCount - Math.max(0, GEAR_BAG_LIMIT - (profile.gear?.bag?.length || 0))),
    claimable: coins > 0 || exp > 0 || blueprints > 0 || manuals > 0 || wallMats > 0 || gemCount > 0 || gearCount > 0,
  };
  return { pending, carry, drops };
}

export function getPatrolPendingRewards(profile, nowMs = Date.now()) {
  return patrolQuote(profile, nowMs).pending;
}

// Conversion has already credited the wallet inside createGemItem and
// createGearItem. Include those exact amounts in the summary without ever
// adding a second payout. The original drop records remain inspectable.
function receivedDrops(coins, gems, gear) {
  let convertedCoins = 0, convertedGems = 0, salvagedGear = 0, forgingStones = 0;
  for (const gem of gems) {
    if (!gem.autoConverted) continue;
    ++convertedGems;
    convertedCoins += gem.coins;
  }
  for (const item of gear) {
    if (!item.autoSalvaged) continue;
    ++salvagedGear;
    convertedCoins += item.salvageYield.coins;
    forgingStones += item.salvageYield.forgingStones;
  }
  return {
    coins: coins + convertedCoins, forgingStones, convertedCoins, convertedGems, salvagedGear,
    gemsAdded: gems.length - convertedGems, gearAdded: gear.length - salvagedGear, gems, gear,
  };
}

export function claimIdlePatrol(profile, nowMs = Date.now(), options = {}) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (!validRewardTime(nowMs)) return fail('invalidTime');
  const { pending, carry, drops } = patrolQuote(profile, nowMs);
  if (!pending.claimable) return fail('nothingToClaim');
  ensureProfileMeta(profile);

  const rng = makeRng(profile, options.rng);
  const weights = getStageDropRarityWeights(pending.baseStage);
  const gearTier = clamp(Math.ceil(pending.baseStage / STAGES_PER_CHAPTER), 1, 20);

  const coins = addCurrency(profile, 'coins', pending.coins);
  addCurrency(profile, 'blueprints', pending.blueprints);
  addCurrency(profile, 'manuals', pending.manuals);
  addCurrency(profile, 'wallMats', pending.wallMats);
  const expRes = addCommanderExp(profile, pending.exp);

  const gems = [], gear = [];
  for (const kind of drops) {
    const rarity = rollRarity(weights, rng);
    if (kind === 'gem') gems.push(createGemItem(profile, { rarity, rng }));
    else gear.push(createGearItem(profile, { tier: gearTier, rarity, rng }));
  }

  profile.patrol.lastClaimMs = nowMs;
  if (profile.commander.level >= COMMANDER_MAX_LEVEL) delete carry.exp;
  for (const key of ['coins', 'blueprints', 'manuals', 'wallMats']) {
    if (profile.currencies[key] >= MAX_CURRENCY_AMOUNT) delete carry[key];
  }
  if (Object.keys(carry).length) profile.patrol.carry = carry;
  else delete profile.patrol.carry;
  return {
    ok: true,
    levelsGained: expRes.ok ? expRes.levelsGained : 0,
    rewards: {
      ...receivedDrops(coins, gems, gear),
      exp: expRes.expAdded || 0,
      blueprints: pending.blueprints,
      manuals: pending.manuals,
      wallMats: pending.wallMats,
    },
  };
}

export function performQuickSweep(profile, nowMs = Date.now(), options = {}) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (!validRewardTime(nowMs)) return fail('invalidTime');
  ensureProfileMeta(profile);
  const stage = profile.campaign.highestCleared;
  if (stage < 1) return fail('noClearedStage');

  const { day, used } = sweepWindow(profile, nowMs);
  if (used >= MAX_SWEEPS_PER_DAY) return fail('noSweepsLeft');
  profile.patrol.lastSweepDay = day;
  profile.patrol.sweepsToday = used + 1;
  const rng = makeRng(profile, options.rng);
  const base = getStageBaseRewards(stage);
  const weights = getStageDropRarityWeights(stage);

  const coins = addCurrency(profile, 'coins', base.coins);
  const blueprints = addCurrency(profile, 'blueprints', base.blueprints);
  const manuals = addCurrency(profile, 'manuals', base.manuals);
  const wallMats = addCurrency(profile, 'wallMats', base.wallMats);
  const expRes = addCommanderExp(profile, base.exp);

  const gearCount = rng() < 0.5 ? 2 : 1;
  const gemCount = 1 + Math.floor(rng() * 3); // 1–3 gems
  const gear = [];
  for (let i = 0; i < gearCount; i += 1) {
    const item = createGearItem(profile, { tier: base.gearTier, rarity: rollRarity(weights, rng), rng });
    if (item) gear.push(item);
  }
  const gems = [];
  for (let i = 0; i < gemCount; i += 1) {
    const g = createGemItem(profile, { rarity: rollRarity(weights, rng), rng });
    if (g) gems.push(g);
  }

  return {
    ok: true,
    stage,
    sweepsLeft: MAX_SWEEPS_PER_DAY - profile.patrol.sweepsToday,
    levelsGained: expRes.ok ? expRes.levelsGained : 0,
    rewards: {
      ...receivedDrops(coins, gems, gear),
      exp: expRes.expAdded || 0,
      blueprints, manuals, wallMats,
    },
  };
}

// The starter is an existing one-time grant. Preview its fixed contents
// and the actual active-page outcome before consuming that entitlement.
export function previewStarterPack(profile) {
  if (!isPlainObject(profile) || !isPlainObject(profile.currencies)) return fail('invalidProfile');
  if (profile.starterClaimed === true) return fail('alreadyClaimed');
  if (profile.starterClaimed !== undefined && profile.starterClaimed !== false) return fail('invalidProfile');
  const bag = profile.gems?.bag;
  const { page, pageIndex } = getGemPageAt(profile);
  const spec = STARTER_PACK.starterGem;
  const sockets = page?.sockets?.[spec.bucket];
  if (!Array.isArray(bag) || bag.length > GEM_BAG_LIMIT || !Array.isArray(sockets)
      || sockets.length !== GEM_BUCKET_INFO[spec.bucket].cap) return fail('invalidProfile');
  const gemFree = GEM_BAG_LIMIT - bag.length;
  const socket = sockets.indexOf(null);
  const willEquip = gemFree > 0 && socket >= 0;
  const unlimited = hasUnlimitedDiamonds(profile);
  const rewards = {}, lost = {};
  let coinRoom = 0;
  for (const [key, amount] of Object.entries(STARTER_PACK.currencies)) {
    let held = profile.currencies[key] ?? 0;
    if (key === 'coins' && held === 0 && Number.isFinite(profile.currency) && profile.currency > 0) held = profile.currency;
    if (!Number.isFinite(held) || held < 0 || held > MAX_CURRENCY_AMOUNT) return fail('invalidProfile');
    const due = key === 'diamonds' && unlimited ? 0 : amount;
    rewards[key] = Math.min(due, MAX_CURRENCY_AMOUNT - held);
    lost[key] = due - rewards[key];
    if (key === 'coins') coinRoom = MAX_CURRENCY_AMOUNT - held - rewards.coins;
  }
  const convertedGems = gemFree ? 0 : 1;
  const value = convertedGems * gemOverflowCoins(spec.rarity);
  const convertedCoins = Math.min(value, coinRoom);
  rewards.coins += convertedCoins;
  lost.coins += value - convertedCoins;
  return {
    ok: true, gemFree, gemsAdded: 1 - convertedGems, convertedGems, convertedCoins,
    atRisk: !gemFree, capRisk: Object.keys(lost).filter(key => lost[key] > 0),
    rewards, lost, unlimited, pageIndex, socketIdx: willEquip ? socket : null, willEquip,
  };
}

export function claimStarterPack(profile, options = {}) {
  const quote = previewStarterPack(profile);
  if (!quote.ok) return quote;
  if (!isPlainObject(options)) return fail('staleStarter');
  if (options.expected !== undefined) {
    if (!sameQuote(options.expected, quote)) return fail('staleStarter');
    if ((quote.atRisk || quote.capRisk.length) && options.confirmed !== true) return fail('confirmStarterOverflow');
  } else if (options.confirmed !== undefined) return fail('staleStarter');
  ensureProfileMeta(profile);
  profile.starterClaimed = true;
  const granted = {};
  for (const [key, amount] of Object.entries(STARTER_PACK.currencies)) {
    const credit = addCurrency(profile, key, amount);
    granted[key] = key === 'diamonds' && quote.unlimited ? 0 : credit;
  }
  const gem = createGemItem(profile, STARTER_PACK.starterGem);
  if (gem.autoConverted) granted.coins += gem.coins;
  else if (quote.willEquip) {
    // Keep the legacy helmet mirror when free. A duplicate legacy affix
    // can block this helper without blocking the active standalone page.
    const slot = profile.gems.sockets[gem.slot].indexOf(null);
    if (slot !== -1) equipGem(profile, gem.slot, slot, gem.id);
    if (getActiveGemPage(profile).sockets[gem.bucket][quote.socketIdx] === null) {
      equipGem(profile, gem.bucket, quote.socketIdx, gem.id);
    }
  }
  const autoEquipped = !gem.autoConverted && getActiveGemPage(profile).sockets[gem.bucket].includes(gem.id);
  return { ...quote, rewards: granted, bonus: granted.coins, gem, autoEquipped };
}

// =============================================================================
// 7. Rookie Ops Missions, Global Actionable Badge Engine & 1-Tap Auto-Equip
// =============================================================================
function computeMissionProgress(profile, missionId) {
  if (!isPlainObject(profile)) return 0;
  switch (missionId) {
    case 'op_starter':
      return profile.starterClaimed === true ? 1 : 0;
    case 'op_clear_s1':
    case 'op_clear_s5':
      return Math.max(0, Math.floor(Number(profile.campaign?.highestCleared) || 0));
    case 'op_reinforce': {
      let maxLv = 0;
      const slotLevels = isPlainObject(profile.gear?.slotLevels) ? profile.gear.slotLevels : {};
      for (const slot of GEAR_SLOTS) {
        const lv = Math.max(0, Math.floor(Number(slotLevels[slot]) || 0));
        if (lv > maxLv) maxLv = lv;
      }
      return maxLv;
    }
    case 'op_socket_gem': {
      const seen = new Set();
      const activePage = getActiveGemPage(profile);
      if (activePage && isPlainObject(activePage.sockets)) {
        for (const b of GEM_BUCKET_ORDER) {
          const arr = Array.isArray(activePage.sockets[b]) ? activePage.sockets[b] : [];
          for (const id of arr) {
            if (typeof id === 'string' && id.length > 0) seen.add(id);
          }
        }
      } else {
        const sockets = isPlainObject(profile.gems?.sockets) ? profile.gems.sockets : {};
        for (const slot of GEAR_SLOTS) {
          const arr = Array.isArray(sockets[slot]) ? sockets[slot] : [];
          for (let i = 0; i < Math.min(arr.length, GEM_SOCKETS_PER_SLOT); i += 1) {
            const id = arr[i];
            if (typeof id === 'string' && id.length > 0) seen.add(id);
          }
        }
      }
      return seen.size;
    }
    case 'op_open_crate': {
      const opened = Math.max(0, Math.floor(Number(profile.totalCratesOpened) || 0));
      const ord = Math.max(0, Math.floor(Number(profile.cratePity?.ordinary) || 0));
      const rad = Math.max(0, Math.floor(Number(profile.cratePity?.radiant) || 0));
      const radM = Math.max(0, Math.floor(Number(profile.cratePity?.radiantMythic) || 0));
      return (opened >= 1 || ord + rad + radM >= 1) ? 1 : 0;
    }
    case 'op_skill_lv2': {
      let maxSkillLv = 1;
      const skills = isPlainObject(profile.skills) ? profile.skills : {};
      for (const id of SKILL_IDS) {
        const lv = Math.max(1, Math.floor(Number(skills[id]) || 1));
        if (lv > maxSkillLv) maxSkillLv = lv;
      }
      return maxSkillLv;
    }
    case 'op_bastion_lv2':
      return Math.max(1, Math.floor(Number(profile.bastion?.level) || 1));
    default:
      return 0;
  }
}

export function getMissionStates(profile) {
  const claimedMap = isPlainObject(profile?.claimedMissions) ? profile.claimedMissions : {};
  return ROOKIE_MISSIONS.map((m) => {
    const rawProgress = isPlainObject(profile) ? computeMissionProgress(profile, m.id) : 0;
    const progress = clamp(rawProgress, 0, m.target);
    const completed = rawProgress >= m.target;
    const claimed = claimedMap[m.id] === true;
    const claimable = completed && !claimed;
    return {
      id: m.id,
      title: m.title,
      desc: m.desc,
      targetScreen: m.targetScreen,
      targetSubTab: m.targetSubTab || null,
      progress,
      target: m.target,
      completed,
      claimed,
      claimable,
      rewards: { ...m.rewards },
    };
  });
}

export function claimMission(profile, missionId) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  if (typeof missionId !== 'string' || !Object.hasOwn(ROOKIE_MISSION_MAP, missionId)) return fail('unknownMission');
  ensureProfileMeta(profile);
  if (profile.claimedMissions[missionId] === true) return fail('alreadyClaimed');

  const mission = ROOKIE_MISSION_MAP[missionId];
  const progress = computeMissionProgress(profile, missionId);
  if (progress < mission.target) return fail('missionNotCompleted');

  profile.claimedMissions[missionId] = true;
  const granted = {};
  for (const [key, amount] of Object.entries(mission.rewards)) {
    granted[key] = addCurrency(profile, key, amount);
  }
  return {
    ok: true,
    missionId,
    rewards: granted,
  };
}

const GEM_AFFIX_STRATEGIC_TIER = Object.freeze({
  gun_volley: 9900,
  crit_max_hp: 9800,
  thermo_pct_burn: 9750,
  wind_pct_burn: 9700,
  elec_pct_burn: 9650,
  laser_pct_burn: 9600,
  hit_max_hp: 9550,
  instakill: 9500,
  teleport: 9450,
  all_pierce: 9400,
  gun_pierce: 9350,
  opening_draft: 9300,
  thermo_burn_zone: 9200,
  freeze_burn_stacks: 9100,
  crit_rate: 8800,
  skill_cdr: 8600,
  wall_immunity: 8400,
  ignore_resist: 8200,
  per_skill_dmg: 8000,
  crit_dmg: 7800,
  elite_boss_dmg: 7600,
  debuff_dmg: 7400,
  high_hp_dmg: 7200,
  debuff_duration: 7000,
  early_5_dmg: 5800,
  arc_path_paralyze: 5600,
  elite_kill_heal: 3800,
  wave_heal: 3600,
  flat_atk: 3200,
  kill_heal: 2400,
});

export function gemAutoScore(gem, doctrineId = null) {
  const rIdx = RARITY_INDEX[gem?.rarity] ?? 0;
  const affixId = gem?.affixId;
  const spec = affixId ? GEM_AFFIXES[affixId] : null;
  let strategic = GEM_AFFIX_STRATEGIC_TIER[affixId];
  if (strategic === undefined) {
    if (spec?.startSkill) strategic = 6600;
    else if (spec?.damageType) strategic = 6200;
    else strategic = 4500;
  }
  // Prefer route-compatible gems within the same rarity. Keep the opening
  // draft and rare %HP effects competitive with the basic route affixes.
  if (DOCTRINES[doctrineId]?.affixes?.includes(affixId)) {
    strategic = Math.max(strategic, 7900 + Math.round(strategic * 0.2));
  }
  const val = getGemAffixValue(affixId, gem?.rarity);
  const tieBreak = Number.isFinite(Number(val)) ? Math.min(99, Math.round(Math.abs(Number(val)) * 10)) : 0;
  return rIdx * 10000 + strategic + tieBreak;
}

export function getActionableBadges(profile, nowMs = Date.now()) {
  const slots = {
    helmet: 0,
    armor: 0,
    bracer: 0,
    gloves: 0,
    pants: 0,
    boots: 0,
  };
  const gearSlots = {
    helmet: 0,
    armor: 0,
    bracer: 0,
    gloves: 0,
    pants: 0,
    boots: 0,
  };
  const slotUpgrades = {
    helmet: 0,
    armor: 0,
    bracer: 0,
    gloves: 0,
    pants: 0,
    boots: 0,
  };
  const gemBuckets = { mark: 0, seal: 0, glyph: 0, quint: 0 };

  if (!isPlainObject(profile)) {
    return {
      menu: 0,
      menuBreakdown: {
        starter: 0,
        missions: 0,
        chests: 0,
        patrol: 0,
        patrolReady: 0,
        sweepsLeft: 0,
      },
      armory: 0,
      gearOnly: 0,
      gems: 0,
      armoryGems: 0,
      armoryGear: 0,
      armorySlots: 0,
      armoryCrates: 0,
      crateKeyPulls: 0,
      crateRadiantKeyPulls: 0,
      skills: 0,
      bastion: 0,
      missions: 0,
      chests: 0,
      patrol: 0,
      total: 0,
      slots,
      gearSlots,
      slotUpgrades,
      gemBuckets,
    };
  }

  const cur = isPlainObject(profile.currencies) ? profile.currencies : {};
  const coins = Math.max(0, Number(cur.coins ?? profile.currency) || 0);
  const blueprints = Math.max(0, Number(cur.blueprints) || 0);
  const manuals = Math.max(0, Number(cur.manuals) || 0);
  const forgingStones = Math.max(0, Number(cur.forgingStones) || 0);
  const wallMats = Math.max(0, Number(cur.wallMats) || 0);
  const keys = Math.max(0, Number(cur.keys) || 0);
  const cmdLv = clamp(Math.floor(Number(profile.commander?.level) || 1), 1, COMMANDER_MAX_LEVEL);

  // 1. Lobby / Campaign / Patrol / Rookie Ops
  const starterCount = profile.starterClaimed === true ? 0 : 1;
  const missions = getMissionStates(profile).filter((m) => m.claimable).length;

  let chests = 0;
  const totalChapters = TOTAL_STAGES / STAGES_PER_CHAPTER;
  const claimedChests = isPlainObject(profile.campaign?.claimedChapterChests)
    ? profile.campaign.claimedChapterChests
    : {};
  for (let ch = 0; ch < totalChapters; ch += 1) {
    const chStars = getChapterStars(profile, ch);
    if (chStars < CHAPTER_CHEST_MILESTONES[0]) continue;
    for (const ms of CHAPTER_CHEST_MILESTONES) {
      if (chStars >= ms && !claimedChests[`${ch}_${ms}`]) chests += 1;
    }
  }
  const highestCleared = clamp(Math.floor(Number(profile.campaign?.highestCleared) || 0), 0, TOTAL_STAGES);
  const claimedKeys = isPlainObject(profile.campaign?.claimedStageKeys)
    ? profile.campaign.claimedStageKeys
    : {};
  for (let st = STAGE_KEY_MILESTONE_STEP; st <= highestCleared; st += STAGE_KEY_MILESTONE_STEP) {
    if (!claimedKeys[String(st)]) chests += 1;
  }

  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const pending = getPatrolPendingRewards(profile, now);
  const patrolReady = Number(pending.claimable
    && (pending.elapsedMs >= 3600_000 || pending.gemCount > 0 || pending.gearCount > 0));
  const sweepsUsed = sweepWindow(profile, now).used;
  const sweepsLeft = highestCleared >= 1 ? Math.max(0, MAX_SWEEPS_PER_DAY - sweepsUsed) : 0;
  const patrol = patrolReady + sweepsLeft;
  const menu = starterCount + missions + chests + patrol;

  // 2. Armory — Crates (ONLY free key pulls; saved diamonds / VIP unlimited never create phantom badges)
  const ordinaryKeyCost = Math.max(1, Number(SUPPLY_CRATES.ordinary?.costKeys) || 1);
  const radiantKeyCost = Number(SUPPLY_CRATES.radiant?.costKeys) || 0;
  const keyPulls = Math.floor(keys / ordinaryKeyCost);
  const crateRadiantKeyPulls = radiantKeyCost > 0 ? Math.floor(keys / radiantKeyCost) : 0;
  // The red dot advertises draws whose guaranteed gem still fits.
  // Keep both real key-purchase counts available to the supply screen.
  const gemSlots = Math.max(0, GEM_BAG_LIMIT - (profile.gems?.bag?.length || 0));
  const armoryCrates = Math.min(99, keyPulls, gemSlots);

  // 3. Armory — Gatling Parts Bag (better unequipped parts) & Workbench Slots (Reinforce + Forge)
  const gearBag = Array.isArray(profile.gear?.bag) ? profile.gear.bag : [];
  const equippedGear = isPlainObject(profile.gear?.equipped) ? profile.gear.equipped : {};
  const slotLevels = isPlainObject(profile.gear?.slotLevels) ? profile.gear.slotLevels : {};
  const gearById = new Map();
  for (const item of gearBag) {
    if (isPlainObject(item) && typeof item.id === 'string') gearById.set(item.id, item);
  }

  const safeMoves = previewAutoEquipGear(profile).replacements || [];
  const preferred = new Set(safeMoves.map((move) => move.slot));
  let armoryGear = 0;
  let armorySlots = 0;
  for (const slot of GEAR_SLOTS) {
    const eqId = equippedGear[slot];
    const eqItem = typeof eqId === 'string' ? gearById.get(eqId) : null;
    const validEq = eqItem && eqItem.slot === slot ? eqItem : null;
    if (preferred.has(slot)) {
      armoryGear += 1;
      gearSlots[slot] += 1;
      slots[slot] += 1;
    }

    const curLv = clamp(Math.floor(Number(slotLevels[slot]) || 0), 0, GEAR_SLOT_MAX_LEVEL);
    if (curLv < GEAR_SLOT_MAX_LEVEL && curLv < cmdLv) {
      const rCost = getSlotReinforceCost(curLv);
      if (coins >= rCost.coins && blueprints >= rCost.blueprints) {
        armorySlots += 1;
        slotUpgrades[slot] += 1;
        gearSlots[slot] += 1;
        slots[slot] += 1;
      }
    }

    if (validEq && NEXT_RARITY[validEq.rarity]) {
      const fCost = getGearForgeCost(validEq.tier, validEq.rarity);
      if (fCost && coins >= fCost.coins && forgingStones >= fCost.forgingStones) {
        armorySlots += 1;
        slotUpgrades[slot] += 1;
        gearSlots[slot] += 1;
        slots[slot] += 1;
      }
    }
  }

  // 4. Resolve the same useful moves the gem page can confirm. The
  // expensive all-route reserve inspection is unnecessary unless at least
  // one bucket contains five loose stones of the same grade.
  let armoryGems = 0;
  if (Array.isArray(profile.gems?.bag) && profile.gems.bag.length && getActiveGemPage(profile)?.sockets) {
    const gemstones = new Map(profile.gems.bag.map((gem) => [gem.id, gem]));
    const fit = gemFit.recommend(profile);
    const synthesis = hasLooseRecipe(profile) ? gemSynthesis.preview(profile) : null;
    for (const bucket of GEM_BUCKET_ORDER) {
      const moves = fit.changes?.filter((row) => row.bucket === bucket) || [];
      const fills = moves.filter((row) => row.from === null);
      const count = fills.length + Number(moves.length > fills.length) + (synthesis?.byBucket?.[bucket] || 0);
      armoryGems += count;
      gemBuckets[bucket] += count;
      for (const row of fills) {
        const slot = gemstones.get(row.to)?.slot;
        if (Object.hasOwn(slots, slot)) slots[slot]++;
      }
    }
  }

  const gearOnly = armoryGear + armorySlots + armoryCrates;
  const armory = armoryGems + gearOnly;

  // 5. Skills (affordable upgrades on Commander-unlocked skills)
  let skills = 0;
  const skillLevels = isPlainObject(profile.skills) ? profile.skills : {};
  for (const sid of SKILL_IDS) {
    const reqCmd = sid === 'gun' ? 1 : (ACTIVE_SKILL_UNLOCK_LEVELS[sid] ?? 1);
    if (cmdLv < reqCmd) continue;
    const maxLv = getSkillMaxMetaLevel(sid);
    const lv = clamp(Math.floor(Number(skillLevels[sid]) || 1), 1, maxLv);
    if (lv >= maxLv) continue;
    const sCost = getSkillUpgradeCost(sid, lv);
    if (coins >= sCost.coins && manuals >= sCost.manuals) skills += 1;
  }

  // 6. Bastion Wall upgrade
  const bLv = clamp(Math.floor(Number(profile.bastion?.level) || 1), 1, BASTION_MAX_LEVEL);
  let bastion = 0;
  if (bLv < BASTION_MAX_LEVEL) {
    const bCost = getBastionUpgradeCost(bLv);
    if (coins >= bCost.coins && wallMats >= bCost.wallMats) bastion = 1;
  }

  const total = menu + armory + skills + bastion;

  return {
    menu,
    menuBreakdown: {
      starter: starterCount,
      missions,
      chests,
      patrol,
      patrolReady,
      sweepsLeft,
    },
    armory,
    gearOnly,
    gems: armoryGems,
    armoryGems,
    armoryGear,
    armorySlots,
    armoryCrates,
    crateKeyPulls: keyPulls,
    crateRadiantKeyPulls,
    skills,
    bastion,
    missions,
    chests,
    patrol,
    total,
    slots,
    gearSlots,
    slotUpgrades,
    gemBuckets,
  };
}

// Preserve the top route-score alternative during salvage, even if it
// would be shown only in the optional tradeoff mode.
function bestUpgrade(bag, slot, current, routeId) {
  const fromScore = current ? getGearItemScore(current, routeId) : -1;
  let toScore = fromScore;
  let replacement;
  for (const item of bag) {
    if (!isPlainObject(item) || item.slot !== slot || item.id === current?.id) continue;
    const score = getGearItemScore(item, routeId);
    if (score > toScore) {
      replacement = item;
      toScore = score;
    }
  }
  if (!replacement) return null;
  return { slot, from: current?.id ?? null, to: replacement.id, fromScore, toScore };
}

const loadouts = createLoadoutActions(computeMetaStats, getGearItemScore);
export { getSavedGearRoutes };
export const previewDoctrineLoadout = loadouts.preview;
export const saveDoctrineLoadout = loadouts.save;
export const deleteDoctrineLoadout = loadouts.remove;
export const applyDoctrineLoadout = loadouts.apply;
export const restoreDoctrineLoadout = loadouts.restore;
export const canRestoreDoctrineLoadout = loadouts.canRestore;
const imprints = createImprintActions(computeMetaStats, previewDoctrineLoadout);
export { activeGearAffixes, getImprintView };
export const previewImprint = imprints.preview;
export const applyImprint = imprints.apply;
export const restoreImprint = imprints.restore;
export const getImprintUndoIds = imprints.undoIds;

// Sort requests into the game's six-slot display order. A malformed or
// empty selection must never fall back to acting on the entire inventory.
function selectedGearSlots(options) {
  if (!isPlainObject(options)) return null;
  const { slots } = options;
  if (slots === undefined) return GEAR_SLOTS.slice();
  if (!Array.isArray(slots) || !slots.length || slots.length > GEAR_SLOTS.length) return null;
  const selected = GEAR_SLOTS.filter((slot) => slots.includes(slot));
  return selected.length === slots.length ? selected : null;
}

function sameItems(expected, current) {
  return Array.isArray(expected) && expected.length === current.length
    && current.every((value, i) => expected[i] === value);
}

const exchange = createGearExchange({
  stats: computeMetaStats, score: getGearItemScore, debit: spendCurrency, credit: addCurrency, limit: MAX_CURRENCY_AMOUNT,
});
export const getGearExchangeInventory = exchange.inventory;
export const getGearExchangeOptions = exchange.options;
export const pendingGearExchangeIds = exchange.pending;
export const previewGearExchange = exchange.preview;
export const applyGearExchange = exchange.apply;
export const restoreGearExchange = exchange.restore;

const recommendParts = createGearPlanner(computeMetaStats, getGearItemScore, computePowerFromStats);

export function previewAutoEquipGear(profile, options = {}) {
  const slots = selectedGearSlots(options);
  if (!slots) return fail('invalid_slots');
  const mode = options.mode === undefined ? 'safe' : options.mode;
  if (mode !== 'safe' && mode !== 'route') return fail('invalid_slots');
  const gear = profile?.gear;
  if (!Array.isArray(gear?.bag) || !isPlainObject(gear.equipped)) return fail('invalidProfile');
  return recommendParts(profile, slots, mode);
}

export function autoEquipBestGear(profile, options = {}) {
  const quote = previewAutoEquipGear(profile, options);
  if (!quote.ok) return fail(quote.reason);
  if (options?.expected !== undefined && !sameQuote(options.expected, quote)) return fail('staleGear');
  const undo = [];
  for (const { slot, from, to } of quote.replacements) {
    profile.gear.equipped[slot] = to;
    undo.push({ slot, from, to });
  }
  return { ok: true, slots: quote.slots, gearChanged: quote.gearChanged, powerGain: quote.powerGain, undo };
}

export function restoreAutoEquipGear(profile, request) {
  const undo = request?.undo;
  const gear = profile?.gear;
  if (!Array.isArray(gear?.bag) || !isPlainObject(gear.equipped)) return fail('invalidProfile');
  if (!Array.isArray(undo) || !undo.length || undo.length > GEAR_SLOTS.length) return fail('staleGear');
  const byId = new Map(gear.bag.map((item) => [item.id, item]));
  const seen = new Set();
  const equipped = { ...gear.equipped };
  for (const change of undo) {
    if (!isPlainObject(change)) return fail('staleGear');
    const { slot, from, to } = change;
    if (!GEAR_SLOTS.includes(slot) || seen.has(slot) || from === to
      || equipped[slot] !== to || byId.get(to)?.slot !== slot
      || (from !== null && byId.get(from)?.slot !== slot)) return fail('staleGear');
    seen.add(slot);
    equipped[slot] = from;
  }
  const powerGain = computeCombatPower({ ...profile, gear: { ...gear, equipped } }) - computeCombatPower(profile);
  gear.equipped = equipped;
  return { ok: true, gearChanged: undo.length, powerGain };
}

export function autoEquipBest(profile) {
  if (!isPlainObject(profile)) return fail('invalidProfile');
  ensureProfileMeta(profile);

  const gearRes = autoEquipBestGear(profile);
  const gearChanged = gearRes.ok ? gearRes.gearChanged : 0;
  let gemsChanged = 0;

  // Upgrade strictly higher-rarity same-affix gems, then fill empty sockets
  // respecting anti-duplicate affix rules on legacy sockets while syncing into active Gem Page.
  const gemById = new Map(profile.gems.bag.map((g) => [g.id, g]));
  const equippedGemIds = new Set();
  for (const slot of GEAR_SLOTS) {
    for (let i = 0; i < GEM_SOCKETS_PER_SLOT; i += 1) {
      const gid = profile.gems.sockets[slot][i];
      if (typeof gid === 'string' && gemById.has(gid)) equippedGemIds.add(gid);
    }
  }

  for (const slot of GEAR_SLOTS) {
    const sockets = profile.gems.sockets[slot];

    for (let i = 0; i < GEM_SOCKETS_PER_SLOT; i += 1) {
      const curId = sockets[i];
      const curGem = typeof curId === 'string' ? gemById.get(curId) : null;
      if (!curGem || curGem.slot !== slot || curGem.locked || curGem.pendingWash) continue;
      let bestUpgrade = null;
      let bestRIdx = RARITY_INDEX[curGem.rarity] ?? 0;
      for (const cand of profile.gems.bag) {
        if (!isPlainObject(cand) || cand.locked || cand.pendingWash || cand.slot !== slot || equippedGemIds.has(cand.id)) continue;
        if (cand.affixId !== curGem.affixId) continue;
        const cRIdx = RARITY_INDEX[cand.rarity] ?? 0;
        if (cRIdx > bestRIdx && getGemAffixValue(cand.affixId, cand.rarity) !== null) {
          bestUpgrade = cand;
          bestRIdx = cRIdx;
        }
      }
      if (bestUpgrade) {
        const res = equipGem(profile, slot, i, bestUpgrade.id);
        if (res.ok) {
          equippedGemIds.delete(curId);
          equippedGemIds.add(bestUpgrade.id);
          gemsChanged += 1;
        }
      }
    }

    const usedAffixes = new Set();
    for (let i = 0; i < GEM_SOCKETS_PER_SLOT; i += 1) {
      const gid = sockets[i];
      const gem = typeof gid === 'string' ? gemById.get(gid) : null;
      if (gem && gem.slot === slot) usedAffixes.add(gem.affixId);
    }

    const candidates = profile.gems.bag
      .filter(
        (g) => isPlainObject(g)
          && g.slot === slot && !g.locked && !g.pendingWash
          && !equippedGemIds.has(g.id)
          && GEM_AFFIXES[g.affixId]?.eligibleSlots.includes(slot)
          && getGemAffixValue(g.affixId, g.rarity) !== null
      )
      .sort((a, b) => gemAutoScore(b, profile.doctrines?.active) - gemAutoScore(a, profile.doctrines?.active) || String(a.id).localeCompare(String(b.id)));

    for (let i = 0; i < GEM_SOCKETS_PER_SLOT; i += 1) {
      const curId = sockets[i];
      const curGem = typeof curId === 'string' ? gemById.get(curId) : null;
      if (curGem && curGem.slot === slot) continue;

      const pick = candidates.find((g) => !equippedGemIds.has(g.id) && !usedAffixes.has(g.affixId));
      if (!pick) break;
      const res = equipGem(profile, slot, i, pick.id);
      if (res.ok) {
        equippedGemIds.add(pick.id);
        usedAffixes.add(pick.affixId);
        gemsChanged += 1;
      }
    }
  }

  if (gearChanged === 0 && gemsChanged === 0) return fail('already_optimal');
  return {
    ok: true,
    gearChanged,
    gemsChanged,
  };
}

