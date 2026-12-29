/**
 * Cross-field checks for additions to V14's generic extension maps. They run
 * only at storage boundaries. Legacy snapshots do not have to include any
 * of these new fields. A dead spotter can disappear one tick before its
 * pending salvo is cancelled, so a target reference is not a foreign key.
 */
import { ARENA, DAMAGE_TYPES, WAVES_PER_STAGE } from '../shared.js';
import { ENEMIES } from '../data/enemies.js';
import { getStageSpec, getStagePhases } from '../data/expeditions.js';
import { MIRROR_WARNING } from './frontier-artillery.js';
import { validDawnActor, validDawnState } from './frontier-dawn-save.js';
import { validCarriage } from './frontier-fortress-save.js';
import { validMagnetCarrier } from './frontier-salvage-save.js';
import { validPayload } from './frontier-airlift-save.js';
import { validCrystal } from './frontier-refraction-save.js';
import { validEscortContact } from './frontier-rescue-save.js';
import { validEndlessSignal } from './frontier-endless.js';
import { validFormation } from './frontier-paths.js';
import { FRONTIER_RULES, ruleAtWave } from '../data/frontier.js';

const MAX_TIME = 1e8 + 60;
const boolKeys = [
  'frontierAimed', 'frontierPriority', 'frontierFinal', 'frontierArmed', 'frontierAuxiliary', 'frontierFired', 'frontierStopped',
];
const timeKeys = [
  'counterStart', 'counterUntil', 'counterOpen', 'frontierStripAt', 'frontierExposedUntil', 'frontierNextChip',
];
const inRange = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const optional = (n, lo, hi) => n === undefined || inRange(n, lo, hi);
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function validEntry(e) {
  if (!optional(e.entryHold, 0, MAX_TIME) || !optional(e.activeHoverSec, 0, MAX_TIME)) return false;
  if (!optional(e.strideDistance, 0, 1e13) || !optional(e.prevStrideDistance, 0, 1e13)) return false;
  if (!optional(e.stridePhase, 0, 1) || !optional(e.prevFacingX, -1, 1)) return false;
  if (!optional(e.prevX, -64, ARENA.width + 64) || !optional(e.prevY, ARENA.spawnY - 120, ARENA.fenceY + 120)) return false;
  if (e.entryControls === undefined) return true;
  if (!record(e.entryControls)) return false;
  for (const [key, status] of Object.entries(e.entryControls)) {
    if (!['freeze', 'paralyze', 'stun'].includes(key) || !record(status)) return false;
    if (!inRange(status.remaining, 0, 6)) return false;
  }
  return true;
}

function validActor(e, f) {
  if (!record(e) || !validEntry(e) || !optional(e.facingX, -1, 1)) return false;
  if (e.march !== undefined && (!f || !validFormation(e))) return false;
  for (const k of boolKeys) if (e[k] !== undefined && typeof e[k] !== 'boolean') return false;
  for (const k of timeKeys) if (!optional(e[k], 0, MAX_TIME)) return false;
  if (!optional(e.counterHits, 0, 3) || !optional(e.counterUses, 0, 1e8)) return false;
  if (e.frontierAimed !== undefined && (e.frontierRule !== 'convoy' || f?.id !== 'convoy')) return false;
  if (e.frontier === undefined) return e.frontierRule === undefined && e.frontierStacks === undefined;
  if (!f || e.frontier !== f.id || typeof e.frontierRule !== 'string' || !Object.hasOwn(FRONTIER_RULES, e.frontierRule)) return false;
  if (e.frontierRule === 'eclipse' || (f.id !== 'eclipse' && f.id !== 'citadel' && e.frontierRule !== f.id)) return false;
  if (!Number.isInteger(e.frontierStacks) || !inRange(e.frontierStacks, 0, 12)) return false;
  if (e.frontierAffinity != null && !DAMAGE_TYPES.includes(e.frontierAffinity)) return false;
  if (!optional(e.frontierDue, -1, MAX_TIME) || !optional(e.frontierWindow, 0.01, 30)) return false;
  return !(e.frontierDue > 0 && e.frontierWindow === undefined);
}

function validApproach(a, stage) {
  if (!record(a)) return false;
  const spec = getStageSpec(stage);
  if (!spec?.boss || a.kind !== spec.boss || (a.frontier ?? null) !== (spec.frontier?.id ?? null)) return false;
  if (!inRange(a.x, ARENA.enemyMinX, ARENA.enemyMaxX) || !inRange(a.y, -500, ARENA.spawnY)) return false;
  if (!inRange(a.prevY, -500, ARENA.spawnY) || !inRange(a.speed, 1, 200)) return false;
  if (!inRange(a.radius, 1, 240) || !['air', 'ground'].includes(a.layer)) return false;
  if (!inRange(a.at, -2, MAX_TIME) || !inRange(a.spawnAt, 0, MAX_TIME)) return false;
  if (Math.abs(a.spawnAt - a.at - 2) > 1e-5) return false;
  return inRange(a.phase, 0, 1) && inRange(a.distance, 0, 400) && inRange(a.prevDistance, 0, 400);
}

export function validEncounterSnapshot(s, stage, f) {
  if (!record(s) || !Array.isArray(s.enemies) || !validEndlessSignal(s)) return false;
  if (Array.isArray(s.director?.queue)) {
    for (const item of s.director.queue) {
      if (item?.squadXp === undefined) continue;
      if (stage < 10 || stage > 50 || item.waveNum !== 1 || item.scoutXp !== undefined || item.isElite || item.isBoss
          || !Number.isInteger(item.squadXp) || !(item.squadXp >= 1 && item.squadXp < ENEMIES[item.kind]?.xp)) return false;
    }
  }
  const schedule = s.systems?.waves;
  if (schedule !== undefined) {
    if (!record(schedule) || !optional(schedule.timeShift, 0, MAX_TIME)) return false;
    if (schedule.waveStartedAt != null && !inRange(schedule.waveStartedAt, 0, s.time + .001)) return false;
    // The previous wave can have a stale total of 20, but its optional
    // Endless counter must never advance play beyond the saved number.
    const wave = s.wave?.current ?? s.wave;
    const maxIndex = s.endless ? Math.max(0, wave - WAVES_PER_STAGE) : 0;
    if (schedule.endlessIndex !== undefined && (!Number.isInteger(schedule.endlessIndex)
        || !inRange(schedule.endlessIndex, 0, maxIndex))) return false;
    if (!optional(schedule.endlessNextAt, 0, s.endless ? s.time + 10.001 : 0)) return false;
    if (schedule.bossWarned !== undefined && typeof schedule.bossWarned !== 'boolean') return false;
    if (schedule.timeShift > 0) {
      // Pulling a wave forward cannot borrow beyond the next scheduled
      // entry. A fresh run has no previous wave to pull forward from.
      const index = s.director?.nextWave;
      if (!Number.isInteger(index) || index <= 0) return false;
      const next = getStagePhases(stage)?.[Math.min(index, WAVES_PER_STAGE - 1)];
      if (!next || schedule.timeShift > next.from + .001) return false;
    }
  }
  const approach = schedule?.approach;
  if (!optional(s.systems?.waves?.bossAt, 0, s.time)) return false;
  if (approach != null && !validApproach(approach, stage)) return false;
  for (const e of s.enemies) {
    if (!validActor(e, f) || !validDawnActor(e, f, s) || !validEscortContact(e, f) || !validCrystal(e, f)
        || !validPayload(e, f) || !validMagnetCarrier(e, f) || !validCarriage(e, f, s)) return false;
  }
  if (f === undefined) return stage <= 260 || s.endless === true || !s.director?.nextWave;
  if (!record(f)) return false;
  if (!s.trial && (f.flank != null || f.pilotId != null || f.echo !== undefined || f.echoAt !== undefined)) return false;
  if (f.echoAt > s.time + MIRROR_WARNING + 1e-6) return false;
  if (!s.endless && s.wave?.current != null && f.wave !== s.wave.current) return false;
  if (!Number.isInteger(f.wave) || !inRange(f.wave, 1, WAVES_PER_STAGE)) return false;
  const spec = getStageSpec(stage);
  if (!spec?.frontier || !validDawnState(f, stage, s, spec.frontier.cycle)) return false;
  if (stage > 260) {
    for (const e of s.enemies) {
      if (e.frontier && e.frontierRule !== ruleAtWave(spec.frontier, e.waveNum)) return false;
    }
  }
  const finale = stage === 260 && f.wave === WAVES_PER_STAGE && f.rule === 'siege';
  if (!finale && f.rule !== ruleAtWave(spec.frontier, f.wave)) return false;
  const completedMask = (1 << Math.ceil(f.wave / 5)) - 1;
  if (f.blockMask > completedMask) return false;
  if (f.id === 'tide' && f.surges + f.interrupts > (f.bossAction?.kind === 'siren' ? 8 : 7)) return false;
  return true;
}
