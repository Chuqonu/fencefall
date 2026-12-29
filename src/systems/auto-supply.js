/** A local preference, available after one campaign clear. Only drops
 * created on this simulation step qualify. A restored, already open box
 * always waits for the player's confirmation. No previews or extra rolls.
 */
import {DRAFT_CARD_MAP} from '../data/skills.js';

export const AUTO_SUPPLY_STAGE=1;
const MAX_TOTAL=1_000_000;
export const canAutoSupply=profile=>(profile?.campaign?.highestCleared||0)>=AUTO_SUPPLY_STAGE;
export const autoSupplyOn=profile=>canAutoSupply(profile)&&profile?.settings?.autoSupply===true;

function write(settings,enabled) {
  if(!settings)return;
  if(enabled)settings.autoSupply=true;
  else delete settings.autoSupply;
}

export function syncAutoSupply(profile,state) {
  // Synchronize this preference only. Never change the snapshot's build,
  // progress, tactical route, inventory, or any of the rolled choices.
  write(state?.profileSnapshot?.settings,autoSupplyOn(profile));
}

export function setAutoSupply(profile,state,enabled) {
  if(!profile?.settings||typeof enabled!=='boolean'||(enabled&&!canAutoSupply(profile)))
    return {ok:false,reason:'supplyLocked'};
  write(profile.settings,enabled);
  syncAutoSupply(profile,state);
  return {ok:true,enabled};
}

export function rememberSupply(state,awarded) {
  if(!awarded?.ok||!awarded.awardedCards?.length)return;
  state.systems??={};
  const prev=state.systems.supplyRecap;
  if(prev?.boxes>=MAX_TOTAL)return;
  const recent=prev?.recent?.slice(-2)||[];
  recent.push({wave:awarded.wave,ids:awarded.awardedCards.slice()});
  state.systems.supplyRecap={
    boxes:(prev?.boxes||0)+1,
    cards:(prev?.cards||0)+awarded.awardedCards.length,
    recent,at:state.time,
  };
}

// Recap is presentation only, with no claim ID or economic authority.
export function validSupplyRecap(value,elapsed) {
  if(value===undefined)return true;
  const int=(n,max)=>Number.isInteger(n)&&n>0&&n<=max;
  if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).length!==4 ||
      !int(value.boxes,MAX_TOTAL)||!int(value.cards,5*value.boxes)||value.cards<value.boxes||
      !Number.isFinite(value.at)||value.at<0||value.at>elapsed+1e-5||
      !Array.isArray(value.recent)||value.recent.length!==Math.min(3,value.boxes))return false;
  let recorded=0;
  for(const entry of value.recent) {
    if(!entry || typeof entry!=='object' || Array.isArray(entry)||Object.keys(entry).length!==2||
        !int(entry.wave,MAX_TOTAL)||!Array.isArray(entry.ids)||entry.ids.length<1||entry.ids.length>5||
        !entry.ids.every(id=>typeof id==='string'&&(Object.hasOwn(DRAFT_CARD_MAP,id)||
          id==='gun_overclock'||id==='skill_overclock')))return false;
    recorded+=entry.ids.length;
  }
  const before=value.boxes-value.recent.length;
  return value.cards>=recorded+before&&value.cards<=recorded+before*5;
}
