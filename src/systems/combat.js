/**
 * Unified Typed Damage Pipeline, Gun Firing, Projectile Line Collision, Wall Defense & Elite Supply Drop.
 *
 * Strictly adheres to #7, #8, #13, #14:
 * - Unified formula: baseATK * coeff * skillMetaMult * (1 + metaElem/Gun) * (1 + inRunAmp)
 *   * critMult * situationalMult * resistMult * vulnMult
 *   + Capped %HP (暴百/头百) + Uncapped True %HP + Non-Boss/Elite 秒杀 + Non-Boss 传送 + ignoreResistChance!
 * - Full arena Gun range (y = 0..560), sequential 连发 burst queue, true parallel 齐射 fan spread
 *   (so ALL volley bullets hit a lone Boss), physical line-segment collision (NO ghosting!),
 *   wall ricochet, Split 2/4 + Sub Amp + Sub Blast, Explosive Rounds, Elemental Bullets + Cryo Shards.
 * - Wall Defense pipeline: Deflect Ranged (20%), Wall Immunity stacks + 70% ATK counter,
 *   Emergency Shield (15%), Reinforced Armor / pctDr / flatDr, kill/elite/wave healing.
 *   NO overpowered free lethal surge cheese — losing wall HP truly ends the run in defeat!
 * - Elite Kill Supply Drop triggering `elite_drop` & `pendingRoulettes` (1: 55%, 3: 33%, 5: 12%).
 */
import {
  ARENA,
  DAMAGE_TYPES,
  HERO_POS,
  TARGET_MODES,
  clamp,
  emit,
  random,
  uid,
} from '../shared.js';
import { ENEMIES, canHitLayer, resolveElementResist } from '../data/enemies.js';
import { getStageSpec } from '../data/expeditions.js';
import { getSkillMetaMultiplier } from '../data/skills.js';
import { ensureGunState, ensureMetaStats, getGunStats, syncGunState } from './hero.js';
import {
  applyStatus,
  getDamageTakenFactor,
  hasAnyDebuff,
  isBurning,
  isFrostbitten,
  isFrozen,
  isIncapacitated,
} from './status.js';
import {
  applyKnockback,
  spawnScaledMinion,
  teleportEnemyToSpawn,
} from './movement.js';
import { queuePendingDraftsIfOpen } from './drafts.js';

// Compatibility constants preserved for legacy imports
export const AURA_DAMAGE_CAP = 0.6;
export const AURA_HASTE_CAP = 0.45;
export const BRITTLE_CAP = 1;
export const MIN_ATTACK_INTERVAL = 0.05;
export const ARMOR_CAP = 0.8;
export const WARD_CAP = 0.4;
export const FENCE_REGEN_PER_SECOND = 0;

// Orbital / sky / sniper precision skills keep minimal distance falloff (0.92x -> 1.06x)
const PRECISION_RANGE_SKILLS = Object.freeze(new Set([
  'guided_laser',
  'high_energy_ray',
  'electro_pierce',
  'airstrike',
  'drone',
  'drone_swarm',
]));

/**
 * Computes distance-based damage multiplier along the boulevard (`y = 20 .. ARENA.fenceY`):
 * - Precision/orbital/sky skills: 0.92x at horizon -> 1.06x near fence.
 * - Ballistic & close/mid skills: 0.48x far (distT <= 0.25) -> 1.00x mid (0.62) -> 1.28x point-blank (>= 0.85).
 */
export function computeDistanceDamageMult(enemyY, skillId = 'gun') {
  const y = Number.isFinite(enemyY) ? enemyY : ARENA.fenceY * 0.62;
  const distT = clamp((y - 20) / (ARENA.fenceY - 20), 0, 1);
  if (PRECISION_RANGE_SKILLS.has(skillId)) {
    return 0.92 + 0.14 * distT;
  }
  if (distT <= 0.25) return 0.48;
  if (distT <= 0.62) return 0.48 + ((distT - 0.25) / (0.62 - 0.25)) * (1.0 - 0.48);
  if (distT < 0.85) return 1.0 + ((distT - 0.62) / (0.85 - 0.62)) * (1.28 - 1.0);
  return 1.28;
}

// Acyclic hook registry populated by skills.js
const skillHooks = {
  onWallDamaged: null,
  onSkillProjectileHit: null,
  onEnemyKilled: null,
  onWaveCleared: null,
};

export function registerSkillHooks(hooks = {}) {
  if (typeof hooks.onWallDamaged === 'function') skillHooks.onWallDamaged = hooks.onWallDamaged;
  if (typeof hooks.onSkillProjectileHit === 'function') skillHooks.onSkillProjectileHit = hooks.onSkillProjectileHit;
  if (typeof hooks.onEnemyKilled === 'function') skillHooks.onEnemyKilled = hooks.onEnemyKilled;
  if (typeof hooks.onWaveCleared === 'function') skillHooks.onWaveCleared = hooks.onWaveCleared;
}

export function isLivingEnemy(enemy) {
  return Boolean(enemy && enemy.dead !== true && typeof enemy.hp === 'number' && enemy.hp > 0);
}

export function isTargetableEnemy(enemy, hitsAir = true) {
  if (!isLivingEnemy(enemy)) return false;
  if (enemy.burrowed) return false;
  if (enemy.y < -12 || enemy.y > ARENA.fenceY + 28) return false;
  if (!canHitLayer(enemy, hitsAir)) return false;
  return true;
}

export function recordSkillDamage(state, skillId, amount) {
  if (!state || !(amount > 0)) return;
  if (!state.skillDamage || typeof state.skillDamage !== 'object') {
    state.skillDamage = { gun: 0, wall: 0 };
  }
  const key = typeof skillId === 'string' && skillId ? skillId : 'gun';
  state.skillDamage[key] = (state.skillDamage[key] || 0) + amount;
  if (state.stats) {
    state.stats.damage = (state.stats.damage || 0) + amount;
  }
}

export function addEffect(state, effect) {
  if (!state) return null;
  if (!Array.isArray(state.effects)) state.effects = [];
  if (state.effects.length > 180) {
    state.effects.splice(0, state.effects.length - 160);
  }
  const item = {
    id: uid(state, 'fx'),
    timer: effect.maxTimer ?? effect.timer ?? 0.3,
    maxTimer: effect.maxTimer ?? effect.timer ?? 0.3,
    ...effect,
  };
  state.effects.push(item);
  return item;
}

export function addHazard(state, hazard) {
  if (!state) return null;
  if (!Array.isArray(state.hazards)) state.hazards = [];
  if (state.hazards.length > 96) {
    // Keep persistent high-value hazards, trim oldest transient ones
    state.hazards.shift();
  }
  const item = {
    id: uid(state, 'hz'),
    timer: hazard.maxTimer ?? hazard.timer ?? 3.0,
    maxTimer: hazard.maxTimer ?? hazard.timer ?? 3.0,
    ...hazard,
  };
  state.hazards.push(item);
  return item;
}

const LOW_PRIORITY_PROJ_KINDS = new Set(['gun_bullet', 'split_bullet', 'dry_ice_shard']);

export function addProjectile(state, proj) {
  if (!state) return null;
  if (!Array.isArray(state.projectiles)) state.projectiles = [];
  if (state.projectiles.length >= 320) {
    // BUG-02 fix: NEVER let high-ROF player gun bullets evict incoming Enemy/Boss attacks
    // or heavy player skill warheads (thermobaric, glacier, dry_ice, air_blade, interceptor_missile).
    const arr = state.projectiles;
    let evictIdx = -1;
    for (let i = 0; i < arr.length; i += 1) {
      const p = arr[i];
      if (!p || p.life <= 0) {
        evictIdx = i;
        break;
      }
      if (p.owner !== 'enemy' && LOW_PRIORITY_PROJ_KINDS.has(p.kind)) {
        evictIdx = i;
        break;
      }
    }
    if (evictIdx === -1) {
      for (let i = 0; i < arr.length; i += 1) {
        if (arr[i]?.owner !== 'enemy') {
          evictIdx = i;
          break;
        }
      }
    }
    if (evictIdx >= 0) {
      arr.splice(evictIdx, 1);
    } else if (arr.length >= 440) {
      arr.shift();
    }
  }
  const speed = Number.isFinite(proj.speed) ? Math.max(0, proj.speed) : Math.hypot(proj.vx || 0, proj.vy || 0);
  const item = {
    id: uid(state, 'p'),
    sourceId: typeof proj.sourceId === 'string' && proj.sourceId ? proj.sourceId : (proj.skillId || (proj.owner === 'enemy' ? (proj.attackerId || 'enemy') : 'gun')),
    owner: 'player',
    hitsAir: true,
    pierceLeft: 0,
    bouncesLeft: 0,
    visualScale: 1,
    evolved: false,
    speed,
    damage: Number.isFinite(proj.damage) ? Math.max(0, proj.damage) : 0,
    crit: Boolean(proj.crit),
    life: 2.6,
    hitIds: [],
    ...proj,
  };
  if (!Number.isFinite(item.speed) || item.speed < 0) item.speed = speed;
  if (!Number.isFinite(item.damage) || item.damage < 0) item.damage = 0;
  if (typeof item.crit !== 'boolean') item.crit = false;
  state.projectiles.push(item);
  return item;
}

function computeStageXpScale(state) {
  if (state.systems?.xpScale > 0) return state.systems.xpScale;
  const stageNum = state.stageNumber || state.stageNum || 1;
  const spec = getStageSpec(stageNum);
  let scale = 18;
  if (spec) {
    const kinds = Array.isArray(spec.enemies) && spec.enemies.length ? spec.enemies : ['walker'];
    let avgXp = 0;
    for (const k of kinds) avgXp += ENEMIES[k]?.xp || 2;
    avgXp /= kinds.length;
    const eliteCount = (spec.dualEliteWave10 ? 1 : 0) + (spec.dualEliteWave15 ? 1 : 0) + 3;
    const eliteXp = eliteCount * avgXp * 4;
    const bossXp = spec.boss ? (ENEMIES[spec.boss]?.xp || 50) : avgXp * 8;
    const estRaw = Math.max(80, (spec.totalEnemyCount || 130) * avgXp + eliteXp + bossXp);
    // Calibrated so Waves 1-4 stay fast & snappy (Lv 1-3 hook) and 20 waves hit Lv.18-19 builds
    // across ~9-11 battle draft sessions (15-25s slaughter cadence for Level 4+)
    scale = 7600 / estRaw;
  }
  if (!state.systems || typeof state.systems !== 'object') state.systems = {};
  state.systems.xpScale = scale;
  return scale;
}

const COMBO_MILESTONES = new Set([10, 25, 50, 100, 150, 200]);

function ensureOverdriveState(state) {
  if (!state.overdrive || typeof state.overdrive !== 'object') {
    state.overdrive = { charge: 0, maxCharge: 100, activeTimer: 0, duration: 5, uses: 0 };
  }
  return state.overdrive;
}

function ensureComboState(state) {
  if (!state.combo || typeof state.combo !== 'object') {
    state.combo = { count: 0, timer: 0, best: 0 };
  }
  return state.combo;
}

/**
 * Player-triggered Fever Overdrive burst (NEVER auto-fires in headless simulate()).
 * Refills magazine, pushes back near-wall ground threats, and grants 5s of +45% fire rate
 * and 1.25x active skill cooldown haste.
 */
export function triggerOverdrive(state) {
  if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused) {
    return { ok: false, reason: 'not_ready' };
  }
  const od = ensureOverdriveState(state);
  const maxCharge = Number.isFinite(od.maxCharge) && od.maxCharge > 0 ? od.maxCharge : 100;
  if ((od.activeTimer || 0) > 0) {
    return { ok: false, reason: 'already_active' };
  }
  if ((od.charge || 0) < maxCharge) {
    return { ok: false, reason: 'not_ready' };
  }

  const duration = Number.isFinite(od.duration) && od.duration > 0 ? od.duration : 5;
  od.activeTimer = duration;
  od.charge = 0;
  od.uses = (od.uses || 0) + 1;
  if (state.stats) {
    state.stats.overdriveUses = (state.stats.overdriveUses || 0) + 1;
  }

  const gun = ensureGunState(state);
  const gunStats = syncGunState(state);
  gun.mag = gunStats?.maxMag || gun.maxMag || 30;
  gun.reloadTimer = 0;
  gun.idleTimer = 0;

  for (const enemy of state.enemies || []) {
    if (!isLivingEnemy(enemy) || enemy.burrowed || enemy.layer === 'air') continue;
    if (enemy.y >= ARENA.fenceY - 150) {
      applyKnockback(enemy, 42);
    }
  }

  emit(state, 'overdrive_start', {
    x: HERO_POS.x,
    y: ARENA.fenceY,
    duration,
  });
  return { ok: true, duration, uses: od.uses };
}

/**
 * Sets targeting mode for the center gunner.
 */
export function setTargeting(state, indexOrMode, maybeMode) {
  if (!state) return { ok: false, reason: 'invalid_state' };
  const mode = typeof maybeMode === 'string' ? maybeMode : indexOrMode;
  if (!TARGET_MODES.includes(mode)) return { ok: false, reason: 'invalid_mode' };
  if (state.hero) state.hero.targeting = mode;
  for (const slot of state.slots || []) {
    if (slot?.unit && (slot.unit.kind === 'hero' || slot.unit.type === 'hero')) {
      slot.unit.targeting = mode;
    }
  }
  emit(state, 'targeting_change', { targeting: mode, mode });
  return { ok: true, mode };
}

/**
 * Selects a living targetable enemy across the arena using the requested targeting priority.
 */
export function selectTarget(state, origin = { x: ARENA.heroX, y: ARENA.heroY }, range = 640, targeting = 'foremost', opts = {}) {
  if (!state || !Array.isArray(state.enemies)) return null;
  const hitsAir = opts?.hitsAir !== false;
  const ignore = opts?.ignore instanceof Set ? opts.ignore : (ignoreSetFrom(opts));
  const maxDist = Number.isFinite(range) && range > 0 ? range : 640;
  const minY = Number.isFinite(opts?.minY) ? opts.minY : -10;
  const maxY = Number.isFinite(opts?.maxY) ? opts.maxY : ARENA.fenceY + 24;

  let best = null;
  let bestScore = -Infinity;

  for (const enemy of state.enemies) {
    if (!isTargetableEnemy(enemy, hitsAir)) continue;
    if (ignore && ignore.has(enemy.id)) continue;
    if (enemy.y < minY || enemy.y > maxY) continue;
    const d = Math.hypot(enemy.x - origin.x, enemy.y - origin.y);
    if (d > maxDist) continue;

    let score = 0;
    if (targeting === 'priority') {
      score = (enemy.isBoss ? 10000 : enemy.isElite ? 6000 : enemy.priority ? 3000 : 0) + enemy.y * 2 - d * 0.1;
    } else if (targeting === 'strongest') {
      score = enemy.hp * 10 + enemy.y;
    } else if (targeting === 'weakest') {
      score = -enemy.hp * 10 + enemy.y;
    } else if (targeting === 'ranged_or_air') {
      const isThreat = enemy.layer === 'air' || (enemy.range || 0) > 0;
      score = (isThreat ? 5000 : 0) + enemy.y * 2 - d * 0.2;
    } else {
      // 'foremost' (closest to defense wall, with wounded finish-off stickiness so hit-stagger doesn't ping-pong)
      const hpRatio = enemy.maxHp > 0 ? clamp(enemy.hp / enemy.maxHp, 0, 1) : 1;
      score = enemy.y * 4 - d * 0.15 + (1 - hpRatio) * 110;
    }

    if (score > bestScore) {
      bestScore = score;
      best = enemy;
    }
  }
  return best;
}

function ignoreSetFrom(arg) {
  if (arg instanceof Set) return arg;
  return null;
}

/**
 * Heals the defense wall cleanly up to maxHp.
 */
export function healWall(state, amount, source = 'heal') {
  if (!state?.fence || !(amount > 0)) return 0;
  if (state.fence.hp <= 0) return 0;
  const before = state.fence.hp;
  state.fence.hp = Math.min(state.fence.maxHp, before + Math.round(amount));
  const healed = state.fence.hp - before;
  if (healed > 0) {
    emit(state, 'popup', { x: ARENA.heroX, y: ARENA.fenceY - 12, tag: 'heal', amount: healed, source });
  }
  return healed;
}

/**
 * Unified Typed Damage Pipeline (#7, #8, #13, #14).
 *
 * Supports:
 * - Pipeline mode (`options.usePipeline === true`):
 *     rawDmg = baseATK * coeff * skillMetaMult * (1 + metaElem/Gun) * (1 + inRunAmp)
 * - Direct amount mode (DoTs, True %HP ticks, reflected damage, legacy callers).
 */
export function damageEnemy(state, enemy, rawAmountOrCoeff, options = {}) {
  if (!state || !isLivingEnemy(enemy)) return 0;
  if (enemy.burrowed) return 0;

  const def = ENEMIES[enemy.kind] || ENEMIES.walker;
  const meta = ensureMetaStats(state);
  const skillId = typeof options.skillId === 'string' && options.skillId ? options.skillId : 'gun';
  const damageType = DAMAGE_TYPES.includes(options.damageType) ? options.damageType : 'physical';
  const isBallistic = Boolean(options.isBallistic);
  const hitsAir = options.hitsAir !== false;
  const isDot = Boolean(options.isDot);
  const trueDamage = Boolean(options.trueDamage);
  const allowProcs = options.allowProcs !== undefined ? Boolean(options.allowProcs) : !isDot;

  // 1. Air vs Ground immunity
  if (!canHitLayer(enemy, hitsAir)) {
    if (!options.silentImmune) {
      emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'immune' });
    }
    return 0;
  }

  // 2. Berserker <30% HP Invulnerability
  if ((enemy.invulnTimer || 0) > 0) {
    if (!isDot) {
      emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'immune' });
    }
    return 0;
  }

  // 3. Armored Zombie / Fortified Elite Hit-Immunity Shield
  if ((enemy.hitShield || 0) > 0 && !isDot) {
    enemy.hitShield -= 1;
    enemy.flashTimer = 0.08;
    emit(state, 'popup', {
      x: enemy.x,
      y: enemy.y - enemy.radius,
      tag: enemy.hitShield === 0 ? 'shield_break' : 'immune',
    });
    return 0;
  }

  // 4. Elemental & Ballistic Resistance + Ignore-Resist Gem Roll
  const baseResist = resolveElementResist(def, damageType, isBallistic, false);
  let resistMult = baseResist;
  if (baseResist < 1 && !trueDamage && (meta.ignoreResistChance || 0) > 0) {
    if (random(state) < meta.ignoreResistChance) {
      resistMult = resolveElementResist(def, damageType, isBallistic, true);
    }
  }

  // True %HP DoTs respect elemental immunity (0), bypass partial resistances, and benefit from weaknesses (>1.0)!
  if (trueDamage) {
    if (baseResist <= 0) {
      return 0;
    }
    resistMult = baseResist > 1 ? baseResist : 1;
  } else if (resistMult <= 0) {
    if (!isDot && !options.silentImmune) {
      emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'immune' });
    }
    return 0;
  }

  const baseATK = Math.max(1, Number(meta.baseAtk) || 40);

  // 5. Base Damage Computation
  // Calibrated to the 200-stage walkerHp/recAtk curves so 0-meta (64 ATK) clears Stage 1 cleanly,
  // hits authentic progression walls at Stages 5/10/20, and Gun contributes 25-45% vs Active Skills 55-75%.
  let rawDmg = 0;
  if (options.usePipeline) {
    const coeff = Math.max(0, Number(options.coeff ?? rawAmountOrCoeff) || 0);
    const skillMetaLv = meta.skillLevels?.[skillId] || 1;
    const skillMetaMult = options.skillMetaMult ?? getSkillMetaMultiplier(skillId, skillMetaLv);
    const elemPct = meta.elemDmg?.[damageType] || 0;
    const gunPct = skillId === 'gun' ? (meta.gunDmgPct || 0) : 0;
    const metaBonusMult = Math.max(0.2, 1 + elemPct + gunPct);
    const inRunMult = options.inRunTotalMult !== undefined
      ? Math.max(0.2, Number(options.inRunTotalMult))
      : Math.max(0.2, 1 + (Number(options.inRunAmp) || 0));
    const roleScale = skillId === 'gun' ? 0.225 : skillId === 'wall' ? 0.42 : 0.265;
    rawDmg = baseATK * coeff * roleScale * skillMetaMult * metaBonusMult * inRunMult;
  } else {
    rawDmg = Math.max(0, Number(rawAmountOrCoeff) || 0);
  }

  if (rawDmg <= 0) return 0;

  // 6. Crit Roll
  let isCrit = false;
  let critMult = 1.0;
  if (!isDot && !trueDamage && !options.noCrit) {
    const critChance = clamp((meta.critChance || 0.05) + (Number(options.critChanceAdd) || 0), 0, 1);
    if (options.forceCrit || random(state) < critChance) {
      isCrit = true;
      critMult = Math.max(1.1, (meta.critDamage || 1.5) + (Number(options.critDmgAdd) || 0));
      if (state.stats) state.stats.crits = (state.stats.crits || 0) + 1;
    }
  }

  // 7. Situational Multipliers (#7)
  let situationalMult = 1.0;
  if (!trueDamage) {
    const waveNum = state.wave?.current || 1;
    const learnedCount = Array.isArray(state.learnedSkills) ? state.learnedSkills.length : 0;
    situationalMult =
      1
      + ((enemy.isElite || enemy.isBoss) ? (meta.eliteBossDmgPct || 0) : 0)
      + (enemy.hp / enemy.maxHp > 0.7 ? (meta.highHpDmgPct || 0) : 0)
      + (hasAnyDebuff(enemy) ? (meta.debuffDmgPct || 0) : 0)
      + (waveNum <= 5 ? (meta.early5WaveDmgPct || 0) : 0)
      + (learnedCount * (meta.perLearnedSkillDmgPct || 0))
      + (Number(options.extraSituationalPct) || 0);
  }

  // 8. Vulnerable (Drone +30%/+45%) & Frostbite stacking multiplier
  const vulnMult = trueDamage ? 1.0 : getDamageTakenFactor(enemy, damageType);

  // 8a. Distance Damage Falloff + Point-Blank Execution Bonus (strictly gated on usePipeline && !isDot && !trueDamage)
  let distanceMult = 1.0;
  const applyDistanceCurve = options.usePipeline === true && !isDot && !trueDamage;
  if (applyDistanceCurve) {
    distanceMult = computeDistanceDamageMult(enemy.y, skillId);
  }

  let finalDmg = rawDmg * distanceMult * critMult * Math.max(0.2, situationalMult) * resistMult * vulnMult;
  let isPercentHp = Boolean(options.isPercentHp);

  // 8b. Cross-Elemental Reactions (strictly gated on usePipeline && !noReactions && non-DoT!)
  let reactionType = '';
  let reactionBonus = 0;
  let reactionSplashRadius = 0;
  let reactionSplashDmg = 0;
  let reactionSplashType = damageType;
  if (options.usePipeline === true && !options.noReactions && !isDot && !trueDamage && finalDmg > 0) {
    const hasFreeze = isFrozen(enemy);
    const hasFrost = hasFreeze || isFrostbitten(enemy);
    const hasBurn = isBurning(enemy);
    const tags = Array.isArray(options.tags) ? options.tags : [];
    const isExplosiveOrHeavy =
      skillId === 'armored_car' || tags.includes('explosive') || tags.includes('heavy');

    if (damageType === 'fire' && hasFrost) {
      // Thermal Shock (Steam): Fire hits Freeze/Frostbite -> +35% burst + AoE steam pulse (radius 48)
      reactionType = 'steam';
      reactionBonus = finalDmg * 0.35;
      finalDmg += reactionBonus;
      reactionSplashRadius = 48;
      reactionSplashDmg = Math.max(1, reactionBonus);
      reactionSplashType = 'fire';
    } else if (damageType === 'electric' && hasBurn) {
      // Overload / Catalyst: Electric hits Burn -> +30% splash shockwave (radius 56) + 0.35s stun
      reactionType = 'catalyst';
      reactionBonus = finalDmg * 0.30;
      finalDmg += reactionBonus;
      reactionSplashRadius = 56;
      reactionSplashDmg = Math.max(1, reactionBonus);
      reactionSplashType = 'electric';
    } else if (damageType === 'physical' && isExplosiveOrHeavy && hasFreeze) {
      // Cryo Shatter: Explosive/Heavy/Car Physical hits Frozen -> +35% shatter burst
      reactionType = 'shatter';
      reactionBonus = finalDmg * 0.35;
      finalDmg += reactionBonus;
    }
  }

  // 9. Capped %HP Procs (暴百 Crit Max-HP / 头百 Hit Max-HP)
  if (allowProcs && !trueDamage && finalDmg > 0) {
    if (isCrit && (meta.critMaxHpPct || 0) > 0) {
      const cap = baseATK * (meta.critMaxHpCapMult || 4.0);
      const bonus = Math.min(enemy.maxHp * meta.critMaxHpPct, cap);
      if (bonus > 0) {
        finalDmg += bonus;
        isPercentHp = true;
      }
    }
    if ((meta.hitMaxHpPct || 0) > 0) {
      const cap = baseATK * (meta.hitMaxHpCapMult || 3.0);
      const bonus = Math.min(enemy.maxHp * meta.hitMaxHpPct, cap);
      if (bonus > 0) {
        finalDmg += bonus;
        isPercentHp = true;
      }
    }
  }

  // 10. Non-Boss/Elite 秒杀 (Instakill Gem)
  let triggeredInstakill = false;
  if (allowProcs && !enemy.isBoss && !enemy.isElite && (meta.instakillChance || 0) > 0 && finalDmg > 0) {
    if (random(state) < meta.instakillChance) {
      const cap = baseATK * (meta.instakillCapMult || 2500);
      const execDmg = Math.min(enemy.hp, cap);
      if (execDmg > finalDmg) finalDmg = execDmg;
      triggeredInstakill = true;
      if (state.stats) state.stats.instakills = (state.stats.instakills || 0) + 1;
      emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'instakill' });
      addEffect(state, {
        kind: 'instakill_slash',
        x: enemy.x,
        y: enemy.y,
        radius: enemy.radius + 14,
        timer: 0.35,
        maxTimer: 0.35,
        damageType: 'physical',
      });
    }
  }

  const applied = Math.max(1, Math.min(enemy.hp, finalDmg));
  enemy.hp = Math.max(0, enemy.hp - applied);
  enemy.flashTimer = 0.08;
  enemy.lastDamageType = damageType;
  enemy.lastSkillId = skillId;

  // Direct-hit suppression: drop unhit rush-in immediately, apply brief 80ms micro-stagger,
  // and set lightweight visual-only hit flash + recoil timers (zero impact on enemy.y physics)
  if (!isDot && applied > 0) {
    enemy.everHit = true;
    enemy.hitStaggerTimer = 0.08;
    enemy.hitFlashTimer = 0.06;
    enemy.hitRecoil = Math.min(1, (enemy.hitRecoil || 0) + (isCrit ? 0.9 : 0.55));
  }

  recordSkillDamage(state, skillId, applied);
  if (state.stats) {
    const element = trueDamage || triggeredInstakill ? 'true' : damageType;
    const byElement = state.stats.damageByElement || (state.stats.damageByElement = {});
    byElement[element] = (byElement[element] || 0) + applied;
  }

  const hitX = enemy.x;
  const hitY = enemy.y;
  const hitPayload = {
    targetId: enemy.id,
    x: hitX,
    y: hitY - (enemy.radius || 12) * 0.4,
    amount: Math.round(applied),
    damageType,
    isCrit,
    isWeak: !trueDamage && resistMult > 1.05,
    isResist: !trueDamage && resistMult < 0.95 && resistMult > 0,
    isPercentHp: isPercentHp || triggeredInstakill,
    skillId,
  };
  if (!isDot && (hitPayload.isResist || hitPayload.isWeak) && options.aimedShot
      && state.time >= (state.nextArmorCueAt || 0)) {
    emit(state, 'popup', { x: hitX, y: hitY, tag: hitPayload.isResist ? 'armor_resist' : 'vulnerable_hit' });
    state.nextArmorCueAt = state.time + 1.8;
  }
  if (applyDistanceCurve) {
    if (distanceMult >= 1.15) hitPayload.pointBlank = true;
    else if (distanceMult <= 0.68) hitPayload.farFalloff = true;
  }
  if (reactionType) hitPayload.reaction = reactionType;
  emit(state, 'hit', hitPayload);

  // Resolve elemental reaction secondary effects & events
  if (reactionType) {
    if (state.stats) state.stats.reactions = (state.stats.reactions || 0) + 1;
    emit(state, 'reaction', {
      reaction: reactionType,
      x: hitX,
      y: hitY,
      damage: Math.round(reactionBonus),
      skillId,
      damageType,
    });
    if (reactionType === 'shatter') {
      emit(state, 'cryo_shatter', {
        x: hitX,
        y: hitY,
        radius: 48,
        enemyId: enemy.id,
      });
    }
    if (reactionType === 'catalyst' && enemy.hp > 0) {
      applyStatus(state, enemy, {
        type: 'stun',
        duration: 0.35,
        skillId,
      });
    }
    if (reactionSplashRadius > 0 && reactionSplashDmg > 0) {
      for (const near of [...(state.enemies || [])]) {
        if (!isTargetableEnemy(near, true) || near.id === enemy.id) continue;
        if (Math.hypot(near.x - hitX, near.y - hitY) <= reactionSplashRadius + (near.radius || 12)) {
          damageEnemy(state, near, reactionSplashDmg, {
            damageType: reactionSplashType,
            skillId,
            hitsAir: true,
            noCrit: true,
            allowProcs: false,
            noReactions: true,
          });
        }
      }
    }
  }

  // 11. On-Hit Reactions & Non-Boss Teleport Gem (if enemy survived)
  if (enemy.hp > 0 && !isDot) {
    // Troll Boss regenerates 2.5% Max HP over 5s after taking damage
    if (enemy.kind === 'boss_troll' && def.special?.onHitRegenDuration > 0) {
      enemy.regenTimer = def.special.onHitRegenDuration;
    }

    // Chaos Maker summons scaled minions on taking hits (with internal cooldown & cap)
    if (enemy.kind === 'boss_chaos_maker' && def.special?.summonKind) {
      const maxSum = def.special.maxSummons || 10;
      if ((enemy.summonCooldown || 0) <= 0 && (enemy.summonsSpawned || 0) < maxSum) {
        enemy.summonCooldown = def.special.summonOnHitCooldown || 4.5;
        const cnt = Math.min(def.special.summonCount || 2, maxSum - (enemy.summonsSpawned || 0));
        for (let i = 0; i < cnt; i += 1) {
          const ox = (i === 0 ? -24 : 24) + (random(state) - 0.5) * 12;
          spawnScaledMinion(state, def.special.summonKind, enemy.x + ox, enemy.y + 14, 0.85, { xp: 0 });
          enemy.summonsSpawned = (enemy.summonsSpawned || 0) + 1;
        }
      }
    }

    // Non-Boss 传送 (Teleport back to y = 24)
    if (allowProcs && !enemy.isBoss && (meta.teleportChance || 0) > 0 && enemy.y > 46) {
      if (random(state) < meta.teleportChance) {
        if (teleportEnemyToSpawn(state, enemy)) {
          if (state.stats) state.stats.teleports = (state.stats.teleports || 0) + 1;
        }
      }
    }
  }

  if (enemy.hp <= 0 && !enemy.dead) {
    killEnemy(state, enemy, skillId, {
      damageType,
      element: options.element || damageType,
    });
  }

  return applied;
}

/**
 * Handles enemy death: XP grant, Kill-Streak Combo, Overdrive charge, splitter spawn,
 * volatile blast, wall heal gems, Burning Death Blast combo, and Elite Kill Supply Crate Roulette!
 */
export function killEnemy(state, enemy, sourceSkillId = null, _options = {}) {
  if (!state || !enemy || enemy.dead) return;
  const wasBurning = isBurning(enemy);
  enemy.dead = true;
  enemy.hp = 0;

  const killOpts = (sourceSkillId && typeof sourceSkillId === 'object')
    ? { ...sourceSkillId, ...(_options && typeof _options === 'object' ? _options : {}) }
    : (_options && typeof _options === 'object' ? _options : {});
  const resolvedSkillId = typeof sourceSkillId === 'string' && sourceSkillId
    ? sourceSkillId
    : (typeof killOpts.skillId === 'string' && killOpts.skillId ? killOpts.skillId : (enemy.lastSkillId || null));
  const resolvedDamageType = typeof killOpts.damageType === 'string' && killOpts.damageType
    ? killOpts.damageType
    : (typeof killOpts.element === 'string' && killOpts.element ? killOpts.element : (enemy.lastDamageType || 'physical'));
  const resolvedElement = typeof killOpts.element === 'string' && killOpts.element
    ? killOpts.element
    : resolvedDamageType;

  state.kills = (state.kills || 0) + 1;
  if (enemy.isElite) state.eliteKills = (state.eliteKills || 0) + 1;
  if (enemy.isBoss) state.bossKills = (state.bossKills || 0) + 1;

  // Kill-Streak Combo tracking & milestone cues
  const combo = ensureComboState(state);
  combo.count = (combo.count || 0) + 1;
  combo.timer = 3.8;
  if (combo.count > (combo.best || 0)) combo.best = combo.count;
  if (state.stats) {
    state.stats.maxCombo = Math.max(state.stats.maxCombo || 0, combo.count);
  }
  if (COMBO_MILESTONES.has(combo.count)) {
    emit(state, 'combo_milestone', {
      combo: combo.count,
      count: combo.count,
      x: enemy.x,
      y: enemy.y,
    });
  }

  // Fever Overdrive charging (only while not active)
  const od = ensureOverdriveState(state);
  const maxCharge = Number.isFinite(od.maxCharge) && od.maxCharge > 0 ? od.maxCharge : 100;
  if ((od.activeTimer || 0) <= 0) {
    const prevCharge = Number(od.charge) || 0;
    const gain = enemy.isBoss ? 35 : enemy.isElite ? 16 : 4;
    od.charge = Math.min(maxCharge, prevCharge + gain);
    if (prevCharge < maxCharge && od.charge >= maxCharge) {
      emit(state, 'overdrive_ready', {
        x: HERO_POS.x,
        y: ARENA.fenceY,
        charge: od.charge,
      });
    }
  }

  // Keep Levels 1-3 fast & snappy (instant hook), then compensate widened Lv.6+ curve across Waves 5-20
  const xpScale = computeStageXpScale(state);
  const wCur = state.wave?.current || 1;
  const waveXpPace = wCur <= 4 ? 1.85 : wCur <= 7 ? 1.45 : 1.05;
  const rawXp = Math.max(0, Number(enemy.xp) || 0);
  const xpGain = rawXp > 0 ? rawXp * xpScale * waveXpPace : 0;
  if (xpGain > 0) {
    state.xp = (state.xp || 0) + xpGain;
    emit(state, 'xp_orb', {
      x: enemy.x,
      y: enemy.y,
      amount: Math.round(xpGain * 1000) / 1000 || xpGain,
      isElite: Boolean(enemy.isElite),
      isBoss: Boolean(enemy.isBoss),
    });
    if (state.phase === 'draft' && state.draft) {
      queuePendingDraftsIfOpen(state);
    }
  }

  emit(state, 'enemy_kill', {
    x: enemy.x,
    y: enemy.y,
    kind: enemy.kind,
    isElite: Boolean(enemy.isElite),
    isBoss: Boolean(enemy.isBoss),
    damageType: resolvedDamageType,
    element: resolvedElement,
    skillId: resolvedSkillId,
    xp: xpGain > 0 ? Math.round(xpGain) : 0,
    combo: combo.count,
  });

  const def = ENEMIES[enemy.kind];
  const meta = ensureMetaStats(state);

  // Parasite Splitter spawns 3 scaled mini_rusher on death
  if (def?.special?.splitKind && def.special.splitCount > 0) {
    const count = def.special.splitCount;
    const hpRatio = def.special.splitHpMult || 0.30;
    for (let i = 0; i < count; i += 1) {
      const ox = (i - (count - 1) / 2) * 16;
      spawnScaledMinion(state, def.special.splitKind, enemy.x + ox, enemy.y, hpRatio, { xp: 0 });
    }
  }

  // Volatile Elite modifier deals wall shockwave if it dies right on the barricade
  if ((enemy.deathBlastWallDmgMult || 0) > 0 && enemy.y >= ARENA.fenceY - 64) {
    applyWallDamage(state, Math.round(enemy.damage * enemy.deathBlastWallDmgMult), enemy, {
      isMelee: false,
      hitX: enemy.x,
    });
    addEffect(state, {
      kind: 'explosion',
      x: enemy.x,
      y: enemy.y,
      radius: 56,
      timer: 0.35,
      maxTimer: 0.35,
      damageType: 'fire',
    });
  }

  // Wall Heal Gems on Kill / Elite & Boss Kill
  if ((meta.killHealFlat || 0) > 0) {
    healWall(state, meta.killHealFlat, 'kill_heal');
  }
  if ((enemy.isElite || enemy.isBoss) && (meta.eliteKillHealPct || 0) > 0 && state.fence) {
    healWall(state, Math.round(state.fence.maxHp * meta.eliteKillHealPct), 'elite_kill_heal');
  }

  // Elite Kill Supply Drop -> queues Slot-Machine Roulette (1: 55%, 3: 33%, 5: 12%)
  if (enemy.isElite && enemy.dropsRoulette) {
    const r = random(state);
    const rolls = r < 0.55 ? 1 : r < 0.88 ? 3 : 5;
    if (!Array.isArray(state.pendingRoulettes)) state.pendingRoulettes = [];
    state.pendingRoulettes.push({
      id: uid(state, 'roul'),
      wave: state.wave?.current || 1,
      rolls,
    });
    emit(state, 'elite_drop', {
      x: enemy.x,
      y: enemy.y,
      wave: state.wave?.current || 1,
      rolls,
    });
    addEffect(state, {
      kind: 'crate_drop',
      x: enemy.x,
      y: enemy.y,
      radius: 26,
      timer: 0.8,
      maxTimer: 0.8,
      damageType: 'physical',
    });
  }

  // Notify skill hooks (e.g. Fuel Bomb + Thermobaric Burning Death Blast combo)
  if (skillHooks.onEnemyKilled) {
    skillHooks.onEnemyKilled(state, enemy, resolvedSkillId, wasBurning);
  }
}

/**
 * Wall Defense Damage Pipeline (#7, #13, #14).
 * No free lethal surge cheese — dropping to 0 Wall HP causes defeat!
 */
export function applyWallDamage(state, rawDamage, attacker = null, opts = {}) {
  if (!state?.fence || state.fence.hp <= 0 || !(rawDamage > 0)) return 0;
  const meta = ensureMetaStats(state);
  const wallSkills = Array.isArray(meta.wallSkills) ? meta.wallSkills : [];
  const hitX = Number.isFinite(opts.hitX) ? opts.hitX : (attacker?.x ?? ARENA.heroX);
  const isRanged = Boolean(opts.isRanged);
  const isMelee = Boolean(opts.isMelee);
  const wallRatio = () => (state.fence.maxHp > 0 ? clamp(state.fence.hp / state.fence.maxHp, 0, 1) : 0);

  // 1. Ballistic Deflector (Bastion Lv.15): 20% chance to reflect ranged shots back at attacker!
  if (isRanged && wallSkills.includes('deflect_ranged') && random(state) < 0.20) {
    emit(state, 'popup', { x: hitX, y: ARENA.fenceY - 14, tag: 'deflect' });
    emit(state, 'wall_hit', {
      x: hitX,
      y: ARENA.fenceY,
      amount: 0,
      ratio: wallRatio(),
      blockedByImmunity: false,
      blockedByShield: false,
      deflected: true,
    });
    emit(state, 'wall_skill', { wallSkillId: 'deflect_ranged', x: hitX, y: ARENA.fenceY });
    if (attacker && isLivingEnemy(attacker)) {
      const reflDmg = Math.max(rawDamage * 2, (meta.baseAtk || 40) * 1.5);
      damageEnemy(state, attacker, reflDmg, {
        damageType: 'physical',
        skillId: 'wall',
        hitsAir: true,
      });
    }
    return 0;
  }

  // 2. Emergency Shield (Bastion Lv.19): 15% chance to nullify hit completely (preserves immunity stacks!)
  if (wallSkills.includes('emergency_shield') && !opts.ignoreShield && random(state) < 0.15) {
    state.fence.shieldTimer = 0.25;
    emit(state, 'wall_hit', {
      x: hitX,
      y: ARENA.fenceY,
      amount: 0,
      ratio: wallRatio(),
      blockedByImmunity: false,
      blockedByShield: true,
      deflected: false,
    });
    emit(state, 'wall_skill', { wallSkillId: 'emergency_shield', x: hitX, y: ARENA.fenceY });
    addEffect(state, {
      kind: 'shield_flash',
      x: hitX,
      y: ARENA.fenceY,
      radius: 48,
      timer: 0.3,
      maxTimer: 0.3,
      damageType: 'energy',
    });
    return 0;
  }

  // 3. Wall Immunity Stacks (blocks hit completely + 70% ATK counterattack!)
  if ((state.fence.immunityHits || 0) > 0 && !opts.ignoreImmunity) {
    state.fence.immunityHits -= 1;
    state.fence.shieldTimer = 0.25;
    emit(state, 'popup', { x: hitX, y: ARENA.fenceY - 14, tag: 'wall_immune' });
    emit(state, 'wall_hit', {
      x: hitX,
      y: ARENA.fenceY,
      amount: 0,
      ratio: wallRatio(),
      blockedByImmunity: true,
      blockedByShield: false,
      deflected: false,
    });
    addEffect(state, {
      kind: 'shield_flash',
      x: hitX,
      y: ARENA.fenceY,
      radius: 42,
      timer: 0.28,
      maxTimer: 0.28,
      damageType: 'energy',
    });
    if (attacker && isLivingEnemy(attacker)) {
      const counterMult = meta.wallCounterMult || 0.70;
      damageEnemy(state, attacker, counterMult, {
        usePipeline: true,
        coeff: counterMult,
        skillMetaMult: 1,
        damageType: 'physical',
        skillId: 'wall',
        hitsAir: true,
        noCrit: false,
      });
    }
    return 0;
  }

  // 4. Reinforced Armor / Wall % DR & Flat DR
  let pctDr = clamp(Number(state.fence.pctDr) || 0, 0, 0.75);
  if (pctDr < 0.10 && wallSkills.includes('reinforced_armor')) {
    pctDr = 0.10;
  }
  const flatDr = Math.max(0, Number(state.fence.flatDr) || 0);
  const afterPct = rawDamage * (1 - pctDr);
  const appliedFlatDr = Math.min(flatDr, afterPct * 0.65);
  const finalDmg = Math.max(1, Math.round(afterPct - appliedFlatDr));

  const lostHp = Math.min(state.fence.hp, finalDmg);
  const sourceKind = attacker?.kind || opts.sourceKind;
  const wave = Math.max(1, Math.floor(state.wave?.current || 1));
  state.fence.hp -= lostHp;
  if (state.stats && Object.hasOwn(ENEMIES, sourceKind)) {
    const byWave = state.stats.wallDamageByWave ||= {};
    const row = byWave[wave] ||= {};
    row[sourceKind] = (row[sourceKind] || 0) + lostHp;
  }
  state.fence.flashTimer = 0.22;
  state.fence.waveHitTaken = true;
  if (state.stats) {
    state.stats.fenceDamage = (state.stats.fenceDamage || 0) + finalDmg;
  }

  emit(state, 'wall_hit', {
    x: hitX,
    y: ARENA.fenceY,
    amount: lostHp,
    wave,
    sourceKind,
    ratio: wallRatio(),
    blockedByImmunity: false,
    blockedByShield: false,
    deflected: false,
  });

  // 5. Wall Defense Retaliation & On-Hit Skills (Shockwave, Fire Moat, Electric Fence, Warp Counter)
  if (state.fence.hp > 0 && skillHooks.onWallDamaged) {
    skillHooks.onWallDamaged(state, attacker, { isMelee, isRanged, finalDmg, hitX });
  }

  return finalDmg;
}

// =============================================================================
// Primary Firearm Firing & Physical Segment Collision
// =============================================================================
function fireGunVolleyRow(state, gunStats, angle) {
  const count = Math.max(1, gunStats.volleyCount);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const perpX = -sin;
  const perpY = cos;
  const muzzleX = ARENA.heroX + cos * 14;
  const muzzleY = ARENA.heroY + sin * 14;
  const manualAimCrit = state.manualAim?.active === true ? 0.15 : 0;

  // Parallel volley spacing + subtle fan cone:
  // Hits a lone Boss (r=26-32) with ALL parallel bullets while fanning cleanly across hordes!
  const lateralStep = count <= 2 ? 10 : count === 3 ? 9 : 8;
  const angleStep = count <= 2 ? 0.045 : 0.038;

  for (let i = 0; i < count; i += 1) {
    const idx = i - (count - 1) / 2;
    const bx = clamp(muzzleX + perpX * idx * lateralStep, 8, ARENA.width - 8);
    const by = muzzleY + perpY * idx * lateralStep;
    const a = angle + idx * angleStep;

    addProjectile(state, {
      kind: 'gun_bullet',
      owner: 'player',
      aimedShot: Boolean(state.manualAim?.active || state.gunLock),
      skillId: 'gun',
      x: bx,
      y: by,
      vx: Math.cos(a) * gunStats.projectileSpeed,
      vy: Math.sin(a) * gunStats.projectileSpeed,
      radius: gunStats.bulletRadius,
      angle: a,
      damageType: gunStats.damageType,
      element: gunStats.element,
      isBallistic: true,
      hitsAir: true,
      visualScale: gunStats.bulletVisualScale,
      pierceLeft: gunStats.pierce,
      bouncesLeft: gunStats.wallBounces,
      evolved: gunStats.element !== 'physical' || gunStats.splitCount >= 4 || gunStats.explosive,
      coeff: gunStats.baseCoeff,
      inRunTotalMult: gunStats.inRunTotalMult,
      critChanceAdd: (gunStats.critChanceAdd || 0) + manualAimCrit,
      critDmgAdd: gunStats.critDmgAdd,
      splitCount: gunStats.splitCount,
      splitDmgRatio: gunStats.splitDmgRatio,
      splitExplosive: gunStats.splitExplosive,
      explosive: gunStats.explosive,
      explosiveDmgRatio: gunStats.explosiveDmgRatio,
      explosiveRadius: gunStats.explosiveRadius,
      burnDuration: gunStats.burnDuration,
      burnCoeff: gunStats.burnCoeff,
      paralyzeDuration: gunStats.paralyzeDuration,
      freezeDuration: gunStats.freezeDuration,
      cryoShardCount: gunStats.cryoShardCount,
      cryoShardDmgRatio: gunStats.cryoShardDmgRatio,
      cryoShardFreeze: gunStats.cryoShardFreeze,
      life: 2.2,
    });
  }

  emit(state, 'shot', {
    x: muzzleX,
    y: muzzleY,
    angle,
    element: gunStats.element,
    isVolley: count > 1,
    isSplit: false,
  });
}

// A tap commits the gun to a visible enemy for three seconds. Free aim always takes precedence.
export function lockGunTarget(state, targetId, chooseThreat = false) {
  if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused) return { ok: false };
  const enemies = state.enemies || [];
  const canLock = enemy => isTargetableEnemy(enemy) && enemy.y >= 0;
  const target = chooseThreat
    ? enemies.filter(canLock).reduce((best, enemy) => {
        const score = (enemy.throwWinding ? 2000 : enemy.priority ? 1000 : 0) + enemy.y;
        return !best || score > best.score ? { enemy, score } : best;
      }, null)?.enemy
    : enemies.find(enemy => enemy.id === targetId && canLock(enemy));
  if (!target) {
    state.gunLock = null;
    return { ok: false };
  }
  state.gunLock = { targetId: target.id, until: state.time + 3 };
  return { ok: true, targetId: target.id };
}

function resolveHeroAimAngle(state) {
  if (state.manualAim?.active) {
    const tx = clamp(Number(state.manualAim.x) || ARENA.heroX, 8, ARENA.width - 8);
    const ty = Math.min(ARENA.heroY - 24, Number(state.manualAim.y) || ARENA.fenceY * 0.5);
    return {
      hasTarget: true,
      angle: Math.atan2(ty - ARENA.heroY, tx - ARENA.heroX),
    };
  }
  if (state.gunLock) {
    const locked = state.time < state.gunLock.until && state.enemies.find(e => e.id === state.gunLock.targetId && isTargetableEnemy(e));
    if (locked) return { hasTarget: true, angle: Math.atan2(locked.y - ARENA.heroY, locked.x - ARENA.heroX) };
    state.gunLock = null;
  }
  const mode = state.hero?.targeting || 'foremost';
  // Target enemies as soon as they cross the top edge (y >= 0) for instant-hook Stage 1 pacing
  const target = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 620, mode, { hitsAir: true, minY: 0 });
  if (!target) return { hasTarget: false, angle: state.hero?.angle ?? -Math.PI / 2 };
  return {
    hasTarget: true,
    angle: Math.atan2(target.y - ARENA.heroY, target.x - ARENA.heroX),
  };
}

function updateHeroGun(state, dt) {
  const gun = ensureGunState(state);
  const gunStats = syncGunState(state);

  if (gun.fireTimer > 0) gun.fireTimer = Math.max(0, gun.fireTimer - dt);

  // Active reload countdown
  if (gun.reloadTimer > 0) {
    gun.reloadTimer = Math.max(0, gun.reloadTimer - dt);
    if (gun.reloadTimer <= 0) {
      gun.mag = gunStats.maxMag;
      gun.burstQueue = 0;
      gun.burstTimer = 0;
      emit(state, 'reload_done', {
        mag: gun.mag,
        x: HERO_POS.x,
        y: HERO_POS.y,
      });
    }
    return;
  }

  const aim = resolveHeroAimAngle(state);
  if (aim.hasTarget && state.hero) {
    state.hero.angle = aim.angle;
  }

  // Drain queued sequential 连发 burst rows (extra burst rows consume 0 extra mag rounds — 1 round per cycle)
  if ((gun.burstQueue || 0) > 0) {
    gun.burstTimer = Math.max(0, (gun.burstTimer || 0) - dt);
    if (gun.burstTimer <= 0) {
      const fireAngle = aim.hasTarget ? aim.angle : (state.hero?.angle ?? -Math.PI / 2);
      fireGunVolleyRow(state, gunStats, fireAngle);
      gun.burstQueue -= 1;
      gun.burstTimer = gun.burstQueue > 0 ? 0.085 : 0;
      if (gun.burstQueue <= 0 && gun.mag <= 0) {
        gun.reloadTimer = gunStats.reloadTime;
        emit(state, 'reload_start', {
          duration: gunStats.reloadTime,
          x: HERO_POS.x,
          y: HERO_POS.y,
        });
        return;
      }
    }
    return;
  }

  if (!aim.hasTarget) {
    // Auto-refill magazine after 1.5s idle with no targets
    if (gun.mag < gunStats.maxMag) {
      gun.idleTimer = (gun.idleTimer || 0) + dt;
      if (gun.idleTimer >= gunStats.idleRefillTime) {
        gun.mag = gunStats.maxMag;
        gun.idleTimer = 0;
      }
    } else {
      gun.idleTimer = 0;
    }
    return;
  }

  gun.idleTimer = 0;

  if (gun.fireTimer <= 0 && gun.mag > 0) {
    fireGunVolleyRow(state, gunStats, aim.angle);
    gun.mag = Math.max(0, gun.mag - 1);
    const extraBursts = Math.max(0, gunStats.burstCount - 1);
    const baseInterval = (state.overdrive?.activeTimer || 0) > 0
      ? Math.max(MIN_ATTACK_INTERVAL, gunStats.fireInterval / 1.45)
      : gunStats.fireInterval;
    // Next shot cycle begins after fireInterval + burst sequence duration
    gun.fireTimer = baseInterval + extraBursts * 0.085;

    if (extraBursts > 0) {
      gun.burstQueue = extraBursts;
      gun.burstTimer = 0.085;
    } else if (gun.mag <= 0) {
      gun.burstQueue = 0;
      gun.reloadTimer = gunStats.reloadTime;
      emit(state, 'reload_start', {
        duration: gunStats.reloadTime,
        x: HERO_POS.x,
        y: HERO_POS.y,
      });
    }
  }
}

function segmentCircleHitT(x0, y0, x1, y1, cx, cy, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) {
    const distSq = (cx - x0) * (cx - x0) + (cy - y0) * (cy - y0);
    return distSq <= r * r ? 0 : -1;
  }
  const t = clamp(((cx - x0) * dx + (cy - y0) * dy) / lenSq, 0, 1);
  const px = x0 + dx * t;
  const py = y0 + dy * t;
  const distSq = (cx - px) * (cx - px) + (cy - py) * (cy - py);
  return distSq <= r * r ? t : -1;
}

function triggerGunExplosion(state, proj, hitEnemy, hitX, hitY) {
  const radius = proj.explosiveRadius || 38;
  const ratio = proj.explosiveDmgRatio || 0.60;
  const blastCoeff = (proj.coeff || 0.28) * ratio;

  addEffect(state, {
    kind: 'explosion',
    x: hitX,
    y: hitY,
    radius,
    timer: 0.26,
    maxTimer: 0.26,
    damageType: 'physical',
  });

  for (const enemy of [...(state.enemies || [])]) {
    if (!isTargetableEnemy(enemy, true)) continue;
    // Splash hits surrounding enemies for full blastCoeff, primary target for 35% shockwave
    if (Math.hypot(enemy.x - hitX, enemy.y - hitY) <= radius + (enemy.radius || 12)) {
      const c = hitEnemy && enemy.id === hitEnemy.id ? blastCoeff * 0.35 : blastCoeff;
      damageEnemy(state, enemy, c, {
        usePipeline: true,
        coeff: c,
        inRunTotalMult: proj.inRunTotalMult ?? 1,
        damageType: 'physical',
        isBallistic: false,
        hitsAir: true,
        skillId: 'gun',
        tags: ['explosive'],
        critChanceAdd: proj.critChanceAdd || 0,
        critDmgAdd: proj.critDmgAdd || 0,
      });
    }
  }
}

function spawnGunSplitBullets(state, proj, hitEnemy, hitX, hitY) {
  const count = proj.splitCount || 0;
  if (count <= 0) return;
  const angles = count >= 4
    ? [proj.angle - 0.62, proj.angle + 0.62, proj.angle - 1.85, proj.angle + 1.85]
    : [proj.angle - 0.72, proj.angle + 0.72];
  const subCoeff = (proj.coeff || 0.28) * (proj.splitDmgRatio || 0.50);

  emit(state, 'bullet_split', {
    x: hitX,
    y: hitY,
    element: proj.element || proj.damageType || 'physical',
  });

  for (const a of angles) {
    addProjectile(state, {
      kind: 'split_bullet',
      owner: 'player',
      skillId: 'gun',
      x: hitX,
      y: hitY,
      vx: Math.cos(a) * 500,
      vy: Math.sin(a) * 500,
      radius: Math.max(2.6, (proj.radius || 3.5) * 0.78),
      angle: a,
      damageType: proj.damageType,
      element: proj.element,
      isBallistic: true,
      hitsAir: true,
      visualScale: (proj.visualScale || 1) * 0.78,
      pierceLeft: 0,
      bouncesLeft: 0,
      evolved: Boolean(proj.splitExplosive),
      coeff: subCoeff,
      inRunTotalMult: proj.inRunTotalMult ?? 1,
      critChanceAdd: proj.critChanceAdd || 0,
      critDmgAdd: proj.critDmgAdd || 0,
      explosive: Boolean(proj.splitExplosive),
      explosiveDmgRatio: proj.explosiveDmgRatio || 0.60,
      explosiveRadius: Math.round((proj.explosiveRadius || 38) * 0.85),
      hitIds: [hitEnemy.id],
      life: 0.75,
    });
  }
}

function spawnGunCryoShards(state, proj, hitEnemy, hitX, hitY) {
  const count = proj.cryoShardCount || 4;
  const shardCoeff = (proj.coeff || 0.28) * (proj.cryoShardDmgRatio || 0.55);
  emit(state, 'cryo_shatter', {
    x: hitX,
    y: hitY,
    radius: 44,
    enemyId: hitEnemy?.id || null,
  });
  for (let i = 0; i < count; i += 1) {
    const a = (Math.PI * 2 * i) / count + 0.4;
    addProjectile(state, {
      kind: 'dry_ice_shard',
      owner: 'player',
      skillId: 'gun',
      x: hitX,
      y: hitY,
      vx: Math.cos(a) * 420,
      vy: Math.sin(a) * 420,
      radius: 3.5,
      angle: a,
      damageType: 'ice',
      element: 'ice',
      isBallistic: true,
      hitsAir: true,
      visualScale: 0.9,
      pierceLeft: 1,
      bouncesLeft: 0,
      coeff: shardCoeff,
      inRunTotalMult: proj.inRunTotalMult ?? 1,
      freezeDuration: proj.cryoShardFreeze || 0.6,
      hitIds: [hitEnemy.id],
      life: 0.55,
    });
  }
}

function handleGunBulletHit(state, proj, enemy, hitX, hitY) {
  const wasFrozen = isFrozen(enemy);
  const dealt = damageEnemy(state, enemy, proj.coeff, {
    usePipeline: true,
    coeff: proj.coeff,
    inRunTotalMult: proj.inRunTotalMult ?? 1,
    damageType: proj.damageType || 'physical',
    isBallistic: true,
    hitsAir: true,
    aimedShot: proj.aimedShot,
    skillId: 'gun',
    critChanceAdd: proj.critChanceAdd || 0,
    critDmgAdd: proj.critDmgAdd || 0,
  });

  if (dealt > 0 && proj.aimedShot && enemy.throwWinding && enemy.attacking) {
    enemy.throwWinding = false;
    enemy.telegraphTimer = 0;
    enemy.attackTimer = enemy.attackInterval || 1.7;
    enemy.attackCooldown = enemy.attackTimer;
    emit(state, 'popup', { x: hitX, y: hitY, tag: 'throw_interrupted' });
  }

  // Elemental Gun Bullet procs
  if (dealt > 0 && isLivingEnemy(enemy)) {
    const meta = ensureMetaStats(state);
    if (proj.element === 'fire' && (proj.burnDuration || 0) > 0) {
      const burnDps = (meta.baseAtk || 40) * (proj.burnCoeff || 0.35) * (1 + (meta.elemDmg?.fire || 0));
      applyStatus(state, enemy, {
        type: 'burn',
        dps: burnDps,
        duration: proj.burnDuration,
        skillId: 'gun',
      });
    } else if (proj.element === 'electric' && (proj.paralyzeDuration || 0) > 0) {
      applyStatus(state, enemy, {
        type: 'paralyze',
        duration: proj.paralyzeDuration,
        skillId: 'gun',
      });
    } else if (proj.element === 'ice' && (proj.freezeDuration || 0) > 0) {
      applyStatus(state, enemy, {
        type: 'freeze',
        duration: proj.freezeDuration,
        skillId: 'gun',
      });
      if ((meta.specialGems?.freezeBurnStacks || 0) > 0) {
        applyStatus(state, enemy, {
          type: 'frostbite',
          stacks: 1,
          duration: 4.0,
          frostburnDps: (meta.baseAtk || 40) * 0.12,
          skillId: 'gun',
        });
      }
      if (wasFrozen && (proj.cryoShardCount || 0) > 0) {
        spawnGunCryoShards(state, proj, enemy, hitX, hitY);
      }
    }
  }

  // Explosive Rounds / Split Blast (immune bullets that deal 0 damage cannot bypass elemental immunity via physical blast)
  if (proj.explosive) {
    const hitDef = ENEMIES[enemy.kind] || ENEMIES.walker;
    const primaryElemImmune = resolveElementResist(hitDef, proj.damageType || 'physical', true, false) <= 0;
    if (dealt > 0 || !primaryElemImmune) {
      triggerGunExplosion(state, proj, enemy, hitX, hitY);
    }
  }

  // Primary Split Bullets (2 or 4)
  if (proj.kind === 'gun_bullet' && (proj.splitCount || 0) > 0) {
    spawnGunSplitBullets(state, proj, enemy, hitX, hitY);
  }
}

// Zero-GC 9x16 Spatial Hash Grid (40x40px cells covering 360x640 arena) for O(1) projectile broadphase
const SPATIAL_CELL = 40;
const SPATIAL_COLS = 9;
const SPATIAL_ROWS = 16;
const SPATIAL_BUCKETS = Array.from({ length: SPATIAL_COLS * SPATIAL_ROWS }, () => []);
const PROJ_CAND_SCRATCH = [];
let spatialQueryStamp = 1;
const enemyVisitedStamp = new WeakMap();

function buildProjectileSpatialGrid(enemies) {
  for (let i = 0; i < SPATIAL_BUCKETS.length; i += 1) {
    SPATIAL_BUCKETS[i].length = 0;
  }
  if (!Array.isArray(enemies) || enemies.length === 0) return 0;
  let active = 0;
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    if (!isLivingEnemy(e) || e.burrowed) continue;
    const r = (e.radius || 12) + 2;
    const c0 = clamp(Math.floor((e.x - r) / SPATIAL_CELL), 0, SPATIAL_COLS - 1);
    const c1 = clamp(Math.floor((e.x + r) / SPATIAL_CELL), 0, SPATIAL_COLS - 1);
    const r0 = clamp(Math.floor((e.y - r) / SPATIAL_CELL), 0, SPATIAL_ROWS - 1);
    const r1 = clamp(Math.floor((e.y + r) / SPATIAL_CELL), 0, SPATIAL_ROWS - 1);
    for (let row = r0; row <= r1; row += 1) {
      const rowBase = row * SPATIAL_COLS;
      for (let col = c0; col <= c1; col += 1) {
        SPATIAL_BUCKETS[rowBase + col].push(e);
      }
    }
    active += 1;
  }
  return active;
}

function updateProjectiles(state, dt) {
  if (!Array.isArray(state.projectiles) || state.projectiles.length === 0) return;
  const initialCount = state.projectiles.length;
  const activeEnemies = buildProjectileSpatialGrid(state.enemies);

  for (let pIdx = 0; pIdx < initialCount; pIdx += 1) {
    const proj = state.projectiles[pIdx];
    if (!proj || proj.life <= 0) continue;
    proj.life -= dt;
    if (proj.life <= 0) continue;

    // Optional homing behavior for interceptor_missile
    if (proj.homing && proj.owner === 'player') {
      const target = selectTarget(state, { x: proj.x, y: proj.y }, 540, 'ranged_or_air', { hitsAir: true });
      if (target) {
        const desired = Math.atan2(target.y - proj.y, target.x - proj.x);
        const speed = Math.hypot(proj.vx, proj.vy) || 340;
        proj.vx = Math.cos(desired) * speed;
        proj.vy = Math.sin(desired) * speed;
        proj.angle = desired;
      }
    }

    const x0 = proj.x;
    const y0 = proj.y;
    const x1 = x0 + proj.vx * dt;
    const y1 = y0 + proj.vy * dt;

    // Enemy projectile heading for defense wall
    if (proj.owner === 'enemy') {
      proj.x = x1;
      proj.y = y1;
      if (proj.y >= ARENA.fenceY) {
        proj.life = 0;
        const enemies = state.enemies || [];
        let attacker = null;
        for (let i = 0; i < enemies.length; i += 1) {
          if (enemies[i] && enemies[i].id === proj.attackerId) {
            attacker = enemies[i];
            break;
          }
        }
        applyWallDamage(state, proj.damage || 10, attacker, { isRanged: true, hitX: proj.x, sourceKind: proj.attackerKind });
      }
      continue;
    }

    // Player projectile: spatial-grid accelerated segment-to-circle collision sorted by hit order
    const hitIds = Array.isArray(proj.hitIds) ? proj.hitIds : (proj.hitIds = []);
    PROJ_CAND_SCRATCH.length = 0;
    const candidates = PROJ_CAND_SCRATCH;
    const projR = proj.radius || 4;
    const halfWidth = proj.width ? proj.width * 0.5 : projR;

    if (activeEnemies > 0) {
      spatialQueryStamp = (spatialQueryStamp + 1) >>> 0 || 1;
      const stamp = spatialQueryStamp;
      const minX = Math.min(x0, x1) - halfWidth;
      const maxX = Math.max(x0, x1) + halfWidth;
      const minY = Math.min(y0, y1) - halfWidth;
      const maxY = Math.max(y0, y1) + halfWidth;
      const c0 = clamp(Math.floor(minX / SPATIAL_CELL), 0, SPATIAL_COLS - 1);
      const c1 = clamp(Math.floor(maxX / SPATIAL_CELL), 0, SPATIAL_COLS - 1);
      const r0 = clamp(Math.floor(minY / SPATIAL_CELL), 0, SPATIAL_ROWS - 1);
      const r1 = clamp(Math.floor(maxY / SPATIAL_CELL), 0, SPATIAL_ROWS - 1);

      for (let row = r0; row <= r1; row += 1) {
        const rowBase = row * SPATIAL_COLS;
        for (let col = c0; col <= c1; col += 1) {
          const bucket = SPATIAL_BUCKETS[rowBase + col];
          for (let b = 0; b < bucket.length; b += 1) {
            const enemy = bucket[b];
            if (enemyVisitedStamp.get(enemy) === stamp) continue;
            enemyVisitedStamp.set(enemy, stamp);
            if (!isLivingEnemy(enemy) || enemy.burrowed) continue;
            if (proj.hitsAir === false && enemy.layer === 'air') continue;
            if (hitIds.length > 0 && hitIds.includes(enemy.id)) continue;
            const t = segmentCircleHitT(x0, y0, x1, y1, enemy.x, enemy.y, (enemy.radius || 12) + halfWidth);
            if (t >= 0) {
              candidates.push({ enemy, t });
            }
          }
        }
      }
    }

    if (candidates.length > 1) {
      candidates.sort((a, b) => a.t - b.t);
    }

    let destroyed = false;
    for (const { enemy, t } of candidates) {
      if (!isLivingEnemy(enemy)) continue;
      const hx = x0 + (x1 - x0) * t;
      const hy = y0 + (y1 - y0) * t;
      hitIds.push(enemy.id);

      if (proj.kind === 'gun_bullet' || proj.kind === 'split_bullet') {
        handleGunBulletHit(state, proj, enemy, hx, hy);
      } else if (proj.kind === 'dry_ice_shard' && proj.skillId === 'gun') {
        const dealt = damageEnemy(state, enemy, proj.coeff, {
          usePipeline: true,
          coeff: proj.coeff,
          inRunTotalMult: proj.inRunTotalMult ?? 1,
          damageType: 'ice',
          isBallistic: true,
          hitsAir: true,
          skillId: 'gun',
        });
        if (dealt > 0 && isLivingEnemy(enemy) && proj.freezeDuration > 0) {
          applyStatus(state, enemy, { type: 'freeze', duration: proj.freezeDuration, skillId: 'gun' });
        }
      } else if (skillHooks.onSkillProjectileHit) {
        skillHooks.onSkillProjectileHit(state, proj, enemy, hx, hy);
      }

      const def = ENEMIES[enemy.kind] || ENEMIES.walker;
      // Ballistic projectiles respect Shield (pierceBlock=1) & Frost Beast (pierceBlock=99)
      const pierceCost = proj.isBallistic ? 1 + (def.pierceBlock || 0) : 1;
      if (proj.pierceLeft >= pierceCost) {
        proj.pierceLeft -= pierceCost;
      } else {
        proj.x = hx;
        proj.y = hy;
        proj.life = 0;
        destroyed = true;
        break;
      }
    }

    if (destroyed) continue;

    proj.x = x1;
    proj.y = y1;

    // Thermobaric shells detonate upon reaching target coordinates even if initial target died in flight
    if (proj.detonateAtDest && hitIds.length === 0 && Number.isFinite(proj.ty) && proj.y <= proj.ty) {
      if (skillHooks.onSkillProjectileHit) {
        skillHooks.onSkillProjectileHit(state, proj, null, proj.x, proj.y);
      }
      proj.life = 0;
      continue;
    }

    // Arena boundary wall ricochet (gun_ricochet / gun_pierce_bounce)
    let bounced = false;
    if (proj.bouncesLeft > 0) {
      if (proj.x <= 6 && proj.vx < 0) {
        proj.x = 6;
        proj.vx = -proj.vx;
        bounced = true;
      } else if (proj.x >= ARENA.width - 6 && proj.vx > 0) {
        proj.x = ARENA.width - 6;
        proj.vx = -proj.vx;
        bounced = true;
      }
      if (proj.y <= 6 && proj.vy < 0) {
        proj.y = 6;
        proj.vy = -proj.vy;
        bounced = true;
      }
      if (bounced) {
        proj.bouncesLeft -= 1;
        proj.angle = Math.atan2(proj.vy, proj.vx);
        // Clearing hitIds on bounce allows ricocheted rounds to re-hit a lone Boss!
        proj.hitIds = [];
        proj.life = Math.max(proj.life, 1.1);
      }
    }

    if (!bounced && (proj.x < -30 || proj.x > ARENA.width + 30 || proj.y < -40 || proj.y > ARENA.height + 20)) {
      proj.life = 0;
    }
  }
}

// =============================================================================
// Enemy Melee & Ranged Wall Attacks + Wall Burn Tick
// =============================================================================
function updateEnemyAttacks(state, dt) {
  if (!Array.isArray(state.enemies)) return;

  // Decay wall visual timers & Flame Zombie / Flame Overlord wall burn
  if (state.fence) {
    if (state.fence.flashTimer > 0) state.fence.flashTimer = Math.max(0, state.fence.flashTimer - dt);
    if (state.fence.shieldTimer > 0) state.fence.shieldTimer = Math.max(0, state.fence.shieldTimer - dt);
    if ((state.fence.burnTimer || 0) > 0) {
      state.fence.burnTimer = Math.max(0, state.fence.burnTimer - dt);
      state.fence.burnTick = (state.fence.burnTick || 0) + dt;
      if (state.fence.burnTick >= 0.5) {
        state.fence.burnTick -= 0.5;
        const dmg = Math.max(1, Math.round((state.fence.burnDps || 4) * 0.5));
        applyWallDamage(state, dmg, null, { ignoreImmunity: true, ignoreShield: true, sourceKind: state.fence.burnSourceKind });
      }
      if (state.fence.burnTimer === 0) {
        state.fence.burnDps = 0;
        state.fence.burnTick = 0;
        state.fence.burnSourceKind = null;
      }
    }
  }

  for (const enemy of [...state.enemies]) {
    if (!isLivingEnemy(enemy) || !enemy.attacking || enemy.burrowed) continue;
    if (isIncapacitated(enemy)) continue;
    if (state.fence && state.fence.hp <= 0) break;

    enemy.attackTimer = (enemy.attackTimer ?? 0.3) - dt;
    enemy.attackCooldown = Math.max(0, enemy.attackTimer);
    if (enemy.attackTimer > 0) {
      if (enemy.kind === 'basketball' && !enemy.throwWinding && enemy.attackTimer <= 1) {
        enemy.throwWinding = true;
        if (!enemy.throwShown) enemy.attackTimer = 1.4;
        enemy.throwShown = true;
        enemy.telegraphDuration = enemy.attackTimer;
        enemy.telegraphTimer = enemy.attackTimer;
        emit(state, 'telegraph', {
          kind: 'throw', x: enemy.x, y: enemy.y, targetX: enemy.x, targetY: ARENA.fenceY,
          radius: enemy.radius + 6, duration: enemy.attackTimer, targetId: enemy.id,
        });
      }
      if (
        (enemy.kind === 'boss_abyssal' || enemy.kind === 'boss_chaos_maker')
        && enemy.attackTimer <= 0.65
        && !enemy.barrageTelegraphSent
      ) {
        enemy.barrageTelegraphSent = true;
        enemy.telegraphTimer = Math.max(enemy.telegraphTimer || 0, enemy.attackTimer);
        emit(state, 'telegraph', {
          kind: 'barrage',
          x: enemy.x,
          y: enemy.y,
          targetX: enemy.x,
          targetY: ARENA.fenceY,
          radius: Math.max(32, (enemy.radius || 28) + 8),
          duration: Math.max(0.25, enemy.attackTimer),
          bossId: enemy.kind,
        });
      }
      continue;
    }
    enemy.barrageTelegraphSent = false;
    enemy.throwWinding = false;
    const baseInterval = enemy.attackInterval || 1.2;
    const enragedCdMult = (enemy.isBoss && enemy.enraged && enemy.kind !== 'boss_corpse_ball') ? 0.8 : 1.0;
    enemy.attackTimer = baseInterval * enragedCdMult;
    enemy.attackCooldown = enemy.attackTimer;

    const def = ENEMIES[enemy.kind] || ENEMIES.walker;
    const special = def.special || {};
    const multiHit = Math.max(1, special.multiHit || 1);

    if (special.ranged) {
      const projSpeed = special.projectileSpeed || 210;
      for (let i = 0; i < multiHit; i += 1) {
        const tx = clamp(enemy.x + (i - (multiHit - 1) / 2) * 18, 24, ARENA.width - 24);
        const startY = enemy.y + (enemy.radius || 12) - i * 16;
        const dx = tx - enemy.x;
        const dy = Math.max(20, ARENA.fenceY - startY);
        const dist = Math.hypot(dx, dy);
        addProjectile(state, {
          kind: enemy.isBoss ? 'boss_bolt' : 'enemy_shot',
          owner: 'enemy',
          attackerId: enemy.id,
          attackerKind: enemy.kind,
          projectileKind: special.projectileKind || 'shot',
          x: enemy.x,
          y: startY,
          vx: (dx / dist) * projSpeed,
          vy: (dy / dist) * projSpeed,
          radius: enemy.isBoss ? 7 : 5,
          angle: Math.atan2(dy, dx),
          damageType: enemy.kind === 'antenna' ? 'electric' : 'physical',
          damage: enemy.damage,
          life: 4.0,
        });
      }
    } else {
      // Melee attacks (Thunder Lizard strikes 2x/attack shredding Wall Immunity!)
      for (let i = 0; i < multiHit; i += 1) {
        if (state.fence.hp <= 0 || !isLivingEnemy(enemy)) break;
        applyWallDamage(state, enemy.damage, enemy, { isMelee: true, hitX: enemy.x });
      }
      if (special.wallIgniteDpsMult > 0 && state.fence && state.fence.hp > 0) {
        state.fence.burnTimer = Math.max(state.fence.burnTimer || 0, special.wallIgniteDuration || 3.0);
        const nextDps = enemy.damage * special.wallIgniteDpsMult;
        if (nextDps >= (state.fence.burnDps || 0)) {
          state.fence.burnDps = nextDps;
          state.fence.burnSourceKind = enemy.kind;
        }
      }
    }
  }
}

export function updateClouds(state, dt) {
  if (!state || !Array.isArray(state.effects)) return;
  let write = 0;
  const arr = state.effects;
  for (let i = 0; i < arr.length; i += 1) {
    const fx = arr[i];
    if (!fx) continue;
    if (typeof fx.timer === 'number') fx.timer -= dt;
    if (!(typeof fx.timer === 'number' && fx.timer <= 0)) {
      if (write !== i) arr[write] = fx;
      write += 1;
    }
  }
  if (write !== arr.length) arr.length = write;
}

/**
 * Compatibility helper used by HUD to display active skill base/effective cooldown.
 */
export function superweaponCooldown(id, _rank = 1, cdr = 0) {
  const baseMap = {
    thermobaric: 4.5,
    dry_ice: 3.8,
    electro_pierce: 3.5,
    armored_car: 8.0,
    high_energy_ray: 7.5,
    guided_laser: 6.0,
    cyclone: 9.0,
    fuel_bomb: 4.0,
    ice_storm: 9.5,
    arc_electron: 4.2,
    air_blade: 4.8,
    airstrike: 12.0,
    drone: 10.0,
  };
  const base = baseMap[id] ?? 6.0;
  return Math.max(0.8, Math.round(base * (1 - clamp(Number(cdr) || 0, 0, 0.7)) * 100) / 100);
}

/**
 * Main combat step: Hero Gun, Projectiles, Enemy Attacks, Wave-Clear Wall Healing, Transient Effects.
 */
export function updateCombat(state, dt) {
  if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused) return;
  if (!(dt > 0)) return;

  // Smoothly decay visual-only hit flash & recoil timers before new hits register this tick
  if (Array.isArray(state.enemies)) {
    for (const enemy of state.enemies) {
      if (!enemy) continue;
      if (enemy.hitFlashTimer > 0) enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);
      if (enemy.hitRecoil > 0) enemy.hitRecoil = Math.max(0, enemy.hitRecoil - dt * 6.5);
    }
  }

  // Tick Kill-Streak Combo decay & Fever Overdrive active timer
  if (state.combo && state.combo.timer > 0) {
    state.combo.timer = Math.max(0, state.combo.timer - dt);
    if (state.combo.timer <= 0) {
      state.combo.count = 0;
    }
  }
  if (state.overdrive && state.overdrive.activeTimer > 0) {
    state.overdrive.activeTimer = Math.max(0, state.overdrive.activeTimer - dt);
  }

  // Process pending wave clears (waveHealPct + repair_drone)
  const waveSys = state.systems?.waves;
  if (waveSys && (waveSys.pendingWaveClears || 0) > 0) {
    const clears = waveSys.pendingWaveClears;
    waveSys.pendingWaveClears = 0;
    const meta = ensureMetaStats(state);
    for (let i = 0; i < clears; i += 1) {
      if ((meta.waveHealPct || 0) > 0 && state.fence) {
        healWall(state, Math.round(state.fence.maxHp * meta.waveHealPct), 'wave_heal');
      }
      if (skillHooks.onWaveCleared) {
        skillHooks.onWaveCleared(state);
      }
    }
  }

  updateHeroGun(state, dt);
  updateProjectiles(state, dt);
  updateEnemyAttacks(state, dt);
  updateClouds(state, dt);
}
