import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile} from '../src/state.js';
import {createEmptyGemPageSockets} from '../src/data/meta-catalog.js';
import {createController} from '../src/boot.js';
import {PROFILE_KEY,loadProfile,validateProfile} from '../src/storage.js';
import {createGemItem,equipGem,getGemWashPreview,computeMetaStats,washGem,resolveGemWash} from '../src/systems/progression.js';
import {affectedSockets,pendingComparison} from '../src/ui/wash.js';

function fixture() {
  const p=createProfile('en',{nowMs:1700000000000});
  p.currencies.washSolvent=16;
  while(p.gems.pages.length<8) p.gems.pages.push({id:'page_'+(p.gems.pages.length+1),name:'',sockets:createEmptyGemPageSockets()});
  const gem=createGemItem(p,{affixId:'skill_cdr',slot:'helmet',rarity:'supreme'});
  assert.ok(equipGem(p,'helmet',0,gem.id).ok);
  assert.ok(equipGem(p,'glyph',0,gem.id,7).ok);
  assert.ok(validateProfile(p).ok);
  const expected=getGemWashPreview(p,gem.id);
  assert.ok(expected.ok&&expected.affordable);
  return {p,gem,expected};
}

test('a paid roll compares both affected preset pages with real combat stats and leaves the original untouched',()=>{
  const {p,gem,expected}=fixture();
  const channels={pages:expected.pages,legacySlot:expected.legacySlot};
  assert.deepEqual(affectedSockets(p,gem.id),channels);
  assert.deepEqual(channels,{pages:[0,7],legacySlot:'helmet'});
  assert.ok(washGem(p,gem.id,{previewOnly:true,expected,rng:()=>0}).ok);
  const original=structuredClone(p);
  const review=pendingComparison(p,gem.id);
  assert.ok(review.ok && review.lastCopy);
  assert.equal(review.reviews.length,2);
  assert.deepEqual(p,original);
  const confirmed=resolveGemWash(p,gem.id,true,{expected:review.expected});
  assert.ok(confirmed.ok);
  for(const {index,after,before,powerGain} of review.reviews) {
    p.gems.activePageIndex=index;
    original.gems.activePageIndex=index;
    assert.deepEqual(before,computeMetaStats(original));
    assert.deepEqual(after,computeMetaStats(p));
    assert.equal(powerGain,after.combatPower-before.combatPower);
  }
  assert.equal(p.currencies.washSolvent,8);
  assert.equal(pendingComparison(p,gem.id).reason,'noPendingWash');
});

test('a paid locked or reserved candidate survives restart, rejects stale confirms, and accepts exactly once',async()=>{
  const {p,gem,expected}=fixture();
  const rows=new Map([[PROFILE_KEY,JSON.stringify(p)]]);
  const storage={getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};
  const open=()=>createController({storage,fetch:()=>assert.fail('Unexpected network')});
  const first=await open();
  const gemId=gem.id;
  const charge={gemId,previewOnly:true,expected};
  assert.equal(first.act('washGem',{...charge,keepIds:[gemId]}).reason,'gemProtected');
  assert.ok(first.act('washGem',charge).ok);
  assert.equal(first.act('washGem',charge).ok,false);
  assert.equal(first.getProfile().currencies.washSolvent,8);
  assert.ok(first.act('toggleGemLock',{gemId}).locked);
  const second=await open();
  const p2=second.getProfile();
  assert.equal(pendingComparison(p2,gemId).reason,'gemLocked');
  const review=pendingComparison(p2,gemId);
  const accept={gemId,expected:review.expected,accept:true};
  assert.equal(second.act('resolveGemWash',accept).reason,'gemLocked');
  assert.ok(second.act('toggleGemLock',{gemId}).ok);
  const before=rows.get(PROFILE_KEY);
  for(const invalid of [{accept:'false'},{expected:{...review.expected,value:99}},{keepIds:[gemId]}]) {
    assert.equal(second.act('resolveGemWash',{...accept,...invalid}).ok,false);
    assert.equal(rows.get(PROFILE_KEY),before);
  }
  assert.equal(pendingComparison(p2,gemId,[gemId]).reason,'gemProtected');
  assert.ok(second.act('resolveGemWash',accept).ok);
  assert.equal(second.act('resolveGemWash',accept).ok,false);
  const latest=loadProfile(storage);
  assert.equal(latest.currencies.washSolvent,8);
  assert.equal(latest.gems.bag.find(g=>g.id===gemId).affixId,review.expected.affixId);
  assert.ok(validateProfile(latest).ok);
});
