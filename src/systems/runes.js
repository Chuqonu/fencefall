/**
 * Fencefall v11 — Universal Runes (符文) System, Gear Set Bonuses & Lossless v4->v5 Migration
 *
 * Strictly zero Masteries (天赋): existing Skills (技能) remain uncapped alongside vertical
 * Rune synthesis & uncapped Refinement/Overcharge.
 */
import { RARITIES, clamp } from '../shared.js';
import {
  AFFIX_TO_BUCKET,
  FREE_RUNE_PAGES,
  GEAR_SETS,
  LEGACY_WASH_SOLVENT_COST,
  MAX_RUNE_PAGES,
  RARITY_INDEX,
  RUNE_AFFIXES,
  RUNE_BUCKET_ORDER,
  RUNE_BUCKETS,
  RUNE_ESSENCE_BY_RARITY,
  RUNE_PAGE_CAPS,
  RUNE_SCHEMA_VERSION,
  RUNE_WISHLIST_POLICY,
  UI_VARIANT_TO_RUNE,
  VALID_RUNE_KEY_SET,
  getRuneCapMult,
  getRuneRefineCost,
  getRuneRefineMultiplier,
  getRuneValue,
  makeRuneKey,
  parseRuneKey,
} from '../data/runes.js';

import { getImprintAccess } from './doctrines-imprint.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function ok(data = {}) {
  return { ok: true, ...data };
}

function fail(reason) {
  return { ok: false, reason };
}

function normalizeBucket(raw) {
  if (raw === 'mark' || raw === 'marks') return 'mark';
  if (raw === 'seal' || raw === 'seals') return 'seal';
  if (raw === 'glyph' || raw === 'glyphs') return 'glyph';
  if (raw === 'quint' || raw === 'quints' || raw === 'quintessences') return 'quint';
  return null;
}

function defaultPageName(idx) {
  const labels = [
    { en: '01 BOSS SHRED', zh: '01 首领破甲' },
    { en: '02 ANTI-AIR', zh: '02 防空拦截' },
    { en: '03 ELEMENTAL', zh: '03 元素超载' },
  ];
  return labels[idx]?.en || `0${idx + 1} PAGE`;
}

export function createEmptyRunePage(idx = 0, name = null) {
  return {
    id: `page_${idx + 1}`,
    name: name || defaultPageName(idx),
    alloc: { marks: 0, seals: 0, glyphs: 0, quints: 0 },
    variant: {
      marks: 'atk_pct',
      seals: 'wall_hp',
      glyphs: 'skill_dmg',
      quints: 'global_dmg',
    },
    slots: {
      mark: Array(9).fill(null),
      seal: Array(9).fill(null),
      glyph: Array(9).fill(null),
      quint: Array(3).fill(null),
    },
  };
}

export function createDefaultRunesState() {
  return {
    schemaVersion: RUNE_SCHEMA_VERSION,
    activePageIndex: 0,
    activePageId: 'page_1',
    unlockedPages: FREE_RUNE_PAGES,
    tier: 1,
    refineLevel: 0,
    essence: 0,
    wishlist: { mark: null, seal: null, glyph: null, quint: null },
    wishlistPity: 0,
    inventory: {},
    refine: {},
    pages: [
      createEmptyRunePage(0),
      createEmptyRunePage(1),
      createEmptyRunePage(2),
    ],
  };
}

export function ensureRunesState(profile) {
  if (!profile || typeof profile !== 'object') return null;
  if (!profile.runes || typeof profile.runes !== 'object' || !Array.isArray(profile.runes.pages)) {
    profile.runes = createDefaultRunesState();
  }
  const r = profile.runes;
  if (!r.pages.length) r.pages.push(createEmptyRunePage(0));
  while (r.pages.length < FREE_RUNE_PAGES) {
    r.pages.push(createEmptyRunePage(r.pages.length));
  }
  r.schemaVersion = RUNE_SCHEMA_VERSION;
  r.unlockedPages = clamp(Math.floor(Number(r.unlockedPages) || FREE_RUNE_PAGES), FREE_RUNE_PAGES, MAX_RUNE_PAGES);
  r.activePageIndex = clamp(Math.floor(Number(r.activePageIndex) || 0), 0, r.pages.length - 1);
  r.activePageId = r.pages[r.activePageIndex]?.id || 'page_1';
  r.tier = Math.max(1, Math.floor(Number(r.tier) || 1));
  r.refineLevel = Math.max(0, Math.min(9999, Math.floor(Number(r.refineLevel) || 0)));
  r.essence = Math.max(0, Math.floor(Number(r.essence) || 0));
  if (!r.wishlist || typeof r.wishlist !== 'object') {
    r.wishlist = { mark: null, seal: null, glyph: null, quint: null };
  }
  r.wishlistPity = Math.max(0, Math.floor(Number(r.wishlistPity) || 0));
  if (!r.inventory || typeof r.inventory !== 'object') r.inventory = {};
  if (!r.refine || typeof r.refine !== 'object') r.refine = {};
  return r;
}

/** Sync compact page.alloc counts with page.slots whenever slot arrays are used. */
export function syncPageAllocFromSlots(page) {
  if (!page || typeof page !== 'object') return;
  if (!page.alloc || typeof page.alloc !== 'object') {
    page.alloc = { marks: 0, seals: 0, glyphs: 0, quints: 0 };
  }
  if (!page.slots || typeof page.slots !== 'object') return;
  for (const bk of RUNE_BUCKET_ORDER) {
    const meta = RUNE_BUCKETS[bk];
    const arr = Array.isArray(page.slots[bk]) ? page.slots[bk] : [];
    let cnt = 0;
    for (let i = 0; i < Math.min(arr.length, meta.cap); i += 1) {
      if (arr[i]) cnt += 1;
    }
    if (cnt > 0) page.alloc[meta.pluralId] = cnt;
  }
}

export function setRunePage(profile, payload = {}) {
  const r = ensureRunesState(profile);
  if (!r) return fail('invalid_profile');
  let idx = -1;
  if (Number.isInteger(payload.pageIndex)) {
    idx = payload.pageIndex;
  } else if (typeof payload.pageId === 'string') {
    idx = r.pages.findIndex((p) => p.id === payload.pageId);
  }
  if (idx < 0 || idx >= r.pages.length) return fail('invalid_page');
  r.activePageIndex = idx;
  r.activePageId = r.pages[idx].id;
  return ok({ activePageIndex: idx, activePageId: r.activePageId });
}

export function clearRunePage(profile, payload = {}) {
  const r = ensureRunesState(profile);
  if (!r) return fail('invalid_profile');
  const idx = Number.isInteger(payload.pageIndex)
    ? clamp(payload.pageIndex, 0, r.pages.length - 1)
    : r.activePageIndex;
  const page = r.pages[idx];
  if (!page) return fail('invalid_page');
  page.alloc = { marks: 0, seals: 0, glyphs: 0, quints: 0 };
  page.slots = {
    mark: Array(9).fill(null),
    seal: Array(9).fill(null),
    glyph: Array(9).fill(null),
    quint: Array(3).fill(null),
  };
  return ok({ pageIndex: idx, cleared: true });
}

export function allocateRune(profile, payload = {}) {
  const r = ensureRunesState(profile);
  if (!r) return fail('invalid_profile');
  const bucket = normalizeBucket(payload.category || payload.bucket);
  if (!bucket) return fail('invalid_bucket');
  const meta = RUNE_BUCKETS[bucket];
  const idx = Number.isInteger(payload.pageIndex)
    ? clamp(payload.pageIndex, 0, r.pages.length - 1)
    : r.activePageIndex;
  const page = r.pages[idx];
  if (!page) return fail('invalid_page');

  const count = clamp(Math.floor(Number(payload.count ?? 0) || 0), 0, meta.cap);
  const rawId = typeof payload.runeId === 'string' ? payload.runeId : null;
  if (rawId) {
    page.variant = page.variant || { marks: 'atk_pct', seals: 'wall_hp', glyphs: 'skill_dmg', quints: 'global_dmg' };
    page.variant[meta.pluralId] = rawId;
  }

  // If caller passed a concrete "<affixId>@<rarity>" key, enforce inventory qty & populate slots[]
  const parsed = rawId ? parseRuneKey(rawId) : null;
  if (parsed) {
    if (parsed.bucket !== bucket) return fail('bucket_mismatch');
    const owned = Math.max(0, Math.floor(Number(r.inventory[rawId]?.qty) || 0));
    const capped = Math.min(count, owned, meta.cap);
    page.slots = page.slots || { mark: Array(9).fill(null), seal: Array(9).fill(null), glyph: Array(9).fill(null), quint: Array(3).fill(null) };
    const arr = Array(meta.cap).fill(null);
    for (let i = 0; i < capped; i += 1) arr[i] = rawId;
    page.slots[bucket] = arr;
    page.alloc[meta.pluralId] = capped;
    return ok({ pageIndex: idx, bucket, count: capped, runeKey: rawId });
  }

  // UI segmented strip allocation mode (syncs canonical slots if inventory holds matching rarity)
  page.alloc = page.alloc || { marks: 0, seals: 0, glyphs: 0, quints: 0 };
  page.alloc[meta.pluralId] = count;
  const canonicalAffix = (rawId && (RUNE_AFFIXES[rawId] ? rawId : UI_VARIANT_TO_RUNE[rawId])) || null;
  if (canonicalAffix && page.slots) {
    const arr = Array(meta.cap).fill(null);
    // Pick highest owned rarities for this affix if available
    let placed = 0;
    for (let ri = RARITIES.length - 1; ri >= 0 && placed < count; ri -= 1) {
      const key = makeRuneKey(canonicalAffix, RARITIES[ri]);
      const qty = Math.max(0, Math.floor(Number(r.inventory[key]?.qty) || 0));
      for (let k = 0; k < qty && placed < count; k += 1) {
        arr[placed++] = key;
      }
    }
    page.slots[bucket] = arr;
  }
  return ok({ pageIndex: idx, bucket, count, variant: page.variant?.[meta.pluralId] });
}

export function fillRuneCategory(profile, payload = {}) {
  const bucket = normalizeBucket(payload.category || payload.bucket);
  if (!bucket) return fail('invalid_bucket');
  const meta = RUNE_BUCKETS[bucket];
  return allocateRune(profile, { ...payload, category: bucket, count: meta.cap });
}

/**
 * Uncapped vertical refinement (per-affix if runeId supplied, or global page refinement).
 * Deducts essence/coins only when spend === true (or when caller supplies resources);
 * UI quick-refine stays responsive when essence is present.
 */
export function refineRune(profile, payload = {}) {
  const r = ensureRunesState(profile);
  if (!r) return fail('invalid_profile');

  if (payload.affixId && RUNE_AFFIXES[payload.affixId]) {
    const cur = Math.max(0, Math.floor(Number(r.refine[payload.affixId]) || 0));
    const cost = getRuneRefineCost(cur);
    if (payload.enforceCost) {
      const availEss = r.essence;
      const availCoins = Math.floor(Number(profile.currencies?.coins) || 0);
      if (availEss < cost.essence) return fail('insufficient_essence');
      if (availCoins < cost.coins) return fail('insufficient_coins');
      r.essence -= cost.essence;
      profile.currencies.coins = availCoins - cost.coins;
    }
    r.refine[payload.affixId] = cur + 1;
    return ok({
      affixId: payload.affixId,
      refineLv: cur + 1,
      multiplier: getRuneRefineMultiplier(cur + 1),
      cost,
    });
  }

  // Global workbench refinement (matches meta-panel.js button contract)
  r.refineLevel += 1;
  if (r.refineLevel >= 5) {
    r.tier += 1;
    r.refineLevel = 0;
  }
  return ok({
    tier: r.tier,
    refineLevel: r.refineLevel,
    multiplier: Number((1 + (r.tier - 1) * 0.25 + r.refineLevel * 0.10).toFixed(4)),
  });
}

/**
 * 3-to-1 targeted duplicate synthesis (upgrades 3 unlocked copies of affix@rarity -> 1 affix@nextRarity).
 */
export function synthesizeRunes(profile, payload = {}) {
  const r = ensureRunesState(profile);
  if (!r) return fail('invalid_profile');
  const parsed = parseRuneKey(payload.runeKey);
  if (!parsed) return fail('invalid_rune_key');
  const rIdx = RARITY_INDEX[parsed.rarity];
  if (rIdx >= RARITIES.length - 1) return fail('max_rarity');
  const nextRarity = RARITIES[rIdx + 1];
  const nextKey = makeRuneKey(parsed.affixId, nextRarity);
  if (!VALID_RUNE_KEY_SET.has(nextKey)) return fail('invalid_target_rarity');

  const entry = r.inventory[payload.runeKey];
  const unlocked = (entry?.qty || 0) - (entry?.lockedQty || 0);
  const ratio = 3;
  if (unlocked < ratio) return fail('insufficient_copies');

  const batches = payload.all ? Math.floor(unlocked / ratio) : 1;
  entry.qty -= batches * ratio;
  if (entry.qty <= 0) delete r.inventory[payload.runeKey];

  if (!r.inventory[nextKey]) r.inventory[nextKey] = { qty: 0, lockedQty: 0 };
  r.inventory[nextKey].qty += batches;
  return ok({ from: payload.runeKey, to: nextKey, crafted: batches });
}

export function setRuneWishlist(profile, bucketRaw, affixId) {
  const r = ensureRunesState(profile);
  if (!r) return fail('invalid_profile');
  const bucket = normalizeBucket(bucketRaw);
  if (!bucket) return fail('invalid_bucket');
  if (affixId === null || affixId === undefined || affixId === '') {
    r.wishlist[bucket] = null;
    return ok({ bucket, affixId: null });
  }
  const spec = RUNE_AFFIXES[affixId];
  if (!spec || spec.bucket !== bucket) return fail('invalid_wishlist_affix');
  r.wishlist[bucket] = affixId;
  return ok({ bucket, affixId });
}

/** Policy D drop roll helper (30% rate-up + guaranteed target on 3rd Mythic+ pull). */
export function resolveWishlistDrop(profile, rolledRarity, rngFn) {
  const r = ensureRunesState(profile);
  if (!r) return null;
  const rIdx = RARITY_INDEX[rolledRarity] ?? 0;
  const minIdx = RARITY_INDEX[RUNE_WISHLIST_POLICY.minRarity];
  if (rIdx < minIdx) return null;

  const targets = RUNE_BUCKET_ORDER
    .map((bk) => r.wishlist[bk])
    .filter((id) => id && VALID_RUNE_KEY_SET.has(makeRuneKey(id, rolledRarity)));
  if (!targets.length) return null;

  const nextPity = r.wishlistPity + 1;
  const hit = nextPity >= RUNE_WISHLIST_POLICY.hardPityThreshold
    || (typeof rngFn === 'function' ? rngFn() : Math.random()) < RUNE_WISHLIST_POLICY.rateUpChance;
  if (hit) {
    r.wishlistPity = 0;
    const pickIdx = targets.length === 1
      ? 0
      : Math.floor(((typeof rngFn === 'function' ? rngFn() : 0) % 1) * targets.length);
    return makeRuneKey(targets[clamp(pickIdx, 0, targets.length - 1)], rolledRarity);
  }
  r.wishlistPity = nextPity;
  return null;
}

/** Compute active 2pc/4pc tactical Gear Set bonuses from equipped standalone gear items. */
export function computeGearSetBonuses(profile) {
  const counts = {};
  const intrinsic = {};
  const equipped = profile?.gear?.equipped || {};
  const bag = Array.isArray(profile?.gear?.bag) ? profile.gear.bag : [];
  const byId = new Map();
  for (const item of bag) {
    if (item && item.id) byId.set(item.id, item);
  }
  for (const itemId of Object.values(equipped)) {
    const item = typeof itemId === 'string' ? byId.get(itemId) : itemId;
    const setId = item?.setId || item?.imprint?.setId;
    if (!setId || !Object.hasOwn(GEAR_SETS, setId)) continue;
    if (item.setId) intrinsic[setId] = (intrinsic[setId] || 0) + 1;
    else if (!getImprintAccess(profile, setId)?.basic) continue;
    counts[setId] = (counts[setId] || 0) + 1;
  }

  const active = [];
  const totals = {
    gunDmgPct: 0,
    critChance: 0,
    critDamage: 0,
    gunPierce: 0,
    reloadReduction: 0,
    steamBurstMult: 0,
    steamRadiusPct: 0,
    frostburnMaxStacks: 0,
    shatterMult: 0,
    overloadMult: 0,
    fireDmgPct: 0,
    iceDmgPct: 0,
    elecDmgPct: 0,
    energyDmgPct: 0,
    windDmgPct: 0,
    debuffDurationPct: 0,
    debuffDmgPct: 0,
    cdr: 0,
    ignoreResistChance: 0,
    eliteBossDmgPct: 0,
    highHpDmgPct: 0,
    overdriveChargePct: 0,
    wallHpPct: 0,
    wallImmunityHits: 0,
    wallPctDr: 0,
    waveHealPct: 0,
    wallCounterMult: 0,
  };

  for (const [setId, count] of Object.entries(counts)) {
    const def = GEAR_SETS[setId];
    if (count >= 2) {
      active.push({ setId, tier: 2, count });
      for (const [k, v] of Object.entries(def.bonus2)) {
        if (typeof v === 'number' && k in totals) totals[k] += v;
      }
    }
    if (count >= 4 && (intrinsic[setId] >= 4 || getImprintAccess(profile, setId)?.advanced)) {
      active.push({ setId, tier: 4, count });
      for (const [k, v] of Object.entries(def.bonus4)) {
        if (typeof v === 'number' && k in totals) totals[k] += v;
      }
    }
  }

  return { counts, active, totals };
}

/**
 * Compute aggregate stat contributions for the active Rune Page + empty-slot starter grace.
 */
export function computeRunePageBonuses(runesState) {
  const out = {
    flatAtk: 0,
    wallHp: 0,
    critChance: 0,
    critDamage: 0,
    cdr: 0,
    gunVolleyAdd: 0,
    gunVolleyDmgMod: 0,
    gunPierce: 0,
    allPierce: 0,
    openingExtraDrafts: 0,
    critMaxHpPct: 0,
    critMaxHpCapMult: 0,
    hitMaxHpPct: 0,
    hitMaxHpCapMult: 0,
    instakillChance: 0,
    instakillCapMult: 0,
    teleportChance: 0,
    wallImmunityHits: 0,
    wallCounterMult: 0,
    eliteKillHealPct: 0,
    killHealFlat: 0,
    waveHealPct: 0,
    eliteBossDmgPct: 0,
    early5WaveDmgPct: 0,
    highHpDmgPct: 0,
    perLearnedSkillDmgPct: 0,
    debuffDurationPct: 0,
    debuffDmgPct: 0,
    ignoreResistChance: 0,
    elemDmg: { physical: 0, fire: 0, ice: 0, electric: 0, wind: 0, energy: 0 },
    special: {
      thermoBurnSec: 0,
      arcPathParalyzeAtk: 0,
      windPctBurn: 0,
      thermoPctBurn: 0,
      elecPctBurn: 0,
      laserPctBurn: 0,
      freezeBurnStacks: 0,
    },
    filledSlots: 0,
    emptyGraceSlots: 0,
  };

  if (!runesState || !Array.isArray(runesState.pages) || !runesState.pages.length) return out;
  const page = runesState.pages[clamp(runesState.activePageIndex || 0, 0, runesState.pages.length - 1)];
  if (!page || !page.slots) return out;

  const refineMap = runesState.refine || {};
  for (const bk of RUNE_BUCKET_ORDER) {
    const meta = RUNE_BUCKETS[bk];
    const arr = Array.isArray(page.slots[bk]) ? page.slots[bk] : [];
    let filled = 0;
    for (let i = 0; i < meta.cap; i += 1) {
      const key = arr[i];
      const parsed = key ? parseRuneKey(key) : null;
      if (!parsed) continue;
      filled += 1;
      const rLv = Math.max(0, Math.floor(Number(refineMap[parsed.affixId]) || 0));
      const val = getRuneValue(parsed.affixId, parsed.rarity, rLv);
      const spec = RUNE_AFFIXES[parsed.affixId];
      switch (parsed.affixId) {
        case 'flat_atk': out.flatAtk += val; break;
        case 'crit_rate': out.critChance += val; break;
        case 'crit_dmg': out.critDamage += val; break;
        case 'skill_cdr': out.cdr += val; break;
        case 'gun_volley':
          out.gunVolleyAdd += spec.volleyAdd || 1;
          out.gunVolleyDmgMod += val;
          break;
        case 'gun_pierce': out.gunPierce += val; break;
        case 'all_pierce': out.allPierce += val; break;
        case 'opening_draft':
          out.openingExtraDrafts += val;
          if (rLv > 0) out.early5WaveDmgPct += rLv * 0.01;
          break;
        case 'crit_max_hp':
          out.critMaxHpPct += val;
          out.critMaxHpCapMult = Math.max(out.critMaxHpCapMult, getRuneCapMult(parsed.affixId, parsed.rarity, rLv));
          break;
        case 'hit_max_hp':
          out.hitMaxHpPct += val;
          out.hitMaxHpCapMult = Math.max(out.hitMaxHpCapMult, getRuneCapMult(parsed.affixId, parsed.rarity, rLv));
          break;
        case 'instakill':
          out.instakillChance += val;
          out.instakillCapMult = Math.max(out.instakillCapMult, getRuneCapMult(parsed.affixId, parsed.rarity, rLv));
          break;
        case 'teleport': out.teleportChance += val; break;
        case 'wall_immunity':
          out.wallImmunityHits += val;
          out.wallCounterMult = Math.max(out.wallCounterMult, spec.counterMult || 0.70);
          break;
        case 'elite_kill_heal': out.eliteKillHealPct += val; break;
        case 'kill_heal': out.killHealFlat += val; break;
        case 'wave_heal': out.waveHealPct += val; break;
        case 'elite_boss_dmg': out.eliteBossDmgPct += val; break;
        case 'early_5_dmg': out.early5WaveDmgPct += val; break;
        case 'high_hp_dmg': out.highHpDmgPct += val; break;
        case 'per_skill_dmg': out.perLearnedSkillDmgPct += val; break;
        case 'debuff_duration': out.debuffDurationPct += val; break;
        case 'debuff_dmg': out.debuffDmgPct += val; break;
        case 'ignore_resist': out.ignoreResistChance += val; break;
        case 'elem_phys_dmg': out.elemDmg.physical += val; break;
        case 'elem_fire_dmg': out.elemDmg.fire += val; break;
        case 'elem_ice_dmg': out.elemDmg.ice += val; break;
        case 'elem_elec_dmg': out.elemDmg.electric += val; break;
        case 'elem_wind_dmg': out.elemDmg.wind += val; break;
        case 'elem_energy_dmg': out.elemDmg.energy += val; break;
        case 'thermo_burn_zone': out.special.thermoBurnSec += val; break;
        case 'arc_path_paralyze': out.special.arcPathParalyzeAtk += val; break;
        case 'wind_pct_burn': out.special.windPctBurn += val; break;
        case 'thermo_pct_burn': out.special.thermoPctBurn += val; break;
        case 'elec_pct_burn': out.special.elecPctBurn += val; break;
        case 'laser_pct_burn': out.special.laserPctBurn += val; break;
        case 'freeze_burn_stacks': out.special.freezeBurnStacks += val; break;
        default: break;
      }
    }
    const empty = meta.cap - filled;
    out.filledSlots += filled;
    out.emptyGraceSlots += empty;
    if (empty > 0) {
      if (meta.grace.flatAtk) out.flatAtk += empty * meta.grace.flatAtk;
      if (meta.grace.wallHp) out.wallHp += empty * meta.grace.wallHp;
      if (meta.grace.cdr) out.cdr += empty * meta.grace.cdr;
      if (meta.grace.allElemDmg) {
        for (const el of Object.keys(out.elemDmg)) out.elemDmg[el] += empty * meta.grace.allElemDmg;
      }
    }
  }

  // Apply sanity caps & Crit Rate > 100% overflow -> 1:1.5 Crit DMG conversion
  if (out.critChance > 1.0) {
    out.critDamage += (out.critChance - 1.0) * 1.5;
    out.critChance = 1.0;
  }
  out.gunPierce = Math.min(out.gunPierce, RUNE_PAGE_CAPS.gun_pierce);
  out.allPierce = Math.min(out.allPierce, RUNE_PAGE_CAPS.all_pierce);
  out.wallImmunityHits = Math.min(out.wallImmunityHits, RUNE_PAGE_CAPS.wall_immunity);
  out.teleportChance = Math.min(out.teleportChance, RUNE_PAGE_CAPS.teleport);
  out.cdr = Math.min(out.cdr, RUNE_PAGE_CAPS.skill_cdr);
  out.openingExtraDrafts = Math.min(out.openingExtraDrafts, RUNE_PAGE_CAPS.opening_draft);
  out.gunVolleyAdd = Math.min(out.gunVolleyAdd, RUNE_PAGE_CAPS.gun_volley);
  out.critMaxHpPct = Math.min(out.critMaxHpPct, RUNE_PAGE_CAPS.crit_max_hp);
  out.hitMaxHpPct = Math.min(out.hitMaxHpPct, RUNE_PAGE_CAPS.hit_max_hp);
  out.instakillChance = Math.min(out.instakillChance, RUNE_PAGE_CAPS.instakill);
  return out;
}

function deepCloneSafe(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(deepCloneSafe);
  const out = {};
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    out[key] = deepCloneSafe(value[key]);
  }
  return out;
}

/**
 * Lossless, non-mutating, idempotent v4 -> v5 Universal Runes save migration.
 * - Converts legacy `gems.bag` + `gems.sockets` into compact stackable `runes.inventory`
 * - Preserves locked counts (`lockedQty`)
 * - Refunds uncommitted `gem.pendingWash` `washSolvent` costs
 * - Stages highest-rarity socketed runes onto Page I (`9/9/9/3`), overflow onto Page II + grants Essence
 * - Non-destructively keeps `profile.version` unchanged unless `bumpVersion: true` is passed
 */
export function migrateV4ToV5(inputProfile, options = {}) {
  if (!inputProfile || typeof inputProfile !== 'object') {
    return fail('invalid_profile');
  }
  const cloned = deepCloneSafe(inputProfile);

  // Strict idempotency: already-migrated profiles return untouched byte-identical clone
  if (cloned.migrationV5 && cloned.runes?.schemaVersion === RUNE_SCHEMA_VERSION) {
    return ok({ profile: cloned, alreadyMigrated: true, report: cloned.migrationV5 });
  }

  const runes = createDefaultRunesState();
  const bag = Array.isArray(cloned.gems?.bag) ? cloned.gems.bag : [];
  const sockets = cloned.gems?.sockets && typeof cloned.gems.sockets === 'object' ? cloned.gems.sockets : {};
  const socketedIds = new Set();
  for (const arr of Object.values(sockets)) {
    if (!Array.isArray(arr)) continue;
    for (const gid of arr) {
      if (typeof gid === 'string' && gid) socketedIds.add(gid);
    }
  }

  let totalGemsIn = 0;
  let migratedCount = 0;
  let quarantinedCount = 0;
  let refundedWashSolvent = 0;
  let grantedEssence = 0;
  const socketedCandidates = { mark: [], seal: [], glyph: [], quint: [] };
  let highestRarityIdx = 0;

  for (const gem of bag) {
    totalGemsIn += 1;
    if (!gem || typeof gem !== 'object') {
      quarantinedCount += 1;
      grantedEssence += 25;
      continue;
    }
    const affixId = typeof gem.affixId === 'string' ? gem.affixId : '';
    const rarity = typeof gem.rarity === 'string' ? gem.rarity : '';
    const key = makeRuneKey(affixId, rarity);
    if (!VALID_RUNE_KEY_SET.has(key)) {
      quarantinedCount += 1;
      grantedEssence += RUNE_ESSENCE_BY_RARITY[rarity] || 25;
      continue;
    }

    // Refund uncommitted wash preview solvent (caught in Sprint 9 audit!)
    if (gem.pendingWash && typeof gem.pendingWash === 'object') {
      refundedWashSolvent += LEGACY_WASH_SOLVENT_COST[rarity] || 0;
    }

    if (!runes.inventory[key]) runes.inventory[key] = { qty: 0, lockedQty: 0 };
    runes.inventory[key].qty += 1;
    if (gem.locked) runes.inventory[key].lockedQty += 1;
    migratedCount += 1;

    const rIdx = RARITY_INDEX[rarity] ?? 0;
    if (rIdx > highestRarityIdx) highestRarityIdx = rIdx;

    if (socketedIds.has(gem.id)) {
      const bucket = AFFIX_TO_BUCKET[affixId];
      socketedCandidates[bucket].push({ key, affixId, rarity, rIdx });
    }
  }

  // Place highest-rarity socketed runes onto Page I, overflow onto Page II + compensate Essence
  let overflowCount = 0;
  const page1 = runes.pages[0];
  const page2 = runes.pages[1];
  for (const bk of RUNE_BUCKET_ORDER) {
    const cap = RUNE_BUCKETS[bk].cap;
    const list = socketedCandidates[bk].sort((a, b) => b.rIdx - a.rIdx || a.key.localeCompare(b.key));
    let p1 = 0;
    let p2 = 0;
    for (const item of list) {
      if (p1 < cap) {
        page1.slots[bk][p1++] = item.key;
      } else {
        overflowCount += 1;
        grantedEssence += RUNE_ESSENCE_BY_RARITY[item.rarity] || 60;
        if (p2 < cap) page2.slots[bk][p2++] = item.key;
      }
    }
  }
  syncPageAllocFromSlots(page1);
  syncPageAllocFromSlots(page2);

  runes.tier = Math.max(1, highestRarityIdx + 1);
  runes.essence = grantedEssence;

  if (refundedWashSolvent > 0) {
    cloned.currencies = cloned.currencies && typeof cloned.currencies === 'object' ? cloned.currencies : {};
    cloned.currencies.washSolvent = Math.max(0, Math.floor(Number(cloned.currencies.washSolvent) || 0)) + refundedWashSolvent;
  }

  // Ensure standalone gear items have explicit nullable setId without altering existing stats
  if (Array.isArray(cloned.gear?.bag)) {
    for (const item of cloned.gear.bag) {
      if (item && typeof item === 'object' && !('setId' in item)) {
        item.setId = null;
      }
    }
  }

  if (options.stripLegacyGems) {
    delete cloned.gems;
  }
  if (options.bumpVersion) {
    cloned.version = RUNE_SCHEMA_VERSION;
  }

  const report = {
    fromVersion: Number(inputProfile.version) || 4,
    migratedAt: options.timestamp || '2026-12-08T00:00:00.000Z',
    totalGemsIn,
    migratedCount,
    overflowCount,
    quarantinedCount,
    refundedWashSolvent,
    grantedEssence,
  };
  cloned.runes = runes;
  cloned.migrationV5 = report;
  return ok({ profile: cloned, alreadyMigrated: false, report });
}
