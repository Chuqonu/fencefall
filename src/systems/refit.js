/** Stage preparation spends only earned training currencies. There are no
 * separate ranks or discounts here. All changes go through applyTraining on a
 * disposable copy and are committed together after checking the shown totals.
 */
import {GEAR_SLOTS,clone} from '../shared.js';
import {getStageSpec,highestUnlockedStage} from '../data/expeditions.js';
import {
  GEAR_SLOT_MAX_LEVEL, BASTION_MAX_LEVEL, WALL_SKILLS, getSlotReinforceCost,
  getSkillMaxMetaLevel, getSkillUpgradeCost, getBastionUpgradeCost,
} from '../data/meta-catalog.js';
import {getSkillMilestones} from '../data/skills.js';
import {activePlan,planInLobby} from './blueprints.js';
import {DOCTRINES} from './doctrines.js';
import {MAX_CURRENCY_AMOUNT, applyTraining, computeMetaStats, getUnlockedSkills} from './progression.js';

export const REFIT_POLICIES=Object.freeze(['balanced','gun','wall','research']);
export const REFIT_SHARES=Object.freeze([25,50,100]);
const funds=['coins','blueprints','wallMats','manuals'];
const stale=()=>({ok:false,reason:'staleTraining'});
const invalid=()=>({ok:false,reason:'invalidTraining'});
const valid=n=>Number.isSafeInteger(n) && n>=0 && n<=MAX_CURRENCY_AMOUNT;
const itemCost = (item,level) => item.kind==='skill'?getSkillUpgradeCost(item.id,level)
  :item.kind==='gear'?getSlotReinforceCost(level):getBastionUpgradeCost(level);

function investmentTargets(p,stage,focus,stats) {
  const spec=getStageSpec(stage);
  const active=p.doctrines?.active;
  const plan=activePlan(p);
  const gate=plan && planInLobby(stats,plan.id)?.blocked;
  const route=DOCTRINES[active];
  const unlocked=getUnlockedSkills(p);
  const wanted=[gate?.skill,plan?.skillId,...(plan?.requiresSkills||[]),
    ...(spec.frontier?.skills||spec.advice?.skills||[]),...(route?.skills||[]),
    'thermobaric','electro_pierce','dry_ice','cyclone','high_energy_ray'];
  const skills=[...new Set(wanted)].filter(id=>id!=='gun' && unlocked.includes(id)).slice(0,3);
  const control=['dry_ice','ice_storm','thermobaric'].find(id=>unlocked.includes(id));
  const gear=id=>({id,kind:'gear',from:p.gear.slotLevels[id],cap:Math.min(p.commander.level,GEAR_SLOT_MAX_LEVEL)});
  const skill=id=>({id,kind:'skill',from:p.skills[id],cap:getSkillMaxMetaLevel(id)});
  const wall={id:'wall',kind:'wall',from:p.bastion.level,cap:BASTION_MAX_LEVEL};
  const gun=skill('gun');
  if (focus==='gun') return [gun,gear('bracer'),gear('helmet'),gear('boots'),gear('pants')];
  if (focus==='wall') return [wall,gear('armor'),...(control?[skill(control)]:[])];
  if (focus==='research') {
    const extra=unlocked.filter(id=>id!=='gun' && !skills.includes(id));
    return [...skills.map(skill),gear('gloves'),gun,...extra.map(skill)];
  }
  // Within a round, prioritize one core skill, the wall, then trailing parts.
  // A skill-specific plan can put an unmet research milestone first.
  const selected=skills.map(skill);
  const slots=GEAR_SLOTS.map(gear).sort((a,b)=>a.from-b.from);
  return gate?.kind==='level'
    ? [...selected.slice(0,1),gun,wall,...slots,...selected.slice(1)]
    : [gun,wall,...slots,...selected];
}

function bill(items,limits) {
  const spent=Object.fromEntries(funds.map(key=>[key,0]));
  // Iterating over actual capped levels bounds even a maximal profile.
  let changed;
  do {
    changed=false;
    for (const item of items) {
      if (item.to>=item.cap) continue;
      const cost=itemCost(item,item.to);
      if (Object.keys(cost).some(key=>cost[key]+spent[key]>limits[key])) continue;
      item.to++;
      for (const [key,amount] of Object.entries(cost)) {
        item.cost[key]=(item.cost[key]||0)+amount;
        spent[key]+=amount;
      }
      changed=true;
    }
  } while (changed);
  return spent;
}

function points(stats) {
  return Object.fromEntries(['combatPower','baseAtk','wallMaxHp','wallFlatDr','wallPctDr',
    'critChance','critDamage','gunDmgPct','eliteBossDmgPct','cdr','gunMagBonus'].map(key=>[key,stats[key]]));
}

function quote(p,request) {
  if (!p?.commander || !p.campaign || !p.currencies || !p.gear?.slotLevels || !p.skills || !p.bastion
      || !Number.isInteger(p.commander.level) || p.commander.level<1
      || !funds.every(key=>valid(p.currencies[key]))) return invalid();
  const {focus,stage,share}=request||{};
  if (!REFIT_POLICIES.includes(focus) || !REFIT_SHARES.includes(share)
      || !Number.isInteger(stage) || stage<1 || stage>highestUnlockedStage(p)) return invalid();
  const limits=Object.fromEntries(funds.map(key=>[key,p.currencies[key]]));
  // A percentage of coins only. Materials are itemized in the review.
  limits.coins=Math.floor(limits.coins/(100/share));
  const initial=computeMetaStats(p);
  const items=investmentTargets(p,stage,focus,initial).map(target=>({...target,to:target.from,cost:{}}));
  if (items.some(row=>!valid(row.from) || !valid(row.cap))) return invalid();
  const cost=bill(items,limits);
  const left=Object.fromEntries(funds.map(k=>[k,p.currencies[k]-cost[k]]));
  const changes=items.filter(it=>it.to>it.from);
  const next=items.filter(it=>it.to<it.cap).map(it=>({
    kind:it.kind,id:it.id,level:it.to+1,cost:itemCost(it,it.to),
  })).sort((a,b)=>a.cost.coins-b.cost.coins);
  if (!changes.length) {
    const affordable=next.some(it=>Object.entries(it.cost).every(([k,v])=>p.currencies[k]>=v));
    return {ok:false,reason:!next.length?'maxLevel':affordable?'refitBudget':'refitMaterials',next,limits,left};
  }
  // Build a small stats view without copying the reward ledger on tab changes.
  const projected={...p,skills:{...p.skills},bastion:{...p.bastion},gear:{...p.gear,slotLevels:{...p.gear.slotLevels}}};
  for (const row of changes) {
    if (row.kind==='gear') projected.gear.slotLevels[row.id]=row.to;
    if (row.kind==='skill') projected.skills[row.id]=row.to;
    if (row.kind==='wall') projected.bastion.level=row.to;
    row.count=row.to-row.from;
    const levels=row.kind==='wall'?WALL_SKILLS:row.kind==='skill'?getSkillMilestones(row.id):[];
    row.unlocks=levels.filter(item=>{
      const n=item.unlockLevel??item.level;
      return n>row.from && n<=row.to;
    }).map(item=>item.unlockLevel??item.level);
  }
  const before=points(initial),after=points(computeMetaStats(projected));
  return {
    ok:true,stage,focus,share,limits,changes,cost,left,before,after,
    levels:changes.reduce((n,item)=>n+item.count,0),powerGain:after.combatPower-before.combatPower,
    strategy:p.doctrines?.active||null,target:activePlan(p)?.id||null,
  };
}

export function previewRefit(profile,request) {
  return quote(profile,request);
}

export function applyRefit(profile,request) {
  if (!request?.expected?.ok) return stale();
  const actual=quote(profile,request);
  if (!actual.ok) return actual;
  try {
    if (JSON.stringify(request.expected)!==JSON.stringify(actual)) return stale();
  } catch { return stale(); }
  const next=clone(profile);
  for (const row of actual.changes) {
    const result=applyTraining(next,{kind:row.kind,id:row.kind==='wall'?undefined:row.id,count:row.count});
    if (!result.ok || result.from!==row.from || result.to!==row.to) return stale();
  }
  if (!funds.every(k=>next.currencies[k]===actual.left[k])
      || JSON.stringify(points(computeMetaStats(next)))!==JSON.stringify(actual.after)) return stale();
  profile.skills=next.skills;
  profile.gear.slotLevels=next.gear.slotLevels;
  profile.bastion=next.bastion;
  profile.currencies=next.currencies;
  profile.currency=next.currency;
  return actual;
}
