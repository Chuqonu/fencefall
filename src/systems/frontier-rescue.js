/**
 * A friendly vehicle travels against the enemy stream. Its identity is
 * outside state.enemies, so shots, target selection, victory and rewards
 * cannot mistake it for another hostile. All timers are simulation time.
 */
import { clamp } from '../shared.js';
import { RESCUE_START_Y, RESCUE_EXIT_Y, RESCUE_FLASH, RESCUE_REPAIR } from '../data/frontier-restart-signals.js';
import { isIncapacitated } from './status.js';
import { living, isLeader } from './frontier-artillery.js';
import { launchBarrage } from './frontier-barrage.js';
import { recordResponse } from './frontier-review.js';

const LANES = [84, 180, 276];
const DISTANCE = RESCUE_START_Y - RESCUE_EXIT_Y;
const leg = wave => Math.ceil(wave / 5);
const active = t => t && (t.status === 'moving' || t.status === 'blocked');
const find = (s, id) => s.enemies.find(e => e.id === id && living(e));
const ease = t => t * t * (3 - 2 * t);

function dispatch(state, f) {
  const index = f.dispatched++;
  const line = (state.stageNumber + index) % 3;
  const from = LANES[line];
  const to = LANES[state.stageNumber <= 302 ? line : (line + (index % 2 ? 2 : 1)) % 3];
  const hp = state.trial ? 2 : state.stageNumber <= 303 ? 4 : 3;
  f.truck = {
    id: 'truck-' + (index + 1), ally: true, leg: index + 1,
    x: from, y: RESCUE_START_Y, prevX: from, prevY: RESCUE_START_Y, from, to, radius: 16,
    hp, maxHp: hp, status: 'moving', strideDistance: 0, prevStrideDistance: 0,
    flashTimer: 0, repairTimer: 0, guardUntil: 0, expireAt: 0,
  };
}

export function beginEscort(state, f) {
  if (f.dispatched === undefined) {
    Object.assign(f, {
      truck: null, hook: null, dispatched: 0, delivered: 0, lost: 0, bumps: 0,
      hookWave: 0, hookMisses: 0, activeCuts: 0, crabCut: false, supportUntil: 0,
      hazard: null, braces: 0, repaired: 0,
    });
  }
  if (!f.truck && f.dispatched < leg(f.wave)) dispatch(state, f);
}

// Show a single projected collision. Reuse the real enemy as the aim
// point and clear the priority flag when the road is free or a hook snaps.
function warn(state, f, e) {
  if (f.hazard?.id === e?.id) return;
  const old = f.hazard && find(state, f.hazard.id);
  if (old && old.id !== f.hook?.id) old.frontierPriority = false;
  f.hazard = e ? { id: e.id, at: state.time } : null;
  if (e) e.frontierPriority = true;
}

function repair(f) {
  const t = f.truck;
  if (t.hp < t.maxHp) {
    t.hp++;
    f.repaired++;
  }
  t.repairTimer = RESCUE_REPAIR;
}

function brace(state, f, e) {
  const t = f.truck;
  e.rescueContact = t.leg;
  t.guardUntil = Math.max(t.guardUntil, state.time + 2.4);
  f.braces++;
  recordResponse(f, 'roadBlock');
  t.repairTimer = RESCUE_REPAIR;
  warn(state, f, null);
}

function collisionTime(t, e) {
  const gap = t.y - e.y;
  if (gap < -6 || gap > 175 || e.y < 0) return Infinity;
  const eta = Math.max(0, (gap - e.radius - t.radius) / (e.speed + 20));
  if (eta > 2.8) return Infinity;
  const ahead = clamp((RESCUE_START_Y - t.y + eta * 20) / DISTANCE, 0, 1);
  const roadX = t.from + (t.to - t.from) * ease(ahead);
  const incomingX = e.x + (e.facingX || 0) * eta * e.speed;
  return Math.abs(roadX - incomingX) <= e.radius + t.radius + 12 ? eta : Infinity;
}

function deliver(state, f) {
  const t = f.truck;
  if (!active(t) || t.hp <= 0 || state.fence.hp <= 0) return;
  warn(state, f, null);
  t.status = 'safe';
  t.expireAt = state.time + 1.2;
  t.repairTimer = RESCUE_REPAIR;
  f.delivered++;
  recordResponse(f, 'truckSafe');
  f.supportUntil = state.time + 6;
  const wall = state.fence;
  wall.immunityHits = Math.min(1000, (wall.immunityHits || 0) + 1);
  wall.maxImmunityHits = Math.max(wall.immunityHits, wall.maxImmunityHits || 0);
}

function release(state, f, e, saved) {
  const h = f.hook;
  if (!h) return;
  if (e) {
    e.frontierStacks = 0;
    e.frontierPriority = false;
    e.frontierDue = 0;
    if (saved) e.frontierExposedUntil = state.time + 2.5;
  }
  if (active(f.truck)) f.truck.status = 'moving';
  if (saved) {
    f.interrupts++;
    if (h.assisted) {
      f.activeCuts++;
      repair(f);
      if (h.crab) f.crabCut = true;
    }
    recordResponse(f, 'hookCut');
    f.truck.repairTimer = RESCUE_REPAIR;
    f.truck.guardUntil = Math.max(f.truck.guardUntil, state.time + 1.2);
  }
  f.hook = null;
}

function strike(state, f, e, loss, addProjectile) {
  const t = f.truck;
  t.hp = Math.max(0, t.hp - loss);
  t.flashTimer = RESCUE_FLASH;
  t.guardUntil = state.time + 2.1;
  warn(state, f, null);
  if (t.hp > 0) return;
  if (f.hook) release(state, f, find(state, f.hook.id), false);
  t.status = 'lost';
  t.expireAt = state.time + 1.2;
  f.lost++;
  f.volleys++;
  recordResponse(f, 'truckLost');
  launchBarrage(state, addProjectile, e, 4, .24);
}

function attach(state, f, e) {
  const crab = state.stageNumber === 310 && e.isBoss;
  const need = crab && state.trial ? 7 : e.isBoss || state.trial ? 6 : 4;
  const duration = e.isBoss ? 5.2 : 4.4;
  f.hook = {
    id: e.id, at: state.time, until: state.time + duration,
    need, hits: 0, assisted: false, crab,
  };
  f.hookWave = e.waveNum;
  warn(state, f, null);
  f.truck.status = 'blocked';
  f.truck.guardUntil = Math.max(f.truck.guardUntil, state.time + 2.2);
  e.frontierPriority = true;
  e.frontierStacks = need;
  e.frontierDue = f.hook.until;
  e.frontierWindow = duration;
  e.frontierStripAt = 0;
  e.frontierArmed = true;
}

// Every build can sever the line. Control weapons strip twice as much.
// Keep the final claw visible against passive hits at 3×. Direct manual
// fire and Overdrive can always interrupt before the next segment opens.
export function escortDamage(state, f, e, amount, type, skill, dot) {
  if (state.time < f.supportUntil) amount *= 1.2;
  if (state.time < e.frontierExposedUntil) amount *= 1.25;
  if (!dot && f.hazard?.id === e.id && ((skill === 'gun' && state.manualAim?.active)
      || state.overdrive?.activeTimer > 0)) brace(state, f, e);
  const h = f.hook;
  if (!h || h.id !== e.id) return amount;
  if (!dot) {
    const gun = skill === 'gun';
    const aimed = gun && state.manualAim?.active;
    if (aimed || state.overdrive?.activeTimer > 0) h.assisted = true;
    const paced = h.crab && state.trial && !aimed && state.time < h.at + h.hits * .55;
    if (!paced && state.time >= e.frontierStripAt) {
      const hit = aimed ? 3 : gun || type === 'ice' || type === 'electric' ? 2 : 1;
      h.hits += hit;
      e.frontierStripAt = state.time + (aimed ? .15 : .35);
      e.frontierStacks = Math.max(0, h.need - h.hits);
    }
  }
  if (h.hits >= h.need || amount >= e.hp) release(state, f, e, true);
  return amount;
}

function updateHook(state, f, overdrive, addProjectile) {
  const h = f.hook;
  if (h) {
    const e = find(state, h.id);
    if (!e) release(state, f, null, true);
    else if (overdrive) {
      h.assisted = true;
      release(state, f, e, true);
    } else if (state.time >= h.until) {
      release(state, f, e, false);
      f.hookMisses++;
      recordResponse(f, 'hookStrike');
      strike(state, f, e, 2, addProjectile);
    }
    return;
  }
  if (f.hookWave >= f.wave || f.truck.leg !== leg(f.wave)) return;
  for (const e of state.enemies) {
    if (!isLeader(e) || !living(e) || e.burrowed || e.y < 0 || e.frontierArmed
        || e.waveNum !== f.wave || e.frontierRule !== 'rescue') continue;
    if (e.isBoss && e.y < 34 && e.hp > e.maxHp * .83 && state.time - (state.systems.waves?.bossAt ?? f.startedAt) < 2.6) continue;
    attach(state, f, e);
    return;
  }
}

function move(state, f, t, dt) {
  const hold = state.stageNumber === 310 && t.leg === 4 && f.hookWave < 20;
  const speed = f.wave > t.leg * 5 ? 55 : t.leg === 4 ? 15.5 : 20;
  const next = Math.max(hold ? 136 : RESCUE_EXIT_Y, t.y - speed * dt);
  const fraction = (RESCUE_START_Y - next) / DISTANCE;
  t.x = t.from + (t.to - t.from) * ease(fraction);
  t.y = next;
  t.strideDistance += Math.hypot(t.x - t.prevX, t.y - t.prevY);
}

export function updateEscort(state, f, dt, overdrive, addProjectile) {
  const t = f.truck;
  if (!t) {
    if (f.dispatched < leg(f.wave)) dispatch(state, f);
    return;
  }
  t.prevX = t.x;
  t.prevY = t.y;
  t.prevStrideDistance = t.strideDistance;
  t.flashTimer = Math.max(0, t.flashTimer - dt);
  t.repairTimer = Math.max(0, t.repairTimer - dt);
  if (!active(t)) {
    if (state.time >= t.expireAt) f.truck = null;
    return;
  }
  if (overdrive) {
    const threat = f.hazard && find(state, f.hazard.id);
    if (threat) brace(state, f, threat);
    repair(f);
    t.guardUntil = Math.max(t.guardUntil, state.time + 2.8);
  }
  updateHook(state, f, overdrive, addProjectile);
  if (!active(t)) return;
  if (t.status === 'moving') move(state, f, t, dt);
  let threat, earliest = Infinity;
  if (state.time >= t.guardUntil) {
    for (const e of state.enemies) {
      if (!living(e) || e.burrowed || e.layer === 'air' || e.rescueContact === t.leg
          || isIncapacitated(e)) continue;
      if (Math.abs(t.y - e.y) <= e.radius + t.radius
          && Math.hypot(t.x - e.x, t.y - e.y) <= e.radius + t.radius) {
        e.rescueContact = t.leg;
        f.bumps++;
        strike(state, f, e, 1, addProjectile);
        threat = null;
        break;
      }
      if (!f.hook) {
        const eta = collisionTime(t, e);
        if (eta < earliest) {
          earliest = eta;
          threat = e;
        }
      }
    }
  }
  warn(state, f, threat);
  if (t.y <= RESCUE_EXIT_Y && t.status === 'moving') deliver(state, f);
}

export function finishEscort(state, f) {
  if (f.truck?.leg !== 4 || !active(f.truck) || !f.truck.hp) return;
  if (f.hook) release(state, f, null, true);
  deliver(state, f);
}

export function escortCue(state, f, zh) {
  const t = f.truck;
  const tr = (a, b) => zh ? a : b;
  const cue = (label, hint, ratio, tone = 'info') => ({ label, hint, ratio: clamp(ratio, 0, 1), tone });
  if (f.hook) {
    const h = f.hook;
    const time = Math.max(0, h.until - state.time);
    const title = h.crab ? tr('巨钳', 'Claw') : tr('拖钩', 'Hook');
    return cue(title + ' ×' + (h.need - h.hits) + ' · ' + time.toFixed(1) + 's',
      tr('集火或超载解钩', 'Focus or boost'), time / (h.until - h.at), 'danger');
  }
  if (f.hazard) return cue(tr('撞击预警 ', 'Collision ') + t.hp + '/' + t.maxHp,
    tr('手瞄标记或超载', 'Aim or boost'), t.hp / t.maxHp, 'danger');
  if (t?.status === 'lost') return cue(tr('抢修车损坏', 'Truck lost'), tr('敌人开炮', 'Salvo incoming'), 0, 'danger');
  if (state.time < f.supportUntil) {
    const left = f.supportUntil - state.time;
    return cue(tr('送达 ', 'Delivered ') + f.delivered + '/4', tr('免伤 +1 · 火力 +20%', 'Block +1 · DMG +20%'), left / 6, 'success');
  }
  if (!t) return cue(tr('送达 ', 'Delivered ') + f.delivered + '/4', tr('清空下一段路', 'Clear the next lane'), f.delivered / 4);
  const progress = clamp((RESCUE_START_Y - t.y) / DISTANCE, 0, 1);
  const label = tr('抢修车 ', 'Truck ') + t.leg + '/4';
  const hint = state.stageNumber === 310 && t.leg === 4 && f.hookWave < 20
    ? tr('留超载解巨钳', 'Save boost for claw')
    : tr('耐久 ', 'Hull ') + t.hp + '/' + t.maxHp + ' · ' + Math.floor(progress * 100) + '%';
  return cue(label, hint, progress, t.hp === 1 ? 'danger' : 'info');
}
