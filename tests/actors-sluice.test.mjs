import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { sampleMission } from '../src/render/recovery.js';
import { sampleEnemy } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';
import { missionMesh } from '../src/render/mission-art.js';
import { gill,paddle,salamanderPose } from '../src/render/salamander-pose.js';
import { BACKWASH_SPAN,GATE_XS,GATE_Y,GATE_RADIUS } from '../src/data/frontier-restart-signals.js';

function fixture() {
  const s=createRun({stage:1,seed:20100,runId:'sluice-rig'});
  s.stageNumber=330;s.time=14;s.tick=840;
  const f=s.systems.frontier={id:'sluice',rule:'sluice',flow:-.65};
  const m=f.mine={id:'sluice-6',x:201,prevX:200,y:150,prevY:149,side:-1,
    at:10,until:18.4,reverseAt:14.2,input:-1,locked:false};
  return {s,f,m,read:(a=1,reduced=false)=>sampleMission(s,[],a,reduced)};
}

function mesh(fn) {
  const parts=[];
  fn({segment(...v){parts.push(v);}});
  for(const row of parts) assert.ok(row.slice(0,13).every(Number.isFinite));
  assert.ok(parts.length>0);
  return parts;
}

test('Lit gates match the actual acceptance interval on both banks, including the exact edge',()=>{
  const {s,m,read}=fixture();
  const saved=JSON.stringify(s.systems.frontier);
  const view=read(.5);
  assert.equal(view.mine.x,200.5);
  assert.equal(view.mine.y,149.5);
  assert.equal(view.props.length,3);
  assert.equal(JSON.stringify(s.systems.frontier),saved);
  for (const side of [-1,1]) {
    m.side=side;
    const x=GATE_XS[Number(side>0)];
    for (const distance of [0,GATE_RADIUS,GATE_RADIUS+.001]) {
      m.x=x-distance*side;
      const v=read();
      const net=v.props.find(g=>g.open);
      assert.equal(net.x,x);
      assert.equal(net.y,GATE_Y);
      assert.equal(net.aligned,distance<=GATE_RADIUS);
      assert.equal(net.aligned,v.mine.aligned);
      const prims=v.props.flatMap(p=>mesh(b=>missionMesh(p)(b,p)));
      assert.ok(prims.length<105);
    }
  }
});

test('A surge, approaching reversal, boost lock and steering input remain distinct during pause',()=>{
  const {s,m,f,read}=fixture();
  const v=read();
  assert.equal(v.mine.warning,true);
  assert.equal(v.mine.surge,false);
  s.time=m.reverseAt;
  f.flow=.88;
  const b=read();
  assert.equal(b.mine.surge,true);
  assert.equal(b.mine.input,-1);
  assert.equal(b.mine.flow,.88);
  assert.equal(b.mine.side,-1);
  assert.deepEqual(b,read());
  m.locked=true;
  assert.equal(read().mine.surge,false);
  assert.notEqual(read().mine.hue,b.mine.hue);
  m.locked=false;s.time+=BACKWASH_SPAN;
  assert.equal(read().mine.surge,false);
  assert.equal(read(1,true).mine.bob,0);
  m.prevX=5;
  assert.equal(read(.01).mine.x,m.x);
  f.flow=NaN;
  assert.equal(read().mine.flow,0);
  m.side=0;
  assert.equal(read(),null);
  m.side=1;m.x=Infinity;
  assert.equal(read(),null);
  m.x=180;m.at=NaN;
  assert.equal(read(),null);
  m.at=10;s.endless=true;
  assert.equal(read(),null);
  s.endless=false;s.time=m.until;
  assert.equal(read(),null);
});

test('Resolved net discharges have at most six actual endpoints. A missed gate never lights a false hit',()=>{
  const {s,f,read}=fixture();
  f.mine=null;
  const points=Array.from({length:12},(_,i)=>({x:50+i*15,y:70+i*24}));
  f.splash={at:13.8,until:14.32,ok:true,x:86,y:GATE_Y,side:-1,points};
  const v=read();
  assert.equal(v.links.length,18);
  for(let i=0;i<6;i++) {
    const p=v.links[i*3+2];
    assert.ok(Math.abs(p.x1-points[i].x)<1e-9);
    assert.ok(Math.abs(p.y1-points[i].y)<1e-9);
  }
  f.splash.points[0]={x:NaN,y:11};
  assert.equal(read().links.length,15);
  f.splash.ok=false;
  assert.deepEqual(read().links,[]);
  s.time=f.splash.until;
  assert.equal(read(),null);
});

test('The flood salamander has four planted paddles, independent gills and a surge-driven throat',()=>{
  const {s,m}=fixture();
  const e=spawnEnemy(s,'boss_abyssal',{x:180,y:315});
  Object.assign(e,{frontier:'sluice',frontierRule:'sluice',stridePhase:.37});
  const actor=()=>sampleEnemy(e,1,false,false,s);
  const warning=salamanderPose(actor());
  s.time=m.reverseAt+.01;
  const active=salamanderPose(actor());
  assert.ok(active.jaw>warning.jaw);
  assert.notEqual(active.hue,warning.hue);
  assert.ok(gill(active,1,0).ty>gill(warning,1,0).ty);
  const feet=[];
  for(const d of [-1,1]) for(const i of [-1,1]) feet.push(paddle(actor(),{},active,d,i));
  assert.ok(feet.filter(a=>a.fy<=.59).length>=2);
  const peak=mesh(b=>buildRig(actor(),b,2));
  assert.ok(peak.length<185);
  s.stageNumber=220;
  assert.equal(actor().pose.finale,null); // same species, stale chapter marker
  e.frontier=e.frontierRule='tide';
  assert.equal(salamanderPose(actor()),null);
  assert.notDeepEqual(mesh(b=>buildRig(actor(),b,2)),peak);
});
