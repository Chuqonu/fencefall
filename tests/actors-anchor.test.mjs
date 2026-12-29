import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { sampleEnemy } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';
import { anchorPose,anchorArm } from '../src/render/anchor-pose.js';

function scene() {
  const s=createRun({stage:270,seed:14017,runId:'truss'});
  s.wave.current=20;s.wave.bossSpawned=true;s.time=41;
  const e=spawnEnemy(s,'boss_storm_vanguard',{x:181,y:245,waveNum:20});
  s.systems.frontier={id:'tether',rule:'tether',link:{aId:e.id,bId:'mate',at:40,until:44}};
  Object.assign(e,{frontierDue:44,frontierPriority:true,frontierWindow:4,stridePhase:.36,strideDistance:71});
  return {s,e,actor:(reduced=false)=>sampleEnemy(e,1,reduced,false,s)};
}

function mesh(e,impact=0) {
  const parts=[],feet=[];
  buildRig(e,{segment(...args){parts.push(args);},foot(...args){feet.push(args);}},2,impact);
  return {parts,feet};
}

test('Both Anchor Warden feet stay planted through arm recoil. Releasing the other hook raises one reel',()=>{
  const {s,e,actor}=scene();
  const base=anchorPose(actor());
  assert.ok(base.lit && !base.pursuit);
  assert.equal(base.charge,.25);
  const rig=mesh(actor());
  const struck=mesh(actor(),.85);
  assert.deepEqual(rig.feet,struck.feet);
  assert.equal(rig.feet.length,2);
  assert.notDeepEqual(rig.parts,struck.parts);
  s.systems.frontier.link.remainingId=e.id;
  const p=anchorPose(actor());
  assert.ok(p.pursuit && anchorArm(p,1).deploying && anchorArm(p,-1).slack);
  assert.ok(anchorArm(p,1).wy>anchorArm(base,1).wy+9);
  assert.ok(anchorArm(p,-1).wy<anchorArm(base,-1).wy-4);
  assert.notDeepEqual(rig.parts,mesh(actor()).parts);
  assert.ok(anchorArm(anchorPose(actor(true)),1).wy<anchorArm(p,1).wy);
  s.time=44;
  assert.ok(!anchorPose(actor()).lit);
});

test('The iron diver is limited to S270. Every hook, plate and gauge stays within the boss mesh budget',()=>{
  const {s,e,actor}=scene();
  const first=actor();
  assert.equal(first.pose.finale.id,'tether');
  for(let i=0;i<=72;i++) {
    s.time=40+i/18;
    e.stridePhase=i/72;
    const {parts,feet}=mesh(actor());
    assert.ok(parts.length>100 && parts.length<200,parts.length+' parts');
    assert.ok(feet.flat().every(Number.isFinite));
    for(const p of parts) assert.ok(p.slice(0,13).every(Number.isFinite));
  }
  s.endless=true;
  assert.equal(actor().pose.finale,null);
  s.endless=false;
  s.stageNumber=201;
  assert.equal(actor().pose.finale,null);
});
