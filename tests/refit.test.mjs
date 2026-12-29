import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {createProfile,startRun} from '../src/engine.js';
import {createController} from '../src/boot.js';
import {clone,GEAR_SLOTS,TOTAL_STAGES} from '../src/shared.js';
import {SKILLS} from '../src/data/skills.js';
import {applyTraining,computeMetaStats,MAX_CURRENCY_AMOUNT} from '../src/systems/progression.js';
import {configureDoctrine} from '../src/systems/doctrines.js';
import {REFIT_POLICIES,REFIT_SHARES,previewRefit,applyRefit} from '../src/systems/refit.js';
import {PROFILE_KEY,loadProfile,loadRun,validateProfile} from '../src/storage.js';

function funded(stage=35,coins=125000) {
  const p=buildLegacyProfile(stage,{highest:stage-1,selected:stage});
  p.currency=coins;
  Object.assign(p.currencies,{coins,manuals:3500,blueprints:8000,wallMats:4000});
  for (const k of GEAR_SLOTS) p.gear.slotLevels[k]=7;
  for (const key of Object.keys(p.skills)) p.skills[key]=4;
  p.bastion.level=5;
  configureDoctrine(p,{id:'arc'});
  return p;
}

test('each focused plan uses existing prices, exact caps, zero hidden currency, and a real next-run stat projection',()=>{
  for(const focus of REFIT_POLICIES) for(const share of REFIT_SHARES) {
    const p=funded(),before=clone(p),individual=clone(p);
    const opts={stage:35,focus,share};
    const q=previewRefit(p,opts);
    assert.equal(q.ok,true,q.reason);
    assert.deepEqual(before,p);
    assert.equal(q.levels,q.changes.reduce((v,c)=>v+c.count,0));
    assert.ok(q.cost.coins<=Math.floor(before.currencies.coins*share/100));
    for(const row of q.changes) {
      const res=applyTraining(individual,{kind:row.kind,count:row.count,id:row.id});
      assert.equal(res.ok,true);
      assert.equal(res.count,row.count);
      assert.deepEqual(res.cost,row.cost);
      assert.equal(res.to,row.to);
    }
    const done=applyRefit(p,{...opts,expected:clone(q)});
    assert.equal(done.ok,true);
    assert.deepEqual(p.currencies,individual.currencies);
    assert.equal(p.currency,p.currencies.coins);
    assert.deepEqual(p.skills,individual.skills);
    assert.deepEqual(p.bastion,individual.bastion);
    assert.deepEqual(p.gear.slotLevels,individual.gear.slotLevels);
    for(const name of ['gems','campaign','doctrines','settlementLedger','commander'])assert.deepEqual(p[name],before[name]);
    assert.deepEqual(p.gear.equipped,before.gear.equipped);
    if (focus==='gun') assert.equal(q.cost.wallMats,0);
    if (focus==='wall') assert.ok(q.changes.some(c=>c.kind==='wall'));
    if (focus==='research') assert.ok(q.changes.some(c=>c.id!=='gun' && c.kind==='skill'));
    const fight=startRun({profile:p,stage:35,seed:4242});
    for(const [key,value] of Object.entries(q.after)) assert.equal(fight.metaStats[key],value,key);
    assert.equal(q.powerGain,fight.metaStats.combatPower-computeMetaStats(before).combatPower);
    assert.ok(validateProfile(p).ok);
    const paid=clone(p);
    assert.equal(applyRefit(p,{...opts,expected:q}).ok,false);
    assert.deepEqual(p,paid);
  }
});

test('research can catch up neglected skills when the recommended core has already reached its cap',()=>{
  const p=funded(150,1e7);
  for(const [k,v] of Object.entries(SKILLS))p.skills[k]=v.maxMetaLevel;
  p.skills.drone=2;
  const quote=previewRefit(p,{stage:150,focus:'research',share:25});
  assert.ok(quote.ok);
  assert.ok(quote.changes.some(c=>c.id==='drone' && c.to>2));
});

test('an outdated offer never pays for a partial set or unlocks a hidden stage',()=>{
  const p=funded();
  const input={stage:35,focus:'balanced',share:50};
  const expected=previewRefit(p,input);
  const mutations=[{share:'100'},{share:-1},{share:NaN},{share:0},{share:120},{stage:36},
    {stage:'stage_35'},{stage:0},{stage:TOTAL_STAGES+1},{focus:'__proto__'},{focus:'ghost'}];
  for(const override of mutations) {
    const before=clone(p);
    assert.equal(applyRefit(p,{...input,...override,expected}).ok,false);
    assert.deepEqual(p,before);
  }
  for(const change of [
    v=>{v.cost.coins=0;},v=>{v.changes[0].to=150;},v=>{v.changes.length=0;},v=>{v.strategy='guard';},
    v=>{v.before={};},v=>{v.left.coins=-1;},v=>{v.after.baseAtk=1e10;},v=>{v.self=v;},
  ]) {
    const q=clone(expected);
    const before=clone(p);
    change(q);
    assert.equal(applyRefit(p,{...input,expected:q}).ok,false);
    assert.deepEqual(p,before);
  }
  p.currencies.coins--;
  p.currency--;
  const before=clone(p);
  assert.equal(applyRefit(p,{...input,expected}).ok,false);
  assert.deepEqual(p,before);
});

test('fresh and max profiles receive useful empty quotes and never spend through zero',()=>{
  const fresh=createProfile('zh');
  const opts={stage:1,focus:'balanced',share:25};
  assert.equal(previewRefit(fresh,opts).reason,'refitBudget');
  fresh.currency=fresh.currencies.coins=0;
  assert.equal(previewRefit(fresh,opts).reason,'refitMaterials');
  for(const n of [NaN,Infinity,MAX_CURRENCY_AMOUNT+1,-1,1.1]) {
    fresh.currencies.coins=n;
    assert.equal(previewRefit(fresh,opts).ok,false);
  }
  const veteran=funded(TOTAL_STAGES,MAX_CURRENCY_AMOUNT);
  veteran.commander.level=150;
  veteran.bastion.level=120;
  for(const k of GEAR_SLOTS)veteran.gear.slotLevels[k]=150;
  for(const [k,v] of Object.entries(SKILLS))veteran.skills[k]=v.maxMetaLevel;
  assert.equal(previewRefit(veteran,{...opts,stage:TOTAL_STAGES}).reason,'maxLevel');
});

test('finishing upgrades from the paused lobby changes the next deployment only and persists once',async()=>{
  const rows=new Map([[PROFILE_KEY,JSON.stringify(funded())]]);
  const store={getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};
  const api=await createController({storage:store,fetch:()=>assert.fail('unexpected network')});
  assert.ok(api.act('start',{stage:35,seed:91}).ok);
  api.act('pause');
  const old=clone(api.getState().metaStats);
  const request={stage:35,focus:'wall',share:100};
  const expected=previewRefit(api.getProfile(),request);
  assert.ok(api.act('applyRefit',{...request,expected}).ok);
  assert.deepEqual(api.getState().metaStats,old);
  assert.equal(loadRun(store).metaStats.wallMaxHp,old.wallMaxHp);
  assert.equal(loadProfile(store).currencies.coins,expected.left.coins);
  assert.ok(api.act('restart',{seed:91}).ok);
  assert.equal(api.getState().fence.maxHp,expected.after.wallMaxHp);
  assert.ok(api.getState().fence.maxHp>old.wallMaxHp);
});
