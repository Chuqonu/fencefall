import test from 'node:test';
import assert from 'node:assert/strict';
import {ACTIONS,createController} from '../src/boot.js';
import {createProfile} from '../src/state.js';
import {PROFILE_KEY,loadProfile,validateProfile} from '../src/storage.js';
import {GEAR_SUB_AFFIXES,RARITY_INDEX} from '../src/data/meta-catalog.js';
import {createGearItem,previewGearExchange,getGearExchangeOptions,computeMetaStats} from '../src/systems/progression.js';
import {pendingPartIds} from '../src/ui/engraving.js';
import {explainExchange} from '../src/ui/gear-exchange.js';

async function setup() {
  const p=createProfile('zh',{nowMs:1700000000000});
  p.campaign.highestCleared=p.campaign.selectedStage=260;
  for(const key of ['coins','forgingStones','blueprints'])p.currencies[key]=900000;
  p.currency=p.currencies.coins;
  for(let offset=0;offset<=6;offset+=3){
    const part=createGearItem(p,{slot:'helmet',rarity:'supreme'});
    part.subAffixes=GEAR_SUB_AFFIXES.slice(offset,offset+3).map(a=>({
      id:a.id,stat:a.stat,value:a.values[RARITY_INDEX.supreme],
    }));
  }
  assert.ok(validateProfile(p).ok);
  const map=new Map([[PROFILE_KEY,JSON.stringify(p)]]);
  const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const launch=()=>createController({storage,fetch:()=>assert.fail('offline test')});
  const api=await launch();
  const profile=api.getProfile();
  const target=profile.gear.bag.at(-3);
  const {choice}=getGearExchangeOptions(profile,target.id,{keepIds:pendingPartIds(profile)}).alternatives[0];
  return {api,profile,storage,launch,choice};
}
test('armory exchange does not mutate a paused fight, a receipt can be used once and never after reload',async()=>{
  assert.ok(ACTIONS.includes('applyGearExchange')&&ACTIONS.includes('restoreGearExchange'));
  const {api,profile,storage,launch,choice}=await setup();
  assert.ok(api.act('start',{seed:92742,stage:1}).ok);
  api.act('pause');
  const paused=structuredClone(api.getState().metaStats);
  const before=structuredClone(profile);
  const request={...choice,keepIds:pendingPartIds(profile),expected:previewGearExchange(profile,choice)};
  assert.ok(request.expected.ok);
  const paid=api.act('applyGearExchange',request);
  assert.ok(paid.ok,paid.reason);
  assert.deepEqual(computeMetaStats(profile),computeMetaStats(before));
  assert.deepEqual(api.getState().metaStats,paused);
  assert.deepEqual(loadProfile(storage).gear,profile.gear);
  const once=structuredClone(profile.currencies);
  assert.equal(api.act('applyGearExchange',request).ok,false);
  assert.deepEqual(loadProfile(storage).currencies,once);
  const undo={undo:paid.undo,keepIds:pendingPartIds(profile)};
  assert.ok(api.act('restoreGearExchange',undo).ok);
  assert.deepEqual(profile.gear,before.gear);
  assert.deepEqual(profile.currencies,before.currencies);
  assert.equal(api.act('restoreGearExchange',undo).ok,false);
  assert.deepEqual(loadProfile(storage).currencies,before.currencies);
  const again=api.act('applyGearExchange',request);
  assert.ok(again.ok);
  const reloaded=await launch();
  assert.deepEqual(reloaded.getProfile().gear,profile.gear);
  assert.equal(reloaded.act('restoreGearExchange',{undo:again.undo}).ok,false);
  assert.deepEqual(reloaded.getProfile().currencies,once);
  assert.deepEqual(reloaded.getState().metaStats,paused);
});

test('after swapping, both items stay intact and the next battle uses real try-on stats only if installed',async()=>{
  const {api,profile,choice,storage}=await setup();
  const expected=previewGearExchange(profile,choice);
  const paid=api.act('applyGearExchange',{...choice,expected});
  assert.ok(paid.ok);
  assert.equal(api.act('salvageGear',{itemId:choice.donorId}).ok,false);
  assert.ok(api.act('equipGear',{itemId:choice.itemId}).ok);
  assert.equal(api.act('restoreGearExchange',{undo:paid.undo}).ok,false);
  assert.deepEqual(computeMetaStats(profile),expected.left.after);
  assert.ok(api.act('start',{seed:7884,stage:39}).ok);
  assert.equal(api.getState().metaStats.combatPower,expected.left.after.combatPower);
  assert.ok(validateProfile(loadProfile(storage)).ok);
});

test('wrong state and reservation failures have concrete messages in both languages',()=>{
  for(const reason of ['exchangeRarity','nonstandardGear','noExchange','invalidExchange','invalidProfile',
    'itemEquipped','nativeGear','itemProtected','itemSaved','itemImprinted','duplicateAffix','refundOverflow',
    'insufficientCoins','insufficientBlueprints','insufficientForgingStones','staleExchange','itemNotFound']) {
    for(const lang of ['en','zh']) {
      const hint=explainExchange(lang,{reason});
      assert.ok(hint.trim()&&hint!==reason, lang+' '+reason);
      if(lang==='zh')assert.match(hint,/[\u4e00-\u9fff]/);
    }
  }
  assert.match(explainExchange('en',{reason:'exchangeLocked',unlockStage:260}),/260/);
  assert.match(explainExchange('zh',{reason:'insufficientCoins'}),/金币不足/);
});
