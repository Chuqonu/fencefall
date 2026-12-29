import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { sampleEnemy } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';
import { starPose,starArm } from '../src/render/star-pose.js';

function scene(mask,bit,time=42) {
  const s=createRun({stage:300,seed:14017,runId:'station-mask-'+mask});
  s.wave.current=20;s.wave.bossSpawned=true;s.time=time;
  const e=spawnEnemy(s,'boss_chaos_maker',{x:181,y:245,waveNum:20});
  s.systems.frontier={id:'citadel',rule:'citadel',modules:mask,
    pulse:bit==null ? null : {id:e.id,bit,at:40,until:44}};
  Object.assign(e,{frontierDue:bit==null ? 0 : 44,frontierPriority:bit!=null,
    frontierWindow:4,stridePhase:.36,strideDistance:71});
  return {s,e,actor:()=>sampleEnemy(e,1,false,false,s)};
}

function mesh(actor,impact=0) {
  const parts=[];
  buildRig(actor,{segment(...args){parts.push(args);}},2,impact);
  return parts;
}

test('Morning Star removes all combinations of stations. Its permanent iris survives even when the ring is empty', () => {
  const fingerprints=new Set();
  for(let m=0;m<8;m++) {
    const {actor}=scene(m,null);
    const e=actor();
    const p=starPose(e);
    assert.equal(p.stations.length,3);
    for(const q of p.stations) {
      assert.equal(q.mounted,Boolean(m&q.bit));
      assert.equal(q.active,false);
    }
    const parts=mesh(e);
    assert.ok(parts.length>=100 && parts.length<=180,parts.length+' parts');
    fingerprints.add(JSON.stringify(parts));
    if(m===0) {
      const awake=scene(m,0).actor();
      assert.equal(starPose(awake).core,true);
      assert.notDeepEqual(parts,mesh(awake));
    }
  }
  assert.equal(fingerprints.size,8);
});

test('Every charged station lifts independently and closes its gauntlet before firing', () => {
  for (const bit of [0,1,2,4]) {
    const {s,e,actor}=scene(bit||0,bit,40);
    const start=starPose(actor());
    for(const i of [0,7,11,13,14,17,19]) {
      s.time=40+.2*i;
      const a=actor();
      const p=starPose(a);
      assert.ok(Math.abs(p.charge-i/20)<1e-6);
      const held=mesh(a);
      assert.deepEqual(held,mesh(a));
      if(i>0) {
        const target=bit===1?-1:bit===4?1:null;
        if(target) {
          assert.ok(starArm(p,target,0).grip>0);
          assert.equal(starArm(p,-target,0).grip,0);
        }
        for (const station of p.stations) {
          assert.equal(station.arm>0,station.bit===bit);
        }
      }
      for(const part of held) {
        assert.ok(part.every(n=>n===undefined||Number.isFinite(n)),JSON.stringify(part));
        assert.ok(part[3]>0 && part[7]>0);
      }
      assert.ok(held.length<=180,'parts '+held.length);
    }
    s.time=44;
    assert.deepEqual(start.stations.map(x=>x.arm),starPose(actor()).stations.map(x=>x.arm));
    assert.notDeepEqual(mesh(actor(),0),mesh(actor(),.76));
    e.frontierPriority=false;
    const cancelled=starPose(actor());
    assert.equal(cancelled.core,false);
    assert.ok(cancelled.stations.every(x=>!x.active));
  }
});

test('The old chaos maker, the eclipse finale and the dawn finale have independent silhouettes', () => {
  const {s,e,actor}=scene(7,null);
  const dawn=mesh(actor());
  s.stageNumber=260;
  e.frontier='eclipse';e.frontierRule='relay';
  const eclipse=mesh(actor());
  s.stageNumber=200;
  delete e.frontier;
  const base=mesh(actor());
  assert.notDeepEqual(dawn,eclipse);
  assert.notDeepEqual(dawn,base);
  assert.notDeepEqual(eclipse,base);
});
