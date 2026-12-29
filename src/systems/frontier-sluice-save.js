import { ARENA } from '../shared.js';
import { GATE_XS, GATE_Y, MINE_START } from '../data/frontier-restart-signals.js';
import { SLUICE_WAVES, minePlan } from './frontier-sluice.js';

const keys = ['launched', 'mine', 'flow', 'steered', 'backwashes', 'shocks', 'splash', 'flushUntil', 'flushed'];
const range = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
const integer = (v, lo, hi) => Number.isInteger(v) && range(v, lo, hi);
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-5;
const inChannel = n => range(n, GATE_XS[0] - 24, GATE_XS[1] + 24);
const side = n => n === 1 || n === -1;

export function validSluice(f, stage, s) {
  if (f.id !== 'sluice') return keys.every(key => f[key] === undefined);
  if (!integer(stage, 321, 330) || f.rule !== 'sluice') return false;
  const now = s?.time ?? 1e8;
  const count = SLUICE_WAVES.filter(wave => wave <= f.wave).length;
  if (!integer(f.launched, 0, count) || !range(f.flow, -1, 1)) return false;
  if (f.interrupts + f.volleys !== f.launched - Number(f.mine !== null)) return false;
  if (!integer(f.steered, 0, f.interrupts) || !integer(f.shocks, 0, f.interrupts * 6)) return false;
  const surges = stage !== 330 ? 0 : !s || s.trial ? Math.floor(f.launched / 2) : Number(f.launched === 6);
  if (!integer(f.backwashes, 0, Math.min(surges, f.interrupts))) return false;
  if ((f.review?.net?.count || 0) !== f.interrupts || (f.review?.breach?.count || 0) !== f.volleys) return false;
  if (!range(f.flushUntil, 0, now + 4.00001) || !integer(f.flushed, 0, 1500)) return false;
  if (f.flushUntil ? (!f.interrupts || (stage !== 324 && stage !== 327)) : f.flushed) return false;
  if (f.splash !== null) {
    const b = f.splash;
    if (!b || f.mine || typeof b.ok !== 'boolean' || !side(b.side) || !inChannel(b.x) || !range(b.y, MINE_START, GATE_Y)) return false;
    if (b.ok ? !f.interrupts : !f.volleys) return false;
    if (!range(b.at, 0, now) || !near(b.until, b.at + .52)) return false;
    if (!Array.isArray(b.points) || b.points.length > (b.ok ? 6 : 0)) return false;
    for (const p of b.points) if (!p || !range(p.x, 0, ARENA.width) || !range(p.y, 0, ARENA.fenceY)) return false;
  }
  const m = f.mine;
  if (m === null) return f.flow === 0;
  if (!m || m.id !== 'sluice-' + f.launched || !side(m.side) || m.radius !== 13) return false;
  if (!integer(m.input, -1, 1) || typeof m.locked !== 'boolean') return false;
  if (!inChannel(m.x) || !inChannel(m.prevX) || !range(m.y, MINE_START, GATE_Y) || !range(m.prevY, MINE_START, m.y)) return false;
  if (!range(m.at, 0, now) || !range(m.until, m.at, m.at + 8.41) || !range(m.held, 0, 8.41)) return false;
  if (!range(m.pumpUntil, 0, now + .44001) || (m.reverseAt !== 0 && !range(m.reverseAt, m.at, m.until))) return false;
  if (s) {
    const plan = minePlan(s.seed, stage, s.trial, f.launched);
    if (m.side !== plan.side || !near(m.until, m.at + plan.duration)) return false;
    if (!near(m.reverseAt, plan.backwash ? m.at + plan.reverse : 0)) return false;
    if (!near(m.y, MINE_START + (GATE_Y - MINE_START) * (now - m.at) / plan.duration)) return false;
    if (m.held > now - m.at + .017 || (m.locked && !s.overdrive?.uses)) return false;
  }
  return true;
}
