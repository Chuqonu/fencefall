/**
 * Combat plans and the field record. These describe existing evolutions
 * and combos. They never grant a skill, permanently raise damage or spend
 * reinforcement materials (profile.currencies.blueprints).
 */
import {TOTAL_STAGES} from '../shared.js';
import {DRAFT_CARDS, DRAFT_CARD_MAP} from '../data/skills.js';

export const PLAN_UNLOCK_STAGE = 3;
export const PLAN_CARDS = Object.freeze(DRAFT_CARDS.filter(c =>
  c.kind === 'combo' || c.kind === 'evolution' || c.tier >= 3));
const targetIds = new Set(PLAN_CARDS.map(c => c.id));
const styles = ['standard', 'breach', 'arc', 'guard'];
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

export function createBlueprints() {
  return {targets: {standard: null, breach: null, arc: null, guard: null}, mastered: {}};
}

/** A missing field migrates to a fresh record. Corrupt records return null. */
export function readBlueprints(value, highest) {
  const out = createBlueprints();
  if (value === undefined) return out;
  if (!Number.isInteger(highest) || highest < 0 || highest > TOTAL_STAGES
      || !isMap(value) || !isMap(value.targets) || !isMap(value.mastered)
      || Object.keys(value).some(k => k !== 'targets' && k !== 'mastered')
      || Object.keys(value.targets).some(k => !styles.includes(k))) return null;
  for (const k of styles) {
    const id = value.targets[k];
    if (id !== null && (!targetIds.has(id) || highest < PLAN_UNLOCK_STAGE)) return null;
    out.targets[k] = id;
  }
  for (const [id, stage] of Object.entries(value.mastered)) {
    if (!targetIds.has(id) || !Number.isInteger(stage) || stage < 1 || stage > highest) return null;
    out.mastered[id] = stage;
  }
  return out;
}

export function activePlan(profile) {
  const style = profile?.doctrines?.active || 'standard';
  const id = profile?.blueprints?.targets?.[style];
  return (profile?.campaign?.highestCleared || 0) >= PLAN_UNLOCK_STAGE && targetIds.has(id)
    ? DRAFT_CARD_MAP[id] : null;
}

export function setBlueprint(profile, request) {
  const highest = profile?.campaign?.highestCleared || 0;
  if (highest < PLAN_UNLOCK_STAGE) return {ok: false, reason: 'planLocked'};
  const style = profile?.doctrines?.active || 'standard';
  const next = readBlueprints(profile.blueprints, highest);
  if (!next || !styles.includes(style) || !isMap(request)
      || (request.id !== null && !targetIds.has(request.id))) return {ok: false, reason: 'invalidPlan'};
  next.targets[style] = request.id;
  profile.blueprints = next;
  return {ok: true, style, id: request.id};
}

/** Called only on a fresh settlement. Capture a first win, never a replay tier upgrade. */
export function recordBlueprints(profile, state) {
  const stage = state?.stageNumber;
  if (!profile || state?.phase !== 'victory' || state.endless
      || !Number.isInteger(stage) || stage < 1 || stage > TOTAL_STAGES) return [];
  const record = readBlueprints(profile.blueprints, Math.max(stage, profile.campaign?.highestCleared || 0));
  if (!record) return [];
  const earned = [];
  for (const card of PLAN_CARDS) {
    const rank = state.upgrades?.[card.id];
    if (!Number.isInteger(rank) || rank < 1 || rank > card.maxRank || record.mastered[card.id]) continue;
    record.mastered[card.id] = stage;
    earned.push(card.id);
  }
  profile.blueprints = record;
  return earned;
}
