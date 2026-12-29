/** Marked attacks use simulation time and real projectiles. Equipment
 * that shields, deflects or heals the wall works against every volley. */
import { ARENA, clamp, emit } from '../shared.js';
import { launchBarrage } from './frontier-barrage.js';
import { recordResponse } from './frontier-review.js';

export const MIRROR_LIMIT = 4;
export const MIRROR_WARNING = 3.6;

export const living = (e) => e && !e.dead && e.hp > 0;
export const isLeader = (e) => e.isBoss || e.isElite;

export function notice(state, f, id, duration = 1.3) {
  f.notice = id;
  f.noticeUntil = state.time + duration;
}

// The rotating sector records one successful response per five-wave block.
// Achievements are derived from run counters and paid only by settlement.
export function markBlock(f) {
  f.blockMask |= 1 << Math.floor((f.wave - 1) / 5);
}

export function stopSpotter(f, enemy) {
  if (enemy.frontierAuxiliary || enemy.frontierStopped || enemy.frontierFired) return;
  enemy.frontierStopped = true;
  f.stopped = (f.stopped || 0) + 1;
  recordResponse(f, 'spotter');
  markBlock(f);
}

// A single public charge belongs to the battery, not to the next enemy.
// Each repeat adds a cell, each change drains one. Charge stops accumulating
// during Overdrive. Switching elements remains useful after the warning
// starts because a partially drained battery fires a smaller barrage.
export function mirrorHit(state, f, repeat) {
  if (state.overdrive?.activeTimer > 0) return;
  f.echo = clamp((f.echo || 0) + (repeat ? 1 : -1), 0, MIRROR_LIMIT);
  if (f.echoAt && !f.echo) {
    f.echoAt = 0;
    f.interrupts++;
    recordResponse(f, 'discharged');
    notice(state, f, 'cancel');
  } else if (!f.echoAt && f.echo === MIRROR_LIMIT) {
    f.echoAt = state.time + MIRROR_WARNING;
  }
}

export function updateMirror(state, f, overdrive, addProjectile) {
  if (overdrive) {
    if (f.echoAt) {
      f.interrupts++;
      recordResponse(f, 'discharged');
      notice(state, f, 'cancel');
    }
    f.echo = 0;
    f.echoAt = 0;
  } else if (f.echoAt && f.echoAt <= state.time) {
    const hits = 4 + f.echo;
    launchBarrage(state, addProjectile, { x: ARENA.heroX, y: 24 }, hits, .03 * hits);
    f.volleys++;
    recordResponse(f, 'reflected');
    f.echo = 0;
    f.echoAt = 0;
    notice(state, f, 'shell');
  }
}

// Leaders charge a one-shot retaliation. Breaking the visible plates or
// switching damage types clears the clock. No invisible passive wall damage.
export function updateRetaliation(state, f, enemy, addProjectile) {
  if (!enemy.frontierStacks || enemy.frontierDue === -1 || enemy.burrowed || enemy.y < 10) return;
  if (f.rule === 'relay' && enemy.frontierStacks < 4) return;
  if (!enemy.frontierDue) {
    enemy.frontierWindow = f.rule === 'convoy' ? 4.4 : 3.6;
    enemy.frontierDue = state.time + enemy.frontierWindow;
    enemy.frontierPriority = true;
    return;
  }
  if (state.time < enemy.frontierDue) return;
  enemy.frontierDue = -1;
  enemy.frontierPriority = false;
  launchBarrage(state, addProjectile, enemy, enemy.isBoss ? 5 : 3, enemy.isBoss ? .22 : .13);
  f.volleys++;
  recordResponse(f, f.rule === 'convoy' ? 'armorFire' : 'prismFire');
  notice(state, f, 'shell');
}

function armSalvo(state, target, duration) {
  target.frontierPriority = true;
  target.frontierStacks = 1;
  target.frontierArmed = true;
  emit(state, 'telegraph', {
    kind: 'barrage', x: target.x, y: target.y,
    targetX: target.x, targetY: ARENA.fenceY, duration, radius: 32,
  });
  return { id: target.id, at: state.time, until: state.time + duration };
}

function armCrossfire(state, f, primary, duration) {
  // A second operator uses an existing member of the formation. No extra
  // enemy budget, loot or XP. A lone boss can operate both batteries.
  let secondary;
  for (const e of state.enemies) {
    if (e === primary || !living(e) || e.frontierArmed || e.burrowed || e.y < 0 || e.waveNum !== f.wave) continue;
    if (!secondary || isLeader(e) || (e.range && !secondary.range)) secondary = e;
    if (isLeader(e)) break;
  }
  secondary ??= primary;
  if (!isLeader(secondary)) {
    secondary.frontier = f.id;
    secondary.frontierRule = 'siege';
    secondary.frontierAuxiliary = true;
  }
  f.flank = armSalvo(state, secondary, duration + 1.2);
  // The remote gun receives its lock now. Killing the operator alone
  // cannot recall this shot. Hit a marker manually or save Overdrive.
  f.flank.signalX = secondary.x;
  f.flank.jammed = false;
}

function resolveSalvo(state, f, key, target, interrupt, addProjectile) {
  const salvo = f[key];
  if (!salvo) return;
  const delayed = key === 'flank' && salvo.signalX != null;
  if ((target || delayed) && !interrupt && state.time < salvo.until) {
    if (!target) return;
    const ratio = (state.time - salvo.at) / (salvo.until - salvo.at);
    target.frontierPriority = true;
    target.frontierStacks = clamp(Math.ceil(ratio * 12), 1, 12);
    return;
  }
  if (target) {
    target.frontierPriority = false;
    target.frontierStacks = 0;
  }
  if ((!target && !delayed) || interrupt) {
    f.interrupts++;
    if (delayed) {
      recordResponse(f, 'jam');
      if (salvo.jammed) f.manualJams = (f.manualJams || 0) + 1;
    }
    if (target) {
      if (!delayed || target.id !== f.salvo?.id) stopSpotter(f, target);
      target.frontierExposedUntil = state.time + 3;
    }
    notice(state, f, 'cancel');
  } else {
    f.volleys++;
    recordResponse(f, delayed ? 'backup' : 'artillery');
    if (target) target.frontierFired = true;
    notice(state, f, 'shell');
    if (delayed) {
      const source = target || { x: salvo.signalX, y: 24 };
      launchBarrage(state, addProjectile, source, 6, .22);
    } else {
      launchBarrage(state, addProjectile, target, target.isBoss ? 6 : 4, target.isBoss ? .42 : .26);
    }
  }
  f[key] = null;
  f.nextSalvoAt = state.time + 1.5;
}

export function updateSalvos(state, f, candidate, overdrive, addProjectile) {
  if (f.salvo || f.flank) {
    const primary = f.salvo && state.enemies.find(e => e.id === f.salvo.id && living(e));
    const secondary = f.flank && state.enemies.find(e => e.id === f.flank.id && living(e));
    // One charge stops one gun. Cancel the remote lock first, then a
    // surviving primary target can keep its visible marker and progress.
    const jam = f.flank?.jammed;
    const cancelPrimary = overdrive && (!f.flank || jam);
    resolveSalvo(state, f, 'flank', secondary, overdrive || jam, addProjectile);
    resolveSalvo(state, f, 'salvo', primary, cancelPrimary, addProjectile);
  } else if (candidate && state.time >= f.nextSalvoAt) {
    const duration = candidate.frontierFinal ? 3.6 : candidate.isBoss ? 4.5 : 3.9;
    f.salvo = armSalvo(state, candidate, duration);
    if (state.trial) armCrossfire(state, f, candidate, duration);
  }
}
