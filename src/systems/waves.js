/**
 * Lazy-loaded 20-wave campaign director.
 *
 * Strictly adheres to #7, #8, #13, #14:
 * - Resolve phases only for the active stage.
 * - Authentic 20-wave cadence: Elites on W5/10/15 (with ELITE_MODIFIERS & Supply Roulette drops),
 *   Dual Elites S51+ W10 & S101+ W10/15, Boss (or Dual Mega-Elites) on W20.
 * - Properly passes scaled HP/ATK/speed/modifiers into `spawnEnemy`.
 * - Tracks `state.wave` object cleanly and notifies wave-clear healing (`waveHealPct` + `repair_drone`).
 */
import { ARENA, DIFFICULTIES, WAVES_PER_STAGE, clamp, emit, hashSeed, random } from '../shared.js';
import { ENEMIES, getEnemyResists, getEnemyWeaknesses } from '../data/enemies.js';
import { getStagePhases, getStageSpec, stageNumber } from '../data/expeditions.js';
import { beginEndlessSignal, endlessFlank } from './frontier-endless.js';
import { formTrain } from './frontier-fortress.js';
import { beginFrontierWave } from './frontier.js';
import { spawnEnemy, spawnScaledMinion } from './movement.js';

export { spawnScaledMinion };

// Legacy fallback without eager campaign expansion.
export const WAVES = Object.freeze([]);

const EARLY_PULL_CLEAR_AGE = 1.2;
const EARLY_PULL_THIN_AGE = 3.2;
const EARLY_PULL_THIN_LIVING = 2;
const LATE_PULL_THIN_AGE = 2.6;
const LATE_PULL_THIN_LIVING = 5;
const BOSS_WARNING_LEAD = 2.0;
// The persisted wave index has the same bound as storage.validateWave.
const ENDLESS_LIMIT = 100000 - WAVES_PER_STAGE;
export const MAX_LIVING_ENEMIES = 110;

// Multi-lane tactical corridor centers for tight late-wave squad clusters (off the 5 slot columns)
const SQUAD_CORRIDORS = Object.freeze([62, 122, 180, 238, 298]);

function quantize(v) {
  return Math.round(v * 1000) / 1000;
}

function isLiving(enemy) {
  return Boolean(enemy && enemy.dead !== true && typeof enemy.hp === 'number' && enemy.hp > 0);
}

function countLiving(state) {
  let n = 0;
  for (const e of state.enemies || []) {
    if (isLiving(e)) n += 1;
  }
  return n;
}

function ensureWaveState(state) {
  if (!state.wave || typeof state.wave !== 'object') {
    // v4 also accepts a numeric wave. Retain the authoritative number
    // before converting it to the live object (old Endless totals were 20).
    const cap = state.endless ? WAVES_PER_STAGE + ENDLESS_LIMIT : WAVES_PER_STAGE;
    const current = Number.isInteger(state.wave) ? clamp(state.wave, 1, cap) : 1;
    state.wave = {
      current,
      total: Math.max(current, WAVES_PER_STAGE),
      cleared: current - 1,
      time: Number.isFinite(state.waveTime) ? Math.max(0, state.waveTime) : 0,
      spawned: 0,
      totalInWave: 0,
      elitesSpawned: 0,
      bossSpawned: false,
      done: false,
    };
  }
  if (!state.director || typeof state.director !== 'object') {
    state.director = { nextWave: 0, queue: [], done: false };
  }
  if (!Array.isArray(state.director.queue)) state.director.queue = [];
  if (!state.systems || typeof state.systems !== 'object') state.systems = {};
  if (!state.systems.waves || typeof state.systems.waves !== 'object') {
    state.systems.waves = {
      timeShift: 0,
      waveStartedAt: null,
      bossWarned: false,
      endlessIndex: 0,
      pendingWaveClears: 0,
    };
  }
  // Older and partial v4 snapshots may have an empty extension map.
  // Subtracting undefined below would make every wave immediately due.
  const sys = state.systems.waves;
  if (!Number.isFinite(sys.timeShift) || sys.timeShift < 0) sys.timeShift = 0;
  if (!Number.isFinite(state.wave.time)) state.wave.time = 0;
  if (state.endless) sys.endlessIndex = Math.max(0, state.wave.current - WAVES_PER_STAGE);
  if (!Number.isFinite(sys.endlessNextAt)) {
    sys.endlessNextAt = state.endless && state.wave.current > WAVES_PER_STAGE
      ? state.time + Math.max(0, 10 - state.wave.time) : 0;
  }
  return sys;
}

function resolveStageNum(state) {
  const n = stageNumber(state?.stageNumber ?? state?.stageNum ?? state?.stageId ?? state?.expedition);
  return n > 0 ? n : 1;
}

function buildBossMetadata(bossKind, coords = null) {
  const kind = typeof bossKind === 'string' && bossKind ? bossKind : null;
  const def = kind && ENEMIES[kind] ? ENEMIES[kind] : null;
  const weaknesses = def
    ? getEnemyWeaknesses(def).map((w) => w.type)
    : [];
  const resistTags = def ? getEnemyResists(def) : [];
  const resists = resistTags
    .filter((r) => typeof r.type === 'string' && r.type)
    .map((r) => r.type);
  const immunities = resistTags
    .filter((r) => r.kind === 'immune' && typeof r.type === 'string')
    .map((r) => r.type);
  return {
    bossId: kind,
    bossKind: kind,
    bossName: def?.name ? { en: def.name.en, zh: def.name.zh } : null,
    tier: def?.bossTier || null,
    weaknesses,
    resists,
    immunities,
    resistTags,
    x: Number.isFinite(coords?.x) ? coords.x : ARENA.heroX,
    y: Number.isFinite(coords?.y) ? coords.y : 64,
  };
}

// Simulate the last two seconds of the approach outside the targeting
// volume. The actor becomes targetable only at the actual scheduled spawn.
// A separate seed gives the preview and the spawn a common lane without
// consuming the player's combat RNG during the warning.
function warnBoss(state, sys, spec, phase, waveAt) {
  const group = phase.groups.find((g) => g.isBoss);
  const def = ENEMIES[group?.kind];
  if (!def) return;
  const spawnAt = quantize(waveAt + group.delay);
  if (spawnAt - state.time > BOSS_WARNING_LEAD + 1e-6) return;
  const seed = hashSeed(state.seed ^ (spec.stage * 8191));
  const x = ARENA.heroX + Math.round(((seed >>> 8) / 0x1000000 - 0.5) * 90);
  const diff = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
  const speed = Math.round(def.speed * group.speedScale * diff.speed * 100) / 100 * 1.65;
  const at = spawnAt - BOSS_WARNING_LEAD;
  const y = ARENA.spawnY - speed * BOSS_WARNING_LEAD;
  sys.approach = {
    kind: def.id, x, y, prevY: y, speed, at, spawnAt,
    distance: 0, prevDistance: 0, phase: (seed & 255) / 256,
    layer: def.layer, radius: def.radius, frontier: spec.frontier?.id || null,
  };
  sys.bossWarned = true;
  emit(state, 'boss_warning', {
    ...buildBossMetadata(def.id, { x, y }),
    wave: phase.wave, spawnAt, speed,
  });
}

function moveApproach(state, sys) {
  const a = sys.approach;
  if (!a || typeof a !== 'object') return;
  if (!Number.isFinite(a.speed) || !Number.isFinite(a.spawnAt) || !Number.isFinite(a.x)
      || !(a.speed > 0 && a.speed <= 200) || Math.abs(a.spawnAt - state.time) > 3) {
    sys.approach = null;
    return;
  }
  const remaining = clamp(a.spawnAt - state.time, 0, BOSS_WARNING_LEAD);
  a.prevY = a.y;
  a.prevDistance = a.distance;
  a.y = ARENA.spawnY - a.speed * remaining;
  a.distance = (BOSS_WARNING_LEAD - remaining) * a.speed;
}

function resolveSquadSize(waveNum, stageNum, count, isSurgeWave) {
  if (waveNum <= 3 || count < 3) return 1;
  if (waveNum <= 5) return Math.min(2, count);
  if (waveNum <= 7) return Math.min(count >= 6 ? 3 : 2, count);
  // Waves 8-20: dense multi-lane squad clusters of 3-6 zombies so AOE blasts 8-20+ crowds at once
  let base = waveNum >= 16 ? 5 : waveNum >= 12 ? 4 : 3;
  if (isSurgeWave || stageNum >= 25) base += 1;
  return clamp(base, 3, Math.min(6, count));
}

function pickSquadCenterX(state, squadIdx) {
  // Center-weighted multi-lane corridor selection with continuous jitter
  const r = random(state);
  const corridorIdx = r < 0.14 ? 0
    : r < 0.36 ? 1
    : r < 0.64 ? 2
    : r < 0.86 ? 3
    : 4;
  const shiftedIdx = (corridorIdx + (squadIdx % 2 === 1 ? 1 : 0)) % SQUAD_CORRIDORS.length;
  const base = SQUAD_CORRIDORS[shiftedIdx];
  const jitter = (random(state) - 0.5) * 34;
  return clamp(base + jitter, ARENA.enemyMinX + 22, ARENA.enemyMaxX - 22);
}

// W1 in stages 10–50. Promote the first regular in place after the
// difficulty count has been applied. Leave all spawn lanes and random
// draws intact. Redistribute XP inside this group without adding any.
function sendScoutAhead(queue, opening) {
  const scout = queue[0];
  if (!scout || scout.waveNum !== 1 || scout.isBoss || scout.isElite) return;
  scout.scoutXp = ENEMIES[scout.kind].xp;
  scout.hp = Math.min(scout.hp, opening.maxHp);
  scout.speedScale = Math.max(scout.speedScale, 1.26);
  for (let i = queue.length - 1; i > 0; --i) {
    const item = queue[i];
    if (item.waveNum !== 1 || item.isElite || item.isBoss) continue;
    item.at = quantize(item.at + .65);
    const base = ENEMIES[item.kind].xp;
    const transfer = Math.min(opening.xp - scout.scoutXp, base - 1);
    if (transfer <= 0) continue;
    scout.scoutXp += transfer;
    item.squadXp = base - transfer;
  }
}

function enqueuePhase(state, phase, startAt) {
  const diff = DIFFICULTIES[state.difficulty] || DIFFICULTIES.normal;
  const countScale = Number.isFinite(diff.count) ? diff.count : 1;
  const waveNum = phase.wave;
  const stageNum = resolveStageNum(state);
  const isSurgeWave = Boolean(phase.isSurgeWave || waveNum === 10 || waveNum === 15 || waveNum === 18);
  let totalScheduled = 0;
  let squadSerial = 0;

  for (const group of phase.groups || []) {
    const rawCount = Math.max(1, Math.round(group.count || 1));
    const count = group.exact || group.isElite || group.isBoss
      ? rawCount
      : Math.max(1, Math.round(rawCount * countScale));
    const delay = Math.max(0, Number(group.delay) || 0);
    const interval = Math.max(0, Number(group.interval) || 0);
    const isSpecial = Boolean(group.isElite || group.isBoss);
    const squadSize = isSpecial ? 1 : resolveSquadSize(waveNum, stageNum, count, isSurgeWave);

    if (squadSize <= 1) {
      for (let i = 0; i < count; i += 1) {
        const at = quantize(startAt + delay + interval * i);
        state.director.queue.push({
          at,
          kind: group.kind,
          hp: group.hp,
          damage: group.damage,
          speedScale: group.speedScale ?? 1,
          isElite: Boolean(group.isElite),
          isBoss: Boolean(group.isBoss),
          eliteModifiers: Array.isArray(group.eliteModifiers) ? group.eliteModifiers.slice() : [],
          dropsRoulette: Boolean(group.dropsRoulette),
          waveNum,
          spawnX: group.laneX == null ? null : group.laneX + (isSpecial || group.scoutXp ? 0 : (random(state) - 0.5) * 60),
          ...(group.scoutXp ? { scoutXp: group.scoutXp } : {}),
        });
        totalScheduled += 1;
      }
    } else {
      // Pack-cluster spawning: group zombies into tight multi-lane squads of 3-6
      const totalSpan = interval * Math.max(1, count - 1);
      const squadCount = Math.max(1, Math.ceil(count / squadSize));
      const squadGap = squadCount > 1 ? totalSpan / (squadCount - 1) : 0;
      const intraStep = waveNum >= 15 ? 0.032 : 0.045;
      const spreadHalf = waveNum >= 14 ? 22 : 26;

      let emitted = 0;
      for (let sq = 0; sq < squadCount && emitted < count; sq += 1) {
        const members = Math.min(squadSize, count - emitted);
        const sqStart = startAt + delay + squadGap * sq;
        const centerX = group.laneX == null ? pickSquadCenterX(state, squadSerial)
          : group.laneX + (random(state) - 0.5) * 42;
        squadSerial += 1;

        for (let m = 0; m < members; m += 1) {
          const offsetRatio = members > 1 ? (m / (members - 1) - 0.5) * 2 : 0;
          const memberX = clamp(
            Math.round((centerX + offsetRatio * spreadHalf + (random(state) - 0.5) * 10) * 10) / 10,
            ARENA.enemyMinX + 4,
            ARENA.enemyMaxX - 4
          );
          const at = quantize(sqStart + m * intraStep);
          state.director.queue.push({
            at,
            kind: group.kind,
            hp: group.hp,
            damage: group.damage,
            speedScale: group.speedScale ?? 1,
            isElite: false,
            isBoss: false,
            eliteModifiers: [],
            dropsRoulette: false,
            waveNum,
            spawnX: memberX,
          });
          emitted += 1;
          totalScheduled += 1;
        }
      }
    }
  }

  state.director.queue.sort((a, b) => a.at - b.at);
  if (phase.openingScout) sendScoutAhead(state.director.queue, phase.openingScout);
  return totalScheduled;
}

function enqueueEndlessWave(state, sys, startAt) {
  const stageNum = resolveStageNum(state);
  const spec = getStageSpec(stageNum);
  const idx = clamp(state.wave.current - WAVES_PER_STAGE + 1, 1, ENDLESS_LIMIT);
  sys.endlessIndex = idx;
  const waveNum = WAVES_PER_STAGE + idx;
  // Retain V14's initial ramp without letting an arbitrarily deep save
  // generate Infinity, unplayable offscreen health or unsafe totals.
  const scaleMult = Math.pow(1.16, Math.min(idx, 120));
  const flank = endlessFlank(waveNum);
  const enemies = spec?.enemies || ['walker', 'hyena', 'heavy'];
  const count = 24 + Math.min(36, idx * 4);
  const squadSize = 4;

  for (let i = 0; i < count; i += 1) {
    const original = enemies[i % enemies.length];
    const def = ENEMIES[original] || ENEMIES.walker;
    // Preserve the original slot's base HP and damage budget. Only its
    // silhouette, movement and attack role change on the flanking slots.
    const flankIndex = Math.floor(i / 5);
    const flanker = flank && i % 5 === 4;
    const kind = flanker ? flank.pair[flankIndex % 2] : original;
    const sq = Math.floor(i / squadSize);
    const slot = i % squadSize;
    const centerX = pickSquadCenterX(state, sq);
    const spawnX = clamp(
      Math.round((centerX + (slot - 1.5) * 12 + (random(state) - 0.5) * 8) * 10) / 10,
      ARENA.enemyMinX + 4,
      ARENA.enemyMaxX - 4
    );
    state.director.queue.push({
      at: quantize(startAt + sq * 0.75 + slot * 0.04),
      kind,
      hp: Math.min(1e9, Math.round((spec?.walkerHp || 45) * def.hpMult * 1.8 * scaleMult)),
      damage: Math.round((spec?.walkerDmg || 12) * def.damageMult * (1 + idx * 0.12)),
      speedScale: 1 + Math.min(0.4, idx * 0.03),
      isElite: i === 0 && (idx % 2 === 0 || idx % 3 === 0),
      isBoss: false,
      eliteModifiers: i === 0 && idx % 2 === 0 ? [flank?.mod ?? 'frenzied'] : [],
      dropsRoulette: i === 0 && idx % 3 === 0,
      waveNum,
      spawnX: i === 0 ? null : flanker
        ? ((flankIndex + waveNum) % 2 === 0 ? 64 : 296) + Math.round((spawnX - ARENA.heroX) * .16)
        : spawnX,
    });
  }
  state.director.queue.sort((a, b) => a.at - b.at);
  state.wave.current = waveNum;
  state.wave.total = waveNum;
  state.wave.spawned = 0;
  state.wave.totalInWave = count;
  state.wave.time = 0;
  sys.waveStartedAt = startAt;
  sys.endlessNextAt = startAt + 10;
  beginEndlessSignal(state, sys, waveNum);
  emit(state, 'wave_start', {
    wave: waveNum,
    total: waveNum,
    isEliteWave: idx % 2 === 0 || idx % 3 === 0,
    isBossWave: false,
    isSurgeWave: idx % 3 === 0,
    horde: true,
    bossId: null,
  });
  if (idx % 3 === 0) {
    const surgePayload = {
      wave: waveNum,
      total: waveNum,
      count,
      surgeTier: 3,
    };
    emit(state, 'wave_horde', surgePayload);
    emit(state, 'wave_surge', surgePayload);
  }
}

function takeNextDueEntry(queue, now, allowRegular) {
  if (!queue.length || queue[0].at > now + 1e-6) return null;
  if (allowRegular || queue[0].isBoss || queue[0].isElite) {
    return queue.shift();
  }
  // Living cap reached for regular trash: still allow any due Boss or Elite through immediately
  for (let i = 1; i < queue.length; i += 1) {
    const entry = queue[i];
    if (entry.at > now + 1e-6) break;
    if (entry.isBoss || entry.isElite) {
      return queue.splice(i, 1)[0];
    }
  }
  return null;
}

/**
 * Advances the lazy-loaded 20-wave stage schedule on fixed simulation time.
 */
export function updateWaves(state, dt = 0) {
  if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused) return state;
  const sys = ensureWaveState(state);
  if (!Array.isArray(state.events)) state.events = [];

  const stageNum = resolveStageNum(state);
  const spec = getStageSpec(stageNum);
  const phases = getStagePhases(stageNum);
  if (!Array.isArray(phases) || phases.length === 0) return state;

  const director = state.director;
  state.wave.total = state.endless ? Math.max(phases.length, state.wave.current) : phases.length;
  state.wave.time = (state.wave.time || 0) + (Number.isFinite(dt) ? dt : 0);
  state.waveTime = state.wave.time;

  if (state.endless && director.done) {
    director.done = false;
    state.wave.done = false;
    if (sys.endlessNextAt <= state.time) {
      sys.endlessNextAt = state.time + 1.0;
    }
  }

  // Smooth early pull-in when current wave is cleared/thinning so pacing stays crisp (~65-95s runs)
  if (director.nextWave > 0 && director.nextWave < phases.length && sys.waveStartedAt != null) {
    const nextPhase = phases[director.nextWave];
    const nextAt = quantize(Math.max(0, nextPhase.from - sys.timeShift));
    const waveAge = state.time - sys.waveStartedAt;
    const living = countLiving(state);
    const queueEmpty = director.queue.length === 0;

    if (nextPhase.isBossWave && !sys.bossWarned) {
      warnBoss(state, sys, spec, nextPhase, nextAt);
    }

    const lateHordeWave = director.nextWave >= 8;
    const thinAge = lateHordeWave ? LATE_PULL_THIN_AGE : EARLY_PULL_THIN_AGE;
    const thinLiving = lateHordeWave ? LATE_PULL_THIN_LIVING : EARLY_PULL_THIN_LIVING;
    const clearedRoad = queueEmpty && living === 0 && waveAge >= EARLY_PULL_CLEAR_AGE;
    const thinning = director.nextWave > 1 && queueEmpty && living <= thinLiving && waveAge >= thinAge;
    if (state.time + 1e-6 < nextAt && (clearedRoad || thinning)) {
      const lead = nextPhase.isBossWave ? 1.5 : 0;
      const desiredAt = state.time + lead;
      if (desiredAt < nextAt - 0.1) {
        sys.timeShift = quantize(Math.max(sys.timeShift, nextPhase.from - desiredAt));
      }
    }
  }

  // Start due wave(s)
  while (director.nextWave < phases.length) {
    const phase = phases[director.nextWave];
    const startAt = quantize(Math.max(0, phase.from - sys.timeShift));
    if (state.time + 1e-6 < startAt) break;

    const prevWave = director.nextWave;
    if (prevWave >= 1 && state.wave.cleared < prevWave) {
      state.wave.cleared = prevWave;
      sys.pendingWaveClears = (sys.pendingWaveClears || 0) + 1;
      if (state.fence) state.fence.waveHitTaken = false;
    }

    if (spec?.frontier) beginFrontierWave(state, spec, phase);
    const scheduled = enqueuePhase(state, phase, startAt);
    director.nextWave += 1;
    state.wave.current = phase.wave;
    state.wave.spawned = 0;
    state.wave.totalInWave = scheduled;
    state.wave.time = 0;
    sys.waveStartedAt = startAt;

    if (phase.isBossWave && !sys.bossWarned) {
      warnBoss(state, sys, spec, phase, startAt);
    }

    const isSurgeWave = Boolean(phase.isSurgeWave || phase.wave === 10 || phase.wave === 15 || phase.wave === 18);
    emit(state, 'wave_start', {
      wave: phase.wave,
      total: phases.length,
      isEliteWave: Boolean(phase.isEliteWave),
      isBossWave: Boolean(phase.isBossWave),
      isSurgeWave,
      horde: Boolean(phase.horde || isSurgeWave),
      bossId: phase.isBossWave ? (spec?.boss || null) : null,
    });

    if (isSurgeWave) {
      const surgePayload = {
        wave: phase.wave,
        total: phases.length,
        count: scheduled,
        surgeTier: phase.wave >= 18 ? 3 : phase.wave >= 15 ? 2 : 1,
      };
      emit(state, 'wave_horde', surgePayload);
      emit(state, 'wave_surge', surgePayload);
    }
  }

  // Endless mode waves after Wave 20
  if (state.endless && director.nextWave >= phases.length && director.queue.length === 0) {
    if (state.time + 1e-6 >= sys.endlessNextAt || countLiving(state) === 0) {
      state.wave.cleared = Math.max(state.wave.cleared, state.wave.current);
      sys.pendingWaveClears = (sys.pendingWaveClears || 0) + 1;
      enqueueEndlessWave(state, sys, state.time);
    }
  }

  moveApproach(state, sys);

  // Spawn due entries from queue (respecting MAX_LIVING_ENEMIES cap for buttery FPS, prioritizing Elites/Bosses)
  let livingCount = countLiving(state);
  // Leave room for a locomotive and its two already-budgeted escorts.
  const railway = !state.endless && spec?.frontier?.id === 'fortress';
  const ordinaryCap = railway ? MAX_LIVING_ENEMIES - 3 : MAX_LIVING_ENEMIES;
  while (director.queue.length > 0) {
    const item = takeNextDueEntry(director.queue, state.time, livingCount < ordinaryCap);
    if (!item) break;
    const spawnOpts = {
      hp: item.hp,
      damage: item.damage,
      speedScale: item.speedScale,
      isElite: item.isElite,
      isBoss: item.isBoss,
      eliteModifiers: item.eliteModifiers,
      dropsRoulette: item.dropsRoulette,
      waveNum: item.waveNum,
      _spawnedInWave: true,
      everHit: false,
    };
    if (Number.isInteger(item.scoutXp) && item.scoutXp > 0 && item.scoutXp <= 20) {
      spawnOpts.xp = item.scoutXp;
      spawnOpts.hitShield = 0;
    } else if (Number.isInteger(item.squadXp) && item.squadXp >= 1 && item.squadXp < ENEMIES[item.kind]?.xp) {
      spawnOpts.xp = item.squadXp;
    }
    if (Number.isFinite(item.spawnX)) {
      spawnOpts.x = item.spawnX;
    }
    const approach = item.isBoss && sys.approach?.kind === item.kind ? sys.approach : null;
    if (approach) spawnOpts.x = approach.x;
    const spawned = spawnEnemy(state, item.kind, spawnOpts);
    if (spawned) {
      livingCount += 1;
      state.wave.spawned = (state.wave.spawned || 0) + 1;
      if (railway && (spawned.isElite || spawned.isBoss)) {
        const cars = formTrain(state, spawned, spawnEnemy, MAX_LIVING_ENEMIES - livingCount);
        state.wave.spawned += cars;
        livingCount += cars;
      }
      if (spawned.isElite) state.wave.elitesSpawned = (state.wave.elitesSpawned || 0) + 1;
      if (spawned.isBoss) {
        state.wave.bossSpawned = true;
        sys.bossAt = state.time;
        if (approach) {
          spawned.stridePhase = approach.phase;
          spawned.strideDistance = spawned.prevStrideDistance = approach.distance;
          sys.approach = null;
        }
        emit(state, 'boss_spawn', {
          ...buildBossMetadata(spawned.kind, { x: spawned.x, y: spawned.y }),
          kind: spawned.kind,
          wave: item.waveNum || state.wave?.current || WAVES_PER_STAGE,
        });
      }
    }
  }

  // Mark director done when all 20 waves have started and queue is empty
  if (!state.endless && director.nextWave >= phases.length && director.queue.length === 0) {
    director.done = true;
    state.wave.done = true;
  }

  return state;
}

/**
 * Returns live wave & enemy info for HUD (`src/ui/shell.js`).
 */
export function getWaveInfo(state) {
  const stageNum = resolveStageNum(state);
  const spec = getStageSpec(stageNum);
  const current = clamp(Math.floor(Number(state?.wave?.current ?? state?.wave) || 1), 1, WAVES_PER_STAGE + ENDLESS_LIMIT);
  const total = Math.max(WAVES_PER_STAGE, state?.endless ? current : 0,
    Math.floor(Number(state?.wave?.total) || WAVES_PER_STAGE));
  const living = countLiving(state || {});
  const queued = Array.isArray(state?.director?.queue) ? state.director.queue.length : 0;
  return {
    stageNum,
    wave: current,
    current,
    total,
    cleared: Number.isInteger(state?.wave) ? current - 1 : Math.floor(Number(state?.wave?.cleared) || 0),
    remaining: living + queued,
    living,
    queued,
    isEliteWave: current > WAVES_PER_STAGE
      ? (current - WAVES_PER_STAGE) % 2 === 0 || (current - WAVES_PER_STAGE) % 3 === 0
      : current === 5 || current === 10 || current === 15,
    isSurgeWave: current > WAVES_PER_STAGE
      ? (current - WAVES_PER_STAGE) % 3 === 0
      : current === 10 || current === 15 || current === 18,
    isBossWave: current === WAVES_PER_STAGE && Boolean(spec?.boss),
    bossId: spec?.boss || null,
    done: Boolean(state?.director?.done),
  };
}

/**
 * Returns true shortly before or during a Wave 20 Boss encounter.
 */
function hasLiveOrQueuedBoss(state) {
  if (Array.isArray(state?.enemies)) {
    for (let i = 0; i < state.enemies.length; i += 1) {
      const e = state.enemies[i];
      if (e && !e.dead && e.hp > 0 && (e.isBoss || String(e.kind || '').startsWith('boss_'))) {
        return true;
      }
    }
  }
  if (Array.isArray(state?.director?.queue)) {
    for (let i = 0; i < state.director.queue.length; i += 1) {
      const q = state.director.queue[i];
      if (q && (q.isBoss || String(q.kind || '').startsWith('boss_'))) {
        return true;
      }
    }
  }
  return false;
}

export function bossApproaching(state) {
  if (!state) return false;
  const stageNum = resolveStageNum(state);
  const spec = getStageSpec(stageNum);
  if (!spec?.boss) return false;
  const cur = Number(state.wave?.current ?? state.wave) || 1;
  // BUG-16 fix: Once Endless Waves (21+) begin or Wave 20 Boss is already slain,
  // release Boss BGM unless a live/queued Boss is actually present!
  if (state.endless === true || cur > WAVES_PER_STAGE || (Number(state.bossKills) > 0 && state.wave?.bossSpawned)) {
    return hasLiveOrQueuedBoss(state);
  }
  if (state.wave?.bossSpawned) return true;
  if (cur >= WAVES_PER_STAGE - 1) return true;
  return Boolean(state.systems?.waves?.bossWarned);
}
