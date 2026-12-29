/**
 * Enemy supply pods can be captured in flight. Aiming at a falling pod
 * takes over its controls. Aim at the intended landing point afterwards.
 * The indicator and the actual blast follow the same world-space arc.
 */
import { ARENA, clamp } from '../shared.js';
import {
  POD_CAPTURE_TIME, POD_GUIDE_TIME, POD_LOCK_TIME, POD_BLAST_RADIUS,
} from '../data/frontier-restart-signals.js';
import { getStageSpec } from '../data/expeditions.js';
import { living } from './frontier-artillery.js';
import { recordResponse } from './frontier-review.js';

export const CAPTURE_TIME = POD_CAPTURE_TIME;
export const GUIDE_TIME = POD_GUIDE_TIME;
export const RIG_TIME = 3.8;
export const FALL_TIME = 3.2;
export const DROP_RADIUS = POD_BLAST_RADIUS;
const FINAL_SET = POD_LOCK_TIME;
export const rigDuration = (queen, ordinal) => queen && ordinal === 1 ? .95 : RIG_TIME;
export const fallDuration = (queen, ordinal) => queen && ordinal === 1 ? 2.65 : FALL_TIME;
const ready = e => living(e) && !e.burrowed && e.y >= 0;
const find = (state, id) => state.enemies.find(e => e.id === id && ready(e));
const xBound = x => clamp(x, 16, ARENA.width - 16);
const yBound = y => clamp(y, 16, ARENA.fenceY - 30);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const cockpit = (e, side) => xBound(e.x + side * (e.isBoss ? 19 : 9));

export function beginAirlift(f) {
  if (f.podCount !== undefined) return;
  Object.assign(f, {
    pod: null, burst: null, liftWave: 0, podAt: 0, podCount: 0, queenPods: 0,
    podHits: 0, podVictims: 0, podGuided: 0, podClusters: 0, podShields: 0,
  });
}

export function airliftWave(stage, wave) {
  return wave % 5 === 3 || (stage >= 334 && wave % 5 === 0);
}

function carrier(state, f) {
  if (state.time < f.podAt || !airliftWave(state.stageNumber, f.wave)) return null;
  const finale = state.stageNumber === 340 && f.wave === 20;
  if (f.liftWave === f.wave && !(finale && f.queenPods === 1)) return null;
  let reserve;
  for (const e of state.enemies) {
    if (e.layer !== 'air' || !e._spawnedInWave || e.waveNum !== f.wave || !ready(e)) continue;
    if (finale && (!e.isBoss || (e.y < 4 && e.hp > .85 * e.maxHp))) continue;
    if (e.isElite || e.isBoss) return e;
    if (state.time - f.startedAt > 1 && (!reserve || e.hp > reserve.hp)) reserve = e;
  }
  return reserve;
}

function lift(state, f, e) {
  const queen = e.isBoss && state.stageNumber === 340;
  if (queen) f.queenPods++;
  const side = queen ? (f.queenPods === 1 ? -1 : 1) : e.x > ARENA.heroX ? -1 : 1;
  const x = cockpit(e, side);
  const y = yBound(e.y + 15);
  const at = state.time;
  const need = state.trial ? 7 : state.stageNumber <= 333 ? 2 : 4;
  f.liftWave = f.wave;
  f.podCount++;
  f.pod = {
    id: 'drop-' + f.podCount, carrierId: e.id, queen, side, phase: 'lift',
    x, y, prevX: x, prevY: y, radius: 12, blastRadius: DROP_RADIUS,
    targetX: x, targetY: yBound(y + 112),
    armed: false, guided: false, charge: 0, need, jam: 0, guide: 0,
    at, until: at + rigDuration(queen, f.queenPods),
  };
  e.frontier = f.id;
  e.frontierRule = f.rule;
  e.frontierPayload = true;
  e.frontierPriority = true;
  e.frontierDue = f.pod.until;
  e.frontierWindow = f.pod.until - at;
  e.frontierStacks = need;
  e.frontierStripAt = 0;
}

function capture(p, e) {
  p.armed = true;
  p.charge = p.need;
  if (e) {
    e.frontierStacks = 0;
    e.frontierPriority = false;
  }
}

export function strikeCarrier(state, f, enemy, type, skill, dot) {
  const p = f.pod;
  if (!p || p.phase !== 'lift' || p.carrierId !== enemy.id || p.armed || dot) return;
  const aimed = skill === 'gun' && state.manualAim?.active;
  if (aimed || state.overdrive?.activeTimer > 0) return capture(p, enemy);
  if (state.time < enemy.frontierStripAt) return;
  enemy.frontierStripAt = state.time + .22;
  p.charge = Math.min(p.need, p.charge + (type === 'electric' || skill === 'gun' ? 2 : 1));
  enemy.frontierStacks = p.need - p.charge;
  if (p.charge >= p.need) capture(p, enemy);
}

function drop(state, f, p, carrier) {
  if (!carrier && !state.trial) capture(p);
  const previous = carrier || state.enemies.find(e => e.id === p.carrierId);
  if (previous) {
    previous.frontierPayload = previous.frontierPriority = false;
    previous.frontierDue = previous.frontierStacks = 0;
  }
  p.phase = 'drop';
  p.at = state.time;
  p.until = p.at + fallDuration(p.queen, f.queenPods);
  // Unguided cargo initially falls toward the nearest squad in front of
  // the carrier. Ground units can move away before the pod comes down.
  let best, distance = 128;
  for (const e of state.enemies) {
    if (!ready(e) || e.id === p.carrierId) continue;
    const d = Math.hypot(e.x - p.targetX, e.y - p.targetY);
    if (d < distance) { best = e; distance = d; }
  }
  if (best) {
    p.targetX = xBound(best.x);
    p.targetY = yBound(best.y + 60);
  }
}

// Red supply parachutes track an ally, but lock before impact just like
// guided bombs. Early capture changes their destination on the next tick.
function supplyTarget(state, p) {
  let best, nearest = Infinity;
  for (const e of state.enemies) {
    if (!ready(e) || e.isBoss || e.hitShield >= 8) continue;
    const d = Math.hypot(e.x - p.targetX, e.y - p.targetY) + (e.layer === 'air' ? 35 : 0);
    if (d < nearest) { nearest = d; best = e; }
  }
  if (best) p.receiver = best.id;
  return best;
}

function aimCircle(p, x, y, speed, dt) {
  const dx = xBound(x) - p.targetX;
  const dy = yBound(y) - p.targetY;
  const step = Math.min(1, speed * dt / Math.max(1, Math.hypot(dx, dy)));
  p.targetX = xBound(p.targetX + dx * step);
  p.targetY = yBound(p.targetY + dy * step);
}

function fly(state, p, dt) {
  const remaining = Math.max(0, p.until - state.time);
  const aim = state.manualAim;
  if (!p.armed && remaining > FINAL_SET) {
    const escort = (p.receiver && find(state, p.receiver)) || supplyTarget(state, p);
    if (escort) aimCircle(p, escort.x, escort.y + 16, 152, dt);
  }
  if (aim?.active && remaining > FINAL_SET) {
    if (!p.armed) {
      if (dist(p, aim) < 56) p.jam = Math.min(CAPTURE_TIME, p.jam + dt);
      if (p.jam + 1e-6 >= CAPTURE_TIME) capture(p);
    } else {
      p.guide = Math.min(GUIDE_TIME, p.guide + dt);
      if (p.guide + 1e-6 >= GUIDE_TIME) p.guided = true;
      // The projected circle cannot teleport even if the player skips
      // across the full screen. Freeze its position before the impact.
      aimCircle(p, aim.x, aim.y, 240, dt);
    }
  }
  // Time-to-go guidance is independent of drawing fps and of the camera.
  const mix = dt / (remaining + dt);
  p.x += (p.targetX - p.x) * mix;
  p.y += (p.targetY - p.y) * mix;
}

function impact(state, f, p, damageEnemy) {
  f.pod = null;
  f.podAt = state.time + .65;
  const { x, y, armed, guided, blastRadius: radius } = p;
  f.burst = { x, y, armed, guided, radius, hits: 0, at: state.time, until: state.time + .48 };
  const targets = state.enemies.filter(e => ready(e) && dist(e, p) <= radius + e.radius)
    .sort((a, b) => dist(a, p) - dist(b, p));
  if (!armed) {
    f.volleys++;
    recordResponse(f, 'armorDrop');
    let supplied = 0;
    for (const e of targets) {
      if (e.isBoss || e.hitShield >= 8) continue;
      e.hitShield = Math.min(8, e.hitShield + (state.trial ? 5 : 3));
      e.maxHitShield = Math.max(e.maxHitShield, e.hitShield);
      f.podShields++;
      if (++supplied >= 6) break;
    }
    f.burst.hits = supplied;
    return;
  }
  f.interrupts++;
  recordResponse(f, 'podRecovery');
  const base = getStageSpec(state.stageNumber).walkerHp;
  const skillId = state.learnedSkills.includes('thermobaric') ? 'thermobaric' : 'gun';
  let hits = 0;
  if (damageEnemy) for (const e of targets.slice(0, 12)) {
    if (!living(e)) continue;
    const shield = e.hitShield;
    const dealt = damageEnemy(state, e, Math.max(1, Math.round(base * (guided ? 1.85 : 1.25))), {
      skillId, damageType: 'fire', hitsAir: true, isBallistic: false, allowProcs: false, noCrit: true,
    });
    if (dealt > 0 || e.hitShield < shield) hits++;
  }
  f.burst.hits = hits;
  if (!hits) return;
  f.podHits++;
  f.podVictims += hits;
  if (guided) f.podGuided++;
  if (hits >= 3) f.podClusters++;
}

export function updateAirlift(state, f, dt, overdrive, damageEnemy) {
  if (f.burst && state.time >= f.burst.until) f.burst = null;
  if (!f.pod) {
    const e = carrier(state, f);
    if (!e) return;
    lift(state, f, e);
  }
  const p = f.pod;
  p.prevX = p.x;
  p.prevY = p.y;
  const e = p.phase === 'lift' && find(state, p.carrierId);
  if (overdrive || state.overdrive?.activeTimer > 0) capture(p, e);
  if (p.phase === 'lift') {
    if (e) {
      p.x = cockpit(e, p.side);
      p.y = yBound(e.y + 15);
      p.targetX = p.x;
      p.targetY = yBound(p.y + 112);
    }
    if (!e || p.armed || e.y >= 135 || state.time >= p.until) drop(state, f, p, e);
  } else {
    fly(state, p, dt);
    if (state.time >= p.until) impact(state, f, p, damageEnemy);
  }
}

export function airliftCue(state, f, zh) {
  const p = f.pod;
  const tr = (a, b) => zh ? a : b;
  if (!p) {
    const b = f.burst;
    if (!b) return null;
    return {
      label: b.armed ? tr('炸弹落地', 'Bomb impact') : tr('补给落地', 'Enemy supply'),
      hint: b.armed ? tr('投弹命中 ', 'Bomb hits ') + b.hits : tr('敌军获盾 ', 'Shielded ') + b.hits,
      tone: b.armed ? 'success' : 'danger', ratio: 1,
    };
  }
  const lift = p.phase === 'lift';
  const left = Math.max(0, p.until - state.time);
  const hint = p.armed ? left <= FINAL_SET ? tr('即将引爆', 'Impact soon') : tr('按住敌群投弹', 'Aim at a group')
    : lift ? tr('瞄准运载机或超载', 'Aim at flier or boost') : tr('按住红舱或超载', 'Hold pod or boost');
  const title = lift && !p.armed ? tr('夺舱 ×', 'Locks ×') + (p.need - p.charge)
    : p.armed ? tr('我方炸弹', 'Bomb') : tr('护盾舱', 'Shield pod');
  return { label: title + ' ' + left.toFixed(1) + 's', hint, tone: p.armed ? 'info' : 'danger',
    ratio: clamp(left / (p.until - p.at), 0, 1) };
}
