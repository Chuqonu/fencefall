import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile} from '../src/state.js';
import {createController} from '../src/boot.js';
import {GEM_BAG_LIMIT,createGemItem} from '../src/systems/progression.js';
import {readBlueprints} from '../src/systems/blueprints.js';
import {PROFILE_KEY,validateProfile} from '../src/storage.js';
import {firstSource,gemProgress,readGemTarget,setGemTarget,MAX_GEM_TARGET} from '../src/systems/gem-goal.js';

const affixId='hit_max_hp',minRarity='supreme';
test('tracking one more gem counts equipped and locked items once and never changes the bag or a paid roll',async()=>{
  const p=createProfile('zh');
  const gem=createGemItem(p,{affixId,rarity:minRarity});
  gem.locked=true;
  const map=new Map([[PROFILE_KEY,JSON.stringify(p)]]);
  const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const start=()=>createController({storage,fetch:()=>assert.fail('Unexpected network')});
  const api=await start();
  const before=structuredClone(api.getProfile());
  assert.ok(api.act('setGemTarget',{affixId,minRarity}).ok);
  assert.deepEqual(gemProgress(api.getProfile()),{affixId,minRarity,count:2,have:1,met:false});
  assert.ok(api.act('setGemTarget',{affixId,minRarity}).ok);
  assert.deepEqual(api.getProfile().gems,before.gems);
  assert.equal(api.getProfile().metaRng,before.metaRng);
  const restored=await start();
  const next=restored.getProfile();
  assert.equal(gemProgress(next).count,2);
  assert.ok(api.act('setGemTarget',{affixId:null}).ok);
  assert.equal(gemProgress(api.getProfile()),null);
  assert.deepEqual(api.getProfile().blueprints,before.blueprints);
  createGemItem(next,{affixId,rarity:minRarity});
  assert.equal(gemProgress(next).met,true);
  assert.equal(gemProgress(next).have,2);
});

test('goal metadata is optional, validated and bounded with no stored reward or material claim',()=>{
  const p=createProfile();
  assert.equal(MAX_GEM_TARGET,GEM_BAG_LIMIT);
  assert.deepEqual(readBlueprints(p.blueprints,0),p.blueprints);
  assert.equal(gemProgress(p),null);
  assert.ok(setGemTarget(p,{affixId,minRarity}).ok);
  const stable=structuredClone(p);
  const base={affixId,minRarity,count:1};
  for(const extra of [{count:0},{count:1.1},{count:1025},{count:1e300},{count:Infinity},
    {count:'1'},{affixId:'__proto__'},{minRarity:'rare'},{credit:1},{minRarity:'god'}]){
    const bad={...base,...extra};
    assert.equal(readGemTarget(bad),null);
    assert.equal(readBlueprints({...p.blueprints,gemTarget:bad},0),null);
    assert.equal(setGemTarget(p,bad).ok,false);
    const invalid=structuredClone(p);
    invalid.blueprints.gemTarget=bad;
    assert.equal(validateProfile(invalid).ok,false);
  }
  assert.equal(setGemTarget(p,{affixId,minRarity:'common'}).ok,false);
  assert.deepEqual(p,stable);
});

test('the next step prefers an immediate win to a paid change and shows locked paths only when needed',()=>{
  const q={ok:true,unlocked:true,trials:[],wash:{offer:{unlocked:true,affordable:true}}};
  assert.equal(firstSource(q).kind,'wash');
  q.planned={stage:151,nextStage:152};
  assert.deepEqual(firstSource(q),{kind:'plan',row:q.planned});
  q.trials.push({stage:240,condition:'win'});
  assert.equal(firstSource(q).kind,'trial');
  q.immediate={stage:158};
  assert.equal(firstSource(q).kind,'now');
  assert.equal(firstSource({...q,unlocked:false}),null);
  assert.equal(firstSource(null),null);
});
