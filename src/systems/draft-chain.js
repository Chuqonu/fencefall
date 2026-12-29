/**
 * Optional two/three-card selections. Every branch goes through the normal
 * card pool in its original order and sees exactly the same RNG stream as
 * choosing the displayed cards individually. No extra draws or rerolls.
 */
import {chooseDraft} from './drafts.js';
import {blocksBlueprint, blueprintPath, CHAIN_UNLOCK_STAGE, readBlueprints} from './blueprints.js';
import {DOCTRINES, getDoctrineDraftHint} from './doctrines.js';
import {getCard} from '../data/skills.js';

export function chainSize(state) {
  if (!state || state.phase !== 'draft' || !state.draft || state.eliteRoulette
      || (state.profileSnapshot?.campaign?.highestCleared || 0) < CHAIN_UNLOCK_STAGE) return 1;
  const queued = state.pendingDrafts;
  return Number.isInteger(queued) && queued > 0 ? Math.min(3, queued + 1) : 1;
}

export function setChainMode(profile, run, enabled) {
  const highest = profile?.campaign?.highestCleared || 0;
  if (typeof enabled !== 'boolean' || chainSize(run) < 2 || highest < CHAIN_UNLOCK_STAGE) {
    return {ok:false, reason:'chainUnavailable'};
  }
  const book = readBlueprints(profile.blueprints, highest);
  if (!book) return {ok:false, reason:'invalidPlan'};
  book.chain = enabled;
  profile.blueprints = book;
  return {ok:true, enabled};
}

// Only draft fields are mutable during previews. Leave dense enemy and
// projectile arrays, the catalog and the inventory out of the copy path.
function projection(state) {
  return {
    ...state, draft:{...state.draft}, upgrades:{...state.upgrades},
    learnedSkills:[...state.learnedSkills], skillCooldowns:{...state.skillCooldowns},
    skillDamage:{...state.skillDamage}, systems:{...state.systems},
    gun:{...state.gun, mods:{...state.gun?.mods}}, events:[],
  };
}

function nextIndex(sim, first) {
  // The two uncapped options both carry the primary slot ID. A repeated
  // tactical pick should keep boosting skills, not silently switch to gun.
  if (first.id==='skill_overclock' || first.id==='gun_overclock') {
    const same=sim.draft.options.findIndex(option=>option.id===first.id);
    if (same>=0) return same;
  }
  const path = blueprintPath(sim);
  const style = DOCTRINES[sim.metaStats?.doctrine?.id];
  let choice = 0;
  let best = -Infinity;
  for (const [i, option] of sim.draft.options.entries()) {
    const card = getCard(option.id) || option;
    let score = option.tier * 10;
    if (option.kind === 'combo' || option.kind === 'evolution') score += 40;
    if (option.skillId === first.skillId) score += 25;
    if (style?.skills.includes(option.skillId)) score += 12;
    if (option.kind === 'learn') score += sim.learnedSkills.length < 2 ? 22 : -18;
    if (getDoctrineDraftHint(sim, card)?.relevant) score += 60;
    if (path?.candidates.has(option.id)) score += 500;
    if (blocksBlueprint(sim, card, path)) score -= 1000;
    if (score > best) {
      best = score;
      choice = i;
    }
  }
  return choice;
}

export function previewChain(state, index) {
  const size = chainSize(state);
  const first = state?.draft?.options?.[index];
  if (size === 1 || !Number.isInteger(index) || !first) return null;
  const sim = projection(state);
  const cards = [], picks = [];
  for (let i=0; i<size; i++) {
    if (sim.phase !== 'draft' || !sim.draft) return null;
    const pick = i ? nextIndex(sim,first) : index;
    const card = sim.draft.options[pick];
    if (!card || !chooseDraft(sim,pick).ok) return null;
    picks.push(pick);
    cards.push(card);
  }
  const signature = [state.runId,state.rng,state.pendingDrafts,...cards.map(c=>c.id)].join('/');
  return {cards,picks,signature};
}

export function takeChain(state, index, expected) {
  const plan = previewChain(state,index);
  if (!plan || expected !== plan.signature) return {ok:false,reason:'chainUnavailable'};
  let first;
  for (const i of plan.picks) {
    const result = chooseDraft(state,i);
    if (!result.ok) throw new Error('Draft changed while resolving its preview');
    first ??= result;
  }
  return {...first, queuedPicks:state.pendingDrafts, chain:plan.cards.map(c=>c.id)};
}
