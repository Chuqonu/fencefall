import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from '../src/boot.js';
import {PROFILE_KEY,loadRun,validateProfile} from '../src/storage.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {getRematchStatus} from '../src/systems/rematch.js';

async function session(highest=200) {
  const p=buildLegacyProfile(highest+1,{highest,selected:highest+1});
  assert.ok(validateProfile(p).ok);
  const data=new Map([[PROFILE_KEY,JSON.stringify(p)]]);
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const launch=()=>createController({storage,fetch:()=>assert.fail('No network')});
  return {ctrl:await launch(),storage,launch};
}

test('requesting a locked, wrong or mixed-mode supply operation never substitutes a normal fight',async()=>{
  const {ctrl,storage}=await session(199);
  assert.ok(ctrl.act('start',{stage:50,seed:820}).ok);
  const normal=ctrl.getState();
  const previous=structuredClone(ctrl.getProfile());
  for(const params of [
    {stage:200,rematch:true},{stage:19,rematch:true},{stage:90,trial:true,rematch:true},
    {stage:90,rematch:'false'},{stage:90,rematch:1},{stage:90,rematch:null},{stage:10,rematch:[]},
    {stage:200,rematch:true,trialFocus:'counter'},
  ]) {
    assert.ok(!ctrl.act('start',params).ok);
    assert.equal(ctrl.getState(),normal);
    assert.deepEqual(ctrl.getProfile(),previous);
    assert.equal(loadRun(storage).runId,normal.runId);
  }
});
test('supply replay is explicit, follows pause, reload and restart, and never bleeds into a campaign deployment',async()=>{
  const {ctrl,storage,launch}=await session();
  assert.ok(ctrl.act('start',{stage:200,seed:420,rematch:true}).ok);
  const prior=ctrl.getState();
  const status=getRematchStatus(prior);
  assert.equal(status.kind,'link');
  assert.equal(status.nextWave,3);
  assert.equal(status.saved,0);
  assert.equal(getRematchStatus(loadRun(storage)).kind,'link');
  const resumed=await launch();
  assert.ok(resumed.act('resume').ok);
  assert.ok(resumed.getState().paused);
  assert.deepEqual(getRematchStatus(resumed.getState()),status);
  assert.ok(resumed.act('restart',{seed:421}).ok);
  assert.notEqual(resumed.getState().runId,prior.runId);
  assert.deepEqual(getRematchStatus(resumed.getState()),status);
  assert.equal(resumed.getState().seed,421);
  assert.ok(resumed.act('start',{stage:200,seed:422}).ok);
  assert.equal(getRematchStatus(resumed.getState()),null);
  assert.ok(resumed.act('restart').ok);
  assert.equal(getRematchStatus(loadRun(storage)),null);
});
