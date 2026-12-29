import assert from 'node:assert/strict';
import test from 'node:test';
import {createController} from '../src/boot.js';
import {createRun,prepare,setManualAim} from '../src/engine.js';
import {ARENA} from '../src/shared.js';
import {updateCombat} from '../src/systems/combat.js';
import {rollEliteRoulette} from '../src/systems/drafts.js';
import {PROFILE_KEY,RUN_KEY,loadRun} from '../src/storage.js';
import {readEndlessLane} from '../src/data/frontier-signals.js';
import {createLaneKeys,signalHint} from '../src/ui/lane-aim.js';
import {buildLegacyProfile} from '../scripts/simulation-fixtures.mjs';

test('a pointer on the top or left edge fires along its real world vector, including zero',()=>{
  for (const [x,y] of [[0,0],[0,203],[360,0],[70,0],[131,128]]) {
    const s=prepare(createRun({stage:1,seed:23,runId:'boundary-pointer'}));
    setManualAim(s,true,x,y);
    updateCombat(s,1/60);
    const shot=s.projectiles.find(p=>p.kind==='gun_bullet');
    assert.ok(shot);
    const expected=Math.atan2(y-ARENA.heroY,Math.min(ARENA.width-8,Math.max(8,x))-ARENA.heroX);
    assert.ok(Math.abs(Math.atan2(shot.vy,shot.vx)-expected)<1e-9,'angle at '+[x,y]);
    assert.equal(s.hero.angle,expected);
    assert.ok(shot.critChanceAdd>=.15);
  }
});

function threat() {
  const s=prepare(createRun({stage:1,seed:23,runId:'manual-aim-lane'}));
  s.endless=true;
  s.wave.current=80;
  s.systems.waves={endlessSignal:{
    wave:80,step:0,first:0,second:2,duration:8.4,elapsed:.1,held:0,result:null,
  }};
  return s;
}
function input() {
  const game={state:threat()};
  const keys=createLaneKeys({
    getState:()=>game.state,
    act(action,{active,x,y}) {
      assert.equal(action,'manualAim');
      setManualAim(game.state,active,x,y);
    },
  });
  return {game,keys,s:game.state};
}

test('lane arrows address the actual three world lanes, without automatically guessing the second target',()=>{
  const {keys,s}=input();
  assert.equal(keys.press('ArrowDown',s),false);
  for (const [key,x] of [['ArrowLeft',60],['ArrowUp',180],['ArrowRight',300]]) {
    assert.ok(keys.press(key,s));
    assert.deepEqual(s.manualAim,{active:true,x,y:220});
    keys.release(key);
    assert.equal(s.manualAim.active,false);
  }
  keys.press('ArrowLeft',s);
  assert.match(signalHint(readEndlessLane(s),'en',true),/left ←/);
  s.systems.waves.endlessSignal.step=1;
  keys.update(s);
  assert.equal(s.manualAim.x,60);
  const lane=readEndlessLane(s);
  assert.match(signalHint(lane,'zh',true),/右侧 →/);
  assert.doesNotMatch(signalHint(lane,'zh'),/→/);
  keys.press('ArrowRight',s);
  keys.release('ArrowLeft');
  assert.equal(s.manualAim.active,true);
  assert.equal(s.manualAim.x,300);
  s.systems.waves.endlessSignal.result='held';
  keys.update(s);
  assert.equal(s.manualAim.active,false);
  assert.equal(keys.press('ArrowLeft',s),false);
});

test('blocked states, keyup after pointer takeover and replaced saves cannot steal aim',()=>{
  const {keys,s,game}=input();
  for (const change of [{phase:'draft'},{paused:true},{hiddenPaused:true},
    {endless:false},{eliteRoulette:{resolved:false}},{wave:{current:81}}]) {
    assert.equal(keys.press('ArrowLeft',{...s,...change}),false);
  }
  keys.press('ArrowLeft',s);
  keys.release();
  setManualAim(s,true,132,170);
  keys.release('ArrowLeft');
  assert.deepEqual(s.manualAim,{active:true,x:132,y:170});
  keys.press('ArrowLeft',s);
  game.state=threat();
  setManualAim(game.state,true,72,104);
  keys.update(game.state);
  assert.deepEqual(game.state.manualAim,{active:true,x:72,y:104});
});

async function session() {
  const p=buildLegacyProfile(5,{highest:5,selected:5});
  const slots=new Map([[PROFILE_KEY,JSON.stringify(p)]]);
  const storage={getItem:k=>slots.get(k)??null,setItem:(k,v)=>slots.set(k,String(v)),removeItem:k=>slots.delete(k)};
  const launch=()=>createController({storage,fetch:()=>assert.fail('Unexpected network')});
  const api=await launch();
  assert.ok(api.act('start',{stage:1,seed:18}).ok);
  return {api,launch,storage};
}

test('closing a restored elite reward respects the pause until explicit resume',async()=>{
  const {api,launch,storage}=await session();
  const run=api.getState();
  assert.equal(run.phase,'playing');
  assert.ok(rollEliteRoulette(run,{rolls:1}).ok);
  api.act('manualAim',{active:true,x:21,y:112});
  api.saveCheckpoint();
  const resumed=await launch();
  assert.ok(resumed.act('resume').ok);
  const r=resumed.getState();
  assert.ok(r.paused);
  assert.equal(r.manualAim.active,false);
  assert.ok(resumed.act('claimEliteRoulette').ok);
  assert.ok(r.paused);
  assert.equal(r.eliteRoulette,null);
  assert.equal(loadRun(storage).userPaused,true);
  assert.equal(resumed.act('claimEliteRoulette').ok,false);
  assert.ok(resumed.act('resume').ok);
  assert.equal(r.paused,false);
  assert.equal(r.userPaused,false);
});

test('pausing or leaving a battle persists no physical key press',async()=>{
  const {api,storage}=await session();
  for (const action of ['pause','screen']) {
    api.act('manualAim',{active:true,x:60,y:220});
    assert.ok(api.getState().manualAim.active);
    api.act(action,{name:'menu'});
    assert.equal(api.getState().manualAim.active,false);
    assert.equal(JSON.parse(storage.getItem(RUN_KEY)).manualAim.active,false);
    assert.ok(api.act('resume').ok);
  }
});
