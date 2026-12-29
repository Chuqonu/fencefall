import { ARENA } from '../shared.js';
import { CAPTURE_TIME, DROP_RADIUS, GUIDE_TIME, fallDuration, rigDuration, airliftWave } from './frontier-airlift.js';

const keys = ['pod', 'burst', 'liftWave', 'podAt', 'podCount', 'queenPods',
  'podHits', 'podVictims', 'podGuided', 'podClusters', 'podShields'];
const range = (n, a, b) => Number.isFinite(n) && n >= a && n <= b;
const integer = (n, a, b) => Number.isInteger(n) && range(n, a, b);
const near = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-5;
const point = (x, y) => range(x, 15.999, ARENA.width - 15.999) && range(y, 15.999, ARENA.fenceY - 29.999);
const flags = v => typeof v.armed === 'boolean' && typeof v.guided === 'boolean' && (!v.guided || v.armed);

export function validPayload(e, f) {
  if (e.frontierPayload === undefined) return true;
  if (e.layer !== 'air' || e.frontierRule !== 'airlift' || f?.rule !== 'airlift') return false;
  if (e.frontierPayload === false) return !e.frontierPriority && !e.frontierStacks;
  const p = f.pod;
  return !!p && e.frontierPayload === true && p.phase === 'lift' && e.id === p.carrierId
    && e.frontierStacks === p.need - p.charge && e.frontierPriority === !p.armed && near(e.frontierDue, p.until);
}

export function validAirlift(f, stage, s) {
  if (f.id !== 'airlift') return keys.every(key => f[key] === undefined);
  if (f.rule !== 'airlift' || !integer(stage, 331, 340)) return false;
  const now = s?.time ?? 1e8;
  let capacity = 0;
  for (let w = 1; w <= f.wave; w++) if (airliftWave(stage, w)) capacity++;
  if (!integer(f.queenPods, 0, stage === 340 && f.wave === 20 ? 2 : 0)) return false;
  if (!integer(f.podCount, f.queenPods, capacity + Number(f.queenPods === 2))) return false;
  if (!integer(f.liftWave, 0, f.wave) || (!!f.podCount !== !!f.liftWave)) return false;
  if (f.liftWave && !airliftWave(stage, f.liftWave)) return false;
  if (f.podCount !== f.interrupts + f.volleys + Number(f.pod !== null)) return false;
  if (!integer(f.podGuided, 0, f.podHits) || !integer(f.podClusters, 0, f.podHits) || !integer(f.podHits, 0, f.interrupts)) return false;
  if (!integer(f.podVictims, f.podHits + 2 * f.podClusters, 12 * f.podHits)) return false;
  if (!integer(f.podShields, 0, f.volleys * 6) || !range(f.podAt, 0, now + .65001)) return false;
  if ((f.review?.armorDrop?.count || 0) !== f.volleys || (f.review?.podRecovery?.count || 0) !== f.interrupts) return false;
  const b = f.burst;
  if (b !== null && (!b || f.pod || !flags(b) || !point(b.x, b.y) || b.radius !== DROP_RADIUS
      || !range(b.at, 0, now) || !near(b.until, b.at + .48) || !near(f.podAt, b.at + .65))) return false;
  if (b && (!integer(b.hits, 0, b.armed ? 12 : 6) || (b.armed ? !f.interrupts : !f.volleys))) return false;
  const p = f.pod;
  if (p === null) return true;
  if (!p || p.id !== 'drop-' + f.podCount || !flags(p) || p.radius !== 12 || p.blastRadius !== DROP_RADIUS) return false;
  if (typeof p.carrierId !== 'string' || !/^e[1-9][0-9]{0,15}$/.test(p.carrierId)) return false;
  if (s && Number(p.carrierId.slice(1)) >= s.nextId) return false;
  if (p.receiver !== undefined && (p.phase !== 'drop' || typeof p.receiver !== 'string'
      || !/^e[1-9][0-9]{0,15}$/.test(p.receiver) || (s && Number(p.receiver.slice(1)) >= s.nextId))) return false;
  if (!point(p.x, p.y) || !point(p.prevX, p.prevY) || !point(p.targetX, p.targetY)) return false;
  if (p.queen !== !!f.queenPods || ![1, -1].includes(p.side)) return false;
  if (![2, 4, 7].includes(p.need) || !integer(p.charge, 0, p.need) || p.armed !== (p.charge === p.need)) return false;
  if (s && p.need !== (s.trial ? 7 : stage <= 333 ? 2 : 4)) return false;
  if (!range(p.guide, 0, GUIDE_TIME) || !range(p.jam, 0, CAPTURE_TIME)) return false;
  if (p.guided !== (p.guide + 1e-6 >= GUIDE_TIME) || (p.jam + 1e-6 >= CAPTURE_TIME && !p.armed)) return false;
  if (!range(p.at, 0, now)) return false;
  if (p.phase === 'drop') return near(p.until, p.at + fallDuration(p.queen, f.queenPods));
  if (p.phase !== 'lift' || p.guide || p.jam || !near(p.until, p.at + rigDuration(p.queen, f.queenPods))) return false;
  const carrier = s?.enemies?.find(e => e.id === p.carrierId);
  return !carrier || carrier.frontierPayload === true;
}
