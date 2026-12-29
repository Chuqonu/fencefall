// An actor can be projected by WebGL and drawn by the tactical overlay in the
// same frame. Both read this snapshot. Nothing here writes to simulation/save
// state, reads a wall clock or consumes combat randomness.
import { ARENA, STEP, clamp } from '../shared.js';
import { ENEMIES } from '../data/enemies.js';
import { flightBay } from './airlift-state.js';
import { surgeWarning } from './sluice-state.js';
import { chiefId } from './chief-kinds.js';
import { rescuePose, sampleMission } from './recovery.js';
import { dawnPose } from './dawn-signals.js';
import { sampleImpactLayers } from './impact-layer.js';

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
function attackWeight(enemy, behind) {
  if (!enemy.attacking) return 0;
  const interval = Math.max(.25, finite(enemy.attackInterval, 1.2))
    * (enemy.isBoss && enemy.enraged && enemy.kind !== 'boss_corpse_ball' ? .8 : 1);
  const frozen = enemy.statuses?.freeze?.remaining || enemy.statuses?.stun?.remaining
    || enemy.statuses?.paralyze?.remaining;
  const remaining = clamp(finite(enemy.attackTimer,interval) + (frozen ? 0 : behind*STEP), 0, interval);
  const age = interval - remaining;
  if (age < .25) return 1 - smooth(age / .25);
  return smooth((.15 - remaining) / .15) * 1.40 - smooth((.34 - remaining) / .19) * .40;
}

const PRISM_COLORS = Object.freeze({
  physical:0xd7dfff, fire:0xff693e, wind:0x68f6a8,
  ice:0x58dbff, electric:0xffda37, energy:0xdf65ff,
});

const CLEARANCE = Object.freeze({
  convoy:[75,86], tide:[68,78], relay:[68,74],
  siege:[71,79], molten:[80,86], eclipse:[88,98],
  rescue:[67,79], refraction:[70,84], sluice:[66,77], airlift:[69,83],
  tether:[80,88], beacon:[60,68], rail:[66,78], citadel:[88,100],
});

// Tall crests and fully deployed gun carriages must remain below the
// tactical plate. Reserve the envelope for the whole movement cycle.
export function labelHeight(actor, height, gl=false) {
  const key=actor.pose?.finale?.id;
  if (Object.hasOwn(CLEARANCE,key)) return CLEARANCE[key][gl ? 1 : 0];
  if (gl) return height * (actor.isBoss || actor.isElite ? 1.25 : 1.08);
  return height;
}

// Chapter titles belong to the stage, not to every instance of a given
// species. Only a campaign finale receives these silhouette changes.
function finaleAppearance(state, enemy, interpolation, approaching, dawn) {
  if (!state || state.endless || !enemy.isBoss || !enemy.frontier
    || chiefId(state.stageNumber,enemy.kind)!==enemy.frontier) return null;
  const f = state.systems?.frontier;
  const now = finite(state.time,0) - interpolation * STEP;
  const id = enemy.frontier;
  const last = enemy.frontierFinal === true;
  const rule = enemy.frontierRule || (id==='eclipse' ? (last ? 'siege' : 'relay') : id);
  const stacks = clamp(finite(enemy.frontierStacks, approaching && rule==='convoy' ? 12 : 0),0,12);
  let charge = dawn?.charge || 0, warning = 0;
  const due = finite(enemy.frontierDue, 0);
  if (due > now && enemy.frontierPriority) {
    warning = clamp(1 - (due-now)/Math.max(.01,finite(enemy.frontierWindow, 4)),0,1);
  }
  if (rule === 'convoy') charge = stacks/12;
  else if (rule === 'relay') charge = clamp(stacks/4,0,1);
  else if (rule === 'molten') charge = clamp(finite(f?.heat,stacks*100/12)/100,0,1);
  else if (rule === 'tide') {
    if (f?.tideAt>now) warning = clamp(1-(f.tideAt-now)/(f.pilotId?4.6:2.6),0,1);
    charge = f?.tideUntil>now ? 1 : warning;
  } else if (rule === 'siege' && enemy.frontierPriority) {
    for (const signal of [f?.salvo,f?.flank]) {
      if (!signal || signal.id!==enemy.id || !Number.isFinite(signal.at)
        || !Number.isFinite(signal.until) || signal.until<=signal.at) continue;
      const t = (now-signal.at)/(signal.until-signal.at);
      charge = Math.max(charge,clamp(t,0,1));
    }
    if (!charge) charge = stacks/12;
    warning = charge;
  }
  return {
    id, last, rule, stacks, charge, warning,
    current:id==='sluice'?surgeWarning(state):null,
    bay:id==='airlift'?flightBay(state,enemy):null,
    affinity: enemy.frontierAffinity || null,
    tint: Object.hasOwn(PRISM_COLORS,enemy.frontierAffinity) ? PRISM_COLORS[enemy.frontierAffinity] : 0xe46bf7,
    exposed: finite(enemy.frontierExposedUntil,0)>now,
  };
}

export function sampleEnemy(enemy, alpha, reduced = false, approaching = false, state = null) {
  const x = enemy.x;
  const y = enemy.y;
  const dx = x - finite(enemy.prevX, x);
  const dy = y - finite(enemy.prevY, y);
  const distance = Math.max(0, finite(enemy.strideDistance, 0));
  const travelled = distance - finite(enemy.prevStrideDistance, distance);
  // Towed cars can orbit backwards through part of a turn. The
  // simulation caps this motion and disables knockback while coupled.
  const tow=enemy.frontierCoupled===true &&
    (enemy.frontierTrain==='ram'||enemy.frontierTrain==='gun');
  const limit = clamp(Math.abs(finite(enemy.speed, 30)) * STEP * 4, tow?4:3, 8);
  // A teleport, counterattack, push or load must not streak across the road.
  const continuous = dx * dx + dy * dy <= limit * limit
    && (tow || dy >= -.001) && travelled >= 0 && travelled <= limit;
  const behind = continuous ? 1 - clamp(finite(alpha, 1), 0, 1) : 0;
  const stride = Math.max(0, distance - travelled * behind);
  const seed = Number.isFinite(enemy.stridePhase) ? enemy.stridePhase : actorSeed(enemy.id);
  const length = strideLength(enemy.kind);
  const flying = enemy.layer === 'air';
  const hovering = flying && enemy.attacking && !enemy.statuses?.freeze?.remaining
    && !enemy.statuses?.stun?.remaining && !enemy.statuses?.paralyze?.remaining;
  const hoverSec = Math.max(0,finite(enemy.activeHoverSec,0) - (hovering ? behind*STEP : 0));
  const cycles = seed + stride / length + (flying ? hoverSec * 2.7 : 0);
  const stop = ARENA.fenceY - Math.max(finite(enemy.radius, 12), finite(enemy.range, 0));
  // Settle into a planted stance over the final half stride. Attack motion
  // stays independent of the legs. Flying enemies may hover at range.
  const gait = flying ? 1 : smooth((stop - (y - behind * dy) - .1) / (.55 * length));
  const speed = Math.max(.01, finite(enemy.speed, 1));
  const drift = clamp(finite(enemy.driftVelocity, 0), -speed, speed);
  // New formations retain their heading through freezes and knockback.
  // Older checkpoints derive it from the pre-existing lane drift instead.
  const currentX = clamp(finite(enemy.facingX, drift / Math.hypot(drift,speed)), -1, 1);
  const previousX = clamp(finite(enemy.prevFacingX,currentX), -1, 1);
  const travelX = currentX + (previousX - currentX) * behind;
  const travelY = Math.sqrt(Math.max(0, 1 - travelX * travelX));
  const dawn=enemy.frontier ? dawnPose(state,enemy,finite(state?.time,0)-behind*STEP,approaching) : null;
  const progress = approaching ? smooth(stride / Math.max(1, enemy.speed * 1.35)) : 1;
  return {
    ...enemy, approaching,
    x: x - behind * dx, y: y - behind * dy,
    pose: {
      seed, stride, cycles, cycle: cycles - Math.floor(cycles), attack: attackWeight(enemy,behind),
      visible: progress, gait, motion: gait * (reduced ? .20 : 1),
      travelX, travelY,
      reduced,
      dawn,
      rescue: enemy.frontierPriority ? rescuePose(state,enemy,finite(state?.time,0)-behind*STEP,approaching) : null,
      finale: finaleAppearance(state,enemy,behind,approaching,dawn),
    },
  };
}

// As with the walkers, a projectile is never extrapolated beyond a
// simulation sample. A projectile born this frame has no former position.
// IDs are not stable across restarts, so key records by object identity.
function projectileFrame(items, history, tick, alpha) {
  if (!Array.isArray(items) || items.length===0) return items;
  const result=[];
  for (const p of items) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const info=history.get(p);
    if (!info) {
      history.set(p,{tick,x:p.x,y:p.y,dx:0,dy:0});
      result.push(p);
      continue;
    }
    if (info.tick!==tick) {
      const steps=tick-info.tick;
      const bounded=steps>0 && steps<=12;
      let dx=bounded ? (p.x-info.x)/steps : 0;
      let dy=bounded ? (p.y-info.y)/steps : 0;
      const limit=clamp(finite(p.speed,720)*STEP*1.48,3,24);
      if (dx*dx+dy*dy>limit*limit) { dx=0; dy=0; }
      info.x=p.x; info.y=p.y; info.tick=tick; info.dx=dx; info.dy=dy;
    }
    if (alpha>=1 || (!info.dx && !info.dy)) result.push(p);
    else result.push({...p,x:p.x-info.dx*(1-alpha),y:p.y-info.dy*(1-alpha)});
  }
  return result;
}

// 60 Hz fixed simulation, variable display cadence. Hold the last fraction
// within a tick so clearing the accumulator on pause/draft cannot rewind it.
export function createActorSampler() {
  let run = null;
  let tick = null;
  let fraction = 0;
  let projectiles = new WeakMap();
  return function sampleActors(state, reduced = false) {
    if (!state || !Array.isArray(state.enemies)) return state;
    const advance = finite(state.accumulator, STEP) / STEP;
    const sameTick = run === state && tick === state.tick;
    const held = state.paused || state.hiddenPaused || state.phase !== 'playing'
      || (state.eliteRoulette && !state.eliteRoulette.resolved);
    if (!sameTick) {
      if (run!==state || state.tick<tick) projectiles=new WeakMap();
      tick = state.tick;
      run = state;
      fraction = held ? 1 : clamp(advance, 0, 1);
    } else if (!held) {
      fraction = Math.max(fraction, clamp(advance, 0, 1));
    }
    const actors = [];
    for (const enemy of state.enemies) {
      if (!enemy || !Number.isFinite(enemy.x) || !Number.isFinite(enemy.y)) continue;
      actors.push(sampleEnemy(enemy, fraction, reduced, false, state));
    }
    const arrival = arrivalFor(state);
    const preview = arrival ? sampleEnemy(arrival, fraction, reduced, true, state) : null;
    const layers=sampleImpactLayers(state,actors,preview,reduced);
    return { ...state, enemies: actors, preview, effects:layers.effects, hazards:layers.hazards,
      effectFocus:layers.focus, effectUnderlay:layers.underlay,
      missionView:sampleMission(state,actors,fraction,reduced),
      projectiles:projectileFrame(state.projectiles,projectiles,tick,fraction) };
  };
}

export function footWorldY(enemy, footOffset) {
  return clamp(enemy.y + footOffset, enemy.approaching ? -180 : -24, ARENA.fenceY);
}
