/**
 * Modular Executors for ALL 13 Active Skills + ALL 10 Bastion Defense Line Skills.
 *
 * Strictly adheres to #7, #8, #13, #14:
 * - Every skill respects `hitsAir` (`armored_car` and `fuel_bomb` miss `layer === 'air'` and emit `popup: 'immune'`),
 *   uses exact `damageType`, applies `getSkillMetaMultiplier(skillId, metaLv)` + in-run branch/evolution/combo
 *   modifiers + gem bonuses, and records damage into `run.skillDamage[skillId]`.
 * - Implements every Tier-2 branch & Tier-3 evolution/combo in `src/data/skills.js`.
 * - Implements all 10 Bastion Defense Line skills (`WALL_SKILLS` in `src/data/meta-catalog.js`).
 * - Registers hooks on `combat.js` cleanly with zero circular dependencies.
 */
import { ARENA, clamp, emit, random } from '../shared.js';
import { ENEMIES } from '../data/enemies.js';
import { WALL_SKILL_MAP } from '../data/meta-catalog.js';
import {
  SKILLS,
  getSkillMetaMultiplier,
  getSkillMetaPerks,
} from '../data/skills.js';
import { ensureMetaStats } from './hero.js';
import {
  applyPercentDot,
  applyStatus,
  freezeChargingBerserker,
  isBurning,
  isFrostbitten,
  isFrozen,
} from './status.js';
import {
  applyKnockback,
  pullEnemyToward,
  teleportEnemyToSpawn,
} from './movement.js';
import {
  addEffect,
  addHazard,
  addProjectile,
  damageEnemy,
  healWall,
  isLivingEnemy,
  isTargetableEnemy,
  registerSkillHooks,
  selectTarget,
} from './combat.js';

function rank(state, cardId) {
  const v = state?.upgrades?.[cardId];
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function metaLv(state, skillId) {
  const lv = state?.metaStats?.skillLevels?.[skillId];
  return Number.isFinite(lv) && lv >= 1 ? Math.floor(lv) : 1;
}

function perksOf(state, skillId) {
  return getSkillMetaPerks(skillId, metaLv(state, skillId));
}

function skillOverclockAmp(state) {
  return 0.15 * rank(state, 'skill_overclock');
}

export function getEffectiveSkillCooldown(state, skillId) {
  const sk = SKILLS[skillId];
  if (!sk) return 6.0;
  const meta = ensureMetaStats(state);
  const perks = perksOf(state, skillId);
  let cdr = clamp(Number(meta.cdr) || 0, 0, 0.70);
  if (perks.cdrBonus) cdr += perks.cdrBonus;

  // Cross-skill elemental CDR combos
  if ((skillId === 'dry_ice' || skillId === 'ice_storm') && rank(state, 'combo_ice_cdr') > 0) {
    cdr += 0.20;
  }
  if ((skillId === 'electro_pierce' || skillId === 'arc_electron') && rank(state, 'combo_elec_cdr') > 0) {
    cdr += 0.20;
  }
  if ((skillId === 'high_energy_ray' || skillId === 'guided_laser') && rank(state, 'combo_energy_amp') > 0) {
    cdr += 0.10;
  }

  let cd = sk.baseCooldown * Math.max(0.25, 1 - clamp(cdr, 0, 0.75));
  if (skillId === 'high_energy_ray' && rank(state, 'ray_overload') > 0 && !perks.noOverloadCdPenalty) {
    cd *= 1.50;
  }
  return Math.max(0.8, Math.round(cd * 100) / 100);
}

function ensureSkillQueue(state) {
  if (!state.systems || typeof state.systems !== 'object') state.systems = {};
  if (!Array.isArray(state.systems.skillQueue)) state.systems.skillQueue = [];
  return state.systems.skillQueue;
}

function queueDelayedCast(state, skillId, delay, extra = {}) {
  const q = ensureSkillQueue(state);
  q.push({ skillId, delay: Math.max(0.05, delay), ...extra });
}

// v11 Zero-GC re-entrant scratch stack & spatial grid for O(N) cluster picking
const _scratchPool = [];
function snapshotList(src) {
  const out = _scratchPool.length > 0 ? _scratchPool.pop() : [];
  out.length = 0;
  if (src && src.length) {
    for (let i = 0; i < src.length; i += 1) out.push(src[i]);
  }
  return out;
}
function releaseSnapshot(arr) {
  arr.length = 0;
  if (_scratchPool.length < 16) _scratchPool.push(arr);
}

const _GRID_COLS = 18;
const _GRID_ROWS = 32;
const _GRID_CELLS = _GRID_COLS * _GRID_ROWS;
const _gridHead = new Int32Array(_GRID_CELLS);
let _gridNext = new Int32Array(256);
const _colDiff = new Int32Array(420);

function pickDensestCluster(state, radius = 64, hitsAir = true, minY = 20) {
  const enemies = state.enemies;
  if (!enemies || enemies.length === 0) return null;
  const targets = snapshotList(null);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    if (isTargetableEnemy(e, hitsAir) && e.y >= minY) targets.push(e);
  }
  const n = targets.length;
  if (n === 0) {
    releaseSnapshot(targets);
    return null;
  }
  if (n === 1) {
    const only = targets[0];
    releaseSnapshot(targets);
    return only;
  }

  const r2 = radius * radius;
  let best = targets[0];
  let bestScore = -Infinity;

  if (n <= 28) {
    for (let i = 0; i < n; i += 1) {
      const cand = targets[i];
      let neighbors = 0;
      const cx = cand.x;
      const cy = cand.y;
      for (let j = 0; j < n; j += 1) {
        const dx = targets[j].x - cx;
        const dy = targets[j].y - cy;
        if (dx * dx + dy * dy <= r2) neighbors += 1;
      }
      const score = neighbors * 100 + cy * 0.6 + (cand.isBoss ? 150 : cand.isElite ? 80 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    releaseSnapshot(targets);
    return best;
  }

  // O(N) uniform spatial grid (18x32 cells, 20px pitch — Sprint 0 verified)
  const invCell = 1 / 20;
  _gridHead.fill(-1);
  if (_gridNext.length < n) {
    _gridNext = new Int32Array(Math.max(n, _gridNext.length * 2));
  }
  for (let i = 0; i < n; i += 1) {
    const e = targets[i];
    const gx = Math.max(0, Math.min(_GRID_COLS - 1, (e.x * invCell) | 0));
    const gy = Math.max(0, Math.min(_GRID_ROWS - 1, (e.y * invCell) | 0));
    const cell = gy * _GRID_COLS + gx;
    _gridNext[i] = _gridHead[cell];
    _gridHead[cell] = i;
  }

  // Deterministic strided candidate check when horde is huge (>180), exact <= 180
  const stride = n > 180 ? Math.max(1, (n / 120) | 0) : 1;
  const span = Math.ceil(radius * invCell);
  for (let i = 0; i < n; i += stride) {
    const cand = targets[i];
    const cx = cand.x;
    const cy = cand.y;
    const gx0 = Math.max(0, ((cx * invCell) | 0) - span);
    const gx1 = Math.min(_GRID_COLS - 1, ((cx * invCell) | 0) + span);
    const gy0 = Math.max(0, ((cy * invCell) | 0) - span);
    const gy1 = Math.min(_GRID_ROWS - 1, ((cy * invCell) | 0) + span);
    let neighbors = 0;
    for (let gy = gy0; gy <= gy1; gy += 1) {
      const rowOff = gy * _GRID_COLS;
      for (let gx = gx0; gx <= gx1; gx += 1) {
        let j = _gridHead[rowOff + gx];
        while (j !== -1) {
          const other = targets[j];
          const dx = other.x - cx;
          const dy = other.y - cy;
          if (dx * dx + dy * dy <= r2) neighbors += 1;
          j = _gridNext[j];
        }
      }
    }
    const score = neighbors * 100 + cy * 0.6 + (cand.isBoss ? 150 : cand.isElite ? 80 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  releaseSnapshot(targets);
  return best;
}

function pickDensestColumnX(state, halfWidth = 28, hitsAir = true) {
  const enemies = state.enemies;
  if (!enemies || enemies.length === 0) return null;
  const targets = snapshotList(null);
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    if (isTargetableEnemy(e, hitsAir) && e.y >= 16) targets.push(e);
  }
  const n = targets.length;
  if (n === 0) {
    releaseSnapshot(targets);
    return null;
  }

  // O(N + W) 1D difference-array interval histogram across arena width (zero O(N^2))
  const W = _colDiff.length - 1;
  _colDiff.fill(0);
  for (let i = 0; i < n; i += 1) {
    const other = targets[i];
    const w = other.isBoss ? 6 : other.isElite ? 3 : 1;
    const rad = halfWidth + (other.radius || 12);
    const lo = Math.max(0, Math.min(W - 1, Math.ceil(other.x - rad)));
    const hi = Math.max(0, Math.min(W - 1, Math.floor(other.x + rad)));
    if (lo <= hi) {
      _colDiff[lo] += w;
      _colDiff[hi + 1] -= w;
    }
  }
  let acc = 0;
  for (let x = 0; x < W; x += 1) {
    acc += _colDiff[x];
    _colDiff[x] = acc;
  }
  let bestX = targets[0].x;
  let bestScore = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const cand = targets[i];
    const xi = Math.max(0, Math.min(W - 1, Math.round(cand.x)));
    const score = _colDiff[xi] + cand.y * 0.004;
    if (score > bestScore) {
      bestScore = score;
      bestX = cand.x;
    }
  }
  releaseSnapshot(targets);
  return bestX;
}

function applyIceFrostbiteGem(state, enemy, skillId, infiniteStacks = false) {
  const meta = ensureMetaStats(state);
  const gemStacks = Math.floor(meta.specialGems?.freezeBurnStacks || 0);
  if (gemStacks > 0 || infiniteStacks) {
    applyStatus(state, enemy, {
      type: 'frostbite',
      stacks: 1,
      maxStacks: infiniteStacks ? 999 : gemStacks,
      infiniteStacks,
      duration: 5.0,
      perStackAmp: 0.03,
      frostburnDps: gemStacks > 0 ? (meta.baseAtk || 40) * 0.14 : 0,
      skillId,
    });
  }
}

// =============================================================================
// 1. THERMOBARIC BOMB ('thermobaric')
// =============================================================================
function launchThermobaricShell(state, target) {
  const meta = ensureMetaStats(state);
  const perks = perksOf(state, 'thermobaric');
  const sk = SKILLS.thermobaric;
  const superBlast = rank(state, 'thermo_super_blast') > 0;

  const inRunAmp =
    0.80 * rank(state, 'thermo_blast_dmg')
    + 0.40 * rank(state, 'thermo_impact')
    + (superBlast ? 1.20 : 0)
    + skillOverclockAmp(state);

  const radiusMult =
    1
    + 0.80 * rank(state, 'thermo_blast_rad')
    + (superBlast ? 0.60 : 0)
    + (perks.radiusBonusPct || 0);
  const blastRadius = Math.round(sk.baseParams.blastRadius * radiusMult);
  const knockback = Math.round(sk.baseParams.knockback * (1 + 0.50 * rank(state, 'thermo_impact')));
  const pierce = sk.baseParams.pierce + (superBlast ? 2 : 0) + Math.max(0, Math.floor(meta.allPierceBonus || 0));

  const tx = target ? target.x : ARENA.heroX;
  const ty = target ? target.y : ARENA.fenceY * 0.45;
  const angle = Math.atan2(ty - ARENA.heroY, tx - ARENA.heroX);
  const speed = Math.max(460, sk.baseParams.projectileSpeed);

  addProjectile(state, {
    kind: 'thermobaric',
    owner: 'player',
    skillId: 'thermobaric',
    x: ARENA.heroX,
    y: ARENA.heroY - 10,
    tx,
    ty,
    detonateAtDest: true,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: superBlast ? 11 : 7,
    angle,
    damageType: 'fire',
    element: 'fire',
    isBallistic: true,
    hitsAir: true,
    visualScale: superBlast ? 1.6 : 1.0,
    pierceLeft: pierce,
    bouncesLeft: 0,
    evolved: superBlast,
    coeff: sk.baseCoeff,
    inRunAmp,
    blastRadius,
    knockback,
    burnDuration: (rank(state, 'thermo_incinerate') > 0 ? 2.0 * rank(state, 'thermo_incinerate') : 0) + (perks.igniteSec || 0),
    burnCoeff: 0.45 * Math.max(1, rank(state, 'thermo_incinerate')),
    stunChance: perks.stunChance || 0,
    stunDuration: perks.stunDuration || 0,
    life: 2.2,
  });

  emit(state, 'skill_cast', {
    skillId: 'thermobaric',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx,
    ty,
    evolved: superBlast,
  });
}

function castThermobaric(state) {
  const target = pickDensestCluster(state, 58, true, 24);
  if (!target) return false;
  launchThermobaricShell(state, target);
  const extra = rank(state, 'thermo_burst');
  for (let i = 1; i <= extra; i += 1) {
    queueDelayedCast(state, 'thermobaric', i * 0.22);
  }
  return true;
}

function onThermobaricHit(state, proj, hitEnemy, hx, hy) {
  const meta = ensureMetaStats(state);
  const isPrimaryBlast = !proj.blastedOnce;
  proj.blastedOnce = true;
  const blastMult = isPrimaryBlast ? 1.0 : 0.40;
  const radius = Math.round((proj.blastRadius || 54) * (isPrimaryBlast ? 1.0 : 0.72));
  const evolved = Boolean(proj.evolved);

  addEffect(state, {
    kind: evolved && isPrimaryBlast ? 'mega_explosion' : 'explosion',
    x: hx,
    y: hy,
    radius,
    timer: evolved ? 0.48 : 0.34,
    maxTimer: evolved ? 0.48 : 0.34,
    damageType: 'fire',
  });

  for (const enemy of [...(state.enemies || [])]) {
    if (!isTargetableEnemy(enemy, true)) continue;
    if (Math.hypot(enemy.x - hx, enemy.y - hy) <= radius + (enemy.radius || 12)) {
      const dealt = damageEnemy(state, enemy, proj.coeff * blastMult, {
        usePipeline: true,
        coeff: proj.coeff * blastMult,
        inRunAmp: proj.inRunAmp || 0,
        damageType: 'fire',
        isBallistic: Boolean(hitEnemy && enemy.id === hitEnemy.id),
        hitsAir: true,
        skillId: 'thermobaric',
      });
      if (dealt > 0 && isLivingEnemy(enemy)) {
        applyKnockback(enemy, proj.knockback || 22);
        if ((proj.burnDuration || 0) > 0) {
          const burnDps = (meta.baseAtk || 40) * (proj.burnCoeff || 0.45) * (1 + (meta.elemDmg?.fire || 0));
          applyStatus(state, enemy, {
            type: 'burn',
            dps: burnDps,
            duration: proj.burnDuration,
            skillId: 'thermobaric',
          });
        }
        if ((proj.stunChance || 0) > 0 && random(state) < proj.stunChance) {
          applyStatus(state, enemy, {
            type: 'stun',
            duration: proj.stunDuration || 1.0,
            skillId: 'thermobaric',
          });
        }
        // 温百 (Thermobaric True %HP Burn Gem: uncapped +2% Max HP true fire burst + burn)
        if ((meta.specialGems?.thermoPctBurn || 0) > 0) {
          damageEnemy(state, enemy, enemy.maxHp * meta.specialGems.thermoPctBurn, {
            damageType: 'fire',
            skillId: 'thermobaric',
            trueDamage: true,
            isPercentHp: true,
            noCrit: true,
            hitsAir: true,
          });
          if (isLivingEnemy(enemy)) {
            applyPercentDot(state, enemy, {
              sourceKey: 'thermo_pct',
              damageType: 'fire',
              pctPerSec: meta.specialGems.thermoPctBurn,
              duration: 2.0,
              skillId: 'thermobaric',
            });
          }
        }
      }
    }
  }

  // 温压弹燃烧区域 (Boots Gem: hits air & triggers procs!)
  const zoneSec = Number(meta.specialGems?.thermoBurnSec) || 0;
  if (zoneSec > 0) {
    addHazard(state, {
      kind: 'thermo_fire',
      skillId: 'thermobaric',
      x: hx,
      y: hy,
      radius: Math.max(44, Math.round(radius * 0.85)),
      timer: zoneSec,
      maxTimer: zoneSec,
      tickTimer: 0,
      tickInterval: 0.5,
      coeff: 0.35,
      inRunAmp: proj.inRunAmp || 0,
      hitsAir: true,
      evolved,
    });
  }
}

// =============================================================================
// 2. DRY ICE BOMB ('dry_ice')
// =============================================================================
function launchDryIceVolley(state, target) {
  const meta = ensureMetaStats(state);
  const perks = perksOf(state, 'dry_ice');
  const sk = SKILLS.dry_ice;
  const glacier = rank(state, 'dry_ice_glacier') > 0;
  const iceCombo = rank(state, 'combo_ice_cdr') > 0;

  const inRunAmp =
    0.60 * rank(state, 'dry_ice_dmg')
    + 0.30 * rank(state, 'dry_ice_freeze')
    + 0.30 * rank(state, 'dry_ice_pierce')
    + (glacier ? 1.30 : 0)
    + (iceCombo ? 0.20 : 0)
    + skillOverclockAmp(state);

  const pierce =
    sk.baseParams.pierce
    + 2 * rank(state, 'dry_ice_pierce')
    + (glacier ? 4 : 0)
    + Math.max(0, Math.floor(meta.allPierceBonus || 0));
  const freezeDuration =
    sk.baseParams.freezeDuration
    + 1.5 * rank(state, 'dry_ice_freeze')
    + (perks.freezeDurationAdd || 0);
  const volley = 1 + rank(state, 'dry_ice_volley');

  const tx = target ? target.x : ARENA.heroX;
  const ty = target ? target.y : ARENA.fenceY * 0.4;
  const baseAngle = Math.atan2(ty - ARENA.heroY, tx - ARENA.heroX);
  const speed = sk.baseParams.projectileSpeed;

  for (let i = 0; i < volley; i += 1) {
    const a = baseAngle + (i - (volley - 1) / 2) * 0.14;
    addProjectile(state, {
      kind: glacier ? 'glacier' : 'dry_ice',
      owner: 'player',
      skillId: 'dry_ice',
      x: ARENA.heroX,
      y: ARENA.heroY - 10,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      radius: glacier ? 14 : 6,
      angle: a,
      damageType: 'ice',
      element: 'ice',
      isBallistic: true,
      hitsAir: true,
      visualScale: glacier ? 1.8 : 1.0,
      pierceLeft: pierce,
      bouncesLeft: 0,
      evolved: glacier,
      coeff: sk.baseCoeff,
      inRunAmp,
      freezeDuration,
      shardCount: sk.baseParams.shardCount,
      shardCoeff: sk.baseParams.shardCoeff * (1 + (perks.shardDmgBonus || 0)),
      infiniteFrostbite: Boolean(perks.infiniteFrostbite),
      spawnedShards: false,
      life: 2.0,
    });
  }

  emit(state, 'skill_cast', {
    skillId: 'dry_ice',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx,
    ty,
    evolved: glacier,
  });
}

function castDryIce(state) {
  const target = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 680, 'foremost', { hitsAir: true });
  if (!target) return false;
  launchDryIceVolley(state, target);
  const extra = rank(state, 'dry_ice_burst');
  for (let i = 1; i <= extra; i += 1) {
    queueDelayedCast(state, 'dry_ice', i * 0.18);
  }
  return true;
}

function onDryIceHit(state, proj, enemy, hx, hy) {
  if (freezeChargingBerserker(state, enemy, 'dry_ice', proj.freezeDuration)) return;
  const dealt = damageEnemy(state, enemy, proj.coeff, {
    usePipeline: true,
    coeff: proj.coeff,
    inRunAmp: proj.inRunAmp || 0,
    damageType: 'ice',
    isBallistic: true,
    hitsAir: true,
    skillId: 'dry_ice',
  });

  if (dealt > 0 && isLivingEnemy(enemy)) {
    if ((proj.freezeDuration || 0) > 0) {
      applyStatus(state, enemy, {
        type: 'freeze',
        duration: proj.freezeDuration,
        skillId: 'dry_ice',
      });
    }
    applyIceFrostbiteGem(state, enemy, 'dry_ice', Boolean(proj.infiniteFrostbite));
  }

  // Primary icicle splits into 3 freezing mini-shards on first impact
  if ((proj.kind === 'dry_ice' || proj.kind === 'glacier') && !proj.spawnedShards) {
    proj.spawnedShards = true;
    const count = proj.shardCount || 3;
    for (let i = 0; i < count; i += 1) {
      const spread = (i - (count - 1) / 2) * 0.55;
      const a = proj.angle + spread;
      addProjectile(state, {
        kind: 'dry_ice_shard',
        owner: 'player',
        skillId: 'dry_ice',
        x: hx,
        y: hy,
        vx: Math.cos(a) * 440,
        vy: Math.sin(a) * 440,
        radius: 4,
        angle: a,
        damageType: 'ice',
        element: 'ice',
        isBallistic: true,
        hitsAir: true,
        visualScale: 0.85,
        pierceLeft: 1,
        bouncesLeft: 0,
        coeff: proj.shardCoeff || 0.45,
        inRunAmp: proj.inRunAmp || 0,
        freezeDuration: Math.max(0.5, (proj.freezeDuration || 0.5) * 0.6),
        infiniteFrostbite: proj.infiniteFrostbite,
        hitIds: [enemy.id],
        life: 0.65,
      });
    }
  }
}

// =============================================================================
// 3. ELECTRO PIERCE ('electro_pierce')
// =============================================================================
function strikeElectroTarget(state, target, params, depth = 0) {
  if (!target || !isTargetableEnemy(target, true)) return;
  const meta = ensureMetaStats(state);
  const { coeff, inRunAmp, splashRadius, paralyzeDur, fission, nuclear, pursuit, bonusChain } = params;

  addEffect(state, {
    kind: 'electro_bolt',
    x: target.x,
    y: 0,
    tx: target.x,
    ty: target.y,
    radius: splashRadius,
    timer: 0.28,
    maxTimer: 0.28,
    damageType: 'electric',
  });

  let killedMain = false;
  for (const enemy of [...(state.enemies || [])]) {
    if (!isTargetableEnemy(enemy, true)) continue;
    const isMain = enemy.id === target.id;
    const d = Math.hypot(enemy.x - target.x, enemy.y - target.y);
    if (!isMain && d > splashRadius + (enemy.radius || 12)) continue;

    const hitCoeff = isMain ? coeff : coeff * 0.65;
    const dealt = damageEnemy(state, enemy, hitCoeff, {
      usePipeline: true,
      coeff: hitCoeff,
      inRunAmp,
      damageType: 'electric',
      isBallistic: false,
      hitsAir: true,
      skillId: 'electro_pierce',
    });
    if (dealt > 0 && isLivingEnemy(enemy)) {
      applyStatus(state, enemy, {
        type: 'paralyze',
        duration: paralyzeDur,
        skillId: 'electro_pierce',
      });
      // 电百 (Electro True %HP Burn Gem: 2.5% Max-HP/s over 5s)
      if ((meta.specialGems?.elecPctBurn || 0) > 0) {
        applyPercentDot(state, enemy, {
          sourceKey: 'elec_pct',
          damageType: 'electric',
          pctPerSec: meta.specialGems.elecPctBurn,
          duration: 5.0,
          skillId: 'electro_pierce',
        });
      }
    }
    if (isMain && !isLivingEnemy(enemy)) killedMain = true;
  }

  // Tier-3: 电磁裂变 (Electro Fission: 4 arcing electro strikes on nearby mobs)
  if (fission && depth === 0) {
    const nearby = (state.enemies || [])
      .filter((e) => e.id !== target.id && isTargetableEnemy(e, true) && Math.hypot(e.x - target.x, e.y - target.y) <= 130)
      .slice(0, 4);
    for (const orbTarget of nearby) {
      damageEnemy(state, orbTarget, 0.55, {
        usePipeline: true,
        coeff: 0.55,
        inRunAmp,
        damageType: 'electric',
        isBallistic: false,
        hitsAir: true,
        skillId: 'electro_pierce',
      });
      addEffect(state, {
        kind: 'arc_chain',
        x: target.x,
        y: target.y,
        tx: orbTarget.x,
        ty: orbTarget.y,
        points: [{ x: target.x, y: target.y }, { x: orbTarget.x, y: orbTarget.y }],
        timer: 0.24,
        maxTimer: 0.24,
        damageType: 'electric',
      });
    }
  }

  // Tier-3: 核能电磁 (Nuclear Electro: lingering 4.0s shock field!)
  if (nuclear && depth === 0) {
    addHazard(state, {
      kind: 'electro_field',
      skillId: 'electro_pierce',
      x: target.x,
      y: target.y,
      radius: 56,
      timer: 4.0,
      maxTimer: 4.0,
      tickTimer: 0,
      tickInterval: 0.5,
      coeff: 0.70,
      inRunAmp,
      paralyzeDur: 0.5,
      hitsAir: true,
      evolved: true,
    });
  }

  // Lv.31 Storm Sovereign bonus arcing shock
  if (bonusChain && depth === 0) {
    const next = selectTarget(state, { x: target.x, y: target.y }, 160, 'foremost', {
      hitsAir: true,
      ignore: new Set([target.id]),
    });
    if (next) {
      damageEnemy(state, next, coeff * 0.75, {
        usePipeline: true,
        coeff: coeff * 0.75,
        inRunAmp,
        damageType: 'electric',
        isBallistic: false,
        hitsAir: true,
        skillId: 'electro_pierce',
      });
      addEffect(state, {
        kind: 'arc_chain',
        x: target.x,
        y: target.y,
        tx: next.x,
        ty: next.y,
        points: [{ x: target.x, y: target.y }, { x: next.x, y: next.y }],
        timer: 0.24,
        maxTimer: 0.24,
        damageType: 'electric',
      });
    }
  }

  // 电磁追捕 (Electro Pursuit: recast on kill, capped at depth 4)
  if (pursuit && killedMain && depth < 4) {
    const next = selectTarget(state, { x: target.x, y: target.y }, 280, 'priority', { hitsAir: true });
    if (next) strikeElectroTarget(state, next, params, depth + 1);
  }
}

function castElectroPierce(state) {
  const sk = SKILLS.electro_pierce;
  const perks = perksOf(state, 'electro_pierce');
  const elecCombo = rank(state, 'combo_elec_cdr') > 0;
  const bolts = sk.baseParams.bolts + rank(state, 'elec_split');
  const inRunAmp =
    0.80 * rank(state, 'elec_dmg')
    + 0.30 * rank(state, 'elec_paralyze_amp')
    + 1.50 * rank(state, 'elec_pursuit')
    + (elecCombo ? 0.20 : 0)
    + skillOverclockAmp(state);

  const paralyzeDur =
    sk.baseParams.paralyzeDuration
    + 1.5 * rank(state, 'elec_paralyze_amp')
    + (perks.paralyzeAdd || 0);
  const fission = rank(state, 'elec_fission') > 0;
  const nuclear = rank(state, 'elec_nuclear') > 0;
  const pursuit = rank(state, 'elec_pursuit') > 0;
  const evolved = fission || nuclear;

  const picked = [];
  const ignore = new Set();
  for (let i = 0; i < bolts; i += 1) {
    const t = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 680, 'priority', { hitsAir: true, ignore });
    if (!t) break;
    picked.push(t);
    ignore.add(t.id);
  }
  if (picked.length === 0) return false;

  const params = {
    coeff: sk.baseCoeff,
    inRunAmp,
    splashRadius: sk.baseParams.splashRadius,
    paralyzeDur,
    fission,
    nuclear,
    pursuit,
    bonusChain: Boolean(perks.bonusChainStrike),
  };

  for (const t of picked) {
    strikeElectroTarget(state, t, params, 0);
  }

  emit(state, 'skill_cast', {
    skillId: 'electro_pierce',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx: picked[0].x,
    ty: picked[0].y,
    evolved,
  });
  return true;
}

// =============================================================================
// 4. ARMORED CAR ('armored_car') — GROUND ONLY!
// =============================================================================
function dispatchSingleArmoredCar(state, laneOffsetX = 0) {
  const sk = SKILLS.armored_car;
  const perks = perksOf(state, 'armored_car');
  const heavyTank = rank(state, 'car_heavy_tank') > 0;
  const scorched = rank(state, 'combo_scorched_earth') > 0;
  const steelDeluge = rank(state, 'combo_steel_deluge') > 0;

  const width = Math.round(
    sk.baseParams.width
    * (1 + 0.40 * rank(state, 'car_armament') + (perks.widthBonusPct || 0) + (heavyTank ? 0.25 : 0))
  );
  const colX = pickDensestColumnX(state, width * 0.5, false) ?? pickDensestColumnX(state, width * 0.5, true);
  const startX = clamp((colX ?? ARENA.heroX) + laneOffsetX, 34, ARENA.width - 34);
  const knockback = Math.round(
    sk.baseParams.knockback
    * (1 + 0.40 * rank(state, 'car_armament') + (heavyTank ? 0.80 : 0))
  );
  const stunDuration = sk.baseParams.stunDuration + 0.8 * rank(state, 'car_armament');
  const inRunAmp =
    0.60 * rank(state, 'car_dmg')
    + (heavyTank ? 1.40 : 0)
    + (steelDeluge ? 0.50 : 0)
    + skillOverclockAmp(state);

  const kind = scorched ? 'scorched_train' : heavyTank ? 'heavy_tank' : 'armored_car';
  const speed = sk.baseParams.speed;

  addHazard(state, {
    kind,
    skillId: 'armored_car',
    x: startX,
    y: ARENA.fenceY - 8,
    vx: 0,
    vy: -speed,
    width,
    height: heavyTank ? 62 : 48,
    radius: width * 0.55,
    timer: 3.2,
    maxTimer: 3.2,
    coeff: sk.baseCoeff,
    inRunAmp,
    knockback,
    stunDuration,
    slowFactor: rank(state, 'car_slow') > 0 ? 0.50 : 0,
    slowDuration: rank(state, 'car_slow') > 0 ? 3.0 : 0,
    frozenDmgMult: perks.frozenDmgMult || 1.0,
    endShockwave: Boolean(perks.endShockwave),
    fireTrail: scorched,
    trailTimer: 0,
    hitIds: [],
    immuneIds: [],
    hitsAir: false,
    evolved: heavyTank || scorched || steelDeluge,
  });

  emit(state, 'skill_cast', {
    skillId: 'armored_car',
    x: startX,
    y: ARENA.fenceY,
    tx: startX,
    ty: 40,
    evolved: heavyTank || scorched || steelDeluge,
  });
}

function castArmoredCar(state) {
  // Check if ANY ground target exists (or even an air target to demonstrate ground-only pass-under!)
  const hasGround = (state.enemies || []).some((e) => isTargetableEnemy(e, false));
  const hasAny = hasGround || (state.enemies || []).some((e) => isTargetableEnemy(e, true));
  if (!hasAny) return false;

  const totalCars = 1 + rank(state, 'car_repeat') + (rank(state, 'combo_steel_deluge') > 0 ? 2 : 0);
  dispatchSingleArmoredCar(state, 0);
  for (let i = 1; i < totalCars; i += 1) {
    const offset = (i % 2 === 1 ? -1 : 1) * Math.ceil(i / 2) * 56;
    queueDelayedCast(state, 'armored_car', i * 0.28, { laneOffsetX: offset });
  }
  return true;
}

// =============================================================================
// 5. HIGH-ENERGY RAY ('high_energy_ray')
// =============================================================================
function castHighEnergyRay(state) {
  const sk = SKILLS.high_energy_ray;
  const perks = perksOf(state, 'high_energy_ray');
  const lightWave = rank(state, 'ray_light_wave') > 0;
  const sweep = rank(state, 'ray_sweep') > 0;
  const overload = rank(state, 'ray_overload') > 0;
  const energyCombo = rank(state, 'combo_energy_amp') > 0;

  const width = lightWave
    ? ARENA.width
    : Math.round(sk.baseParams.width * (1 + 1.50 * rank(state, 'ray_widen')));

  const colX = pickDensestColumnX(state, width * 0.5, true);
  if (colX === null) return false;

  const totalTicks = (sk.baseParams.ticks + (perks.extraTicks || 0)) * (overload ? 2 : 1);
  const duration = sk.baseParams.duration * (overload ? 1.25 : 1.0);
  const tickInterval = duration / Math.max(1, totalTicks);
  const perTickCoeff = sk.baseCoeff / Math.max(1, sk.baseParams.ticks);

  const inRunAmp =
    0.60 * rank(state, 'ray_dmg')
    + (lightWave ? 1.00 : 0)
    + (sweep ? 0.75 : 0)
    + (energyCombo ? 0.40 : 0)
    + skillOverclockAmp(state);

  const x = lightWave ? ARENA.heroX : colX;
  const target = { x, y: ARENA.fenceY * 0.45 };

  addHazard(state, {
    kind: lightWave ? 'high_energy_wave' : 'high_energy_ray',
    skillId: 'high_energy_ray',
    x,
    y: ARENA.fenceY,
    tx: x,
    ty: 0,
    width,
    height: ARENA.fenceY,
    radius: width * 0.5,
    timer: duration,
    maxTimer: duration,
    tickTimer: tickInterval, // deals first hit immediately
    tickInterval,
    coeff: perTickCoeff,
    inRunAmp,
    cripple: rank(state, 'ray_cripple') > 0,
    sweepArc: sweep,
    sweepDir: target.x < ARENA.heroX ? 1 : -1,
    bossDmgBonus: perks.bossDmgBonus || 0,
    hitsAir: true,
    evolved: lightWave || sweep,
  });

  emit(state, 'skill_cast', {
    skillId: 'high_energy_ray',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx: x,
    ty: target.y,
    evolved: lightWave || sweep,
  });
  return true;
}

// =============================================================================
// 6. GUIDED LASER ('guided_laser')
// =============================================================================
function castGuidedLaser(state) {
  const target = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 700, 'priority', { hitsAir: true });
  if (!target) return false;

  const sk = SKILLS.guided_laser;
  const perks = perksOf(state, 'guided_laser');
  const energyCombo = rank(state, 'combo_energy_amp') > 0;
  const focus = rank(state, 'laser_focus') > 0;
  const focusBlast = rank(state, 'laser_focus_blast') > 0;
  const guidedElectro = rank(state, 'combo_guided_electro') > 0;

  const duration = sk.baseParams.duration + 1.5 * rank(state, 'laser_duration') + (perks.durationAdd || 0);
  const tickInterval = 0.25;
  const totalTicks = Math.max(4, Math.round(duration / tickInterval));
  const perTickCoeff = sk.baseCoeff / sk.baseParams.ticks; // scales linearly with extra duration!

  const inRunAmp =
    0.60 * rank(state, 'laser_dmg')
    + (energyCombo ? 0.40 : 0)
    + skillOverclockAmp(state);

  const subBeams = 2 * rank(state, 'laser_refract') + (rank(state, 'laser_refract') > 0 ? (perks.extraSubBeams || 0) : 0);

  addHazard(state, {
    kind: 'guided_laser',
    skillId: 'guided_laser',
    targetId: target.id,
    x: target.x,
    y: 0,
    tx: target.x,
    ty: target.y,
    radius: sk.baseParams.radius,
    timer: duration,
    maxTimer: duration,
    tickTimer: tickInterval,
    tickInterval,
    totalTicks,
    coeff: perTickCoeff,
    inRunAmp,
    mainTargetBonusPct: focus ? 2.00 : 0,
    subBeams,
    subBeamRatio: 0.55,
    focusExplode: focusBlast,
    explodeCoeff: 2.2,
    explodeRadius: 56,
    guidedElectro,
    focusPctHpPerSec: perks.focusPctHpPerSec || 0,
    retargetOnKill: Boolean(perks.retargetOnKill),
    hitsAir: true,
    evolved: focusBlast || guidedElectro,
  });

  emit(state, 'skill_cast', {
    skillId: 'guided_laser',
    x: target.x,
    y: 0,
    tx: target.x,
    ty: target.y,
    evolved: focusBlast || guidedElectro,
  });
  return true;
}

// =============================================================================
// 7. CYCLONE CANNON ('cyclone')
// =============================================================================
function spawnCycloneHazard(state, x, y, opts = {}) {
  const sk = SKILLS.cyclone;
  const perks = perksOf(state, 'cyclone');
  const expandRank = rank(state, 'cyclone_expand');
  const extendRank = rank(state, 'cyclone_extend');
  const assaultRank = rank(state, 'cyclone_assault');
  const twin = rank(state, 'cyclone_twin') > 0;
  const fireTornado = rank(state, 'combo_fire_tornado') > 0;
  const frostCyclone = rank(state, 'combo_frost_cyclone') > 0;
  const thunderCyclone = rank(state, 'combo_thunder_cyclone') > 0;

  const isMini = Boolean(opts.isMini);
  const radius = Math.round(
    sk.baseParams.radius
    * (1 + 0.60 * expandRank)
    * (isMini ? 0.62 : 1.0)
  );
  let duration = isMini
    ? (opts.duration || 2.0)
    : sk.baseParams.duration * (1 + 1.00 * extendRank + 0.30 * assaultRank);
  if (!isMini && twin && !perks.noTwinDurationPenalty) {
    duration *= 0.80;
  }

  const inRunAmp =
    0.60 * rank(state, 'cyclone_dmg')
    - 0.20 * expandRank
    + (frostCyclone ? 0.60 : 0)
    + (thunderCyclone ? 0.60 : 0)
    + skillOverclockAmp(state);

  const moveSpeed = sk.baseParams.moveSpeed * (1 + 0.40 * assaultRank);
  const pullStrength = sk.baseParams.pullStrength * (1 + (perks.pullBonusPct || 0));
  const kind = frostCyclone ? 'frost_cyclone' : 'cyclone';

  addHazard(state, {
    kind,
    skillId: 'cyclone',
    x: clamp(x, 36, ARENA.width - 36),
    y: clamp(y, 60, ARENA.fenceY - 36),
    vx: (random(state) - 0.5) * moveSpeed,
    vy: -moveSpeed * 0.4,
    radius,
    baseRadius: radius,
    timer: duration,
    maxTimer: duration,
    tickTimer: 0,
    tickInterval: sk.baseParams.tickInterval,
    coeff: sk.baseCoeff * (isMini ? 0.65 : 1.0),
    inRunAmp,
    moveSpeed,
    pullStrength,
    canFireTornado: fireTornado,
    isFireTornado: false,
    frostCyclone,
    thunderCyclone,
    vortexPctHpEvery2s: perks.vortexPctHpEvery2s || 0,
    pctTickTimer: 0,
    hitsAir: true,
    evolved: twin || fireTornado || frostCyclone || thunderCyclone,
  });
}

function castCyclone(state) {
  const target = pickDensestCluster(state, 60, true);
  if (!target) return false;
  const count = 1 + rank(state, 'cyclone_twin');
  for (let i = 0; i < count; i += 1) {
    const ox = count > 1 ? (i === 0 ? -42 : 42) : 0;
    spawnCycloneHazard(state, target.x + ox, target.y);
  }
  emit(state, 'skill_cast', {
    skillId: 'cyclone',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx: target.x,
    ty: target.y,
    evolved: count > 1 || rank(state, 'combo_fire_tornado') > 0 || rank(state, 'combo_frost_cyclone') > 0,
  });
  return true;
}

// =============================================================================
// 8. FUEL BOMB ('fuel_bomb') — GROUND ONLY (until Lv.31 scorchLowAir)!
// =============================================================================
function lobSingleFuelBomb(state) {
  const sk = SKILLS.fuel_bomb;
  const perks = perksOf(state, 'fuel_bomb');
  const meta = ensureMetaStats(state);
  const hitsAir = Boolean(perks.scorchLowAir);
  const minY = ARENA.fenceY * (1 - sk.baseParams.maxRangeRatio);

  // Hold cast until a ground enemy (or low-air at Lv.31) enters lob range, preventing empty-ground misses!
  const target = pickDensestCluster(state, 64, hitsAir, minY);
  // If only flying targets are inside range before Lv.31, lob beneath them so air-immunity popup triggers cleanly
  const fallbackAir = !target && !hitsAir
    ? selectTarget(state, { x: ARENA.heroX, y: ARENA.fenceY }, 560, 'foremost', { hitsAir: true, minY })
    : null;
  const chosen = target || fallbackAir;
  if (!chosen) return false;

  const sulfur = rank(state, 'fuel_sulfur') > 0;
  const dmgRank = rank(state, 'fuel_dmg');
  const radius = Math.round(
    sk.baseParams.radius * (1 + 0.60 * rank(state, 'fuel_expand') + (perks.radiusBonusPct || 0))
  );
  const duration = sk.baseParams.duration + 3.0 * rank(state, 'fuel_duration');
  const inRunAmp = 0.60 * dmgRank + (sulfur ? 0.80 : 0) + skillOverclockAmp(state);
  const antiHealPct = Math.max(0.75, perks.antiHealPct || 0, sulfur ? 0.80 : 0);
  const truePctHpPerSec = perks.truePctHpPerSec || 0; // Lv.26 iconic 1% Max-HP/s!

  const tx = clamp(chosen.x, 30, ARENA.width - 30);
  const ty = clamp(chosen.y, minY, ARENA.fenceY - 22);

  addEffect(state, {
    kind: sulfur ? 'mega_explosion' : 'explosion',
    x: tx,
    y: ty,
    radius,
    timer: 0.36,
    maxTimer: 0.36,
    damageType: 'fire',
  });

  // Immediate impact explosion
  for (const enemy of [...(state.enemies || [])]) {
    if (!isLivingEnemy(enemy) || enemy.burrowed) continue;
    if (Math.hypot(enemy.x - tx, enemy.y - ty) > radius + (enemy.radius || 12)) continue;
    if (enemy.layer === 'air' && !hitsAir) {
      emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'immune' });
      continue;
    }
    const dealt = damageEnemy(state, enemy, sk.baseCoeff * 0.55, {
      usePipeline: true,
      coeff: sk.baseCoeff * 0.55,
      inRunAmp,
      damageType: 'fire',
      isBallistic: false,
      hitsAir,
      skillId: 'fuel_bomb',
    });
    if (dealt > 0 && isLivingEnemy(enemy)) {
      const burnDps = (meta.baseAtk || 40) * 0.25 * (1 + inRunAmp) * (1 + (meta.elemDmg?.fire || 0));
      applyStatus(state, enemy, {
        type: 'burn',
        dps: burnDps,
        duration: 3.0,
        antiHealPct,
        isSulfur: sulfur,
        skillId: 'fuel_bomb',
      });
      if (truePctHpPerSec > 0) {
        applyPercentDot(state, enemy, {
          sourceKey: 'fuel_lv26',
          damageType: 'fire',
          pctPerSec: truePctHpPerSec,
          duration: 3.0,
          skillId: 'fuel_bomb',
        });
      }
    }
  }

  // Persistent blazing oil zone
  addHazard(state, {
    kind: 'fuel_fire',
    skillId: 'fuel_bomb',
    x: tx,
    y: ty,
    radius,
    timer: duration,
    maxTimer: duration,
    tickTimer: 0,
    tickInterval: 0.6,
    coeff: 0.30,
    inRunAmp,
    antiHealPct,
    isSulfur: sulfur,
    truePctHpPerSec,
    hitsAir,
    immuneIds: [],
    evolved: sulfur || truePctHpPerSec > 0,
  });

  emit(state, 'skill_cast', {
    skillId: 'fuel_bomb',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx,
    ty,
    evolved: sulfur || truePctHpPerSec > 0,
  });
  return true;
}

function castFuelBomb(state) {
  const fired = lobSingleFuelBomb(state);
  if (!fired) return false;
  const extra = rank(state, 'fuel_repeat');
  for (let i = 1; i <= extra; i += 1) {
    queueDelayedCast(state, 'fuel_bomb', i * 0.35);
  }
  return true;
}

// =============================================================================
// 9. ICE STORM GENERATOR ('ice_storm')
// =============================================================================
function dropSingleIceStorm(state) {
  const sk = SKILLS.ice_storm;
  const perks = perksOf(state, 'ice_storm');
  const target = pickDensestCluster(state, 70, true);
  if (!target) return false;

  const extendRank = rank(state, 'ice_extend');
  const zone = rank(state, 'ice_zone') > 0;
  const eye = rank(state, 'ice_eye') > 0;
  const iceCyclone = rank(state, 'combo_ice_cyclone') > 0;
  const iceCombo = rank(state, 'combo_ice_cdr') > 0;

  const radius = Math.round(sk.baseParams.radius * (1 + 0.50 * rank(state, 'ice_expand')));
  const duration = sk.baseParams.duration + 2.0 * extendRank;
  const inRunAmp =
    0.60 * rank(state, 'ice_dmg')
    + (iceCyclone ? 0.70 : 0)
    + (iceCombo ? 0.20 : 0)
    + skillOverclockAmp(state);
  const extendPenalty = extendRank > 0 ? Math.max(0.45, 1 - 0.25 * extendRank) : 1.0;

  addHazard(state, {
    kind: 'ice_storm',
    skillId: 'ice_storm',
    x: target.x,
    y: target.y,
    radius,
    timer: duration,
    maxTimer: duration,
    tickTimer: sk.baseParams.tickInterval, // immediate first blizzard tick
    tickInterval: sk.baseParams.tickInterval,
    coeff: sk.baseCoeff * extendPenalty,
    inRunAmp,
    centerBonusPct: zone ? 1.00 : 0,
    freezeDuration: eye ? 2.5 : sk.baseParams.freezeDuration,
    slowFactor: perks.slowBonusPct ? 0.35 : 0.60,
    eyeOfStorm: eye,
    eyeBurstCoeff: 2.6,
    pullIntoBlizzard: iceCyclone,
    shatterPctHp: perks.shatterPctHp || 0,
    hitsAir: true,
    evolved: eye || iceCyclone,
  });

  addEffect(state, {
    kind: 'freeze_nova',
    x: target.x,
    y: target.y,
    radius,
    timer: 0.4,
    maxTimer: 0.4,
    damageType: 'ice',
  });

  emit(state, 'skill_cast', {
    skillId: 'ice_storm',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx: target.x,
    ty: target.y,
    evolved: eye || iceCyclone,
  });
  return true;
}

function castIceStorm(state) {
  const fired = dropSingleIceStorm(state);
  if (!fired) return false;
  const extra = rank(state, 'ice_chain');
  for (let i = 1; i <= extra; i += 1) {
    queueDelayedCast(state, 'ice_storm', i * 0.45);
  }
  return true;
}

// =============================================================================
// 10. ARC ELECTRON ('arc_electron')
// =============================================================================
function fireArcChain(state, startTarget, params, isSecondary = false) {
  const meta = ensureMetaStats(state);
  const visited = new Set();
  const points = [{ x: isSecondary ? startTarget.x : ARENA.heroX, y: isSecondary ? startTarget.y : ARENA.heroY }];
  let current = startTarget;
  const maxBounces = isSecondary ? 3 : params.bounces;

  for (let hop = 0; hop <= maxBounces && current; hop += 1) {
    visited.add(current.id);
    const prevPt = points[points.length - 1];
    points.push({ x: current.x, y: current.y });

    const hopCoeff = params.coeff * (1 + hop * params.bounceRampPct) * (isSecondary ? 0.65 : 1.0);
    const dealt = damageEnemy(state, current, hopCoeff, {
      usePipeline: true,
      coeff: hopCoeff,
      inRunAmp: params.inRunAmp,
      damageType: 'electric',
      isBallistic: false,
      hitsAir: true,
      skillId: 'arc_electron',
    });

    if (dealt > 0 && isLivingEnemy(current)) {
      applyStatus(state, current, {
        type: 'paralyze',
        duration: params.paralyzeDuration,
        skillId: 'arc_electron',
      });
    }

    // 跃迁电子路径麻痹 (Bracer Gem: damages & paralyzes enemies crossed by chain segment!)
    const pathAtk = Number(meta.specialGems?.arcPathParalyzeAtk) || 0;
    if (pathAtk > 0) {
      const dx = current.x - prevPt.x;
      const dy = current.y - prevPt.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq > 16) {
        for (const bystander of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(bystander, true) || bystander.id === current.id) continue;
          const t = clamp(((bystander.x - prevPt.x) * dx + (bystander.y - prevPt.y) * dy) / lenSq, 0, 1);
          const px = prevPt.x + dx * t;
          const py = prevPt.y + dy * t;
          if (Math.hypot(bystander.x - px, bystander.y - py) <= (bystander.radius || 12) + 12) {
            const pDealt = damageEnemy(state, bystander, pathAtk, {
              usePipeline: true,
              coeff: pathAtk,
              inRunAmp: 0,
              damageType: 'electric',
              isBallistic: false,
              hitsAir: true,
              skillId: 'arc_electron',
            });
            if (pDealt > 0 && isLivingEnemy(bystander)) {
              applyStatus(state, bystander, { type: 'paralyze', duration: 0.5, skillId: 'arc_electron' });
            }
          }
        }
      }
    }

    // 电离爆炸 (Ion Explosion AoE per bounce)
    if (params.ionBlast) {
      addEffect(state, {
        kind: 'explosion',
        x: current.x,
        y: current.y,
        radius: 38,
        timer: 0.22,
        maxTimer: 0.22,
        damageType: 'electric',
      });
      for (const near of [...(state.enemies || [])]) {
        if (!isTargetableEnemy(near, true) || near.id === current.id) continue;
        if (Math.hypot(near.x - current.x, near.y - current.y) <= 38 + (near.radius || 12)) {
          damageEnemy(state, near, hopCoeff * 0.55, {
            usePipeline: true,
            coeff: hopCoeff * 0.55,
            inRunAmp: params.inRunAmp,
            damageType: 'electric',
            isBallistic: false,
            hitsAir: true,
            skillId: 'arc_electron',
          });
        }
      }
      // Tier-3 自发电子 (Spontaneous Electron: ion blasts spark secondary chain lightning!)
      if (params.spontaneous && !isSecondary && hop === 0) {
        const sparkTarget = selectTarget(state, { x: current.x, y: current.y }, 110, 'foremost', {
          hitsAir: true,
          ignore: visited,
        });
        if (sparkTarget) fireArcChain(state, sparkTarget, params, true);
      }
    }

    // Find next unvisited bounce target within bounceRange
    let next = null;
    let bestDist = Infinity;
    for (const cand of state.enemies || []) {
      if (!isTargetableEnemy(cand, true) || visited.has(cand.id)) continue;
      const d = Math.hypot(cand.x - current.x, cand.y - current.y);
      if (d <= params.bounceRange && d < bestDist) {
        bestDist = d;
        next = cand;
      }
    }
    current = next;
  }

  addEffect(state, {
    kind: 'arc_chain',
    x: points[0].x,
    y: points[0].y,
    tx: points[points.length - 1].x,
    ty: points[points.length - 1].y,
    points,
    timer: 0.30,
    maxTimer: 0.30,
    damageType: 'electric',
  });
}

function castArcElectron(state) {
  const sk = SKILLS.arc_electron;
  const perks = perksOf(state, 'arc_electron');
  const compoundRank = rank(state, 'arc_compound');
  const highVoltRank = rank(state, 'arc_high_volt');
  const ionBlast = rank(state, 'arc_ion_blast') > 0;
  const perpetual = rank(state, 'arc_perpetual') > 0;
  const spontaneous = rank(state, 'arc_spontaneous') > 0;
  const elecCombo = rank(state, 'combo_elec_cdr') > 0;

  const initialTargets = sk.baseParams.initialTargets + compoundRank;
  const bounces =
    sk.baseParams.bounces
    + 2 * rank(state, 'arc_bounce_plus')
    + (perpetual ? 8 : 0)
    + (perks.bouncesAdd || 0);
  const paralyzeDuration =
    sk.baseParams.paralyzeDuration
    + 1.0 * highVoltRank
    + (perks.paralyzeAdd || 0);
  const inRunAmp =
    0.30 * highVoltRank
    - 0.20 * compoundRank
    + (perpetual ? 0.50 : 0)
    + (spontaneous ? 0.90 : 0)
    + (elecCombo ? 0.20 : 0)
    + skillOverclockAmp(state);

  const picked = [];
  const ignore = new Set();
  for (let i = 0; i < initialTargets; i += 1) {
    const t = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 680, 'foremost', { hitsAir: true, ignore });
    if (!t) break;
    picked.push(t);
    ignore.add(t.id);
  }
  if (picked.length === 0) return false;

  const params = {
    coeff: sk.baseCoeff,
    inRunAmp,
    bounces,
    bounceRange: sk.baseParams.bounceRange,
    paralyzeDuration,
    ionBlast,
    spontaneous,
    bounceRampPct: perks.bounceRampPct || 0,
  };

  for (const t of picked) {
    fireArcChain(state, t, params, false);
  }

  emit(state, 'skill_cast', {
    skillId: 'arc_electron',
    x: ARENA.heroX,
    y: ARENA.heroY,
    tx: picked[0].x,
    ty: picked[0].y,
    evolved: perpetual || spontaneous,
  });
  return true;
}

// =============================================================================
// 11. COMPRESSED AIR BLADE ('air_blade')
// =============================================================================
function launchSingleAirBlade(state, originX, originY, target, isFromDrone = false) {
  const sk = SKILLS.air_blade;
  const perks = perksOf(state, 'air_blade');
  const waveRank = rank(state, 'blade_wave');
  const storm = rank(state, 'blade_storm') > 0;
  const cryoWave = rank(state, 'blade_cryo_wave') > 0;
  const cycloneBlade = rank(state, 'combo_cyclone_blade') > 0;

  const width = Math.round(sk.baseParams.width * (1 + 0.50 * waveRank + (perks.widthBonusPct || 0)));
  const knockback = Math.round(sk.baseParams.knockback * (1 + 0.50 * waveRank));
  const inRunAmp =
    0.60 * rank(state, 'blade_dmg')
    + (storm ? 0.60 : 0)
    + (cryoWave ? 0.50 : 0)
    + skillOverclockAmp(state);

  const tx = target ? target.x : originX;
  const ty = target ? target.y : 40;
  const angle = Math.atan2(ty - originY, tx - originX);
  const speed = sk.baseParams.speed;

  addProjectile(state, {
    kind: 'air_blade',
    owner: 'player',
    skillId: isFromDrone ? 'drone' : 'air_blade',
    x: originX,
    y: originY,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: Math.round(width * 0.45),
    width,
    angle,
    damageType: 'wind',
    element: cryoWave ? 'ice' : 'wind',
    isBallistic: false,
    hitsAir: true,
    visualScale: width / sk.baseParams.width,
    pierceLeft: 999,
    bouncesLeft: 0,
    evolved: storm || cryoWave || cycloneBlade,
    coeff: sk.baseCoeff * (isFromDrone ? 0.70 : 1.0),
    inRunAmp,
    knockback,
    slowFactor: rank(state, 'blade_slow') > 0 ? 0.55 : 0,
    slowDuration: rank(state, 'blade_slow') > 0 ? 2.5 : 0,
    freezeDuration: cryoWave ? 1.0 : 0,
    spawnMiniCyclone: cycloneBlade,
    twinMiniCyclone: Boolean(perks.twinMiniCyclone),
    miniSpawned: 0,
    life: 2.0,
  });

  if (!isFromDrone) {
    emit(state, 'skill_cast', {
      skillId: 'air_blade',
      x: originX,
      y: originY,
      tx,
      ty,
      evolved: storm || cryoWave || cycloneBlade,
    });
  }
}

function castAirBlade(state) {
  const target = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 680, 'foremost', { hitsAir: true });
  if (!target) return false;
  launchSingleAirBlade(state, ARENA.heroX, ARENA.heroY - 10, target, false);
  const extra = rank(state, 'blade_multi') + (rank(state, 'blade_storm') > 0 ? 3 : 0);
  for (let i = 1; i <= extra; i += 1) {
    queueDelayedCast(state, 'air_blade', i * 0.16);
  }
  return true;
}

function onAirBladeHit(state, proj, enemy, hx, hy) {
  if (freezeChargingBerserker(state, enemy, 'air_blade', proj.freezeDuration)) return;
  const dealt = damageEnemy(state, enemy, proj.coeff, {
    usePipeline: true,
    coeff: proj.coeff,
    inRunAmp: proj.inRunAmp || 0,
    damageType: 'wind',
    isBallistic: false,
    hitsAir: true,
    skillId: proj.skillId || 'air_blade',
  });

  if (dealt > 0 && isLivingEnemy(enemy)) {
    applyKnockback(enemy, proj.knockback || 26);
    if ((proj.slowFactor || 0) > 0) {
      applyStatus(state, enemy, { type: 'slow', factor: proj.slowFactor, duration: proj.slowDuration, skillId: 'air_blade' });
    }
    if ((proj.freezeDuration || 0) > 0) {
      applyStatus(state, enemy, { type: 'freeze', duration: proj.freezeDuration, skillId: 'air_blade' });
    }
    if (proj.spawnMiniCyclone && (proj.miniSpawned || 0) < (proj.twinMiniCyclone ? 2 : 1)) {
      proj.miniSpawned = (proj.miniSpawned || 0) + 1;
      spawnCycloneHazard(state, hx, hy, { isMini: true, duration: 2.0 });
    }
  }
}

// =============================================================================
// 12. CARPET AIRSTRIKE ('airstrike')
// =============================================================================
function callAirstrikePass(state) {
  const sk = SKILLS.airstrike;
  const perks = perksOf(state, 'airstrike');
  const nuke = rank(state, 'combo_tactical_nuke') > 0;
  const target = pickDensestCluster(state, 80, true);
  if (!target) return false;

  const bombs = nuke ? 1 : (sk.baseParams.bombs + (perks.bombsAdd || 0));
  const radius = Math.round(
    sk.baseParams.radius * (1 + 0.25 * rank(state, 'airstrike_stun') + (nuke ? 0.75 : 0))
  );
  const stunDuration = sk.baseParams.stunDuration + 1.0 * rank(state, 'airstrike_stun');
  const inRunAmp =
    0.60 * rank(state, 'airstrike_dmg')
    + (nuke ? 1.80 : 0)
    + skillOverclockAmp(state);

  for (let i = 0; i < bombs; i += 1) {
    const ox = nuke ? 0 : (i - (bombs - 1) / 2) * 34 + (random(state) - 0.5) * 16;
    const oy = nuke ? 0 : (random(state) - 0.5) * 44;
    const bx = clamp(target.x + ox, 32, ARENA.width - 32);
    const by = clamp(target.y + oy, 54, ARENA.fenceY - 30);
    const delay = sk.baseParams.delay + i * 0.14;

    addHazard(state, {
      kind: 'airstrike_marker',
      skillId: 'airstrike',
      x: bx,
      y: by,
      radius,
      timer: delay,
      maxTimer: delay,
      coeff: sk.baseCoeff,
      inRunAmp,
      centerBonusPct: rank(state, 'airstrike_precision') > 0 ? 1.50 : 0,
      stunDuration,
      tacticalNuke: nuke,
      falloutPctHpPerSec: perks.falloutPctHpPerSec || 0,
      hitsAir: true,
      evolved: nuke,
    });
  }

  // Steel Deluge combo: bombing pass also dispatches a bonus Armored Car!
  if (rank(state, 'combo_steel_deluge') > 0) {
    dispatchSingleArmoredCar(state, 0);
  }

  emit(state, 'skill_cast', {
    skillId: 'airstrike',
    x: ARENA.heroX,
    y: 0,
    tx: target.x,
    ty: target.y,
    evolved: nuke,
  });
  return true;
}

function castAirstrike(state) {
  const fired = callAirstrikePass(state);
  if (!fired) return false;
  const extra = rank(state, 'airstrike_repeat');
  for (let i = 1; i <= extra; i += 1) {
    queueDelayedCast(state, 'airstrike', i * 0.75);
  }
  return true;
}

// =============================================================================
// 13. DRONE STRIKE ('drone')
// =============================================================================
function castDroneStrike(state) {
  const hasAny = (state.enemies || []).some((e) => isTargetableEnemy(e, true));
  if (!hasAny) return false;

  const sk = SKILLS.drone;
  const perks = perksOf(state, 'drone');
  const flameDrone = rank(state, 'combo_flame_drone') > 0;
  const bladeDrone = rank(state, 'combo_drone_blade') > 0;

  const count = sk.baseParams.count + rank(state, 'drone_count') + (perks.countAdd || 0);
  const duration = sk.baseParams.duration + 2.5 * rank(state, 'drone_duration');
  const speed = sk.baseParams.speed * (1 + (perks.speedBonusPct || 0));
  const vulnBonus = sk.baseParams.vulnBonus + (perks.vulnBonusAdd || 0);
  const inRunAmp =
    0.60 * rank(state, 'drone_dmg')
    + (flameDrone ? 0.50 : 0)
    + (bladeDrone ? 0.40 : 0)
    + skillOverclockAmp(state);

  for (let i = 0; i < count; i += 1) {
    const startX = clamp(70 + ((ARENA.width - 140) * (i + 0.5)) / count, 36, ARENA.width - 36);
    addHazard(state, {
      kind: 'drone',
      skillId: 'drone',
      x: startX,
      y: ARENA.fenceY - 26,
      vx: (i % 2 === 0 ? 1 : -1) * speed * 0.55,
      vy: -speed * 0.8,
      radius: 26,
      timer: duration,
      maxTimer: duration,
      hitTimer: 0,
      hitInterval: 0.70,
      bladeTimer: 0.8,
      bladeInterval: 1.2,
      speed,
      coeff: sk.baseCoeff * 0.60,
      inRunAmp,
      vulnBonus,
      vulnDuration: sk.baseParams.vulnDuration,
      slowFactor: rank(state, 'drone_slow') > 0 ? 0.60 : 0,
      slowDuration: rank(state, 'drone_slow') > 0 ? 2.0 : 0,
      flameDrone,
      bladeDrone,
      bossMicroSalvo: Boolean(perks.bossMicroSalvo),
      hitsAir: true,
      evolved: flameDrone || bladeDrone,
    });
  }

  emit(state, 'skill_cast', {
    skillId: 'drone',
    x: ARENA.heroX,
    y: ARENA.fenceY - 18,
    tx: ARENA.heroX,
    ty: ARENA.fenceY * 0.4,
    evolved: flameDrone || bladeDrone,
  });
  return true;
}

// =============================================================================
// Skill Dispatcher Table
// =============================================================================
const SKILL_CASTERS = Object.freeze({
  thermobaric: castThermobaric,
  dry_ice: castDryIce,
  electro_pierce: castElectroPierce,
  armored_car: castArmoredCar,
  high_energy_ray: castHighEnergyRay,
  guided_laser: castGuidedLaser,
  cyclone: castCyclone,
  fuel_bomb: castFuelBomb,
  ice_storm: castIceStorm,
  arc_electron: castArcElectron,
  air_blade: castAirBlade,
  airstrike: castAirstrike,
  drone: castDroneStrike,
});

function executeDelayedCast(state, item) {
  switch (item.skillId) {
    case 'thermobaric': {
      const t = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 680, 'foremost', { hitsAir: true });
      if (t) launchThermobaricShell(state, t);
      break;
    }
    case 'dry_ice': {
      const t = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 680, 'foremost', { hitsAir: true });
      if (t) launchDryIceVolley(state, t);
      break;
    }
    case 'armored_car':
      dispatchSingleArmoredCar(state, item.laneOffsetX || 0);
      break;
    case 'fuel_bomb':
      lobSingleFuelBomb(state);
      break;
    case 'ice_storm':
      dropSingleIceStorm(state);
      break;
    case 'air_blade': {
      const t = selectTarget(state, { x: ARENA.heroX, y: ARENA.heroY }, 680, 'foremost', { hitsAir: true });
      if (t) launchSingleAirBlade(state, ARENA.heroX, ARENA.heroY - 10, t, false);
      break;
    }
    case 'airstrike':
      callAirstrikePass(state);
      break;
    default:
      break;
  }
}

// =============================================================================
// 10 BASTION DEFENSE LINE SKILLS (城墙技能)
// =============================================================================
function hasWallSkill(state, id) {
  const list = state?.metaStats?.wallSkills;
  return Array.isArray(list) && list.includes(id);
}

function getWallCd(state, id) {
  return Number(state?.fence?.skillCooldowns?.[id]) || 0;
}

function setWallCd(state, id, sec) {
  if (!state.fence) return;
  if (!state.fence.skillCooldowns || typeof state.fence.skillCooldowns !== 'object') {
    state.fence.skillCooldowns = {};
  }
  state.fence.skillCooldowns[id] = Math.max(0, sec);
}

function onWallDamagedByEnemy(state, attacker, ctx) {
  const { isMelee, hitX } = ctx || {};
  const baseAtk = ensureMetaStats(state).baseAtk || 40;

  // 1. Emergency Shockwave (Lv.1, 60s CD): 150% ATK + 110px knockback to ground mobs near wall!
  if (hasWallSkill(state, 'shockwave') && getWallCd(state, 'shockwave') <= 0) {
    const spec = WALL_SKILL_MAP.shockwave;
    setWallCd(state, 'shockwave', spec.cooldown);
    emit(state, 'wall_skill', { wallSkillId: 'shockwave', x: ARENA.heroX, y: ARENA.fenceY });
    addEffect(state, {
      kind: 'shockwave',
      x: ARENA.heroX,
      y: ARENA.fenceY,
      radius: 170,
      timer: 0.42,
      maxTimer: 0.42,
      damageType: 'physical',
    });
    for (const enemy of [...(state.enemies || [])]) {
      if (!isLivingEnemy(enemy) || enemy.burrowed || enemy.layer === 'air') continue;
      if (enemy.y >= ARENA.fenceY - 165) {
        damageEnemy(state, enemy, spec.atkMult, {
          usePipeline: true,
          coeff: spec.atkMult,
          skillMetaMult: 1,
          damageType: 'physical',
          hitsAir: false,
          skillId: 'wall',
          tags: ['heavy'],
        });
        applyKnockback(enemy, spec.knockback);
      }
    }
  }

  // 2. Fire Moat (Lv.5, 45s CD): 5s blazing moat directly in front of wall!
  if (hasWallSkill(state, 'fire_moat') && getWallCd(state, 'fire_moat') <= 0) {
    const spec = WALL_SKILL_MAP.fire_moat;
    setWallCd(state, 'fire_moat', spec.cooldown);
    emit(state, 'wall_skill', { wallSkillId: 'fire_moat', x: ARENA.heroX, y: ARENA.fenceY - 22 });
    addHazard(state, {
      kind: 'wall_fire_moat',
      skillId: 'wall',
      x: ARENA.heroX,
      y: ARENA.fenceY - 22,
      width: ARENA.width - 24,
      height: 44,
      radius: 170,
      timer: spec.duration,
      maxTimer: spec.duration,
      tickTimer: 0.5,
      tickInterval: 0.5,
      coeff: spec.atkMult,
      hitsAir: false,
      evolved: false,
    });
  }

  // 3. High-Voltage Electric Fence (Lv.35, retaliate on melee): 120% ATK Electric + 0.8s Paralyze!
  if (isMelee && attacker && isLivingEnemy(attacker) && hasWallSkill(state, 'electric_fence')) {
    const spec = WALL_SKILL_MAP.electric_fence;
    emit(state, 'wall_skill', { wallSkillId: 'electric_fence', x: hitX, y: ARENA.fenceY - 6 });
    const dealt = damageEnemy(state, attacker, spec.atkMult, {
      usePipeline: true,
      coeff: spec.atkMult,
      skillMetaMult: 1,
      damageType: 'electric',
      hitsAir: true,
      skillId: 'wall',
    });
    if (dealt > 0 && isLivingEnemy(attacker)) {
      applyStatus(state, attacker, {
        type: 'paralyze',
        duration: spec.paralyzeSec,
        skillId: 'wall',
      });
    }
    addHazard(state, {
      kind: 'electric_fence',
      skillId: 'wall',
      x: hitX,
      y: ARENA.fenceY - 4,
      width: 96,
      height: 16,
      radius: 48,
      timer: 0.35,
      maxTimer: 0.35,
      visualOnly: true,
    });
  }

  // 4. Warp Counter (Lv.50, retaliate on melee): 10% chance to warp non-Boss attacker back to spawn!
  if (isMelee && attacker && isLivingEnemy(attacker) && !attacker.isBoss && hasWallSkill(state, 'warp_counter')) {
    const spec = WALL_SKILL_MAP.warp_counter;
    if (random(state) < spec.chance) {
      emit(state, 'wall_skill', { wallSkillId: 'warp_counter', x: hitX, y: ARENA.fenceY - 8 });
      teleportEnemyToSpawn(state, attacker);
    }
  }

  void baseAtk;
}

function onWaveClearedWallHeal(state) {
  if (!hasWallSkill(state, 'repair_drone') || !state.fence || state.fence.hp <= 0) return;
  const spec = WALL_SKILL_MAP.repair_drone;
  const healAmt = Math.round(state.fence.maxHp * spec.healPct);
  if (healAmt > 0) {
    healWall(state, healAmt, 'repair_drone');
    emit(state, 'wall_skill', { wallSkillId: 'repair_drone', x: ARENA.heroX, y: ARENA.fenceY - 12 });
    addHazard(state, {
      kind: 'repair_drone',
      skillId: 'wall',
      x: ARENA.heroX,
      y: ARENA.fenceY - 16,
      radius: 20,
      timer: 1.4,
      maxTimer: 1.4,
      visualOnly: true,
    });
  }
}

function updatePeriodicWallSkills(state, dt) {
  if (!state.fence) return;
  if (!state.fence.skillCooldowns || typeof state.fence.skillCooldowns !== 'object') {
    state.fence.skillCooldowns = {};
  }
  for (const key of Object.keys(state.fence.skillCooldowns)) {
    if (state.fence.skillCooldowns[key] > 0) {
      state.fence.skillCooldowns[key] = Math.max(0, state.fence.skillCooldowns[key] - dt);
    }
  }

  // Frag Mines (Lv.9, 30s CD): plant 3 proximity mines ahead of wall
  if (hasWallSkill(state, 'frag_mines') && getWallCd(state, 'frag_mines') <= 0) {
    let existingMines = 0;
    if (state.hazards) { for (let _mi = 0; _mi < state.hazards.length; _mi += 1) { if (state.hazards[_mi] && state.hazards[_mi].kind === 'frag_mine') existingMines += 1; } }
    if (existingMines < 3) {
      const spec = WALL_SKILL_MAP.frag_mines;
      setWallCd(state, 'frag_mines', spec.cooldown);
      emit(state, 'wall_skill', { wallSkillId: 'frag_mines', x: ARENA.heroX, y: ARENA.fenceY - 42 });
      const spots = [90, 180, 270];
      for (const mx of spots) {
        addHazard(state, {
          kind: 'frag_mine',
          skillId: 'wall',
          x: mx,
          y: ARENA.fenceY - 42,
          radius: spec.radius,
          triggerRadius: 24,
          timer: 45,
          maxTimer: 45,
          coeff: spec.atkMult,
          hitsAir: false,
        });
      }
    }
  }

  // Interceptor Missile (Lv.13, 15s CD): 2 homing missiles targeting ranged / air threats
  if (hasWallSkill(state, 'interceptor_missile') && getWallCd(state, 'interceptor_missile') <= 0) {
    const target = selectTarget(state, { x: ARENA.heroX, y: ARENA.fenceY }, 680, 'ranged_or_air', { hitsAir: true });
    if (target) {
      const spec = WALL_SKILL_MAP.interceptor_missile;
      setWallCd(state, 'interceptor_missile', spec.cooldown);
      emit(state, 'wall_skill', { wallSkillId: 'interceptor_missile', x: ARENA.heroX, y: ARENA.fenceY });
      for (let i = 0; i < spec.count; i += 1) {
        const sx = ARENA.heroX + (i === 0 ? -42 : 42);
        const angle = Math.atan2(target.y - ARENA.fenceY, target.x - sx);
        addProjectile(state, {
          kind: 'interceptor_missile',
          owner: 'player',
          skillId: 'wall',
          x: sx,
          y: ARENA.fenceY - 6,
          vx: Math.cos(angle) * 360,
          vy: Math.sin(angle) * 360,
          radius: 6,
          angle,
          damageType: 'physical',
          element: 'physical',
          isBallistic: false,
          hitsAir: true,
          homing: true,
          pierceLeft: 0,
          coeff: spec.atkMult,
          life: 3.0,
        });
      }
    }
  }
}

// =============================================================================
// Hazard Updates (All persistent zones, vehicles, beams, cyclones, drones, mines)
// =============================================================================
function updateHazards(state, dt) {
  if (!Array.isArray(state.hazards) || state.hazards.length === 0) return;
  const meta = ensureMetaStats(state);
  const list = [...state.hazards];

  for (const h of list) {
    if (!h || h.timer <= 0) continue;
    h.timer -= dt;
    if (h.visualOnly) continue;

    // 1. Armored Car / Heavy Tank / Scorched Train (GROUND ONLY!)
    if (h.kind === 'armored_car' || h.kind === 'heavy_tank' || h.kind === 'scorched_train') {
      h.y += (h.vy || -245) * dt;
      const halfW = (h.width || 46) * 0.5;
      const halfH = (h.height || 48) * 0.5;

      for (const enemy of [...(state.enemies || [])]) {
        if (!isLivingEnemy(enemy) || enemy.burrowed) continue;
        if (Math.abs(enemy.x - h.x) > halfW + (enemy.radius || 12)) continue;
        if (Math.abs(enemy.y - h.y) > halfH + (enemy.radius || 12)) continue;

        if (enemy.layer === 'air') {
          if (!h.immuneIds.includes(enemy.id)) {
            h.immuneIds.push(enemy.id);
            emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'immune' });
          }
          continue;
        }
        if (h.hitIds.includes(enemy.id)) continue;
        h.hitIds.push(enemy.id);

        const frozenBoost = isFrozen(enemy) && (h.frozenDmgMult || 1) > 1 ? h.frozenDmgMult : 1.0;
        const dealt = damageEnemy(state, enemy, h.coeff * frozenBoost, {
          usePipeline: true,
          coeff: h.coeff * frozenBoost,
          inRunAmp: h.inRunAmp || 0,
          damageType: 'physical',
          isBallistic: false,
          hitsAir: false,
          skillId: 'armored_car',
          tags: ['heavy'],
        });
        if (dealt > 0 && isLivingEnemy(enemy)) {
          applyKnockback(enemy, h.knockback || 38);
          if ((h.stunDuration || 0) > 0) {
            applyStatus(state, enemy, { type: 'stun', duration: h.stunDuration, skillId: 'armored_car' });
          }
          if ((h.slowFactor || 0) > 0) {
            applyStatus(state, enemy, { type: 'slow', factor: h.slowFactor, duration: h.slowDuration, skillId: 'armored_car' });
          }
        }
      }

      // Scorched Earth fire trail behind train
      if (h.fireTrail) {
        h.trailTimer = (h.trailTimer || 0) + dt;
        if (h.trailTimer >= 0.22 && h.y > 24 && h.y < ARENA.fenceY - 12) {
          h.trailTimer = 0;
          addHazard(state, {
            kind: 'fuel_fire',
            skillId: 'armored_car',
            x: h.x,
            y: h.y + 18,
            radius: Math.max(32, halfW),
            timer: 4.5,
            maxTimer: 4.5,
            tickTimer: 0,
            tickInterval: 0.5,
            coeff: 0.50,
            inRunAmp: h.inRunAmp || 0,
            truePctHpPerSec: 0.006,
            hitsAir: false,
            immuneIds: [],
            evolved: true,
          });
        }
      }

      if (h.y < -36 || h.timer <= 0) {
        if (h.endShockwave) {
          const swY = Math.max(24, h.y);
          const swRad = 75;
          addEffect(state, {
            kind: 'shockwave',
            x: h.x,
            y: swY,
            radius: swRad,
            timer: 0.35,
            maxTimer: 0.35,
            damageType: 'physical',
          });
          for (const enemy of [...(state.enemies || [])]) {
            if (!isTargetableEnemy(enemy, false)) continue;
            if (Math.hypot(enemy.x - h.x, enemy.y - swY) <= swRad + (enemy.radius || 12)) {
              const dealt = damageEnemy(state, enemy, (h.coeff || 1.35) * 0.85, {
                usePipeline: true,
                coeff: (h.coeff || 1.35) * 0.85,
                inRunAmp: h.inRunAmp || 0,
                damageType: 'physical',
                isBallistic: false,
                hitsAir: false,
                skillId: 'armored_car',
                tags: ['explosive', 'heavy'],
              });
              if (dealt > 0 && isLivingEnemy(enemy)) {
                applyKnockback(enemy, Math.round((h.knockback || 30) * 0.6));
              }
            }
          }
        }
        h.timer = 0;
      }
      continue;
    }

    // 2. Fuel Bomb Blazing Zone / Thermo Fire Zone / Wall Fire Moat
    if (h.kind === 'fuel_fire' || h.kind === 'thermo_fire' || h.kind === 'wall_fire_moat') {
      h.tickTimer = (h.tickTimer || 0) + dt;
      if (h.tickTimer >= (h.tickInterval || 0.5)) {
        h.tickTimer -= h.tickInterval || 0.5;
        const hitsAir = Boolean(h.hitsAir);
        for (const enemy of [...(state.enemies || [])]) {
          if (!isLivingEnemy(enemy) || enemy.burrowed) continue;
          const inZone = h.kind === 'wall_fire_moat'
            ? (enemy.y >= ARENA.fenceY - (h.height || 44) - (enemy.radius || 12))
            : (Math.hypot(enemy.x - h.x, enemy.y - h.y) <= (h.radius || 64) + (enemy.radius || 12));
          if (!inZone) continue;

          if (enemy.layer === 'air' && !hitsAir) {
            if (Array.isArray(h.immuneIds) && !h.immuneIds.includes(enemy.id)) {
              h.immuneIds.push(enemy.id);
              emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'immune' });
            }
            continue;
          }

          const dealt = damageEnemy(state, enemy, h.coeff, {
            usePipeline: true,
            coeff: h.coeff,
            inRunAmp: h.inRunAmp || 0,
            skillMetaMult: h.skillId === 'wall' ? 1 : undefined,
            damageType: 'fire',
            isBallistic: false,
            hitsAir,
            allowProcs: h.kind === 'thermo_fire', // Thermo Burn Zone gem explicitly triggers Teleport/Instakill!
            skillId: h.skillId || 'fuel_bomb',
          });
          if (dealt > 0 && isLivingEnemy(enemy)) {
            const burnDps = (meta.baseAtk || 40) * (h.coeff || 0.45) * (1 + (meta.elemDmg?.fire || 0));
            applyStatus(state, enemy, {
              type: 'burn',
              dps: burnDps,
              duration: 2.0,
              antiHealPct: h.antiHealPct || 0.75,
              isSulfur: Boolean(h.isSulfur),
              skillId: h.skillId || 'fuel_bomb',
            });
            if ((h.truePctHpPerSec || 0) > 0) {
              applyPercentDot(state, enemy, {
                sourceKey: `${h.skillId || 'fuel'}_pct`,
                damageType: 'fire',
                pctPerSec: h.truePctHpPerSec,
                duration: 2.0,
                skillId: h.skillId || 'fuel_bomb',
              });
            }
            if (h.kind === 'thermo_fire' && (meta.specialGems?.thermoPctBurn || 0) > 0) {
              applyPercentDot(state, enemy, {
                sourceKey: 'thermo_zone_pct',
                damageType: 'fire',
                pctPerSec: meta.specialGems.thermoPctBurn,
                duration: 2.0,
                skillId: 'thermobaric',
              });
            }
          }
        }
      }
      continue;
    }

    // 3. High-Energy Ray / High-Energy Light Wave / Sweeping Ray
    if (h.kind === 'high_energy_ray' || h.kind === 'high_energy_wave') {
      if (h.sweepArc) {
        h.x = clamp(h.x + (h.sweepDir || 1) * 180 * dt, 20, ARENA.width - 20);
        h.tx = h.x;
        if (h.x <= 22 || h.x >= ARENA.width - 22) h.sweepDir = -(h.sweepDir || 1);
      }
      h.tickTimer = (h.tickTimer || 0) + dt;
      if (h.tickTimer >= (h.tickInterval || 0.2)) {
        h.tickTimer -= h.tickInterval || 0.2;
        const halfW = (h.width || 24) * 0.5;
        for (const enemy of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(enemy, true)) continue;
          if (Math.abs(enemy.x - h.x) > halfW + (enemy.radius || 12)) continue;
          const extraBoss = (enemy.isElite || enemy.isBoss) ? (h.bossDmgBonus || 0) : 0;
          const dealt = damageEnemy(state, enemy, h.coeff, {
            usePipeline: true,
            coeff: h.coeff,
            inRunAmp: h.inRunAmp || 0,
            extraSituationalPct: extraBoss,
            damageType: 'energy',
            isBallistic: false,
            hitsAir: true,
            skillId: 'high_energy_ray',
          });
          if (dealt > 0 && isLivingEnemy(enemy) && h.cripple) {
            applyStatus(state, enemy, { type: 'slow', factor: 0.20, duration: 1.0, skillId: 'high_energy_ray' });
          }
        }
      }
      continue;
    }

    // 4. Guided Laser (orbital lock-on continuous beam)
    if (h.kind === 'guided_laser') {
      let target = (state.enemies || []).find((e) => e && e.id === h.targetId && isTargetableEnemy(e, true)) || null;
      if (!target && h.retargetOnKill) {
        target = selectTarget(state, { x: h.tx, y: h.ty }, 400, 'priority', { hitsAir: true });
        if (target) h.targetId = target.id;
      }
      if (target) {
        h.x = target.x;
        h.tx = target.x;
        h.ty = target.y;
      }

      h.tickTimer = (h.tickTimer || 0) + dt;
      if (h.tickTimer >= (h.tickInterval || 0.25)) {
        h.tickTimer -= h.tickInterval || 0.25;
        if (target && isLivingEnemy(target)) {
          const dealt = damageEnemy(state, target, h.coeff, {
            usePipeline: true,
            coeff: h.coeff,
            inRunAmp: (h.inRunAmp || 0) + (h.mainTargetBonusPct || 0),
            damageType: 'energy',
            isBallistic: false,
            hitsAir: true,
            skillId: 'guided_laser',
          });

          // Focus Lv.26 %HP burn + 激百 (Laser True %HP on frostbitten targets!)
          if (dealt > 0 && isLivingEnemy(target)) {
            if ((h.focusPctHpPerSec || 0) > 0) {
              applyPercentDot(state, target, {
                sourceKey: 'laser_lv26',
                damageType: 'energy',
                pctPerSec: h.focusPctHpPerSec,
                duration: 1.0,
                skillId: 'guided_laser',
              });
            }
            if ((meta.specialGems?.laserPctBurn || 0) > 0 && isFrostbitten(target)) {
              applyPercentDot(state, target, {
                sourceKey: 'laser_pct',
                damageType: 'energy',
                pctPerSec: meta.specialGems.laserPctBurn,
                duration: 1.5,
                skillId: 'guided_laser',
              });
            }
          }

          // Tracking Refraction sub-beams
          if ((h.subBeams || 0) > 0) {
            const subs = (state.enemies || [])
              .filter((e) => e.id !== target.id && isTargetableEnemy(e, true) && Math.hypot(e.x - target.x, e.y - target.y) <= 135)
              .slice(0, h.subBeams);
            for (const sub of subs) {
              damageEnemy(state, sub, h.coeff * (h.subBeamRatio || 0.55), {
                usePipeline: true,
                coeff: h.coeff * (h.subBeamRatio || 0.55),
                inRunAmp: h.inRunAmp || 0,
                damageType: 'energy',
                isBallistic: false,
                hitsAir: true,
                skillId: 'guided_laser',
              });
              addEffect(state, {
                kind: 'arc_chain',
                x: target.x,
                y: target.y,
                tx: sub.x,
                ty: sub.y,
                points: [{ x: target.x, y: target.y }, { x: sub.x, y: sub.y }],
                timer: 0.16,
                maxTimer: 0.16,
                damageType: 'energy',
              });
            }
          }

          // Guided Electro combo: 35% chance per tick to drop sky-bolt!
          if (h.guidedElectro && random(state) < 0.35 && isLivingEnemy(target)) {
            damageEnemy(state, target, 0.65, {
              usePipeline: true,
              coeff: 0.65,
              inRunAmp: h.inRunAmp || 0,
              damageType: 'electric',
              isBallistic: false,
              hitsAir: true,
              skillId: 'guided_laser',
            });
            applyStatus(state, target, { type: 'paralyze', duration: 0.6, skillId: 'guided_laser' });
            addEffect(state, {
              kind: 'electro_bolt',
              x: target.x,
              y: 0,
              tx: target.x,
              ty: target.y,
              radius: 20,
              timer: 0.2,
              maxTimer: 0.2,
              damageType: 'electric',
            });
          }

          if (!isLivingEnemy(target) && !h.retargetOnKill) {
            h.timer = 0;
          }
        } else if (!h.retargetOnKill) {
          h.timer = 0;
        }
      }

      // Focus Detonation on beam finish or kill
      if (h.timer <= 0 && h.focusExplode) {
        const rad = h.explodeRadius || 56;
        addEffect(state, {
          kind: 'mega_explosion',
          x: h.tx,
          y: h.ty,
          radius: rad,
          timer: 0.42,
          maxTimer: 0.42,
          damageType: 'energy',
        });
        for (const enemy of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(enemy, true)) continue;
          if (Math.hypot(enemy.x - h.tx, enemy.y - h.ty) <= rad + (enemy.radius || 12)) {
            damageEnemy(state, enemy, h.explodeCoeff || 2.2, {
              usePipeline: true,
              coeff: h.explodeCoeff || 2.2,
              inRunAmp: h.inRunAmp || 0,
              damageType: 'energy',
              isBallistic: false,
              hitsAir: true,
              skillId: 'guided_laser',
            });
          }
        }
      }
      continue;
    }

    // 5. Cyclone / Fire Cyclone / Frost Cyclone
    if (h.kind === 'cyclone' || h.kind === 'fire_cyclone' || h.kind === 'frost_cyclone') {
      // Gently steer toward nearest enemy cluster
      const lure = selectTarget(state, { x: h.x, y: h.y }, 220, 'foremost', { hitsAir: true });
      if (lure) {
        const dx = lure.x - h.x;
        const dy = lure.y - h.y;
        const d = Math.hypot(dx, dy);
        if (d > 8) {
          h.vx = (dx / d) * (h.moveSpeed || 44);
          h.vy = (dy / d) * (h.moveSpeed || 44);
        }
      }
      h.x = clamp(h.x + (h.vx || 0) * dt, 34, ARENA.width - 34);
      h.y = clamp(h.y + (h.vy || 0) * dt, 48, ARENA.fenceY - 34);

      const radius = h.radius || 52;
      // Continuous vortex pull
      for (const enemy of state.enemies || []) {
        if (!isTargetableEnemy(enemy, true)) continue;
        if (Math.hypot(enemy.x - h.x, enemy.y - h.y) <= radius * 1.25 + (enemy.radius || 12)) {
          pullEnemyToward(enemy, h.x, h.y, h.pullStrength || 68, dt);
          // Fire Tornado ignition when touching a burning enemy!
          if (h.canFireTornado && !h.isFireTornado && isBurning(enemy)) {
            h.isFireTornado = true;
            h.kind = 'fire_cyclone';
            h.radius = Math.round((h.baseRadius || radius) * 1.50);
            h.inRunAmp = (h.inRunAmp || 0) + 0.80;
            emit(state, 'fire_tornado', { x: h.x, y: h.y, radius: h.radius });
          }
        }
      }

      h.tickTimer = (h.tickTimer || 0) + dt;
      if (h.tickTimer >= (h.tickInterval || 0.35)) {
        h.tickTimer -= h.tickInterval || 0.35;
        const dmgType = h.isFireTornado ? 'fire' : 'wind';
        for (const enemy of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(enemy, true)) continue;
          if (Math.hypot(enemy.x - h.x, enemy.y - h.y) > h.radius + (enemy.radius || 12)) continue;
          if (h.frostCyclone && freezeChargingBerserker(state, enemy, 'cyclone', .8, .25)) continue;
          const dealt = damageEnemy(state, enemy, h.coeff, {
            usePipeline: true,
            coeff: h.coeff,
            inRunAmp: h.inRunAmp || 0,
            damageType: dmgType,
            isBallistic: false,
            hitsAir: true,
            skillId: 'cyclone',
          });
          if (dealt > 0 && isLivingEnemy(enemy)) {
            // 风百 (Cyclone True %HP Burn Gem: 1%/2%/4% Max-HP/s over 3s)
            if ((meta.specialGems?.windPctBurn || 0) > 0) {
              applyPercentDot(state, enemy, {
                sourceKey: 'wind_pct',
                damageType: 'wind',
                pctPerSec: meta.specialGems.windPctBurn,
                duration: 3.0,
                skillId: 'cyclone',
              });
            }
            if (h.isFireTornado) {
              const burnDps = (meta.baseAtk || 40) * 0.45 * (1 + (meta.elemDmg?.fire || 0));
              applyStatus(state, enemy, { type: 'burn', dps: burnDps, duration: 3.0, skillId: 'cyclone' });
            }
            if (h.frostCyclone && random(state) < 0.25) {
              applyStatus(state, enemy, { type: 'freeze', duration: 0.8, skillId: 'cyclone' });
            }
            if (h.thunderCyclone && random(state) < 0.30) {
              applyStatus(state, enemy, { type: 'paralyze', duration: 0.6, skillId: 'cyclone' });
            }
          }
        }
      }

      // Lv.31 Cataclysm Vortex 1% Max-HP shred every 2s
      if ((h.vortexPctHpEvery2s || 0) > 0) {
        h.pctTickTimer = (h.pctTickTimer || 0) + dt;
        if (h.pctTickTimer >= 2.0) {
          h.pctTickTimer -= 2.0;
          for (const enemy of [...(state.enemies || [])]) {
            if (!isTargetableEnemy(enemy, true)) continue;
            if (Math.hypot(enemy.x - h.x, enemy.y - h.y) <= h.radius + (enemy.radius || 12)) {
              damageEnemy(state, enemy, enemy.maxHp * h.vortexPctHpEvery2s, {
                damageType: 'wind',
                skillId: 'cyclone',
                trueDamage: true,
                isPercentHp: true,
                noCrit: true,
                hitsAir: true,
              });
            }
          }
        }
      }
      continue;
    }

    // 6. Ice Storm / Eye of the Storm / Ice Cyclone
    if (h.kind === 'ice_storm') {
      if (h.pullIntoBlizzard) {
        for (const enemy of state.enemies || []) {
          if (!isTargetableEnemy(enemy, true)) continue;
          if (Math.hypot(enemy.x - h.x, enemy.y - h.y) <= h.radius * 1.45) {
            pullEnemyToward(enemy, h.x, h.y, 76, dt);
          }
        }
      }
      h.tickTimer = (h.tickTimer || 0) + dt;
      if (h.tickTimer >= (h.tickInterval || 0.5)) {
        h.tickTimer -= h.tickInterval || 0.5;
        for (const enemy of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(enemy, true)) continue;
          const d = Math.hypot(enemy.x - h.x, enemy.y - h.y);
          if (d > h.radius + (enemy.radius || 12)) continue;
          const inCore = d <= h.radius * 0.5;
          if (freezeChargingBerserker(state, enemy, 'ice_storm', h.freezeDuration || 1.2, inCore ? 1 : .55)) continue;
          const dealt = damageEnemy(state, enemy, h.coeff, {
            usePipeline: true,
            coeff: h.coeff,
            inRunAmp: (h.inRunAmp || 0) + (inCore ? (h.centerBonusPct || 0) : 0),
            damageType: 'ice',
            isBallistic: false,
            hitsAir: true,
            skillId: 'ice_storm',
          });
          if (dealt > 0 && isLivingEnemy(enemy)) {
            applyStatus(state, enemy, {
              type: 'slow',
              factor: h.slowFactor || 0.60,
              duration: 1.5,
              skillId: 'ice_storm',
            });
            if (inCore || random(state) < 0.55) {
              applyStatus(state, enemy, {
                type: 'freeze',
                duration: h.freezeDuration || 1.2,
                shatterPctHp: h.shatterPctHp || 0,
                skillId: 'ice_storm',
              });
            }
            applyIceFrostbiteGem(state, enemy, 'ice_storm', false);
          }
        }
      }

      // Eye of the Storm shatter burst on expiry
      if (h.timer <= 0 && h.eyeOfStorm) {
        addEffect(state, {
          kind: 'freeze_nova',
          x: h.x,
          y: h.y,
          radius: h.radius * 1.15,
          timer: 0.45,
          maxTimer: 0.45,
          damageType: 'ice',
        });
        for (const enemy of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(enemy, true)) continue;
          if (Math.hypot(enemy.x - h.x, enemy.y - h.y) <= h.radius * 1.15 + (enemy.radius || 12)) {
            damageEnemy(state, enemy, h.eyeBurstCoeff || 2.6, {
              usePipeline: true,
              coeff: h.eyeBurstCoeff || 2.6,
              inRunAmp: h.inRunAmp || 0,
              damageType: 'ice',
              isBallistic: false,
              hitsAir: true,
              skillId: 'ice_storm',
            });
          }
        }
      }
      continue;
    }

    // 7. Nuclear Electro Shock Field
    if (h.kind === 'electro_field') {
      h.tickTimer = (h.tickTimer || 0) + dt;
      if (h.tickTimer >= (h.tickInterval || 0.5)) {
        h.tickTimer -= h.tickInterval || 0.5;
        for (const enemy of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(enemy, true)) continue;
          if (Math.hypot(enemy.x - h.x, enemy.y - h.y) > h.radius + (enemy.radius || 12)) continue;
          const dealt = damageEnemy(state, enemy, h.coeff, {
            usePipeline: true,
            coeff: h.coeff,
            inRunAmp: h.inRunAmp || 0,
            damageType: 'electric',
            isBallistic: false,
            hitsAir: true,
            skillId: 'electro_pierce',
          });
          if (dealt > 0 && isLivingEnemy(enemy)) {
            applyStatus(state, enemy, { type: 'paralyze', duration: h.paralyzeDur || 0.5, skillId: 'electro_pierce' });
          }
        }
      }
      continue;
    }

    // 8. Airstrike Marker -> Delayed Carpet Blast / Tactical Nuke
    if (h.kind === 'airstrike_marker' && h.timer <= 0) {
      const nuke = Boolean(h.tacticalNuke);
      addEffect(state, {
        kind: nuke ? 'nuke_explosion' : 'mega_explosion',
        x: h.x,
        y: h.y,
        radius: h.radius,
        timer: nuke ? 0.7 : 0.4,
        maxTimer: nuke ? 0.7 : 0.4,
        damageType: nuke ? 'fire' : 'physical',
      });
      addHazard(state, {
        kind: nuke ? 'nuke_blast' : 'airstrike_blast',
        skillId: 'airstrike',
        x: h.x,
        y: h.y,
        radius: h.radius,
        timer: 0.35,
        maxTimer: 0.35,
        visualOnly: true,
        evolved: nuke,
      });

      for (const enemy of [...(state.enemies || [])]) {
        if (!isTargetableEnemy(enemy, true)) continue;
        const d = Math.hypot(enemy.x - h.x, enemy.y - h.y);
        if (d > h.radius + (enemy.radius || 12)) continue;
        const inCenter = d <= h.radius * 0.45;
        const dealt = damageEnemy(state, enemy, h.coeff, {
          usePipeline: true,
          coeff: h.coeff,
          inRunAmp: (h.inRunAmp || 0) + (inCenter ? (h.centerBonusPct || 0) : 0),
          damageType: 'physical',
          isBallistic: false,
          hitsAir: true,
          skillId: 'airstrike',
          tags: ['explosive', 'heavy'],
        });
        if (dealt > 0 && isLivingEnemy(enemy)) {
          applyStatus(state, enemy, { type: 'stun', duration: h.stunDuration || 1.5, skillId: 'airstrike' });
          if (nuke) {
            const burnDps = (meta.baseAtk || 40) * 0.85 * (1 + (meta.elemDmg?.fire || 0));
            applyStatus(state, enemy, { type: 'burn', dps: burnDps, duration: 4.0, skillId: 'airstrike' });
          }
        }
      }

      // Tactical Nuke burning fallout (and Lv.31 1% Max-HP/s fallout)
      if (nuke) {
        addHazard(state, {
          kind: 'fuel_fire',
          skillId: 'airstrike',
          x: h.x,
          y: h.y,
          radius: Math.round(h.radius * 0.9),
          timer: 5.0,
          maxTimer: 5.0,
          tickTimer: 0,
          tickInterval: 0.5,
          coeff: 0.55,
          inRunAmp: h.inRunAmp || 0,
          truePctHpPerSec: h.falloutPctHpPerSec || 0,
          hitsAir: true,
          evolved: true,
        });
      }
      continue;
    }

    // 9. Patrolling Combat Drone (+30%/+45% Vulnerability, Flame Drone, Blade Drone)
    if (h.kind === 'drone') {
      const target = selectTarget(state, { x: h.x, y: h.y }, 380, 'priority', { hitsAir: true });
      if (target) {
        const dx = target.x - h.x;
        const dy = target.y - h.y;
        const d = Math.hypot(dx, dy);
        if (d > 10) {
          h.vx = (dx / d) * (h.speed || 155);
          h.vy = (dy / d) * (h.speed || 155);
        }
      }
      h.x = clamp(h.x + (h.vx || 0) * dt, 24, ARENA.width - 24);
      h.y = clamp(h.y + (h.vy || 0) * dt, 36, ARENA.fenceY - 20);
      if (h.x <= 26 || h.x >= ARENA.width - 26) h.vx = -(h.vx || 0);
      if (h.y <= 38 || h.y >= ARENA.fenceY - 22) h.vy = -(h.vy || 0);

      h.hitTimer = (h.hitTimer || 0) + dt;
      if (h.hitTimer >= (h.hitInterval || 0.45)) {
        h.hitTimer -= h.hitInterval || 0.45;
        for (const enemy of [...(state.enemies || [])]) {
          if (!isTargetableEnemy(enemy, true)) continue;
          if (Math.hypot(enemy.x - h.x, enemy.y - h.y) > (h.radius || 26) + (enemy.radius || 12)) continue;
          const bossMult = h.bossMicroSalvo && enemy.isBoss ? 1.5 : 1.0;
          const dealt = damageEnemy(state, enemy, h.coeff * bossMult, {
            usePipeline: true,
            coeff: h.coeff * bossMult,
            inRunAmp: h.inRunAmp || 0,
            damageType: h.flameDrone ? 'fire' : 'physical',
            isBallistic: false,
            hitsAir: true,
            skillId: 'drone',
          });
          if (dealt > 0 && isLivingEnemy(enemy)) {
            applyStatus(state, enemy, {
              type: 'vulnerable',
              bonus: h.vulnBonus || 0.30,
              duration: h.vulnDuration || 3.0,
              skillId: 'drone',
            });
            if ((h.slowFactor || 0) > 0) {
              applyStatus(state, enemy, { type: 'slow', factor: h.slowFactor, duration: h.slowDuration, skillId: 'drone' });
            }
            if (h.flameDrone) {
              const burnDps = (meta.baseAtk || 40) * 0.45 * (1 + (meta.elemDmg?.fire || 0));
              applyStatus(state, enemy, { type: 'burn', dps: burnDps, duration: 3.0, skillId: 'drone' });
            }
          }
        }
      }

      if (h.bladeDrone) {
        h.bladeTimer = (h.bladeTimer || 0) - dt;
        if (h.bladeTimer <= 0) {
          h.bladeTimer = h.bladeInterval || 1.2;
          const t = selectTarget(state, { x: h.x, y: h.y }, 320, 'foremost', { hitsAir: true });
          if (t) launchSingleAirBlade(state, h.x, h.y, t, true);
        }
      }
      continue;
    }

    // 10. Bastion Frag Mine (GROUND ONLY!)
    if (h.kind === 'frag_mine') {
      let triggered = false;
      for (const enemy of state.enemies || []) {
        if (!isLivingEnemy(enemy) || enemy.burrowed || enemy.layer === 'air') continue;
        if (Math.hypot(enemy.x - h.x, enemy.y - h.y) <= (h.triggerRadius || 24) + (enemy.radius || 12)) {
          triggered = true;
          break;
        }
      }
      if (triggered) {
        h.timer = 0;
        addEffect(state, {
          kind: 'mega_explosion',
          x: h.x,
          y: h.y,
          radius: h.radius,
          timer: 0.4,
          maxTimer: 0.4,
          damageType: 'physical',
        });
        for (const enemy of [...(state.enemies || [])]) {
          if (!isLivingEnemy(enemy) || enemy.burrowed || enemy.layer === 'air') continue;
          if (Math.hypot(enemy.x - h.x, enemy.y - h.y) <= h.radius + (enemy.radius || 12)) {
            damageEnemy(state, enemy, h.coeff, {
              usePipeline: true,
              coeff: h.coeff,
              skillMetaMult: 1,
              damageType: 'physical',
              hitsAir: false,
              skillId: 'wall',
              tags: ['explosive'],
            });
          }
        }
      }
    }
  }

  let _hw = 0;
  for (let _hr = 0; _hr < state.hazards.length; _hr += 1) {
    const _hz = state.hazards[_hr];
    if (_hz && _hz.timer > 0) state.hazards[_hw++] = _hz;
  }
  state.hazards.length = _hw;
}

// =============================================================================
// Skill Projectile Hit Router & On-Kill Combo Hook
// =============================================================================
function onSkillProjectileHit(state, proj, enemy, hx, hy) {
  if (proj.kind === 'thermobaric') {
    onThermobaricHit(state, proj, enemy, hx, hy);
  } else if (proj.kind === 'dry_ice' || proj.kind === 'dry_ice_shard' || proj.kind === 'glacier') {
    onDryIceHit(state, proj, enemy, hx, hy);
  } else if (proj.kind === 'air_blade') {
    onAirBladeHit(state, proj, enemy, hx, hy);
  } else if (proj.kind === 'interceptor_missile') {
    addEffect(state, {
      kind: 'explosion',
      x: hx,
      y: hy,
      radius: 34,
      timer: 0.28,
      maxTimer: 0.28,
      damageType: 'physical',
    });
    damageEnemy(state, enemy, proj.coeff || 2.2, {
      usePipeline: true,
      coeff: proj.coeff || 2.2,
      skillMetaMult: 1,
      damageType: 'physical',
      isBallistic: false,
      hitsAir: true,
      skillId: 'wall',
      tags: ['explosive'],
    });
  }
}

function onEnemyKilledSkillHook(state, enemy, _sourceSkillId, wasBurning) {
  // Fuel Bomb + Thermobaric Combo: Burning Death Blast (死亡爆炸)
  if (wasBurning && rank(state, 'combo_fuel_death_blast') > 0) {
    const radius = 52;
    addEffect(state, {
      kind: 'explosion',
      x: enemy.x,
      y: enemy.y,
      radius,
      timer: 0.3,
      maxTimer: 0.3,
      damageType: 'fire',
    });
    let totalDamage = 0;
    for (const near of [...(state.enemies || [])]) {
      if (!isTargetableEnemy(near, true) || near.id === enemy.id) continue;
      if (Math.hypot(near.x - enemy.x, near.y - enemy.y) <= radius + (near.radius || 12)) {
        totalDamage += damageEnemy(state, near, 1.8, {
          usePipeline: true,
          coeff: 1.8,
          inRunAmp: 0.60 * rank(state, 'fuel_dmg'),
          damageType: 'fire',
          isBallistic: false,
          hitsAir: true,
          skillId: 'fuel_bomb',
        });
      }
    }
    emit(state, 'corpse_explode', {
      x: enemy.x,
      y: enemy.y,
      radius,
      damage: Math.round(totalDamage),
    });
  }
}

// Wire hooks on combat.js cleanly (one-way dependency: skills -> combat)
registerSkillHooks({
  onWallDamaged: onWallDamagedByEnemy,
  onSkillProjectileHit,
  onEnemyKilled: onEnemyKilledSkillHook,
  onWaveCleared: onWaveClearedWallHeal,
});

/**
 * Advances all learned active skill cooldowns, queued sequential multi-casts,
 * active hazards, and periodic Bastion wall defense skills.
 */
export function updateSkills(state, dt) {
  if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused) return;
  if (!(dt > 0)) return;

  if (!state.skillCooldowns || typeof state.skillCooldowns !== 'object') state.skillCooldowns = {};
  const learned = Array.isArray(state.learnedSkills) ? state.learnedSkills : [];
  const cdStep = (state.overdrive?.activeTimer || 0) > 0 ? dt * 1.25 : dt;

  // 1. Tick cooldowns & cast ready learned active skills
  for (const skillId of learned) {
    if (skillId === 'gun' || !SKILL_CASTERS[skillId]) continue;
    const prev = Number(state.skillCooldowns[skillId]);
    const cd = Number.isFinite(prev) ? Math.max(0, prev - cdStep) : 0;
    state.skillCooldowns[skillId] = cd;

    if (cd <= 0) {
      const fired = SKILL_CASTERS[skillId](state);
      if (fired) {
        state.skillCooldowns[skillId] = getEffectiveSkillCooldown(state, skillId);
      } else {
        // Hold briefly until a valid target enters arena
        state.skillCooldowns[skillId] = 0.15;
      }
    }
  }

  // 2. Drain queued sequential bursts/passes
  const queue = ensureSkillQueue(state);
  if (queue.length > 0) {
    const remaining = [];
    for (const item of queue) {
      item.delay -= dt;
      if (item.delay <= 0) {
        executeDelayedCast(state, item);
      } else {
        remaining.push(item);
      }
    }
    state.systems.skillQueue = remaining;
  }

  // 3. Update active hazards & periodic Bastion defense skills
  updateHazards(state, dt);
  updatePeriodicWallSkills(state, dt);
}

export { getSkillMetaMultiplier };
