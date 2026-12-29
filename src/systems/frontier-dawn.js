/**
 * S261–300. The four directors share live enemies, projectile budgets and
 * the simulation clock. A bridge escort is a member of the wave, a moving
 * beam is one coordinate, and threshold crossings are consumed once.
 */
import { TRACKS, BEAM_RADIUS, isCoreRelayWave, railArmsOnEntry } from '../data/frontier-signals.js';
import { ARENA, emit } from '../shared.js';
import { isLeader, living, markBlock, notice } from './frontier-artillery.js';
import { launchBarrage } from './frontier-barrage.js';
import { recordResponse } from './frontier-review.js';

const MODULE = { tether: 1, beacon: 2, rail: 4 };
const PULSE_COST = 4;
const CORE_BEAT = 1.1;
const HIT_GAP = .14;
const ready = e => living(e) && !e.burrowed && e.y >= 0;
const find = (state, id) => state.enemies.find(e => e.id === id && living(e));
const sameSector = (f, e) => e.frontierRule === f.rule
  && (f.id !== 'citadel' || Math.ceil(e.waveNum / 5) === Math.ceil(f.wave / 5));

export function enterDawnRule(state, f) {
  if (f.id === 'citadel') {
    f.modules ??= 7;
    f.sectorScore = 0;
    f.quota = state.stageNumber >= 298 ? 2 : 1;
  }
  f.link = null;
  f.beamX = null;
  f.pulse = null;
  f.nextPulseAt = 0;
  for (const e of state.enemies) {
    if (e.frontierCarrier) e.frontierCarrier = false;
    if (e.frontierRevealed === false) e.frontierRevealed = true;
  }
}

export function bindDawnEnemy(state, enemy) {
  if (enemy.frontierRule === 'rail') {
    enemy.frontierCarrier = true;
    const warnedOnEntry = railArmsOnEntry(state.stageNumber, enemy.waveNum, enemy.isBoss, state.trial);
    enemy.frontierGate = warnedOnEntry ? -1 : 0;
  } else if (enemy.frontierRule === 'beacon') {
    enemy.frontierRevealed = false;
    enemy.frontierStacks = 6;
    enemy.frontierPriority = true;
  }
}

function arm(state, e, duration, cost) {
  e.frontierWindow = duration;
  e.frontierDue = state.time + duration;
  e.frontierPriority = true;
  e.frontierStacks = cost;
  e.frontierStripAt = 0;
}

function clear(state, e, expose = false) {
  if (!e) return;
  e.frontierDue = 0;
  e.frontierStacks = 0;
  e.frontierPriority = false;
  if (expose) {
    e.frontierExposedUntil = state.time + 2.6;
    emit(state, 'popup', { x: e.x, y: e.y - e.radius, tag: 'shield_break' });
  }
}

function credit(state, f, key, wave) {
  f.interrupts++;
  recordResponse(f, key, wave);
  if (f.id === 'citadel' && f.rule !== 'citadel') {
    const bit = MODULE[f.rule];
    f.sectorScore++;
    if (f.sectorScore >= f.quota) {
      f.modules &= ~bit;
      markBlock(f);
    }
  } else {
    markBlock(f);
  }
  notice(state, f, 'cancel');
}

function retaliate(state, f, e, addProjectile, key, power) {
  f.volleys++;
  recordResponse(f, key);
  launchBarrage(state, addProjectile, e, e.isBoss ? 6 : 4, power);
  notice(state, f, 'shell');
}

// ── Bridge ─────────────────────────────────────────────────────────────
// Links enter a separate pursuit window when either end dies. Clearing
// both ends in the same burst, including with a piercing shot, is valid.
function tie(state, f, leader) {
  let escort;
  for (const e of state.enemies) {
    if (!ready(e) || e.frontier || !e._spawnedInWave || e.waveNum !== leader.waveNum) continue;
    if (!escort || Math.abs(leader.x - e.x) > Math.abs(leader.x - escort.x)) escort = e;
  }
  if (!escort) return;
  leader.frontierLinks = (leader.frontierLinks || 0) + 1;
  escort.frontier = f.id;
  escort.frontierRule = 'tether';
  escort.frontierAuxiliary = true;
  const duration = leader.isBoss ? 7 : 6.2;
  arm(state, leader, duration, 1);
  arm(state, escort, duration, 1);
  f.link = { aId: leader.id, bId: escort.id, at: state.time, until: state.time + duration, hits: 0 };
}

function cut(state, f, survivor) {
  if (f.link.guided) f.guidedLinks = (f.guidedLinks || 0) + 1;
  if (state.time - (f.link.pursuitAt ?? state.time) <= 1.2) f.fastLinks = (f.fastLinks || 0) + 1;
  clear(state, survivor, true);
  credit(state, f, 'linkCut');
  f.link = null;
}

function pursue(state, f, survivor) {
  const link = f.link;
  if (!survivor) return cut(state, f);
  if (link.remainingId) return;
  link.remainingId = survivor.id;
  link.pursuitAt = state.time;
  link.until = state.time + 3.2;
  arm(state, survivor, 3.2, state.trial && f.id === 'tether' ? 3 : 1);
}

function linkHit(state, f, e, direct, aimed, lethal) {
  const link = f.link;
  if (!link || (link.aId !== e.id && link.bId !== e.id)) return;
  if (direct && (aimed || state.overdrive?.activeTimer > 0)) link.guided = true;
  if (lethal) {
    if (link.remainingId) cut(state, f);
    else pursue(state, f, find(state, link.aId === e.id ? link.bId : link.aId));
  } else if (link.remainingId === e.id && direct && (aimed || state.time >= e.frontierStripAt)) {
    e.frontierStripAt = state.time + .44;
    link.hits++;
    if (aimed || --e.frontierStacks <= 0) cut(state, f, e);
  }
}

function updateLink(state, f, addProjectile) {
  const link = f.link;
  if (link) {
    const a = find(state, link.aId);
    const b = find(state, link.bId);
    if (!a || !b) pursue(state, f, a || b);
    if (f.link && state.time >= link.until) {
      clear(state, a);
      clear(state, b);
      retaliate(state, f, a || b, addProjectile, 'snap', .22);
      f.link = null;
    }
    return;
  }
  let leader;
  for (const e of state.enemies) {
    if (!isLeader(e) || !ready(e) || !sameSector(f, e)) continue;
    const second = e.frontierLinks === 1 && e.isBoss && state.stageNumber === 270
      && (e.y > 120 || e.hp <= e.maxHp * .4) && !(e.frontierExposedUntil > state.time);
    if (e.frontierLinks && !second) continue;
    leader = e;
    if (e.isBoss) break;
  }
  if (leader) tie(state, f, leader);
}

// ── Lighthouse ─────────────────────────────────────────────────────────
// Hidden targets can always be hit. The beam only helps the player, and
// catching a marked target manually is a reliable counter in a blackout.
function illuminate(state, f, e, aimed) {
  e.frontierRevealed = true;
  if (aimed || state.overdrive?.activeTimer > 0) {
    f.guidedLights = (f.guidedLights || 0) + 1;
    if (f.id === 'beacon' && state.trial && f.beamX == null) f.darkGuided = (f.darkGuided || 0) + 1;
  }
  if (aimed) f.manualLights = (f.manualLights || 0) + 1;
  if (state.trial && f.id === 'beacon' && f.beamX == null) f.darkLights = (f.darkLights || 0) + 1;
  clear(state, e, true);
  credit(state, f, 'beaconLit');
}

function updateBeam(state, f, addProjectile) {
  const blackout = state.trial && f.id === 'beacon' && state.time - f.startedAt < 3.2;
  f.beamX = blackout ? null : ARENA.heroX + 166 * Math.sin(state.time * Math.PI / 4.65);
  for (const e of state.enemies) {
    if (!isLeader(e) || !ready(e) || !sameSector(f, e)) continue;
    if (e.frontierRevealed) {
      const canHide = state.stageNumber === 280 && e.isBoss && !e.frontierHiddenTwice
        && (e.y > 155 || e.hp < e.maxHp * .48) && !(e.frontierExposedUntil > state.time);
      if (!canHide) continue;
      e.frontierHiddenTwice = true;
      e.frontierRevealed = false;
      e.frontierStacks = 6;
    }
    if (!e.frontierDue) arm(state, e, e.isBoss ? 4.6 : 3.8, 6);
    if (f.beamX != null && Math.abs(e.x - f.beamX) <= BEAM_RADIUS) {
      illuminate(state, f, e, false);
    } else if (state.time >= e.frontierDue) {
      e.frontierRevealed = true;
      clear(state, e);
      retaliate(state, f, e, addProjectile, 'fog', e.isBoss ? .33 : .16);
    }
  }
}

// ── Rail crossing ──────────────────────────────────────────────────────
// A gate is consumed when crossed. Knockback cannot make a carrier fire
// a second shot for the same gate. The first clean stop scores per carrier.
function stopCarrier(state, f, e, early = false) {
  if (e.frontierStopped || e.frontierFired) return;
  e.frontierStopped = true;
  if (early) f.earlyCarts = (f.earlyCarts || 0) + 1;
  credit(state, f, 'cartStop');
}

function brake(state, f, e, direct) {
  if (direct) f.brakes = (f.brakes || 0) + 1;
  f.jammedRails = (f.jammedRails || 0) + 1;
  stopCarrier(state, f, e);
  clear(state, e, true);
}

function updateRail(state, f, overdrive, addProjectile) {
  for (const e of state.enemies) {
    if (!e.frontierCarrier || !ready(e) || !sameSector(f, e)) continue;
    if (e.frontierDue) {
      if (overdrive) brake(state, f, e, false);
      else if (state.time >= e.frontierDue) {
        e.frontierFired = true;
        clear(state, e);
        retaliate(state, f, e, addProjectile, 'railShell', e.isBoss ? .34 : .18);
      }
    } else if (e.frontierGate < TRACKS.length && e.y >= (TRACKS[e.frontierGate] ?? 8)) {
      e.frontierGate++;
      arm(state, e, e.isBoss ? 4.8 : 3.8, 3);
    }
  }
}

// ── Citadel ─────────────────────────────────────────────────────────────
// The opening three sectors write to the same three-bit module set. Only
// surviving weapons can charge in the last sector. The core always remains.
function cancelPulse(state, f, e, expose) {
  if (f.pulse.bit) {
    f.modules &= ~f.pulse.bit;
    f.interrupts++;
    recordResponse(f, 'moduleStop');
    notice(state, f, 'cancel');
  } else {
    // A delayed relay hit may straddle a wave. It is still a relay
    // interruption, never the W20 boss hit required for Until Dawn.
    credit(state, f, 'coreStop', f.pulse.relay);
    if (f.pulse.focus) f.coreFocused = true;
  }
  clear(state, e, expose);
  const finalCore = f.coreFocused !== undefined && !f.pulse.bit && !f.pulse.relay;
  f.nextPulseAt = state.time + (finalCore ? 1.5 : 2.6);
  f.pulse = null;
}

function pulseHit(state, f, e, type, skill, aimed, od) {
  const p = f.pulse;
  if (!p || p.id !== e.id) return;
  if (!p.bit && f.coreFocused !== undefined && e.isBoss) {
    // The trial core exposes one segment every 1.1s. An aimed gun hit
    // or an Overdrive activation breaks cadence. Direct hits while
    // already boosted still qualify, but leave the telegraph visible.
    if (aimed || od) p.focus = aimed ? 'aim' : 'boost';
    else if (!p.focus && state.overdrive?.activeTimer > 0) p.focus = 'active';
    if (p.focus !== 'aim' && p.focus !== 'boost' && state.time < p.at + CORE_BEAT * p.hits) return;
  }
  if (!od && state.time < e.frontierStripAt) return;
  const mix = !p.bit && state.trial;
  const qualifies = p.bit === 1 ? skill === 'gun'
    : p.bit === 2 ? type === 'energy' || type === 'electric'
    : p.bit === 4 ? type === 'ice' || type === 'electric'
    : !mix || p.lastType !== type;
  if (!qualifies && !aimed && !od) return;
  if (!od) {
    p.lastType = type;
    e.frontierStripAt = state.time + HIT_GAP;
  }
  p.hits += od || aimed ? 2 : 1;
  e.frontierStacks = Math.max(0, PULSE_COST - p.hits);
  if (!e.frontierStacks) cancelPulse(state, f, e, true);
}

// The first two charges at Dawn use enemies that are already in play.
// A captain takes precedence. A reserve can carry the signal if the
// captain died before entering view or this wave has no elite (W16).
function relayCarrier(state, f) {
  if (state.time - f.startedAt < 1.1) return null;
  let carrier;
  for (const e of state.enemies) {
    if (!ready(e) || e.waveNum !== f.wave || !e._spawnedInWave || e.frontier) continue;
    if (!carrier || e.hp > carrier.hp) carrier = e;
  }
  if (carrier) {
    carrier.frontier = f.id;
    carrier.frontierRule = f.rule;
    carrier.frontierRelay = true;
  }
  return carrier;
}

function updateCore(state, f, overdrive, addProjectile) {
  const pulse = f.pulse;
  if (pulse) {
    const e = find(state, pulse.id);
    if (!e) cancelPulse(state, f);
    else if (overdrive) pulseHit(state, f, e, null, null, false, true);
    else if (state.time >= pulse.until) {
      clear(state, e);
      retaliate(state, f, e, addProjectile, 'corePulse', e.isBoss ? .4 : .23);
      // A spent weapon is detached even if its charge succeeded.
      f.modules &= ~pulse.bit;
      f.nextPulseAt = state.time + 1.8;
      f.pulse = null;
    }
    return;
  }
  const relay = isCoreRelayWave(state.stageNumber, f.wave);
  if (state.time < f.nextPulseAt || (relay && f.relayWave === f.wave)) return;
  let target;
  for (const e of state.enemies) {
    if (!isLeader(e) || !ready(e) || !sameSector(f, e)) continue;
    if (e.frontierArmed && !e.isBoss) continue;
    if (state.stageNumber === 300) {
      if (e.waveNum !== f.wave) continue;
      // Keep the first boss telegraph away from the top HUD. Chilling
      // or bursting the boss cannot indefinitely postpone its attack.
      if (e.isBoss && !e.frontierArmed && e.y < 45 && e.hp > e.maxHp * .82
          && state.time - (state.systems.waves?.bossAt ?? f.startedAt) < 2.8) continue;
    }
    if (!target || e.isBoss) target = e;
  }
  if (relay && !target) target = relayCarrier(state, f);
  if (!target) return;
  if (relay) f.relayWave = f.wave;
  target.frontierArmed = true;
  const bit = f.modules & -f.modules;
  const duration = bit ? 4.6 : 4.2;
  arm(state, target, duration, PULSE_COST);
  f.pulse = { id: target.id, bit, at: state.time, until: target.frontierDue, hits: 0 };
  if (relay) f.pulse.relay = f.wave;
}

export function dawnDamage(state, f, e, amount, type, skill, dot) {
  const aimed = !dot && skill === 'gun' && state.manualAim?.active;
  if (state.time < e.frontierExposedUntil) amount *= 1.32;
  if (f.rule === 'tether') {
    linkHit(state, f, e, !dot, aimed, amount >= e.hp);
  } else if (f.rule === 'beacon' && !e.frontierRevealed) {
    if (!dot && e.frontierDue && (aimed || state.time >= e.frontierStripAt)) {
      // A single multi-hit skill cannot spend the entire warning in one tick.
      e.frontierStripAt = state.time + (state.trial && f.id === 'beacon' ? .55 : .43);
      e.frontierStacks -= state.overdrive?.activeTimer > 0 ? 2 : 1;
      if (aimed || e.frontierStacks <= 0) illuminate(state, f, e, aimed);
    }
    if (!e.frontierRevealed) amount *= .48;
  } else if (f.rule === 'rail') {
    if (e.frontierDue && !dot && (type === 'ice' || type === 'electric') && state.time >= e.frontierStripAt) {
      e.frontierStripAt = state.time + HIT_GAP;
      if (--e.frontierStacks <= 0) brake(state, f, e, true);
    }
    if (amount >= e.hp) stopCarrier(state, f, e, !e.frontierDue && e.frontierGate <= 0);
  } else if (f.rule === 'citadel' && f.pulse?.id === e.id) {
    if (!dot) pulseHit(state, f, e, type, skill, aimed, false);
    if (amount >= e.hp && f.pulse) cancelPulse(state, f, e, false);
  }
  return Math.max(1, amount);
}

export function updateDawn(state, f, overdrive, addProjectile) {
  if (f.rule === 'tether') updateLink(state, f, addProjectile);
  else if (f.rule === 'beacon') updateBeam(state, f, addProjectile);
  else if (f.rule === 'rail') updateRail(state, f, overdrive, addProjectile);
  else if (f.rule === 'citadel') updateCore(state, f, overdrive, addProjectile);
}
