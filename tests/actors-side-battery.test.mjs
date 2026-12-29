import test from 'node:test';
import assert from 'node:assert/strict';
import { ARENA } from '../src/shared.js';
import { createRun } from '../src/state.js';
import { beginEndlessSignal, updateEndlessSignal } from '../src/systems/frontier-endless.js';
import { ENDLESS_HOLD_SECONDS, readEndlessLane } from '../src/data/frontier-signals.js';
import { sideBattery } from '../src/render/dawn-signals.js';

function field(wave) {
  const state=createRun({stage:1, seed:14017, runId:'actors-lane'});
  state.endless=true;
  state.wave.current=wave;
  state.systems.waves={};
  beginEndlessSignal(state,state.systems.waves,wave);
  return state;
}

test('Endless flank guides use the same live third as the director and manual aim', () => {
  for(const [wave,x] of [[65,60],[70,300],[75,180],[80,60]]) {
    const s=field(wave);
    const at=sideBattery(s);
    assert.equal(at.center,readEndlessLane(s).x);
    assert.deepEqual(at,{left:x-60,right:x+60,center:x,urgent:false,progress:0,front:ARENA.fenceY});
    s.manualAim={active:true, x};
    updateEndlessSignal(s,ENDLESS_HOLD_SECONDS-1/60,()=>{});
    const almost=sideBattery(s);
    assert.ok(almost.progress>.97 && almost.front>0 && almost.front<12);
    s.paused=true;
    assert.deepEqual(sideBattery(JSON.parse(JSON.stringify(s))),almost);
    s.paused=false;
    updateEndlessSignal(s,1/60,()=>{});
    if (wave===80) {
      assert.deepEqual(sideBattery(s),{left:240,right:360,center:300,urgent:false,progress:0,front:ARENA.fenceY});
      updateEndlessSignal(s,5.6,()=>{});
      assert.equal(sideBattery(s).progress,0);
      s.manualAim.x=ARENA.width;
      updateEndlessSignal(s,.66,()=>{});
      assert.equal(sideBattery(s).urgent,true);
      updateEndlessSignal(s,.14,()=>{});
    }
    assert.equal(s.systems.waves.endlessSignal.result,'held');
    assert.equal(sideBattery(s),null);
  }
});

test('A stale, expired, interrupted or malformed signal cannot repaint the street', () => {
  assert.equal(sideBattery(field(64)),null);
  assert.equal(sideBattery(null),null);
  const s=field(65);
  const live=s.systems.waves.endlessSignal;
  for(const [key,value] of [
    ['result','held'],['result','fired'],['result','overdrive'],['step',1],['step','0'],
    ['first',null],['first',-1],['first',.5],['first',3],['held',NaN],['held',-1],['held',.8],
    ['elapsed',NaN],['elapsed',6.4],['duration',Infinity],
  ]) {
    s.systems.waves.endlessSignal={...live,[key]:value};
    assert.equal(sideBattery(s),null,key);
  }
  s.systems.waves.endlessSignal=live;
  s.wave.current++;
  assert.equal(sideBattery(s),null);
  s.wave.current--;
  s.endless=false;
  assert.equal(sideBattery(s),null);
});
