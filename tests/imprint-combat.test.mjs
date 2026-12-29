import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile,startRun,exportRun} from '../src/engine.js';
import {GEAR_SLOTS} from '../src/shared.js';
import {IMPRINT_GATES} from '../src/systems/doctrines-imprint.js';
import {createGearItem,equipGearItem,previewImprint,applyImprint} from '../src/systems/progression.js';
import {getGunStats} from '../src/systems/hero.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {damageEnemy,killEnemy,applyWallDamage} from '../src/systems/combat.js';
import {applyStatus} from '../src/systems/status.js';
import {validateRun} from '../src/storage.js';

function setup(setId) {
  const profile=createProfile('zh',{nowMs:1700000000000});
  profile.metaRng=925;
  profile.campaign.highestCleared=260;
  profile.campaign.selectedStage=1;
  const trial=IMPRINT_GATES[setId].trial;
  profile.campaign.frontierTrials=[trial];
  profile.campaign.frontierFeats[trial]=1;
  profile.campaign.firstCleared['stage_'+trial]=true;
  profile.commander.level=150;
  const itemIds=GEAR_SLOTS.slice(0,4).map(slot=>{
    const item=createGearItem(profile,{slot,rarity:'supreme'});
    assert.ok(equipGearItem(profile,item.id).ok);
    return item.id;
  });
  const expected=previewImprint(profile,{itemIds,setId});
  assert.ok(applyImprint(profile,{itemIds,setId,expected}).ok);
  const state=startRun({profile,stage:1,seed:42,runId:'resonance-'+setId});
  const saved=validateRun(exportRun(state));
  assert.ok(saved.ok,saved.reason);
  // Remove only the four-piece combat hook from an otherwise identical control.
  const control=structuredClone(state);
  delete control.metaStats.resonance;
  return {state,control};
}

function unit(s,x=175) {
  return spawnEnemy(s,'walker',{x,y:220,hp:10000000,exactStats:true});
}

function react(s,type,damageType) {
  const primary=unit(s);
  const n=unit(s,primary.x+30);
  const edge=unit(s,primary.x+54+primary.radius);
  const far=unit(s,primary.x+80+primary.radius);
  assert.ok(applyStatus(s,primary,{type,duration:2,dps:12}).ok);
  const primaryHit=damageEnemy(s,primary,2,{usePipeline:true,noCrit:true,damageType,
    skillId:damageType==='physical'?'armored_car':damageType==='fire'?'thermobaric':'electro_pierce'});
  assert.equal(s.stats.reactions,1);
  assert.equal(far.hp,10000000);
  return {main:primaryHit,splash:10000000-n.hp,edge:10000000-edge.hp};
}

test('Vanguard full set changes the actual gun reload speed',()=>{
  const {state,control}=setup('vanguard_ballistics');
  const live=getGunStats(state);
  assert.ok(Math.abs(live.reloadTime/getGunStats(control).reloadTime-.8)<.002);
});

test('Tempest four-piece increases kill charge, respects the cap and never charges during overdrive',()=>{
  const {state}=setup('tempest_recon');
  killEnemy(state,unit(state),'gun');
  assert.equal(state.overdrive.charge,4.6);
  state.overdrive.activeTimer=1;
  killEnemy(state,unit(state),'gun');
  assert.equal(state.overdrive.charge,4.6);
  state.overdrive.activeTimer=0;
  state.overdrive.charge=98;
  killEnemy(state,unit(state),'gun');
  assert.equal(state.overdrive.charge,100);
});

test('Pyroclast makes a frozen target pulse with a wider and stronger steam burst',()=>{
  const {state,control}=setup('pyroclast_ordnance');
  const base=react(control,'freeze','fire'),boost=react(state,'freeze','fire');
  assert.equal(base.edge,0);
  assert.ok(boost.edge>0);
  assert.ok(Math.abs(boost.splash/base.splash-1.6)<.01);
  assert.ok(Math.abs(boost.main/base.main-1.56/1.35)<.01);
});

test('Voltaic bonus applies to catalyst splash without boosting the initial strike',()=>{
  const {state,control}=setup('tesla_grid');
  const base=react(control,'burn','electric'),boost=react(state,'burn','electric');
  assert.equal(base.main,boost.main);
  assert.ok(Math.abs(boost.splash/base.splash-1.55)<.01);
});

test('Cryo supports eight frostbite stacks and improves heavy shatter',()=>{
  const {state,control}=setup('cryo_containment');
  const base=react(control,'freeze','physical'),boost=react(state,'freeze','physical');
  assert.ok(Math.abs(boost.main/base.main-(1+.35*1.65)/1.35)<.01);
  const target=unit(state,90);
  applyStatus(state,target,{type:'frostbite',duration:2,stacks:50});
  assert.equal(target.statuses.frostbite.stacks,8);
  const normal=unit(control,90);
  applyStatus(normal,{type:'frostbite',duration:2,stacks:50});
  assert.equal(normal.statuses.frostbite.stacks,6);
});

test('Aegis blocks and counters an actual melee attack',()=>{
  const {state}=setup('aegis_bastion');
  const target=unit(state);
  const before=state.fence.immunityHits;
  assert.ok(before>=3);
  assert.ok(state.metaStats.wallCounterMult>=1.05);
  assert.equal(applyWallDamage(state,200,target,{isMelee:true}),0);
  assert.equal(state.fence.immunityHits,before-1);
  assert.ok(target.hp<10000000);
});
