/**
 * Fencefall v11 — Universal Runes (符文) & Standalone Gear Sets (装备套装) Data Catalog
 *
 * Mechanical architecture (3 clean, uncapped progression pillars — NO Masteries / 无天赋):
 *   1. Gear (装备): 6 standalone slots (helmet, armor, bracer, gloves, pants, boots) with
 *      continuous reinforce, rarity, sub-affixes, and 2pc/4pc tactical Set Bonuses. ZERO gem sockets.
 *   2. Runes (符文): S3/S4 LoL mechanical concept ONLY (universal 4-bucket stackable 30-slot page:
 *      9 Marks / 9 Seals / 9 Glyphs / 3 Quintessences, 3 free swappable preset pages, empty-slot
 *      starter stat grace, vertical synthesis + UNCAPPED refinement). NOT LoL's visual UI.
 *   3. Skills (技能): Existing 14 uncapped skills stay intact as the active/passive growth pillar.
 */
import { RARITIES, freezeDeep } from '../shared.js';
export const RARITY_INDEX = Object.freeze(Object.fromEntries(RARITIES.map((r, i) => [r, i])));
import { GEM_AFFIXES, getGemAffixValue, getGemAffixCapMult } from './meta-catalog.js';

export const RUNE_SCHEMA_VERSION = 5;
export const MAX_RUNE_PAGES = 8;
export const FREE_RUNE_PAGES = 3;
export const TOTAL_RUNE_SLOTS = 30;

export const RUNE_BUCKETS = freezeDeep({
  mark: {
    id: 'mark',
    pluralId: 'marks',
    cap: 9,
    color: '#dc2626',
    cvdColor: '#D95B00',
    code: 'MK',
    name: { en: 'Marks', zh: '红色印记' },
    role: { en: 'Offense & Penetration', zh: '攻击与穿透' },
    grace: { flatAtk: 1 },
  },
  seal: {
    id: 'seal',
    pluralId: 'seals',
    cap: 9,
    color: '#eab308',
    cvdColor: '#F0E442',
    code: 'SL',
    name: { en: 'Seals', zh: '黄色符印' },
    role: { en: 'Bastion & Survival', zh: '城墙与生存' },
    grace: { wallHp: 10 },
  },
  glyph: {
    id: 'glyph',
    pluralId: 'glyphs',
    cap: 9,
    color: '#38bdf8',
    cvdColor: '#66CCFF',
    code: 'GL',
    name: { en: 'Glyphs', zh: '蓝色雕纹' },
    role: { en: 'Skill & Element', zh: '技能与元素' },
    grace: { cdr: 0.003 },
  },
  quint: {
    id: 'quint',
    pluralId: 'quints',
    cap: 3,
    color: '#eae5dc',
    cvdColor: '#D474B4',
    code: 'QN',
    name: { en: 'Quintessences', zh: '大精华' },
    role: { en: 'Core Protocols', zh: '核心机制' },
    grace: { allElemDmg: 0.01 },
  },
});

export const RUNE_BUCKET_ORDER = Object.freeze(['mark', 'seal', 'glyph', 'quint']);

/**
 * Exact 100% mapping of all 36 live GEM_AFFIXES into the 4 universal Rune buckets.
 * Zero omissions; compresses 612 legacy (slot, affixId, rarity) triples -> 169 pairs (3.62x).
 */
export const AFFIX_TO_BUCKET = freezeDeep({
  // Marks (11 — Offense & Penetration)
  flat_atk: 'mark',
  crit_rate: 'mark',
  crit_dmg: 'mark',
  elite_boss_dmg: 'mark',
  high_hp_dmg: 'mark',
  early_5_dmg: 'mark',
  debuff_dmg: 'mark',
  ignore_resist: 'mark',
  gun_pierce: 'mark',
  all_pierce: 'mark',
  elem_phys_dmg: 'mark',

  // Seals (8 — Bastion, Recovery & Area Control)
  wall_immunity: 'seal',
  elite_kill_heal: 'seal',
  kill_heal: 'seal',
  wave_heal: 'seal',
  teleport: 'seal',
  thermo_burn_zone: 'seal',
  arc_path_paralyze: 'seal',
  freeze_burn_stacks: 'seal',

  // Glyphs (9 — CDR, Skill Tempo & Elemental Mastery)
  skill_cdr: 'glyph',
  debuff_duration: 'glyph',
  per_skill_dmg: 'glyph',
  opening_draft: 'glyph',
  elem_fire_dmg: 'glyph',
  elem_ice_dmg: 'glyph',
  elem_elec_dmg: 'glyph',
  elem_wind_dmg: 'glyph',
  elem_energy_dmg: 'glyph',

  // Quintessences (8 — Iconic Build-Defining Core Protocols)
  gun_volley: 'quint',
  crit_max_hp: 'quint',
  hit_max_hp: 'quint',
  instakill: 'quint',
  wind_pct_burn: 'quint',
  thermo_pct_burn: 'quint',
  elec_pct_burn: 'quint',
  laser_pct_burn: 'quint',
});

/** Sanity stacking caps (physics / invulnerability bounds) while damage/refinement stays uncapped. */
export const RUNE_PAGE_CAPS = freezeDeep({
  gun_pierce: 6,
  all_pierce: 18,
  wall_immunity: 90,
  teleport: 0.20,
  thermo_burn_zone: 24,
  freeze_burn_stacks: 60,
  skill_cdr: 0.70,
  opening_draft: 3,
  gun_volley: 3,
  crit_max_hp: 0.35,
  hit_max_hp: 0.20,
  instakill: 0.15,
  wind_pct_burn: 0.18,
  thermo_pct_burn: 0.12,
  elec_pct_burn: 0.15,
  laser_pct_burn: 0.06,
});

/** Legacy UI variant IDs emitted by src/ui/meta-panel.js mapped to canonical rune IDs. */
export const UI_VARIANT_TO_RUNE = freezeDeep({
  atk_pct: 'flat_atk',
  crit_rate: 'crit_rate',
  boss_dmg: 'elite_boss_dmg',
  wall_hp: 'wall_immunity',
  dmg_reduce: 'wave_heal',
  wall_regen: 'kill_heal',
  skill_dmg: 'per_skill_dmg',
  cdr: 'skill_cdr',
  elem_dmg: 'elem_fire_dmg',
  global_dmg: 'gun_volley',
  crit_dmg: 'crit_max_hp',
  xp_gain: 'instakill',
});

/** Build full 36-entry RUNE_AFFIXES catalog anchored verbatim to live GEM_AFFIXES. */
const _runeAffixes = {};
const _validPairs = [];
for (const affixId of Object.keys(GEM_AFFIXES)) {
  const src = GEM_AFFIXES[affixId];
  const bucket = AFFIX_TO_BUCKET[affixId] || 'mark';
  const minRarityIdx = RARITY_INDEX[src.minRarity] ?? 0;
  const rarities = [];
  for (let i = minRarityIdx; i < RARITIES.length; i += 1) {
    const rar = RARITIES[i];
    const v = getGemAffixValue(affixId, rar);
    if (v !== null && v !== undefined) {
      rarities.push(rar);
      _validPairs.push(`${affixId}@${rar}`);
    }
  }
  _runeAffixes[affixId] = {
    id: affixId,
    bucket,
    minRarity: src.minRarity,
    validRarities: rarities,
    weight: src.weight ?? 1,
    unit: src.unit || 'pct',
    values: Array.isArray(src.values) ? [...src.values] : [],
    capMults: Array.isArray(src.capMults) ? [...src.capMults] : null,
    volleyAdd: src.volleyAdd || 0,
    counterMult: src.counterMult || 0,
    pageCap: RUNE_PAGE_CAPS[affixId] ?? null,
    name: src.name,
    desc: src.desc,
  };
}

export const RUNE_AFFIXES = freezeDeep(_runeAffixes);
export const RUNE_AFFIX_IDS = Object.freeze(Object.keys(_runeAffixes));
export const VALID_RUNE_KEYS = Object.freeze(_validPairs);
export const VALID_RUNE_KEY_SET = new Set(_validPairs);

/** Legacy washSolvent refund table (mirrors progression.js washGem preview costs). */
export const LEGACY_WASH_SOLVENT_COST = freezeDeep({
  common: 0,
  fine: 0,
  rare: 0,
  epic: 1,
  legendary: 2,
  mythic: 4,
  supreme: 8,
});

/** Essence salvage value per rarity (also used for overflow/quarantine compensation). */
export const RUNE_ESSENCE_BY_RARITY = freezeDeep({
  common: 10,
  fine: 25,
  rare: 60,
  epic: 150,
  legendary: 350,
  mythic: 750,
  supreme: 1600,
});

/**
 * Uncapped vertical refinement multiplier (Sprint 11 formula, zero hard cap!).
 *   refineLv = 0 -> 1.0000x (exact parity with live v4 GEM_AFFIXES values[])
 *   refineLv = 9 (R10) -> 1.4500x
 *   refineLv = 49 (R50) -> 4.3555x
 */
export function getRuneRefineMultiplier(refineLv = 0) {
  const d = Math.max(0, Math.min(9999, Math.floor(Number(refineLv) || 0)));
  if (d === 0) return 1;
  return (1 + 0.05 * d) * Math.pow(1.06, Math.floor(d / 10));
}

/** Uncapped per-step refinement cost at current refineLv (0-indexed). */
export function getRuneRefineCost(refineLv = 0) {
  const d = Math.max(0, Math.min(9999, Math.floor(Number(refineLv) || 0)));
  const nextRank = d + 1;
  return {
    essence: Math.round(12 + 8 * d + 0.95 * d * d),
    coins: Math.round(180 * Math.pow(1.085, Math.min(d, 140)) + 120 * d),
    cores: nextRank % 10 === 0 ? Math.floor(nextRank / 10) : 0,
  };
}

/** Exact refined value of one Rune copy at (affixId, rarity, refineLv). */
export function getRuneValue(affixId, rarity, refineLv = 0) {
  const base = getGemAffixValue(affixId, rarity);
  if (base === null || base === undefined) return 0;
  const lv = Math.max(0, Math.min(9999, Math.floor(Number(refineLv) || 0)));
  if (lv === 0) return base;
  if (affixId === 'gun_volley') {
    // Base volleyAdd stays +1; signed DMG mod climbs smoothly upward with refinement
    return base + lv * 0.015;
  }
  if (affixId === 'opening_draft') {
    return base;
  }
  return base * getRuneRefineMultiplier(lv);
}

export function getRuneCapMult(affixId, rarity, refineLv = 0) {
  const base = getGemAffixCapMult(affixId, rarity);
  if (!base) return 0;
  return base * getRuneRefineMultiplier(refineLv);
}

/** Policy D Wishlist rate-up configuration (30% chance on Mythic+, guaranteed on 3rd). */
export const RUNE_WISHLIST_POLICY = freezeDeep({
  rateUpChance: 0.30,
  hardPityThreshold: 3,
  minRarity: 'mythic',
});

/**
 * 6 Standalone Gear (装备) Tactical Sets — 2-piece & 4-piece bonuses.
 * Allows 4pc + 2pc or 2pc + 2pc + 2pc across the 6 existing GEAR_SLOTS.
 */
export const GEAR_SETS = freezeDeep({
  vanguard_ballistics: {
    id: 'vanguard_ballistics',
    name: { en: 'Vanguard Ballistics', zh: '先锋弹道' },
    bonus2: { gunDmgPct: 0.18, critChance: 0.06 },
    bonus4: { gunPierce: 1, critDamage: 0.35, reloadReduction: 0.20, autoCritEveryVolley: 6 },
    desc2: { en: 'Gun DMG +18%, Crit Rate +6%', zh: '枪械伤害 +18%，暴击率 +6%' },
    desc4: { en: 'Gun Pierce +1, Crit DMG +35%, Reload -20%', zh: '枪械穿透 +1，暴击伤害 +35%，换弹 -20%' },
  },
  pyroclast_ordnance: {
    id: 'pyroclast_ordnance',
    name: { en: 'Pyroclast Ordnance', zh: '焦土军械' },
    bonus2: { fireDmgPct: 0.24, debuffDurationPct: 0.20 },
    bonus4: { burnTickSpeedPct: 0.25, steamBurstMult: 0.60 },
    desc2: { en: 'Fire DMG +24%, Debuff Duration +20%', zh: '火焰伤害 +24%，异常时长 +20%' },
    desc4: { en: 'Burn ticks +25% faster, Steam Shock +60%', zh: '灼烧频率 +25%，温差爆发 +60%' },
  },
  cryo_containment: {
    id: 'cryo_containment',
    name: { en: 'Cryo Containment', zh: '极寒封锁' },
    bonus2: { iceDmgPct: 0.24, debuffDmgPct: 0.15 },
    bonus4: { frostburnMaxStacks: 2, shatterMult: 0.65 },
    desc2: { en: 'Ice DMG +24%, Debuffed DMG +15%', zh: '冰霜伤害 +24%，异常增伤 +15%' },
    desc4: { en: 'Frostburn +2 stacks, Shatter +65%', zh: '冻伤上限 +2 层，碎冰爆发 +65%' },
  },
  tesla_grid: {
    id: 'tesla_grid',
    name: { en: 'Voltaic Lattice', zh: '弧光矩阵' },
    bonus2: { elecDmgPct: 0.22, energyDmgPct: 0.22, cdr: 0.05 },
    bonus4: { ignoreResistChance: 0.12, overloadMult: 0.55 },
    desc2: { en: 'Electric & Energy +22%, CDR +5%', zh: '电磁与能量 +22%，冷却 -5%' },
    desc4: { en: 'Ignore Resist +12%, Overload +55%', zh: '无视抗性 +12%，超载溅射 +55%' },
  },
  tempest_recon: {
    id: 'tempest_recon',
    name: { en: 'Tempest Recon', zh: '飓风斥候' },
    bonus2: { windDmgPct: 0.24, eliteBossDmgPct: 0.22 },
    bonus4: { highHpDmgPct: 0.20, overdriveChargePct: 0.15 },
    desc2: { en: 'Wind DMG +24%, Elite/Boss +22%', zh: '风系伤害 +24%，精英/首领 +22%' },
    desc4: { en: 'High-HP DMG +20%, Overdrive +15%', zh: '高血量增伤 +20%，过载充能 +15%' },
  },
  aegis_bastion: {
    id: 'aegis_bastion',
    name: { en: 'Aegis Bastion', zh: '铁壁要塞' },
    bonus2: { wallHpPct: 0.22, wallImmunityHits: 3 },
    bonus4: { wallPctDr: 0.06, waveHealPct: 0.02, wallCounterMult: 0.35 },
    desc2: { en: 'Wall HP +22%, Wall Immunity +3 hits', zh: '城墙生命 +22%，前 3 次免疫' },
    desc4: { en: 'Wall DR +6%, Wave Heal +2%, Counter +35%', zh: '城墙减伤 +6%，波次回血 +2%，反击 +35%' },
  },
});

export const GEAR_SET_IDS = Object.freeze(Object.keys(GEAR_SETS));

export function parseRuneKey(key) {
  if (typeof key !== 'string') return null;
  const idx = key.indexOf('@');
  if (idx <= 0 || idx === key.length - 1) return null;
  const affixId = key.slice(0, idx);
  const rarity = key.slice(idx + 1);
  if (!RUNE_AFFIXES[affixId] || RARITY_INDEX[rarity] === undefined) return null;
  if (!VALID_RUNE_KEY_SET.has(key)) return null;
  return { affixId, rarity, bucket: RUNE_AFFIXES[affixId].bucket };
}

export function makeRuneKey(affixId, rarity) {
  return `${affixId}@${rarity}`;
}
