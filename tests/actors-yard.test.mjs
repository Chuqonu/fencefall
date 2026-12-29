import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { sampleMission } from '../src/render/recovery.js';
import { createActorSampler,sampleEnemy } from '../src/render/actor-motion.js';
import { missionMesh } from '../src/render/mission-art.js';
import { projectPoint,unprojectScreen } from '../src/render/camera3d.js';
import { STEP } from '../src/shared.js';
import { COUPLING_RADIUS,SCRAP_RANGE,SWITCH_RADIUS,switchRole } from '../src/data/frontier-restart-signals.js';

function fixture(stage) {
  const s=createRun({stage:1,seed:84,runId:'yard-marker'});
  s.stageNumber=stage;s.phase='playing';s.time=41;s.accumulator=STEP*.5;
  const id=stage===350?'salvage':'fortress';
  const f=s.systems.frontier={id,rule:id};
  const read=()=>sampleMission(s,s.enemies,.5,s.time);
  return {s,f,read};
}

function props(view) {
  const parts=[];
  for(const p of view.props) {
    const mesh=missionMesh(p);
    const n=parts.length;
    mesh({segment(...row){parts.push(row);}},p);
    assert.ok(parts.length>n);
  }
  for(const row of parts)assert.ok(row.slice(0,13).every(Number.isFinite));
  return parts;
}

test('A valid iron chain can bend around a corner. Exactly one stroke per spanning edge and no duplicate visual reward',()=>{
  const {f,read}=fixture(350);
  f.scraps=[[30,130],[30+SCRAP_RANGE,130],[30+SCRAP_RANGE,130+SCRAP_RANGE],[295,76],[312,81]]
    .map(([x,y],i)=>({x,y,prevX:x-(i===1?1:-1),prevY:y,wave:i+1,hold:0}));
  const v=read();
  assert.deepEqual(v.chips.map(p=>p.count),[3,3,3,2,2]);
  assert.deepEqual(v.chips.map(p=>p.focused),[true,true,true,false,false]);
  assert.equal(v.links.length,3);
  f.scraps[3].hold=.57;
  assert.deepEqual(read().chips.map(p=>p.focused),[false,false,false,true,true]);
  // The physics distance is just outside despite the previous positions
  // making the interpolated points look close enough for part of a tick.
  f.scraps[1].x+=.001;
  assert.equal(read().chips[0].count,1);
  f.scraps.forEach((p,i)=>{p.x=60+i*6;p.y=242;});
  const compact=read();
  assert.equal(compact.chips[0].count,5);
  assert.equal(compact.links.length,4);
  assert.ok(props(compact).length<65);
});

test('A retained coil, reversing poles, actual blast and enemy recovery are distinct and expire',()=>{
  const {s,f,read}=fixture(350);
  const e=spawnEnemy(s,'armored',{x:145,y:110});
  f.magnet={id:e.id,x:144,y:156,prevX:143,prevY:155,at:39,until:44,charge:.74,reversing:false};
  f.scraps=[{x:111,y:187,hold:.73},{x:NaN,y:0,hold:1}];
  const v=read();
  assert.equal(v.links.length,1);
  assert.equal(v.chips.length,1);
  assert.equal(v.magnet.x,143.5);
  e.dead=true;f.magnet.reversing=true;
  const flipped=read();
  assert.ok(flipped.magnet.reverse);
  assert.equal(flipped.links.length,0);
  assert.notDeepEqual(props(v),props(flipped));
  f.flash={at:40.9,until:41.38,radius:68,points:f.scraps,detonated:true};
  f.magnet=null;f.scraps=[];
  assert.equal(read().flash.points.length,1);
  f.flash.detonated=false;
  assert.equal(read().flash.hit,false);
  s.time=41.4;
  assert.equal(read(),null);
});

test('A turnout follows the real side of each rotating weapon assignment, with independent progress and selection',()=>{
  const {s,f,read}=fixture(360);
  for(const wave of [5,10,15,20]){
    const choice=switchRole(360,wave,-1);
    f.turnout={wave,choice,focus:1,hold:.65};
    const v=read();
    const [left,right]=v.switched;
    assert.ok(left.selected && left.role===choice && left.hold===0);
    assert.ok(!right.selected && right.role!==choice && right.hold===.65);
    assert.ok(props(v).length<48);
    for (const p of v.switched) {
      const q=projectPoint(p.x,p.y,p.z);
      const loc=unprojectScreen(q.sx,q.sy);
      assert.ok(Math.hypot(p.x-loc.x,p.y-loc.y)<SWITCH_RADIUS);
    }
  }
  s.endless=true;
  assert.equal(read(),null);
});

test('Continuous reverse movement is limited to coupled wings. Coupling positions interpolate exactly once',()=>{
  const {s,f}=fixture(360);
  const engine=spawnEnemy(s,'boss_harvester',{x:184,y:210});
  const wing=spawnEnemy(s,'armored',{x:241,y:127});
  Object.assign(engine,{frontierTrain:'engine',frontierCoupled:true,
    x:184,y:210,prevX:184,prevY:209,strideDistance:39,prevStrideDistance:38});
  Object.assign(wing,{frontierTrain:'ram',frontierCoupled:true,
    x:241,y:127,prevX:241,prevY:131,strideDistance:14,prevStrideDistance:10});
  const m={id:wing.id,role:'ram',hold:.62,hits:3,need:6,status:'linked'};
  f.train={id:engine.id,action:'ram',at:40,until:44,wings:[m]};
  const sample=createActorSampler();
  for (const role of ['ram','gun','engine',null]) {
    wing.frontierTrain=role;
    const a=sampleEnemy(wing,.25);
    assert.equal(a.y,role==='ram'||role==='gun'?130:127);
  }
  wing.frontierTrain='ram';
  const frame=sample(s);
  const [p]=frame.missionView.pins;
  assert.equal(p.x,(184+241)*.5);
  assert.equal(p.y,(209.5+129)*.5);
  assert.ok(p.active && p.hold===.62 && p.progress===.5);
  const q=projectPoint(p.x,p.y,p.z);
  const hit=unprojectScreen(q.sx,q.sy);
  assert.ok(Math.hypot(p.x-hit.x,p.y-hit.y)<COUPLING_RADIUS);
  assert.equal(frame.missionView.links.length,1);
  assert.ok(props(frame.missionView).length<24);
  wing.frontierCoupled=false;m.status='cut';
  assert.equal(sampleEnemy(wing,.25).y,127);
  assert.equal(sample(s).missionView,null);
  f.railFlash={x:p.x,y:p.y,role:'ram',at:40.83,until:41.41,stopped:true,manual:true};
  assert.ok(sample(s).missionView.flash.freed);
  s.time=42;
  assert.equal(sample(s).missionView,null);
});
