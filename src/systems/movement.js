/**
 * Spawn placement, enemy movement, special archetype behaviors, auras & knockback/vortex physics.
 *
 * Covers all 18 Regular Zombies + mini_rusher + 11 Iconic Bosses (#7, #8, #13, #14):
 * - Ground vs Air (`layer: 'ground' | 'air'`)
 * - `burrower`: untargetable for first 45% of lane (`y < fenceY * 0.45`), then surfaces
 * - `berserker`: <30% HP triggers 2.5s invuln + 2x speed unless Frozen
 * - `hyena`: fast rusher
 * - Ranged units (`basketball`, `tennis`, `antenna`, `wasp`, `boss_abyssal`, `boss_wasp_queen`, `boss_chaos_maker`)
 *   stopping at attack range to fire wall projectiles
 * - `bandage`: heals self 3% HP/s + nearby allies 2.5% HP/s (-75% cut by Burn); Elite summons mini_rusher
 * - `boss_troll`: regens 2.5% Max HP over 5s after hit (suppressed by Burn)
 * - `boss_corpse_ball` half-HP enrage, `boss_storm_vanguard` periodic gust charge, `boss_wasp_queen` wasp summon
 * - Elite modifiers (`frenzied`, `armored_shell`, `regenerating`, `unstoppable`, `vanguard_aura`, `volatile`)
 * - Knockback, cyclone vortex pull (respecting `knockbackImmune`), and Teleport-to-spawn
 */
import { ARENA, DIFFICULTIES, WAVES_PER_STAGE, clamp, emit, random, uid } from '../shared.js';
import { bindFrontierEnemy, tideBoost } from './frontier.js';
import { alignTrain, trackSpeed, trainRush, trainSpeed } from './frontier-fortress.js';
import { GATE_Y } from '../data/frontier-restart-signals.js';
import { steerGround } from './frontier-sluice.js';
import { advanceFormation, planFormation } from './frontier-paths.js';
import { ELITE_MODIFIERS, ENEMIES } from '../data/enemies.js';
import { getStageSpec, waveHpMult } from '../data/expeditions.js';
import {
  createEmptyStatuses,
  ensureStatuses,
  getHealMultiplier,
  getSpeedFactor,
  isFrozen,
  isIncapacitated,
} from './status.js';

const TAU = Math.PI * 2;
const SPAWN_ATTEMPTS = 24;
const DRIFT_FREQ_MIN = 0.55;
const DRIFT_FREQ_SPAN = 0.6;
const DRIFT_AMP_MIN = 6;
const DRIFT_AMP_SPAN = 10;
const DRIFT_AMP_CAP = 20;
// Keep all displaced, already-visible targets in the gun's y >= 0 volume.
// V14 knockback used spawnY+12 (-4), which allowed a CC-heal stalemate.
const RETREAT_LIMIT = 8;
const ENTRY_CC_LIMIT = 2;

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function difficultyOf(state) {
  const row = state && DIFFICULTIES[state.difficulty];
  return row || DIFFICULTIES.normal;
}

function normalZ(state) {
  let u = random(state);
  const v = random(state);
  if (!(u > 1e-12)) u = 1e-12;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}

function wrapPhase(phase) {
  let p = phase % TAU;
  if (p < 0) p += TAU;
  return p;
}

export function sampleSpawnX(state, mean = 180, sigma = 68) {
  const minX = ARENA.enemyMinX + 8;
  const maxX = ARENA.enemyMaxX - 8;
  const m = clamp(finite(mean, 180), minX, maxX);
  const s = Math.max(8, finite(sigma, 68));
  for (let i = 0; i < SPAWN_ATTEMPTS; i += 1) {
    const x = m + normalZ(state) * s;
    if (x >= minX && x <= maxX) return Math.round(x * 10) / 10;
  }
  return Math.round(clamp(m + (random(state) * 2 - 1) * s, minX, maxX) * 10) / 10;
}

function fitDrift(x, phase, amp, freq) {
  const minX = ARENA.enemyMinX;
  const maxX = ARENA.enemyMaxX;
  const safeFreq = clamp(finite(freq, DRIFT_FREQ_MIN), 0, 6);
  let mag = Math.min(DRIFT_AMP_CAP, Math.abs(finite(amp, 0)));
  const sine = Math.sin(phase);
  const room = Math.max(0, Math.min(x - minX, maxX - x));
  const limit = room / (1 + Math.abs(sine));
  if (mag > limit) mag = limit;
  const signed = amp < 0 ? -mag : mag;
  const anchor = x - sine * signed;
  if (anchor - mag < minX - 1e-4 || anchor + mag > maxX + 1e-4) {
    return { driftAnchor: x, driftAmp: 0, driftFreq: safeFreq, driftPhase: phase, driftVelocity: 0 };
  }
  return {
    driftAnchor: anchor,
    driftAmp: signed,
    driftFreq: safeFreq,
    driftPhase: phase,
    driftVelocity: signed * safeFreq * Math.cos(phase),
  };
}

/**
 * Computes the stop Y coordinate for an enemy (ranged units halt at attack range, melee at fenceY - radius).
 */
export function getStopY(enemy) {
  const radius = finite(enemy?.radius, 12);
  const range = finite(enemy?.range, 0);
  if (range > 0) {
    return clamp(ARENA.fenceY - range, 96, ARENA.fenceY - radius);
  }
  return ARENA.fenceY - radius;
}

/**
 * Spawns an enemy with full campaign stats, Elite modifiers, and canonical #13 render fields.
 */
export function spawnEnemy(state, kind, overrides = {}) {
  if (!state || typeof state !== 'object') return null;
  if (!Array.isArray(state.enemies)) state.enemies = [];

  const def = (typeof kind === 'string' && ENEMIES[kind]) ? ENEMIES[kind] : ENEMIES.walker;
  const actualKind = def.id;
  const diff = difficultyOf(state);
  const stageNum = state.stageNumber || state.stageNum || 1;
  const waveNum = Math.max(1, Math.floor(finite(overrides.waveNum, state.wave?.current || 1)));
  const spec = getStageSpec(stageNum);

  const isBoss = Boolean(overrides.isBoss ?? def.isBoss);
  const isElite = Boolean(overrides.isElite) && !isBoss;
  const eliteModifiers = Array.isArray(overrides.eliteModifiers)
    ? overrides.eliteModifiers.filter((m) => Boolean(ELITE_MODIFIERS[m]))
    : [];

  // Base HP & Damage scaling:
  // If overrides.hp / overrides.damage are supplied (e.g. from getStagePhases), apply difficulty once
  // (unless exactStats === true). Otherwise compute directly from stage spec * waveHpMult * def multipliers.
  const baseWalkerHp = spec ? spec.walkerHp : 45;
  const baseWalkerDmg = spec ? spec.walkerDmg : 12;
  const wMult = waveHpMult(waveNum);

  let hp;
  if (Number.isFinite(overrides.hp) && overrides.hp > 0) {
    hp = overrides.exactStats ? overrides.hp : Math.round(overrides.hp * diff.health);
  } else {
    const hScale = finite(overrides.healthScale, 1);
    hp = Math.round(baseWalkerHp * def.hpMult * wMult * hScale * diff.health);
  }

  let damage;
  if (Number.isFinite(overrides.damage) && overrides.damage > 0) {
    damage = overrides.exactStats ? overrides.damage : Math.round(overrides.damage * diff.damage);
  } else {
    damage = Math.round(baseWalkerDmg * def.damageMult * diff.damage);
  }

  let speed = finite(overrides.speed, def.speed * finite(overrides.speedScale, 1) * diff.speed);
  let radius = finite(overrides.radius, def.radius);
  let hitShield = Math.max(0, Math.floor(finite(overrides.hitShield, def.hitShield || 0)));

  const statusImmune = Array.isArray(def.statusImmune) ? [...def.statusImmune] : [];
  const statusResist = def.statusResist && typeof def.statusResist === 'object' ? { ...def.statusResist } : {};

  // Apply Elite modifiers
  let eliteRegenPct = 0;
  let hasteAuraRange = 0;
  let hasteAuraBonus = 0;
  let deathBlastWallDmgMult = 0;

  if (isElite) {
    radius = Math.round(radius * 1.25);
  }

  for (const modId of eliteModifiers) {
    const mod = ELITE_MODIFIERS[modId];
    if (!mod) continue;
    if (mod.hpMult && mod.hpMult !== 1) hp = Math.round(hp * mod.hpMult);
    if (mod.speedMult && mod.speedMult !== 1) speed *= mod.speedMult;
    if (mod.damageMult && mod.damageMult !== 1) damage = Math.round(damage * mod.damageMult);
    if (mod.hitShieldAdd) hitShield += mod.hitShieldAdd;
    if (mod.regenPctPerSec) eliteRegenPct += mod.regenPctPerSec;
    if (Array.isArray(mod.statusImmuneAdd)) {
      for (const st of mod.statusImmuneAdd) {
        if (!statusImmune.includes(st)) statusImmune.push(st);
      }
    }
    if (mod.hasteAuraRange) {
      hasteAuraRange = Math.max(hasteAuraRange, mod.hasteAuraRange);
      hasteAuraBonus = Math.max(hasteAuraBonus, mod.hasteAuraBonus || 0.25);
    }
    if (mod.deathBlastWallDmgMult) {
      deathBlastWallDmgMult = Math.max(deathBlastWallDmgMult, mod.deathBlastWallDmgMult);
    }
  }

  hp = Math.max(1, Math.round(hp));
  damage = Math.max(1, Math.round(damage));
  speed = Math.max(6, Math.round(speed * 100) / 100);

  const x = Number.isFinite(overrides.x)
    ? clamp(overrides.x, ARENA.enemyMinX, ARENA.enemyMaxX)
    : sampleSpawnX(state, isBoss ? ARENA.heroX : 180, isBoss ? 36 : 74);
  const y = Number.isFinite(overrides.y) ? overrides.y : ARENA.spawnY;

  const driftPhase = wrapPhase(random(state) * TAU);
  const driftFreq = DRIFT_FREQ_MIN + random(state) * DRIFT_FREQ_SPAN;
  const rawAmp = isBoss ? 0 : (DRIFT_AMP_MIN + random(state) * DRIFT_AMP_SPAN) * (random(state) < 0.5 ? -1 : 1);
  const drift = fitDrift(x, driftPhase, rawAmp, driftFreq);

  const xp = Math.max(
    1,
    Math.round(finite(overrides.xp, isElite ? def.xp * 4 : def.xp))
  );

  const burrowed = Boolean(def.special?.burrowUntilRatio > 0 && y < ARENA.fenceY * def.special.burrowUntilRatio);

  const enemy = {
    id: uid(state, 'e'),
    kind: actualKind,
    x,
    y,
    prevX: x,
    prevY: y,
    strideDistance: 0,
    prevStrideDistance: 0,
    activeHoverSec: 0,
    facingX: 0,
    prevFacingX: 0,
    entryHold: 0,
    hp,
    maxHp: hp,
    damage,
    speed,
    radius,
    xp,
    threat: isBoss ? Math.max(8, def.threat) : isElite ? Math.max(5, def.threat + 2) : def.threat,
    priority: Boolean(def.priority || isBoss || isElite),
    layer: def.layer || 'ground',
    range: def.range || 0,
    attackInterval: def.attackCooldown || 1.2,
    attackCooldown: 0.35,
    attackTimer: 0.35,
    isElite,
    eliteMod: eliteModifiers[0] || null,
    eliteModifiers,
    dropsRoulette: Boolean(overrides.dropsRoulette && isElite),
    isBoss,
    hitShield,
    maxHitShield: hitShield,
    burrowed,
    enraged: false,
    enrageTriggered: false,
    invulnTimer: 0,
    regenTimer: 0,
    eliteRegenPct,
    hasteAuraRange,
    hasteAuraBonus,
    deathBlastWallDmgMult,
    summonTimer: isElite && def.special?.eliteSummonInterval
      ? def.special.eliteSummonInterval
      : (def.special?.summonInterval || 0),
    summonCooldown: 0,
    summonsSpawned: 0,
    gustTimer: def.special?.gustChargeInterval || 0,
    gustActiveTimer: 0,
    telegraphTimer: 0,
    gustTelegraphSent: false,
    barrageTelegraphSent: false,
    surfaceTelegraphSent: false,
    freezeHealIcd: 0,
    statusImmune,
    statusResist,
    statuses: createEmptyStatuses(),
    flashTimer: 0,
    hitStaggerTimer: 0,
    _spawnedInWave: Boolean(overrides._spawnedInWave),
    everHit: Boolean(overrides.everHit),
    attacking: false,
    dead: false,
    waveNum,
    ...drift,
  };

  if (spec?.frontier) {
    bindFrontierEnemy(state, enemy, spec);
    planFormation(state, spec, enemy);
  }
  state.enemies.push(enemy);
  return enemy;
}

/**
 * Spawns a stage-scaled minion (used by Splitter, Elite Bandage, Wasp Queen, Chaos Maker).
 */
export function spawnScaledMinion(state, kind, x, y, hpMultScale = 1.0, opts = {}) {
  const def = ENEMIES[kind] || ENEMIES.mini_rusher;
  const stageNum = state.stageNumber || state.stageNum || 1;
  const waveNum = Math.max(1, state.wave?.current || 1);
  const spec = getStageSpec(stageNum);
  const wHp = spec ? spec.walkerHp : 45;
  const wDmg = spec ? spec.walkerDmg : 12;
  const hp = Math.max(1, Math.round(wHp * def.hpMult * waveHpMult(waveNum) * hpMultScale));
  const damage = Math.max(1, Math.round(wDmg * def.damageMult));
  return spawnEnemy(state, kind, {
    x: clamp(x, ARENA.enemyMinX, ARENA.enemyMaxX),
    y: clamp(y, 4, ARENA.fenceY - def.radius - 2),
    hp,
    damage,
    xp: opts.xp ?? Math.max(0, Math.floor(def.xp * 0.5)),
    waveNum,
    isElite: false,
    isBoss: false,
    ...opts,
  });
}

/**
 * Applies knockback along -y, respecting knockback immunity & burrowed state.
 */
export function applyKnockback(enemy, distPx) {
  if (enemy?.frontierCoupled) return false;
  if (!enemy || enemy.dead || enemy.hp <= 0 || enemy.burrowed) return false;
  if (!(distPx > 0)) return false;
  if (Array.isArray(enemy.statusImmune) && enemy.statusImmune.includes('knockback')) return false;
  const def = ENEMIES[enemy.kind];
  if (Array.isArray(def?.statusImmune) && def.statusImmune.includes('knockback')) return false;

  const actualDist = enemy.isBoss ? distPx * 0.15 : enemy.isElite ? distPx * 0.55 : distPx;
  // Do not turn knockback on an entering enemy into a forward teleport.
  enemy.y = Math.max(Math.min(RETREAT_LIMIT, enemy.y), enemy.y - actualDist);
  if (enemy.y < getStopY(enemy) - 1) {
    enemy.attacking = false;
  }
  return true;
}

/**
 * Pulls an enemy toward a cyclone / vortex center, respecting knockback immunity & burrowed state.
 */
export function pullEnemyToward(enemy, tx, ty, strength, dt) {
  if (enemy?.frontierCoupled) return false;
  if (!enemy || enemy.dead || enemy.hp <= 0 || enemy.burrowed) return false;
  if (!(strength > 0) || !(dt > 0)) return false;
  if (Array.isArray(enemy.statusImmune) && enemy.statusImmune.includes('knockback')) return false;
  const def = ENEMIES[enemy.kind];
  if (Array.isArray(def?.statusImmune) && def.statusImmune.includes('knockback')) return false;

  const dx = tx - enemy.x;
  const dy = ty - enemy.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 4) return false;

  const mult = enemy.isBoss ? 0.25 : enemy.isElite ? 0.55 : 1.0;
  const step = Math.min(dist, strength * mult * dt);
  enemy.x = clamp(enemy.x + (dx / dist) * step, ARENA.enemyMinX, ARENA.enemyMaxX);
  enemy.y = clamp(enemy.y + (dy / dist) * step, Math.min(RETREAT_LIMIT, enemy.y), getStopY(enemy));
  const amp = Number.isFinite(enemy.driftAmp) ? enemy.driftAmp : 0;
  const phase = Number.isFinite(enemy.driftPhase) ? enemy.driftPhase : 0;
  enemy.driftAnchor = clamp(enemy.x - Math.sin(phase) * amp, ARENA.enemyMinX, ARENA.enemyMaxX);
  if (enemy.y < getStopY(enemy) - 1) {
    enemy.attacking = false;
  }
  return true;
}

/**
 * Teleports a non-Boss enemy back near the top of the arena (Boots Teleport Gem / Warp Counter).
 */
export function teleportEnemyToSpawn(state, enemy) {
  if (enemy?.frontierCoupled) return false;
  if (!enemy || enemy.dead || enemy.hp <= 0 || enemy.isBoss || enemy.burrowed) return false;
  const fromX = enemy.x;
  const fromY = enemy.y;
  enemy.y = 24;
  enemy.attacking = false;
  enemy.driftPhase = 0;
  enemy.driftVelocity = 0;
  enemy.driftAnchor = enemy.x;
  if (state) {
    if (!Array.isArray(state.effects)) state.effects = [];
    state.effects.push({
      id: uid(state, 'fx'),
      kind: 'teleport_portal',
      x: fromX,
      y: fromY,
      tx: enemy.x,
      ty: enemy.y,
      radius: 22,
      timer: 0.45,
      maxTimer: 0.45,
      damageType: 'energy',
    });
    emit(state, 'popup', { x: fromX, y: fromY - 12, tag: 'teleport' });
  }
  return true;
}

// Hits can land during the offscreen approach, e.g. via chain lightning.
// Respect up to two seconds of hard control there; bank any repeated lock
// until the unit is in view. No visual stepping while an active freeze holds.
const HARD_CONTROLS = ['freeze', 'stun', 'paralyze'];

function prepareEntry(enemy, dt) {
  if (enemy.y >= 0 || !enemy._spawnedInWave) return;
  // Recover V14 saves where a previously hit target was pinned above the
  // firing line. This happens once, before recording interpolation anchors.
  if (!Number.isFinite(enemy.entryHold)) {
    enemy.entryHold = 0;
    if (enemy.everHit) {
      enemy.y = RETREAT_LIMIT;
      return;
    }
  }
  if (!isIncapacitated(enemy)) return;
  enemy.entryHold += dt;
  if (enemy.entryHold <= ENTRY_CC_LIMIT) return;
  const statuses = ensureStatuses(enemy);
  if (!enemy.entryControls || typeof enemy.entryControls !== 'object' || Array.isArray(enemy.entryControls)) {
    enemy.entryControls = {};
  }
  const held = enemy.entryControls;
  for (const type of HARD_CONTROLS) {
    if (statuses[type]?.remaining > 0) {
      if (!(held[type]?.remaining >= statuses[type].remaining)) held[type] = statuses[type];
      statuses[type] = null;
    }
  }
}

function restoreEntryControl(enemy) {
  if (!enemy.entryControls || enemy.y < 0) return;
  const statuses = ensureStatuses(enemy);
  for (const type of HARD_CONTROLS) {
    const held = enemy.entryControls[type];
    if (held && Number.isFinite(held.remaining) && held.remaining > (statuses[type]?.remaining || 0)) {
      statuses[type] = held;
    }
  }
  delete enemy.entryControls;
}

/**
 * Advances all living enemies: movement, burrow surfacing, berserker enrage, healing, regens,
 * elite vanguard auras, gust charges, and periodic summons.
 */
export function updateMovement(state, dt) {
  if (!state || !Array.isArray(state.enemies) || !(dt > 0)) return;
  if (state.paused || state.hiddenPaused) return;
  if (typeof state.phase === 'string' && state.phase !== 'playing') return;

  // Snapshot living enemies for aura/healing checks (avoids mid-iteration summon issues)
  const living = [];
  for (const e of state.enemies) {
    if (e && !e.dead && e.hp > 0) living.push(e);
  }

  // Once the very last enemy convoy has fought on for 30 seconds with
  // no reinforcements, taper medical supplies over 12 seconds. This prevents
  // recursive healer stacks out-healing an otherwise safe defense forever.
  const finalHold = !state.endless && state.director?.done && !state.director.queue?.length
    && state.wave?.current === WAVES_PER_STAGE;
  const supplies = finalHold ? clamp((42 - finite(state.wave.time, 0)) / 12, 0, 1) : 1;

  // Collect vanguard aura emitters and bandage healers
  const auraHolders = [];
  const healers = [];
  for (const e of living) {
    if ((e.hasteAuraRange || 0) > 0 && !isIncapacitated(e)) auraHolders.push(e);
    if (e.kind === 'bandage' && !isIncapacitated(e)) healers.push(e);
  }

  const turnBlend = 1 - Math.exp(-dt * 11);
  const train = state.systems?.frontier?.train;
  let railLimit = ARENA.fenceY, railSpeed = 1;
  if (train) {
    for (const e of living) {
      if (!e.frontierCoupled) continue;
      prepareEntry(e, dt);
      restoreEntryControl(e);
      railLimit = Math.min(railLimit, getStopY(e));
    }
    railSpeed = trainSpeed(living);
  }
  for (const enemy of living) {
    if (!train || !enemy.frontierCoupled) {
      prepareEntry(enemy, dt);
      restoreEntryControl(enemy);
    }
    // Interpolation anchors belong to simulation time. A paused frame never
    // advances the pose and a pull, knockback or teleport earns no stride.
    enemy.prevFacingX = finite(enemy.facingX, 0);
    enemy.prevX = enemy.x;
    enemy.prevY = enemy.y;
    enemy.prevStrideDistance = Math.max(0, finite(enemy.strideDistance, 0));
    enemy.strideDistance = enemy.prevStrideDistance;
    const def = ENEMIES[enemy.kind] || ENEMIES.walker;
    const special = def.special || null;

    // 1. Decay visual/internal timers
    if (enemy.flashTimer > 0) enemy.flashTimer = Math.max(0, enemy.flashTimer - dt);
    const hitStaggerActive = (enemy.hitStaggerTimer || 0) > 0;
    if (hitStaggerActive) enemy.hitStaggerTimer = Math.max(0, enemy.hitStaggerTimer - dt);
    if (enemy.invulnTimer > 0) enemy.invulnTimer = Math.max(0, enemy.invulnTimer - dt);
    if (enemy.telegraphTimer > 0) enemy.telegraphTimer = Math.max(0, enemy.telegraphTimer - dt);
    if (enemy.freezeHealIcd > 0) enemy.freezeHealIcd = Math.max(0, enemy.freezeHealIcd - dt);
    if (enemy.summonCooldown > 0) enemy.summonCooldown = Math.max(0, enemy.summonCooldown - dt);

    // 2. Berserker <30% HP invuln + 2x speed enrage (ONLY Freeze stops it!)
    if (enemy.kind === 'berserker' && special) {
      if (isFrozen(enemy)) {
        enemy.enraged = false;
        enemy.invulnTimer = 0;
      } else {
        if (!enemy.enrageTriggered && enemy.hp / enemy.maxHp < special.enrageThreshold) {
          enemy.enrageTriggered = true;
          enemy.enraged = true;
          enemy.invulnTimer = special.enrageDuration;
          emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'enrage' });
        }
        if (enemy.enraged && enemy.invulnTimer <= 0) {
          enemy.enraged = false;
        }
      }
    }

    // 3. Boss 50%-HP Phase-2 Enrage across all 11 Bosses
    //    (boss_corpse_ball keeps exact catalog 0.5 / 1.25x; other 10 bosses gain +18% speed & -20% attack cooldown)
    if (enemy.isBoss && !enemy.enraged && enemy.maxHp > 0) {
      const enrageThreshold = Number.isFinite(special?.enrageThreshold) ? special.enrageThreshold : 0.5;
      if (enemy.hp / enemy.maxHp <= enrageThreshold) {
        enemy.enraged = true;
        enemy.enrageTriggered = true;
        emit(state, 'boss_enrage', {
          bossId: enemy.kind,
          kind: enemy.kind,
          x: enemy.x,
          y: enemy.y,
        });
        emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'enrage' });
      }
    }

    // 4. Storm Vanguard periodic gust charge + brief telegraph windup
    if (enemy.kind === 'boss_storm_vanguard' && special && !isIncapacitated(enemy)) {
      if (enemy.gustActiveTimer > 0) {
        enemy.gustActiveTimer = Math.max(0, enemy.gustActiveTimer - dt);
      } else {
        enemy.gustTimer = (enemy.gustTimer || special.gustChargeInterval) - dt;
        if (enemy.gustTimer > 0 && enemy.gustTimer <= 0.7 && !enemy.gustTelegraphSent) {
          enemy.gustTelegraphSent = true;
          enemy.telegraphTimer = Math.max(enemy.telegraphTimer || 0, enemy.gustTimer);
          emit(state, 'telegraph', {
            kind: 'charge',
            x: enemy.x,
            y: enemy.y,
            targetX: enemy.x,
            targetY: ARENA.fenceY,
            radius: Math.max(28, (enemy.radius || 27) + 6),
            duration: Math.max(0.25, enemy.gustTimer),
            bossId: enemy.kind,
          });
        }
        if (enemy.gustTimer <= 0) {
          enemy.gustActiveTimer = special.gustChargeDuration;
          enemy.gustTimer = special.gustChargeInterval;
          enemy.gustTelegraphSent = false;
        }
      }
    }

    // 5. Self-Regeneration: Bandage Medic (3%/s), Troll Boss (2.5%/5s after hit), Regenerating Elite (1.5%/s)
    const healMult = getHealMultiplier(enemy) * supplies;
    if (enemy.kind === 'bandage' && special?.selfRegenPct > 0 && enemy.hp < enemy.maxHp) {
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + enemy.maxHp * special.selfRegenPct * healMult * dt);
    }
    if (enemy.kind === 'boss_troll' && enemy.regenTimer > 0) {
      enemy.regenTimer = Math.max(0, enemy.regenTimer - dt);
      const ratePerSec = (special?.onHitRegenPct || 0.025) / (special?.onHitRegenDuration || 5.0);
      if (enemy.hp < enemy.maxHp) {
        enemy.hp = Math.min(enemy.maxHp, enemy.hp + enemy.maxHp * ratePerSec * healMult * dt);
      }
    }
    if ((enemy.eliteRegenPct || 0) > 0 && enemy.hp < enemy.maxHp) {
      enemy.hp = Math.min(enemy.maxHp, enemy.hp + enemy.maxHp * enemy.eliteRegenPct * healMult * dt);
    }

    // 6. Periodic Summons (Elite Bandage & Boss Wasp Queen)
    if (!isIncapacitated(enemy)) {
      if (enemy.isElite && enemy.kind === 'bandage' && special?.eliteSummonKind) {
        enemy.summonTimer -= dt;
        if (enemy.summonTimer <= 0 && enemy.summonsSpawned < 9) {
          enemy.summonTimer = special.eliteSummonInterval || 8.0;
          const cnt = Math.min(special.eliteSummonCount || 3, 9 - enemy.summonsSpawned);
          for (let i = 0; i < cnt; i += 1) {
            const ox = (i - (cnt - 1) / 2) * 18;
            spawnScaledMinion(state, special.eliteSummonKind, enemy.x + ox, enemy.y + 8, 1.0, { xp: 0 });
            enemy.summonsSpawned += 1;
          }
        }
      } else if (enemy.kind === 'boss_wasp_queen' && special?.summonKind) {
        enemy.summonTimer -= dt;
        if (enemy.summonTimer <= 0 && enemy.summonsSpawned < (special.maxSummons || 6)) {
          enemy.summonTimer = special.summonInterval || 10.0;
          const cnt = Math.min(special.summonCount || 2, (special.maxSummons || 6) - enemy.summonsSpawned);
          for (let i = 0; i < cnt; i += 1) {
            const ox = (i === 0 ? -26 : 26);
            spawnScaledMinion(state, special.summonKind, enemy.x + ox, enemy.y + 10, 0.85, { xp: 1 });
            enemy.summonsSpawned += 1;
          }
        }
      }
    }

    // 7. Movement & Stop-Line Logic
    // Coupled cars move with the engine after its status-adjusted step.
    if (enemy.frontierCoupled && enemy.frontierTrain !== 'engine') continue;
    const ownStop = getStopY(enemy);
    const stopY = enemy.frontierCoupled ? railLimit : ownStop;
    const speedFactor = enemy.frontierCoupled ? railSpeed : getSpeedFactor(enemy);
    if (speedFactor <= 0 || isIncapacitated(enemy)) {
      continue;
    }

    let speedMult = speedFactor;
    if (enemy.frontierRushUntil && speedFactor >= 1) speedMult *= trainRush(state, enemy);
    if (state.systems?.frontier) speedMult *= tideBoost(state, enemy, speedFactor);
    if (enemy.enraged) {
      if (Number.isFinite(special?.enrageSpeedMult)) {
        speedMult *= special.enrageSpeedMult;
      } else if (enemy.isBoss) {
        speedMult *= 1.18;
      }
    }
    if (enemy.gustActiveTimer > 0 && special?.gustChargeSpeedMult) {
      speedMult *= special.gustChargeSpeedMult;
    }

    // Unhit Rush-In (anti-crush visual tension): wave-spawned zombies storm down upper/mid lane until hit
    if (
      enemy._spawnedInWave === true
      && !enemy.everHit
      && !enemy.burrowed
      && enemy.y < 320
      && speedFactor >= 1
    ) {
      speedMult *= 1.65;
    }
    // Direct-hit micro-stagger (80ms suppression dip to 0.45x on regular zombies before returning to 1.0x;
    // elites/bosses resist heavy stagger so rapid gunfire cannot permanently stunlock a Boss)
    if (hitStaggerActive) {
      speedMult *= enemy.isBoss ? 0.90 : enemy.isElite ? 0.65 : 0.45;
    }

    // Vanguard Elite Haste Aura
    if (auraHolders.length > 0 && !enemy.attacking) {
      let auraBoost = 0;
      for (const holder of auraHolders) {
        if (holder.id === enemy.id) continue;
        if (Math.hypot(holder.x - enemy.x, holder.y - enemy.y) <= holder.hasteAuraRange) {
          auraBoost = Math.max(auraBoost, holder.hasteAuraBonus || 0.25);
        }
      }
      speedMult *= 1 + auraBoost;
    }

    if (enemy.y < stopY - 0.5) {
      enemy.attacking = false;
      const speed = enemy.speed * speedMult;
      const travel = (enemy.frontierCoupled ? trackSpeed(state.stageNumber, enemy, speed, speedFactor) : speed) * dt;
      const f = state.systems?.frontier;
      const river = f?.rule === 'sluice' && f.mine && !state.endless && !enemy.isBoss
        && !enemy.burrowed && enemy.layer === 'ground' && enemy.y >= 0 && enemy.y < GATE_Y;
      if (river) enemy.y = steerGround(enemy, f, travel, stopY);
      else enemy.y = enemy.march ? advanceFormation(enemy, travel, stopY) : Math.min(stopY, enemy.y + travel);

      // Gentle lateral drift during approach (not for burrowed or boss)
      if (!enemy.burrowed && enemy.driftAmp && enemy.driftFreq) {
        enemy.driftPhase = wrapPhase(enemy.driftPhase + enemy.driftFreq * speedMult * dt);
        const nextX = enemy.driftAnchor + Math.sin(enemy.driftPhase) * enemy.driftAmp;
        enemy.x = clamp(nextX, ARENA.enemyMinX, ARENA.enemyMaxX);
        enemy.driftVelocity = enemy.driftAmp * enemy.driftFreq * Math.cos(enemy.driftPhase);
      }

      // Tunnel Burrower telegraphs & surfaces after first 45% of lane
      if (enemy.burrowed && special?.burrowUntilRatio > 0) {
        const wet = f?.rule === 'sluice' && !state.endless;
        const surfaceY = ARENA.fenceY * (wet ? .25 : special.burrowUntilRatio);
        if (!enemy.surfaceTelegraphSent && enemy.y >= surfaceY - 28 && enemy.y < surfaceY) {
          enemy.surfaceTelegraphSent = true;
          enemy.telegraphTimer = 0.65;
          emit(state, 'telegraph', {
            kind: 'surface',
            x: enemy.x,
            y: surfaceY,
            targetX: enemy.x,
            targetY: surfaceY,
            radius: Math.max(18, (enemy.radius || 12) + 8),
            duration: 0.65,
          });
        }
        if (enemy.y >= surfaceY) {
          enemy.burrowed = false;
          if (!enemy.surfaceTelegraphSent) {
            enemy.surfaceTelegraphSent = true;
            enemy.telegraphTimer = 0.35;
            emit(state, 'telegraph', {
              kind: 'surface',
              x: enemy.x,
              y: enemy.y,
              targetX: enemy.x,
              targetY: enemy.y,
              radius: Math.max(18, (enemy.radius || 12) + 8),
              duration: 0.35,
            });
          }
        }
      }
    }

    if (enemy.y >= stopY - 0.5) {
      enemy.y = stopY;
      enemy.attacking = stopY >= ownStop - .5;
      enemy.driftVelocity = 0;
      // Air units keep beating their wings while in firing range. Hard
      // control returned above, so frozen or paused units never change pose.
      if (enemy.layer === 'air') {
        const walking = Math.max(0, stopY - enemy.prevY) / Math.max(1, enemy.speed * speedMult);
        enemy.activeHoverSec = Math.max(0, finite(enemy.activeHoverSec, 0)) + Math.max(0, dt - walking);
      }
      if (enemy.burrowed) enemy.burrowed = false;
    }
    restoreEntryControl(enemy);
    const forward = enemy.y - enemy.prevY;
    const facing = finite(enemy.facingX, 0);
    if (forward > 0) {
      const dx = enemy.x - enemy.prevX;
      const distance = Math.hypot(dx, forward);
      enemy.strideDistance += distance;
      enemy.facingX = facing + (dx / distance - facing) * turnBlend;
    } else if (enemy.attacking) {
      enemy.facingX = facing * (1 - turnBlend);
    }
  }

  if (train) alignTrain(state, train, turnBlend);

  // 8. Only the strongest nearby medical aura applies, like Vanguard haste.
  // In narrow lanes several dozen healers can occupy the same 96px area.
  // Stacking their effects once healed more than 100% max HP per second.
  if (healers.length && supplies > 0) {
    const special = ENEMIES.bandage.special;
    const radiusSq = special.auraRange ** 2;
    const rate = special.auraHealPct * supplies * dt;
    for (const ally of living) {
      if (ally.hp >= ally.maxHp || ally.burrowed) continue;
      let best = 0;
      for (const healer of healers) {
        if (ally === healer) continue;
        const dx = ally.x - healer.x;
        const dy = ally.y - healer.y;
        if (dx * dx + dy * dy > radiusSq) continue;
        best = Math.max(best, getHealMultiplier(healer));
        if (best === 1) break;
      }
      if (best > 0) ally.hp = Math.min(ally.maxHp, ally.hp + ally.maxHp * rate * best);
    }
  }
}
