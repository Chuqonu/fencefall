/** Actual flow motion, resolved at fixed steps. No renderer or pointer
 * coordinate is used as a hit test; every mine must coast into the net. */
import { ARENA, clamp, hashSeed } from '../shared.js';
import { getStageSpec } from '../data/expeditions.js';
import { BACKWASH_SPAN, GATE_XS, GATE_Y, GATE_RADIUS, MINE_START } from '../data/frontier-restart-signals.js';
import { living } from './frontier-artillery.js';
import { launchBarrage } from './frontier-barrage.js';
import { recordResponse } from './frontier-review.js';

export const SLUICE_WAVES = Object.freeze([2, 5, 8, 11, 15, 19]);
const HAND_TIME = 1.5;
const MINE_TIME = 7.2;
const FINAL_TIME = 8.4;
const ORIGIN = ARENA.heroX;
const nearestSide = x => x < ORIGIN - 24 ? -1 : x > ORIGIN + 24 ? 1 : 0;
const atNet = m => Math.abs(m.x - GATE_XS[Number(m.side > 0)]) <= GATE_RADIUS;

export function minePlan(seed, stage, trial, serial) {
  const final = stage === 330 && serial === SLUICE_WAVES.length;
  const backwash = final || (trial && serial % 2 === 0);
  // The first level teaches one predictable east-west pair. Later pairs
  // still contain one of each channel, in a different seeded order.
  const pair = Math.floor((serial - 1) / 2);
  const roll = hashSeed(seed + stage * 257 + pair);
  const east = stage === 321 || (roll & 1) === 1;
  const side = east === (serial % 2 === 1) ? 1 : -1;
  const x = ORIGIN + ((roll >>> 5) % 33 - 16) * side;
  return { side, x, duration: final ? FINAL_TIME : MINE_TIME, backwash, reverse: final ? 4.2 : 3.1 };
}

export function beginSluice(f) {
  if (f.launched !== undefined) return;
  Object.assign(f, {
    launched: 0, mine: null, flow: 0, steered: 0, backwashes: 0, shocks: 0, splash: null, flushed: 0, flushUntil: 0,
  });
}

function launchMine(state, f) {
  const serial = ++f.launched;
  const plan = minePlan(state.seed, state.stageNumber, state.trial, serial);
  const { x, side } = plan;
  const at = state.time;
  f.flow = -side * .24;
  f.mine = {
    id: 'sluice-' + serial, x, prevX: x, y: MINE_START, prevY: MINE_START, radius: 13, side,
    at, until: at + plan.duration, reverseAt: plan.backwash ? at + plan.reverse : 0,
    input: 0, held: 0, locked: false, pumpUntil: 0,
  };
}

/** Manual steering beats bank pumps. Even with no touch input, rapid
 * direct hits on enemies in the lit half can sustain a favorable flow. */
export function pumpBank(state, f, enemy, type, isDot) {
  const m = f.mine;
  if (!m || isDot || m.locked || enemy.y < 0 || nearestSide(enemy.x) !== m.side) return;
  m.pumpUntil = Math.max(m.pumpUntil, state.time + (type === 'electric' ? .44 : .29));
}

function flushTunnels(state, f) {
  // Only surface actors once their silhouette is visible to both cameras.
  // Entry movement still gives them the same lane, timing and full health.
  for (const e of state.enemies) {
    if (!e.burrowed || e.y < 32 || !living(e)) continue;
    e.surfaceTelegraphSent = true;
    e.telegraphTimer = .35;
    e.burrowed = false;
    f.flushed++;
  }
}

function shockBank(state, f, m, damageEnemy) {
  const base = getStageSpec(state.stageNumber).walkerHp;
  const skillId = state.learnedSkills.includes('electro_pierce') ? 'electro_pierce' : 'gun';
  const targets = state.enemies.filter(e => living(e) && !e.burrowed && e.y >= 0 && (e.x - ORIGIN) * m.side > -12)
    .sort((a, b) => b.y - a.y).slice(0, 6);
  for (const e of targets) {
    if (!living(e)) continue;
    f.splash.points.push({ x: e.x, y: e.y });
    const dealt = damageEnemy(state, e, Math.max(1, Math.round(base * 1.35)), {
      skillId, damageType: 'electric', hitsAir: true, isBallistic: false, allowProcs: false, noCrit: true,
    });
    if (dealt > 0) f.shocks++;
  }
}

function resolveMine(state, f, addProjectile, damageEnemy) {
  const m = f.mine;
  f.mine = null;
  f.flow = 0;
  const ok = atNet(m);
  f.splash = {
    x: m.x, y: m.y, side: m.side, ok, points: [], at: state.time, until: state.time + .52,
  };
  if (ok) {
    f.interrupts++;
    if (m.held + 1e-6 >= HAND_TIME) f.steered++;
    if (m.reverseAt && state.time >= m.reverseAt) f.backwashes++;
    recordResponse(f, 'net');
    if (state.stageNumber === 324 || state.stageNumber === 327) {
      f.flushUntil = state.time + 4;
      flushTunnels(state, f);
    }
    if (damageEnemy) shockBank(state, f, m, damageEnemy);
  } else {
    f.volleys++;
    recordResponse(f, 'breach');
    launchBarrage(state, addProjectile, { x: m.x, y: m.y }, state.trial ? 5 : 3, state.trial ? .26 : .14);
  }
}

export function updateSluice(state, f, dt, overdrive, addProjectile, damageEnemy) {
  if (f.flushUntil > state.time) flushTunnels(state, f);
  if (f.splash && f.splash.until <= state.time) f.splash = null;
  if (!f.mine) {
    if (f.splash || !(SLUICE_WAVES[f.launched] <= f.wave)) return;
    launchMine(state, f);
  }
  const m = f.mine;
  m.input = state.manualAim?.active ? nearestSide(state.manualAim.x) : 0;
  if (m.input === m.side) m.held = Math.min(m.until - m.at, m.held + dt);
  if (overdrive || state.overdrive?.activeTimer > 0) m.locked = true;
  const reverse = m.reverseAt && state.time >= m.reverseAt && state.time < m.reverseAt + BACKWASH_SPAN;
  const idle = state.time < m.pumpUntil ? m.side * .84 : -m.side * (state.trial ? .46 : .29);
  const target = m.locked ? m.side : reverse ? -m.side : m.input || idle;
  const response = m.locked || reverse ? 8 : 3;
  f.flow += (target - f.flow) * (1 - Math.exp(-response * dt));
  m.prevX = m.x;
  m.prevY = m.y;
  const rate = m.locked ? 94 : 54;
  m.x = clamp(m.x + f.flow * rate * dt, GATE_XS[0] - 24, GATE_XS[1] + 24);
  m.y = MINE_START + (GATE_Y - MINE_START) * clamp((state.time - m.at) / (m.until - m.at), 0, 1);
  if (state.time >= m.until) resolveMine(state, f, addProjectile, damageEnemy);
}

// A quick kill may beat the timer. Only credit a last mine already inside
// the target lane, after the advertised surge. Wall loss takes precedence.
export function finishSluice(state, f) {
  const m = f.mine;
  if (f.launched === SLUICE_WAVES.length && m && state.time >= m.reverseAt && atNet(m)) resolveMine(state, f);
}

/** Ground units being steered still pay the full path length. Short
 * pauses, knockback and stuns are handled by the movement system first. */
export function steerGround(e, f, travel, stopY) {
  const margin = Math.abs(e.driftAmp || 0);
  const minX = ARENA.enemyMinX + margin;
  const maxX = ARENA.enemyMaxX - margin;
  const room = f.flow > 0 ? maxX - e.driftAnchor : e.driftAnchor - minX;
  const slope = f.flow * .72 * clamp(room / 65, 0, 1);
  const forward = Math.min(stopY - e.y, travel / Math.sqrt(1 + slope * slope));
  const dx = forward * slope;
  e.driftAnchor = clamp(e.driftAnchor + dx, minX, maxX);
  if (!e.driftAmp) e.x = e.driftAnchor;
  if (e.march) e.march.through = Math.max(e.march.through, Math.min(e.march.endY, e.y + forward));
  return e.y + forward;
}

export function sluiceCue(state, f, zh) {
  const m = f.mine;
  const text = (a, b) => zh ? a : b;
  if (!m) {
    if (f.flushUntil > state.time) return {
      label: text('冲出地穴', 'Flooding') + ' ' + (f.flushUntil - state.time).toFixed(1) + 's',
      hint: text('冰系或物理追击', 'Use ice or bullets'), tone: 'success', ratio: (f.flushUntil - state.time) / 4,
    };
    if (!f.splash) return null;
    return f.splash.ok
      ? { label: text('浮雷入网', 'Mine caught'), hint: text('同侧放电', 'Bank discharged'), tone: 'success', ratio: 1 }
      : { label: text('漏网爆炸', 'Mine escaped'), hint: text('下次提早转向', 'Steer earlier'), tone: 'danger', ratio: 0 };
  }
  const side = m.side > 0 ? text('右', 'R') : text('左', 'L');
  const remaining = clamp(m.until - state.time, 0, m.until - m.at);
  const reverse = !m.locked && m.reverseAt && state.time < m.reverseAt + BACKWASH_SPAN;
  const inLane = atNet(m);
  const hint = m.locked ? text('超载锁向', 'Boosted rudder')
    : reverse && m.reverseAt - state.time <= 1.8 ? text('逆流，持续按住', 'Surge! Keep aiming')
    : inLane ? text('保持方向', 'Hold course')
    : m.side > 0 ? text('按住右侧或超载', 'Hold right or boost') : text('按住左侧或超载', 'Hold left or boost');
  return {
    label: text('导雷向', 'Steer ') + side + ' ' + remaining.toFixed(1) + 's',
    hint, tone: (reverse && m.reverseAt - state.time < 1.8) || (!inLane && remaining < 3.4) ? 'danger' : 'info',
    ratio: remaining / (m.until - m.at),
  };
}
