import { getStageSpec } from '../data/expeditions.js';
import { SKILLS } from '../data/skills.js';
import { ARENA } from '../shared.js';

const fields = ['lens', 'lensWave', 'rays', 'reflectedHits', 'boostedBursts', 'multiBursts',
  'queenUses', 'nextLens', 'lastBurst', 'lastStrong'];
const range = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
const integer = (v, lo, hi) => Number.isInteger(v) && range(v, lo, hi);
const point = (x, y) => range(x, 0, ARENA.width) && range(y, 0, ARENA.fenceY);
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-5;
const actorId = (v, s) => typeof v === 'string' && /^e[1-9][0-9]{0,15}$/.test(v)
  && (!s || Number(v.slice(1)) < s.nextId);
const color = v => v === 'electric' || v === 'energy';

export function validCrystal(e, f) {
  if (e.frontierCrystal === undefined) return true;
  if (e.frontierRule !== 'refraction' || f?.id !== 'refraction' || typeof e.frontierCrystal !== 'boolean') return false;
  return e.frontierCrystal
    ? f.lens?.id === e.id && e.frontierStacks === 1 && e.frontierPriority && near(e.frontierDue, f.lens.until)
    : !e.frontierStacks && !e.frontierPriority;
}

export function validRefraction(f, stage, s) {
  if (f.id !== 'refraction') return fields.every(key => f[key] === undefined);
  if (!integer(stage, 311, 320) || f.rule !== 'refraction') return false;
  const now = s?.time ?? 1e8;
  if (!integer(f.lensWave, 0, f.wave) || !integer(f.queenUses, 0, stage === 320 && f.wave === 20 ? 2 : 0)) return false;
  if (f.interrupts + f.volleys > 13 || !integer(f.lastBurst, 0, 16) || typeof f.lastStrong !== 'boolean') return false;
  if (!integer(f.boostedBursts, 0, f.interrupts) || !integer(f.multiBursts, 0, f.interrupts)) return false;
  if (!integer(f.reflectedHits, f.interrupts + f.multiBursts * 2, f.interrupts * 16)) return false;
  if ((f.review?.reflectedBeam?.count || 0) !== f.interrupts || (f.review?.mirrorFire?.count || 0) !== f.volleys) return false;
  if (!range(f.nextLens, 0, now + .80001) || !Array.isArray(f.rays) || f.rays.length > 2) return false;
  for (const r of f.rays) {
    if (!r || !point(r.x0, r.y0) || !point(r.x1, r.y1) || !color(r.type) || typeof r.strong !== 'boolean') return false;
    if (!range(r.at, 0, now) || !near(r.until, r.at + .44)) return false;
  }
  const l = f.lens;
  if (l === null) return true;
  if (!l || !f.lensWave || !actorId(l.id, s) || !point(l.x, l.y) || !color(l.type) || !Object.hasOwn(SKILLS, l.source)) return false;
  if (s && l.source !== 'gun' && !s.learnedSkills?.includes(l.source)) return false;
  const actor = s?.enemies?.find(e => e.id === l.id);
  if (actor && !actor.frontierCrystal) return false;
  if (l.targetId !== null && (!actorId(l.targetId, s) || l.targetId === l.id)) return false;
  if (typeof l.strong !== 'boolean' || typeof l.wide !== 'boolean') return false;
  if (!range(l.at, 0, now) || !near(l.until, l.at + 5.4)) return false;
  if (!range(l.stored, 0, getStageSpec(stage).walkerHp * 3)) return false;
  if (l.echo !== undefined || l.queen !== undefined) {
    if (l.echo !== true || f.queenUses !== 2 || !actorId(l.queen, s) || l.queen === l.id || !l.chargeAt) return false;
  }
  if (!l.chargeAt) return l.chargeAt === 0 && l.stored === 0 && l.releaseAt === 0;
  return l.stored > 0 && range(l.chargeAt, l.at, Math.min(l.until, now))
    && near(l.releaseAt, Math.min(l.until, l.chargeAt + (f.queenUses === 1 ? .95 : 2.6)));
}
