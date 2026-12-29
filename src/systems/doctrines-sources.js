// Find the player-facing path to one affix, using the same previews as
// settlement and the workshop. This module never rolls a reward, spends
// resources, changes the selected route or records a target in the save.
import { RARITIES, STAGES_PER_CHAPTER, TOTAL_STAGES } from '../shared.js';
import { GEM_AFFIXES, RARITY_INDEX, getGemAffixValue, getGemBucketForAffix } from '../data/meta-catalog.js';
import { preferWashSpare, washKeep } from './doctrines-wash.js';
import { TARGET_WASH_ROUTES } from '../data/doctrines.js';
import {
  DOCTRINES, DOCTRINE_IDS, FRONTIER_START, getDoctrineGoal, getDoctrineRewardPreview, readDoctrines,
} from './doctrines.js';

const fail = (reason) => ({ ok: false, reason });
const stronger = (a, b) => RARITY_INDEX[a.gemRarity] > RARITY_INDEX[b.gemRarity];
const highestFirst = (a, b) => RARITY_INDEX[b.gemRarity] - RARITY_INDEX[a.gemRarity];
const fewerSteps = (a, b) => a.prerequisites.length - b.prerequisites.length;

function preference(active, selected) {
  return (a, b) => Number(b.stage === selected) - Number(a.stage === selected)
    || Number(b.routeId === active) - Number(a.routeId === active)
    || a.stage - b.stage || DOCTRINE_IDS.indexOf(a.routeId) - DOCTRINE_IDS.indexOf(b.routeId);
}

function detail(entry) {
  if (!entry) return null;
  const objective = getDoctrineGoal(entry.routeId, entry.stage);
  return { ...entry, ...objective };
}

// Each rotation is scoped to a single route and chapter. For a given
// unearned map, only the number of OTHER medals already earned there
// affects the next reward. The lowest remaining stage numbers minimize
// the unlock requirement. There is no need to permute the other clears.
function medalSources(view, dossier, prefer) {
  const { unlocked, highestUnlocked, affixId, minRarity } = view;
  const current = [], later = [], future = [];
  const payingRoutes = DOCTRINE_IDS.filter((id) => DOCTRINES[id].affixes.includes(affixId));
  for (const routeId of payingRoutes) {
    const earned = new Set(dossier.routes[routeId].stages);
    for (let first = 1; first <= TOTAL_STAGES; first += STAGES_PER_CHAPTER) {
      const taken = [], remaining = [];
      for (let i = 0; i < STAGES_PER_CHAPTER; ++i) {
        const stage = first + i;
        (earned.has(stage) ? taken : remaining).push(stage);
      }
      for (const stage of remaining) {
        const alternatives = remaining.filter((n) => n !== stage);
        const stages = taken.slice();
        const projected = { doctrines: { routes: { [routeId]: { stages } } } };
        let best = -1;
        for (let i = 0; i <= alternatives.length; ++i) {
          if (i) stages.push(alternatives[i - 1]);
          const prize = getDoctrineRewardPreview(projected, routeId, stage);
          if (prize?.affixId !== affixId) continue;
          const rank = RARITY_INDEX[prize.gemRarity];
          if (rank < RARITY_INDEX[minRarity] || rank <= best) continue;
          best = rank;
          const prerequisites = alternatives.slice(0, i);
          const lastNeeded = Math.max(stage, prerequisites.at(-1) || 0);
          const requiredClears = Math.max(0, lastNeeded - highestUnlocked);
          const available = unlocked && requiredClears === 0;
          const row = {
            ...prize, routeId, stage, chapter: Math.ceil(stage / STAGES_PER_CHAPTER),
            chapterOwned: taken.length, requiredClears, unlockAfter: lastNeeded - 1,
            prerequisites, nextStage: available ? prerequisites[0] ?? stage : null,
          };
          if (!available) future.push(row);
          else if (i) later.push(row);
          else current.push(row);
          if (rank === RARITY_INDEX.supreme) break;
        }
      }
    }
  }
  current.sort((a, b) => highestFirst(a, b) || prefer(a, b));
  later.sort((a, b) => highestFirst(a, b) || fewerSteps(a, b) || prefer(a, b));
  const immediate = current[0];
  const planned = later.find((row) => !immediate || stronger(row, immediate));
  const best = planned || immediate;
  future.sort((a, b) => a.requiredClears - b.requiredClears || highestFirst(a, b)
    || fewerSteps(a, b) || prefer(a, b));
  const next = future.find((row) => !best || stronger(row, best));
  return {
    immediate: detail(immediate), planned: detail(planned), nextUnlock: detail(next),
    immediateCount: current.length, payingRoutes,
  };
}

function trialSources(profile, view, dossier, prefer, preview) {
  const trials = [], locked = [];
  const priority = { win: 0, withMedal: 1, medalFirst: 2 };
  for (const routeId of [null, ...DOCTRINE_IDS]) {
    const selected = { ...profile, doctrines: { ...dossier, active: routeId } };
    for (let stage = FRONTIER_START + STAGES_PER_CHAPTER - 1; stage <= TOTAL_STAGES; stage += STAGES_PER_CHAPTER) {
      const offer = preview(selected, stage);
      if (!offer || offer.claimed) continue;
      const base = offer.affixId === view.affixId;
      const withMedal = offer.withMedalAffixId === view.affixId;
      if (!base && !withMedal) continue;
      // The same medal can move the trial prize one affix along the
      // rotation. A player wanting the unshifted prize can safely take
      // the medal on the ordinary map first.
      const condition = base && withMedal ? 'win' : withMedal ? 'withMedal' : 'medalFirst';
      const requiredClears = offer.unlocked ? 0 : Math.max(1, stage - profile.campaign.highestCleared);
      const row = {
        routeId, stage, condition, requiredClears, unlockAfter: stage, unlocked: offer.unlocked,
        gemRarity: 'supreme', affixId: view.affixId, baseAffixId: offer.affixId,
        freeSlots: offer.freeSlots, full: offer.full, convertedCoins: offer.convertedCoins,
        medalAffixId: offer.medalAffixId, withMedalAffixId: offer.withMedalAffixId,
        ...(condition === 'win' ? {} : getDoctrineGoal(routeId, stage)),
      };
      (offer.unlocked ? trials : locked).push(row);
    }
  }
  const compare = (a, b) => a.requiredClears - b.requiredClears
    || priority[a.condition] - priority[b.condition] || prefer(a, b);
  return { trials: trials.sort(compare), trialUnlock: locked.sort(compare)[0] || null };
}

export function workshopAccess(dossier, highest, routeId, frontier) {
  const stages = dossier.routes[routeId].stages;
  const earned = frontier ? stages.filter((n) => n >= FRONTIER_START).length : stages.length;
  const required = frontier ? 3 : 5;
  return { earned, required, unlocked: earned >= required || (!frontier && highest >= FRONTIER_START - 1) };
}

function workshop(profile, view, dossier, getOptions, equipped, keep) {
  const { affixId, minRarity, bucket, highestUnlocked } = view;
  const routeId = DOCTRINE_IDS.find((id) => TARGET_WASH_ROUTES[id].regular.includes(affixId)
    || TARGET_WASH_ROUTES[id].frontier.includes(affixId));
  if (!routeId) return null;
  const frontier = TARGET_WASH_ROUTES[routeId].frontier.includes(affixId);
  const stages = new Set(dossier.routes[routeId].stages);
  const { earned, required, unlocked } = workshopAccess(dossier, profile.campaign.highestCleared, routeId, frontier);
  const floor = RARITIES[Math.max(RARITY_INDEX.epic, RARITY_INDEX[minRarity])];
  const eligible = profile.gems.bag.filter((g) => g.affixId !== affixId && !g.locked && !g.pendingWash && !keep.has(g.id)
    && getGemBucketForAffix(g.affixId) === bucket && RARITY_INDEX[g.rarity] >= RARITY_INDEX[floor]
    && getGemAffixValue(affixId, g.rarity) !== null && !equipped(profile, g.id));
  // Prefer the cheapest suitable spare. Direct the user to the workshop
  // for its standard confirmation. This query is never a spending action.
  if (eligible.length > 1) eligible.sort(preferWashSpare(profile.gems.bag));
  const options = eligible.length ? getOptions(profile, eligible[0].id).options : [];
  const offer = options.find((row) => row.affixId === affixId) ?? null;
  let nextStage = null;
  if (!unlocked && view.unlocked) {
    for (let n = frontier ? FRONTIER_START : 1; n <= highestUnlocked; ++n) {
      if (!stages.has(n)) { nextStage = n; break; }
    }
  }
  return {
    routeId, frontier, required, earned, unlocked, minRarity: floor, nextStage,
    sourceCount: eligible.length, offer,
  };
}

export function createRewardSources({ previewTrial, getWashOptions, equipped, gemLimit }) {
  return function getDoctrineRewardSources(profile, options) {
    const highest = profile?.campaign?.highestCleared;
    if (!Number.isInteger(highest) || highest < 0 || highest > TOTAL_STAGES
        || !Array.isArray(profile.gems?.bag) || profile.gems.bag.length > gemLimit
        || (profile.campaign.frontierTrials !== undefined && !Array.isArray(profile.campaign.frontierTrials))
        || profile.gems.bag.some((g) => !g || typeof g.affixId !== 'string' || !Object.hasOwn(GEM_AFFIXES, g.affixId)
          || getGemAffixValue(g.affixId, g.rarity) === null)) return fail('invalidProfile');
    const dossier = readDoctrines(profile.doctrines, highest);
    if (!dossier) return fail('invalidProfile');
    const affixId = options?.affixId;
    if (typeof affixId !== 'string' || !Object.hasOwn(GEM_AFFIXES, affixId)) return fail('invalidAffix');
    const keep = washKeep(profile.gems.bag, options);
    if (!keep) return fail('invalidKeepIds');
    const desired = options.minRarity === undefined ? RARITIES[0] : options.minRarity;
    if (!RARITIES.includes(desired)) return fail('invalidRarity');
    const minRarity = RARITIES.find((r) => RARITY_INDEX[r] >= RARITY_INDEX[desired]
      && getGemAffixValue(affixId, r) !== null);
    if (!minRarity) return fail('invalidRarity');
    const freeSlots = gemLimit - profile.gems.bag.length;
    const owned = profile.gems.bag.filter((g) => g.affixId === affixId);
    const view = {
      ok: true, affixId, minRarity, bucket: getGemBucketForAffix(affixId),
      highestUnlocked: Math.min(TOTAL_STAGES, highest + 1),
      owned: owned.length, ownedAtTier: owned.filter((g) => RARITY_INDEX[g.rarity] >= RARITY_INDEX[minRarity]).length,
      unlocked: highest > 0 || dossier.debriefed, freeSlots, full: !freeSlots,
    };
    // Winning a replay auto-selects the next map. A published multi-map
    // itinerary must not change its final stage just because that happened.
    const prefer = preference(dossier.active, options.stablePath ? null : profile.campaign.selectedStage);
    return {
      ...view, ...medalSources(view, dossier, prefer),
      ...trialSources(profile, view, dossier, prefer, previewTrial),
      wash: workshop(profile, view, dossier, getWashOptions, equipped, keep),
    };
  };
}
