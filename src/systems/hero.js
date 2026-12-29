/**
 * Primary Firearm ('gun', Slot 0) live stat computation & upgrade application.
 *
 * Strictly follows 1:1 《向僵尸开炮》 rules (#7, #8, #13):
 * - NO artificial BONUS_LIMITS clamping.
 * - Live Gun stats derive from `run.metaStats`, `run.upgrades`, and Gun Research Lv.1-30 milestones.
 * - Handles 30-round magazine (+10 at Gun Lv.26), 1.5s reload (-20% at Lv.26), 1.5s idle auto-refill,
 *   0.28s base fire interval scaled by CDR & Rapid Fire, bullet size scaling (+15% per Damage Amp),
 *   sequential Burst (1..3, -15% penalty removed at Lv.6), parallel Volley (1..4+ incl. Armor Gem,
 *   -15% penalty removed at Lv.10), Pierce (+Dry Ice card + Gems), Wall Ricochet, Split 2/4 + Sub Amp
 *   + Sub Blast, Explosive Rounds, and mutually-exclusive Elemental Bullet conversions.
 */
import { ACTIVE_SKILL_IDS, MAX_ACTIVE_SKILLS, clamp } from '../shared.js';
import {
  DRAFT_CARD_MAP,
  SKILLS,
  getCard,
  getSkillMetaMultiplier,
  getSkillMetaPerks,
} from '../data/skills.js';
import { computeMetaStats } from './progression.js';

export const HERO_BASE = Object.freeze({
  damage: 18,
  interval: 0.28,
  range: 640,
  critChance: 0.05,
  critMultiplier: 1.5,
  projectileSpeed: 560,
  magSize: 30,
  reloadTime: 1.5,
  idleRefillTime: 1.5,
  bulletRadius: 3.5,
  pierce: 0,
  mechanics: Object.freeze([]),
});

export const AUTO_SKILL_IDS = ACTIVE_SKILL_IDS;
const ACTIVE_SKILL_SET = new Set(ACTIVE_SKILL_IDS);

export function isAutoSkill(id) {
  return typeof id === 'string' && ACTIVE_SKILL_SET.has(id);
}

// Compatibility map exposing Draft Cards under HERO_UPGRADES for legacy UI readers.
export const HERO_UPGRADES = DRAFT_CARD_MAP;

function num(value, fallback = 0) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function rankOf(upgrades, id) {
  if (!upgrades || typeof upgrades !== 'object') return 0;
  const n = Number(upgrades[id]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function round4(n) {
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0;
}

export function ensureMetaStats(state) {
  if (state?.metaStats && typeof state.metaStats === 'object') {
    return state.metaStats;
  }
  const computed = computeMetaStats(state?.profileSnapshot || null);
  if (state && typeof state === 'object') {
    state.metaStats = computed;
  }
  return computed;
}

export function ensureGunState(state) {
  if (!state.gun || typeof state.gun !== 'object') {
    state.gun = {
      mag: 30,
      maxMag: 30,
      reloadTimer: 0,
      reloadTime: 1.5,
      idleTimer: 0,
      fireTimer: 0,
      baseFireInterval: 0.28,
      burstQueue: 0,
      burstTimer: 0,
      element: 'physical',
      mods: {
        damageAmp: 0,
        burst: 0,
        volley: 0,
        rapidFire: 0,
        split: 0,
        split4: 0,
        subAmp: 0,
        subBlast: 0,
        explosive: 0,
        explosiveAmp: 0,
        pierce: 0,
        ricochet: 0,
        pierceBounce: 0,
        cryoShards: 0,
      },
    };
  }
  if (!state.gun.mods || typeof state.gun.mods !== 'object') {
    state.gun.mods = {};
  }
  return state.gun;
}

/**
 * Computes complete live Primary Firearm stats from `state.metaStats` + `state.upgrades` + `state.gun`.
 * Never clamps ATK, Crit DMG, Elemental DMG, or volley counts artificially.
 */
export function getGunStats(state) {
  const meta = ensureMetaStats(state);
  const upgrades = state?.upgrades && typeof state.upgrades === 'object' ? state.upgrades : {};
  const gunMetaLv = clamp(Math.floor(num(meta.skillLevels?.gun, 1)), 1, SKILLS.gun.maxMetaLevel);
  const perks = getSkillMetaPerks('gun', gunMetaLv);
  const metaMult = getSkillMetaMultiplier('gun', gunMetaLv);

  const damageAmp = rankOf(upgrades, 'gun_dmg_amp');
  const burstRank = rankOf(upgrades, 'gun_burst');
  const volleyRank = rankOf(upgrades, 'gun_volley');
  const rapidFireRank = rankOf(upgrades, 'gun_rapid_fire');
  const split2Rank = rankOf(upgrades, 'gun_split_2');
  const split4Rank = rankOf(upgrades, 'gun_split_4');
  const subAmpRank = rankOf(upgrades, 'gun_sub_amp');
  const subBlastRank = rankOf(upgrades, 'gun_split_blast');
  const explosiveRank = rankOf(upgrades, 'gun_explosive');
  const explosiveAmpRank = rankOf(upgrades, 'gun_explosive_amp');
  const pierceRank = rankOf(upgrades, 'gun_pierce');
  const ricochetRank = rankOf(upgrades, 'gun_ricochet');
  const pierceBounceRank = rankOf(upgrades, 'gun_pierce_bounce');
  const fireBulletRank = rankOf(upgrades, 'gun_fire_bullet');
  const electroBulletRank = rankOf(upgrades, 'gun_electro_bullet');
  const cryoBulletRank = rankOf(upgrades, 'gun_cryo_bullet');
  const cryoShardsRank = rankOf(upgrades, 'gun_cryo_shards');
  const overclockRank = rankOf(upgrades, 'gun_overclock');

  // Determine bullet element (mutually exclusive)
  let element = 'physical';
  if (fireBulletRank > 0) element = 'fire';
  else if (electroBulletRank > 0) element = 'electric';
  else if (cryoBulletRank > 0) element = 'ice';

  // Magazine & Reload
  const baseParams = SKILLS.gun.baseParams;
  const maxMag = baseParams.magSize + (perks.magAdd || 0) + Math.max(0, Math.floor(num(meta.gunMagBonus, 0)));
  const reloadTime = round4(baseParams.reloadTime * (perks.reloadMult || 1)
    * (1 - (meta.resonance?.reloadReduction || 0)));
  const idleRefillTime = baseParams.idleRefillTime;

  // Fire interval: 0.28s reduced directly by CDR and Rapid Fire (+10%/rank additive)
  const cdr = clamp(num(meta.cdr, 0), 0, 0.70);
  const fireRateMult = 1 + 0.10 * rapidFireRank;
  const fireInterval = round4(Math.max(0.05, SKILLS.gun.baseCooldown * (1 - cdr) / fireRateMult));

  // Sequential burst rows (1..3) and Parallel volley bullets (1..4+ incl. Armor Gem)
  const burstCount = 1 + burstRank;
  const volleyCount = Math.max(1, 1 + volleyRank + Math.floor(num(meta.gunVolleyBonus, 0)));

  // -15% penalties removed at Gun Research Lv.6 (Burst) and Lv.10 (Volley)
  const burstPenalty = perks.noBurstPenalty ? 0 : 0.15 * burstRank;
  const volleyPenalty = perks.noVolleyPenalty ? 0 : 0.15 * volleyRank;
  const penaltyMult = Math.max(0.35, (1 - burstPenalty) * (1 - volleyPenalty));

  // In-run additive gun damage amp
  let inRunDmgPct = 0.60 * damageAmp + 0.30 * pierceRank + 0.15 * overclockRank;
  if (element !== 'physical') inRunDmgPct += 0.30;

  // Effective gun damage multiplier (in-run amp * burst/volley penalty)
  const inRunTotalMult = round4((1 + inRunDmgPct) * penaltyMult);

  // Bullet size scaling (+15% per Damage Amp)
  const bulletVisualScale = round4(1 + 0.15 * damageAmp);
  const bulletRadius = round4(baseParams.bulletRadius * bulletVisualScale);

  // Pierce & Wall Ricochet
  const pierce =
    baseParams.pierce
    + pierceRank
    + pierceBounceRank
    + Math.max(0, Math.floor(num(meta.gunPierceBonus, 0)))
    + Math.max(0, Math.floor(num(meta.allPierceBonus, 0)));
  const wallBounces = ricochetRank + pierceBounceRank;

  // Split Bullets (disabled if elementally converted)
  const splitEnabled = element === 'physical' && split2Rank > 0;
  const splitCount = splitEnabled ? (split4Rank > 0 ? 4 : 2) : 0;
  const splitDmgRatio = splitEnabled ? round4(0.50 * (1 + 0.60 * subAmpRank)) : 0;
  const splitExplosive = splitEnabled && subBlastRank > 0 && explosiveRank > 0;

  // Explosive Rounds (stacks with BOTH Split & Elemental Bullets)
  const explosive = explosiveRank > 0;
  const explosiveDmgRatio = explosive ? round4(0.60 * (1 + 0.60 * explosiveAmpRank)) : 0;
  const explosiveRadius = explosive ? 38 + 12 * explosiveAmpRank : 0;

  // Elemental on-hit effects
  const burnDuration = element === 'fire' ? 2.5 : 0;
  const burnCoeff = element === 'fire' ? 0.35 : 0;
  const paralyzeDuration = element === 'electric' ? 0.5 : 0;
  const freezeDuration = element === 'ice' ? 0.5 : 0;
  const cryoShardCount = element === 'ice' && cryoShardsRank > 0 ? 4 : 0;
  const cryoShardDmgRatio = cryoShardCount > 0 ? 0.55 : 0;
  const cryoShardFreeze = cryoShardCount > 0 ? 0.6 : 0;

  // Crit bonuses from Gun Research milestones (Lv.10 +10% crit dmg, Lv.22 +3% crit rate, Lv.30 +25% crit dmg)
  const critChanceAdd = num(perks.critRateAdd, 0);
  const critDmgAdd = num(perks.critDmgAdd, 0);

  return {
    baseAtk: Math.max(1, num(meta.baseAtk, 40)),
    baseCoeff: SKILLS.gun.baseCoeff,
    metaLevel: gunMetaLv,
    metaMult,
    element,
    damageType: element,
    isBallistic: true,
    hitsAir: true,
    maxMag,
    reloadTime,
    idleRefillTime,
    fireInterval,
    projectileSpeed: baseParams.projectileSpeed,
    bulletVisualScale,
    bulletRadius,
    burstCount,
    volleyCount,
    inRunDmgPct: round4(inRunDmgPct),
    penaltyMult: round4(penaltyMult),
    inRunTotalMult,
    pierce,
    wallBounces,
    splitCount,
    splitDmgRatio,
    splitExplosive,
    explosive,
    explosiveDmgRatio,
    explosiveRadius,
    burnDuration,
    burnCoeff,
    paralyzeDuration,
    freezeDuration,
    cryoShardCount,
    cryoShardDmgRatio,
    cryoShardFreeze,
    critChanceAdd,
    critDmgAdd,
    critChance: clamp(num(meta.critChance, 0.05) + critChanceAdd, 0, 1),
    critDamage: round4(num(meta.critDamage, 1.5) + critDmgAdd),
    mods: {
      damageAmp,
      burst: burstRank,
      volley: volleyRank,
      rapidFire: rapidFireRank,
      split: split2Rank,
      split4: split4Rank,
      subAmp: subAmpRank,
      subBlast: subBlastRank,
      explosive: explosiveRank,
      explosiveAmp: explosiveAmpRank,
      pierce: pierceRank,
      ricochet: ricochetRank,
      pierceBounce: pierceBounceRank,
      cryoShards: cryoShardsRank,
    },
  };
}

/**
 * Synchronizes `state.gun` fields (`element`, `maxMag`, `reloadTime`, `mods`) with live upgrades/meta.
 */
export function syncGunState(state) {
  if (!state || typeof state !== 'object') return null;
  const gun = ensureGunState(state);
  const stats = getGunStats(state);
  const prevMax = gun.maxMag || 30;
  gun.maxMag = stats.maxMag;
  if (stats.maxMag > prevMax && gun.reloadTimer <= 0) {
    gun.mag = Math.min(stats.maxMag, (gun.mag || 0) + (stats.maxMag - prevMax));
  } else if (gun.mag > stats.maxMag) {
    gun.mag = stats.maxMag;
  }
  gun.reloadTime = stats.reloadTime;
  gun.element = stats.element;
  gun.mods = { ...stats.mods };
  return stats;
}

/**
 * Applies a v6 Draft Card (`DRAFT_CARDS` id or repeatable overclock fallback) to the run state.
 */
export function applyDraftCard(state, cardId) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  if (typeof cardId !== 'string' || !cardId) return { ok: false, reason: 'unknown_card' };

  if (!state.upgrades || typeof state.upgrades !== 'object') state.upgrades = {};
  if (!Array.isArray(state.learnedSkills)) state.learnedSkills = [];
  if (!state.skillCooldowns || typeof state.skillCooldowns !== 'object') state.skillCooldowns = {};
  if (!state.skillDamage || typeof state.skillDamage !== 'object') state.skillDamage = { gun: 0, wall: 0 };

  // Repeatable late-game fallback card when all pool cards are maxed
  if (cardId === 'gun_overclock' || cardId === 'skill_overclock') {
    state.upgrades[cardId] = (Number(state.upgrades[cardId]) || 0) + 1;
    syncGunState(state);
    return { ok: true, cardId, rank: state.upgrades[cardId] };
  }

  const card = getCard(cardId);
  if (!card) return { ok: false, reason: 'unknown_card' };

  const currentRank = rankOf(state.upgrades, card.id);
  if (currentRank >= card.maxRank) {
    return { ok: false, reason: 'card_capped' };
  }

  if (card.kind === 'learn') {
    if (card.skillId === 'gun') return { ok: false, reason: 'invalid_learn' };
    if (state.learnedSkills.includes(card.skillId)) return { ok: false, reason: 'already_learned' };
    if (state.learnedSkills.length >= MAX_ACTIVE_SKILLS) return { ok: false, reason: 'slots_full' };

    state.learnedSkills.push(card.skillId);
    state.upgrades[card.id] = 1;
    if (state.skillDamage[card.skillId] == null) state.skillDamage[card.skillId] = 0;
    // Newly learned skill fires rapidly (~0.25s) for instant dopamine feedback
    state.skillCooldowns[card.skillId] = 0.25;
    return { ok: true, cardId: card.id, skillId: card.skillId, learned: true, rank: 1 };
  }

  state.upgrades[card.id] = currentRank + 1;

  if (card.skillId === 'gun') {
    syncGunState(state);
  } else if (!state.learnedSkills.includes(card.skillId) && state.learnedSkills.length < MAX_ACTIVE_SKILLS) {
    state.learnedSkills.push(card.skillId);
    if (state.skillDamage[card.skillId] == null) state.skillDamage[card.skillId] = 0;
    if (state.skillCooldowns[card.skillId] == null) state.skillCooldowns[card.skillId] = 0.25;
  }

  return { ok: true, cardId: card.id, skillId: card.skillId, rank: state.upgrades[card.id] };
}

// =============================================================================
// Legacy compatibility helpers for callers expecting old hero.js exports
// =============================================================================
export function getHeroStats(_unit, state) {
  const gs = getGunStats(state);
  const meta = ensureMetaStats(state);
  const elemPct = meta.elemDmg?.[gs.damageType] || 0;
  const gunMetaBonus = (meta.gunDmgPct || 0) + elemPct;
  const dmg = round4(gs.baseAtk * gs.baseCoeff * gs.metaMult * Math.max(0.2, 1 + gunMetaBonus) * gs.inRunTotalMult);
  return {
    ...HERO_BASE,
    damage: dmg,
    interval: gs.fireInterval,
    range: 640,
    critChance: gs.critChance,
    critMultiplier: gs.critDamage,
    pierce: gs.pierce,
    multishot: gs.volleyCount - 1,
    burst: gs.burstCount,
    split: gs.splitCount,
    wallBounces: gs.wallBounces,
    element: gs.element,
    visualScale: gs.bulletVisualScale,
    gunStats: gs,
  };
}

export function availableHeroUpgradeIds(unitOrState) {
  const upgrades = unitOrState?.upgrades || {};
  const ids = [];
  for (const card of Object.values(DRAFT_CARD_MAP)) {
    if ((upgrades[card.id] || 0) < card.maxRank) ids.push(card.id);
  }
  return ids;
}

export function applyHeroUpgrade(state, id) {
  return applyDraftCard(state, id);
}
