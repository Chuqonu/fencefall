/**
 * Narrow validation for new serialized encounter state. Fresh V14 runs
 * never need to invent any of these properties. Timers use game seconds.
 */
import { isCoreRelayWave, railArmsOnEntry } from '../data/frontier-signals.js';
import { ARENA, DAMAGE_TYPES } from '../shared.js';

const moduleBit = { tether: 1, beacon: 2, rail: 4 };
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 1e-5;
const record = v => !!v && typeof v === 'object' && !Array.isArray(v);
const inRange = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const integer = (n, lo, hi) => Number.isInteger(n) && inRange(n, lo, hi);
const enemyId = id => typeof id === 'string' && /^e[0-9]{1,16}$/.test(id);
const absent = (obj, keys) => keys.every(key => obj[key] === undefined);
const DAWN_FIELDS = [
  'link', 'beamX', 'pulse', 'nextPulseAt', 'modules', 'quota', 'sectorScore',
  'fastLinks', 'guidedLinks', 'darkLights', 'darkGuided', 'manualLights', 'guidedLights',
  'brakes', 'jammedRails', 'earlyCarts', 'relayWave', 'coreFocused',
];
const ACTOR_FIELDS = ['frontierGate', 'frontierCarrier', 'frontierRevealed', 'frontierHiddenTwice', 'frontierLinks', 'frontierRelay'];

export function validDawnActor(e, f, s) {
  if (!f || s.stageNumber <= 260 || s.stageNumber > 300 || !e.frontier) return absent(e, ACTOR_FIELDS);
  if (e.frontierRule === 'rail') {
    if (typeof e.frontierCarrier !== 'boolean' || !integer(e.frontierGate, -1, 2)) return false;
    const early = railArmsOnEntry(s.stageNumber, e.waveNum, e.isBoss, s.trial);
    if (e.frontierGate === -1 && !early) return false;
  } else if (e.frontierCarrier !== undefined || e.frontierGate !== undefined) return false;
  if (e.frontierRule === 'beacon') {
    if (typeof e.frontierRevealed !== 'boolean') return false;
    if (e.frontierHiddenTwice !== undefined && (e.frontierHiddenTwice !== true
        || s.stageNumber !== 280 || !e.isBoss)) return false;
  } else if (e.frontierRevealed !== undefined || e.frontierHiddenTwice !== undefined) return false;
  if (e.frontierLinks !== undefined && (e.frontierRule !== 'tether' || (!e.isBoss && !e.isElite)
      || !integer(e.frontierLinks, 1, s.stageNumber === 270 && e.isBoss ? 2 : 1))) return false;
  if (e.frontierAuxiliary && e.frontierRule !== 'tether') return false;
  if (e.frontierRelay !== undefined && (e.frontierRelay !== true || !isCoreRelayWave(s.stageNumber, e.waveNum)
      || e.frontierRule !== 'citadel' || e.isElite || e.isBoss || e._spawnedInWave !== true
      || e.frontierArmed !== true || !(f.relayWave >= e.waveNum))) return false;
  if (e.frontierRule === 'citadel' && !e.isElite && !e.isBoss && !e.frontierRelay) return false;
  if (e.frontierDue > s.time + 7.00001 || e.frontierStripAt > s.time + .55001
      || e.frontierExposedUntil > s.time + 2.60001) return false;
  return true;
}

function validLink(f, now, trial) {
  const link = f.link;
  if (link === null) return true;
  if (f.rule !== 'tether' || !record(link) || !enemyId(link.aId) || !enemyId(link.bId) || link.aId === link.bId) return false;
  if (link.guided !== undefined && link.guided !== true) return false;
  if (!inRange(link.at, 0, now) || !inRange(link.until, link.at, now + 7.00001)) return false;
  if (link.remainingId === undefined) {
    return link.hits === 0 && link.pursuitAt === undefined
      && (near(link.until - link.at, 6.2) || near(link.until - link.at, 7));
  }
  return (link.remainingId === link.aId || link.remainingId === link.bId)
    && inRange(link.pursuitAt, link.at, Math.min(now, link.at + 7.05))
    && near(link.until - link.pursuitAt, 3.2)
    && integer(link.hits, 0, trial !== false && f.id === 'tether' ? 2 : 0);
}

function validModules(f, stage, snapshot, cycle, now) {
  if (f.coreFocused !== undefined) {
    if (stage !== 300 || snapshot?.trial === false || typeof f.coreFocused !== 'boolean') return false;
    if (f.coreFocused && (f.wave !== 20 || f.review?.coreStop?.wave !== 20)) return false;
  }
  if (f.relayWave !== undefined && (!isCoreRelayWave(stage, f.relayWave) || f.relayWave > f.wave)) return false;
  if (f.id !== 'citadel') return f.pulse === null && absent(f, ['modules', 'quota', 'sectorScore']);
  if (!integer(f.modules, 0, 7) || f.quota !== (stage >= 298 ? 2 : 1)
      || !integer(f.sectorScore, 0, Math.min(16, f.interrupts))) return false;
  const sector = Math.floor((f.wave - 1) / 5);
  if (cycle) {
    let remaining = 7;
    for (let i = 0; i < 3; ++i) {
      if ((f.blockMask & (1 << i)) !== 0) remaining &= ~moduleBit[cycle[i]];
    }
    if (sector < 3 && f.modules !== remaining) return false;
    if ((f.modules & ~remaining) !== 0) return false;
  }
  if (sector < 3 && (f.sectorScore >= f.quota) !== Boolean(f.blockMask & (1 << sector))) return false;
  if (sector === 3 && f.sectorScore !== 0) return false;
  const p = f.pulse;
  if (p === null) return true;
  if (f.rule !== 'citadel' || sector !== 3 || !record(p) || !enemyId(p.id) || p.bit !== (f.modules & -f.modules)) return false;
  if (!inRange(p.at, 0, now) || !near(p.until - p.at, p.bit ? 4.6 : 4.2) || !integer(p.hits, 0, 3)) return false;
  if (p.lastType !== undefined && !DAMAGE_TYPES.includes(p.lastType)) return false;
  if (p.relay !== undefined && (!isCoreRelayWave(stage, p.relay) || p.relay !== f.relayWave)) return false;
  const target = snapshot?.enemies?.find(e => e.id === p.id);
  if (target && p.relay !== undefined && (target.waveNum !== p.relay || target.isBoss)) return false;
  if (target?.frontierRelay && p.relay !== target.waveNum) return false;
  if (p.focus !== undefined && (f.coreFocused === undefined || f.wave !== 20 || p.bit !== 0 || p.relay !== undefined
      || (target && !target.isBoss) || !['aim', 'boost', 'active'].includes(p.focus)
      || p.hits < (p.focus === 'boost' ? 2 : 1))) return false;
  if (target && (target.frontierRule !== 'citadel' || !near(target.frontierDue, p.until)
      || target.frontierStacks !== 4 - p.hits)) return false;
  return true;
}

export function validDawnState(f, stage, snapshot, cycle) {
  if (stage <= 260 || stage > 300) return absent(f, DAWN_FIELDS);
  if (!['tether', 'beacon', 'rail', 'citadel'].includes(f.rule)) return false;
  const now = snapshot?.time ?? 1e8;
  if (!validLink(f, now, snapshot?.trial) || !validModules(f, stage, snapshot, cycle, now)) return false;
  if (f.beamX !== null && (f.rule !== 'beacon' || !inRange(f.beamX, ARENA.enemyMinX, ARENA.enemyMaxX))) return false;
  if (!inRange(f.nextPulseAt, 0, now + 2.60001)) return false;
  if (f.heat || f.tideAt || f.tideUntil || f.salvo || f.flank || f.breaks || f.surges || f.meltdowns || f.stopped) return false;
  const log = f.review || {};
  const bounded = (value, upper) => value === undefined || integer(value, 1, upper ?? 0);
  if (!bounded(f.fastLinks, log.linkCut?.count) || !bounded(f.guidedLinks, log.linkCut?.count)) return false;
  if (!bounded(f.manualLights, f.guidedLights) || !bounded(f.guidedLights, log.beaconLit?.count)) return false;
  if (!bounded(f.darkGuided, Math.min(f.darkLights ?? 0, f.guidedLights ?? 0))) return false;
  if (f.darkLights !== undefined && (stage !== 280 || snapshot?.trial === false
      || !integer(f.darkLights, 1, log.beaconLit?.count ?? 0))) return false;
  if (!bounded(f.earlyCarts, log.cartStop?.count)) return false;
  if (!bounded(f.jammedRails, ['rail', 'citadel'].includes(f.id) ? 36 : 0) || !bounded(f.brakes, f.jammedRails)) return false;
  const sum = keys => keys.reduce((n, k) => n + (log[k]?.count || 0), 0);
  if (sum(['linkCut', 'beaconLit', 'cartStop', 'coreStop', 'moduleStop']) !== f.interrupts) return false;
  if (sum(['snap', 'fog', 'railShell', 'corePulse']) !== f.volleys) return false;
  return true;
}
