import test from 'node:test';
import assert from 'node:assert/strict';
import { STEP, ARENA } from '../src/shared.js';
import { createRun } from '../src/state.js';
import { spawnEnemy, updateMovement, getStopY, applyKnockback } from '../src/systems/movement.js';
import { updateWaves } from '../src/systems/waves.js';
import { applyStatus } from '../src/systems/status.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { createActorSampler, sampleEnemy, actorSeed, footCycle } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';
import { projectPoint, CAMERA_3D } from '../src/render/camera3d.js';
import { worldTo3DInto, deriveBattleCameraParams } from '../src/render/gl/math3d.js';

const fresh = (stage = 1) => createRun({stage, seed: 14017, runId: 'actors-' + stage});
const near = (a,b,tolerance=1e-6) => assert.ok(Math.abs(a-b) < tolerance, `${a} != ${b}`);

test('Full enemy identifiers stagger adjacent spawns reproducibly', () => {
  const phases = Array.from({length: 2048}, (_,i) => actorSeed('e'+(3000+i)));
  assert.ok(phases.every(p => p >= 0 && p < 1));
  assert.equal(new Set(phases).size, phases.length);
  assert.equal(actorSeed('e4005'), phases[1005]);
  assert.notEqual(actorSeed('f4005'), phases[1005]);
  assert.ok(new Set(phases.map(p => Math.floor(p*64))).size >= 62);
});

test('Support foot has zero world velocity and no discontinuity at lift-off or contact', () => {
  for (const c of [.39, .42, .5]) {
    const span = 17;
    for (const t of [0,.05,.20,c-.001]) {
      const f = footCycle(t,0,span,3,c);
      assert.equal(f.lift, 0);
      near(f.forward + t * span/c, span*.5);
    }
    for (const contact of [0,c,1]) {
      const a = footCycle(contact-1e-6,0,span,3,c);
      const b = footCycle(contact+1e-6,0,span,3,c);
      near((b.forward-a.forward)/2e-6, -span/c, .002);
      near(a.lift,b.lift);
    }
  }
});

test('Projected walker contacts stay anchored while the pelvis advances', () => {
  const p=deriveBattleCameraParams(CAMERA_3D);
  let first;
  for(let i=0;i<=12;i++) {
    const y=401+i*.5;
    const e=sampleEnemy({kind:'walker',x:180,y, stridePhase:0, strideDistance:i*.5, radius:12, speed:30},1);
    const pos=[];
    worldTo3DInto(pos,180,y+12,0,CAMERA_3D);
    const u=(y+12)/p.worldFenceY;
    const dz=p.dFar*p.roadRatioM1*p.perspRatio/
      (p.worldFenceY*p.cosP*(p.perspRatio+(p.roadRatioM1-p.perspRatioM1)*u)**2);
    const feet=[];
    buildRig(e,{stepZ:dz, segment(){},foot(x,z,width,lift){feet.push({x,z:pos[2]+z,lift})}});
    assert.equal(feet.length,2);
    assert.equal(feet[0].lift,0);
    if (i===0) first=feet[0];
    else near(feet[0].z,first.z,.01);
  }
});

test('120/90 Hz interpolation is bounded and pauses, background and drafts cannot rewind a tick', () => {
  const state = fresh();
  spawnEnemy(state,'walker',{x:146,y:117});
  updateMovement(state, STEP);
  const e=state.enemies[0];
  const sample=createActorSampler();
  const before=JSON.stringify(state.enemies);
  for(const alpha of [0,.25,.5,2/3,.75]) {
    state.accumulator=alpha*STEP;
    const observed=sample(state).enemies[0];
    near(observed.x,e.prevX+(e.x-e.prevX)*alpha);
    near(observed.y,e.prevY+(e.y-e.prevY)*alpha);
    near(observed.pose.stride,e.strideDistance*alpha);
  }
  const held=sample(state).enemies[0];
  state.accumulator=0;
  for(const patch of [
    {paused:true}, {hiddenPaused:true}, {phase:'draft'},
    {eliteRoulette:{resolved:false}}, {phase:'playing'},
  ]) {
    Object.assign(state,{paused:false,hiddenPaused:false,phase:'playing',eliteRoulette:null},patch);
    assert.deepEqual(sample(state).enemies[0],held);
  }
  assert.equal(JSON.stringify(state.enemies),before);
  assert.equal(state.preview,undefined);
  state.accumulator=STEP*2;
  near(sample(state).enemies[0].y,e.y);
});

test('Slowing, freezing and knockback do not reset or synthesize a step', () => {
  const state=fresh();
  const e=spawnEnemy(state,'walker',{x:180,y:210});
  for(let i=0;i<10;i++) updateMovement(state,STEP);
  const first=sampleEnemy(e,1);
  assert.ok(applyStatus(e,{type:'slow',duration:2,power:.55}).ok);
  updateMovement(state,STEP);
  const slow=sampleEnemy(e,1);
  assert.ok(slow.y-first.y > 0 && slow.y-first.y < e.speed*STEP);
  near(slow.pose.stride-first.pose.stride,Math.hypot(slow.x-first.x,slow.y-first.y));
  assert.ok(applyStatus(e,{type:'freeze',duration:2}).ok);
  for(let i=0;i<10;i++) updateMovement(state,STEP);
  assert.deepEqual(sampleEnemy(e,.5).pose,slow.pose);
  assert.ok(applyKnockback(e, 56));
  const backward=sampleEnemy(e,.1);
  assert.equal(backward.y,e.y);
  assert.equal(backward.pose.stride,slow.pose.stride);
  assert.equal(backward.pose.cycle,slow.pose.cycle);
});

test('Wind-up and impact move the upper body while the planted feet and paused wings stay fixed', () => {
  const state=fresh();
  const e=spawnEnemy(state,'walker',{x:125,y:300});
  e.y=getStopY(e)-.1;
  updateMovement(state,STEP);
  assert.ok(e.attacking);
  const poses = [];
  for(const timer of [.34,.16,.04,e.attackInterval]) {
    e.attackTimer=timer;
    const actor=sampleEnemy(e,1);
    const feet=[];
    buildRig(actor,{segment(){},foot(x,z,w,h){feet.push([x,z,w,h])}});
    poses.push({feet,attack:actor.pose.attack});
  }
  assert.ok(poses[1].attack < poses[0].attack);
  assert.ok(poses[1].attack < poses[2].attack && poses[2].attack < poses[3].attack);
  for(const p of poses) assert.deepEqual(p.feet,poses[0].feet);
  const air=spawnEnemy(state,'wasp',{x:142,y:200});
  air.y=getStopY(air);
  updateMovement(state,STEP);
  const a=sampleEnemy(air,1);
  updateMovement(state,STEP);
  const b=sampleEnemy(air,1);
  assert.ok(b.pose.cycles>a.pose.cycles);
  assert.ok(applyStatus(air,{type:'freeze',duration:2}).ok);
  updateMovement(state,STEP);
  assert.equal(sampleEnemy(air,1).pose.cycles,b.pose.cycles);
});

test('A two-second approach shares lane, gait and speed with the real boss without creating an extra target', () => {
  for(const stage of [5,200,210,220,230,240,250,260]) {
    const state=fresh(stage);
    const phase=getStagePhases(stage)[19];
    const sample=createActorSampler();
    state.director.nextWave=19;
    state.wave.current=18;
    state.time=phase.from-1;
    state.systems.waves={timeShift:0,waveStartedAt:phase.from-12,bossWarned:false};
    updateWaves(state,STEP);
    const a=state.systems.waves.approach;
    assert.ok(a, 'missing preview S'+stage);
    near(a.spawnAt-a.at,2);
    let prior;
    for(let i=0;i<150;i++) {
      state.accumulator=STEP;
      const snapshot=sample(state);
      if (!snapshot.preview) break;
      assert.equal(snapshot.enemies.some(e=>e.isBoss),false);
      const e=snapshot.preview;
      assert.ok(e.approaching);
      if(prior) {
        near(e.y-prior.y,a.speed*STEP,.01);
        near(e.pose.stride-prior.pose.stride,a.speed*STEP,.01);
      }
      prior=e;
      state.tick++;
      state.time+=STEP;
      updateWaves(state,STEP);
    }
    const last=sample(state);
    assert.equal(last.preview,null);
    const boss=last.enemies.find(e=>e.isBoss);
    assert.ok(boss);
    assert.equal(boss.kind,prior.kind);
    assert.equal(boss.pose.seed,prior.pose.seed);
    assert.equal(boss.x,prior.x);
    near(boss.y,ARENA.spawnY);
    near(boss.y-prior.y,a.speed*STEP,.01);
    near(boss.pose.stride-prior.pose.stride,a.speed*STEP,.01);
    near(boss.speed*1.65,a.speed,.02);
    assert.ok(projectPoint(a.x,a.y-48,0,true).sy < projectPoint(a.x,a.y,0,true).sy);
    assert.equal(state.events.filter(e=>e.type==='boss_warning').length,1);
  }
});

test('Malformed or stale previews, infinite coordinates and legacy actor fields are safe', () => {
  const state=fresh();
  state.enemies=[null,{x:NaN,y:3},{x:1,y:Infinity},{id:'legacy',x:98,y:27,approaching:true,strideDistance:-9}];
  state.systems.waves={approach:{kind:'boss_glutton',x:1,y:1,speed:301,spawnAt:2,distance:0}};
  const sample=createActorSampler();
  let view=sample(state);
  assert.equal(view.enemies.length,1);
  assert.equal(view.enemies[0].approaching,false);
  assert.equal(view.enemies[0].pose.stride,0);
  assert.equal(view.preview,null);
  state.systems.waves.approach.speed=33;
  state.endless=true;
  assert.equal(sample(state).preview,null);
});
