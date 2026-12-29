/**
 * The crystal stores a share of real direct hits. A second ray is steered
 * by aiming or Overdrive. A discharged beam intersects actual live actors,
 * then uses the combat pipeline once per body without triggering proc loops.
 */
import { clamp } from '../shared.js';
import { getStageSpec } from '../data/expeditions.js';
import { isLeader, living } from './frontier-artillery.js';
import { launchBarrage } from './frontier-barrage.js';
import { recordResponse } from './frontier-review.js';

const ready = e => living(e) && !e.burrowed && e.y >= 0;
const find = (s, id) => s.enemies.find(e => e.id === id && ready(e));
const SIGNAL_TIME = 5.4;
const CHARGE = 2.6;
const MAX_HITS = 8;

export function beginRefraction(f) {
  if (f.lensWave !== undefined) return;
  Object.assign(f, {
    lens: null, lensWave: 0, rays: [], reflectedHits: 0, boostedBursts: 0, multiBursts: 0,
    queenUses: 0, nextLens: 0, lastBurst: 0, lastStrong: false,
  });
}

export function refractionWave(stage, wave) {
  return wave % 5 === 0 || wave % 5 === 3 || (stage >= 314 && wave % 5 === 2);
}

function carrier(state, f) {
  if (state.time < f.nextLens || f.wave <= f.lensWave) return null;
  if (!refractionWave(state.stageNumber, f.wave)) return null;
  const regular = f.wave % 5 === 2;
  let reserve;
  for (const e of state.enemies) {
    if (e.waveNum !== f.wave || !e._spawnedInWave || !ready(e)) continue;
    if (state.stageNumber === 320 && f.wave === 20 && !e.isBoss) continue;
    if (e.isBoss && e.y < (state.stageNumber === 320 ? 8 : 22) && e.hp > e.maxHp * .8) continue;
    if (isLeader(e)) return e;
    if (state.time - f.startedAt >= (regular ? 1 : 1.8) && (!reserve || e.hp > reserve.hp)) reserve = e;
  }
  return reserve;
}

function arm(state, f, e) {
  f.lensWave = f.wave;
  f.lastBurst = 0;
  f.lastStrong = false;
  if (e.isBoss && state.stageNumber === 320) f.queenUses++;
  e.frontier = f.id;
  e.frontierRule = f.rule;
  e.frontierCrystal = true;
  e.frontierPriority = true;
  e.frontierStacks = 1;
  e.frontierWindow = SIGNAL_TIME;
  e.frontierDue = state.time + SIGNAL_TIME;
  f.lens = {
    id: e.id, at: state.time, until: e.frontierDue, x: e.x, y: e.y,
    chargeAt: 0, releaseAt: 0, stored: 0, strong: false, wide: false,
    type: 'energy', source: 'gun', targetId: null,
  };
}

function clear(state, f, e) {
  // A crystal may be temporarily hidden during a recoil or burrow. Its
  // carrier must lose the targeting marker even while off the firing line.
  e ??= state.enemies.find(actor => actor.id === f.lens?.id);
  f.lastBurst = 0;
  f.lastStrong = false;
  if (e) {
    e.frontierPriority = false;
    e.frontierCrystal = false;
    e.frontierStacks = 0;
    e.frontierDue = 0;
  }
  f.lens = null;
  f.nextLens = state.time + .8;
}

export function captureLight(state, f, e, damage, type, skill, dot) {
  const l = f.lens;
  if (!l || e.id !== l.id || dot || state.time >= l.until || !(damage > 0)) return;
  if (!l.chargeAt) {
    l.chargeAt = state.time;
    l.releaseAt = Math.min(l.until, state.time + (f.queenUses === 1 ? .95 : CHARGE));
    l.source = state.learnedSkills?.includes(skill) ? skill : 'gun';
  }
  l.stored = Math.min(getStageSpec(state.stageNumber).walkerHp * 3, l.stored + .65 * damage);
  if (type === 'energy' || type === 'electric') l.wide = true;
  if (type === 'electric') l.type = 'electric';
  if ((skill === 'gun' && state.manualAim?.active) || state.overdrive?.activeTimer > 0) l.strong = true;
  l.x = e.x;
  l.y = e.y;
}

// With no pointer, prefer the opposite edge of the active group. Aiming
// near another enemy can redirect the outgoing beam through its lane.
function receiver(state, l, side = 0) {
  if (l.echo && !side) {
    const queen = find(state, l.queen);
    if (queen) return queen;
  }
  const aim = state.manualAim;
  let target, best = -Infinity;
  for (const e of state.enemies) {
    if (e.id === l.id || !ready(e)) continue;
    const dx = e.x - l.x;
    const dy = Math.abs(e.y - l.y);
    if (Math.abs(dx) < 14 || dy > 152 || (side && dx * side <= 0)) continue;
    const guided = !side && aim?.active && Math.hypot(e.x - aim.x, e.y - aim.y) < 42;
    const score = Math.abs(dx) - .65 * dy + (guided ? 400 : 0) + (e.isElite ? 6 : 0);
    if (score > best) { target = e; best = score; }
  }
  return target;
}

function castRay(state, f, l, target, damageEnemy) {
  const dx = target.x - l.x, dy = target.y - l.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < 1) return 0;
  const radius = (state.trial ? 4 : 10) + (l.wide ? 9 : 0) + (l.strong ? 5 : 0);
  const candidates = [];
  for (const e of state.enemies) {
    if (e.id === l.id || !ready(e) || (e !== target && (e.x - l.x) * dx <= 0)) continue;
    const t = clamp(((e.x - l.x) * dx + (e.y - l.y) * dy) / lengthSq, 0, 1);
    if (Math.hypot(l.x + t * dx - e.x, l.y + t * dy - e.y) <= e.radius + radius) {
      candidates.push({ e, t });
    }
  }
  candidates.sort((a, b) => a.t - b.t);
  f.rays.push({
    x0: l.x, y0: l.y, x1: target.x, y1: target.y, type: l.type, strong: l.strong,
    at: state.time, until: state.time + .44,
  });
  let hits = 0;
  for (let i = 0; i < Math.min(MAX_HITS, candidates.length); i++) {
    const { e } = candidates[i];
    if (!ready(e)) continue;
    const shield = e.hitShield;
    const dealt = damageEnemy(state, e, Math.max(1, Math.round(l.stored * (l.strong ? 1.3 : 1))), {
      skillId: l.source, damageType: l.type, hitsAir: true, isBallistic: false, allowProcs: false, noCrit: true,
    });
    if (dealt > 0 || e.hitShield < shield) hits++;
  }
  return hits;
}

function discharge(state, f, e, target, damageEnemy) {
  const l = f.lens;
  // Detach before damage, which can kill the receiver and split minions.
  clear(state, f, e);
  if (!target || !damageEnemy) return;
  const other = l.strong && receiver(state, l, target.x > l.x ? -1 : 1);
  let hits = castRay(state, f, l, target, damageEnemy);
  if (other && ready(other)) hits += castRay(state, f, l, other, damageEnemy);
  if (hits === 0) return;
  f.interrupts++;
  f.reflectedHits += hits;
  if (l.strong) f.boostedBursts++;
  if (hits >= 3) f.multiBursts++;
  f.lastBurst = hits;
  f.lastStrong = l.strong;
  recordResponse(f, 'reflectedBeam');
  if (state.stageNumber === 320 && f.queenUses === 1) {
    // The queen's second facet travels to the actual receiver. Its
    // return ray can turn the first shot back on the boss.
    f.queenUses++;
    const at = state.time;
    f.lens = {
      id: target.id, echo: true, queen: l.id, targetId: l.id, x: target.x, y: target.y,
      at, until: at + SIGNAL_TIME, chargeAt: at, releaseAt: at + CHARGE,
      source: l.source, stored: Math.max(1, l.stored * .7), type: l.type, wide: true, strong: l.strong,
    };
    if (living(target)) {
      target.frontier = f.id;
      target.frontierRule = f.rule;
      target.frontierCrystal = target.frontierPriority = true;
      target.frontierStacks = 1;
      target.frontierDue = f.lens.until;
      target.frontierWindow = SIGNAL_TIME;
    }
  }
}

export function updateRefraction(state, f, overdrive, addProjectile, damageEnemy) {
  if (f.rays.length && f.rays[0].until <= state.time) f.rays.length = 0;
  if (!f.lens) {
    const e = carrier(state, f);
    if (!e) return;
    arm(state, f, e);
  }
  const l = f.lens;
  const e = find(state, l.id);
  if (e) { l.x = e.x; l.y = e.y; }
  const target = receiver(state, l);
  l.targetId = target?.id ?? null;
  if (overdrive || state.overdrive?.activeTimer > 0) l.strong = true;
  if (l.chargeAt) {
    // The crystal remains for its short discharge even if its carrier
    // dies, leaving a readable aiming window for high-damage loadouts.
    const aim = state.manualAim;
    if (aim?.active && target && (Math.hypot(target.x - aim.x, target.y - aim.y) <= 46
        || Math.hypot(l.x - aim.x, l.y - aim.y) <= 46)) l.strong = true;
    if (state.time >= l.releaseAt && l.echo && state.trial && !l.strong) {
      f.volleys++;
      recordResponse(f, 'mirrorFire');
      launchBarrage(state, addProjectile, l, 5, .28);
      clear(state, f, e);
    } else if (state.time >= l.releaseAt && (target || state.time >= l.until)) {
      discharge(state, f, e, target, damageEnemy);
    }
  } else if (!e) clear(state, f);
  else if (state.time >= l.until) {
    f.volleys++;
    recordResponse(f, 'mirrorFire');
    launchBarrage(state, addProjectile, e, 4, .2);
    clear(state, f, e);
  }
}

export function refractionCue(state, f, zh) {
  const tr = (a, b) => zh ? a : b;
  const cue = (label, hint, ratio, tone = 'info') => ({ label, hint, ratio: clamp(ratio, 0, 1), tone });
  const l = f.lens;
  if (l) {
    const charged = l.chargeAt > 0;
    const deadline = charged && (l.targetId || l.echo) ? l.releaseAt : l.until;
    const remaining = Math.max(0, deadline - state.time);
    if (l.echo) {
      const danger = state.trial && !l.strong;
      return cue(tr('回光', 'Echo') + ' ' + remaining.toFixed(1) + 's',
        danger ? tr('手瞄或超载逆转', 'Aim or boost now') : tr('回射蜂后', 'Return to queen'),
        remaining / CHARGE, danger ? 'danger' : 'info');
    }
    const title = !charged ? tr('晶体', 'Crystal') : l.strong ? tr('增强折光', 'Boosted') : tr('蓄光', 'Charged');
    const hint = !charged ? tr('直接命中携晶者', 'Hit the carrier')
      : !l.targetId ? tr('等待侧翼入场', 'Waiting for flank')
      : l.strong ? tr('瞄准侧翼引导', 'Aim at the flank') : tr('手瞄或超载增强', 'Aim or boost');
    const window = charged ? Math.max(.01, deadline - l.chargeAt) : SIGNAL_TIME;
    return cue(title + ' ' + remaining.toFixed(1) + 's', hint, remaining / window, charged ? 'info' : 'danger');
  }
  if (f.lastBurst && state.time < f.nextLens + .65) {
    return cue(tr('折射命中 ', 'Ray hits ') + f.lastBurst, f.lastStrong ? tr('光束已增强', 'Boosted beam') : tr('电或能量加宽', 'Volt widens rays'), 1, 'success');
  }
  return null;
}
