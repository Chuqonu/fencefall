import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { createActorSampler,sampleEnemy } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';
import { queenPose,queenWing } from '../src/render/queen-pose.js';
import { crystalLight,samplePrism } from '../src/render/prism-state.js';
import { prismRig } from '../src/render/prism.js';

function queen(stage) {
  const s=createRun({stage:1,seed:14017,runId:'port-or-prism'});
  s.stageNumber=stage;
  s.phase='playing';s.time=23;s.tick=1380;
  const id=stage===280?'beacon':'refraction';
  const f=s.systems.frontier={id,rule:id};
  const e=spawnEnemy(s,'boss_wasp_queen',{x:91,y:231});
  Object.assign(e,{frontier:id,frontierRule:id,frontierRevealed:true,stridePhase:.25,
    frontierPriority:true,frontierWindow:4.5,frontierDue:24,layer:'air'});
  const mate=spawnEnemy(s,'armored',{x:281,y:278});
  if (stage===320) f.lens={id:e.id,x:e.x,y:e.y,targetId:mate.id,at:20,until:26,
    chargeAt:21,releaseAt:24,echo:false,wide:true,strong:false};
  return {s,e,f,mate,actor:()=>sampleEnemy(e,1,false,false,s)};
}

function parts(fn) {
  const list=[];
  fn({segment(...args){list.push(args);}});
  for(const segment of list) assert.ok(segment.slice(0,13).every(Number.isFinite));
  return list;
}

test('S280 lamps hang below the primary wing and close when concealed. S320 has distinct faceted spars',()=>{
  const quay=queen(280);
  const quarry=queen(320);
  const idle=queenPose(quay.actor());
  const open=parts(b=>buildRig(quay.actor(),b,2));
  assert.ok(open.length<190);
  quay.e.frontierRevealed=false;
  const dark=queenPose(quay.actor());
  assert.notEqual(idle.lamp,dark.lamp);
  assert.notDeepEqual(open,parts(b=>buildRig(quay.actor(),b,2)));
  assert.notDeepEqual(open,parts(b=>buildRig(quarry.actor(),b,2)));
  for(const scenario of [quay,quarry]) {
    const cycle=[];
    for(let i=0;i<=32;i++) {
      scenario.e.stridePhase=i/32;
      const p=queenPose(scenario.actor());
      const w=queenWing(p,-1,0);
      assert.ok(w.ly<w.y-9 && w.x<-30);
      assert.ok(Object.values(w).every(Number.isFinite));
      cycle.push(w);
    }
    assert.ok(Math.abs(cycle[0].x-cycle[32].x)<1e-4);
    assert.ok(Math.abs(cycle[0].y-cycle[8].y)>10);
    scenario.s.endless=true;
    assert.equal(queenPose(scenario.actor()),null);
  }
});

test('A charged shard survives carrier death without moving. Discharged rays keep their original endpoints',()=>{
  const {s,e,f,mate}=queen(320);
  const sample=createActorSampler();
  const active=sample(s).missionView;
  assert.ok(active.prism.armed && !active.prism.detached);
  assert.ok(active.links.some(x=>x.guide && x.x1===mate.x));
  const raw=JSON.stringify(f.lens);
  e.dead=true;e.hp=0;
  const released=sample(s).missionView;
  assert.ok(released.prism.detached);
  assert.equal(released.prism.x,active.prism.x);
  assert.equal(released.prism.y,active.prism.y);
  assert.equal(JSON.stringify(f.lens),raw);
  const mesh=parts(b=>prismRig(b,released.prism));
  assert.ok(mesh.length<=12);
  f.lens=null;
  const hit={at:22.8,until:23.24,x0:91,y0:231,x1:281,y1:278,strong:true};
  f.rays=[hit,{...hit,x1:48},hit];
  const v=sample(s).missionView;
  assert.equal(v.rays.length,2);
  assert.equal(v.prism,null);
  assert.equal(v.links[1].x1,48);
  mate.x=256;
  assert.equal(sample(s).missionView.links[0].x1,281);
  s.time=23.3;
  assert.equal(sample(s).missionView,null);
});

test('Trial echo, wide and guided colours do not survive expired missions or malformed data',()=>{
  const {s,f}=queen(320);
  const weak=crystalLight({...f.lens,echo:true},23,true);
  const aimed=crystalLight({...f.lens,echo:true,strong:true},23,true);
  assert.ok(weak.risk && !aimed.risk && aimed.strong);
  assert.ok(weak.hue!==aimed.hue && weak.wide);
  assert.equal(crystalLight(f.lens,26),null);
  s.endless=true;
  assert.equal(samplePrism(s,s.enemies,23,true),null);
  s.endless=false;
  f.lens.x=NaN;f.lens.id='not-present';
  f.rays=[{at:22,until:24,x0:0,y0:92,x1:NaN,y1:118}];
  assert.equal(samplePrism(s,s.enemies,23,true),null);
});
