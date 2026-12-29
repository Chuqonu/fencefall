/** Returning players can have many unclaimed, one-time rewards.
 * Preview on a copy, then confirm the same award list, current space and
 * actual currency changes. Keep the existing individual claim functions as
 * the sole authority for costs, drops, flags and RNG.
 */
import { CURRENCIES, STAGES_PER_CHAPTER, TOTAL_STAGES, clone } from '../shared.js';
import { CHAPTER_CHEST_MILESTONES, STAGE_KEY_MILESTONE_STEP } from '../data/meta-catalog.js';
import {
  GEAR_BAG_LIMIT, GEM_BAG_LIMIT, claimChapterStarChest, claimMission, claimStageKeyMilestone,
  getChapterStars, getMissionStates,
} from './progression.js';

export function availableClaims(profile) {
  const campaign=profile?.campaign;
  if (!campaign || !profile.currencies || !Array.isArray(profile.gear?.bag)
      || !Array.isArray(profile.gems?.bag)) return null;
  const missions=getMissionStates(profile).filter(m=>m.claimable).map(m=>m.id);
  const keys=[];
  for (let n=STAGE_KEY_MILESTONE_STEP;n<=Math.min(campaign.highestCleared,TOTAL_STAGES);n+=STAGE_KEY_MILESTONE_STEP) {
    if (!campaign.claimedStageKeys?.[n]) keys.push(n);
  }
  let gemRoom=GEM_BAG_LIMIT-profile.gems.bag.length;
  let partRoom=GEAR_BAG_LIMIT-profile.gear.bag.length;
  const chests=[];
  let held=0;
  // Protect high-rarity rewards first. A box that does not fit stays claimable.
  for (let index=TOTAL_STAGES/STAGES_PER_CHAPTER-1;index>=0;index--) {
    const stars=getChapterStars(profile,index);
    for (const threshold of [...CHAPTER_CHEST_MILESTONES].reverse()) {
      if (threshold>stars || campaign.claimedChapterChests?.[index+'_'+threshold]) continue;
      const parts=threshold===30?1:0;
      if (gemRoom<1 || partRoom<parts) { held++; continue; }
      chests.push({index,threshold});
      gemRoom--;
      partRoom-=parts;
    }
  }
  return {missions,keys,chests,held,count:missions.length+keys.length+chests.length};
}

function prepare(profile) {
  const list=availableClaims(profile);
  if (!list) return {ok:false,reason:'invalidProfile'};
  if (!list.count) return {ok:false,reason:list.held?'rewardBagFull':'alreadyClaimed',held:list.held};
  const next=clone(profile);
  const stale={ok:false,reason:'staleClaims'};
  for (const id of list.missions) if (!claimMission(next,id).ok) return stale;
  for (const stage of list.keys) if (!claimStageKeyMilestone(next,stage).ok) return stale;
  for (const {index,threshold} of list.chests) {
    const claimed=claimChapterStarChest(next,index,threshold);
    if (!claimed.ok || claimed.rewards.gear.some(e=>e.autoSalvaged)
        || claimed.rewards.gems.some(g=>g.autoConverted)) return stale;
  }
  const amounts={};
  for (const key of CURRENCIES) {
    const before=profile.currencies[key]||0;
    const after=next.currencies[key]||0;
    if (before!==after) amounts[key]=after-before;
  }
  const receipt={
    ...list,amounts,
    gear:next.gear.bag.length-profile.gear.bag.length,
    gems:next.gems.bag.length-profile.gems.bag.length,
    roll:profile.metaRng??null,
  };
  return {ok:true,receipt,next};
}

export function previewClaims(profile) {
  const result=prepare(profile);
  return result.ok?{ok:true,...result.receipt}:result;
}

export function collectClaims(profile,request) {
  const expected=request?.expected;
  if (!expected?.ok) return {ok:false,reason:'staleClaims'};
  const result=prepare(profile);
  if (!result.ok) return result;
  const {receipt,next}=result;
  try {
    if (Object.keys(receipt).some(key=>JSON.stringify(receipt[key])!==JSON.stringify(expected[key]))) {
      return {ok:false,reason:'staleClaims'};
    }
  } catch { return {ok:false,reason:'staleClaims'}; }
  // All successful grants share one persistence boundary. Don't disturb
  // unrelated live view state, the active run or its settlement ledger.
  for (const key of ['campaign','claimedMissions','currency','currencies','gear','gems','metaRng']) {
    if (Object.hasOwn(next,key)) profile[key]=next[key];
  }
  return {ok:true,...receipt};
}
