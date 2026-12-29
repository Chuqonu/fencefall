import assert from 'node:assert/strict';
import test from 'node:test';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {clone} from '../src/shared.js';
import {createController} from '../src/boot.js';
import {PROFILE_KEY,exportSave,importSave,loadProfile,validateProfile} from '../src/storage.js';
import {
  claimMission,claimChapterStarChest,claimStageKeyMilestone,createGemItem,createGearItem,
  GEM_BAG_LIMIT,GEAR_BAG_LIMIT,MAX_CURRENCY_AMOUNT,
} from '../src/systems/progression.js';
import {availableClaims,previewClaims,collectClaims} from '../src/systems/claims.js';

function legacy(n=200) {
  const p=buildLegacyProfile(n,{highest:n,selected:n});
  for (let i=1;i<=n;i++) p.campaign.stars['stage_'+i]=3;
  return p;
}
function disk(p) {
  const map=new Map(p?[[PROFILE_KEY,JSON.stringify(p)]]:[]);
  return {
    getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k),
  };
}

test('claim review is read-only, matches individual awards and never spends a code, patrol or sweep',()=>{
  const p=legacy();
  const before=clone(p), control=clone(p);
  const expected=previewClaims(p);
  assert.deepEqual(p,before);
  assert.equal(expected.chests.length,60);
  assert.equal(expected.keys.length,40);
  assert.equal(expected.gear,20);
  assert.equal(expected.gems,60);
  for (const id of expected.missions) assert.ok(claimMission(control,id).ok);
  for (const stage of expected.keys) assert.ok(claimStageKeyMilestone(control,stage).ok);
  for (const {index,threshold} of expected.chests) assert.ok(claimChapterStarChest(control,index,threshold).ok);
  const paid=collectClaims(p,{expected});
  assert.ok(paid.ok);
  for(const key of ['currencies','currency','campaign','claimedMissions','gear','gems','metaRng']) assert.deepEqual(p[key],control[key],key);
  for(const key of ['patrol','sweep','doctrines','settledRuns','settlementLedger','blueprints']) assert.deepEqual(p[key],before[key],key);
  const tail=clone(p);
  assert.equal(collectClaims(p,{expected}).ok,false);
  assert.deepEqual(p,tail);
  assert.ok(validateProfile(p).ok);
});

test('stale, malformed or previously paid quotes leave every other award untouched',()=>{
  const p=legacy(50);
  const q=previewClaims(p);
  assert.ok(q.ok);
  for(const expected of [null,{},42,{...q,count:99},{...q,keys:[5,5]},{...q,amounts:{}},{...q,chests:'all'}]) {
    const before=clone(p);
    assert.equal(collectClaims(p,{expected}).ok,false);
    assert.deepEqual(p,before);
  }
  assert.equal(claimStageKeyMilestone(p,5).ok,true);
  const now=clone(p);
  assert.equal(collectClaims(p,{expected:q}).reason,'staleClaims');
  assert.deepEqual(p,now);
  const fresh=previewClaims(p);
  assert.ok(!fresh.keys.includes(5));
  assert.ok(collectClaims(p,{expected:fresh}).ok);
});

test('keep all chests that cannot fit and never report clipped currency as spendable',()=>{
  const p=legacy(20);
  p.currencies.coins=MAX_CURRENCY_AMOUNT-6;
  p.currency=p.currencies.coins;
  while (p.gear.bag.length<GEAR_BAG_LIMIT) createGearItem(p,{rarity:'fine'});
  while (p.gems.bag.length<GEM_BAG_LIMIT-1) createGemItem(p,{rarity:'fine'});
  const first=previewClaims(p);
  assert.equal(first.gems,1);
  assert.equal(first.held,5);
  assert.equal(first.gear,0);
  assert.equal(first.amounts.coins,6);
  const result=collectClaims(p,{expected:first});
  assert.equal(result.ok,true);
  assert.equal(Object.keys(p.campaign.claimedChapterChests).length,1);
  assert.equal(p.currencies.coins,MAX_CURRENCY_AMOUNT);
  assert.equal(availableClaims(p).held,5);
  assert.equal(previewClaims(p).reason,'rewardBagFull');
  p.gems.bag.splice(-16);
  p.gear.bag.splice(-16);
  const second=previewClaims(p);
  assert.equal(second.gear,2);
  assert.equal(second.gems,5);
  assert.equal(second.held,0);
  assert.equal(second.amounts.coins,undefined);
  assert.ok(collectClaims(p,{expected:second}).ok);
  assert.equal(availableClaims(p).count,0);
});

test('controller claim batch persists through reload and profile-only transfer, including item IDs and reward flags',async()=>{
  const local=disk(legacy());
  const launch=storage=>createController({storage,fetch:()=>assert.fail('unexpected network request')});
  const api=await launch(local);
  const expected=previewClaims(api.getProfile());
  const paid=api.act('collectClaims',{expected});
  assert.equal(paid.ok,true);
  const saved=loadProfile(local);
  const copy=disk();
  assert.equal(importSave(exportSave(saved,null),copy).ok,true);
  for (const store of [local,copy]) {
    const game=await launch(store);
    assert.equal(game.act('collectClaims',{expected}).ok,false);
    assert.equal(game.act('claimChapterChest',{chapterIdx:19,milestone:30}).ok,false);
    assert.equal(game.act('claimStageKey',{stageMilestone:200}).ok,false);
    assert.deepEqual(game.getProfile().gear,saved.gear);
    assert.deepEqual(game.getProfile().gems,saved.gems);
    assert.deepEqual(game.getProfile().currencies,saved.currencies);
  }
});
