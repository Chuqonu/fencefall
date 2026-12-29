import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/state.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {sampleEnemy} from '../src/render/actor-motion.js';
import {railPose,railBlade,railTube} from '../src/render/rail-pose.js';
import {buildRig} from '../src/render/rigs.js';

function setup() {
  const s=createRun({stage:290,seed:9049,runId:'rail-open'});
  s.phase='playing';s.time=71;s.tick=4260;
  s.systems.frontier={id:'rail',rule:'rail'};
  const e=spawnEnemy(s,'boss_corpse_ball',{x:140,y:224});
  Object.assign(e,{frontier:'rail',frontierRule:'rail',frontierCarrier:true,frontierGate:1,
    stridePhase:.23,strideDistance:119.5,prevStrideDistance:119,prevX:140,prevY:223.5});
  return {s,e,actor:(alpha=1)=>sampleEnemy(e,alpha,false,false,s)};
}
function mesh(e) {
  const parts=[];
  buildRig(e,{segment(...values){parts.push(values);}},2,.23);
  for (const p of parts) assert.ok(p.slice(0,13).every(Number.isFinite));
  return parts;
}

test('Railbreaker drums follow travel, clear the road and stop during freeze or knockback',()=>{
  const {s,e,actor}=setup();
  const before=railPose(actor(0));
  const after=railPose(actor());
  const mid=railPose(actor(.5));
  assert.ok(Math.abs(mid.rotor-(before.rotor+after.rotor)/2)<1e-8);
  e.statuses.freeze={remaining:1};
  e.prevStrideDistance=e.strideDistance;s.time+=.5;
  assert.equal(railPose(actor(.3)).rotor,after.rotor);
  e.prevY=e.y;e.y-=16;s.time+=.4;
  assert.equal(railPose(actor(.25)).drive,after.drive);
  for (let step=0;step<=36;step++) {
    e.stridePhase=step/36;
    const p=railPose(actor());
    for(let i=0;i<4;i++) {
      const blade=railBlade(p,i);
      assert.ok(blade.y1>0 && blade.y1<20);
      assert.ok(blade.z1>11 && blade.z1<32);
    }
  }
  const rig=mesh(actor());
  assert.ok(rig.length>90&&rig.length<160);
  e.frontier=null;
  assert.equal(railPose(actor()),null);
  assert.notDeepEqual(mesh(actor()),rig);
  e.frontier='rail';s.endless=true;
  assert.equal(railPose(actor()),null);
});

test('Only a live charge tips the twin stacks toward the wall. Three ports track actual brake hits',()=>{
  const {s,e,actor}=setup();
  const idle=railPose(actor());
  const up=railTube(idle,1);
  assert.ok(up.ty>up.y+18 && up.tz<up.z+2);
  Object.assign(e,{frontierPriority:true,frontierStacks:3,frontierWindow:4.8,frontierDue:s.time+.65});
  const charged=railPose(actor());
  const raised=railTube(charged,1);
  assert.equal(charged.raised,1);
  assert.ok(raised.tz>up.tz+16);
  const lit=mesh(actor());
  assert.equal(charged.slots,3);
  e.frontierStacks=1;
  const almost=railPose(actor());
  assert.equal(almost.slots,1);
  const bright=rig=>rig.filter(p=>p[8]===almost.hot).length;
  assert.equal(bright(lit)-bright(mesh(actor())),2);
  Object.assign(e,{frontierPriority:false,frontierStacks:0,frontierDue:0,frontierExposedUntil:s.time+2.6});
  const braked=railPose(actor());
  assert.ok(!braked.active && braked.exposed);
  assert.notEqual(braked.hot,almost.hot);
  assert.deepEqual(railTube(braked,1),up);
});
