/** Shared set information for parts, saved equipment and live projections. */
import { GEAR_SETS } from '../data/runes.js';
import { computeGearSetBonuses } from '../systems/runes.js';
import { h } from './controls.js';
import { catalogIcon } from './icons.js';

export const PATTERN_ART = Object.freeze({
  vanguard_ballistics: { icon:'gun', accent:'#ffc862', short:'Vanguard' },
  aegis_bastion: { icon:'armored_car', accent:'#a5d6ff', short:'Aegis' },
  tesla_grid: { icon:'electro_pierce', accent:'#d7b6ff', short:'Voltaic' },
  tempest_recon: { icon:'cyclone', accent:'#79eeb6', short:'Tempest' },
  cryo_containment: { icon:'ice_storm', accent:'#7eeaff', short:'Cryo' },
  pyroclast_ordnance: { icon:'fuel_bomb', accent:'#ff9b75', short:'Pyroclast' },
});

export const setName=(lang,id)=>GEAR_SETS[id]?.name[lang]||'';
export const shortName=(lang,id)=>lang==='zh'?setName(lang,id).slice(0,2):PATTERN_ART[id]?.short||'';
export const partSet=item=>item?.setId||item?.imprint?.setId;

export function setMark(ctx,item,compact=false) {
  const id=partSet(item);
  const art=PATTERN_ART[id];
  if (!art) return null;
  const {doc,lang}=ctx;
  const label=(item.setId?(lang==='zh'?'原生':'Native'):(lang==='zh'?'刻印':'Imprint'))+' · '+setName(lang,id);
  return h(doc,'span',{className:compact?'ff-set-dot':'ff-set-tag',style:'--mark:'+art.accent,
    'aria-label':label,title:label,'data-set':id},[
    catalogIcon(doc,art.icon,compact?16:21),compact?null:label,
  ]);
}

export function lostTiers(from,to) {
  return from.filter(entry=>!to.some(other=>entry.setId===other.setId && entry.tier===other.tier));
}

// Reuse actual set rules for loadouts and previews, including intrinsic V14 sets.
export function projectSwap(profile,replacements) {
  const equipped={...profile.gear.equipped};
  for (const r of replacements) equipped[r.slot]=r.to;
  const activeBefore=computeGearSetBonuses(profile).active;
  const activeAfter=computeGearSetBonuses({...profile,gear:{...profile.gear,equipped}}).active;
  return {activeBefore,activeAfter};
}

export function describeResonance(ctx,{activeBefore,activeAfter},includeKept=false) {
  const {doc,lang}=ctx;
  const zh=lang==='zh';
  const rows=[];
  const add=(effect,kind)=>{
    const {setId,tier}=effect;
    const title=(kind==='loss'?(zh?'失去':'Lose'):kind==='gain'?(zh?'激活':'Gain'):(zh?'保留':'Keep'));
    const label=title+' · '+setName(lang,setId)+' ×'+tier;
    rows.push(h(doc,'div',{className:'ff-resonance is-'+kind,'data-effect':setId+'-'+tier},[
      catalogIcon(doc,PATTERN_ART[setId].icon,28),
      h(doc,'span',{},[h(doc,'strong',{text:label}),h(doc,'span',{text:GEAR_SETS[setId]['desc'+tier][lang]})]),
    ]));
  };
  const lost=lostTiers(activeBefore,activeAfter);
  const gained=lostTiers(activeAfter,activeBefore);
  for (const t of lost) add(t,'loss');
  for (const t of gained) add(t,'gain');
  if (includeKept) for (const t of activeAfter) if (!gained.includes(t)) add(t,'keep');
  return rows.length?h(doc,'div',{className:'ff-resonance-list','data-testid':'resonance-changes'},rows):null;
}
