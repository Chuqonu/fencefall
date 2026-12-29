import { ARENA, WAVES_PER_STAGE } from '../shared.js';
import { COUPLER_FLASH, RUSH_TIME, hitsNeeded, weaponWindow } from './frontier-fortress.js';

const keys = ['train', 'trainCount', 'trainWave', 'railFlash', 'gunStops', 'ramStops',
  'doubleBreaks', 'manualStops', 'aimedTrains', 'manualRoles', 'turnout', 'preparedStops'];
const range = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const integer = (n, lo, hi) => Number.isInteger(n) && range(n, lo, hi);
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-5;
const weapon = v => v === 'ram' || v === 'gun';
const actorId = (v, s) => typeof v === 'string' && /^e[1-9][0-9]{0,15}$/.test(v)
  && (!s || Number(v.slice(1)) < s.nextId);

export function validCarriage(e, f, s) {
  if (e.frontierTrain === undefined) return e.frontierCoupled === undefined && e.frontierRushUntil === undefined;
  if (e.frontierRule !== 'fortress' || f?.rule !== 'fortress' || typeof e.frontierCoupled !== 'boolean') return false;
  if (e.layer !== 'ground' || !e._spawnedInWave || !integer(e.waveNum, 5, f.wave) || e.waveNum % 5 !== 0) return false;
  if (e.frontierRushUntil != null && !range(e.frontierRushUntil, 0, s.time + RUSH_TIME + .0001)) return false;
  if (e.frontierTrain === 'engine' ? !(e.isElite || e.isBoss) : !weapon(e.frontierTrain) || e.isElite || e.isBoss) return false;
  if (!e.frontierCoupled) return !e.frontierPriority && !e.frontierStacks;
  const t = f.train;
  if (!t || !Array.isArray(t.wings) || t.wings.length !== 2 || t.wave !== e.waveNum || e.driftAmp || e.march !== undefined) return false;
  if (e.frontierTrain === 'engine') return t.id === e.id && !e.frontierPriority && !e.frontierStacks;
  const wing = t.wings.find(w => w?.id === e.id && w.status === 'linked');
  if (!wing || wing.role !== e.frontierTrain) return false;
  if (t.action !== wing.role) return !e.frontierPriority && !e.frontierStacks;
  return e.frontierPriority === true && e.frontierStacks === wing.need - wing.hits && near(e.frontierDue, t.until);
}

export function validFortress(f, stage, s) {
  if (f.id !== 'fortress') return keys.every(k => f[k] === undefined);
  if (f.rule !== 'fortress' || !integer(stage, 351, 360)) return false;
  const now = s?.time ?? 1e8;
  if (!integer(f.trainWave, 0, f.wave) || f.trainWave % 5 !== 0) return false;
  if (!integer(f.trainCount, Number(f.trainWave > 0), f.trainWave / 5)) return false;
  if (!integer(f.gunStops, 0, f.trainCount) || !integer(f.ramStops, 0, f.trainCount)) return false;
  if (!integer(f.manualStops, 0, f.interrupts) || f.gunStops + f.ramStops !== f.interrupts) return false;
  if (!integer(f.manualRoles, 0, 3) || !!f.manualRoles !== !!f.manualStops) return false;
  if (f.manualRoles === 3 && f.manualStops < 2) return false;
  if ((f.manualRoles & 1 && !f.ramStops) || (f.manualRoles & 2 && !f.gunStops)) return false;
  if (!integer(f.preparedStops, 0, Math.min(f.trainCount, f.manualStops)) || (stage < 354 && f.preparedStops)) return false;
  if (f.turnout !== null) {
    const c = f.turnout;
    if (!c || stage < 354 || !integer(c.wave, f.wave, f.wave + 1) || c.wave % 5 || c.wave > WAVES_PER_STAGE) return false;
    if (!range(c.at, 0, now) || !integer(c.focus, -1, 1) || !range(c.hold, 0, 1)) return false;
    if (c.choice !== null && !weapon(c.choice)) return false;
    if (c.wave <= f.trainWave || (!c.focus && c.hold > 0)) return false;
  }
  if (!integer(f.doubleBreaks, 0, Math.min(f.gunStops, f.ramStops))) return false;
  if (!integer(f.aimedTrains, 0, Math.min(f.manualStops, f.trainCount))) return false;
  if ((f.review?.gunCut?.count || 0) !== f.gunStops || (f.review?.ramCut?.count || 0) !== f.ramStops
      || (f.review?.railFire?.count || 0) !== f.volleys || (f.review?.ramRush?.count || 0) !== f.surges) return false;
  const b = f.railFlash;
  if (b !== null) {
    if (!b || !weapon(b.role) || typeof b.stopped !== 'boolean' || typeof b.manual !== 'boolean') return false;
    if (b.manual && (!b.stopped || !f.manualStops)) return false;
    if (!range(b.at, 0, now) || !near(b.until, b.at + COUPLER_FLASH)) return false;
    if (!range(b.x, 0, ARENA.width) || !range(b.y, ARENA.spawnY - 1, ARENA.fenceY)) return false;
  }
  const t = f.train;
  const gunDone = f.gunStops + f.volleys;
  const ramDone = f.ramStops + f.surges;
  if (t === null) return gunDone === f.trainCount && ramDone === f.trainCount;
  if (!t || !actorId(t.id, s) || t.wave !== f.trainWave || !integer(t.wave, 5, WAVES_PER_STAGE)) return false;
  if (t.entryAt !== undefined && !range(t.entryAt, 0, now)) return false;
  if (f.aimedTrains >= f.trainCount || f.doubleBreaks >= f.trainCount) return false;
  if (!range(t.turn, 0, stage < 354 ? 0 : 1) || !range(t.boostUntil, 0, now + RUSH_TIME + .0001)) return false;
  if (t.action !== null && !weapon(t.action)) return false;
  if (!range(t.nextAt, 0, now + .45001) || !range(t.at, 0, now)) return false;
  if (!t.action && (t.at !== 0 || t.until !== 0)) return false;
  if (t.action && (!range(t.until, t.at, t.at + 6.20001)
      || (s && !near(t.until, t.at + weaponWindow(stage, s.trial))))) return false;
  if (!Array.isArray(t.wings) || t.wings.length !== 2) return false;
  const ids = new Set([t.id]);
  let gun, ram;
  for (const w of t.wings) {
    if (!w || !actorId(w.id, s) || ids.has(w.id) || !weapon(w.role) || ![-1, 1].includes(w.side)) return false;
    if (!['linked', 'cut', 'spent'].includes(w.status) || typeof w.aimed !== 'boolean') return false;
    if (typeof w.preselected !== 'boolean' || (w.preselected && (stage < 354 || w.status === 'spent'))) return false;
    if (!integer(w.need, 5, 10) || (s && w.need !== hitsNeeded(stage, s.trial))) return false;
    if (!range(w.hold, 0, 1) || !integer(w.hits, 0, w.need) || !range(w.nextHit, 0, now + .32001)) return false;
    const attached = w.status === 'linked';
    if ((w.role === t.action && !attached) || (attached && (w.hits === w.need || w.hold === 1))) return false;
    const actor = s?.enemies?.find(e => e.id === w.id);
    if (s && attached && (!actor || actor.dead || actor.hp <= 0)) return false;
    if (actor && (actor.frontierTrain !== w.role || actor.frontierCoupled !== attached)) return false;
    if (w.role === 'ram') ram = w;
    else gun = w;
    ids.add(w.id);
  }
  if (!gun || !ram || gun.side === ram.side || (gun.status !== 'linked' && ram.status !== 'linked')) return false;
  if (gun.preselected && ram.preselected) return false;
  if (gunDone !== f.trainCount - Number(gun.status === 'linked') || ramDone !== f.trainCount - Number(ram.status === 'linked')) return false;
  const engine = s?.enemies?.find(e => e.id === t.id);
  if (s && (!engine || engine.dead || engine.hp <= 0)) return false;
  return !engine || (engine.frontierTrain === 'engine' && engine.frontierCoupled);
}
