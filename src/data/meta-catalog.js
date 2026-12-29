import {
  ACTIVE_SKILL_IDS,
  CURRENCIES,
  DAMAGE_TYPES,
  GEAR_SLOTS,
  RARITIES,
  SKILL_IDS,
  TOTAL_STAGES,
  clamp,
  freezeDeep,
} from '../shared.js';

export {
  ACTIVE_SKILL_IDS,
  CURRENCIES,
  DAMAGE_TYPES,
  GEAR_SLOTS,
  RARITIES,
  SKILL_IDS,
};

export const COMMANDER_MAX_LEVEL = 150;
export const GEAR_SLOT_MAX_LEVEL = 150;
export const BASTION_MAX_LEVEL = 120;
export const GEM_SOCKETS_PER_SLOT = 5;
export const TOTAL_GEM_SOCKETS = GEAR_SLOTS.length * GEM_SOCKETS_PER_SLOT;
export const SYNTHESIS_COUNT = 5;
export const PATROL_MAX_HOURS = 12;
export const MAX_SWEEPS_PER_DAY = 3;
export const GUN_MAX_META_LEVEL = 30;
export const SKILL_MAX_META_LEVEL = 31;
export const CHAPTER_CHEST_MILESTONES = Object.freeze([10, 20, 30]);
export const STAGE_KEY_MILESTONE_STEP = 5;

export const LEFT_GEAR_SLOTS = Object.freeze(['helmet', 'armor', 'boots']);
export const RIGHT_GEAR_SLOTS = Object.freeze(['bracer', 'gloves', 'pants']);

export const GEM_BUCKET_ORDER = Object.freeze(['mark', 'seal', 'glyph', 'quint']);
export const GEM_PAGE_COUNT = 3;
// V14 import/export also accepts additional legacy presets. Keep every
// socket protected even when a page is outside the three route bindings.
export const GEM_IMPORT_PAGE_LIMIT = 8;
export const TOTAL_GEM_PAGE_SOCKETS = 18;

export const GEM_BUCKET_INFO = freezeDeep({
  mark: {
    id: 'mark',
    cap: 5,
    code: 'MK',
    shape: 'diamond',
    glyph: '◆',
    color: '#cbd5e1',
    name: { en: 'Diamond Marks', zh: '菱形印记' },
    shortName: { en: 'Diamond', zh: '菱形' },
    role: { en: 'ATK · Crit · Pierce', zh: '攻击 · 暴击 · 穿透' },
  },
  seal: {
    id: 'seal',
    cap: 5,
    code: 'SL',
    shape: 'shield',
    glyph: '⬡',
    color: '#cbd5e1',
    name: { en: 'Shield Seals', zh: '盾形符印' },
    shortName: { en: 'Shield', zh: '盾形' },
    role: { en: 'Wall · Heal · Control', zh: '防线 · 回复 · 控制' },
  },
  glyph: {
    id: 'glyph',
    cap: 5,
    code: 'GL',
    shape: 'triangle',
    glyph: '▲',
    color: '#cbd5e1',
    name: { en: 'Prism Glyphs', zh: '三角雕纹' },
    shortName: { en: 'Prism', zh: '三角' },
    role: { en: 'CDR/ASPD · Elem · Skill', zh: '冷却攻速 · 元素 · 技能' },
  },
  quint: {
    id: 'quint',
    cap: 3,
    code: 'QN',
    shape: 'star',
    glyph: '✦',
    color: '#cbd5e1',
    name: { en: 'Star Cores', zh: '星核精华' },
    shortName: { en: 'Star Core', zh: '星核' },
    role: { en: 'Volley · %HP · Execute', zh: '齐射 · 百分比 · 秒杀' },
  },
});

export const GEAR_SLOT_INFO = freezeDeep({
  helmet: {
    id: 'helmet',
    side: 'left',
    atkWeight: 5 / 24,
    hpWeight: 0,
    hasWallHp: false,
    specialtyStat: 'critChance',
    specialtyPerLv: 0.001,
    specialtyUnit: '%',
    name: { en: 'Fire-Control Optics', zh: '火控瞄具' },
    role: { en: 'Precision optics & weakpoint tracking', zh: '精密弱点索敌，强化额外提升暴击率' },
    specialtyLabel: { en: 'Crit Rate', zh: '暴击率' },
  },
  armor: {
    id: 'armor',
    side: 'left',
    atkWeight: 3 / 24,
    hpWeight: 45 / 120,
    hasWallHp: true,
    specialtyStat: 'wallFlatDr',
    specialtyPerLv: 2,
    specialtyUnit: 'flat',
    name: { en: 'Armored Gunshield', zh: '装甲护盾架' },
    role: { en: 'Heavy sloped turret armor & blast shield', zh: '重型防爆炮盾，强化额外提升防线减伤' },
    specialtyLabel: { en: 'Flat DR', zh: '固定减伤' },
  },
  bracer: {
    id: 'bracer',
    side: 'right',
    atkWeight: 5 / 24,
    hpWeight: 0,
    hasWallHp: false,
    specialtyStat: 'gunDmgPct',
    specialtyPerLv: 0.004,
    specialtyUnit: '%',
    name: { en: 'Rotary Barrels', zh: '旋转枪管组' },
    role: { en: 'Rifled multi-barrel Gatling cluster', zh: '多管重型枪管，强化额外提升枪械伤害' },
    specialtyLabel: { en: 'Gun DMG', zh: '枪械伤害' },
  },
  gloves: {
    id: 'gloves',
    side: 'right',
    atkWeight: 6 / 24,
    hpWeight: 0,
    hasWallHp: false,
    specialtyStat: 'cdr',
    specialtyPerLv: 0.0015,
    specialtyUnit: '%',
    name: { en: 'Rotary Drive Motor', zh: '电机驱动器' },
    role: { en: 'High-torque rotary motor & fire-rate servo', zh: '高扭矩转速电机，强化额外提升射速与冷却缩减' },
    specialtyLabel: { en: 'Fire Rate / CDR', zh: '射速/冷却' },
  },
  pants: {
    id: 'pants',
    side: 'right',
    atkWeight: 3 / 24,
    hpWeight: 40 / 120,
    hasWallHp: true,
    specialtyStat: 'eliteBossDmgPct',
    specialtyPerLv: 0.004,
    specialtyUnit: '%',
    magPerLevels: 5,
    name: { en: 'Belt Ammo Drum', zh: '弹链供弹箱' },
    role: { en: 'Armor-piercing linked ammo hopper', zh: '高容穿甲弹链箱，强化提升首领增伤与弹匣容量' },
    specialtyLabel: { en: 'Elite/Boss DMG', zh: '首领增伤' },
  },
  boots: {
    id: 'boots',
    side: 'left',
    atkWeight: 2 / 24,
    hpWeight: 35 / 120,
    hasWallHp: true,
    specialtyStat: 'critDamage',
    specialtyPerLv: 0.005,
    specialtyUnit: '%',
    name: { en: 'Hydraulic Stabilizer', zh: '液压稳座' },
    role: { en: 'Recoil-damping turret pedestal', zh: '液压制退基座，强化额外提升暴击伤害' },
    specialtyLabel: { en: 'Crit DMG', zh: '暴击伤害' },
  },
});

export const RARITY_INFO = freezeDeep({
  common: {
    id: 'common',
    index: 0,
    mult: 1.0,
    color: '#cbd5e1',
    bg: 'rgba(148, 163, 184, 0.16)',
    subAffixCount: 0,
    washCost: 0,
    name: { en: 'Common', zh: '普通' },
    gearName: { en: 'Common', zh: '普通' },
  },
  fine: {
    id: 'fine',
    index: 1,
    mult: 1.35,
    color: '#4ade80',
    bg: 'rgba(74, 222, 128, 0.16)',
    subAffixCount: 1,
    washCost: 0,
    name: { en: 'Fine', zh: '精良' },
    gearName: { en: 'Fine', zh: '精良' },
  },
  rare: {
    id: 'rare',
    index: 2,
    mult: 1.8,
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)',
    subAffixCount: 1,
    washCost: 0,
    name: { en: 'Rare', zh: '稀有' },
    gearName: { en: 'Excellent', zh: '卓越' },
  },
  epic: {
    id: 'epic',
    index: 3,
    mult: 2.45,
    color: '#c084fc',
    bg: 'rgba(192, 132, 252, 0.18)',
    subAffixCount: 2,
    washCost: 1,
    name: { en: 'Epic', zh: '史诗' },
    gearName: { en: 'Perfect', zh: '完美' },
  },
  legendary: {
    id: 'legendary',
    index: 4,
    mult: 3.35,
    color: '#fb923c',
    bg: 'rgba(251, 146, 60, 0.18)',
    subAffixCount: 2,
    washCost: 2,
    name: { en: 'Legendary', zh: '传奇' },
    gearName: { en: 'Legendary', zh: '传说' },
  },
  mythic: {
    id: 'mythic',
    index: 5,
    mult: 4.6,
    color: '#f43f5e',
    bg: 'rgba(244, 63, 94, 0.2)',
    subAffixCount: 3,
    washCost: 4,
    name: { en: 'Mythic', zh: '绝世' },
    gearName: { en: 'Mythic', zh: '绝世' },
  },
  supreme: {
    id: 'supreme',
    index: 6,
    mult: 6.4,
    color: '#fbbf24',
    bg: 'linear-gradient(135deg, rgba(251,191,36,0.28), rgba(244,63,94,0.24), rgba(56,189,248,0.28))',
    subAffixCount: 3,
    washCost: 8,
    name: { en: 'Supreme', zh: '至尊' },
    gearName: { en: 'Supreme', zh: '至尊' },
  },
});

export const RARITY_INDEX = Object.freeze({
  common: 0,
  fine: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
  mythic: 5,
  supreme: 6,
});

export const NEXT_RARITY = Object.freeze({
  common: 'fine',
  fine: 'rare',
  rare: 'epic',
  epic: 'legendary',
  legendary: 'mythic',
  mythic: 'supreme',
  supreme: null,
});

export function getRarityMultiplier(rarity) {
  return RARITY_INFO[rarity]?.mult ?? 1.0;
}

export function getRarityColor(rarity) {
  return RARITY_INFO[rarity]?.color ?? '#cbd5e1';
}

// Tier-free parts progression: part base stats scale strictly by Rarity + Slot Reinforcement.
// Kept as a uniform flat baseline (24 ATK / 120 HP across 6 Common parts) for legacy callers.
const BASE_GEAR_TOTAL_ATK = 24;
const BASE_GEAR_TOTAL_HP = 120;
const gearTierMap = {};
const gearTierList = [];
for (let tier = 1; tier <= 20; tier += 1) {
  const t = tier - 1;
  const entry = {
    tier: 1,
    code: '',
    name: { en: '', zh: '' },
    minStage: t * 10 + 1,
    maxStage: tier * 10,
    totalBaseAtk: BASE_GEAR_TOTAL_ATK,
    totalBaseHp: BASE_GEAR_TOTAL_HP,
  };
  gearTierMap[tier] = entry;
  gearTierList.push(entry);
}
export const GEAR_TIERS = freezeDeep(gearTierMap);
export const GEAR_TIER_LIST = freezeDeep(gearTierList);

export function getGearBaseStats(slot, _tierIgnored = 1, rarity = 'common') {
  const slotInfo = GEAR_SLOT_INFO[slot];
  const mult = getRarityMultiplier(rarity);
  if (!slotInfo) return { baseAtk: 0, baseHp: 0 };
  const baseAtk = Math.max(1, Math.round(BASE_GEAR_TOTAL_ATK * slotInfo.atkWeight * mult));
  const baseHp = slotInfo.hasWallHp
    ? Math.max(10, Math.round(BASE_GEAR_TOTAL_HP * slotInfo.hpWeight * mult))
    : 0;
  return { baseAtk, baseHp };
}

export const GEAR_SUB_AFFIXES = freezeDeep([
  {
    id: 'sub_gun_dmg',
    stat: 'gunDmgPct',
    unit: '%',
    values: [0, 0.03, 0.05, 0.08, 0.12, 0.16, 0.22],
    name: { en: 'Gun DMG', zh: '枪械伤害' },
  },
  {
    id: 'sub_crit_dmg',
    stat: 'critDamage',
    unit: '%',
    values: [0, 0.05, 0.08, 0.12, 0.18, 0.25, 0.34],
    name: { en: 'Crit DMG', zh: '暴击伤害' },
  },
  {
    id: 'sub_crit_rate',
    stat: 'critChance',
    unit: '%',
    values: [0, 0.01, 0.015, 0.02, 0.03, 0.04, 0.05],
    name: { en: 'Crit Rate', zh: '暴击率' },
  },
  {
    id: 'sub_elite_dmg',
    stat: 'eliteBossDmgPct',
    unit: '%',
    values: [0, 0.04, 0.07, 0.11, 0.16, 0.22, 0.30],
    name: { en: 'Elite/Boss DMG', zh: '对精英/首领增伤' },
  },
  {
    id: 'sub_wall_hp',
    stat: 'wallMaxHp',
    unit: '',
    values: [0, 60, 140, 280, 520, 900, 1500],
    name: { en: 'Wall HP', zh: '防线生命' },
  },
  {
    id: 'sub_flat_atk',
    stat: 'baseAtk',
    unit: '',
    values: [0, 8, 18, 35, 65, 110, 180],
    name: { en: 'ATK', zh: '攻击力' },
  },
  {
    id: 'sub_elem_fire',
    stat: 'elem_fire',
    unit: '%',
    values: [0, 0.04, 0.07, 0.11, 0.16, 0.22, 0.30],
    name: { en: 'Fire DMG', zh: '火系伤害' },
  },
  {
    id: 'sub_elem_ice',
    stat: 'elem_ice',
    unit: '%',
    values: [0, 0.04, 0.07, 0.11, 0.16, 0.22, 0.30],
    name: { en: 'Ice DMG', zh: '冰系伤害' },
  },
  {
    id: 'sub_elem_elec',
    stat: 'elem_electric',
    unit: '%',
    values: [0, 0.04, 0.07, 0.11, 0.16, 0.22, 0.30],
    name: { en: 'Electric DMG', zh: '电系伤害' },
  },
  {
    id: 'sub_elem_wind',
    stat: 'elem_wind',
    unit: '%',
    values: [0, 0.04, 0.07, 0.11, 0.16, 0.22, 0.30],
    name: { en: 'Wind DMG', zh: '风系伤害' },
  },
  {
    id: 'sub_elem_energy',
    stat: 'elem_energy',
    unit: '%',
    values: [0, 0.04, 0.07, 0.11, 0.16, 0.22, 0.30],
    name: { en: 'Energy DMG', zh: '能量伤害' },
  },
  {
    id: 'sub_elem_phys',
    stat: 'elem_physical',
    unit: '%',
    values: [0, 0.04, 0.07, 0.11, 0.16, 0.22, 0.30],
    name: { en: 'Physical DMG', zh: '物理伤害' },
  },
]);

export const GEAR_SUB_AFFIX_MAP = freezeDeep(
  Object.fromEntries(GEAR_SUB_AFFIXES.map((entry) => [entry.id, entry]))
);

// Legacy saves can contain custom base stats and older names for the
// same affix. Keep generous headroom above authentic item values while
// leaving enough room for six gear slots, multipliers and combat totals.
export const GEAR_FLAT_LIMIT = 1e6;
export function gearAffixSpec(affix) {
  if (!affix || typeof affix !== 'object' || typeof affix.id !== 'string'
      || Object.hasOwn(Object.prototype, affix.id) || affix.id === 'prototype') return null;
  const spec = Object.hasOwn(GEAR_SUB_AFFIX_MAP, affix.id)
    ? GEAR_SUB_AFFIX_MAP[affix.id] : GEAR_SUB_AFFIXES.find((entry) => entry.stat === affix.stat);
  if (!spec || spec.stat !== affix.stat || !Number.isFinite(affix.value) || affix.value < 0
      || affix.value > (spec.unit === '%' ? 1 : GEAR_FLAT_LIMIT)) return null;
  return spec;
}

// Slot-bound reinforcement (Lv.0–150, capped at Commander Lv).
// Carries the full vertical stat curve cleanly now that T1–T20 gear tiers are eliminated.
export function getSlotReinforceAtk(level) {
  const lv = clamp(Math.floor(Number(level) || 0), 0, GEAR_SLOT_MAX_LEVEL);
  return Math.round(lv * (4 + 0.045 * lv));
}

export function getSlotReinforceHp(slot, level) {
  if (!GEAR_SLOT_INFO[slot]?.hasWallHp) return 0;
  const lv = clamp(Math.floor(Number(level) || 0), 0, GEAR_SLOT_MAX_LEVEL);
  return Math.round(lv * (24 + 0.55 * lv));
}

export function getSlotReinforceBonus(slot, level) {
  const lv = clamp(Math.floor(Number(level) || 0), 0, GEAR_SLOT_MAX_LEVEL);
  const info = GEAR_SLOT_INFO[slot];
  const bonus = {
    atk: getSlotReinforceAtk(lv),
    hp: getSlotReinforceHp(slot, lv),
    critChance: 0,
    critDamage: 0,
    gunDmgPct: 0,
    cdr: 0,
    wallFlatDr: 0,
    eliteBossDmgPct: 0,
    gunMagBonus: 0,
  };
  if (!info || lv <= 0) return bonus;
  const raw = Math.round(lv * info.specialtyPerLv * 10000) / 10000;
  if (info.specialtyStat && Object.hasOwn(bonus, info.specialtyStat)) {
    bonus[info.specialtyStat] = info.specialtyUnit === 'flat' ? Math.round(raw) : raw;
  }
  if (info.magPerLevels > 0) {
    bonus.gunMagBonus = Math.floor(lv / info.magPerLevels);
  }
  return bonus;
}

export function getSlotReinforceCost(currentLevel) {
  const lv = clamp(Math.floor(Number(currentLevel) || 0), 0, GEAR_SLOT_MAX_LEVEL);
  // Keep the first fifteen reinforcement levels and the blueprint curve.
  // Ease the late six-slot coin bottleneck while keeping every step dearer.
  const late = Math.max(0, lv - 15);
  return {
    coins: Math.round(60 + 35 * lv + 2.6 * lv * lv - 0.8 * late * late),
    blueprints: Math.max(1, Math.round(1 + 0.45 * lv + 0.008 * lv * lv)),
  };
}

export function getGearForgeCost(_tierIgnored, currentRarity) {
  const rar = typeof _tierIgnored === 'string' && RARITY_INDEX[_tierIgnored] != null ? _tierIgnored : currentRarity;
  const idx = RARITY_INDEX[rar];
  if (idx == null || idx >= RARITIES.length - 1) return null;
  const stoneBase = [4, 10, 22, 45, 90, 180][idx];
  const coinBase = [120, 320, 750, 1800, 4200, 9600][idx];
  return {
    forgingStones: stoneBase,
    coins: coinBase,
  };
}

export function getGearSalvageYield(_tierIgnored, rarity) {
  const rar = typeof _tierIgnored === 'string' && RARITY_INDEX[_tierIgnored] != null ? _tierIgnored : rarity;
  const idx = RARITY_INDEX[rar] ?? 0;
  const stoneBase = [1, 2, 4, 8, 16, 32, 64][idx];
  const coinBase = [25, 55, 110, 240, 520, 1100, 2400][idx];
  return {
    forgingStones: Math.max(1, stoneBase),
    coins: coinBase,
  };
}

// =============================================================================
// Full Iconic Gem Affix Catalog (36 authentic 《向僵尸开炮》 affixes)
// Values arrays are indexed by RARITIES: [common, fine, rare, epic, legendary, mythic, supreme]
// =============================================================================
const ALL_SLOTS = GEAR_SLOTS;

export const GEM_AFFIXES = freezeDeep({
  gun_volley: {
    id: 'gun_volley',
    eligibleSlots: ['armor'],
    minRarity: 'rare',
    weight: 0.75,
    volleyAdd: 1,
    values: [null, null, -0.30, -0.20, -0.10, 0, 0.10],
    unit: 'volley',
    name: { en: 'Gun Volley +1', zh: '枪械齐射+1' },
    desc: {
      en: 'Fire +1 parallel bullet per volley (gun DMG modifier by rarity).',
      zh: '枪械齐射 +1（按品质附带枪械伤害修正）。',
    },
  },
  gun_pierce: {
    id: 'gun_pierce',
    eligibleSlots: ['helmet', 'gloves'],
    minRarity: 'rare',
    weight: 0.85,
    pierceAdd: 1,
    values: [null, null, -0.10, 0, 0.05, 0.12, 0.20],
    unit: 'pierce',
    name: { en: 'Gun Pierce +1', zh: '枪械穿透+1' },
    desc: {
      en: 'Gun rounds gain +1 pierce (gun DMG modifier by rarity).',
      zh: '枪械子弹穿透 +1（按品质附带枪械伤害修正）。',
    },
  },
  all_pierce: {
    id: 'all_pierce',
    eligibleSlots: ['pants', 'gloves'],
    minRarity: 'legendary',
    weight: 0.7,
    values: [null, null, null, null, 1, 2, 3],
    unit: 'int',
    name: { en: 'All Penetration +X', zh: '全穿透技能穿透+X' },
    desc: {
      en: 'All penetrating skills & bullets gain +X pierce.',
      zh: '所有穿透属性技能与枪械穿透次数 +X。',
    },
  },
  opening_draft: {
    id: 'opening_draft',
    eligibleSlots: ['helmet'],
    minRarity: 'mythic',
    weight: 0.45,
    values: [null, null, null, null, null, 1, 1],
    unit: 'int',
    name: { en: 'Opening Extra Skill Pick', zh: '开局立即多选1次技能' },
    desc: {
      en: 'Start every stage with +1 instant 3-pick skill draft.',
      zh: '每关开局立即额外获得 1 次三选一技能机会。',
    },
  },
  crit_rate: {
    id: 'crit_rate',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 1.0,
    values: [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07],
    unit: '%',
    name: { en: 'Crit Rate', zh: '暴击率' },
    desc: {
      en: 'Increase global critical strike chance by +X%.',
      zh: '全局暴击率提升 +X%。',
    },
  },
  crit_dmg: {
    id: 'crit_dmg',
    eligibleSlots: ['pants', 'gloves'],
    minRarity: 'common',
    weight: 1.0,
    values: [0.10, 0.15, 0.20, 0.28, 0.38, 0.50, 0.65],
    unit: '%',
    name: { en: 'Crit DMG', zh: '暴击伤害' },
    desc: {
      en: 'Increase global critical strike damage by +X%.',
      zh: '全局暴击伤害提升 +X%。',
    },
  },
  crit_max_hp: {
    id: 'crit_max_hp',
    eligibleSlots: ['bracer', 'pants', 'gloves'],
    minRarity: 'mythic',
    weight: 0.65,
    values: [null, null, null, null, null, 0.06, 0.08],
    capMults: [null, null, null, null, null, 4.0, 5.0],
    unit: '%hp',
    name: { en: 'Crit Max-HP Shred', zh: '暴百（暴击追加最大HP%）' },
    desc: {
      en: 'Crits deal bonus % target Max HP damage (capped at 400%/500% ATK).',
      zh: '暴击时额外造成目标最大生命值百分比伤害（上限 400%/500% 攻击力）。',
    },
  },
  hit_max_hp: {
    id: 'hit_max_hp',
    eligibleSlots: ['helmet'],
    minRarity: 'supreme',
    weight: 0.55,
    values: [null, null, null, null, null, null, 0.04],
    capMults: [null, null, null, null, null, null, 3.0],
    unit: '%hp',
    name: { en: 'Hit Max-HP Shred', zh: '头百（命中追加最大HP%）' },
    desc: {
      en: 'Every hit deals +4% target Max HP bonus damage (capped at 300% ATK).',
      zh: '每次命中追加目标 4% 最大生命值伤害（上限 300% 攻击力）。',
    },
  },
  instakill: {
    id: 'instakill',
    eligibleSlots: ['pants'],
    minRarity: 'legendary',
    weight: 0.65,
    values: [null, null, null, null, 0.01, 0.02, 0.03],
    capMults: [null, null, null, null, 2500, 5000, 10000],
    unit: '%',
    name: { en: 'Execute regular foes', zh: '秒杀普通敌人' },
    desc: {
      en: 'Chance on hit to execute non-Elite/Boss zombies (up to 2500×/5000×/10000× ATK).',
      zh: '造成伤害时有概率秒杀普通怪物（伤害上限 2500×/5000×/10000× 攻击力）。',
    },
  },
  teleport: {
    id: 'teleport',
    eligibleSlots: ['boots'],
    minRarity: 'epic',
    weight: 0.75,
    values: [null, null, null, 0.01, 0.02, 0.03, 0.04],
    unit: '%',
    name: { en: 'Teleport to Spawn', zh: '命中传送回起点' },
    desc: {
      en: 'Chance on hit to teleport non-Boss zombies back to spawn.',
      zh: '攻击命中时有概率将非首领僵尸传送回出生点。',
    },
  },
  wall_immunity: {
    id: 'wall_immunity',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'fine',
    weight: 0.9,
    values: [null, 2, 3, 4, 5, 6, 7],
    counterMult: 0.70,
    unit: 'hits',
    name: { en: 'Wall Damage Immunity', zh: '防线免疫前X次伤害' },
    desc: {
      en: 'Negate the first X hits on the wall and counterattack for 70% ATK.',
      zh: '防线免疫前 X 次伤害，并对攻击者造成 70% 攻击力反击伤害。',
    },
  },
  skill_cdr: {
    id: 'skill_cdr',
    eligibleSlots: LEFT_GEAR_SLOTS,
    minRarity: 'common',
    weight: 1.0,
    values: [0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07],
    unit: '%',
    name: { en: 'Skill Cooldown Reduction', zh: '技能冷却缩减' },
    desc: {
      en: 'Reduce all skill cooldowns and gun firing interval by X%.',
      zh: '所有技能冷却与枪械射击间隔缩短 X%。',
    },
  },
  elite_kill_heal: {
    id: 'elite_kill_heal',
    eligibleSlots: ['helmet'],
    minRarity: 'epic',
    weight: 0.8,
    values: [null, null, null, 0.04, 0.06, 0.08, 0.10],
    unit: '%',
    name: { en: 'Elite/Boss Kill Wall Heal', zh: '击杀精英/首领回防线血' },
    desc: {
      en: 'Killing an Elite or Boss restores X% of Wall Max HP.',
      zh: '击杀精英或首领时回复 X% 防线最大生命值。',
    },
  },
  kill_heal: {
    id: 'kill_heal',
    eligibleSlots: ['bracer'],
    minRarity: 'rare',
    weight: 0.9,
    values: [null, null, 1, 2, 3, 4, 5],
    unit: 'flat',
    name: { en: 'Wall Heal on Kill', zh: '杀怪回复防线血' },
    desc: {
      en: 'Restore +X Wall HP on every zombie kill.',
      zh: '每击杀 1 只僵尸回复 +X 点防线血量。',
    },
  },
  wave_heal: {
    id: 'wave_heal',
    eligibleSlots: ['boots'],
    minRarity: 'rare',
    weight: 0.9,
    values: [null, null, 0.01, 0.015, 0.02, 0.03, 0.04],
    unit: '%',
    name: { en: 'Per-Wave Wall Heal', zh: '每波防线回血' },
    desc: {
      en: 'Restore X% of Wall Max HP after each wave cleared.',
      zh: '每清完 1 波僵尸回复 X% 防线最大生命值。',
    },
  },
  elite_boss_dmg: {
    id: 'elite_boss_dmg',
    eligibleSlots: RIGHT_GEAR_SLOTS,
    minRarity: 'fine',
    weight: 0.95,
    values: [null, 0.20, 0.35, 0.55, 0.80, 1.10, 1.40],
    unit: '%',
    name: { en: 'Elite & Boss DMG', zh: '对精英/首领增伤' },
    desc: {
      en: 'Deal +X% bonus damage to Elites and Bosses.',
      zh: '对精英怪与首领造成伤害 +X%。',
    },
  },
  early_5_dmg: {
    id: 'early_5_dmg',
    eligibleSlots: LEFT_GEAR_SLOTS,
    minRarity: 'common',
    weight: 1.0,
    values: [0.12, 0.24, 0.36, 0.48, 0.60, 0.72, 0.84],
    unit: '%',
    name: { en: 'First 5 Waves DMG', zh: '前5波增伤' },
    desc: {
      en: 'Deal +X% bonus damage during Waves 1–5.',
      zh: '战斗前 5 波所有伤害提升 +X%。',
    },
  },
  high_hp_dmg: {
    id: 'high_hp_dmg',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 1.0,
    values: [0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70],
    unit: '%',
    name: { en: 'High-HP Target DMG (>70%)', zh: '对血量>70%怪物增伤' },
    desc: {
      en: 'Deal +X% bonus damage to zombies above 70% HP.',
      zh: '对当前生命值高于 70% 的怪物伤害 +X%。',
    },
  },
  per_skill_dmg: {
    id: 'per_skill_dmg',
    eligibleSlots: ['armor'],
    minRarity: 'legendary',
    weight: 0.7,
    values: [null, null, null, null, 0.06, 0.12, 0.18],
    unit: '%',
    name: { en: 'DMG per Learned Skill', zh: '每学习1新技能增伤' },
    desc: {
      en: 'Gain +X% universal damage for every skill learned in-run.',
      zh: '局内每学习 1 个新技能，全局伤害提升 +X%。',
    },
  },
  debuff_duration: {
    id: 'debuff_duration',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'rare',
    weight: 0.9,
    values: [null, null, 0.10, 0.20, 0.30, 0.40, 0.50],
    unit: '%',
    name: { en: 'Debuff Duration', zh: '负面状态持续延长' },
    desc: {
      en: 'Extend Burn, Freeze, Slow, Paralyze, and Stun durations by +X%.',
      zh: '所有负面状态持续时间延长 +X%。',
    },
  },
  debuff_dmg: {
    id: 'debuff_dmg',
    eligibleSlots: RIGHT_GEAR_SLOTS,
    minRarity: 'common',
    weight: 1.0,
    values: [0.06, 0.12, 0.18, 0.24, 0.30, 0.36, 0.42],
    unit: '%',
    name: { en: 'Debuffed Target DMG', zh: '对负面状态怪物增伤' },
    desc: {
      en: 'Deal +X% bonus damage to zombies afflicted by any debuff.',
      zh: '对处于负面状态的僵尸造成伤害 +X%。',
    },
  },
  ignore_resist: {
    id: 'ignore_resist',
    eligibleSlots: ['bracer'],
    minRarity: 'mythic',
    weight: 0.6,
    values: [null, null, null, null, null, 0.40, 0.70],
    unit: '%',
    name: { en: 'Ignore Resistance Chance', zh: '无视怪物减伤概率' },
    desc: {
      en: 'X% chance per hit to ignore enemy elemental/ballistic damage reduction.',
      zh: '命中时有 X% 概率无视怪物减伤抗性。',
    },
  },
  thermo_burn_zone: {
    id: 'thermo_burn_zone',
    eligibleSlots: ['boots'],
    minRarity: 'epic',
    weight: 0.8,
    values: [null, null, null, 2, 3, 4, 5],
    unit: 's',
    name: { en: 'Thermobaric Burn Zone', zh: '温压弹燃烧区域' },
    desc: {
      en: 'Thermobaric blast leaves a burning zone for Xs (hits air & triggers procs).',
      zh: '温压弹爆炸后留下持续 X 秒的燃烧区域（可对空并触发词条）。',
    },
  },
  arc_path_paralyze: {
    id: 'arc_path_paralyze',
    eligibleSlots: ['bracer'],
    minRarity: 'epic',
    weight: 0.8,
    values: [null, null, null, 0.15, 0.20, 0.25, 0.30],
    unit: '%atk',
    name: { en: 'Arc Electron Path Paralyze', zh: '跃迁电子路径麻痹' },
    desc: {
      en: 'Arc Electron paths deal X% ATK shock damage and paralyze enemies crossed.',
      zh: '跃迁电子弹射路径额外造成 X% 攻击力伤害并附带麻痹。',
    },
  },
  wind_pct_burn: {
    id: 'wind_pct_burn',
    eligibleSlots: ['pants'],
    minRarity: 'legendary',
    weight: 0.55,
    values: [null, null, null, null, 0.01, 0.02, 0.04],
    unit: '%hp',
    name: { en: 'Cyclone True %HP Burn', zh: '风百（旋风真百分比燃烧）' },
    desc: {
      en: 'Cyclone burns for a share of the target’s max HP each second for 3s. No ATK cap.',
      zh: '旋风加农命中后，按目标最大生命值每秒灼烧，基础持续 3 秒，无攻击力上限。',
    },
  },
  thermo_pct_burn: {
    id: 'thermo_pct_burn',
    eligibleSlots: ['gloves'],
    minRarity: 'supreme',
    weight: 0.5,
    values: [null, null, null, null, null, null, 0.02],
    unit: '%hp',
    name: { en: 'Thermobaric True %HP Burn', zh: '温百（温压弹真百分比燃烧）' },
    desc: {
      en: 'Thermobaric adds 2% of max HP on impact, then 2% per second for 2s. No ATK cap.',
      zh: '温压弹爆炸追加目标最大生命值 2% 的真伤，随后每秒灼烧 2%，基础持续 2 秒，无攻击力上限。',
    },
  },
  elec_pct_burn: {
    id: 'elec_pct_burn',
    eligibleSlots: ['armor'],
    minRarity: 'supreme',
    weight: 0.5,
    values: [null, null, null, null, null, null, 0.025],
    unit: '%hp',
    name: { en: 'Electro True %HP Burn', zh: '电百（电磁穿刺真百分比灼烧）' },
    desc: {
      en: 'Electro Pierce deals 2.5% of the target’s max HP per second for 5s. No ATK cap.',
      zh: '电磁穿刺命中后，每秒造成目标最大生命值 2.5% 的真伤，基础持续 5 秒，无攻击力上限。',
    },
  },
  laser_pct_burn: {
    id: 'laser_pct_burn',
    eligibleSlots: ['boots'],
    minRarity: 'supreme',
    weight: 0.5,
    values: [null, null, null, null, null, null, 0.005],
    unit: '%hp',
    name: { en: 'Guided Laser True %HP Frostburn', zh: '激百（制导激光真百分比冻伤）' },
    desc: {
      en: 'Guided Laser on frostbite deals 0.5% of max HP per second for 1.5s. No ATK cap.',
      zh: '制导激光命中冻伤目标后，每秒造成目标最大生命值 0.5% 的真伤，基础持续 1.5 秒，无攻击力上限。',
    },
  },
  freeze_burn_stacks: {
    id: 'freeze_burn_stacks',
    eligibleSlots: ['armor'],
    minRarity: 'legendary',
    weight: 0.65,
    values: [null, null, null, null, 2, 4, 6],
    unit: 'stacks',
    name: { en: 'Frostburn Stacks', zh: '冰冻伤（叠层灼烧）' },
    desc: {
      en: 'Ice hits stack up to X layers of amplifying Frostburn.',
      zh: '冰系技能命中额外叠加最多 X 层冰冻灼伤。',
    },
  },
  elem_fire_dmg: {
    id: 'elem_fire_dmg',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 0.9,
    damageType: 'fire',
    values: [0.10, 0.14, 0.18, 0.24, 0.30, 0.38, 0.45],
    unit: '%',
    name: { en: 'Fire DMG', zh: '火系伤害' },
    desc: { en: 'Increase all Fire damage by +X%.', zh: '所有火系伤害提升 +X%。' },
  },
  elem_ice_dmg: {
    id: 'elem_ice_dmg',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 0.9,
    damageType: 'ice',
    values: [0.10, 0.14, 0.18, 0.24, 0.30, 0.38, 0.45],
    unit: '%',
    name: { en: 'Ice DMG', zh: '冰系伤害' },
    desc: { en: 'Increase all Ice damage by +X%.', zh: '所有冰系伤害提升 +X%。' },
  },
  elem_elec_dmg: {
    id: 'elem_elec_dmg',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 0.9,
    damageType: 'electric',
    values: [0.10, 0.14, 0.18, 0.24, 0.30, 0.38, 0.45],
    unit: '%',
    name: { en: 'Electric DMG', zh: '电系伤害' },
    desc: { en: 'Increase all Electric damage by +X%.', zh: '所有电系伤害提升 +X%。' },
  },
  elem_wind_dmg: {
    id: 'elem_wind_dmg',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 0.9,
    damageType: 'wind',
    values: [0.10, 0.14, 0.18, 0.24, 0.30, 0.38, 0.45],
    unit: '%',
    name: { en: 'Wind DMG', zh: '风系伤害' },
    desc: { en: 'Increase all Wind damage by +X%.', zh: '所有风系伤害提升 +X%。' },
  },
  elem_energy_dmg: {
    id: 'elem_energy_dmg',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 0.9,
    damageType: 'energy',
    values: [0.10, 0.14, 0.18, 0.24, 0.30, 0.38, 0.45],
    unit: '%',
    name: { en: 'Energy DMG', zh: '能量伤害' },
    desc: { en: 'Increase all Energy damage by +X%.', zh: '所有能量伤害提升 +X%。' },
  },
  elem_phys_dmg: {
    id: 'elem_phys_dmg',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 0.9,
    damageType: 'physical',
    values: [0.10, 0.14, 0.18, 0.24, 0.30, 0.38, 0.45],
    unit: '%',
    name: { en: 'Physical DMG', zh: '物理伤害' },
    desc: { en: 'Increase all Physical damage by +X%.', zh: '所有物理伤害提升 +X%。' },
  },
  flat_atk: {
    id: 'flat_atk',
    eligibleSlots: ALL_SLOTS,
    minRarity: 'common',
    weight: 1.0,
    values: [15, 30, 50, 80, 120, 165, 220],
    unit: 'flat',
    name: { en: 'Attack Power', zh: '攻击力' },
    desc: { en: 'Increase base ATK by +X.', zh: '基础攻击力提升 +X。' },
  },
});

export const GEM_AFFIX_IDS = Object.freeze(Object.keys(GEM_AFFIXES));

export const GEM_AFFIX_TO_BUCKET = freezeDeep({
  // Marks (9 slots — Offense, Crit & Penetration)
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
  // Seals (9 slots — Bastion, Recovery & Control)
  wall_immunity: 'seal',
  elite_kill_heal: 'seal',
  kill_heal: 'seal',
  wave_heal: 'seal',
  teleport: 'seal',
  thermo_burn_zone: 'seal',
  arc_path_paralyze: 'seal',
  freeze_burn_stacks: 'seal',
  // Glyphs (9 slots — CDR, Skill Tempo & Elemental Mastery)
  skill_cdr: 'glyph',
  debuff_duration: 'glyph',
  per_skill_dmg: 'glyph',
  opening_draft: 'glyph',
  elem_fire_dmg: 'glyph',
  elem_ice_dmg: 'glyph',
  elem_elec_dmg: 'glyph',
  elem_wind_dmg: 'glyph',
  elem_energy_dmg: 'glyph',
  // Quintessences (3 slots — Core Build-Defining Mechanics)
  gun_volley: 'quint',
  crit_max_hp: 'quint',
  hit_max_hp: 'quint',
  instakill: 'quint',
  wind_pct_burn: 'quint',
  thermo_pct_burn: 'quint',
  elec_pct_burn: 'quint',
  laser_pct_burn: 'quint',
});

export const GEM_AFFIX_SHORT_NAMES = freezeDeep({
  gun_volley: { en: 'Volley', zh: '齐射' },
  gun_pierce: { en: 'Pierce', zh: '穿透' },
  all_pierce: { en: 'All Pen', zh: '全穿透' },
  opening_draft: { en: 'Start Pick', zh: '开局选技' },
  crit_rate: { en: 'Crit%', zh: '暴击率' },
  crit_dmg: { en: 'Crit DMG', zh: '爆伤' },
  crit_max_hp: { en: 'Crit %HP', zh: '暴百' },
  hit_max_hp: { en: 'Hit %HP', zh: '命中%血' },
  instakill: { en: 'Execute', zh: '秒杀' },
  teleport: { en: 'Teleport', zh: '传送' },
  wall_immunity: { en: 'Wall Block', zh: '防线免伤' },
  skill_cdr: { en: 'CDR/ASPD', zh: '冷却攻速' },
  elite_kill_heal: { en: 'Boss Heal', zh: '精英回血' },
  kill_heal: { en: 'Kill Heal', zh: '杀怪回血' },
  wave_heal: { en: 'Wave Heal', zh: '每波回血' },
  elite_boss_dmg: { en: 'Boss DMG', zh: '精英增伤' },
  early_5_dmg: { en: 'W1-5 DMG', zh: '前5波伤' },
  high_hp_dmg: { en: 'HP>70%', zh: '高血增伤' },
  per_skill_dmg: { en: 'Per Skill', zh: '学技增伤' },
  debuff_duration: { en: 'Debuff+', zh: '控制延长' },
  debuff_dmg: { en: 'vs Debuff', zh: '异常增伤' },
  ignore_resist: { en: 'Pen Res', zh: '无视减伤' },
  thermo_burn_zone: { en: 'Burn Zone', zh: '温压燃烧' },
  arc_path_paralyze: { en: 'Arc Stun', zh: '跃迁麻痹' },
  wind_pct_burn: { en: 'Wind %HP', zh: '风百真伤' },
  thermo_pct_burn: { en: 'Fire %HP', zh: '温百真伤' },
  elec_pct_burn: { en: 'Elec %HP', zh: '电百真伤' },
  laser_pct_burn: { en: 'Laser %HP', zh: '激百真伤' },
  freeze_burn_stacks: { en: 'Frostburn', zh: '冰冻灼烧' },
  elem_fire_dmg: { en: 'Fire DMG', zh: '火伤' },
  elem_ice_dmg: { en: 'Ice DMG', zh: '冰伤' },
  elem_elec_dmg: { en: 'Elec DMG', zh: '电伤' },
  elem_wind_dmg: { en: 'Wind DMG', zh: '风伤' },
  elem_energy_dmg: { en: 'Energy', zh: '能量伤' },
  elem_phys_dmg: { en: 'Phys DMG', zh: '物理伤' },
  flat_atk: { en: 'ATK', zh: '攻击力' },
});

export function getGemBucketForAffix(affixId) {
  return Object.hasOwn(GEM_AFFIX_TO_BUCKET, affixId) ? GEM_AFFIX_TO_BUCKET[affixId] : 'mark';
}

export function getEligibleGemAffixesByBucket(bucket, rarity) {
  const idx = RARITY_INDEX[rarity];
  if (!Number.isInteger(idx) || !GEM_BUCKET_ORDER.includes(bucket)) return [];
  const out = [];
  for (const id of GEM_AFFIX_IDS) {
    if (getGemBucketForAffix(id) !== bucket) continue;
    const spec = GEM_AFFIXES[id];
    if (spec.values[idx] === null || spec.values[idx] === undefined) continue;
    out.push(spec);
  }
  return out;
}

export function createEmptyGemPageSockets() {
  return {
    mark: Array.from({ length: GEM_BUCKET_INFO.mark.cap }, () => null),
    seal: Array.from({ length: GEM_BUCKET_INFO.seal.cap }, () => null),
    glyph: Array.from({ length: GEM_BUCKET_INFO.glyph.cap }, () => null),
    quint: Array.from({ length: GEM_BUCKET_INFO.quint.cap }, () => null),
  };
}

export function createDefaultGemPages() {
  return [
    { id: 'page_1', name: '', sockets: createEmptyGemPageSockets() },
    { id: 'page_2', name: '', sockets: createEmptyGemPageSockets() },
    { id: 'page_3', name: '', sockets: createEmptyGemPageSockets() },
  ];
}

export function getGemAffixValue(affixId, rarity) {
  const spec = GEM_AFFIXES[affixId];
  const idx = RARITY_INDEX[rarity];
  if (!spec?.values || !Number.isInteger(idx)) return null;
  const val = spec.values[idx];
  return val == null ? null : val;
}

export function getGemAffixCapMult(affixId, rarity) {
  const spec = GEM_AFFIXES[affixId];
  const idx = RARITY_INDEX[rarity];
  if (!spec || !spec.capMults || idx == null) return 0;
  return spec.capMults[idx] ?? 0;
}

export function getEligibleGemAffixes(slot, rarity) {
  const idx = RARITY_INDEX[rarity];
  if (!Number.isInteger(idx) || !Object.hasOwn(GEAR_SLOT_INFO, slot)) return [];
  const out = [];
  for (const id of GEM_AFFIX_IDS) {
    const spec = GEM_AFFIXES[id];
    if (!spec.eligibleSlots.includes(slot)) continue;
    if (spec.values[idx] === null || spec.values[idx] === undefined) continue;
    out.push(spec);
  }
  return out;
}

export function getGemWashCost(rarity) {
  return RARITY_INFO[rarity]?.washCost ?? 0;
}

// =============================================================================
// 10 Bastion Defense Line Skills (城墙技能) & Wall Lv.1–120 Curves
// =============================================================================
export const WALL_SKILLS = freezeDeep([
  {
    id: 'shockwave',
    unlockLevel: 1,
    kind: 'trigger',
    cooldown: 60,
    atkMult: 1.5,
    knockback: 110,
    name: { en: 'Emergency Shockwave', zh: '应急冲击波' },
    desc: {
      en: 'When zombies hit the wall, unleash a shockwave dealing 150% ATK and knocking back ground mobs (60s CD).',
      zh: '防线受击时释放冲击波，造成 150% 攻击力伤害并击退地面僵尸（60秒冷却）。',
    },
  },
  {
    id: 'reinforced_armor',
    unlockLevel: 3,
    kind: 'passive',
    cooldown: 0,
    pctDr: 0.10,
    name: { en: 'Reinforced Armor', zh: '强化装甲' },
    desc: {
      en: 'Wall takes -10% incoming damage (-15% at Lv.50, -20% at Lv.80).',
      zh: '防线受到的所有伤害降低 10%（50级升至 15%，80级升至 20%）。',
    },
  },
  {
    id: 'fire_moat',
    unlockLevel: 5,
    kind: 'trigger',
    cooldown: 45,
    duration: 5,
    atkMult: 0.75,
    name: { en: 'Fire Moat', zh: '护城火墙' },
    desc: {
      en: 'When wall takes damage, ignite a 5s blazing moat in front of the wall (45s CD).',
      zh: '防线受击时在城墙前点燃持续 5 秒的护城火墙（45秒冷却）。',
    },
  },
  {
    id: 'frag_mines',
    unlockLevel: 9,
    kind: 'periodic',
    cooldown: 30,
    atkMult: 4.0,
    radius: 72,
    name: { en: 'Frag Mines', zh: '破片地雷' },
    desc: {
      en: 'Plant proximity mines ahead of the wall dealing 400% ATK AoE on detonation (30s CD).',
      zh: '每隔 30 秒在防线前布设破片地雷，触发造成 400% 攻击力范围爆炸。',
    },
  },
  {
    id: 'interceptor_missile',
    unlockLevel: 13,
    kind: 'periodic',
    cooldown: 15,
    atkMult: 2.2,
    count: 2,
    name: { en: 'Interceptor Missile', zh: '拦截飞弹' },
    desc: {
      en: 'Auto-launch homing missiles at nearest ranged or flying threats every 15s.',
      zh: '每隔 15 秒自动发射追踪飞弹打击最近的远程或空中单位。',
    },
  },
  {
    id: 'deflect_ranged',
    unlockLevel: 15,
    kind: 'passive',
    cooldown: 0,
    chance: 0.20,
    name: { en: 'Ballistic Deflector', zh: '弹道偏折' },
    desc: {
      en: '20% chance to reflect enemy ranged projectiles back at their attacker.',
      zh: '有 20% 概率将敌方远程弹道偏折反弹给攻击者。',
    },
  },
  {
    id: 'emergency_shield',
    unlockLevel: 19,
    kind: 'passive',
    cooldown: 0,
    chance: 0.15,
    name: { en: 'Emergency Shield', zh: '应急护盾' },
    desc: {
      en: '15% chance to nullify any incoming wall hit completely.',
      zh: '防线受击时有 15% 概率完全格挡本次伤害。',
    },
  },
  {
    id: 'repair_drone',
    unlockLevel: 25,
    kind: 'wave',
    cooldown: 0,
    healPct: 0.03,
    name: { en: 'Repair Drone', zh: '维修无人机' },
    desc: {
      en: 'Repairs +3% Wall Max HP after every wave cleared.',
      zh: '每清完 1 波自动修复 +3% 防线最大生命值。',
    },
  },
  {
    id: 'electric_fence',
    unlockLevel: 35,
    kind: 'retaliate',
    cooldown: 0,
    atkMult: 1.2,
    paralyzeSec: 0.8,
    name: { en: 'High-Voltage Fence', zh: '高压电网' },
    desc: {
      en: 'Melee attackers hitting the wall take 120% ATK Electric damage and 0.8s Paralyze.',
      zh: '近战僵尸攻击防线时受到 120% 攻击力电系反伤并麻痹 0.8 秒。',
    },
  },
  {
    id: 'warp_counter',
    unlockLevel: 50,
    kind: 'retaliate',
    cooldown: 0,
    chance: 0.10,
    name: { en: 'Warp Counter', zh: '传送反击' },
    desc: {
      en: 'Melee hits on wall have a 10% chance to warp non-Boss attackers back to spawn.',
      zh: '近战僵尸攻击防线时有 10% 概率被直接传送回出生点。',
    },
  },
]);

export const WALL_SKILL_MAP = freezeDeep(
  Object.fromEntries(WALL_SKILLS.map((skill) => [skill.id, skill]))
);

export const WALL_SKILL_IDS = Object.freeze(WALL_SKILLS.map((skill) => skill.id));

export function getUnlockedWallSkills(level) {
  const lv = clamp(Math.floor(Number(level) || 1), 1, BASTION_MAX_LEVEL);
  return WALL_SKILLS.filter((skill) => skill.unlockLevel <= lv).map((skill) => skill.id);
}

export function getBastionStats(level) {
  const lv = clamp(Math.floor(Number(level) || 1), 1, BASTION_MAX_LEVEL);
  const delta = lv - 1;
  const wallHpBonus = Math.round(delta * (120 + 6 * delta));
  const flatDr = Math.round(delta * (2 + 0.12 * delta));
  let pctDr = 0;
  if (lv >= 80) pctDr = 0.20;
  else if (lv >= 50) pctDr = 0.15;
  else if (lv >= 3) pctDr = 0.10;
  return {
    level: lv,
    wallHpBonus,
    flatDr,
    pctDr,
    unlockedSkills: getUnlockedWallSkills(lv),
  };
}

export function getBastionUpgradeCost(currentLevel) {
  const lv = clamp(Math.floor(Number(currentLevel) || 1), 1, BASTION_MAX_LEVEL);
  const d = lv - 1;
  return {
    coins: Math.round(100 + 55 * d + 5.2 * d * d),
    wallMats: Math.max(2, Math.round(2 + 0.85 * d + 0.02 * d * d)),
  };
}

// =============================================================================
// Commander Level, Skill Leveling & Feature Unlocks
// =============================================================================
export const ACTIVE_SKILL_UNLOCK_LEVELS = Object.freeze({
  thermobaric: 1,
  dry_ice: 1,
  electro_pierce: 1,
  armored_car: 1,
  high_energy_ray: 1,
  fuel_bomb: 1,
  guided_laser: 2,
  cyclone: 3,
  ice_storm: 4,
  arc_electron: 5,
  air_blade: 6,
  airstrike: 7,
  drone: 8,
});

export const FEATURE_UNLOCK_LEVELS = Object.freeze({
  gun: 1,
  gear: 1,
  gems: 2,
  skills: 4,
  bastion: 6,
  patrol: 8,
  synthWash: 12,
});

export function getCommanderExpNeeded(level) {
  const lv = Math.floor(Number(level) || 1);
  if (lv >= COMMANDER_MAX_LEVEL) return 0;
  const d = Math.max(0, lv - 1);
  return Math.round(80 + 45 * d + 3.2 * d * d);
}

export function getCommanderBaseStats(level) {
  const lv = clamp(Math.floor(Number(level) || 1), 1, COMMANDER_MAX_LEVEL);
  return {
    baseAtk: 40 + 14 * (lv - 1),
    baseWallHp: 1000 + 80 * (lv - 1),
  };
}

export function getSkillMaxMetaLevel(skillId) {
  return skillId === 'gun' ? GUN_MAX_META_LEVEL : SKILL_MAX_META_LEVEL;
}

export function getSkillUpgradeCost(skillId, currentLevel) {
  const maxLv = getSkillMaxMetaLevel(skillId);
  const lv = clamp(Math.floor(Number(currentLevel) || 1), 1, maxLv);
  const d = lv - 1;
  return {
    coins: Math.round(120 * Math.pow(1.22, d) + 55 * d),
    manuals: Math.max(2, Math.round(2 + 1.5 * d + 0.14 * d * d)),
  };
}

// =============================================================================
// Supply Crates / Chest Tables & Starter Pack
// =============================================================================
export const SUPPLY_CRATES = freezeDeep({
  ordinary: {
    id: 'ordinary',
    name: { en: 'Ordinary Supply Crate', zh: '普通补给箱' },
    desc: {
      en: 'Grants 1 Gem + Skill Manuals & Gold. Guaranteed Epic+ Gem every 10 pulls.',
      zh: '必得 1 颗宝石并附赠技能手册与金币，每 10 抽保底史诗（紫）以上宝石。',
    },
    costKeys: 1,
    costDiamonds: 60,
    pityEpicAt: 10,
    gearDropChance: 0.25,
    manualsRange: [2, 4],
    solventRange: [0, 0],
    gemWeights: {
      common: 0.25,
      fine: 0.42,
      rare: 0.24,
      epic: 0.075,
      legendary: 0.014,
      mythic: 0.001,
      supreme: 0,
    },
  },
  radiant: {
    id: 'radiant',
    name: { en: 'Radiant Supply Crate', zh: '璀璨补给箱' },
    desc: {
      en: 'High-tier Gem & Gear crate. Pity: Epic@5, Legendary@10, Mythic@30.',
      zh: '高阶宝石与装备补给箱。5抽保底紫、10抽保底橙、30抽保底红！',
    },
    costKeys: 3,
    costDiamonds: 180,
    pityEpicAt: 5,
    pityLegendaryAt: 10,
    pityMythicAt: 30,
    gearDropChance: 0.40,
    manualsRange: [5, 10],
    solventRange: [1, 2],
    gemWeights: {
      common: 0,
      fine: 0,
      rare: 0.36,
      epic: 0.40,
      legendary: 0.175,
      mythic: 0.052,
      supreme: 0.013,
    },
  },
});

// Calibrated Day-1 welcome pack: teaches gear/skill/gem/bastion upgrades
// without letting a fresh Lv.1 account auto-clear Stage 5+ without playing.
export const STARTER_PACK = freezeDeep({
  currencies: {
    coins: 500,
    manuals: 15,
    blueprints: 10,
    wallMats: 8,
    keys: 2,
    diamonds: 60,
  },
  starterGem: {
    slot: 'helmet',
    bucket: 'mark',
    rarity: 'rare',
    affixId: 'crit_rate',
  },
});

// 8 Day-1 guided Rookie Operations dynamically tracked from existing profile fields.
export const ROOKIE_MISSIONS = freezeDeep([
  {
    id: 'op_starter',
    title: { en: 'Claim Welcome Supply Pack', zh: '领取新人开荒补给包' },
    desc: { en: 'Claim the free Day-1 Welcome Gift on the Lobby.', zh: '在大厅免费领取新人开荒补给包。' },
    targetScreen: 'menu',
    target: 1,
    rewards: { coins: 150, keys: 1 },
  },
  {
    id: 'op_clear_s1',
    title: { en: 'Clear Stage 1', zh: '通关第 1 关' },
    desc: { en: 'Defend the wall through all 20 waves of Stage 1.', zh: '成功守卫第 1 关全部 20 波尸潮。' },
    targetScreen: 'menu',
    target: 1,
    rewards: { coins: 200, manuals: 2, keys: 1 },
  },
  {
    id: 'op_reinforce',
    title: { en: 'Reinforce Any Turret Part to Lv.2+', zh: '任意机枪部件强化至 Lv.2+' },
    desc: { en: 'Upgrade any of your 6 Gatling parts to Lv.2 in Gear.', zh: '在装备页将任意重机枪部件强化至 Lv.2 及以上。' },
    targetScreen: 'armory',
    target: 2,
    rewards: { coins: 120, blueprints: 4 },
  },
  {
    id: 'op_socket_gem',
    title: { en: 'Socket 2+ Gems on Gem Page', zh: '在宝石页镶嵌 2 颗及以上宝石' },
    desc: { en: 'Socket at least 2 gems on your active Gem Page.', zh: '在宝石页中累计镶嵌至少 2 颗宝石。' },
    targetScreen: 'gems',
    target: 2,
    rewards: { coins: 150, diamonds: 30 },
  },
  {
    id: 'op_open_crate',
    title: { en: 'Open 1+ Supply Crate', zh: '开启 1 次补给宝箱' },
    desc: { en: 'Open an Ordinary or Radiant Supply Crate in Gear.', zh: '前往「装备 → 军需补给」开启任意 1 次补给箱。' },
    targetScreen: 'armory',
    targetSubTab: 'crates',
    target: 1,
    rewards: { coins: 180, manuals: 3 },
  },
  {
    id: 'op_skill_lv2',
    title: { en: 'Upgrade Any Skill to Lv.2+', zh: '任意技能升级至 Lv.2+' },
    desc: { en: 'Upgrade your Gun or any Active Skill to Lv.2+ (+2% Crit DMG).', zh: '在技能页将任意枪械或主动技能升至 Lv.2+（享全局暴伤）。' },
    targetScreen: 'skills',
    target: 2,
    rewards: { coins: 200, wallMats: 4 },
  },
  {
    id: 'op_bastion_lv2',
    title: { en: 'Upgrade Bastion Wall to Lv.2+', zh: '升级防线城墙至 Lv.2+' },
    desc: { en: 'Fortify the Bastion Defense Line to Lv.2 or higher.', zh: '在防线页将城墙等级提升至 Lv.2 及以上。' },
    targetScreen: 'bastion',
    target: 2,
    rewards: { coins: 250, keys: 1 },
  },
  {
    id: 'op_clear_s5',
    title: { en: 'Clear Stage 5 (First Boss)', zh: '通关第 5 关（首个首领里程碑）' },
    desc: { en: 'Defeat the Stage 5 Wave 20 Boss to clear the first milestone.', zh: '击败第 5 关第 20 波首领，攻克首个战役里程碑。' },
    targetScreen: 'menu',
    target: 5,
    rewards: { coins: 500, diamonds: 60, keys: 2 },
  },
]);

export const ROOKIE_MISSION_MAP = freezeDeep(
  Object.fromEntries(ROOKIE_MISSIONS.map((m) => [m.id, m]))
);

export function getStageDropRarityWeights(stageNum) {
  const s = clamp(Math.floor(Number(stageNum) || 1), 1, TOTAL_STAGES);
  if (s <= 10) {
    return { common: 0.55, fine: 0.34, rare: 0.10, epic: 0.01, legendary: 0, mythic: 0, supreme: 0 };
  }
  if (s <= 20) {
    return { common: 0.35, fine: 0.40, rare: 0.20, epic: 0.045, legendary: 0.005, mythic: 0, supreme: 0 };
  }
  if (s <= 50) {
    return { common: 0.12, fine: 0.32, rare: 0.34, epic: 0.17, legendary: 0.045, mythic: 0.005, supreme: 0 };
  }
  if (s <= 100) {
    return { common: 0, fine: 0.12, rare: 0.32, epic: 0.34, legendary: 0.17, mythic: 0.045, supreme: 0.005 };
  }
  if (s <= 150) {
    return { common: 0, fine: 0, rare: 0.15, epic: 0.34, legendary: 0.32, mythic: 0.15, supreme: 0.04 };
  }
  return { common: 0, fine: 0, rare: 0.05, epic: 0.20, legendary: 0.35, mythic: 0.28, supreme: 0.12 };
}

export function getStageFirstClearGemRarity(stageNum) {
  const s = clamp(Math.floor(Number(stageNum) || 1), 1, TOTAL_STAGES);
  if (s <= 10) return 'fine';
  if (s <= 30) return 'rare';
  if (s <= 80) return 'epic';
  if (s <= 150) return 'legendary';
  return 'mythic';
}

export function createStarterGearBag() {
  const bag = [];
  const equipped = {};
  for (const slot of GEAR_SLOTS) {
    const id = `gear_starter_${slot}`;
    const { baseAtk, baseHp } = getGearBaseStats(slot, 1, 'common');
    bag.push({
      id,
      slot,
      tier: 1,
      rarity: 'common',
      baseAtk,
      baseHp,
      subAffixes: [],
      locked: false,
    });
    equipped[slot] = id;
  }
  return { bag, equipped };
}
