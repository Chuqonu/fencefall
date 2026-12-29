import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { STEP, ARENA } from '../src/shared.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { sampleEnemy, createActorSampler } from '../src/render/actor-motion.js';
import { buildRig } from '../src/render/rigs.js';
import { getBiomeLighting } from '../src/render/camera3d.js';
import { bossExclusion, coversBoss, incomingLanes, drawApproachWarning } from '../src/render/combat-labels.js';

const CHAPTERS = ['convoy','tide','relay','siege','molten','eclipse'];

function fixture(stage) {
  const s=createRun({stage,seed:14017,runId:'sector-'+stage});
  const spec=getStageSpec(stage);
  s.wave.current=20;
  s.wave.bossSpawned=true;
  s.time=50;
  s.accumulator=STEP;
  const e=spawnEnemy(s,spec.boss,{x:181,y:226,waveNum:20});
  const f=s.systems.frontier={id:e.frontier,rule:e.frontierRule};
  const view=()=>sampleEnemy(e,1,false,false,s);
  return {s,e,f,view};
}

function parts(actor) {
  const all=[];
  buildRig(actor,{segment(...part){all.push(part)}},2);
  return all;
}

test('Chapter finale rigs use the actual six wave bosses and never leak into other missions or Endless', () => {
  for(let i=0;i<6;i++) {
    const {s,e,view}=fixture(210+i*10);
    const actor=view();
    assert.equal(actor.pose.finale.id,CHAPTERS[i]);
    const lighting=getBiomeLighting(s,false);
    assert.equal(lighting.biome,CHAPTERS[i]);
    assert.equal(lighting.chapter,i+21);
    assert.ok(getBiomeLighting(s,true).keyLight!==lighting.keyLight);
    const old=parts(sampleEnemy(e,1));
    assert.notDeepEqual(parts(actor),old);
    s.stageNumber--;
    assert.equal(view().pose.finale,null);
    s.stageNumber++;
    s.endless=true;
    assert.equal(view().pose.finale,null);
    s.endless=false;
    e.frontier='unknown';
    assert.equal(view().pose.finale,null);
  }
});

test('Both phases, broken plates, surge, prism, double salvos and heat yield bounded geometry', () => {
  for(let i=0;i<6;i++) {
    const {s,e,f,view}=fixture(210+i*10);
    const before=parts(view());
    for(let k=0;k<13;k++) {
      e.frontierStacks=k;
      e.frontierPriority=k>0;
      e.frontierFinal=k>=6;
      e.frontierRule=i===5 && e.frontierFinal ? 'siege' : f.rule;
      e.frontierDue=s.time+(12-k)/3;
      e.frontierWindow=4;
      e.frontierExposedUntil=k===0 ? s.time+1 : 0;
      f.tideAt=s.time+2.6*(1-k/12);
      f.heat=k/12*100;
      f.salvo={id:e.id,at:s.time-k*.25,until:s.time+(12-k)*.25};
      f.flank={id:e.id,at:s.time-k*.25,until:s.time+5};
      const actor=view();
      const mark=actor.pose.finale;
      assert.ok(mark.charge>=0 && mark.charge<=1);
      assert.ok(mark.warning>=0 && mark.warning<=1);
      const snapshot=JSON.stringify(actor);
      const body=parts(actor);
      assert.ok(body.length>40 && body.length<=180,actor.kind+' count '+body.length);
      for(const segment of body) {
        assert.ok(segment.every(x=>x===undefined || Number.isFinite(x)), actor.kind);
        const [x,y,z,r,tx,ty,tz,tr]=segment;
        assert.ok([x,y,z,tx,ty,tz].every(n=>Math.abs(n)<=112));
        assert.ok(r>0 && tr>0 && r<44 && tr<44);
      }
      assert.equal(JSON.stringify(actor),snapshot);
    }
    assert.notDeepEqual(parts(view()),before);
  }
});

test('The firing charge follows time, not the number of renders, and handles an interrupted shot', () => {
  for(const stage of [240,260]) {
    const {s,e,f,view}=fixture(stage);
    e.frontierFinal=true;
    e.frontierRule='siege';
    e.frontierPriority=true;
    e.frontierStacks=4;
    f.salvo={id:e.id,at:49,until:53};
    assert.equal(view().pose.finale.charge,.25);
    f.flank={id:e.id,at:48,until:52};
    assert.equal(view().pose.finale.charge,.5);
    s.time=51;
    assert.equal(view().pose.finale.charge,.75);
    const fixed=parts(view());
    for(let i=0;i<8;i++) assert.deepEqual(parts(view()),fixed);
    e.frontierPriority=false;
    assert.equal(view().pose.finale.charge,0);
    assert.notDeepEqual(parts(view()),fixed);
  }
});

test('A prism displays both the absorbed element and the current count', () => {
  const {e,view}=fixture(230);
  const colors=new Set();
  e.frontierStacks=3;
  for(const kind of ['physical','fire','ice','wind','electric','energy']) {
    e.frontierAffinity=kind;
    const actor=view();
    const f=actor.pose.finale;
    colors.add(f.tint);
    assert.ok(parts(actor).some(p=>p[8]===f.tint));
    assert.equal(f.stacks,3);
    assert.equal(f.charge,.75);
  }
  assert.equal(colors.size,6);
});

test('Incoming markers follow real projectile velocities, merge nearby impacts and ignore expired shots', () => {
  const p={owner:'enemy',x:91,y:ARENA.fenceY-220,vx:42,vy:220,life:1.7};
  const s={projectiles:[p,{...p,x:160,owner:'player'},{...p,x:240,life:.3},{...p,x:280,vy:-220}]};
  assert.deepEqual(incomingLanes(s),[{x:133,eta:1}]);
  s.projectiles.push({...p,x:119,y:ARENA.fenceY-110});
  assert.deepEqual(incomingLanes(s),[{x:140,eta:.5}]);
  for(let i=0;i<12;i++) s.projectiles.push({...p,x:30*i});
  assert.ok(incomingLanes(s).length<=3);
});

test('Projectile interpolation holds on pause, does not mutate simulation and never stretches a teleport', () => {
  const s=createRun({stage:2,seed:7,runId:'p7'});
  const p={x:184,y:190,vx:60,vy:180,speed:190,owner:'enemy',life:2};
  s.projectiles=[p];
  const snapshot=createActorSampler();
  snapshot(s);
  s.tick++; p.x+=1; p.y+=3; s.accumulator=STEP*.5;
  let frame=snapshot(s);
  assert.equal(frame.projectiles[0].x,184.5);
  assert.equal(frame.projectiles[0].y,191.5);
  assert.equal(s.projectiles[0].x,185);
  s.paused=true;s.accumulator=0;
  assert.deepEqual(snapshot(s).projectiles,frame.projectiles);
  s.paused=false; s.tick++; p.x=45;
  assert.equal(snapshot(s).projectiles[0].x,45);
});

test('The compact entrance cue cannot cover a live boss, a draft, or a skipped warning', () => {
  const text=[];
  const ctx=new Proxy({fillText:(message,x,y)=>text.push([message,x,y])},{
    get:(target,key)=>key in target ? target[key] : ()=>{},
  });
  const s={phase:'playing',wave:{},preview:{x:131,y:-61,radius:24}};
  const intro={at:127,duration:1500};
  const draw=()=>drawApproachWarning(ctx,s,intro,576,false,'zh');
  assert.ok(draw());
  assert.deepEqual(text,[['首领接近',180,43.44]]);
  s.wave.bossSpawned=true;
  assert.equal(draw(),false);
  s.wave.bossSpawned=false; s.phase='draft';
  assert.equal(draw(),false);
  s.phase='playing'; intro.skipped=true;
  assert.equal(draw(),false);
  assert.equal(text.length,1);
});

test('Fodder status icons cannot cover the boss entering behind them', () => {
  const {s,e}=fixture(260);
  e.y=17;
  const mask=bossExclusion(s);
  assert.ok(coversBoss(mask,mask.sx-8,mask.bottom-12,19));
  assert.ok(coversBoss(mask,mask.sx+5,mask.bottom+11,18));
  assert.ok(!coversBoss(mask,mask.sx+91,mask.bottom,23));
  assert.ok(!coversBoss(mask,mask.sx,mask.bottom+56,15));
  e.dead=true;
  assert.equal(bossExclusion(s),null);
});
