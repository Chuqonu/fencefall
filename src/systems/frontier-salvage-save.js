import { ARENA } from '../shared.js';
import { SCRAP_BLAST } from '../data/frontier-restart-signals.js';
import { MAGNET_TIME, TRIAL_MAGNET_TIME, SCRAP_CAP, salvageWave } from './frontier-salvage.js';

const keys = ['scraps', 'magnet', 'flash', 'scrapWave', 'salvageWave', 'scrapCreated', 'scrapVictims', 'scrapBursts',
  'linkedBursts', 'activeLinks', 'manualLinks', 'largestLink', 'ironReserve', 'ironGranted', 'scrapCooldown'];
const range = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const integer = (n, lo, hi) => Number.isInteger(n) && range(n, lo, hi);
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-5;
const point = (x, y) => range(x, ARENA.enemyMinX, ARENA.enemyMaxX) && range(y, 0, ARENA.fenceY - 6);
const positions = p => p && point(p.x, p.y) && point(p.prevX, p.prevY);

export function validMagnetCarrier(e, f) {
  if (e.frontierMagnet === undefined) return true;
  if (e.frontierRule !== 'salvage' || f?.rule !== 'salvage') return false;
  if (e.frontierMagnet === false) return !e.frontierPriority && !e.frontierStacks;
  return e.frontierMagnet === true && f.magnet?.id === e.id && e.frontierStacks === 1
    && e.frontierPriority === true && near(e.frontierDue, f.magnet.until);
}

export function validSalvage(f, stage, s) {
  if (f.id !== 'salvage') return keys.every(k => f[k] === undefined);
  if (f.rule !== 'salvage' || !integer(stage, 341, 350)) return false;
  const now = s?.time ?? 1e8;
  if (!integer(f.scrapWave, 0, f.wave) || !integer(f.salvageWave, 0, f.wave)) return false;
  if (f.salvageWave && !salvageWave(stage, f.salvageWave)) return false;
  if (!integer(f.scrapCreated, 0, f.scrapWave) || !range(f.scrapCooldown, 0, now + .48001)) return false;
  if (!Array.isArray(f.scraps) || f.scraps.length > SCRAP_CAP) return false;
  if (f.interrupts + f.volleys + f.scraps.length !== f.scrapCreated) return false;
  if (!integer(f.scrapBursts, Number(f.interrupts > 0), f.interrupts) || !integer(f.scrapVictims, 0, f.scrapBursts * 20)) return false;
  if (!integer(f.linkedBursts, 0, f.scrapBursts) || f.scrapBursts + f.linkedBursts > f.interrupts) return false;
  if (!integer(f.manualTriples, 0, f.manualLinks) || f.scrapBursts + f.linkedBursts + f.manualTriples > f.interrupts) return false;
  if (!integer(f.activeLinks, 0, f.linkedBursts) || !integer(f.manualLinks, 0, f.activeLinks)) return false;
  if (!integer(f.largestLink, 0, Math.min(SCRAP_CAP, f.interrupts))) return false;
  if (!!f.largestLink !== !!f.scrapBursts || (f.largestLink >= 2) !== !!f.linkedBursts
      || (f.manualTriples && f.largestLink < 3)) return false;
  if (!integer(f.ironReserve, 0, 40) || !integer(f.ironGranted, 0, 40) || f.ironGranted + f.ironReserve !== 2 * f.volleys) return false;
  if ((f.review?.scrapBoom?.count || 0) !== f.interrupts || (f.review?.recycled?.count || 0) !== f.volleys) return false;
  let last = 0, held = 0;
  const ids = new Set();
  for (const p of f.scraps) {
    if (!positions(p) || !integer(p.wave, last + 1, f.scrapWave) || p.radius !== 10 || !range(p.hold, 0, 1)) return false;
    if (typeof p.id !== 'string' || !/^scrap-e[1-9][0-9]{0,15}$/.test(p.id) || ids.has(p.id)) return false;
    if (s && Number(p.id.slice(7)) >= s.nextId) return false;
    if (p.hold > 0 && ++held > 1) return false;
    ids.add(p.id);
    last = p.wave;
  }
  const b = f.flash;
  if (b !== null) {
    if (!b || !Array.isArray(b.points) || !integer(b.points.length, 1, SCRAP_CAP) || b.radius !== SCRAP_BLAST) return false;
    if (!range(b.at, 0, now) || !near(b.until, b.at + .48) || !near(f.scrapCooldown, b.until)) return false;
    if (typeof b.detonated !== 'boolean' || b.points.length > (b.detonated ? f.interrupts : f.volleys)) return false;
    for (const p of b.points) if (!p || !point(p.x, p.y)) return false;
  }
  const m = f.magnet;
  if (m === null) return true;
  if (!positions(m) || !f.scraps.length || !f.salvageWave || m.boss !== (stage === 350 && f.salvageWave === 20)) return false;
  if (typeof m.id !== 'string' || !/^e[1-9][0-9]{0,15}$/.test(m.id) || (s && Number(m.id.slice(1)) >= s.nextId)) return false;
  if (!range(m.at, 0, now) || !range(m.charge, 0, 1) || !range(m.nextCharge, 0, now + .24001)) return false;
  if (!range(m.until, m.at, m.at + MAGNET_TIME + .001) || typeof m.reversing !== 'boolean') return false;
  if (m.reverseAt !== 0 && !near(m.reverseAt, m.at + 3)) return false;
  if (!s) return true;
  const reverse = m.boss || (s.trial && f.salvageWave % 5 === 0);
  if (!near(m.until, m.at + (s.trial ? TRIAL_MAGNET_TIME : MAGNET_TIME)) || reverse !== !!m.reverseAt) return false;
  const e = s.enemies.find(e => e.id === m.id);
  return !e || e.frontierMagnet === true;
}
