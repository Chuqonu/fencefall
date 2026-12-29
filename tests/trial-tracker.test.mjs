import assert from 'node:assert/strict';
import test from 'node:test';
import {createController} from '../src/boot.js';
import {PROFILE_KEY,RUN_KEY,loadRun} from '../src/storage.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';
import {trackedFeat,trialHud,trialStatus,exceeded,featCount} from '../src/ui/trial-goals.js';

const setup=async()=>{
  const p=buildLegacyProfile(260,{highest:260,selected:260});
  const slots=new Map([[PROFILE_KEY,JSON.stringify(p)]]);
  const storage={getItem:k=>slots.get(k)??null,setItem:(k,s)=>slots.set(k,s),removeItem:k=>slots.delete(k)};
  const launch=()=>createController({storage,fetch:()=>assert.fail('Unexpected network')});
  return {storage,launch,game:await launch()};
};

test('tracking a trial changes only the displayed challenge and persists across pause, reload and restart',async()=>{
  const {storage,launch,game}=await setup();
  assert.ok(game.act('start',{stage:260,trial:true,trialFocus:'mastery',seed:8}).ok);
  let run=game.getState();
  assert.equal(trackedFeat(run).id,'mastery');
  assert.equal(game.act('focusTrial',{value:'counter'}).ok,false);
  const before=JSON.stringify(game.getProfile());
  assert.ok(game.act('pause').ok);
  const saved=storage.getItem(RUN_KEY);
  for(const value of ['clear','anything',-1,{},true,null]) {
    assert.equal(game.act('focusTrial',{value}).ok,false);
    assert.equal(game.act('start',{stage:260,trial:true,trialFocus:value}).ok,false);
    assert.equal(storage.getItem(RUN_KEY),saved);
  }
  assert.ok(game.act('focusTrial',{value:'counter'}).ok);
  assert.equal(JSON.stringify(game.getProfile()),before);
  assert.equal(featCount(game.getProfile(),260),0);
  assert.equal(trackedFeat(loadRun(storage)).id,'counter');
  const again=await launch();
  assert.ok(again.act('resume').ok);
  assert.equal(trackedFeat(again.getState()).id,'counter');
  assert.ok(again.act('restart',{seed:8}).ok);
  run=again.getState();
  assert.equal(trackedFeat(run).id,'counter');
  assert.ok(again.act('start',{stage:260}).ok);
  assert.equal(trackedFeat(again.getState()),null);
  assert.equal(again.getState().systems.trialFocus,undefined);
  assert.equal(again.act('start',{stage:260,trialFocus:'counter'}).ok,false);
});

test('an exceeded budget stays legible even if the primary counter was met',async()=>{
  const {game}=await setup();
  game.act('start',{stage:260,trial:true,trialFocus:'mastery',seed:8});
  const run=game.getState();
  run.overdrive.uses=6;
  assert.equal(exceeded(trackedFeat(run)),undefined);
  run.overdrive.uses=9;
  const mark=trackedFeat(run);
  assert.equal(exceeded(mark).id,'overdrive');
  assert.match(trialHud(mark,'en'),/9>6/);
  assert.match(trialStatus(mark,'zh'),/超出 3 次/);
  assert.equal(mark.met,false);
  assert.equal(mark.achieved,false);
  assert.equal(featCount(game.getProfile(),260),0);
});

test('the tracker fills to target but the detailed record keeps surplus actions',()=>{
  const feat={name:{en:'Until Dawn',zh:'直到黎明'},count:4,target:3,requirement:'min',limits:[]};
  assert.equal(trialHud(feat,'en'),'Until Dawn 3/3');
  assert.equal(trialStatus(feat,'en'),'4 (min 3)');
  assert.equal(trialStatus(feat,'zh'),'4（至少 3）');
  feat.limits=[{name:{zh:'反击炮',en:'Counter'},count:0,target:0,requirement:'max'}];
  assert.equal(trialStatus(feat,'zh'),'4（至少 3） · 反击炮 0 次 ✓');
});
