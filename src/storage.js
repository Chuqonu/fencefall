/**
 * Fencefall persistence (Contract v4, including earlier campaign saves).
 *
 * Keys: PROFILE_KEY, RUN_KEY.
 * Export wrapper: { format: SAVE_FORMAT, version: CONTRACT_VERSION, profile, run | null }.
 *
 * Guarantees:
 * - loadProfile / loadRun return null on missing, corrupt, oversized, or unreadable saves.
 *   They never throw and never write.
 * - migrateProfile cleanly upgrades v1 / v2 / v3 profiles to valid v4 profiles
 *   (preserving coins, highestCleared, stars, language, muted, speed, settledRuns, best).
 * - saveRun / loadRun / exportSave / importSave persist a paused snapshot without
 *   mutating live state (paused: true, hiddenPaused: false, events: [], accumulator: 0).
 * - importSave validates the entire payload first, then writes profile and run atomically
 *   with rollback if either write fails.
 */
import {
  ACTIVE_SKILL_IDS,
  ARENA,
  BASE_TYPES,
  CONTRACT_VERSION,
  CURRENCIES,
  DIFFICULTIES,
  GEAR_SLOTS,
  MAX_ACTIVE_SKILLS,
  RARITIES,
  SKILL_IDS,
  STATUS_TYPES,
  STAGES_PER_CHAPTER,
  TARGET_MODES,
  TOTAL_STAGES,
  WAVES_PER_STAGE,
  clamp,
  slotGeometry,
} from './shared.js';
import { STATUS_LIMITS } from './systems/status.js';
import { GEAR_SET_IDS } from './data/runes.js';
import { IMPRINT_LIMIT, validImprintedPart } from './systems/doctrines-imprint.js';
import { sameQuote } from './systems/doctrines-loadouts.js';
import { readPatrolCarry } from './systems/doctrines-patrol.js';
import {
  RECENT_PAID_LIMIT, PAID_HISTORY_LIMIT, paidHistory, hasPaidId, appendPaidId, battleProfile,
} from './systems/doctrines-history.js';
import { ENEMIES, ENEMY_KINDS } from './data/enemies.js';
import {
  BASTION_MAX_LEVEL,
  COMMANDER_MAX_LEVEL,
  GEAR_SLOT_MAX_LEVEL,
  GEAR_FLAT_LIMIT,
  gearAffixSpec,
  GEM_AFFIXES,
  GEM_BUCKET_INFO,
  GEM_BUCKET_ORDER,
  GEM_PAGE_COUNT,
  GEM_IMPORT_PAGE_LIMIT,
  GEM_SOCKETS_PER_SLOT,
  createDefaultGemPages,
  createEmptyGemPageSockets,
  getGearBaseStats,
  getGemAffixValue,
  getGemBucketForAffix,
  getSkillMaxMetaLevel,
} from './data/meta-catalog.js';
import { createDefaultProfile } from './state.js';
import { getFrontierTrial, isFrontierTrialUnlocked } from './data/frontier.js';
import { readRematches, rematchReceiptValid } from './systems/rematch-ledger.js';
import { isRematchUnlocked, validateRematchState, getRematchStatus } from './systems/rematch.js';
import { rematchReward } from './data/rematch.js';
import { validateFrontierState } from './systems/frontier.js';
import { DOCTRINE_GATES, DOCTRINE_IDS, FRONTIER_START, readDoctrines, runDoctrine, validDoctrineCombat } from './systems/doctrines.js';
import { autoSupplyOn, validSupplyRecap } from './systems/auto-supply.js';
import { PLAN_CARDS, activePlan, readBlueprints } from './systems/blueprints.js';
import { DRAFT_CARD_MAP, getEligibleCards, isCardEligible } from './data/skills.js';
import { FALLBACK_OVERCLOCK_CARDS, formatOption, getRoulettePool } from './systems/drafts.js';
import { addCommanderExp, computeMetaStats, getUnlockedSkills } from './systems/progression.js';

export { CONTRACT_VERSION };
export const PROFILE_KEY = 'fencefall.v1.profile';
export const RUN_KEY = 'fencefall.v1.run';
export const SAVE_FORMAT = 'fencefall-save';

export const STORAGE_LIMITS = Object.freeze({
  MAX_IMPORT_CHARS: 3_500_000,
  MAX_DEPTH: 14,
  MAX_OBJECT_KEYS: 2048,
  MAX_ARRAY: 8192,
  MAX_STRING: 8000,
  MAX_ABS_NUMBER: 1e15,
  MAX_UPGRADES: 256,
  MAX_EQUIPMENT: 512,
  MAX_GEMS: 1024,
  MAX_SETTLED: RECENT_PAID_LIMIT,
  MAX_PAID_HISTORY: PAID_HISTORY_LIMIT,
  MAX_CURRENCY: 1e15,
  MAX_HP: 1e15,
  MAX_FENCE: 1e15,
  MAX_STAT: 1e15,
  MAX_DAMAGE: 1e15,
});

const MAX_IMPORT_CHARS = STORAGE_LIMITS.MAX_IMPORT_CHARS;
const MAX_DEPTH = STORAGE_LIMITS.MAX_DEPTH;
const MAX_OBJECT_KEYS = STORAGE_LIMITS.MAX_OBJECT_KEYS;
const MAX_ARRAY = STORAGE_LIMITS.MAX_ARRAY;
const MAX_STRING = STORAGE_LIMITS.MAX_STRING;
const MAX_ABS_NUMBER = STORAGE_LIMITS.MAX_ABS_NUMBER;
const MAX_ENEMIES = 1200;
const MAX_PROJECTILES = 2000;
const MAX_HAZARDS = 256;
const MAX_CLOUDS = 128;
const MAX_EFFECTS = 512;
const MAX_QUEUE = 8000;
const MAX_STATUSES = 32;
const MAX_TAGS = 32;
const MAX_VISITED = 256;
const MAX_UPGRADES = STORAGE_LIMITS.MAX_UPGRADES;
const MAX_EQUIPMENT = STORAGE_LIMITS.MAX_EQUIPMENT;
const MAX_GEMS = STORAGE_LIMITS.MAX_GEMS;
const MAX_CURRENCY = STORAGE_LIMITS.MAX_CURRENCY;
const MAX_TIME = 1e8;
const MAX_TICK = 1e10;
const MAX_NEXT_ID = 1e9;
const MAX_WAVE = 100000;
const MAX_FENCE = STORAGE_LIMITS.MAX_FENCE;
const MAX_STAT = STORAGE_LIMITS.MAX_STAT;
const MAX_HP = STORAGE_LIMITS.MAX_HP;
const MAX_DAMAGE = STORAGE_LIMITS.MAX_DAMAGE;
const MAX_UNIT_KILLS = 1e8;
// The director can assign up to 20 raw scout XP, or four times catalog XP
// for elites. Stage scaling is at most 7600 / 80 with a 1.85 opening bonus.
const MAX_RAW_KILL_XP = Math.max(20, ...Object.values(ENEMIES).map((e) => 4 * e.xp));
const MAX_XP_SCALE = 7600 / 80;
const MAX_SCALED_KILL_XP = Math.ceil(MAX_RAW_KILL_XP * MAX_XP_SCALE * 1.85);
const UINT32 = 4294967295;

const BASE_TYPE_SET = new Set(BASE_TYPES);
const ENEMY_KIND_SET = new Set(ENEMY_KINDS);
const STATUS_TYPE_SET = new Set(STATUS_TYPES);
const GEAR_SLOT_SET = new Set(GEAR_SLOTS);
const RARITY_SET = new Set(RARITIES);
const SKILL_ID_SET = new Set(SKILL_IDS);
const ACTIVE_SKILL_SET = new Set(ACTIVE_SKILL_IDS);
const PHASES = new Set(['playing', 'draft', 'roulette', 'victory', 'defeat', 'abandon']);
const RESULTS = new Set(['victory', 'defeat', 'abandon']);
const VALID_SPEEDS = new Set([1, 1.5, 2, 3, 10]);
const ID_RE = /^[A-Za-z0-9._:-]+$/;
const UID_RE = /^[A-Za-z]{1,8}(\d+)$/;

const PROFILE_KNOWN_KEYS = new Set([
  'version', 'currency', 'commander', 'currencies', 'gear', 'gems', 'skills', 'bastion',
  'campaign', 'patrol', 'cratePity', 'totalCratesOpened', 'claimedMissions', 'unlimitedDiamonds',
  'accountCode', 'metaRng', 'starterClaimed', 'language', 'muted',
  'speed', 'hintDismissed', 'totalRuns', 'totalKills', 'settledRuns', 'settledArchive', 'settlementLedger',
  'best', 'settings', 'doctrines', 'blueprints',
]);
const SETTINGS_KNOWN_KEYS = new Set(['autoSupply', 'language', 'sound', 'reducedMotion', 'difficulty', 'expedition', 'renderer']);
const RUN_KNOWN_KEYS = new Set([
  'version', 'runId', 'seed', 'rng', 'nextId', 'time', 'tick', 'accumulator', 'phase',
  'paused', 'userPaused', 'hiddenPaused', 'speed', 'difficulty', 'stageId', 'stageNumber', 'expedition',
  'metaStats', 'gun', 'learnedSkills', 'upgrades', 'skillCooldowns', 'skillDamage',
  'rerollsLeft', 'draftRerollsUsed', 'openingDraftPending', 'pendingDrafts', 'lastDraftAt',
  'eliteRoulette', 'pendingRoulettes', 'overdrive', 'combo',
  'fence', 'manualAim', 'hero', 'wave', 'waveTime', 'director', 'kills', 'eliteKills',
  'bossKills', 'xp', 'level', 'nextDraftXp', 'draftLevel', 'slots', 'enemies', 'projectiles',
  'hazards', 'clouds', 'effects', 'events', 'draft', 'profileSnapshot', 'settlement',
  'stats', 'initialized', 'endless', 'systems',
]);
const DIRECTOR_KNOWN_KEYS = new Set(['nextWave', 'queue', 'done']);
const FENCE_KNOWN_KEYS = new Set([
  'hp', 'maxHp', 'flatDr', 'pctDr', 'immunityHits', 'maxImmunityHits',
  'skillCooldowns', 'shieldTimer', 'flashTimer', 'waveHitTaken',
]);
const STAT_KNOWN_KEYS = new Set(['damage', 'fenceDamage', 'crits', 'instakills', 'teleports']);
const UNIT_KNOWN_KEYS = new Set(['id', 'kind', 'type', 'rank', 'upgrades', 'cooldown', 'kills', 'targeting']);
const ENEMY_KNOWN_KEYS = new Set([
  'id', 'kind', 'x', 'y', 'hp', 'maxHp', 'speed', 'radius', 'damage', 'attackInterval',
  'attackCooldown', 'xp', 'armor', 'driftPhase', 'driftVelocity', 'statuses', 'attacking', 'dead',
]);
const STATUS_KNOWN_KEYS = new Set(['type', 'power', 'remaining', 'sourceId', 'stacks', 'tickTimer']);
const PROJECTILE_KNOWN_KEYS = new Set([
  'id', 'sourceId', 'targetId', 'x', 'y', 'speed', 'damage', 'crit', 'tags',
  'splash', 'chain', 'chainRange', 'pierce', 'visited', 'life',
]);
const SETTLEMENT_KNOWN_KEYS = new Set(['runId', 'currency', 'difficulty', 'result', 'time', 'kills', 'wave']);

function fail(reason) {
  return { ok: false, reason };
}

function pass(value) {
  return { ok: true, value };
}

function isPlain(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isInt(value, min, max) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isNum(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isBool(value) {
  return value === true || value === false;
}

function isId(value, max = 96) {
  return typeof value === 'string' && value.length >= 1 && value.length <= max && ID_RE.test(value);
}

function isSafeKey(key) {
  return typeof key === 'string'
    && key.length >= 1
    && key.length <= 64
    && key !== '__proto__'
    && key !== 'prototype'
    && key !== 'constructor'
    && !key.includes('\0');
}

function isDifficulty(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DIFFICULTIES, value);
}

function canonicalSpeed(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (VALID_SPEEDS.has(value)) return value;
  if (Math.abs(value - 1.5) < 1e-9) return 1.5;
  return null;
}

function sanitizeRenderer(value) {
  return value === 'canvas2d' ? 'canvas2d' : 'webgl2';
}

function clampDust(value, max) {
  if (value <= max) return value;
  const slack = Math.max(1e-4, Math.abs(max) * 1e-6);
  return value <= max + slack ? max : null;
}

function noteUid(id, mark) {
  if (typeof id !== 'string') return;
  const match = UID_RE.exec(id);
  if (!match) return;
  const n = Number(match[1]);
  if (n > mark.high) mark.high = n;
}

function claimId(id, ids) {
  if (ids.has(id)) return false;
  ids.add(id);
  return true;
}

function sanitizeJson(value, seen = new WeakSet(), depth = 0) {
  if (value === null) return pass(null);
  const type = typeof value;
  if (type === 'number') {
    if (!Number.isFinite(value) || Math.abs(value) > MAX_ABS_NUMBER) return fail('invalid_bounds');
    return pass(value);
  }
  if (type === 'boolean') return pass(value);
  if (type === 'string') {
    if (value.length > MAX_STRING || value.includes('\0')) return fail('invalid_bounds');
    return pass(value);
  }
  if (type !== 'object') return fail('invalid_run');
  if (seen.has(value)) return fail('invalid_run');
  if (depth > MAX_DEPTH) return fail('invalid_bounds');
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (value.length > MAX_ARRAY) return fail('invalid_bounds');
      const out = [];
      for (const item of value) {
        const next = sanitizeJson(item, seen, depth + 1);
        if (!next.ok) return next;
        out.push(next.value);
      }
      return pass(out);
    }
    if (!isPlain(value)) return fail('invalid_run');
    const keys = Object.keys(value);
    if (keys.length > MAX_OBJECT_KEYS) return fail('invalid_bounds');
    const out = {};
    for (const key of keys) {
      if (!isSafeKey(key)) return fail('invalid_run');
      const next = sanitizeJson(value[key], seen, depth + 1);
      if (!next.ok) return next;
      out[key] = next.value;
    }
    return pass(out);
  } finally {
    seen.delete(value);
  }
}

function copyExtensions(source, target, known) {
  const keys = Object.keys(source);
  if (keys.length > MAX_OBJECT_KEYS) return fail('invalid_bounds');
  for (const key of keys) {
    if (known.has(key)) continue;
    if (!isSafeKey(key)) return fail('invalid_run');
    const next = sanitizeJson(source[key]);
    if (!next.ok) return next;
    target[key] = next.value;
  }
  return pass(target);
}

// =============================================================================
// Profile Migration (v1 / v2 / v3 -> v4) & Validation
// =============================================================================
export function migrateProfile(raw) {
  if (!isPlain(raw)) return null;

  if (raw.version === CONTRACT_VERSION) {
    const lang = raw.language === 'zh' || raw.settings?.language === 'zh' ? 'zh' : 'en';
    const base = createDefaultProfile(lang);
    const out = {
      ...base,
      ...raw,
      version: CONTRACT_VERSION,
      language: lang,
    };
    if (isPlain(raw.currencies)) {
      out.currencies = { ...base.currencies, ...raw.currencies };
    }
    if (typeof raw.currency === 'number' && Number.isFinite(raw.currency) && !isPlain(raw.currencies)) {
      out.currencies.coins = raw.currency;
    }
    out.currency = out.currencies.coins;
    out.muted = typeof raw.muted === 'boolean'
      ? raw.muted
      : (isPlain(raw.settings) && typeof raw.settings.sound === 'boolean' ? !raw.settings.sound : false);
    const sp = canonicalSpeed(raw.speed);
    out.speed = sp ?? 1;
    out.settings = {
      ...base.settings,
      ...(isPlain(raw.settings) ? raw.settings : {}),
      language: lang,
      sound: !out.muted,
      renderer: sanitizeRenderer(raw.settings?.renderer),
    };
    return out;
  }

  if (raw.version !== 1 && raw.version !== 2 && raw.version !== 3) {
    return null;
  }

  // Reject obviously corrupt legacy currency/settings before migrating.
  if (raw.currency !== undefined && (typeof raw.currency !== 'number' || !Number.isFinite(raw.currency) || raw.currency < 0 || raw.currency > MAX_CURRENCY)) {
    return null;
  }
  if (raw.settings !== undefined && !isPlain(raw.settings)) return null;
  if (raw.settings?.language !== undefined && raw.settings.language !== 'en' && raw.settings.language !== 'zh') {
    return null;
  }
  if (raw.settings?.difficulty !== undefined && !isDifficulty(raw.settings.difficulty)) {
    return null;
  }

  const lang = raw.settings?.language === 'zh' || raw.language === 'zh' ? 'zh' : 'en';
  const migrated = createDefaultProfile(lang);

  // Preserve coins (carry over exact legacy balance; if legacy had 0, keep 0 instead of inflating).
  const legacyCoins = typeof raw.currency === 'number' && Number.isFinite(raw.currency)
    ? clamp(Math.floor(raw.currency), 0, MAX_CURRENCY)
    : 0;
  migrated.currencies.coins = legacyCoins;
  migrated.currency = legacyCoins;

  // Preserve language, muted, speed, reducedMotion, difficulty.
  migrated.language = lang;
  migrated.muted = raw.muted === true || raw.settings?.sound === false;
  migrated.speed = canonicalSpeed(raw.speed) ?? 1;
  migrated.starterClaimed = raw.starterClaimed === true;
  migrated.hintDismissed = raw.hintDismissed === true;
  migrated.settings.language = lang;
  migrated.settings.sound = !migrated.muted;
  migrated.settings.reducedMotion = raw.settings?.reducedMotion === true;
  migrated.settings.difficulty = isDifficulty(raw.settings?.difficulty) ? raw.settings.difficulty : 'normal';
  migrated.settings.renderer = sanitizeRenderer(raw.settings?.renderer);

  // Preserve campaign progress & stars from v1/v2/v3 `expeditions`.
  let highestCleared = 0;
  if (isPlain(raw.expeditions)) {
    for (const [key, rec] of Object.entries(raw.expeditions)) {
      const match = /^(?:stage_)?([1-9][0-9]*)$/.exec(key);
      if (!match || !isPlain(rec)) continue;
      const num = Number(match[1]);
      if (num > TOTAL_STAGES) continue;
      const cleared = Number.isSafeInteger(rec.clears) && rec.clears > 0;
      const stars = isInt(rec.stars, 1, 3) ? rec.stars : 0;
      if (cleared || stars > 0) {
        const id = 'stage_' + num;
        highestCleared = Math.max(highestCleared, num);
        migrated.campaign.firstCleared[id] = true;
        if (stars > 0) migrated.campaign.stars[id] = Math.max(migrated.campaign.stars[id] || 0, stars);
      }
    }
  }
  migrated.campaign.highestCleared = highestCleared;
  migrated.campaign.selectedStage = clamp(highestCleared + 1, 1, TOTAL_STAGES);
  migrated.settings.expedition = `stage_${migrated.campaign.selectedStage}`;

  // Convert legacy permanent ranks into fair v4 materials & Commander EXP.
  if (isPlain(raw.permanent)) {
    let totalLegacyRanks = 0;
    for (const key of ['damage', 'haste', 'vitality', 'economy']) {
      const v = raw.permanent[key];
      if (typeof v === 'number' && Number.isInteger(v) && v > 0) {
        totalLegacyRanks += Math.min(v, 50);
      }
    }
    if (totalLegacyRanks > 0) {
      migrated.currencies.blueprints += totalLegacyRanks * 3;
      migrated.currencies.manuals += totalLegacyRanks * 3;
      migrated.currencies.wallMats += totalLegacyRanks * 3;
      addCommanderExp(migrated, totalLegacyRanks * 60);
    }
  }

  // Preserve settledRuns & best records.
  if (Array.isArray(raw.settledRuns)) {
    migrated.settledRuns = raw.settledRuns
      .filter((id) => isId(id, 96))
      .slice(-PAID_HISTORY_LIMIT);
  }
  if (isPlain(raw.best)) {
    const cleanBest = sanitizeJson(raw.best);
    if (cleanBest.ok) migrated.best = cleanBest.value;
  }

  migrated.version = CONTRACT_VERSION;
  return migrated;
}

function validateGearItem(item, seenIds) {
  if (!isPlain(item)) return fail('invalid_profile');
  if (!isId(item.id, 64) || seenIds.has(item.id)) return fail('invalid_profile');
  if (!GEAR_SLOT_SET.has(item.slot)) return fail('invalid_enum');
  if (item.tier !== undefined && !isInt(item.tier, 1, 20)) return fail('invalid_bounds');
  if (!RARITY_SET.has(item.rarity)) return fail('invalid_enum');
  const fallback = getGearBaseStats(item.slot, 1, item.rarity);
  const isLegacyTiered = typeof item.tier === 'number' && item.tier > 1;
  const baseAtk = (item.baseAtk === undefined || isLegacyTiered) ? fallback.baseAtk : item.baseAtk;
  const baseHp = (item.baseHp === undefined || isLegacyTiered) ? fallback.baseHp : item.baseHp;
  if (!isNum(baseAtk, 0, GEAR_FLAT_LIMIT) || !isNum(baseHp, 0, GEAR_FLAT_LIMIT)) return fail('invalid_bounds');
  if (item.setId != null && !GEAR_SET_IDS.includes(item.setId)) return fail('invalid_enum');
  if (!validImprintedPart(item)) return fail('invalid_profile');
  const locked = item.locked === undefined ? false : item.locked;
  if (!isBool(locked)) return fail('invalid_profile');

  const subAffixes = [];
  if (item.subAffixes !== undefined) {
    if (!Array.isArray(item.subAffixes) || item.subAffixes.length > 6) return fail('invalid_profile');
    for (const sub of item.subAffixes) {
      if (!isPlain(sub) || !isId(sub.id, 64) || !isId(sub.stat, 64)) return fail('invalid_profile');
      if (!gearAffixSpec(sub)) return fail('invalid_bounds');
      subAffixes.push({ id: sub.id, stat: sub.stat, value: sub.value });
    }
  }
  seenIds.add(item.id);
  return pass({
    id: item.id,
    slot: item.slot,
    tier: 1,
    rarity: item.rarity,
    baseAtk,
    baseHp,
    subAffixes,
    ...(item.setId === undefined ? {} : { setId: item.setId }),
    ...(item.imprint === undefined ? {} : { imprint: { ...item.imprint } }),
    locked,
  });
}

function validateGemItem(gem, seenIds) {
  if (!isPlain(gem)) return fail('invalid_profile');
  if (!isId(gem.id, 64) || seenIds.has(gem.id)) return fail('invalid_profile');
  if (!GEAR_SLOT_SET.has(gem.slot)) return fail('invalid_enum');
  if (!RARITY_SET.has(gem.rarity)) return fail('invalid_enum');
  const spec = typeof gem.affixId === 'string' && Object.hasOwn(GEM_AFFIXES, gem.affixId) ? GEM_AFFIXES[gem.affixId] : null;
  if (!spec || !spec.eligibleSlots.includes(gem.slot)) return fail('invalid_enum');
  const canonicalBucket = getGemBucketForAffix(gem.affixId);
  if (gem.bucket !== undefined && !GEM_BUCKET_ORDER.includes(gem.bucket)) return fail('invalid_enum');
  const canonicalVal = getGemAffixValue(gem.affixId, gem.rarity);
  if (canonicalVal === null) return fail('invalid_enum');
  const locked = gem.locked === undefined ? false : gem.locked;
  if (!isBool(locked)) return fail('invalid_profile');
  let pendingWash;
  if (gem.pendingWash != null) {
    const candidate = gem.pendingWash.affixId;
    if (!isPlain(gem.pendingWash) || typeof candidate !== 'string'
      || candidate === gem.affixId || !Object.hasOwn(GEM_AFFIXES, candidate)
      || !['epic', 'legendary', 'mythic', 'supreme'].includes(gem.rarity)
      || getGemBucketForAffix(candidate) !== canonicalBucket) return fail('invalid_profile');
    const value = getGemAffixValue(candidate, gem.rarity);
    if (value === null) return fail('invalid_profile');
    pendingWash = { affixId: candidate, value };
  }
  seenIds.add(gem.id);
  return pass({
    id: gem.id,
    bucket: canonicalBucket,
    slot: gem.slot,
    rarity: gem.rarity,
    affixId: gem.affixId,
    value: canonicalVal,
    locked,
    ...(pendingWash ? { pendingWash } : {}),
  });
}

// Before V14 both forms appeared in saves. Normalize only plain numeric
// stage IDs. Validate every value before merging, including the losing one.
function stageRecordKey(key) {
  return /^[1-9][0-9]*$/.test(key) && Number(key) <= TOTAL_STAGES ? 'stage_' + key : key;
}

export function validateProfile(raw) {
  if (!isPlain(raw)) return fail('invalid_profile');

  let profile = raw;
  if (profile.version === 1 || profile.version === 2 || profile.version === 3) {
    profile = migrateProfile(profile);
    if (!profile) return fail('invalid_profile');
  } else if (profile.version !== CONTRACT_VERSION) {
    return fail('invalid_version');
  }

  // Commander
  if (!isPlain(profile.commander)) return fail('invalid_profile');
  if (!isInt(profile.commander.level, 1, COMMANDER_MAX_LEVEL)) return fail('invalid_bounds');
  if (!isNum(profile.commander.exp, 0, MAX_STAT)) return fail('invalid_bounds');
  const commander = { level: profile.commander.level, exp: Math.floor(profile.commander.exp) };

  // Currencies
  if (!isPlain(profile.currencies)) return fail('invalid_profile');
  const currencies = {};
  for (const key of CURRENCIES) {
    const val = profile.currencies[key] === undefined ? 0 : profile.currencies[key];
    if (typeof val !== 'number' || !Number.isFinite(val)) return fail('invalid_profile');
    if (!isNum(val, 0, MAX_CURRENCY)) return fail('invalid_bounds');
    currencies[key] = val;
  }
  if (profile.currency !== undefined) {
    if (typeof profile.currency !== 'number' || !Number.isFinite(profile.currency)) return fail('invalid_profile');
    if (!isNum(profile.currency, 0, MAX_CURRENCY)) return fail('invalid_bounds');
  }

  // Gear
  if (!isPlain(profile.gear)) return fail('invalid_profile');
  if (!isPlain(profile.gear.slotLevels) || !isPlain(profile.gear.equipped) || !Array.isArray(profile.gear.bag)) {
    return fail('invalid_profile');
  }
  if (profile.gear.bag.length > MAX_EQUIPMENT) return fail('invalid_bounds');
  const slotLevels = {};
  for (const slot of GEAR_SLOTS) {
    const lv = profile.gear.slotLevels[slot] === undefined ? 0 : profile.gear.slotLevels[slot];
    if (!isInt(lv, 0, GEAR_SLOT_MAX_LEVEL)) return fail('invalid_bounds');
    slotLevels[slot] = lv;
  }
  const gearBag = [];
  const gearById = new Map();
  const seenGearIds = new Set();
  for (const rawItem of profile.gear.bag) {
    const res = validateGearItem(rawItem, seenGearIds);
    if (!res.ok) return res;
    gearBag.push(res.value);
    gearById.set(res.value.id, res.value);
  }
  const equipped = {};
  const usedGear = new Set();
  for (const slot of GEAR_SLOTS) {
    const id = profile.gear.equipped[slot] ?? null;
    if (id === null) {
      equipped[slot] = null;
      continue;
    }
    if (typeof id !== 'string' || !gearById.has(id) || usedGear.has(id)) return fail('invalid_profile');
    if (gearById.get(id).slot !== slot) return fail('invalid_profile');
    usedGear.add(id);
    equipped[slot] = id;
  }
  const nextGearId = isInt(profile.gear.nextGearId, 1, MAX_NEXT_ID)
    ? profile.gear.nextGearId
    : gearBag.length + 1;

  // Legacy sockets plus the current 18-socket pages. Older rows are normalized at import.
  if (!isPlain(profile.gems)) return fail('invalid_profile');
  if (!isPlain(profile.gems.sockets) || !Array.isArray(profile.gems.bag)) return fail('invalid_profile');
  if (profile.gems.bag.length > MAX_GEMS) return fail('invalid_bounds');
  const gemBag = [];
  const gemById = new Map();
  const seenGemIds = new Set();
  for (const rawGem of profile.gems.bag) {
    const res = validateGemItem(rawGem, seenGemIds);
    if (!res.ok) return res;
    gemBag.push(res.value);
    gemById.set(res.value.id, res.value);
  }
  const sockets = {};
  const usedGems = new Set();
  for (const slot of GEAR_SLOTS) {
    const arr = profile.gems.sockets[slot];
    if (!Array.isArray(arr) || arr.length !== GEM_SOCKETS_PER_SLOT) return fail('invalid_profile');
    const seenAffixes = new Set();
    const cleanSockets = [];
    for (const id of arr) {
      if (id === null) {
        cleanSockets.push(null);
        continue;
      }
      if (typeof id !== 'string' || !gemById.has(id) || usedGems.has(id)) return fail('invalid_profile');
      const g = gemById.get(id);
      if (g.slot !== slot) return fail('invalid_profile');
      if (seenAffixes.has(g.affixId)) return fail('invalid_profile');
      seenAffixes.add(g.affixId);
      usedGems.add(id);
      cleanSockets.push(id);
    }
    sockets[slot] = cleanSockets;
  }

  let gemPages = null;
  if (profile.gems.pages !== undefined) {
    if (!Array.isArray(profile.gems.pages) || profile.gems.pages.length < 1 || profile.gems.pages.length > GEM_IMPORT_PAGE_LIMIT) {
      return fail('invalid_profile');
    }
    gemPages = [];
    for (let p = 0; p < profile.gems.pages.length; p += 1) {
      const rawPg = profile.gems.pages[p];
      if (!isPlain(rawPg) || !isPlain(rawPg.sockets)) return fail('invalid_profile');
      const pgId = typeof rawPg.id === 'string' && rawPg.id.length >= 1 && rawPg.id.length <= 32
        ? rawPg.id
        : `page_${p + 1}`;
      const pgName = typeof rawPg.name === 'string' && rawPg.name.length <= 48 ? rawPg.name : '';
      const cleanPgSockets = {};
      const usedOnPage = new Set();
      for (const bucket of GEM_BUCKET_ORDER) {
        const cap = GEM_BUCKET_INFO[bucket].cap;
        const arr = rawPg.sockets[bucket];
        if (!Array.isArray(arr) || arr.length < 1 || arr.length > 9) return fail('invalid_profile');
        const cleanArr = [];
        for (const id of arr) {
          if (id === null) {
            if (cleanArr.length < cap) cleanArr.push(null);
            continue;
          }
          if (typeof id !== 'string' || !gemById.has(id) || usedOnPage.has(id)) return fail('invalid_profile');
          const g = gemById.get(id);
          if (g.bucket !== bucket) return fail('invalid_profile');
          usedOnPage.add(id);
          if (cleanArr.length < cap) cleanArr.push(id);
        }
        while (cleanArr.length < cap) cleanArr.push(null);
        cleanPgSockets[bucket] = cleanArr.slice(0, cap);
      }
      gemPages.push({ id: pgId, name: pgName, sockets: cleanPgSockets });
    }
    while (gemPages.length < GEM_PAGE_COUNT) {
      const idx = gemPages.length;
      gemPages.push({ id: `page_${idx + 1}`, name: '', sockets: createEmptyGemPageSockets() });
    }
  } else {
    // Migrate legacy v4 profile without gem pages: copy legacy socketed gems onto Page 1
    gemPages = createDefaultGemPages();
    const migratedIds = new Set();
    for (const slot of GEAR_SLOTS) {
      for (const id of sockets[slot]) {
        if (!id || migratedIds.has(id)) continue;
        const g = gemById.get(id);
        if (!g) continue;
        const arr = gemPages[0].sockets[g.bucket];
        const emptyIdx = arr.indexOf(null);
        if (emptyIdx !== -1) {
          arr[emptyIdx] = id;
          migratedIds.add(id);
        }
      }
    }
  }
  const activePageIndex = isInt(profile.gems.activePageIndex, 0, gemPages.length - 1)
    ? profile.gems.activePageIndex
    : 0;

  const nextGemId = isInt(profile.gems.nextGemId, 1, MAX_NEXT_ID)
    ? profile.gems.nextGemId
    : gemBag.length + 1;

  // Skills
  if (!isPlain(profile.skills)) return fail('invalid_profile');
  const skills = {};
  for (const id of SKILL_IDS) {
    const lv = profile.skills[id] === undefined ? 1 : profile.skills[id];
    if (!isInt(lv, 1, getSkillMaxMetaLevel(id))) return fail('invalid_bounds');
    skills[id] = lv;
  }

  // Bastion
  if (!isPlain(profile.bastion)) return fail('invalid_profile');
  if (!isInt(profile.bastion.level, 1, BASTION_MAX_LEVEL)) return fail('invalid_bounds');
  const bastion = { level: profile.bastion.level };

  // Campaign and optional doctrine records. Older v4 profiles have no doctrines.
  if (!isPlain(profile.campaign)) return fail('invalid_profile');
  if (!isInt(profile.campaign.highestCleared, 0, TOTAL_STAGES)) return fail('invalid_bounds');
  if (!isInt(profile.campaign.selectedStage, 1, TOTAL_STAGES)) return fail('invalid_bounds');
  const doctrines = readDoctrines(profile.doctrines, profile.campaign.highestCleared, gearById);
  const blueprints = readBlueprints(profile.blueprints, profile.campaign.highestCleared);
  if (!doctrines || !blueprints) return fail('invalid_profile');
  let marked = 0;
  for (const item of gearBag) {
    if (!item.imprint) continue;
    if (++marked > IMPRINT_LIMIT || !validImprintedPart(item, profile)) return fail('invalid_profile');
  }
  const rematches = readRematches(profile);
  if (!rematches) return fail('invalid_profile');
  const frontierMedals = profile.campaign.frontierMedals === undefined ? [] : profile.campaign.frontierMedals;
  if (!Array.isArray(frontierMedals) || frontierMedals.length > TOTAL_STAGES - FRONTIER_START + 1
    || new Set(frontierMedals).size !== frontierMedals.length
    || frontierMedals.some((s) => !isInt(s, FRONTIER_START, profile.campaign.highestCleared))) return fail('invalid_profile');
  const frontierTrials = profile.campaign.frontierTrials === undefined ? [] : profile.campaign.frontierTrials;
  if (!Array.isArray(frontierTrials) || frontierTrials.length > TOTAL_STAGES - FRONTIER_START + 1
    || new Set(frontierTrials).size !== frontierTrials.length
    || frontierTrials.some((s) => !isFrontierTrialUnlocked(profile, s))) return fail('invalid_profile');
  const rawFeats = profile.campaign.frontierFeats;
  const frontierFeats = {};
  if (rawFeats !== undefined) {
    if (!isPlain(rawFeats) || Object.keys(rawFeats).length > frontierTrials.length) return fail('invalid_profile');
    for (const [key, mask] of Object.entries(rawFeats)) {
      const stage = Number(key);
      if (String(stage) !== key || !frontierTrials.includes(stage) || !isInt(mask, 1, 3)) {
        return fail('invalid_profile');
      }
      frontierFeats[key] = mask;
    }
  }
  const stars = {};
  if (isPlain(profile.campaign.stars)) {
    const keys = Object.keys(profile.campaign.stars);
    if (keys.length > MAX_OBJECT_KEYS) return fail('invalid_bounds');
    for (const k of keys) {
      if (!isSafeKey(k)) return fail('invalid_profile');
      const v = profile.campaign.stars[k];
      if (!isInt(v, 0, 3)) return fail('invalid_bounds');
      const key = stageRecordKey(k);
      stars[key] = Math.max(Object.hasOwn(stars, key) ? stars[key] : 0, v);
    }
  } else if (profile.campaign.stars !== undefined) {
    return fail('invalid_profile');
  }
  const validateBoolMap = (obj, stageKeys = false) => {
    if (obj === undefined) return pass({});
    if (!isPlain(obj)) return fail('invalid_profile');
    const keys = Object.keys(obj);
    if (keys.length > MAX_OBJECT_KEYS) return fail('invalid_bounds');
    const out = {};
    for (const k of keys) {
      if (!isSafeKey(k) || !isBool(obj[k])) return fail('invalid_profile');
      const key = stageKeys ? stageRecordKey(k) : k;
      out[key] = out[key] === true || obj[k];
    }
    return pass(out);
  };
  const firstCleared = validateBoolMap(profile.campaign.firstCleared, true);
  if (!firstCleared.ok) return firstCleared;
  const claimedChapterChests = validateBoolMap(profile.campaign.claimedChapterChests);
  if (!claimedChapterChests.ok) return claimedChapterChests;
  const claimedStageKeys = validateBoolMap(profile.campaign.claimedStageKeys);
  if (!claimedStageKeys.ok) return claimedStageKeys;

  // Patrol
  const rawPatrol = isPlain(profile.patrol) ? profile.patrol : { lastClaimMs: 0, sweepsToday: 0, lastSweepDay: '1970-01-01' };
  if (!isNum(rawPatrol.lastClaimMs ?? 0, 0, MAX_ABS_NUMBER)) return fail('invalid_bounds');
  if (!isInt(rawPatrol.sweepsToday ?? 0, 0, 1000)) return fail('invalid_bounds');
  const lastSweepDay = typeof rawPatrol.lastSweepDay === 'string' && rawPatrol.lastSweepDay.length <= 32
    ? rawPatrol.lastSweepDay
    : '1970-01-01';
  const carry = readPatrolCarry(rawPatrol.carry);
  if (!carry) return fail('invalid_bounds');
  const patrol = {
    ...(Object.keys(carry).length ? { carry } : {}),
    lastClaimMs: rawPatrol.lastClaimMs ?? 0,
    sweepsToday: rawPatrol.sweepsToday ?? 0,
    lastSweepDay,
  };

  // Crate pity, open counter, claimed missions & RNG
  const rawPity = isPlain(profile.cratePity) ? profile.cratePity : {};
  const cratePity = {
    ordinary: isInt(rawPity.ordinary, 0, 1000) ? rawPity.ordinary : 0,
    radiant: isInt(rawPity.radiant, 0, 1000) ? rawPity.radiant : 0,
    radiantMythic: isInt(rawPity.radiantMythic, 0, 1000) ? rawPity.radiantMythic : 0,
  };
  const totalCratesOpened = profile.totalCratesOpened === undefined ? 0 : profile.totalCratesOpened;
  if (!isInt(totalCratesOpened, 0, MAX_TICK)) return fail('invalid_bounds');
  const claimedMissions = validateBoolMap(profile.claimedMissions);
  if (!claimedMissions.ok) return claimedMissions;
  if (profile.unlimitedDiamonds !== undefined && !isBool(profile.unlimitedDiamonds)) {
    return fail('invalid_profile');
  }
  if (profile.accountCode !== undefined && (typeof profile.accountCode !== 'string' || profile.accountCode.length > 32)) {
    return fail('invalid_profile');
  }
  const metaRng = isInt(profile.metaRng, 1, UINT32) ? profile.metaRng : 133791;

  // Preferences & stats
  if (profile.settings !== undefined && !isPlain(profile.settings)) {
    return fail('invalid_profile');
  }
  const rawSettings = profile.settings ?? {};
  if (Object.hasOwn(rawSettings,'autoSupply') && !isBool(rawSettings.autoSupply))return fail('invalid_profile');
  if (profile.language !== undefined && profile.language !== 'en' && profile.language !== 'zh') {
    return fail('invalid_enum');
  }
  if (rawSettings.language !== undefined && rawSettings.language !== 'en' && rawSettings.language !== 'zh') {
    return fail('invalid_enum');
  }
  const language = rawSettings.language ?? profile.language ?? 'en';
  const muted = profile.muted === undefined
    ? (rawSettings.sound === false)
    : profile.muted;
  if (!isBool(muted)) return fail('invalid_profile');
  const speed = canonicalSpeed(profile.speed === undefined ? 1 : profile.speed);
  if (speed === null) return fail('invalid_enum');
  const starterClaimed = profile.starterClaimed === undefined ? false : profile.starterClaimed;
  if (!isBool(starterClaimed)) return fail('invalid_profile');
  const hintDismissed = profile.hintDismissed === undefined ? false : profile.hintDismissed;
  if (!isBool(hintDismissed)) return fail('invalid_profile');
  const totalRuns = profile.totalRuns === undefined ? 0 : profile.totalRuns;
  const totalKills = profile.totalKills === undefined ? 0 : profile.totalKills;
  if (!isInt(totalRuns, 0, MAX_TICK) || !isInt(totalKills, 0, MAX_STAT)) return fail('invalid_bounds');

  // Settled runs & ledger & best
  for (const ids of [profile.settledRuns, profile.settledArchive]) {
    if (Array.isArray(ids) && ids.length > PAID_HISTORY_LIMIT) return fail('invalid_bounds');
  }
  const ledger = profile.settlementLedger === undefined ? pass({}) : sanitizeJson(profile.settlementLedger);
  if (!ledger.ok || !isPlain(ledger.value)) return fail(ledger.reason === 'invalid_bounds' ? 'invalid_bounds' : 'invalid_profile');
  // A stale receipt can be copied back onto a live run after a reload.
  // Keep the permanent paid ID when discarding corrupt optional details.
  // Without matching payment history, reject the ambiguous record instead.
  for (const [id, receipt] of Object.entries(ledger.value)) {
    if (validHistoryReceipt(id, receipt)) continue;
    if (!hasPaidId(profile, id)) return fail('invalid_profile');
    delete ledger.value[id];
  }
  const history = paidHistory(profile, Object.keys(ledger.value));
  if (!history) return fail('invalid_profile');
  const best = profile.best === undefined ? pass({}) : sanitizeJson(profile.best);
  if (!best.ok || !isPlain(best.value)) return fail(best.reason === 'invalid_bounds' ? 'invalid_bounds' : 'invalid_profile');

  // Settings (synced with language/muted/selectedStage)
  const difficulty = rawSettings.difficulty === undefined ? 'normal' : rawSettings.difficulty;
  if (!isDifficulty(difficulty)) return fail('invalid_enum');
  const reducedMotion = rawSettings.reducedMotion === undefined ? false : rawSettings.reducedMotion;
  if (!isBool(reducedMotion)) return fail('invalid_profile');
  const expedition = typeof rawSettings.expedition === 'string' && /^stage_\d+$/.test(rawSettings.expedition)
    ? rawSettings.expedition
    : `stage_${profile.campaign.selectedStage}`;
  const renderer = sanitizeRenderer(rawSettings.renderer);
  const settings = {
    language,
    sound: !muted,
    reducedMotion,
    difficulty,
    expedition,
    renderer,
  };
  if (autoSupplyOn(profile)) settings.autoSupply=true;
  const settingsExtra = copyExtensions(rawSettings, settings, SETTINGS_KNOWN_KEYS);
  if (!settingsExtra.ok) return fail(settingsExtra.reason === 'invalid_bounds' ? 'invalid_bounds' : 'invalid_profile');

  const value = {
    version: CONTRACT_VERSION,
    currency: currencies.coins,
    commander,
    currencies,
    gear: {
      slotLevels,
      equipped,
      bag: gearBag,
      nextGearId,
    },
    gems: {
      sockets,
      pages: gemPages,
      activePageIndex,
      bag: gemBag,
      nextGemId,
    },
    skills,
    bastion,
    doctrines,
    blueprints,
    campaign: {
      highestCleared: profile.campaign.highestCleared,
      selectedStage: profile.campaign.selectedStage,
      ...(Object.keys(rematches).length ? { rematches } : {}),
      frontierMedals: frontierMedals.slice(),
      frontierTrials: frontierTrials.slice(),
      frontierFeats,
      stars,
      firstCleared: firstCleared.value,
      claimedChapterChests: claimedChapterChests.value,
      claimedStageKeys: claimedStageKeys.value,
    },
    patrol,
    cratePity,
    totalCratesOpened,
    claimedMissions: claimedMissions.value,
    ...(profile.unlimitedDiamonds !== undefined ? { unlimitedDiamonds: profile.unlimitedDiamonds } : {}),
    ...(profile.accountCode !== undefined ? { accountCode: profile.accountCode } : {}),
    metaRng,
    starterClaimed,
    language,
    muted,
    speed,
    hintDismissed,
    totalRuns,
    totalKills,
    ...history,
    settlementLedger: ledger.value,
    best: best.value,
    settings,
  };

  const extra = copyExtensions(profile, value, PROFILE_KNOWN_KEYS);
  if (!extra.ok) return fail(extra.reason === 'invalid_bounds' ? 'invalid_bounds' : 'invalid_profile');
  return pass(value);
}

// =============================================================================
// Run State Validation (Contract v4)
// =============================================================================
function validateUpgrades(upgrades) {
  if (!isPlain(upgrades)) return fail('invalid_run');
  const keys = Object.keys(upgrades);
  if (keys.length > MAX_UPGRADES) return fail('invalid_bounds');
  const out = {};
  for (const key of keys) {
    if (!isSafeKey(key)) return fail('invalid_run');
    const next = sanitizeJson(upgrades[key]);
    if (!next.ok) return next;
    out[key] = next.value;
  }
  return pass(out);
}

function validateUnit(unit, ids, mark) {
  if (!isPlain(unit)) return fail('invalid_run');
  if (!isId(unit.id, 64) || !claimId(unit.id, ids)) return fail('invalid_run');
  noteUid(unit.id, mark);
  const { kind, type, rank } = unit;
  if (kind === 'hero') {
    if (type !== 'hero' || rank !== 1) return fail('invalid_hero');
  } else if (kind === 'tower') {
    if (!BASE_TYPE_SET.has(type)) return fail('invalid_enum');
    if (!isInt(rank, 1, 4)) return fail('invalid_bounds');
  } else {
    return fail('invalid_enum');
  }
  if (!TARGET_MODES.includes(unit.targeting)) return fail('invalid_run');
  const upgrades = validateUpgrades(unit.upgrades);
  if (!upgrades.ok) return upgrades;
  if (!isNum(unit.cooldown, 0, 600)) return fail('invalid_bounds');
  if (!isInt(unit.kills, 0, MAX_UNIT_KILLS)) return fail('invalid_bounds');
  const value = {
    id: unit.id,
    kind,
    type,
    rank,
    upgrades: upgrades.value,
    cooldown: unit.cooldown,
    kills: unit.kills,
    targeting: unit.targeting,
  };
  const extra = copyExtensions(unit, value, UNIT_KNOWN_KEYS);
  if (!extra.ok) return extra;
  return pass(value);
}

function validateStatus(status) {
  if (!isPlain(status)) return fail('invalid_run');
  if (!STATUS_TYPE_SET.has(status.type)) return fail('invalid_enum');
  if (typeof status.power !== 'number' || !Number.isFinite(status.power)) return fail('invalid_run');
  if (!isNum(status.power, 0, MAX_DAMAGE)) return fail('invalid_bounds');
  if (!isNum(status.remaining, 0, 3600)) return fail('invalid_bounds');
  if (!isId(status.sourceId, 64)) return fail('invalid_run');
  const value = {
    type: status.type,
    power: status.power,
    remaining: status.remaining,
    sourceId: status.sourceId,
  };
  if (status.stacks !== undefined) {
    if (!isInt(status.stacks, 0, 1000)) return fail('invalid_bounds');
    value.stacks = status.stacks;
  }
  if (status.tickTimer !== undefined) {
    if (!isNum(status.tickTimer, 0, 3600)) return fail('invalid_bounds');
    value.tickTimer = status.tickTimer;
  }
  // Legacy DoTs do not carry individual cursors. Accept missing cursors,
  // but never resume with more than one unpaid half-second per source.
  if ((status.type === 'burn' || status.type === 'frostbite') && status.dpsElapsed !== undefined
    && !isNum(status.dpsElapsed, 0, STATUS_LIMITS.dotTick)) return fail('invalid_bounds');
  if (status.type === 'burn') {
    if (status.dpsRemaining !== undefined && !isNum(status.dpsRemaining, 0, STATUS_LIMITS.maxDuration)) return fail('invalid_bounds');
    if (status.pctSources != null) {
      if (!isPlain(status.pctSources)) return fail('invalid_run');
      for (const src of Object.values(status.pctSources)) {
        if (!isPlain(src)) return fail('invalid_run');
        if (src.tickTimer !== undefined && !isNum(src.tickTimer, 0, STATUS_LIMITS.dotTick)) return fail('invalid_bounds');
      }
    }
  }
  const extra = copyExtensions(status, value, STATUS_KNOWN_KEYS);
  if (!extra.ok) return extra;
  return pass(value);
}

function validateEnemy(enemy, ids, mark) {
  if (!isPlain(enemy)) return fail('invalid_run');
  if (!isId(enemy.id, 64) || !claimId(enemy.id, ids)) return fail('invalid_run');
  noteUid(enemy.id, mark);
  if (!ENEMY_KIND_SET.has(enemy.kind)) return fail('invalid_enum');
  if (!isNum(enemy.x, ARENA.enemyMinX - 64, ARENA.enemyMaxX + 64)) return fail('invalid_bounds');
  if (!isNum(enemy.y, ARENA.spawnY - 120, ARENA.fenceY + 120)) return fail('invalid_bounds');
  if (!isNum(enemy.maxHp, 1e-6, MAX_HP)) return fail('invalid_bounds');
  if (typeof enemy.hp !== 'number' || !Number.isFinite(enemy.hp)) return fail('invalid_run');
  const hp = clampDust(enemy.hp, enemy.maxHp);
  if (hp === null || hp < 0) return fail('invalid_bounds');
  if (!isNum(enemy.speed, 0, 3000)) return fail('invalid_bounds');
  if (!isNum(enemy.radius, 1e-6, 240)) return fail('invalid_bounds');
  if (!isNum(enemy.damage, 0, MAX_DAMAGE)) return fail('invalid_bounds');
  if (!isNum(enemy.attackInterval, 1e-6, 600)) return fail('invalid_bounds');
  if (!isNum(enemy.attackCooldown, 0, 600)) return fail('invalid_bounds');
  if (!isNum(enemy.xp, 0, MAX_RAW_KILL_XP)) return fail('invalid_bounds');
  const armorVal = enemy.armor === undefined ? 0 : enemy.armor;
  if (!isNum(armorVal, 0, 1)) return fail('invalid_bounds');
  const driftPhase = enemy.driftPhase === undefined ? 0 : enemy.driftPhase;
  const driftVelocity = enemy.driftVelocity === undefined ? 0 : enemy.driftVelocity;
  if (!isNum(driftPhase, -1e9, 1e9) || !isNum(driftVelocity, -600, 600)) return fail('invalid_bounds');
  if (!Array.isArray(enemy.statuses) || enemy.statuses.length > MAX_STATUSES) {
    return fail(Array.isArray(enemy.statuses) ? 'invalid_bounds' : 'invalid_run');
  }
  if (!isBool(enemy.attacking) || !isBool(enemy.dead)) return fail('invalid_run');
  const statuses = [];
  for (const status of enemy.statuses) {
    const next = validateStatus(status);
    if (!next.ok) return next;
    statuses.push(next.value);
  }
  const value = {
    id: enemy.id,
    kind: enemy.kind,
    x: enemy.x,
    y: enemy.y,
    hp,
    maxHp: enemy.maxHp,
    speed: enemy.speed,
    radius: enemy.radius,
    damage: enemy.damage,
    attackInterval: enemy.attackInterval,
    attackCooldown: enemy.attackCooldown,
    xp: enemy.xp,
    armor: armorVal,
    driftPhase,
    driftVelocity,
    statuses,
    attacking: enemy.attacking,
    dead: enemy.dead,
  };
  const extra = copyExtensions(enemy, value, ENEMY_KNOWN_KEYS);
  if (!extra.ok) return extra;
  return pass(value);
}

function validateProjectile(projectile, ids, mark) {
  if (!isPlain(projectile)) return fail('invalid_run');
  if (!isId(projectile.id, 64) || !claimId(projectile.id, ids)) return fail('invalid_run');
  noteUid(projectile.id, mark);
  if (!isId(projectile.sourceId, 64)) return fail('invalid_run');
  if (!(projectile.targetId === null || projectile.targetId === undefined || isId(projectile.targetId, 64))) {
    return fail('invalid_run');
  }
  if (!isNum(projectile.x, -160, ARENA.width + 160)) return fail('invalid_bounds');
  if (!isNum(projectile.y, -160, ARENA.height + 160)) return fail('invalid_bounds');
  if (!isNum(projectile.speed, 0, 20000)) return fail('invalid_bounds');
  if (!isNum(projectile.damage, 0, MAX_DAMAGE)) return fail('invalid_bounds');
  if (!isBool(projectile.crit)) return fail('invalid_run');
  const rawTags = projectile.tags === undefined ? [] : projectile.tags;
  if (!Array.isArray(rawTags) || rawTags.length > MAX_TAGS) return fail('invalid_run');
  const tags = [];
  for (const tag of rawTags) {
    if (typeof tag !== 'string' || tag.length < 1 || tag.length > 40) return fail('invalid_run');
    tags.push(tag);
  }
  const splash = projectile.splash === undefined ? 0 : projectile.splash;
  const chain = projectile.chain === undefined ? 0 : projectile.chain;
  const chainRange = projectile.chainRange === undefined ? 120 : projectile.chainRange;
  const pierce = projectile.pierce === undefined ? 0 : projectile.pierce;
  const life = projectile.life === undefined ? 1 : projectile.life;
  if (!isNum(splash, 0, 600) || !isInt(chain, 0, 100) || !isNum(chainRange, 0, 800)) return fail('invalid_bounds');
  if (!isInt(pierce, 0, 200) || !isNum(life, 0, 120)) return fail('invalid_bounds');
  if ((projectile.splitCount !== undefined && !isInt(projectile.splitCount, 0, 4))
      || (projectile.cryoShardCount !== undefined && !isInt(projectile.cryoShardCount, 0, 4))) return fail('invalid_bounds');
  const rawVisited = projectile.visited === undefined ? [] : projectile.visited;
  if (!Array.isArray(rawVisited) || rawVisited.length > MAX_VISITED) return fail('invalid_run');
  const visited = [];
  for (const id of rawVisited) {
    if (!isId(id, 64)) return fail('invalid_run');
    visited.push(id);
  }
  const value = {
    id: projectile.id,
    sourceId: projectile.sourceId,
    targetId: projectile.targetId ?? null,
    x: projectile.x,
    y: projectile.y,
    speed: projectile.speed,
    damage: projectile.damage,
    crit: projectile.crit,
    tags,
    splash,
    chain,
    chainRange,
    pierce,
    visited,
    life,
  };
  const extra = copyExtensions(projectile, value, PROJECTILE_KNOWN_KEYS);
  if (!extra.ok) return extra;
  return pass(value);
}

// Use the same eligibility gates and card formatter as the live draft. Keep
// the saved choice order, but never trust copied effects, labels or ranks.
function matchesOption(raw, canonical) {
  if (!isPlain(raw) || raw.id !== canonical.id) return false;
  for (const key of ['cardId', 'upgradeId', 'skillId', 'tier', 'kind', 'maxRank', 'currentRank', 'nextRank']) {
    if (raw[key] !== undefined && raw[key] !== canonical[key]) return false;
  }
  return true;
}

function validOwnedCards(virtual) {
  const { upgrades, learnedSkills, metaStats } = virtual;
  for (const [id, rank] of Object.entries(upgrades)) {
    const card = DRAFT_CARD_MAP[id];
    if (!card) {
      // Repeatable fallbacks can outgrow their nominal rank in endless mode.
      if (!FALLBACK_OVERCLOCK_CARDS.some((c) => c.id === id) || !isInt(rank, 0, MAX_WAVE * 6)) return false;
      continue;
    }
    if (!isInt(rank, 0, card.maxRank)) return false;
    if (rank === 0) continue;
    if (card.kind === 'learn') {
      if (!learnedSkills.includes(card.skillId) || !metaStats.unlockedSkills.includes(card.skillId)) return false;
      continue;
    }
    // A later card may legally bypass an earlier card's exclusion. Only a
    // two-way conflict with neither bypass can be disproved from final ranks.
    const conflicts = card.excludesCards.filter((otherId) => {
      if (!upgrades[otherId]) return false;
      const other = DRAFT_CARD_MAP[otherId];
      return other?.excludesCards.includes(id) && !(other.bypassExcludesAtMetaLevel
        && metaStats.skillLevels[other.skillId] >= other.bypassExcludesAtMetaLevel);
    });
    upgrades[id] = rank - 1;
    const legal = isCardEligible({ ...card, excludesCards: conflicts }, virtual);
    upgrades[id] = rank;
    if (!legal) return false;
  }
  return true;
}

function validateDraft(draft, virtual, pending, opening) {
  if (draft === null || draft === undefined) return pass(null);
  if (!isPlain(draft) || !Array.isArray(draft.options) || draft.options.length < 2 || draft.options.length > 3) {
    return fail('invalid_run');
  }
  const clean = sanitizeJson(draft);
  if (!clean.ok) return clean;
  const out = clean.value;
  if ((out.level !== undefined && !isInt(out.level, 1, MAX_WAVE + 1))
      || (out.queuedPicks !== undefined && out.queuedPicks !== pending)
      || (out.openingDrop !== undefined && !isBool(out.openingDrop))
      || (out.openingDrop && !opening)
      || (out.openingRemaining !== undefined && !isInt(out.openingRemaining, 0,
        out.openingDrop ? Math.min(pending, opening - 1) : 0))) return fail('invalid_run');
  const pool = getEligibleCards(virtual);
  if (pool.length < 3) pool.push(...FALLBACK_OVERCLOCK_CARDS.slice(0, 3 - pool.length));
  if (out.options.length !== Math.min(3, pool.length)) return fail('invalid_run');
  const byId = new Map(pool.map((c) => [c.id, c]));
  for (let i = 0; i < out.options.length; ++i) {
    const raw = out.options[i];
    const card = byId.get(raw?.id);
    if (!card) return fail('invalid_run');
    const option = formatOption(virtual, card);
    if (!matchesOption(raw, option)) return fail('invalid_run');
    out.options[i] = option;
    byId.delete(card.id);
  }
  return clean;
}

function validSupplies(roulette, pending, virtual, profile, state) {
  const ids = new Set();
  function entry(item) {
    if (!isPlain(item) || !isId(item.id) || ids.has(item.id) || ![1, 3, 5].includes(item.rolls)
        || !isInt(item.wave, 1, MAX_WAVE)) return false;
    ids.add(item.id);
    return true;
  }
  if (pending.length > (state.eliteKills ?? 0)) return false;
  for (const item of pending) {
    if (!entry(item) || item.awardedCards !== undefined || item.awardedOptions !== undefined) return false;
  }
  if (!roulette) return state.phase !== 'roulette';
  if (!entry(roulette) || (state.phase !== 'playing' && state.phase !== 'roulette')
      || (roulette.resolved !== undefined && roulette.resolved !== false)
      || (roulette.wasUserPaused !== undefined && !isBool(roulette.wasUserPaused))
      || !Array.isArray(roulette.awardedCards) || roulette.awardedCards.length !== roulette.rolls) return false;
  const saved = roulette.awardedOptions;
  if (saved !== undefined && (!Array.isArray(saved) || saved.length !== roulette.rolls)) return false;
  const tracked = activePlan(profile)?.id;
  const options = [];
  // A jackpot can repeat an upgrade up to its cap, or unlock a later
  // evolution in this very same roll. Replay the roll on a private copy.
  for (let i = 0; i < roulette.rolls; ++i) {
    const id = roulette.awardedCards[i];
    const pool = getRoulettePool(virtual, tracked);
    const card = pool.length ? pool.find((c) => c.id === id)
      : FALLBACK_OVERCLOCK_CARDS[i % FALLBACK_OVERCLOCK_CARDS.length];
    if (!card || id !== card.id) return false;
    const option = formatOption(virtual, card);
    if (saved && !matchesOption(saved[i], option)) return false;
    options.push(option);
    if (card.kind === 'learn') virtual.learnedSkills.push(card.skillId);
    virtual.upgrades[id] = (virtual.upgrades[id] || 0) + 1;
  }
  roulette.awardedOptions = options;
  roulette.resolved = false;
  return true;
}

function validateDirector(director) {
  if (!isPlain(director)) return fail('invalid_run');
  if (!isInt(director.nextWave, 0, MAX_WAVE)) return fail('invalid_bounds');
  if (!Array.isArray(director.queue)) return fail('invalid_run');
  if (director.queue.length > MAX_QUEUE) return fail('invalid_bounds');
  if (!isBool(director.done)) return fail('invalid_run');
  const queue = [];
  for (const item of director.queue) {
    const next = sanitizeJson(item);
    if (!next.ok) return next;
    queue.push(next.value);
  }
  const value = { nextWave: director.nextWave, queue, done: director.done };
  const extra = copyExtensions(director, value, DIRECTOR_KNOWN_KEYS);
  if (!extra.ok) return extra;
  return pass(value);
}

// Historical v4 receipts can have just the original seven fields. Optional
// additions become visible controls after reload, so validate nested items
// before the UI dereferences their IDs, categories, or translated labels.
function validRewardDetails(receipt, stage) {
  if (!rematchReceiptValid(receipt, stage)) return false;
  for (const key of ['coins', 'exp', 'levelsGained', 'blueprints', 'manuals', 'wallMats', 'keys',
    'diamonds', 'washSolvent', 'forgingStones', 'wavesCleared']) {
    if (receipt[key] !== undefined && !isNum(receipt[key], 0, MAX_CURRENCY)) return false;
  }
  if (receipt.stars !== undefined && !isInt(receipt.stars, 0, 3)) return false;
  if (receipt.isFirstClear !== undefined && !isBool(receipt.isFirstClear)) return false;
  for (const [field, check] of [['gearDrops', validateGearItem], ['gemDrops', validateGemItem]]) {
    const items = receipt[field];
    if (items === undefined) continue;
    if (!Array.isArray(items) || items.length > 32) return false;
    const seen = new Set();
    for (const item of items) if (!check(item, seen).ok) return false;
  }
  for (const [field, allowed] of [['masteredCards', (id) => PLAN_CARDS.some((card) => card.id === id)],
    ['newlyUnlockedSkills', (id) => SKILL_IDS.includes(id)]]) {
    const ids = receipt[field];
    if (ids !== undefined && (!Array.isArray(ids) || new Set(ids).size !== ids.length || !ids.every(allowed))) return false;
  }
  for (const key of ['firstClearBonus', 'skillDamage', 'combatStats', 'nextMilestone']) {
    if (receipt[key] != null && !isPlain(receipt[key])) return false;
  }
  const bilingual = (o) => isPlain(o) && typeof o.zh === 'string' && typeof o.en === 'string';
  const special = (item) => item.affixId == null || (typeof item.affixId === 'string' && Object.hasOwn(GEM_AFFIXES, item.affixId));
  const doctrine = receipt.doctrine;
  if (doctrine != null && (!isPlain(doctrine) || !DOCTRINE_IDS.includes(doctrine.id) || !special(doctrine)
      || !bilingual(doctrine.goal) || !isInt(doctrine.current, 0, 1e12) || !isInt(doctrine.target, 1, 1e12)
      || !isBool(doctrine.isNew) || !isBool(doctrine.earned) || !isInt(doctrine.medals, 0, TOTAL_STAGES)
      || !isInt(doctrine.chapterMedals, 0, STAGES_PER_CHAPTER)
      || !Array.isArray(doctrine.unlockedNodes) || doctrine.unlockedNodes.length > DOCTRINE_GATES.length
      || !doctrine.unlockedNodes.every((n) => isInt(n, 0, DOCTRINE_GATES.length - 1))
      || (doctrine.gemRarity != null && !RARITY_SET.has(doctrine.gemRarity)))) return false;
  const objective = receipt.frontier;
  if (objective != null && (!isPlain(objective) || stage < FRONTIER_START || !bilingual(objective.name)
      || !bilingual(objective.goal) || !isNum(objective.count, 0, MAX_STAT)
      || !isNum(objective.target, 1, MAX_STAT) || !isBool(objective.achieved) || !isBool(objective.isNew))) return false;
  const trial = receipt.trial;
  if (trial != null && (!isPlain(trial) || trial.stage !== stage || !getFrontierTrial(stage)
      || !isBool(trial.isNew) || !special(trial))) return false;
  if (trial && (trial.feats !== undefined || trial.newFeats !== undefined)) {
    if (!isInt(trial.feats, 0, 3) || !isInt(trial.newFeats, 0, 3)
        || (trial.newFeats & ~trial.feats) || (receipt.result !== 'victory' && trial.newFeats)) return false;
  }
  return true;
}

// Older ledgers may contain only runId, result and currency. Stage,
// outcome and difficulty are matched again against the actual replay.
function validHistoryReceipt(id, receipt) {
  if (!isPlain(receipt) || receipt.runId !== id || !isId(id) || !RESULTS.has(receipt.result)
      || !isNum(receipt.currency, 0, MAX_CURRENCY)) return false;
  if ((receipt.difficulty !== undefined && !isDifficulty(receipt.difficulty))
      || (receipt.time !== undefined && !isNum(receipt.time, 0, MAX_TIME))
      || (receipt.kills !== undefined && !isInt(receipt.kills, 0, MAX_UNIT_KILLS))
      || (receipt.wave !== undefined && !isInt(receipt.wave, 0, MAX_WAVE))) return false;
  const stage = receipt.stageNumber ?? (typeof receipt.stageId === 'string'
    ? Number(receipt.stageId.slice(6)) : 1);
  if (!isInt(stage, 1, TOTAL_STAGES) || receipt.stageNumber === null
      || (receipt.stageId !== undefined && receipt.stageId !== 'stage_' + stage)) return false;
  return validRewardDetails(receipt, stage);
}

function validateSettlement(settlement, runId, difficulty) {
  if (settlement === null || settlement === undefined) return pass(null);
  if (!isPlain(settlement)) return fail('invalid_settlement');
  if (settlement.runId !== runId || !isId(settlement.runId, 96)) return fail('invalid_settlement');
  if (!isNum(settlement.currency, 0, MAX_CURRENCY)) return fail('invalid_settlement');
  if (settlement.difficulty !== difficulty || !isDifficulty(settlement.difficulty)) return fail('invalid_settlement');
  if (!RESULTS.has(settlement.result)) return fail('invalid_settlement');
  if (!isNum(settlement.time, 0, MAX_TIME)) return fail('invalid_settlement');
  if (!isInt(settlement.kills, 0, MAX_UNIT_KILLS)) return fail('invalid_settlement');
  if (!isInt(settlement.wave, 0, MAX_WAVE)) return fail('invalid_settlement');
  const value = {
    runId: settlement.runId,
    currency: settlement.currency,
    difficulty: settlement.difficulty,
    result: settlement.result,
    time: settlement.time,
    kills: settlement.kills,
    wave: settlement.wave,
  };
  const extra = copyExtensions(settlement, value, SETTLEMENT_KNOWN_KEYS);
  if (!extra.ok) return fail('invalid_settlement');
  return pass(value);
}

function validateWave(wave) {
  if (isInt(wave, 0, MAX_WAVE)) return pass(wave);
  if (!isPlain(wave)) return fail('invalid_run');
  if (!isInt(wave.current, 0, MAX_WAVE)) return fail('invalid_bounds');
  if (!isInt(wave.total ?? WAVES_PER_STAGE, 1, MAX_WAVE)) return fail('invalid_bounds');
  const clean = sanitizeJson(wave);
  if (!clean.ok) return clean;
  return pass(clean.value);
}

// Existing v4 runs have no wall loss attribution. Newer partially restored
// runs may carry a subset of sources and an explicit partial flag.
function validWallLoss(loss) {
  if (loss === undefined) return true;
  if (!isPlain(loss)) return false;
  for (const [key, n] of Object.entries(loss)) {
    if (key === 'partial') {
      if (!isBool(n)) return false;
    } else if (!['melee', 'ranged', 'blast', 'burn', 'other'].includes(key) || !isInt(n, 0, 1e12)) {
      return false;
    }
  }
  return true;
}

export function validateRun(state) {
  if (!isPlain(state)) return fail('invalid_run');
  if (state.version !== CONTRACT_VERSION) return fail('invalid_version');
  if (!isId(state.runId, 96)) return fail('invalid_run');
  if (!isInt(state.seed, 0, UINT32) || !isInt(state.rng, 0, UINT32)) return fail('invalid_bounds');
  if (!isInt(state.nextId, 1, MAX_NEXT_ID)) return fail('invalid_bounds');
  if (!isNum(state.time, 0, MAX_TIME) || !isInt(state.tick, 0, MAX_TICK)) return fail('invalid_bounds');
  if (!isNum(state.accumulator, -MAX_ABS_NUMBER, MAX_ABS_NUMBER)) return fail('invalid_bounds');
  if (!PHASES.has(state.phase)) return fail('invalid_enum');
  if (!isBool(state.paused) || !isBool(state.hiddenPaused)) return fail('invalid_run');
  const speed = canonicalSpeed(state.speed);
  if (speed === null) return fail('invalid_enum');
  if (!isDifficulty(state.difficulty)) return fail('invalid_enum');

  const wave = validateWave(state.wave);
  if (!wave.ok) return wave;
  if (!isNum(state.waveTime ?? 0, 0, MAX_TIME)) return fail('invalid_bounds');
  if (!isInt(state.kills, 0, MAX_UNIT_KILLS)) return fail('invalid_bounds');
  if (!isNum(state.xp, 0, MAX_STAT) || !isNum(state.nextDraftXp, 1, MAX_STAT)) return fail('invalid_bounds');
  if (!isInt(state.draftLevel ?? 0, 0, MAX_WAVE)) return fail('invalid_bounds');
  if (state.systems?.xpScale !== undefined && !isNum(state.systems.xpScale, 0, MAX_XP_SCALE)) return fail('invalid_bounds');
  // Each earned level costs at least 2 * level². This conservative lower
  // bound catches fabricated XP banks that would otherwise reopen the
  // drawer hundreds of times. Allow one kill of slack for old snapshots.
  const gains = state.draftLevel ?? 0;
  const minSpentXp = state.endless ? 0 : gains * (gains + 1) * (2 * gains + 1) / 3;
  if (state.xp + minSpentXp > (state.kills + 1) * MAX_SCALED_KILL_XP) return fail('invalid_bounds');
  if (!isBool(state.initialized) || !isBool(state.endless)) return fail('invalid_run');
  if (!Array.isArray(state.events)) return fail('invalid_run');

  // Fence
  if (!isPlain(state.fence)) return fail('invalid_run');
  if (!isNum(state.fence.maxHp, 1e-6, MAX_FENCE)) return fail('invalid_bounds');
  if (typeof state.fence.hp !== 'number' || !Number.isFinite(state.fence.hp)) return fail('invalid_run');
  const fenceHp = clampDust(state.fence.hp, state.fence.maxHp);
  if (fenceHp === null || fenceHp < 0) return fail('invalid_bounds');
  const fence = {
    hp: fenceHp,
    maxHp: state.fence.maxHp,
    flatDr: isNum(state.fence.flatDr ?? 0, 0, MAX_FENCE) ? (state.fence.flatDr ?? 0) : 0,
    pctDr: isNum(state.fence.pctDr ?? 0, 0, 0.99) ? (state.fence.pctDr ?? 0) : 0,
    immunityHits: isInt(state.fence.immunityHits ?? 0, 0, 1000) ? (state.fence.immunityHits ?? 0) : 0,
    maxImmunityHits: isInt(state.fence.maxImmunityHits ?? 0, 0, 1000) ? (state.fence.maxImmunityHits ?? 0) : 0,
    skillCooldowns: {},
    shieldTimer: isNum(state.fence.shieldTimer ?? 0, 0, 3600) ? (state.fence.shieldTimer ?? 0) : 0,
    flashTimer: isNum(state.fence.flashTimer ?? 0, 0, 60) ? (state.fence.flashTimer ?? 0) : 0,
    waveHitTaken: Boolean(state.fence.waveHitTaken),
  };
  if (state.fence.skillCooldowns !== undefined) {
    const cleanCd = sanitizeJson(state.fence.skillCooldowns);
    if (!cleanCd.ok || !isPlain(cleanCd.value)) return fail('invalid_run');
    fence.skillCooldowns = cleanCd.value;
  }
  const fenceExtra = copyExtensions(state.fence, fence, FENCE_KNOWN_KEYS);
  if (!fenceExtra.ok) return fenceExtra;

  // Stats
  if (!isPlain(state.stats) || !validWallLoss(state.stats.wallLoss)) return fail('invalid_run');
  if (!isNum(state.stats.damage, 0, MAX_STAT) || !isNum(state.stats.fenceDamage, 0, MAX_STAT)) return fail('invalid_bounds');
  if (!isInt(state.stats.crits, 0, MAX_UNIT_KILLS)) return fail('invalid_bounds');
  const stats = {
    damage: state.stats.damage,
    fenceDamage: state.stats.fenceDamage,
    crits: state.stats.crits,
    instakills: isInt(state.stats.instakills ?? 0, 0, MAX_UNIT_KILLS) ? (state.stats.instakills ?? 0) : 0,
    teleports: isInt(state.stats.teleports ?? 0, 0, MAX_UNIT_KILLS) ? (state.stats.teleports ?? 0) : 0,
  };
  const statsExtra = copyExtensions(state.stats, stats, STAT_KNOWN_KEYS);
  if (!statsExtra.ok) return statsExtra;

  // Gun, Learned Skills, Upgrades, Skill Cooldowns & Skill Damage
  const gun = state.gun === undefined ? pass(null) : sanitizeJson(state.gun);
  if (!gun.ok || (gun.value !== null && !isPlain(gun.value))) return fail('invalid_run');

  const learnedSkills = [];
  if (state.learnedSkills !== undefined) {
    if (!Array.isArray(state.learnedSkills) || state.learnedSkills.length > MAX_ACTIVE_SKILLS) return fail('invalid_run');
    const seen = new Set();
    for (const s of state.learnedSkills) {
      if (typeof s !== 'string' || !ACTIVE_SKILL_SET.has(s) || seen.has(s)) return fail('invalid_enum');
      seen.add(s);
      learnedSkills.push(s);
    }
  }

  const upgrades = state.upgrades === undefined ? pass({}) : validateUpgrades(state.upgrades);
  if (!upgrades.ok) return upgrades;

  const skillCooldowns = state.skillCooldowns === undefined ? pass({}) : sanitizeJson(state.skillCooldowns);
  if (!skillCooldowns.ok || !isPlain(skillCooldowns.value)) return fail('invalid_run');

  const skillDamage = state.skillDamage === undefined ? pass({ gun: 0, wall: 0 }) : sanitizeJson(state.skillDamage);
  if (!skillDamage.ok || !isPlain(skillDamage.value)) return fail('invalid_run');

  const draftRerollsUsed = state.draftRerollsUsed === undefined ? 0 : state.draftRerollsUsed;
  if (!isInt(draftRerollsUsed, 0, 3)) return fail('invalid_bounds');
  const rerollsLeft = state.rerollsLeft === undefined ? 3 - draftRerollsUsed : state.rerollsLeft;
  if (!isInt(rerollsLeft, 0, 3 - draftRerollsUsed)) return fail('invalid_bounds');
  if (!isInt(state.eliteKills ?? 0, 0, MAX_UNIT_KILLS) || !isInt(state.bossKills ?? 0, 0, MAX_UNIT_KILLS)) {
    return fail('invalid_bounds');
  }

  const eliteRoulette = state.eliteRoulette === undefined || state.eliteRoulette === null
    ? pass(null)
    : sanitizeJson(state.eliteRoulette);
  if (!eliteRoulette.ok || (eliteRoulette.value !== null && !isPlain(eliteRoulette.value))) return fail('invalid_run');

  const pendingRoulettes = state.pendingRoulettes === undefined
    ? pass([])
    : sanitizeJson(state.pendingRoulettes);
  if (!pendingRoulettes.ok || !Array.isArray(pendingRoulettes.value) || pendingRoulettes.value.length > 32) {
    return fail('invalid_run');
  }

  const manualAim = state.manualAim === undefined
    ? pass({ active: false, x: ARENA.heroX, y: Math.round(ARENA.fenceY * 0.5) })
    : sanitizeJson(state.manualAim);
  if (!manualAim.ok || !isPlain(manualAim.value)) return fail('invalid_run');
  const aim = manualAim.value;
  if ((aim.active !== undefined && !isBool(aim.active))
      || (aim.x !== undefined && !isNum(aim.x, 0, ARENA.width))
      || (aim.y !== undefined && !isNum(aim.y, 0, ARENA.fenceY))) return fail('invalid_run');
  aim.active ??= false;
  aim.x ??= ARENA.heroX;
  aim.y ??= Math.round(ARENA.fenceY * 0.5);

  const hero = state.hero === undefined
    ? pass({ x: ARENA.heroX, y: ARENA.heroY, angle: -Math.PI / 2, targeting: 'foremost' })
    : sanitizeJson(state.hero);
  if (!hero.ok || !isPlain(hero.value)) return fail('invalid_run');
  const gunner = hero.value;
  if ((gunner.targeting !== undefined && !TARGET_MODES.includes(gunner.targeting))
      || (gunner.x !== undefined && !isNum(gunner.x, 0, ARENA.width))
      || (gunner.y !== undefined && !isNum(gunner.y, 0, ARENA.height))
      || (gunner.angle !== undefined && !isNum(gunner.angle, -MAX_ABS_NUMBER, MAX_ABS_NUMBER))) {
    return fail('invalid_run');
  }

  const metaStats = state.metaStats === undefined ? pass(null) : sanitizeJson(state.metaStats);
  if (!metaStats.ok || (metaStats.value !== null && !isPlain(metaStats.value))) return fail('invalid_run');

  const director = validateDirector(state.director);
  if (!director.ok) return director;
  const snapshot = validateProfile(state.profileSnapshot);
  if (!snapshot.ok) return fail(snapshot.reason === 'invalid_version' ? 'invalid_version' : 'invalid_run');
  const profile = snapshot.value;
  const unlockedSkills = getUnlockedSkills(profile);
  const meta = metaStats.value;
  // A pre-resonance save can legitimately lack the optional combat object.
  // New inscriptions, however, must agree with the battle's captured gear.
  if (meta?.resonance !== undefined || profile.gear.bag.some((item) => item.imprint)) {
    const expected = computeMetaStats(profile).resonance;
    if (!sameQuote(meta?.resonance, expected)) return fail('invalid_run');
  }
  if (meta?.skillLevels !== undefined && (!isPlain(meta.skillLevels)
      || SKILL_IDS.some((id) => meta.skillLevels[id] !== undefined && meta.skillLevels[id] !== profile.skills[id]))) {
    return fail('invalid_run');
  }
  if (meta?.unlockedSkills !== undefined && (!Array.isArray(meta.unlockedSkills)
      || meta.unlockedSkills.some((id) => !unlockedSkills.includes(id)))) return fail('invalid_run');
  const opening = meta?.openingExtraDrafts ?? 0;
  const openingDraftPending = state.openingDraftPending === undefined ? 0 : state.openingDraftPending;
  const pendingDrafts = state.pendingDrafts === undefined ? 0 : state.pendingDrafts;
  const level = state.level ?? (state.draftLevel ?? 0) + 1;
  if (!isInt(level, 1, MAX_WAVE + 1) || !isInt(opening, 0, 3) || !isInt(openingDraftPending, 0, opening)
      || !isInt(pendingDrafts, 0, 64)) return fail('invalid_bounds');
  if (pendingDrafts > 0) {
    const spent = state.phase === 'draft' ? 1 : 0;
    const earned = Math.min(level - 1, state.draftLevel ?? 0) + opening - openingDraftPending;
    if (pendingDrafts + spent > earned) return fail('invalid_run');
  }
  if (opening || learnedSkills.some((id) => !unlockedSkills.includes(id))) {
    const equipped = computeMetaStats(profile);
    if (opening > equipped.openingExtraDrafts || learnedSkills.some((id) =>
      !unlockedSkills.includes(id) && !equipped.startSkills.includes(id))) return fail('invalid_run');
  }
  const virtual = { learnedSkills: learnedSkills.slice(), upgrades: { ...upgrades.value },
    metaStats: { skillLevels: profile.skills, unlockedSkills } };
  if (!validOwnedCards(virtual)) return fail('invalid_run');
  const draft = validateDraft(state.draft, virtual, pendingDrafts, opening);
  if (!draft.ok) return draft;
  if ((state.phase === 'draft') !== (draft.value !== null)) return fail('invalid_run');
  if (!validSupplies(eliteRoulette.value, pendingRoulettes.value, virtual, profile, state)) return fail('invalid_run');
  const plan = metaStats.value?.doctrine;
  const expected = runDoctrine(snapshot.value);
  const maxVolley = expected?.id === 'breach' && expected.picks[3] === 1 ? 5 : 4;
  if (meta?.gunVolleyBonus !== undefined && !isInt(meta.gunVolleyBonus, 0, maxVolley)) return fail('invalid_bounds');
  if (expected && plan == null) return fail('invalid_run');
  if (plan != null) {
    if (!expected || plan.id !== expected.id || !Array.isArray(plan.picks)
      || plan.picks.length !== expected.picks.length
      || expected.picks.some((v, i) => v !== plan.picks[i])) return fail('invalid_run');
    metaStats.value.doctrine = expected;
  }
  if (!validDoctrineCombat(state.systems?.doctrine, state.time, wave.value.current ?? wave.value)) return fail('invalid_run');
  const settlement = validateSettlement(state.settlement, state.runId, state.difficulty);
  if (!settlement.ok) return settlement;

  // Arrays
  if (!Array.isArray(state.enemies) || state.enemies.length > MAX_ENEMIES) {
    return fail(Array.isArray(state.enemies) ? 'invalid_bounds' : 'invalid_run');
  }
  if (!Array.isArray(state.projectiles) || state.projectiles.length > MAX_PROJECTILES) {
    return fail(Array.isArray(state.projectiles) ? 'invalid_bounds' : 'invalid_run');
  }
  const rawHazards = state.hazards === undefined ? [] : state.hazards;
  if (!Array.isArray(rawHazards) || rawHazards.length > MAX_HAZARDS) return fail('invalid_bounds');
  const rawClouds = state.clouds === undefined ? [] : state.clouds;
  if (!Array.isArray(rawClouds) || rawClouds.length > MAX_CLOUDS) return fail('invalid_bounds');
  const rawEffects = state.effects === undefined ? [] : state.effects;
  if (!Array.isArray(rawEffects) || rawEffects.length > MAX_EFFECTS) return fail('invalid_bounds');

  const ids = new Set();
  const mark = { high: 0 };

  const slots = [];
  if (Array.isArray(state.slots) && state.slots.length === 10) {
    let heroes = 0;
    for (let index = 0; index < 10; index += 1) {
      const slot = state.slots[index];
      if (!isPlain(slot) || slot.index !== index) return fail('invalid_slots');
      let unit = null;
      if (slot.unit !== null) {
        const next = validateUnit(slot.unit, ids, mark);
        if (!next.ok) return next;
        unit = next.value;
        if (unit.kind === 'hero') heroes += 1;
      }
      slots.push({ ...slotGeometry(index), unit });
    }
    if (heroes !== 1) return fail('invalid_hero');
  } else if (state.slots !== undefined) {
    return fail('invalid_slots');
  }

  const enemies = [];
  for (const enemy of state.enemies) {
    const next = validateEnemy(enemy, ids, mark);
    if (!next.ok) return next;
    enemies.push(next.value);
  }
  const projectiles = [];
  for (const projectile of state.projectiles) {
    const next = validateProjectile(projectile, ids, mark);
    if (!next.ok) return next;
    projectiles.push(next.value);
  }
  if (!rawHazards.every(isPlain) || !rawEffects.every(isPlain) || !rawClouds.every(isPlain)) return fail('invalid_run');
  const hazards = sanitizeJson(rawHazards);
  if (!hazards.ok) return hazards;
  const clouds = sanitizeJson(rawClouds);
  if (!clouds.ok) return clouds;
  const effects = sanitizeJson(rawEffects);
  if (!effects.ok) return effects;

  let nextId = state.nextId;
  if (nextId <= mark.high) {
    if (mark.high >= MAX_NEXT_ID) return fail('invalid_bounds');
    nextId = mark.high + 1;
  }

  // Stage aliases must all refer to the same battle. Never silently route
  // malformed high stages to stage 1 or authorize a locked chapter trial.
  const stageRef = state.stageId ?? state.expedition ?? '';
  const fromId = typeof stageRef === 'string' ? /^stage_(\d+)$/.exec(stageRef) : null;
  const stageNum = state.stageNumber ?? state.stageNum ?? (fromId ? Number(fromId[1]) : 1);
  if (!isInt(stageNum, 1, TOTAL_STAGES)) return fail('invalid_bounds');
  const stageId = `stage_${stageNum}`;
  if ((state.stageNum !== undefined && state.stageNum !== stageNum)
    || (state.stageId !== undefined && state.stageId !== stageId)
    || (state.expedition !== undefined && state.expedition !== stageId)) return fail('invalid_run');
  const expedition = stageId;
  const receipt = settlement.value;
  if (receipt && ((!state.endless && receipt.result !== state.phase)
    || (receipt.trial && !state.endless && !state.trial)
    || (receipt.rematch && !state.endless && !state.systems?.rematch)
    || (receipt.stageNumber !== undefined && receipt.stageNumber !== stageNum)
    || (receipt.stageId !== undefined && receipt.stageId !== stageId)
    || !validRewardDetails(receipt, stageNum))) return fail('invalid_settlement');
  if (state.trial !== undefined && (!isBool(state.trial)
    || (state.trial && !isFrontierTrialUnlocked(snapshot.value, stageNum)))) return fail('invalid_run');

  const value = {
    version: CONTRACT_VERSION,
    runId: state.runId,
    seed: state.seed,
    rng: state.rng,
    nextId,
    time: state.time,
    tick: state.tick,
    accumulator: 0,
    phase: state.phase,
    paused: true,
    hiddenPaused: false,
    speed,
    difficulty: state.difficulty,
    stageId,
    stageNumber: stageNum,
    expedition,
    metaStats: metaStats.value,
    gun: gun.value,
    learnedSkills,
    upgrades: upgrades.value,
    skillCooldowns: skillCooldowns.value,
    skillDamage: skillDamage.value,
    rerollsLeft,
    draftRerollsUsed,
    openingDraftPending,
    pendingDrafts,
    lastDraftAt: isNum(state.lastDraftAt ?? -999, -1e6, MAX_TIME) ? (state.lastDraftAt ?? -999) : -999,
    eliteRoulette: eliteRoulette.value,
    pendingRoulettes: pendingRoulettes.value,
    fence,
    manualAim: manualAim.value,
    hero: hero.value,
    wave: wave.value,
    waveTime: state.waveTime ?? 0,
    director: director.value,
    kills: state.kills,
    eliteKills: isInt(state.eliteKills ?? 0, 0, MAX_UNIT_KILLS) ? (state.eliteKills ?? 0) : 0,
    bossKills: isInt(state.bossKills ?? 0, 0, MAX_UNIT_KILLS) ? (state.bossKills ?? 0) : 0,
    xp: state.xp,
    level,
    nextDraftXp: state.nextDraftXp,
    draftLevel: state.draftLevel ?? 0,
    slots,
    enemies,
    projectiles,
    hazards: hazards.value,
    clouds: clouds.value,
    effects: effects.value,
    events: [],
    draft: draft.value,
    // Do not duplicate an owner's full payment history on each autosave.
    profileSnapshot: battleProfile(snapshot.value, state.runId),
    settlement: settlement.value,
    stats,
    initialized: state.initialized,
    endless: state.endless,
  };

  if (state.userPaused !== undefined) {
    if (!isBool(state.userPaused)) return fail('invalid_run');
    value.userPaused = state.userPaused;
  }
  if (state.overdrive !== undefined) {
    if (!isPlain(state.overdrive)) return fail('invalid_run');
    const maxCh = isNum(state.overdrive.maxCharge ?? 100, 1, 10000) ? (state.overdrive.maxCharge ?? 100) : 100;
    const ch = isNum(state.overdrive.charge ?? 0, 0, maxCh) ? (state.overdrive.charge ?? 0) : clamp(Number(state.overdrive.charge) || 0, 0, maxCh);
    const actT = isNum(state.overdrive.activeTimer ?? 0, 0, 120) ? (state.overdrive.activeTimer ?? 0) : 0;
    const dur = isNum(state.overdrive.duration ?? 5, 0.1, 120) ? (state.overdrive.duration ?? 5) : 5;
    const uses = isInt(state.overdrive.uses ?? 0, 0, MAX_UNIT_KILLS) ? (state.overdrive.uses ?? 0) : 0;
    value.overdrive = { charge: ch, maxCharge: maxCh, activeTimer: actT, duration: dur, uses };
  }
  if (state.combo !== undefined) {
    if (!isPlain(state.combo)) return fail('invalid_run');
    const cnt = isInt(state.combo.count ?? 0, 0, MAX_UNIT_KILLS) ? (state.combo.count ?? 0) : 0;
    const tmr = isNum(state.combo.timer ?? 0, 0, 120) ? (state.combo.timer ?? 0) : 0;
    const bst = isInt(state.combo.best ?? 0, 0, MAX_UNIT_KILLS) ? (state.combo.best ?? 0) : 0;
    value.combo = { count: cnt, timer: tmr, best: bst };
  }
  if (state.systems !== undefined) {
    if (!isPlain(state.systems)) return fail('invalid_run');
    const sysClean = sanitizeJson(state.systems);
    if (!sysClean.ok) return sysClean;
    // These values drive loops on the first live frame after resume.
    const wave = sysClean.value.waves;
    if (wave !== undefined && (!isPlain(wave) || (wave.pendingWaveClears !== undefined
        && !isInt(wave.pendingWaveClears, 0, WAVES_PER_STAGE)))) return fail('invalid_run');
    const queue = sysClean.value.skillQueue;
    if (queue !== undefined && (!Array.isArray(queue) || queue.length > MAX_UPGRADES
        || queue.some((entry) => !isPlain(entry) || !ACTIVE_SKILL_SET.has(entry.skillId)
          || !isNum(entry.delay, 0, 120)))) return fail('invalid_run');
    if (!validSupplyRecap(sysClean.value.supplyRecap,state.time)) return fail('invalid_run');
    if (!validateRematchState(sysClean.value.rematch, state)) return fail('invalid_run');
    if (!validateFrontierState(sysClean.value.frontier, stageNum, state)) return fail('invalid_run');
    if (receipt?.rematch && !state.endless) {
      const status = getRematchStatus(state);
      const earned = receipt.rematch;
      if (!status || earned.saved !== status.saved || !sameQuote(earned.counts, status.counts)
          || (earned.isNew && !sameQuote(earned.reward, rematchReward(profile, stageNum)))) {
        return fail('invalid_settlement');
      }
    }
    value.systems = sysClean.value;
  }

  const extra = copyExtensions(state, value, RUN_KNOWN_KEYS);
  if (!extra.ok) return extra;
  return pass(value);
}

// =============================================================================
// Storage IO & Import/Export
// =============================================================================
function resolveStorage(storage, mode) {
  let store = storage;
  if (store === undefined) {
    try {
      store = globalThis.localStorage;
    } catch {
      return null;
    }
  }
  if (!store || typeof store.getItem !== 'function') return null;
  if ((mode === 'write' || mode === 'remove' || mode === 'import') && typeof store.setItem !== 'function') return null;
  if ((mode === 'remove' || mode === 'import') && typeof store.removeItem !== 'function') return null;
  return store;
}

function readRaw(storage, key) {
  let value;
  try {
    value = storage.getItem(key);
  } catch {
    return fail('storage_unavailable');
  }
  if (value == null) return pass(null);
  if (typeof value !== 'string') return fail('invalid_json');
  if (value.length > MAX_IMPORT_CHARS) return fail('too_large');
  return pass(value);
}

function writeRaw(storage, key, text) {
  try {
    storage.setItem(key, text);
    return pass(true);
  } catch (error) {
    return fail(isQuotaError(error) ? 'quota' : 'storage_unavailable');
  }
}

function removeRaw(storage, key) {
  try {
    storage.removeItem(key);
    return pass(true);
  } catch {
    return fail('storage_unavailable');
  }
}

function isQuotaError(error) {
  if (!error || typeof error !== 'object') return false;
  if (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED') return true;
  return error.code === 22 || error.code === 1014;
}

function parseStored(raw, validate) {
  if (!raw.ok || raw.value === null) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw.value);
  } catch {
    return null;
  }
  const validated = validate(parsed);
  return validated.ok ? validated.value : null;
}

function encode(value, reason) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    return fail(reason);
  }
  if (typeof text !== 'string' || text.length > MAX_IMPORT_CHARS) return fail('too_large');
  return pass(text);
}

function invalidInput(reason) {
  const error = new Error(reason);
  error.reason = reason;
  return error;
}

function restorePair(storage, hadProfile, prevProfile, hadRun, prevRun) {
  if (hadProfile) storage.setItem(PROFILE_KEY, prevProfile);
  else storage.removeItem(PROFILE_KEY);
  if (hadRun) storage.setItem(RUN_KEY, prevRun);
  else storage.removeItem(RUN_KEY);
}

export function loadProfile(storage) {
  const store = resolveStorage(storage, 'read');
  if (!store) return null;
  return parseStored(readRaw(store, PROFILE_KEY), validateProfile);
}

export function saveProfile(profile, storage) {
  const validated = validateProfile(profile);
  if (!validated.ok) return { ok: false, reason: validated.reason };
  const store = resolveStorage(storage, 'write');
  if (!store) return { ok: false, reason: 'storage_unavailable' };
  const text = encode(validated.value, 'invalid_profile');
  if (!text.ok) return { ok: false, reason: text.reason };
  const written = writeRaw(store, PROFILE_KEY, text.value);
  return written.ok ? { ok: true } : { ok: false, reason: written.reason };
}

export function legacyRunNotice(storage) {
  const store = resolveStorage(storage, 'read');
  if (!store) return '';
  const raw = readRaw(store, RUN_KEY);
  if (!raw.ok || !raw.value) return '';
  try {
    const ver = JSON.parse(raw.value)?.version;
    return (ver === 1 || ver === 2 || ver === 3) ? 'legacyRunReset' : '';
  } catch {
    return '';
  }
}

export function loadRun(storage) {
  const store = resolveStorage(storage, 'read');
  if (!store) return null;
  return parseStored(readRaw(store, RUN_KEY), validateRun);
}

export function saveRun(state, storage) {
  const validated = validateRun(state);
  if (!validated.ok) return { ok: false, reason: validated.reason };
  const store = resolveStorage(storage, 'write');
  if (!store) return { ok: false, reason: 'storage_unavailable' };
  const text = encode(validated.value, 'invalid_run');
  if (!text.ok) return { ok: false, reason: text.reason };
  const written = writeRaw(store, RUN_KEY, text.value);
  return written.ok ? { ok: true } : { ok: false, reason: written.reason };
}

export function clearRun(storage) {
  const store = resolveStorage(storage, 'remove');
  if (!store) return { ok: false, reason: 'storage_unavailable' };
  const removed = removeRaw(store, RUN_KEY);
  return removed.ok ? { ok: true } : { ok: false, reason: removed.reason };
}

export function exportSave(profile, state) {
  const validatedProfile = validateProfile(profile);
  if (!validatedProfile.ok) throw invalidInput(validatedProfile.reason);
  let run = null;
  if (state != null) {
    const validatedRun = validateRun(state);
    if (!validatedRun.ok) throw invalidInput(validatedRun.reason);
    run = validatedRun.value;
  }
  const text = encode({
    format: SAVE_FORMAT,
    version: CONTRACT_VERSION,
    profile: validatedProfile.value,
    run,
  }, 'invalid_run');
  if (!text.ok) throw invalidInput(text.reason);
  return text.value;
}

export function importSave(text, storage) {
  if (typeof text !== 'string') return { ok: false, reason: 'invalid_json' };
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1).trim() : text.trim();
  if (!source) return { ok: false, reason: 'invalid_json' };
  if (source.length > MAX_IMPORT_CHARS) return { ok: false, reason: 'too_large' };
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    return { ok: false, reason: 'invalid_json' };
  }
  if (!isPlain(parsed)) return { ok: false, reason: 'invalid_format' };
  const keys = Object.keys(parsed);
  if (keys.length !== 4 || keys.some((key) => !['format', 'version', 'profile', 'run'].includes(key))) {
    return { ok: false, reason: 'invalid_format' };
  }
  if (parsed.format !== SAVE_FORMAT) return { ok: false, reason: 'invalid_format' };
  if (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== 3 && parsed.version !== CONTRACT_VERSION) {
    return { ok: false, reason: 'invalid_version' };
  }
  const profile = validateProfile(parsed.profile);
  if (!profile.ok) return { ok: false, reason: profile.reason };

  let run = null;
  const isLegacy = parsed.version === 1 || parsed.version === 2 || parsed.version === 3;
  const runReset = isLegacy && parsed.run != null;
  if (parsed.run !== null && !runReset) {
    const validatedRun = validateRun(parsed.run);
    if (!validatedRun.ok) return { ok: false, reason: validatedRun.reason };
    run = validatedRun.value;
    if (run.systems?.rematch && !isRematchUnlocked(profile.value, run.stageNumber)) return fail('invalid_run');
    if (run.trial && !isFrontierTrialUnlocked(profile.value, run.stageNumber)) return { ok: false, reason: 'invalid_run' };
    // A paired debrief or Endless save can restore a payment proof omitted
    // by an old compact profile. Never issue its reward a second time.
    if ((run.settlement?.runId === run.runId || hasPaidId(run.profileSnapshot, run.runId))
        && !hasPaidId(profile.value, run.runId)) appendPaidId(profile.value, run.runId);
  }

  const store = resolveStorage(storage, 'import');
  if (!store) return { ok: false, reason: 'storage_unavailable' };
  const profileText = encode(profile.value, 'invalid_profile');
  const runText = run ? encode(run, 'invalid_run') : null;
  if (!profileText.ok) return { ok: false, reason: profileText.reason };
  if (runText && !runText.ok) return { ok: false, reason: runText.reason };

  let prevProfile;
  let prevRun;
  try {
    prevProfile = store.getItem(PROFILE_KEY);
    prevRun = store.getItem(RUN_KEY);
  } catch {
    return { ok: false, reason: 'storage_unavailable' };
  }
  const hadProfile = typeof prevProfile === 'string';
  const hadRun = typeof prevRun === 'string';
  try {
    store.setItem(PROFILE_KEY, profileText.value);
    if (runText) store.setItem(RUN_KEY, runText.value);
    else store.removeItem(RUN_KEY);
  } catch (error) {
    try {
      restorePair(store, hadProfile, prevProfile, hadRun, prevRun);
    } catch {
      /* Rollback failed; original error is still reported. */
    }
    return { ok: false, reason: isQuotaError(error) ? 'quota' : 'storage_unavailable' };
  }
  return { ok: true, profile: profile.value, run, ...(runReset ? { notice: 'legacyRunReset' } : {}) };
}
