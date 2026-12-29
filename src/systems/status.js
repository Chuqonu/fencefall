/**
 * Full 1:1 《向僵尸开炮》 Status Effect System.
 *
 * Canonical `enemy.statuses` map (#13):
 *   { burn, freeze, slow, paralyze, stun, vulnerable, frostbite }
 *
 * Key rules (#7, #8, #14):
 * - NO flat 400 DPS cap on Burn! Supports both ATK-scaled fire burn AND uncapped True %HP burns
 *   (Fuel Bomb Lv.26 1%/s, Wind 风百, Thermo 温百, Electro 电百, Laser 激百, Scorched Earth, Fallout).
 * - Freeze stops movement & attack, immediately terminates `berserker` <30% invuln/enrage, and
 *   triggers the catalogued `boss_abyssal` heal instead of freezing it.
 * - Paralyze interrupts & locks movement/attacks (respects statusResist like Thunder Lizard -50%).
 * - Vulnerable (+30% / +45% Drone) & stacking Frostbite (+3%/stack + Frostburn gem DoT).
 * - Respects `enemyDef.statusImmune`, Armored Zombie `hitShield` debuff immunity, `metaStats.debuffDurationPct`,
 *   `boss_glutton` -50% debuff duration, and `bandage`/`boss_troll` -75% (-80% Sulfur) heal suppression while burning.
 */
import { DAMAGE_TYPES, clamp, emit, random } from '../shared.js';
import { ENEMIES, resolveElementResist } from '../data/enemies.js';

export const STATUS_TYPES = Object.freeze([
  'burn',
  'freeze',
  'slow',
  'paralyze',
  'stun',
  'vulnerable',
  'frostbite',
]);

export const STATUS_LIMITS = Object.freeze({
  maxDuration: 24,
  maxHardCc: 6,
  minSlow: 0.15,
  dotTick: 0.5,
  defaultFrostbiteMaxStacks: 6,
});

const STATUS_SET = new Set(STATUS_TYPES);
const EPS = 1e-4;

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

// Convert the unpaid time to the same amount at the stronger rate. This
// keeps the original tick schedule without granting damage retroactively.
function carrySeconds(seconds, rate, nextRate) {
  if (!(rate > 0 && nextRate > 0 && seconds > 0)) return 0;
  return Math.min(seconds, STATUS_LIMITS.dotTick) * Math.min(1, rate / nextRate);
}

function isDead(enemy) {
  if (!enemy || enemy.dead === true) return true;
  return finite(enemy.hp) && enemy.hp <= 0;
}

function getDef(enemy) {
  return enemy && typeof enemy.kind === 'string' ? ENEMIES[enemy.kind] || null : null;
}

export function createEmptyStatuses() {
  return {
    burn: null,
    freeze: null,
    slow: null,
    paralyze: null,
    stun: null,
    vulnerable: null,
    frostbite: null,
  };
}

/**
 * Normalizes enemy.statuses into the canonical plain-JSON object shape (#13).
 */
export function ensureStatuses(enemy) {
  if (!enemy || typeof enemy !== 'object') return createEmptyStatuses();
  if (!enemy.statuses || typeof enemy.statuses !== 'object' || Array.isArray(enemy.statuses)) {
    const map = createEmptyStatuses();
    if (Array.isArray(enemy.statuses)) {
      for (const item of enemy.statuses) {
        if (item && typeof item.type === 'string' && STATUS_SET.has(item.type)) {
          map[item.type] = { ...item };
        }
      }
    }
    enemy.statuses = map;
  } else {
    for (const k of STATUS_TYPES) {
      if (!(k in enemy.statuses)) enemy.statuses[k] = null;
    }
  }
  return enemy.statuses;
}

export function isStatusImmune(enemy, type) {
  if (!enemy) return true;
  if (enemy.burrowed) return true;
  const def = getDef(enemy);
  // Armored Zombie's 6-hit shield blocks debuffs too
  if ((enemy.hitShield || 0) > 0 && def?.special?.hitShieldDebuffImmune) {
    return true;
  }
  if (Array.isArray(enemy.statusImmune) && enemy.statusImmune.includes(type)) return true;
  if (Array.isArray(def?.statusImmune) && def.statusImmune.includes(type)) return true;
  return false;
}

export function statusDurationScale(enemy, type, state = null) {
  const def = getDef(enemy);
  let scale = 1.0;

  // Enemy-specific per-type resistance (e.g. lizard paralyze: 0.5 -> 50% duration)
  const enemyResist = enemy?.statusResist?.[type] ?? def?.statusResist?.[type];
  if (finite(enemyResist)) {
    scale *= 1 - clamp(enemyResist, 0, 1);
  }

  // Boss Glutton -50% all debuff durations
  const allMult = def?.special?.debuffDurationMult;
  if (finite(allMult)) {
    scale *= clamp(allMult, 0, 1);
  } else {
    const allRes = enemy?.statusResist?.allDebuffDuration ?? def?.statusResist?.allDebuffDuration;
    if (finite(allRes)) scale *= 1 - clamp(allRes, 0, 1);
  }

  // Player gem debuffDurationPct bonus
  const gemBonus = state?.metaStats?.debuffDurationPct;
  if (finite(gemBonus) && gemBonus > 0) {
    scale *= 1 + gemBonus;
  }

  return Math.max(0, scale);
}

/**
 * A freezing contact can stop a charging Berserker even though the hit
 * cannot damage it. Call only at an actual freeze-capable impact. Return
 * true to consume that impact without triggering damage or on-hit bonuses.
 * Generic ice damage, reflected damage and DoT ticks never use this path.
 */
export function freezeChargingBerserker(state, enemy, skillId, duration, chance = 1) {
  if (!enemy?.enraged || !(enemy.invulnTimer > 0) || !getDef(enemy)?.special?.stoppedByFreeze
      || !finite(duration) || duration <= 0 || isDead(enemy) || enemy.hitShield > 0
      || isStatusImmune(enemy, 'freeze')) return false;
  if (chance < 1 && random(state) >= chance) return false;
  return applyStatus(state, enemy, { type: 'freeze', duration, skillId }).ok;
}

/**
 * Applies a status effect to an enemy.
 * Supports both `(state, enemy, spec)` and legacy `(enemy, spec)` call signatures.
 */
export function applyStatus(stateOrEnemy, enemyOrSpec, maybeSpec) {
  let state = null;
  let enemy = null;
  let spec = null;

  if (maybeSpec !== undefined) {
    state = stateOrEnemy;
    enemy = enemyOrSpec;
    spec = maybeSpec;
  } else {
    enemy = stateOrEnemy;
    spec = enemyOrSpec;
  }

  if (!enemy || !spec || typeof spec !== 'object' || isDead(enemy)) {
    return { ok: false, reason: 'invalid' };
  }

  let type = typeof spec.type === 'string' ? spec.type.toLowerCase() : '';
  if (type === 'brittle') type = 'vulnerable';
  if (!STATUS_SET.has(type)) return { ok: false, reason: 'invalid' };

  const def = getDef(enemy);

  // Abyssal Leviathan heals instead. Repeated hits share one cooldown.
  if (type === 'freeze' && (def?.healOnFreeze || 0) > 0) {
    if ((enemy.freezeHealIcd || 0) <= 0) {
      const healAmt = Math.max(1, Math.round(enemy.maxHp * def.healOnFreeze));
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + healAmt);
      enemy.freezeHealIcd = 1.0;
      if (state) {
        emit(state, 'popup', { x: enemy.x, y: enemy.y - (enemy.radius || 14), tag: 'heal', amount: healAmt });
      }
    }
    return { ok: false, reason: 'healed_on_freeze' };
  }

  if (isStatusImmune(enemy, type)) {
    return { ok: false, reason: 'immune' };
  }

  // Elemental immunity check for fire burn (unless true %HP non-fire source handled via applyPercentDot)
  if (type === 'burn' && !spec.ignoreElementImmunity) {
    const dmgType = spec.damageType || 'fire';
    if (resolveElementResist(def, dmgType, false, false) <= 0) {
      return { ok: false, reason: 'immune' };
    }
  }

  const rawDuration = finite(spec.duration) ? spec.duration : (finite(spec.remaining) ? spec.remaining : 0);
  if (rawDuration <= EPS) return { ok: false, reason: 'invalid' };

  const durScale = statusDurationScale(enemy, type, state);
  const cap = (type === 'freeze' || type === 'stun' || type === 'paralyze')
    ? STATUS_LIMITS.maxHardCc
    : STATUS_LIMITS.maxDuration;
  const duration = clamp(rawDuration * durScale, 0, cap);
  if (duration <= EPS) return { ok: false, reason: 'immune' };

  const statuses = ensureStatuses(enemy);
  const existing = statuses[type];

  if (type === 'burn') {
    const dps = Math.max(0, finite(spec.dps) ? spec.dps : (finite(spec.power) ? spec.power : 0));
    const antiHealPct = clamp(finite(spec.antiHealPct) ? spec.antiHealPct : 0.75, 0, 0.95);
    const sourceSkillId = typeof spec.skillId === 'string' ? spec.skillId : (spec.sourceId || 'fire');
    const isSulfur = Boolean(spec.isSulfur);
    if (dps <= 0 && !(finite(spec.truePctHpPerSec) && spec.truePctHpPerSec > 0)) {
      return { ok: false, reason: 'ineffective' };
    }

    // The aggregate burn icon can outlive its ordinary ATK component.
    // Another source cannot grant it extra time or a partial tick from
    // before the flame was applied.
    const existingDps = (existing?.dps || 0) > 0;
    const priorDuration = existingDps
      ? (existing.dpsRemaining ?? existing.fireRemaining ?? existing.remaining) : 0;
    if (!existing) {
      statuses.burn = {
        remaining: duration,
        dps,
        antiHealPct,
        isSulfur,
        skillId: sourceSkillId,
        tickTimer: 0,
        pctSources: {},
      };
    } else {
      existing.remaining = Math.max(existing.remaining, duration);
      if (dps >= (existing.dps || 0)) {
        existing.dpsElapsed = carrySeconds(existing.dpsElapsed ?? existing.tickTimer, existing.dps, dps);
        existing.dps = dps;
        existing.skillId = sourceSkillId;
      }
      existing.antiHealPct = Math.max(existing.antiHealPct || 0, antiHealPct);
      existing.isSulfur = existing.isSulfur || isSulfur;
      if (!existing.pctSources || typeof existing.pctSources !== 'object') existing.pctSources = {};
    }

    if (dps > 0) {
      statuses.burn.dpsRemaining = Math.max(priorDuration, duration);
      if (!existingDps) statuses.burn.dpsElapsed = 0;
    }
    statuses.burn.fireRemaining = Math.max(statuses.burn.fireRemaining || 0, duration);
    if (finite(spec.truePctHpPerSec) && spec.truePctHpPerSec > 0) {
      const key = spec.pctSourceKey || sourceSkillId || 'burn_pct';
      const dmgType = DAMAGE_TYPES.includes(spec.damageType) ? spec.damageType : 'fire';
      const prior = statuses.burn.pctSources[key];
      statuses.burn.pctSources[key] = {
        tickTimer: prior ? carrySeconds(prior.tickTimer ?? statuses.burn.tickTimer, prior.pctPerSec, spec.truePctHpPerSec) : 0,
        pctPerSec: Math.max(statuses.burn.pctSources[key]?.pctPerSec || 0, spec.truePctHpPerSec),
        remaining: Math.max(statuses.burn.pctSources[key]?.remaining || 0, duration),
        damageType: dmgType,
        skillId: sourceSkillId,
      };
    }
    return { ok: true, action: existing ? 'refresh' : 'apply' };
  }

  if (type === 'freeze') {
    const wasFrozen = Boolean(existing && existing.remaining > 0);
    if (enemy.isBoss && (enemy.bossCcImmuneTimer || 0) > 0) {
      return { ok: false, reason: 'boss_cc_immune' };
    }
    const effDur = enemy.isBoss ? Math.min(1.0, duration * 0.35) : duration;
    // Freeze immediately stops Chainsaw Berserker's <30% invuln + speed enrage!
    if (enemy.enraged && def?.special?.stoppedByFreeze) {
      enemy.enraged = false;
      enemy.invulnTimer = 0;
    }
    const shatterPctHp = Math.max(
      existing?.shatterPctHp || 0,
      finite(spec.shatterPctHp) ? spec.shatterPctHp : 0
    );
    // BUG-03 fix: Bosses cannot have active CC infinitely refreshed by high-ROF cryo bullets;
    // cap total continuous Boss CC window to 1.25s before mandatory 3.0s bossCcImmuneTimer recovery.
    if (enemy.isBoss && wasFrozen) {
      const elapsed = existing.bossElapsed || 0;
      const maxMore = Math.max(0, 1.25 - elapsed);
      existing.remaining = Math.min(Math.max(existing.remaining, effDur), maxMore);
      existing.shatterPctHp = shatterPctHp;
      return { ok: true, action: 'refresh' };
    }
    statuses.freeze = {
      remaining: existing ? Math.max(existing.remaining, effDur) : effDur,
      bossElapsed: 0,
      shatterPctHp,
      skillId: spec.skillId || existing?.skillId || 'ice_storm',
    };
    if (!wasFrozen && state) {
      emit(state, 'popup', { x: enemy.x, y: enemy.y - (enemy.radius || 12), tag: 'frozen' });
    }
    return { ok: true, action: wasFrozen ? 'refresh' : 'apply' };
  }

  if (type === 'paralyze') {
    const wasParalyzed = Boolean(existing && existing.remaining > 0);
    if (enemy.isBoss && (enemy.bossCcImmuneTimer || 0) > 0) {
      return { ok: false, reason: 'boss_cc_immune' };
    }
    const effDur = enemy.isBoss ? Math.min(0.9, duration * 0.35) : duration;
    if (enemy.isBoss && wasParalyzed) {
      const elapsed = existing.bossElapsed || 0;
      const maxMore = Math.max(0, 1.15 - elapsed);
      existing.remaining = Math.min(Math.max(existing.remaining, effDur), maxMore);
      return { ok: true, action: 'refresh' };
    }
    statuses.paralyze = {
      remaining: existing ? Math.max(existing.remaining, effDur) : effDur,
      bossElapsed: 0,
      skillId: spec.skillId || existing?.skillId || 'electro_pierce',
    };
    if (!wasParalyzed && state) {
      emit(state, 'popup', { x: enemy.x, y: enemy.y - (enemy.radius || 12), tag: 'paralyze' });
    }
    return { ok: true, action: wasParalyzed ? 'refresh' : 'apply' };
  }

  if (type === 'stun') {
    const wasStunned = Boolean(existing && existing.remaining > 0);
    if (enemy.isBoss && (enemy.bossCcImmuneTimer || 0) > 0) {
      return { ok: false, reason: 'boss_cc_immune' };
    }
    const effDur = enemy.isBoss ? Math.min(0.9, duration * 0.35) : duration;
    if (enemy.isBoss && wasStunned) {
      const elapsed = existing.bossElapsed || 0;
      const maxMore = Math.max(0, 1.15 - elapsed);
      existing.remaining = Math.min(Math.max(existing.remaining, effDur), maxMore);
      return { ok: true, action: 'refresh' };
    }
    statuses.stun = {
      remaining: existing ? Math.max(existing.remaining, effDur) : effDur,
      bossElapsed: 0,
      skillId: spec.skillId || existing?.skillId || 'stun',
    };
    return { ok: true, action: wasStunned ? 'refresh' : 'apply' };
  }

  if (type === 'slow') {
    const factor = finite(spec.factor) ? spec.factor : (finite(spec.power) ? spec.power : 0.7);
    if (factor <= 0 || factor >= 1) return { ok: false, reason: 'invalid' };
    const clampedFactor = clamp(factor, STATUS_LIMITS.minSlow, 0.99);
    if (!existing) {
      statuses.slow = { remaining: duration, power: clampedFactor };
      return { ok: true, action: 'apply' };
    }
    if (clampedFactor <= existing.power + EPS) {
      existing.power = Math.min(existing.power, clampedFactor);
      existing.remaining = Math.max(existing.remaining, duration);
      return { ok: true, action: 'refresh' };
    }
    return { ok: true, action: 'ignored' };
  }

  if (type === 'vulnerable') {
    const bonus = finite(spec.bonus) ? spec.bonus : (finite(spec.power) ? spec.power : 0.30);
    if (bonus <= 0) return { ok: false, reason: 'ineffective' };
    if (!existing) {
      statuses.vulnerable = { remaining: duration, power: bonus, skillId: spec.skillId || 'drone' };
      return { ok: true, action: 'apply' };
    }
    existing.power = Math.max(existing.power || 0, bonus);
    existing.remaining = Math.max(existing.remaining, duration);
    return { ok: true, action: 'refresh' };
  }

  if (type === 'frostbite') {
    const infiniteStacks = Boolean(spec.infiniteStacks);
    const gemStacks = Math.floor(state?.metaStats?.specialGems?.freezeBurnStacks || 0);
    const maxStacks = infiniteStacks
      ? 999
      : Math.max(STATUS_LIMITS.defaultFrostbiteMaxStacks, gemStacks, finite(spec.maxStacks) ? spec.maxStacks : 0)
        + (state?.metaStats?.resonance?.frostburnMaxStacks || 0);
    const addStacks = Math.max(1, Math.floor(finite(spec.stacks) ? spec.stacks : 1));
    const perStackAmp = finite(spec.perStackAmp) ? spec.perStackAmp : 0.03;
    const frostburnDps = finite(spec.frostburnDps) ? spec.frostburnDps : 0;

    if (!existing) {
      statuses.frostbite = {
        remaining: duration,
        stacks: Math.min(maxStacks, addStacks),
        maxStacks,
        perStackAmp,
        dps: frostburnDps,
        tickTimer: 0,
        skillId: spec.skillId || 'dry_ice',
      };
      return { ok: true, action: 'apply' };
    }
    const prevRate = (existing.dps || 0) * (existing.stacks || 1);
    existing.maxStacks = Math.max(existing.maxStacks || maxStacks, maxStacks);
    existing.stacks = Math.min(existing.maxStacks, (existing.stacks || 1) + addStacks);
    existing.remaining = Math.max(existing.remaining, duration);
    existing.perStackAmp = Math.max(existing.perStackAmp || 0.03, perStackAmp);
    existing.dps = Math.max(existing.dps || 0, frostburnDps);
    existing.dpsElapsed = carrySeconds(existing.dpsElapsed ?? existing.tickTimer, prevRate, existing.dps * existing.stacks);
    return { ok: true, action: 'refresh' };
  }

  return { ok: false, reason: 'invalid' };
}

/**
 * Applies an uncapped True %HP DoT source (风百, 温百, 电百, 激百, 燃油Lv26, 焦土策略, 核爆余烬).
 * Respects elemental immunity of that damageType (e.g., Element Breaker immune to all 5 elements,
 * Flame Overlord immune to Fire & Ice), while allowing Electric/Wind/Energy %HP DoTs even on
 * Fire-burn-immune bosses like Abyssal Leviathan!
 */
export function applyPercentDot(state, enemy, { sourceKey, damageType = 'fire', pctPerSec, duration, skillId }) {
  if (!enemy || isDead(enemy) || enemy.burrowed) return false;
  if (!finite(pctPerSec) || pctPerSec <= 0 || !finite(duration) || duration <= EPS) return false;

  const def = getDef(enemy);
  if ((enemy.hitShield || 0) > 0 && def?.special?.hitShieldDebuffImmune) return false;

  const type = DAMAGE_TYPES.includes(damageType) ? damageType : 'fire';
  // True %HP DoTs respect elemental immunity (e.g. Flame Overlord fire:0, Elem Breaker all elem:0)
  // while still working on burn-status-immune Frost Beast (fire:3.0) and Chaos Maker (fire:0.7)!
  if (resolveElementResist(def, type, false, false) <= 0) return false;

  const durScale = statusDurationScale(enemy, type === 'fire' ? 'burn' : 'slow', state);
  const scaledDur = clamp(duration * durScale, 0.25, STATUS_LIMITS.maxDuration);
  const statuses = ensureStatuses(enemy);

  if (!statuses.burn) {
    statuses.burn = {
      remaining: scaledDur,
      fireRemaining: type === 'fire' ? scaledDur : 0,
      dps: 0,
      antiHealPct: type === 'fire' ? 0.75 : 0,
      isSulfur: false,
      skillId: skillId || sourceKey || 'burn',
      tickTimer: 0,
      pctSources: {},
    };
  } else if (type === 'fire') {
    if (statuses.burn.dps > 0) {
      statuses.burn.dpsRemaining ??= statuses.burn.fireRemaining ?? statuses.burn.remaining;
    }
    statuses.burn.fireRemaining = Math.max(statuses.burn.fireRemaining || 0, scaledDur);
    statuses.burn.antiHealPct = Math.max(statuses.burn.antiHealPct || 0, 0.75);
  }
  if (!statuses.burn.pctSources || typeof statuses.burn.pctSources !== 'object') {
    statuses.burn.pctSources = {};
  }
  const key = sourceKey || `${skillId || 'dot'}_${type}`;
  const prev = statuses.burn.pctSources[key];
  statuses.burn.pctSources[key] = {
    tickTimer: prev ? carrySeconds(prev.tickTimer ?? statuses.burn.tickTimer, prev.pctPerSec, pctPerSec) : 0,
    pctPerSec: Math.max(prev?.pctPerSec || 0, pctPerSec),
    remaining: Math.max(prev?.remaining || 0, scaledDur),
    damageType: type,
    skillId: skillId || prev?.skillId || 'burn',
  };
  statuses.burn.remaining = Math.max(statuses.burn.remaining || 0, scaledDur);
  return true;
}

function readStatus(enemy, type) {
  const s = enemy?.statuses;
  if (!s) return null;
  if (Array.isArray(s)) {
    for (const item of s) {
      if (item && item.type === type && item.remaining > 0) return item;
    }
    return null;
  }
  const entry = s[type];
  return entry && entry.remaining > 0 ? entry : null;
}

export function isFrozen(enemy) {
  return Boolean(readStatus(enemy, 'freeze'));
}

export function isParalyzed(enemy) {
  return Boolean(readStatus(enemy, 'paralyze'));
}

export function isStunned(enemy) {
  return Boolean(readStatus(enemy, 'stun'));
}

export function isIncapacitated(enemy) {
  return isFrozen(enemy) || isParalyzed(enemy) || isStunned(enemy);
}

function hasActiveFireBurn(b) {
  if (!b || !(b.remaining > 0)) return false;
  if ((b.dps || 0) > 0 && (b.fireRemaining === undefined || b.fireRemaining > 0)) return true;
  if (b.fireRemaining !== undefined && b.fireRemaining > 0) return true;
  const pct = b.pctSources;
  if (pct && typeof pct === 'object') {
    for (const src of Object.values(pct)) {
      if (src && src.remaining > 0 && (src.damageType || 'fire') === 'fire') return true;
    }
  }
  // Legacy array/plain status without pctSources (e.g. unit tests constructing { type: 'burn', power: 10, remaining: 2 })
  if (!pct && (b.power || 0) > 0) return true;
  return false;
}

export function isBurning(enemy) {
  const b = readStatus(enemy, 'burn');
  return hasActiveFireBurn(b);
}

export function isFrostbitten(enemy) {
  const fb = readStatus(enemy, 'frostbite');
  return Boolean((fb && (fb.stacks || 0) > 0) || readStatus(enemy, 'freeze'));
}

export function hasAnyDebuff(enemy) {
  for (const key of STATUS_TYPES) {
    if (readStatus(enemy, key)) return true;
  }
  return false;
}

export function getSpeedFactor(enemy) {
  if (!enemy || isDead(enemy)) return 0;
  if (isIncapacitated(enemy)) return 0;
  const slow = readStatus(enemy, 'slow');
  if (slow && finite(slow.power)) {
    return clamp(slow.power, STATUS_LIMITS.minSlow, 1);
  }
  return 1;
}

export function getDamageTakenFactor(enemy, damageType = 'physical') {
  let factor = 1.0;
  const vuln = readStatus(enemy, 'vulnerable');
  if (vuln && finite(vuln.power)) {
    factor *= 1 + vuln.power;
  }
  const fb = readStatus(enemy, 'frostbite');
  if (fb && (fb.stacks || 0) > 0) {
    const perStack = finite(fb.perStackAmp) ? fb.perStackAmp : 0.03;
    const iceExtra = damageType === 'ice' ? 0.02 : 0;
    factor *= 1 + fb.stacks * (perStack + iceExtra);
  }
  return factor;
}

/**
 * Returns remaining heal ratio (e.g. 0.25 when burning = -75% heal suppression, 0.20 with Sulfur Flame).
 */
export function getHealMultiplier(enemy) {
  const burn = readStatus(enemy, 'burn');
  if (burn && hasActiveFireBurn(burn)) {
    const def = getDef(enemy);
    const antiHeal = Math.max(
      burn.antiHealPct || 0,
      def?.special?.burnAntiHeal || 0
    );
    if (antiHeal > 0) return clamp(1 - antiHeal, 0.05, 1);
  }
  return 1;
}

/**
 * Advances all status durations and ticks Burn / True %HP / Frostburn DoTs.
 */
export function updateStatuses(state, dt, damageCallback) {
  if (!state || !Array.isArray(state.enemies) || !finite(dt) || dt <= 0) return;
  if (state.paused || state.hiddenPaused) return;
  if (typeof state.phase === 'string' && state.phase !== 'playing') return;

  for (const enemy of state.enemies) {
    if (!enemy || isDead(enemy)) continue;
    const statuses = ensureStatuses(enemy);
    const def = getDef(enemy);

    // 1. Burn + Uncapped True %HP Burn ticks
    if (statuses.burn) {
      const b = statuses.burn;
      // Keep the shared tick for synchronized feedback. Each component
      // pays only its own active seconds, including its final fraction.
      // Legacy saves have one clock. Seed missing clocks from that clock
      // once, then keep them separate across refresh, pause and reload.
      const previous = clamp(b.tickTimer || 0, 0, STATUS_LIMITS.dotTick);
      const elapsed = previous + dt;
      const priorDuration = b.remaining;
      b.remaining = Math.max(0, b.remaining - dt);
      const tick = elapsed + EPS >= STATUS_LIMITS.dotTick || b.remaining <= EPS;
      b.tickTimer = tick ? 0 : elapsed;

      if ((b.dps || 0) > 0) {
        const left = b.dpsRemaining ?? b.fireRemaining ?? priorDuration;
        const seconds = clamp(b.dpsElapsed ?? previous, 0, STATUS_LIMITS.dotTick)
          + clamp(left, 0, dt);
        b.dpsRemaining = Math.max(0, left - dt);
        const due = tick || b.dpsRemaining <= EPS;
        b.dpsElapsed = due ? 0 : seconds;
        if (due && seconds > EPS && typeof damageCallback === 'function') {
          damageCallback(state, enemy, b.dps * seconds * (def?.special?.burnMult || 1), {
            damageType: 'fire',
            skillId: b.skillId || 'fuel_bomb',
            isDot: true,
            noCrit: true,
            hitsAir: true,
          });
        }
        if (b.dpsRemaining <= EPS) b.dps = 0;
      }
      if (b.fireRemaining !== undefined) b.fireRemaining = Math.max(0, b.fireRemaining - dt);
      const sources = b.pctSources;
      let hasFire = false;
      if (sources && typeof sources === 'object') {
        for (const key of Object.keys(sources)) {
          const src = sources[key];
          if (!src || !(src.remaining > 0) || !(src.pctPerSec > 0)) {
            delete sources[key];
            continue;
          }
          const seconds = clamp(src.tickTimer ?? previous, 0, STATUS_LIMITS.dotTick)
            + Math.min(dt, src.remaining);
          src.remaining = Math.max(0, src.remaining - dt);
          const due = tick || src.remaining <= EPS;
          src.tickTimer = due ? 0 : seconds;
          if (due && seconds > EPS && !isDead(enemy) && typeof damageCallback === 'function') {
            damageCallback(state, enemy, enemy.maxHp * src.pctPerSec * seconds, {
              damageType: src.damageType || 'fire',
              skillId: src.skillId || b.skillId || 'fuel_bomb',
              isDot: true,
              trueDamage: true,
              isPercentHp: true,
              noCrit: true,
              hitsAir: true,
            });
          }
          if (src.remaining <= EPS) delete sources[key];
          else {
            b.remaining = Math.max(b.remaining, src.remaining);
            if ((src.damageType || 'fire') === 'fire') hasFire = true;
          }
        }
      }
      if (!(b.dps > 0 || b.fireRemaining > EPS || hasFire)) b.antiHealPct = 0;
      if (b.remaining <= EPS) statuses.burn = null;
    }

    if (isDead(enemy)) continue;

    if (enemy.bossCcImmuneTimer > 0) {
      enemy.bossCcImmuneTimer = Math.max(0, enemy.bossCcImmuneTimer - dt);
    }

    // 2. Freeze (and Ice Storm Lv.31 Glacial Shatter on expiry)
    if (statuses.freeze) {
      statuses.freeze.remaining -= dt;
      if (enemy.isBoss) statuses.freeze.bossElapsed = (statuses.freeze.bossElapsed || 0) + dt;
      if (statuses.freeze.remaining <= EPS) {
        const shatterPct = statuses.freeze.shatterPctHp || 0;
        const skillId = statuses.freeze.skillId || 'ice_storm';
        statuses.freeze = null;
        if (enemy.isBoss) enemy.bossCcImmuneTimer = 3.0;
        if (shatterPct > 0 && typeof damageCallback === 'function' && !isDead(enemy)) {
          damageCallback(state, enemy, enemy.maxHp * shatterPct, {
            damageType: 'ice',
            skillId,
            isDot: true,
            trueDamage: true,
            isPercentHp: true,
            noCrit: true,
            hitsAir: true,
          });
        }
      }
    }

    if (isDead(enemy)) continue;

    // 3. Frostbite (stacking amp + optional Frostburn gem DoT)
    if (statuses.frostbite) {
      const fb = statuses.frostbite;
      const active = clamp(fb.remaining, 0, dt);
      fb.remaining = Math.max(0, fb.remaining - dt);
      if ((fb.dps || 0) > 0) {
        const clock = clamp(fb.tickTimer || 0, 0, STATUS_LIMITS.dotTick);
        fb.dpsElapsed = clamp(fb.dpsElapsed ?? clock, 0, STATUS_LIMITS.dotTick) + active;
        fb.tickTimer = clock + active;
        if (fb.tickTimer + EPS >= STATUS_LIMITS.dotTick || fb.remaining <= EPS) {
          const paySec = fb.dpsElapsed;
          fb.tickTimer = 0;
          fb.dpsElapsed = 0;
          if (paySec > EPS && typeof damageCallback === 'function' && !isDead(enemy)) {
            damageCallback(state, enemy, fb.dps * (fb.stacks || 1) * paySec, {
              damageType: 'ice',
              skillId: fb.skillId || 'dry_ice',
              isDot: true,
              noCrit: true,
              hitsAir: true,
            });
          }
        }
      }
      if (fb.remaining <= EPS) {
        statuses.frostbite = null;
      }
    }

    if (isDead(enemy)) continue;

    // 4. Slow, Paralyze, Stun, Vulnerable countdown
    for (const key of ['slow', 'paralyze', 'stun', 'vulnerable']) {
      if (statuses[key]) {
        statuses[key].remaining -= dt;
        if (enemy.isBoss && (key === 'paralyze' || key === 'stun')) {
          statuses[key].bossElapsed = (statuses[key].bossElapsed || 0) + dt;
        }
        if (statuses[key].remaining <= EPS) {
          statuses[key] = null;
          if (enemy.isBoss && (key === 'paralyze' || key === 'stun')) {
            enemy.bossCcImmuneTimer = 3.0;
          }
        }
      }
    }
  }
}
