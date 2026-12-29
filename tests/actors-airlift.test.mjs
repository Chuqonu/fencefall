import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { projectPoint,unprojectScreen } from '../src/render/camera3d.js';
import { buildBattleCamera3D,project3DToScreen,worldTo3DInto } from '../src/render/gl/math3d.js';
import { buildRig } from '../src/render/rigs.js';
import { sampleEnemy } from '../src/render/actor-motion.js';
import { sampleMission } from '../src/render/recovery.js';
import { missionMesh } from '../src/render/mission-art.js';
import { broodshipPose,clampArm,fanAxis,fanBlade } from '../src/render/broodship-pose.js';
import { POD_CAPTURE_TIME,POD_GUIDE_TIME,POD_LOCK_TIME,POD_BLAST_RADIUS } from '../src/data/frontier-restart-signals.js';

function setup() {
  const s=createRun({stage:1,seed:893,runId:'cargo-flight'});
  s.stageNumber=340;s.time=64;s.tick=3840;
  const e=spawnEnemy(s,'boss_wasp_queen',{x:180,y:68});
  Object.assign(e,{stridePhase:.05,strideDistance:72,prevStrideDistance:71.5,
    frontier:'airlift',frontierRule:'airlift',frontierPayload:true,frontierPriority:true,frontierDue:65.7});
  const f=s.systems.frontier={id:'airlift',rule:'airlift'};
  const p=f.pod={id:'drop-8',carrierId:e.id,queen:true,side:-1,phase:'lift',
    x:161,y:83,prevX:160,prevY:82,radius:12,blastRadius:POD_BLAST_RADIUS,targetX:161,targetY:195,
    armed:false,guided:false,charge:5,need:7,jam:0,guide:0,at:63.2,until:65.7};
  const actor=()=>sampleEnemy(e,1,false,false,s);
  return {s,e,p,f,actor,view:(alpha=1)=>sampleMission(s,[actor()],alpha,s.time)};
}

function mesh(draw) {
  const items=[];
  draw({segment(...args){items.push(args);}});
  for (const row of items) assert.ok(row.slice(0,13).every(Number.isFinite));
  return items;
}

test('Airborne, falling, captured, guided and locked cargo follow the current mission without creating an enemy',()=>{
  const {p,e,s,view}=setup();
  const before=JSON.stringify(s.systems.frontier);
  const lift=view(.5);
  assert.equal(lift.pod.x,160.5);
  assert.equal(lift.pod.ratio,5/7);
  assert.equal(lift.pad,null);
  assert.equal(lift.links.length,1);
  assert.equal(s.enemies.length,1);
  assert.equal(JSON.stringify(s.systems.frontier),before);
  e.dead=true;
  assert.equal(view(),null);
  p.phase='drop';p.jam=POD_CAPTURE_TIME/2;
  const red=view();
  assert.equal(red.pod.ratio,.5);
  assert.equal(red.pad.radius,p.blastRadius);
  assert.equal(red.pad.y,p.targetY);
  assert.ok(!red.pad.armed && !red.pad.locked);
  assert.ok(red.pod.canopy>.9);
  const redShape=mesh(b=>missionMesh(red.pod)(b,red.pod));
  p.armed=true;p.guide=POD_GUIDE_TIME*.7;
  const blue=view();
  assert.notEqual(blue.pod.hue,red.pod.hue);
  assert.ok(Math.abs(blue.pod.ratio-.7)<1e-5);
  assert.notDeepEqual(mesh(b=>missionMesh(blue.pod)(b,blue.pod)),redShape);
  p.guided=true;p.guide=POD_GUIDE_TIME;
  s.time=p.until-POD_LOCK_TIME+.001;
  assert.ok(view().pad.guided && view().pad.locked);
  assert.ok(view().pod.z<red.pod.z);
  s.time=p.until;
  assert.equal(view(),null);
});

test('Tapping the rendered cargo centre remains inside the takeover radius at the edges of both cameras',()=>{
  const {p,s,view}=setup();
  const cam=buildBattleCamera3D();
  p.phase='drop';
  for (const x of [16,90,180,270,344]) for(const y of [16,56,127,225,390,482]) {
    for(const age of [0,.35,.84]) {
      s.time=p.at+age*(p.until-p.at);
      p.x=x;p.y=y;
      const {pod}=view();
      const pos=worldTo3DInto([0,0,0],x,y,pod.z);
      const gl=project3DToScreen(...pos,cam.viewProj);
      const flat=projectPoint(x,y,pod.z);
      for(const {sx,sy} of [gl,flat]) {
        const point=unprojectScreen(sx,sy);
        const distance=Math.hypot(x-point.wx,y-point.wy);
        assert.ok(distance<56,'pod missed at '+[x,y,age,distance]);
      }
    }
  }
});

test('Broodship rotors counter-rotate in the duct plane, cargo bay serves the real left or right carrier',()=>{
  const {p,e,s,actor}=setup();
  const v=broodshipPose(actor());
  const a=clampArm(v,-1),b=clampArm(v,1);
  assert.ok(a.open>0 && b.open===0);
  for(const side of [-1,1]) {
    const fan=fanAxis(v,side);
    for(let i=0;i<5;i++) {
      const t=fanBlade(fan,i);
      assert.ok(Math.abs(Math.hypot(t.x1,t.y1,t.z1)-9.69)<.001);
      assert.ok(Math.abs(t.y1*fan.tilt+t.z1)<1e-6);
    }
  }
  const body=mesh(b=>buildRig(actor(),b,2));
  assert.ok(body.length>70 && body.length<175);
  p.side=1;
  assert.ok(clampArm(broodshipPose(actor()),1).open>0);
  assert.notDeepEqual(mesh(b=>buildRig(actor(),b,2)),body);
  e.strideDistance+=1;
  const later=broodshipPose(actor());
  const delta=d=>fanAxis(later,d).rot-fanAxis(v,d).rot;
  assert.ok(delta(1)>0 && Math.abs(delta(1)+delta(-1))<1e-6);
  const right=fanAxis(later,1);
  e.statuses.freeze={remaining:2};
  s.time+=.7;
  assert.deepEqual(fanAxis(broodshipPose(actor()),1),right);
  s.endless=true;
  assert.equal(broodshipPose(actor()),null);
});

test('Supply bursts, malformed cargo, missing carriers and expired slots never persist after a mission',()=>{
  const {f,p,s,view}=setup();
  p.phase='unknown';assert.equal(view(),null);
  p.phase='drop';p.x=Infinity;assert.equal(view(),null);
  p.x=44;p.targetY=-15;assert.equal(view().pad,null);
  p.until=p.at;assert.equal(view(),null);
  f.pod=null;
  f.burst={x:324,y:298,radius:70,at:63.86,until:64.34,hits:4,armed:false,guided:false};
  assert.equal(view().burst.hits,4);
  assert.equal(view().props.length,0);
  const base=view().burst.hue;f.burst.armed=true;
  assert.notEqual(view().burst.hue,base);
  s.time=f.burst.until;assert.equal(view(),null);
});
