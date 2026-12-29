/**
 * Combat plans and the field record. These describe existing evolutions
 * and combos. They never grant a skill, permanently raise damage or spend
 * reinforcement materials (profile.currencies.blueprints).
 */
import {readGemTarget} from './gem-goal.js';
import {MAX_ACTIVE_SKILLS, TOTAL_STAGES} from '../shared.js';
import {DRAFT_CARDS, DRAFT_CARD_MAP, SKILLS, isCardEligible} from '../data/skills.js';

export const PLAN_UNLOCK_STAGE = 3;
export const CHAIN_UNLOCK_STAGE = 5;
export const PLAN_CARDS = Object.freeze(DRAFT_CARDS.filter(c =>
  c.kind === 'combo' || c.kind === 'evolution' || c.tier >= 3));
const targetIds = new Set(PLAN_CARDS.map(c => c.id));
const styles = ['standard', 'breach', 'arc', 'guard'];
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

export function createBlueprints() {
  return {targets: {standard: null, breach: null, arc: null, guard: null}, mastered: {}, chain: false};
}

/** A missing field migrates to a fresh record. Corrupt records return null. */
export function readBlueprints(value, highest) {
  const out = createBlueprints();
  if (value === undefined) return out;
  if (!Number.isInteger(highest) || highest < 0 || highest > TOTAL_STAGES
      || !isMap(value) || !isMap(value.targets) || !isMap(value.mastered)
      || Object.keys(value).some(k => k !== 'targets' && k !== 'mastered' && k !== 'chain' && k !== 'gemTarget')
      || (value.chain !== undefined && typeof value.chain !== 'boolean')
      || (value.chain && highest < CHAIN_UNLOCK_STAGE)
      || Object.keys(value.targets).some(k => !styles.includes(k))) return null;
  if (Object.hasOwn(value,'gemTarget')) {
    const goal=readGemTarget(value.gemTarget);
    if(!goal)return null;
    out.gemTarget=goal;
  }
  out.chain = value.chain === true;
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

function fork(state) {
  return {
    learnedSkills: [...(state.learnedSkills || [])],
    upgrades: {...state.upgrades},
    metaStats: state.metaStats,
    steps: state.steps ? [...state.steps] : [],
  };
}

function addCard(sim, card) {
  if (card.kind === 'learn') sim.learnedSkills.push(card.skillId);
  sim.upgrades[card.id] = (sim.upgrades[card.id] || 0) + 1;
  sim.steps.push(card);
}

// Alternatives use the same preview state. A blocked first branch must not
// consume a slot or a prerequisite in the second branch.
function anyOf(sim, alternatives, visit) {
  if (!alternatives.length) return null;
  let best;
  let failure;
  for (const alternative of alternatives) {
    const branch = fork(sim);
    const blocked = visit(branch, alternative);
    if (blocked) failure ??= blocked;
    else if (!best || branch.steps.length < best.steps.length) best = branch;
  }
  if (!best) return failure;
  Object.assign(sim, best);
  return null;
}

function needSkill(sim, id, active) {
  return id === 'gun' || sim.learnedSkills.includes(id)
    ? null : needCard(sim, 'learn_' + id, 1, active);
}

function needCard(sim, id, rank, active) {
  const card = DRAFT_CARD_MAP[id];
  if (!card || active.has(id) || rank > card.maxRank) return {kind: 'unavailable', id};
  if ((sim.upgrades[id] || 0) >= rank) return null;
  const skill = card.skillId;
  const level = sim.metaStats?.skillLevels?.[skill] || 1;
  if (card.kind === 'learn') {
    if (sim.learnedSkills.includes(skill)) return null;
    if (sim.learnedSkills.length >= MAX_ACTIVE_SKILLS) return {kind: 'slots', id, skill};
    if (!isCardEligible(card, sim)) return {kind: 'commander', id, skill, level: SKILLS[skill].unlockCommanderLv};
  } else {
    const path = new Set(active).add(id);
    const missing = needSkill(sim, skill, path);
    if (missing) return missing;
    if (level < card.minMetaLevel) return {kind: 'level', id, skill, level: card.minMetaLevel};
    if (!card.bypassExcludesAtMetaLevel || level < card.bypassExcludesAtMetaLevel) {
      const opposed = card.excludesCards.find(k => sim.upgrades[k] > 0);
      if (opposed) return {kind: 'conflict', id, opposed};
    }
    if (!card.bypassPrereqAtMetaLevel || level < card.bypassPrereqAtMetaLevel) {
      for (const req of card.requiresSkills) {
        const fail = needSkill(sim, req, path);
        if (fail) return fail;
      }
      const skillFail = anyOf(sim, card.requiresAnySkills, (branch, req) => needSkill(branch, req, path));
      if (skillFail) return skillFail;
      for (const req of card.requiresCards) {
        const fail = needCard(sim, req, card.requiresCardRanks?.[req] || 1, path);
        if (fail) return fail;
      }
      const cardFail = anyOf(sim, card.requiresAnyCards, (branch, group) => {
        for (const req of group) {
          const fail = needCard(branch, req, 1, path);
          if (fail) return fail;
        }
        return null;
      });
      if (cardFail) return cardFail;
    }
  }
  while ((sim.upgrades[id] || 0) < rank) {
    // Guard the preview against drift from the actual eligibility rules.
    if (!isCardEligible(card, sim)) return {kind: 'unavailable', id};
    addCard(sim, card);
  }
  return null;
}

/** A legal remaining sequence, including repeated ranks and meta-level skips.
 * Only existing, currently eligible cards may be highlighted or focused.
 */
export function blueprintPath(state, id = activePlan(state?.profileSnapshot)?.id) {
  if (!state || !targetIds.has(id)) return null;
  const target = DRAFT_CARD_MAP[id];
  const sim = fork(state);
  sim.steps.length = 0;
  const blocked = needCard(sim, id, 1, new Set());
  const steps = blocked ? [] : sim.steps;
  const candidates = new Set(steps.filter(card => isCardEligible(card, state)).map(c => c.id));
  return {target, blocked, steps, candidates, complete: !blocked && steps.length === 0};
}

export function planInLobby(stats, id) {
  return blueprintPath({metaStats: stats, learnedSkills: stats?.startSkills || [], upgrades: {}}, id);
}

/** Discover conflicts without applying a card or consuming the run's RNG. */
export function blocksBlueprint(state, card, path) {
  if (!path || path.blocked || path.complete || path.candidates.has(card.id)) return false;
  if (card.kind !== 'learn' && !card.excludesCards?.length
      && !path.steps.some(c => c.excludesCards.includes(card.id))) return false;
  const sim = fork(state);
  addCard(sim, card);
  return !!blueprintPath(sim, path.target.id)?.blocked;
}
