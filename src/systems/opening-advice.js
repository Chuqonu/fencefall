/** A first-hand hint only. It may point to any of the actual offers.
 * It never modifies the pool, reroll order, chosen cards or medal rules. */
import {getCard, getSkillMetaMultiplier, SKILLS} from '../data/skills.js';
import {getStageSpec} from '../data/expeditions.js';
import {ENEMIES,resolveElementResist} from '../data/enemies.js';
import {DOCTRINES} from '../data/doctrines.js';
import {activePlan} from './blueprints.js';

const copy=(zh,en)=>({zh,en});
const primary={
  gun_burst:copy('连发压制冲锋','Burst into rushers'),
  gun_volley:copy('齐射覆盖多路','Cover more lanes'),
  gun_dmg_amp:copy('强化主炮，可接分裂','Boost the gun for Split'),
  gun_rapid_fire:copy('提速，快速补枪','Fire more often'),
  gun_split_2:copy('分裂清理密集目标','Split shots into crowds'),
  gun_pierce_bounce:copy('弹射打击多名敌人','Bounce through crowds'),
  gun_pierce:copy('打穿前排','Pierce the front line'),
  gun_electro_bullet:copy('电击麻痹快敌','Shock fast enemies'),
  gun_cryo_bullet:copy('冻住快敌','Freeze rushers'),
  gun_fire_bullet:copy('持续点燃','Keep applying Burn'),
  gun_explosive:copy('爆破清群','Blast packed groups'),
};
const startSkill={
  armored_car:copy('冲撞击退地面敌人','Ram ground enemies back'),
  thermobaric:copy('爆炸清理密集敌人','Blast clustered enemies'),
  dry_ice:copy('冻结前排，拖慢冲锋','Freeze the front ranks'),
  electro_pierce:copy('电击穿透敌群','Pierce groups with shock'),
  ice_storm:copy('大范围冻结','Freeze a crowd'),
  cyclone:copy('聚怪方便集火','Pull groups together'),
  high_energy_ray:copy('持续照射密集敌人','Sweep through groups'),
};
const gunPriority={
  gun_burst:45,gun_volley:42,gun_dmg_amp:35,gun_rapid_fire:28,gun_split_2:54,gun_pierce:40,gun_pierce_bounce:32,
  gun_electro_bullet:31,gun_cryo_bullet:32,gun_fire_bullet:30,gun_explosive:41,
};

// Use a named target and the actual ballistic multiplier, never imply that
// an entire chapter is weak to an element because a single monster is.
export function bestMatch(defs,boss,skill,elements) {
  let match=null;
  for (const element of elements) {
    for (const def of defs) {
      if (!def || (!skill?.hitsAir && (def.layer==='air'||def.special?.flying))) continue;
      if (element==='ice' && def.healOnFreeze>0) continue;
      const mult=resolveElementResist(def,element,skill?.isBallistic===true);
      if (mult<=1 || (match && (mult<match.mult || (mult===match.mult && def!==boss)))) continue;
      match={def,element,mult,boss:def===boss,percent:Math.round((mult-1)*100)};
    }
  }
  return match;
}

function assess(state,stage,card) {
  const skill=SKILLS[card.skillId];
  if (!skill) return null;
  const gun=skill.id==='gun';
  if ((!gun && card.kind!=='learn') || (gun && !primary[card.id])) return null;
  const element=card.effects?.convertElement||skill.damageType;
  const boss=ENEMIES[stage.boss];
  const kinds=stage.allEnemyKinds.map(id=>ENEMIES[id]).filter(Boolean);
  const air=kinds.some(k=>k.layer==='air' || k.special?.flying===true);
  const hitsAir=skill.hitsAir;
  if (!hitsAir && boss?.layer==='air') return null;
  if (boss?.resists?.[element]===0 || (element==='ice' && boss?.healOnFreeze>0)) return null;
  const level=state.metaStats?.skillLevels?.[skill.id]||1;
  const doctrine=state.metaStats?.doctrine;
  const route=DOCTRINES[doctrine?.id];
  const affinity=route?.skills.includes(skill.id);
  let score=gun?gunPriority[card.id]:38;
  // A skill practiced in the armory is stronger before its first level-up.
  // Gun level is already part of every build, so value its specific mod.
  if (!gun) score+=Math.min(43,(getSkillMetaMultiplier(skill.id,level)-1)*13);
  const gunLevel=state.metaStats?.skillLevels?.gun||1;
  if (!gun) score-=Math.min(42,Math.max(0,gunLevel-level)*2.2);
  if (affinity) score+=18;
  if (air) score+=hitsAir?7:-30;
  if (gun && doctrine?.id==='breach') score+=19;
  if (gun && card.id==='gun_burst' && level>=6) score+=6;
  if (gun && card.id==='gun_volley') score+=level>=10?7:0;
  if (gun && card.id==='gun_volley' && state.metaStats?.gunVolleyBonus>=2) score-=18;
  if (skill.id==='armored_car' && !air) score+=4;
  if (skill.id==='dry_ice' || skill.id==='thermobaric') score+=4;
  if (skill.id==='electro_pierce' && doctrine?.id==='arc' && doctrine.picks?.[3]===1) score+=22;
  if (skill.id==='dry_ice' && state.metaStats?.resonance?.shatterMult) score+=16;
  if (skill.id==='thermobaric' && state.metaStats?.resonance?.steamBurstMult) score+=16;
  if (air && !hitsAir && level<6) return null;
  const best=bestMatch(kinds,boss,skill,[element]);
  const penalty=kinds.some(k=>k.resists?.[element]<.6);
  if (best) score+=5;
  if (penalty) score-=10;
  score+=Math.min(14,Math.max(0,state.metaStats?.elemDmg?.[element]||0)*10);
  const advantage=air && hitsAir;
  const reason=advantage?copy('能同时拦截空中和地面敌人','Covers air and ground')
    :gun?primary[card.id]:startSkill[skill.id]||copy('新增一门自动武器','Add an automatic weapon');
  return {id:card.id,skillId:skill.id,level,score,reason,advantage};
}

export function openingAdvice(state) {
  if (!state?.draft?.options?.length || state.endless || state.phase!=='draft' || state.eliteRoulette
    || Object.keys(state.upgrades||{}).length || activePlan(state.profileSnapshot)) return null;
  const stage=getStageSpec(state.stageNumber||state.stageId||1);
  if (!Array.isArray(stage?.allEnemyKinds)) return null;
  let best=null;
  for (const [index,option] of state.draft.options.entries()) {
    const card=getCard(option?.id);
    if (!card) continue;
    const fit=assess(state,stage,card);
    if (!fit || fit.score<30 || (best && fit.score<=best.score)) continue;
    best={...fit,index};
  }
  return best;
}
