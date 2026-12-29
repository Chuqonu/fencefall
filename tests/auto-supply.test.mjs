import test from 'node:test';
import assert from 'node:assert/strict';
import {createController,ACTIONS} from '../src/boot.js';
import {createProfile,startRun,exportRun,step,claimEliteRoulette} from '../src/engine.js';
import {updateDrafts} from '../src/systems/drafts.js';
import {autoSupplyOn,setAutoSupply,validSupplyRecap} from '../src/systems/auto-supply.js';
import {exportSave,importSave,loadRun,loadProfile,PROFILE_KEY,RUN_KEY,validateRun,validateProfile} from '../src/storage.js';
import {supplyToast} from '../src/ui/auto-supply.js';

function setup() {
  const p=createProfile('zh',{nowMs:1700000000000});
  p.campaign.highestCleared=1;
  p.campaign.firstCleared.stage_1=true;
  p.campaign.stars.stage_1=3;
  return p;
}
function mem(p,run) {
  const values=new Map([[PROFILE_KEY,JSON.stringify(p)]]);
  if(run)values.set(RUN_KEY,JSON.stringify(exportRun(run)));
  return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
}
const api=storage=>createController({storage,fetch(){throw Error('No network');}});
function drop(s,i,n) {
  s.eliteKills++;
  s.pendingRoulettes.push({id:'sup_'+i,rolls:n,wave:1});
}

test('automatic elite loot is optional, never active on a fresh profile and reversible on a live run',async()=>{
  const fresh=createProfile();
  const original=structuredClone(fresh);
  assert.ok(!setAutoSupply(fresh,null,true).ok);
  assert.deepEqual(fresh,original);
  assert.deepEqual(validateProfile(fresh).value.settings,fresh.settings);
  fresh.settings.autoSupply=true;
  assert.equal(autoSupplyOn(fresh),false);
  assert.equal(validateProfile(fresh).value.settings.autoSupply,undefined);
  const p=setup();
  for(const bad of [1,0,'true',-1,null,{},[]]){
    assert.ok(!setAutoSupply(p,null,bad).ok);
    assert.ok(!validateProfile({...p,settings:{...p.settings,autoSupply:bad}}).ok);
  }
  assert.ok(ACTIONS.includes('autoSupply'));
  const storage=mem(p), ctrl=await api(storage);
  assert.ok(ctrl.act('start',{stage:1,seed:26}).ok);
  ctrl.act('pause');
  const s=ctrl.getState();
  const live=structuredClone(s);
  assert.ok(ctrl.act('autoSupply',{enabled:true}).ok);
  assert.ok(autoSupplyOn(s.profileSnapshot));
  assert.ok(autoSupplyOn(loadRun(storage).profileSnapshot));
  assert.ok(autoSupplyOn(loadProfile(storage)));
  assert.ok(ctrl.act('autoSupply',{enabled:false}).ok);
  assert.deepEqual(s,live);
  assert.equal(autoSupplyOn(loadRun(storage).profileSnapshot),false);
});

test('one, three and five rolls grant the identical sequence, including every RNG advance and further draft',()=>{
  const p=setup();
  for(let seed=0;seed<32;seed++){
    const a=startRun({profile:p,seed,runId:'same'}),b=structuredClone(a);
    const pref=structuredClone(p);
    assert.ok(setAutoSupply(pref,b,true).ok);
    const drops=[];
    for (let i=0;i<7;i++){
      const n=[1,3,5,3,1,5,5][i];
      a.time=b.time=2+i*6;
      drop(a,i,n);drop(b,i,n);
      assert.ok(updateDrafts(a).ok);
      const manual=claimEliteRoulette(a);
      const automatic=updateDrafts(b);
      assert.deepEqual(automatic,manual);
      assert.equal(b.eliteRoulette,null);
      assert.equal(a.rng,b.rng);
      assert.equal(a.systems.lastDecisionAt,b.systems.lastDecisionAt);
      assert.deepEqual(a.upgrades,b.upgrades);
      assert.deepEqual(a.gun,b.gun);
      assert.deepEqual(a.learnedSkills,b.learnedSkills);
      assert.equal(b.systems.supplyRecap.boxes,i+1);
      assert.ok(validSupplyRecap(b.systems.supplyRecap,b.time));
      drops.push(manual.awardedCards);
      assert.deepEqual(b.systems.supplyRecap.recent.map(j=>j.ids),drops.slice(-3));
      assert.equal(claimEliteRoulette(b).ok,false);
    }
    assert.deepEqual(a.events,b.events);
    a.time=b.time=64;
    a.xp=b.xp=a.nextDraftXp;
    updateDrafts(a);updateDrafts(b);
    assert.deepEqual(a.draft,b.draft);
    assert.equal(a.rng,b.rng);
    assert.ok(supplyToast(b.systems.supplyRecap,'en').detail);
  }
});

test('an existing reveal never auto-confirms on refresh, hidden or paused frames, or re-entering the battle',async()=>{
  const p=setup(),s=startRun({profile:p,seed:42,runId:'restore'});
  drop(s,1,5);drop(s,2,3);
  assert.ok(updateDrafts(s).ok);
  const displayed=[...s.eliteRoulette.awardedCards];
  assert.ok(setAutoSupply(p,s,true).ok);
  const storage=mem(p,s);
  const ctrl=await api(storage);
  assert.ok(ctrl.act('resume').ok);
  const restored=ctrl.getState();
  assert.ok(restored.paused&&restored.userPaused);
  step(restored);
  assert.deepEqual(restored.eliteRoulette.awardedCards,displayed);
  assert.equal(restored.systems.supplyRecap,undefined);
  const grant=ctrl.act('claimEliteRoulette');
  assert.ok(grant.ok);
  assert.deepEqual(grant.awardedCards,displayed);
  assert.ok(restored.paused);
  assert.equal(ctrl.act('claimEliteRoulette').ok,false);
  assert.ok(!updateDrafts(restored).ok);
  ctrl.act('resume');
  restored.hiddenPaused=true;
  assert.ok(!updateDrafts(restored).ok);
  restored.hiddenPaused=false;
  const second=updateDrafts(restored);
  assert.ok(second.ok);
  const raw=exportSave(p,exportRun(restored));
  const dest=mem(p);
  assert.ok(importSave(raw,dest).ok);
  const after=loadRun(dest);
  assert.ok(after);
  assert.deepEqual(after.upgrades,restored.upgrades);
  assert.equal(after.systems.supplyRecap.boxes,1);
  assert.deepEqual(after.systems.supplyRecap.recent[0].ids,second.awardedCards);
  assert.equal(after.pendingRoulettes.length,0);
  assert.equal(claimEliteRoulette(after).ok,false);
  const copy=structuredClone(after.upgrades);
  step(after);
  assert.deepEqual(after.upgrades,copy);
});

test('the compact recent history cannot inject a reward or unbounded list through a save',()=>{
  const p=setup();
  setAutoSupply(p,null,true);
  const s=startRun({profile:p,seed:42});
  drop(s,1,1);
  assert.ok(updateDrafts(s).ok);
  const good=exportRun(s);
  assert.ok(validateRun(good).ok);
  for(const change of [{boxes:0},{boxes:3},{boxes:Infinity},{boxes:1000001},{cards:-2},{cards:55},
    {at:-2},{at:1e6},{grant:999},{recent:[null]},{recent:[{wave:1,ids:['toString']}]},
    {recent:[{wave:1,ids:['gun_overclock','gun_overclock']}]},{recent:[{wave:-1,ids:['gun_volley']}]}]){
    const bad=structuredClone(good);
    Object.assign(bad.systems.supplyRecap,change);
    assert.equal(validateRun(bad).ok,false,JSON.stringify(change));
  }
});
