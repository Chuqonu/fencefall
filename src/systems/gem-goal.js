/** A player pin is a desired bag count, never a claim, grant or loadout.
 * Historical saves omit it entirely. Keep the same bound as V14 inventory. */
import {GEM_AFFIXES,RARITY_INDEX,getGemAffixValue} from '../data/meta-catalog.js';

export const MAX_GEM_TARGET=1024;
const known=(id,r)=>typeof id==='string'&&Object.hasOwn(GEM_AFFIXES,id)&&
  typeof r==='string'&&Object.hasOwn(RARITY_INDEX,r)&&getGemAffixValue(id,r)!=null;
export function readGemTarget(input) {
  if(!input || typeof input!=='object' || Array.isArray(input) ||
    (Object.getPrototypeOf(input)!==Object.prototype && Object.getPrototypeOf(input)!==null) ||
    Object.keys(input).length!==3 || !['affixId','minRarity','count'].every(k=>Object.hasOwn(input,k)))return null;
  const {affixId,minRarity,count}=input;
  if(!known(affixId,minRarity) || !Number.isInteger(count) || count<1 || count>MAX_GEM_TARGET)return null;
  return {affixId,minRarity,count};
}

function counts(gem,affixId,rarity) {
  return gem.affixId===affixId && RARITY_INDEX[gem.rarity]>=RARITY_INDEX[rarity];
}

// Used to initialize a reversible reservation for a *single* batch preview.
// The pin must never block the last way to make room in a full inventory.
export function trackedGemIds(profile) {
  const goal=readGemTarget(profile?.blueprints?.gemTarget);
  if(!goal||!Array.isArray(profile.gems?.bag)) return [];
  return profile.gems.bag.filter(gem=>counts(gem,goal.affixId,goal.minRarity)).map(gem=>gem.id);
}

function owned(profile,affixId,rarity) {
  let count=0;
  for(const gem of profile.gems.bag) {
    if (counts(gem,affixId,rarity))++count;
  }
  return count;
}

export function setGemTarget(profile,input) {
  const invalid={ok:false,reason:'invalidGemTarget'};
  if(!profile?.blueprints || !Array.isArray(profile.gems?.bag) || !input || typeof input!=='object'
      || Array.isArray(input) || !Object.hasOwn(input,'affixId'))return invalid;
  const {affixId,minRarity}=input;
  if(affixId===null && Object.keys(input).length===1) {
    delete profile.blueprints.gemTarget;
    return {ok:true,gemTarget:null};
  }
  if(!known(affixId,minRarity) || Object.keys(input).length!==2 || !Object.hasOwn(input,'minRarity'))return invalid;
  const count=1+owned(profile,affixId,minRarity);
  if(count>MAX_GEM_TARGET)return {ok:false,reason:'gemBagFull'};
  profile.blueprints.gemTarget={affixId,minRarity,count};
  return {ok:true,gemTarget:{affixId,minRarity,count}};
}

export function gemProgress(profile) {
  const goal=readGemTarget(profile?.blueprints?.gemTarget);
  if(!goal||!Array.isArray(profile.gems?.bag))return null;
  const have=owned(profile,goal.affixId,goal.minRarity);
  return {...goal,have,met:have>=goal.count};
}

// The pin follows the inventory. Choosing another stage or configuring a
// tactic is a separate, explicit action. Resolve a short, reachable next step.
export function firstSource(sources) {
  if(!sources?.ok || !sources.unlocked)return null;
  if (sources.immediate)return {kind:'now',row:sources.immediate};
  const simpleTrial=sources.trials.find(t=>t.condition==='win');
  if(simpleTrial)return {kind:'trial',row:simpleTrial};
  if(sources.planned)return {kind:'plan',row:sources.planned};
  if(sources.trials.length)return {kind:'trial',row:sources.trials[0]};
  if(sources.wash?.offer?.unlocked && sources.wash.offer.affordable)return {kind:'wash',row:sources.wash};
  if(sources.wash?.nextStage)return {kind:'learn',row:sources.wash};
  const next=[sources.nextUnlock,sources.trialUnlock].filter(Boolean).sort((a,b)=>a.requiredClears-b.requiredClears)[0];
  if(next)return {kind:'later',row:next};
  return null;
}
