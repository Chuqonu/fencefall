// An actor can be projected by WebGL and drawn by the tactical overlay in the
// same frame. Both read this snapshot. Nothing here writes to simulation/save
// state, reads a wall clock or consumes combat randomness.
import { ARENA, STEP, clamp } from '../shared.js';
import { ENEMIES } from '../data/enemies.js';

export const TURN = Math.PI * 2;

// Forward distance in simulation coordinates between two contacts of the
// same foot. The boulevard is about three times as long in GL world metres.
const STRIDES = Object.freeze({
  walker: 14.6, runner: 15.4, hyena: 19, heavy: 16.8, twohead: 14.2,
  crow: 11, wasp: 6.4, basketball: 15.8, tennis: 17.6, antenna: 14.5,
  shield: 12.5, armored: 13, bandage: 14, flame: 14.3, lizard: 16.4,
  frostbeast: 16, berserker: 14.5, splitter: 9, burrower: 13, mini_rusher: 10,
  boss_corpse_ball: 53, boss_glutton: 21, boss_abyssal: 22, boss_troll: 22,
  boss_harvester: 19, boss_elem_breaker: 20, boss_flame_overlord: 24,
  boss_storm_vanguard: 22, boss_warden: 20, boss_chaos_maker: 22, boss_wasp_queen: 9,
});

export function strideLength(kind) {
  return Object.hasOwn(STRIDES, kind) ? STRIDES[kind] : STRIDES.walker;
}

// FNV with a final avalanche. Adjacent numeric suffixes must not march in
// lockstep, including enemies beyond the first 9/99/999 IDs of a run.
export function actorSeed(id) {
  const key = String(id ?? '');
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function finite(n, fallback) {
  return Number.isFinite(n) ? n : fallback;
}

function smooth(x) {
  const v = clamp(x, 0, 1);
  return v * v * (3 - 2 * v);
}

// Two continuous phases. The support foot moves backward at exactly the
// root speed. The swing follows a cubic with matching derivatives on both
// contacts, and clears the ground with zero vertical velocity on landing.
export function footCycle(phase, offset, span, clearance, contact = .5) {
  const q = phase + offset - Math.floor(phase + offset);
  if (q < contact) return {forward: span * (.5 - q / contact), lift: 0, support: true};
  const u = (q - contact) / (1 - contact);
  const curve = smooth(u);
  const arc = Math.sin(Math.PI * u);
  return {
    forward: span * (curve - .5 + (curve - u) * (1 - contact) / contact),
    lift: clearance * arc * arc,
    support: false,
  };
}

// Extend the actual approach lane just past the normal camera's far plane.
// Preview enemies are intentionally excluded from the target list.
function arrivalFor(state) {
  const a = state.systems?.waves?.approach;
  if (!a || state.endless || state.wave?.bossSpawned || !ENEMIES[a.kind]?.isBoss
      || ![a.x, a.y, a.speed, a.spawnAt, a.distance].every(Number.isFinite)
      || a.speed <= 0 || a.speed > 200 || Math.abs(a.spawnAt - state.time) > 2.1) return null;
  const def = ENEMIES[a.kind];
  return {
    id: 'approach-' + a.kind, kind: a.kind, isBoss: true, approaching: true,
    x: a.x, prevX: a.x, y: a.y, prevY: a.prevY,
    radius: def.radius, layer: def.layer, speed: a.speed,
    stridePhase: a.phase, strideDistance: a.distance, prevStrideDistance: a.prevDistance,
    frontier: a.frontier,
  };
}

// Approach, attack, contact and recovery all depend on simulation time.
// The countdown freezes naturally when the combat engine suspends an attack.
function attackWeight(enemy) {
  if (!enemy.attacking) return 0;
  const interval = Math.max(.25, finite(enemy.attackInterval, 1.2))
    * (enemy.isBoss && enemy.enraged && enemy.kind !== 'boss_corpse_ball' ? .8 : 1);
  const remaining = clamp(finite(enemy.attackTimer, interval), 0, interval);
  const age = interval - remaining;
  if (age < .25) return 1 - smooth(age / .25);
  return smooth((.15 - remaining) / .15) * 1.40 - smooth((.34 - remaining) / .19) * .40;
}

export function sampleEnemy(enemy, alpha, reduced = false, approaching = false) {
  const x = enemy.x;
  const y = enemy.y;
  const dx = x - finite(enemy.prevX, x);
  const dy = y - finite(enemy.prevY, y);
  const distance = Math.max(0, finite(enemy.strideDistance, 0));
  const travelled = distance - finite(enemy.prevStrideDistance, distance);
  const limit = clamp(Math.abs(finite(enemy.speed, 30)) * STEP * 4, 3, 8);
  // A teleport, counterattack, push or load must not streak across the road.
  const continuous = dx * dx + dy * dy <= limit * limit
    && dy >= -.001 && travelled >= 0 && travelled <= limit;
  const behind = continuous ? 1 - clamp(finite(alpha, 1), 0, 1) : 0;
  const stride = Math.max(0, distance - travelled * behind);
  const seed = Number.isFinite(enemy.stridePhase) ? enemy.stridePhase : actorSeed(enemy.id);
  const length = strideLength(enemy.kind);
  const flying = enemy.layer === 'air';
  const cycles = seed + stride / length + (flying ? finite(enemy.activeHoverSec, 0) * 2.7 : 0);
  const stop = ARENA.fenceY - Math.max(finite(enemy.radius, 12), finite(enemy.range, 0));
  // Settle into a planted stance over the final half stride. Attack motion
  // stays independent of the legs. Flying enemies may hover at range.
  const gait = flying ? 1 : smooth((stop - (y - behind * dy) - .1) / (.55 * length));
  const speed = Math.max(.01, finite(enemy.speed, 1));
  const drift = clamp(finite(enemy.driftVelocity, 0), -speed, speed);
  const inverse = 1 / Math.hypot(drift, speed);
  const progress = approaching ? smooth(stride / Math.max(1, enemy.speed * 1.35)) : 1;
  return {
    ...enemy, approaching,
    x: x - behind * dx, y: y - behind * dy,
    pose: {
      seed, stride, cycles, cycle: cycles - Math.floor(cycles), attack: attackWeight(enemy),
      visible: progress, gait, motion: gait * (reduced ? .20 : 1),
      travelX: drift * inverse, travelY: speed * inverse,
      reduced,
    },
  };
}

// 60 Hz fixed simulation, variable display cadence. Hold the last fraction
// within a tick so clearing the accumulator on pause/draft cannot rewind it.
export function createActorSampler() {
  let run = null;
  let tick = null;
  let fraction = 0;
  return function sampleActors(state, reduced = false) {
    if (!state || !Array.isArray(state.enemies)) return state;
    const advance = finite(state.accumulator, STEP) / STEP;
    const sameTick = run === state && tick === state.tick;
    const held = state.paused || state.hiddenPaused || state.phase !== 'playing'
      || (state.eliteRoulette && !state.eliteRoulette.resolved);
    if (!sameTick) {
      tick = state.tick;
      run = state;
      fraction = held ? 1 : clamp(advance, 0, 1);
    } else if (!held) {
      fraction = Math.max(fraction, clamp(advance, 0, 1));
    }
    const actors = [];
    for (const enemy of state.enemies) {
      if (!enemy || !Number.isFinite(enemy.x) || !Number.isFinite(enemy.y)) continue;
      actors.push(sampleEnemy(enemy, fraction, reduced));
    }
    const arrival = arrivalFor(state);
    const preview = arrival ? sampleEnemy(arrival, fraction, reduced, true) : null;
    return { ...state, enemies: actors, preview };
  };
}

export function footWorldY(enemy, footOffset) {
  return clamp(enemy.y + footOffset, enemy.approaching ? -180 : -24, ARENA.fenceY);
}
