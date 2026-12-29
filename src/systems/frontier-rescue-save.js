/** Only the active city encounter can own a truck and hook. */
import { RESCUE_FLASH, RESCUE_REPAIR, RESCUE_START_Y, RESCUE_EXIT_Y } from '../data/frontier-restart-signals.js';

const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
const range = (x, a, b) => Number.isFinite(x) && x >= a && x <= b;
const integer = (x, a, b) => Number.isInteger(x) && range(x, a, b);
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-5;
const keys = ['truck', 'hook', 'dispatched', 'delivered', 'lost', 'bumps', 'supportUntil',
  'hookWave', 'activeCuts', 'crabCut', 'hookMisses', 'hazard', 'braces', 'repaired'];

export function validEscortContact(e, f) {
  return e.rescueContact === undefined || (f?.id === 'rescue' && e.layer !== 'air'
    && integer(e.rescueContact, 1, f.dispatched));
}

function validTruck(t, f, stage, s, now) {
  if (!record(t) || t.id !== 'truck-' + f.dispatched || t.ally !== true || t.leg !== f.dispatched) return false;
  if (!['moving', 'blocked', 'safe', 'lost'].includes(t.status) || t.radius !== 16) return false;
  if (!integer(t.maxHp, 2, 4) || !integer(t.hp, 0, t.maxHp)) return false;
  if (s && t.maxHp !== (s.trial ? 2 : stage <= 303 ? 4 : 3)) return false;
  if ((t.status === 'lost') !== (t.hp === 0) || (t.status === 'blocked') !== !!f.hook) return false;
  if ((t.status === 'lost' && !f.lost) || (t.status === 'safe' && !f.delivered)) return false;
  const line = (stage + t.leg - 1) % 3;
  if (t.from !== 84 + 96 * line || t.to !== 84 + 96 * (stage <= 302 ? line : (line + (t.leg % 2 ? 1 : 2)) % 3)) return false;
  if (!range(t.y, RESCUE_EXIT_Y, RESCUE_START_Y) || !range(t.prevY, t.y, RESCUE_START_Y)) return false;
  if (!range(t.x, 83, 277) || !range(t.prevX, 83, 277)) return false;
  if (!range(t.strideDistance, 0, 600) || !range(t.prevStrideDistance, 0, t.strideDistance)) return false;
  if (!range(t.flashTimer, 0, RESCUE_FLASH) || !range(t.repairTimer, 0, RESCUE_REPAIR)) return false;
  if (!range(t.guardUntil, 0, now + 2.80001) || !range(t.expireAt, 0, now + 1.20001)) return false;
  return (t.expireAt > 0) === (t.status === 'safe' || t.status === 'lost');
}

function validHook(h, f, stage, s, now) {
  if (h === null) return true;
  if (!record(h) || !f.hookWave || !f.truck || typeof h.id !== 'string' || !/^e[0-9]{1,16}$/.test(h.id)) return false;
  if (Math.ceil(f.hookWave / 5) !== f.truck.leg) return false;
  if (!range(h.at, 0, now) || !range(h.until, h.at, now + 5.20001)) return false;
  if (!close(h.until - h.at, 4.4) && !close(h.until - h.at, 5.2)) return false;
  if (typeof h.assisted !== 'boolean' || h.crab !== (stage === 310 && f.hookWave === 20)) return false;
  if (![4, 6, 7].includes(h.need) || !integer(h.hits, 0, h.need - 1)) return false;
  if (s) {
    const boss = close(h.until - h.at, 5.2);
    if (h.need !== (h.crab && s.trial ? 7 : boss || s.trial ? 6 : 4)) return false;
    const e = s.enemies.find(e => e.id === h.id);
    if (e && (e.waveNum !== f.hookWave || e.frontierRule !== 'rescue' || !e.frontierArmed
        || !e.frontierPriority || !close(e.frontierDue, h.until) || e.frontierStacks !== h.need - h.hits
        || e.isBoss !== boss || (!e.isBoss && !e.isElite))) return false;
  }
  return true;
}

export function validEscortState(f, stage, snapshot) {
  if (f.id !== 'rescue') return keys.every(k => f[k] === undefined);
  if (stage < 301 || stage > 310 || f.rule !== 'rescue') return false;
  const now = snapshot?.time ?? 1e8;
  if (!integer(f.dispatched, 1, Math.ceil(f.wave / 5)) || !integer(f.delivered, 0, 4) || !integer(f.lost, 0, 4)) return false;
  if (f.truck !== null && !validTruck(f.truck, f, stage, snapshot, now)) return false;
  const active = f.truck?.status === 'moving' || f.truck?.status === 'blocked';
  if (f.delivered + f.lost + Number(active) !== f.dispatched || f.volleys !== f.lost) return false;
  if (!range(f.supportUntil, 0, now + 6.00001) || (f.supportUntil > 0) !== (f.delivered > 0)) return false;
  if (!integer(f.hookWave, 0, f.wave) || (f.hookWave % 5 !== 0 && f.hookWave % 5 !== 3)) return false;
  if (!integer(f.repaired, 0, 64) || !integer(f.braces, 0, 180)
      || f.repaired > f.bumps + f.hookMisses * 2 || f.braces !== (f.review?.roadBlock?.count || 0)) return false;
  if (f.hazard !== null) {
    const h = f.hazard;
    if (!active || f.hook || !record(h) || !range(h.at, 0, now) || typeof h.id !== 'string' || !/^e[0-9]{1,16}$/.test(h.id)) return false;
    const e = snapshot?.enemies?.find(e => e.id === h.id);
    if (e && (e.layer === 'air' || !e.frontierPriority || e.rescueContact === f.truck.leg)) return false;
  }
  if (!integer(f.bumps, 0, f.dispatched * 4 + f.repaired) || !integer(f.hookMisses, 0, 8)
      || !integer(f.activeCuts, 0, f.interrupts) || f.interrupts + f.hookMisses + Number(!!f.hook) > 8) return false;
  if (typeof f.crabCut !== 'boolean' || (f.crabCut && (stage !== 310 || f.wave !== 20 || !f.activeCuts))) return false;
  const log = f.review || {};
  if ((log.truckSafe?.count || 0) !== f.delivered || (log.truckLost?.count || 0) !== f.lost
      || (log.hookCut?.count || 0) !== f.interrupts || (log.hookStrike?.count || 0) !== f.hookMisses) return false;
  return validHook(f.hook, f, stage, snapshot, now);
}
