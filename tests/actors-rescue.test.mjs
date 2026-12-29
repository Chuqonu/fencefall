import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { STEP } from '../src/shared.js';
import { createActorSampler,sampleEnemy } from '../src/render/actor-motion.js';
import { sampleTruck,sampleMission,truckDirection } from '../src/render/recovery.js';
import { repairTruck } from '../src/render/truck-rig.js';
import { buildRig } from '../src/render/rigs.js';
import { crabPose,crabClaw } from '../src/render/crab-pose.js';

function fixture(to=290) {
  const s=createRun({stage:1,seed:31031,runId:'rescue-test'});
  s.stageNumber=310;s.biome='rescue';
  s.phase='playing';s.wave.current=20;s.time=32;s.tick=1920;s.accumulator=.5*STEP;
  const f=s.systems.frontier={id:'rescue',rule:'rescue'};
  const t=f.truck={id:'truck-4',leg:4,ally:true,x:201,prevX:200.8,y:268,prevY:268.3,from:180,to,
    hp:2,maxHp:3,status:'moving',radius:16,strideDistance:204,prevStrideDistance:203.64,
    guardUntil:0,flashTimer:0,repairTimer:0,expireAt:0};
  const e=spawnEnemy(s,'boss_glutton',{x:159,y:171,waveNum:20});
  Object.assign(e,{frontier:'rescue',frontierRule:'rescue',frontierPriority:true,
    frontierDue:34,frontierWindow:5.2,frontierStacks:4,stridePhase:.173,strideDistance:71});
  function hook() {
    t.status='blocked';
    f.hook={id:e.id,at:28.8,until:34,need:7,hits:3,crab:true};
  }
  return {s,e,f,t,hook};
}

test('Truck pose interpolates reverse travel at display cadence, settles and never becomes targetable',()=>{
  const {s,t}=fixture();
  const sample=createActorSampler();
  const snapshot=JSON.stringify(s);
  const frame=sample(s);
  const mid=frame.missionView.truck;
  assert.ok(Math.abs(mid.y-268.15)<1e-8 && Math.abs(mid.x-200.9)<1e-8);
  assert.ok(Math.abs(mid.stride-203.82)<1e-8);
  assert.ok(mid.turn>0 && mid.tire>0);
  assert.ok(!frame.enemies.some(e=>e.id===t.id || e.ally));
  assert.equal(JSON.stringify(s),snapshot);
  s.paused=true;s.accumulator=0;
  assert.deepEqual(sample(s).missionView,frame.missionView);
  s.paused=false;s.accumulator=.85*STEP;
  assert.ok(sample(s).missionView.truck.y<mid.y);
  assert.equal(sample(s,true).missionView.truck.tire,0);
  assert.equal(truckDirection(t,462),0);
  assert.equal(truckDirection(t,96),0);
  const teleported=sampleTruck({...t,prevY:430},0,s.time,false);
  assert.equal(teleported.y,t.y);
});

test('Only the live blocker receives a cable. Clearing, delivery, loss and Endless remove it immediately',()=>{
  const {s,f,e,t,hook}=fixture();
  const sample=createActorSampler();
  f.hazard={id:e.id,at:s.time};
  let view=sample(s).missionView;
  assert.equal(view.hazard.id,e.id);
  assert.equal(view.target,null);
  hook();
  view=sample(s).missionView;
  assert.equal(view.target.id,e.id);
  assert.ok(view.bow<0 && view.bow>=-24);
  assert.equal(view.target.pose.rescue.need,7);
  assert.equal(view.hazard,null);
  assert.equal(view.urgent,false);
  s.time=33;
  assert.equal(sample(s).missionView.urgent,true);
  e.dead=true;
  assert.equal(sample(s).missionView.target,null);
  for(const status of ['lost','safe']) {
    Object.assign(t,{status,expireAt:s.time+1});
    assert.equal(sample(s).missionView.truck.visible,1);
    t.expireAt=s.time+.2;
    assert.ok(sample(s).missionView.truck.visible<1);
    t.expireAt=s.time-.1;
    assert.equal(sample(s).missionView,null);
  }
  t.status='moving';t.flashTimer=.32;t.repairTimer=.6;t.guardUntil=36;
  const repaired=sample(s).missionView.truck;
  assert.equal(repaired.guarded,true);
  assert.equal(repaired.repair,1);
  assert.equal(repaired.hit,1);
  s.endless=true;
  assert.equal(sample(s).missionView,null);
  assert.equal(sampleMission({},[],1,true),null);
});

test('Malformed allies do not draw and the truck geometry remains finite with guarded or missing motion data',()=>{
  const {t}=fixture();
  for(const bad of [{ally:false},{x:NaN},{y:-20},{status:'bogus'}]) {
    assert.equal(sampleTruck({...t,...bad},1,0,false),null);
  }
  for(const status of ['safe','lost','moving','blocked']) {
    const p=sampleTruck({...t,status,prevX:null,maxHp:Infinity,guardUntil:3,expireAt:4,
      prevY:Infinity,from:null,to:undefined},NaN,1,false);
    const parts=[];
    repairTruck({segment(...args){parts.push(args);}},p);
    assert.ok(parts.length>50 && parts.length<100);
    assert.ok(parts.every(a=>a.slice(0,13).every(Number.isFinite) && (a[13]===undefined || Number.isFinite(a[13]))));
  }
});

test('The S310 crab closes the actual hauling pincer while all six soles remain tied to travel',()=>{
  for(const dest of [82,276]) {
    const {s,f,e,hook}=fixture(dest);
    const make=()=>sampleEnemy(e,1,false,false,s);
    const mesh=()=>{
      const parts=[],feet=[],pins=[];
      buildRig(make(),{
        segment(...args){parts.push(args);},foot(...args){feet.push(args);},tow(...args){pins.push(args);},
      },2);
      assert.ok(parts.every(a=>a.slice(0,13).every(Number.isFinite) && (a[13]===undefined || Number.isFinite(a[13]))));
      return {parts,feet,pins};
    };
    assert.equal(make().pose.finale.id,'rescue');
    const free=mesh();
    assert.equal(free.feet.length,6);
    assert.equal(free.pins.length,0);
    hook();
    const p=crabPose(make());
    const hauling=crabClaw(p,p.side);
    const armed=mesh();
    assert.equal(p.side,dest<180?-1:1);
    assert.ok(hauling.gape<crabClaw(p,-p.side).gape);
    assert.deepEqual(armed.feet,free.feet);
    assert.equal(armed.pins.length,1);
    assert.equal(armed.pins[0][0],hauling.pinX);
    assert.equal(armed.pins[0][1],hauling.pinY);
    assert.ok(armed.parts.length<190);
    f.hook=null;e.frontierExposedUntil=s.time+2;
    assert.ok(crabPose(make()).exposed);
    assert.equal(mesh().pins.length,0);
    s.endless=true;
    assert.equal(make().pose.finale,null);
    assert.equal(make().pose.rescue,null);
  }
});
