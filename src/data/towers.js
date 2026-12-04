/**
 * Minimal backwards-compatibility shim for legacy tower/unit stat lookups.
 * In v4/v6 《向僵尸开炮》 mode, primary combat is driven by `src/data/skills.js`
 * and `run.metaStats` / `run.gun`; this module preserves imports for renderer/UI/legacy callers.
 */
import { clamp, freezeDeep } from '../shared.js';

export const MIN_USEFUL_RANGE = 210;

export const AURA_RULES = Object.freeze({
  includeSelf: true,
  measuredFrom: 'defender slot center',
  affects: 'defenders',
  excludes: 'enemies',
  stack: 'sum',
  damageCap: 0.6,
  hasteCap: 0.45,
  damageFormula: 'damage * (1 + clampedDamageBonus)',
  hasteFormula: 'interval / (1 + clampedHaste)',
});

export const RANK_SCALE = Object.freeze({
  maxRank: 4,
  damage: Object.freeze([1, 1.9, 3.1, 4.8]),
  interval: Object.freeze([1, 0.91, 0.83, 0.76]),
  rangeAdd: Object.freeze([0, 16, 32, 48]),
  critAdd: Object.freeze([0, 0.02, 0.04, 0.07]),
  critMultiplierAdd: Object.freeze([0, 0.06, 0.12, 0.2]),
  projectileSpeedAdd: Object.freeze([0, 20, 40, 60]),
  splashAdd: Object.freeze([0, 6, 12, 18]),
  chainAdd: Object.freeze([0, 1, 1, 2]),
  chainRangeAdd: Object.freeze([0, 8, 16, 24]),
  pierceAdd: Object.freeze([0, 0, 1, 2]),
  effect: Object.freeze([1, 1.7, 2.7, 4.1]),
  duration: Object.freeze([1, 1.1, 1.2, 1.32]),
  slowFactorReduce: Object.freeze([0, 0.05, 0.1, 0.14]),
  poisonStacksAdd: Object.freeze([0, 0, 1, 2]),
  auraPower: Object.freeze([1, 1.2, 1.42, 1.65]),
  auraRangeAdd: Object.freeze([0, 10, 20, 30]),
  intervalFloor: 0.4,
  critChanceCap: 0.45,
  critMultiplierCap: 2.5,
  projectileSpeedCap: 680,
  splashCap: 84,
  chainCap: 5,
  chainRangeCap: 140,
  pierceCap: 4,
  durationCap: 8,
  slowFactorFloor: 0.42,
  poisonStacksCap: 6,
  auraRangeCap: 170,
});

export const STATUS_HOOKS = Object.freeze({
  burn: Object.freeze({ type: 'burn', power: 'dps', remaining: 'duration' }),
  poison: Object.freeze({ type: 'poison', power: 'dps per stack', remaining: 'duration', stacks: 'start at 1 and cap at maxStacks' }),
  slow: Object.freeze({ type: 'slow', power: 'remaining speed factor, not a percentage reduction', remaining: 'duration' }),
});

function makeTower(id, en, zh, roleEn, roleZh, descEn, descZh, stats) {
  return {
    id,
    name: { en, zh },
    role: { en: roleEn, zh: roleZh },
    description: { en: descEn, zh: descZh },
    stats: {
      damage: 10,
      interval: 1.0,
      range: 300,
      critChance: 0,
      critMultiplier: 1.75,
      projectileSpeed: 360,
      splash: 0,
      chain: 0,
      chainRange: 70,
      pierce: 0,
      mechanics: ['projectile'],
      ...stats,
    },
  };
}

export const TOWERS = freezeDeep({
  bolt: makeTower('bolt', 'Rivet', '穿钉', 'Projectile', '投射',
    'Legacy physical bolt shim.', '物理穿钉兼容模板。',
    { damage: 14, interval: 0.65, range: 300, pierce: 1, critChance: 0.16, critMultiplier: 1.85, projectileSpeed: 460 }),
  fire: makeTower('fire', 'Cinder', '烬火', 'Fire', '火焰',
    'Legacy fire burst shim.', '火焰溅射兼容模板。',
    { damage: 12, interval: 0.94, range: 285, splash: 44, burn: { dps: 5.5, duration: 2.8 }, projectileSpeed: 320 }),
  frost: makeTower('frost', 'Rime', '霜结', 'Frost', '冰霜',
    'Legacy frost slow shim.', '冰霜减速兼容模板。',
    { damage: 10, interval: 0.84, range: 295, splash: 28, slow: { factor: 0.62, duration: 2.5 } }),
  lightning: makeTower('lightning', 'Arc', '弧雷', 'Lightning', '闪电',
    'Legacy arc lightning shim.', '电弧连锁兼容模板。',
    { damage: 13, interval: 1.06, range: 320, chain: 2, chainRange: 96, projectileSpeed: 560 }),
  poison: makeTower('poison', 'Blight', '瘴毒', 'Poison', '毒素',
    'Legacy poison shim.', '毒素穿透兼容模板。',
    { damage: 7, interval: 0.76, range: 290, poison: { dps: 4, duration: 4.5, maxStacks: 4 }, armorPen: 0.4 }),
  support: makeTower('support', 'Banner', '旌旗', 'Support', '辅助',
    'Legacy support shim.', '光环支援兼容模板。',
    { damage: 7, interval: 1.0, range: 290, aura: { range: 130, damage: 0.16, haste: 0.12 } }),
});

function inertStats() {
  return {
    damage: 0,
    interval: 1,
    range: MIN_USEFUL_RANGE,
    critChance: 0,
    critMultiplier: 1.5,
    projectileSpeed: 360,
    splash: 0,
    chain: 0,
    chainRange: 70,
    pierce: 0,
    mechanics: [],
  };
}

export function getUnitStats(unit, state) {
  if (!unit || typeof unit !== 'object') return inertStats();
  if (unit.kind === 'hero' || unit.type === 'hero') {
    const meta = state?.metaStats || {};
    const gun = state?.gun || {};
    const baseAtk = Number.isFinite(meta.baseAtk) ? meta.baseAtk : 50;
    const cdr = clamp(Number.isFinite(meta.cdr) ? meta.cdr : 0, 0, 0.75);
    const dmgAmpRank = state?.upgrades?.gun_dmg_amp || 0;
    const rapidRank = state?.upgrades?.gun_rapid_fire || 0;
    const fireInterval = Math.max(0.06, (0.28 * (1 - cdr)) / (1 + rapidRank * 0.1));
    return {
      damage: Math.round(baseAtk * 0.28 * (1 + (meta.gunDmgPct || 0)) * (1 + dmgAmpRank * 0.6) * 100) / 100,
      interval: Math.round(fireInterval * 1000) / 1000,
      range: 640,
      critChance: clamp(meta.critChance || 0.05, 0, 1),
      critMultiplier: Math.max(1.5, meta.critDamage || 1.5),
      projectileSpeed: 560,
      splash: state?.upgrades?.gun_explosive ? 38 + (state?.upgrades?.gun_explosive_amp || 0) * 12 : 0,
      chain: 0,
      chainRange: 70,
      pierce: (meta.gunPierceBonus || 0) + (meta.allPierceBonus || 0) + (state?.upgrades?.gun_pierce || 0) + (state?.upgrades?.gun_pierce_bounce || 0),
      element: gun.element || 'physical',
      mechanics: ['projectile'],
    };
  }
  const base = TOWERS[unit.type];
  if (!base) return inertStats();
  const idx = clamp(Math.round(Number(unit.rank) || 1), 1, RANK_SCALE.maxRank) - 1;
  return {
    ...base.stats,
    damage: Math.round(base.stats.damage * RANK_SCALE.damage[idx] * 100) / 100,
    interval: Math.round(Math.max(RANK_SCALE.intervalFloor, base.stats.interval * RANK_SCALE.interval[idx]) * 1000) / 1000,
    range: Math.max(MIN_USEFUL_RANGE, Math.round(base.stats.range + RANK_SCALE.rangeAdd[idx])),
    mechanics: base.stats.mechanics.slice(),
  };
}
