import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun } from '../src/state.js';
import { ARENA } from '../src/shared.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { TRACKS, BEAM_RADIUS } from '../src/data/frontier-signals.js';
import { sampleEnemy } from '../src/render/actor-motion.js';
import { beaconBand, bridgeLink, dawnPose, railGates } from '../src/render/dawn-signals.js';
import { buildCable } from '../src/render/gl/dawn-cable.js';
import { getBiomeLighting } from '../src/render/camera3d.js';

const chapters=['tether','beacon','rail','citadel'];

function fixture(stage) {
  const s=createRun({stage,seed:14017,runId:'dawn-'+stage});
  s.wave.current=20;
  s.wave.bossSpawned=true;
  s.time=12;
  const e=spawnEnemy(s,getStageSpec(stage).boss,{x:180,y:280,waveNum:20});
  const f=s.systems.frontier={id:e.frontier,rule:e.frontierRule};
  return {s,e,f,actor:()=>sampleEnemy(e,1,false,false,s)};
}

test('The four live stage bosses and their light rigs use new chapter identities, never Endless', () => {
  for (const [i,chapter] of chapters.entries()) {
    const {s,actor}=fixture(270+i*10);
    assert.equal(getBiomeLighting(s,false).biome,chapter);
    assert.equal(getBiomeLighting(s,true).chapter,27+i);
    assert.equal(actor().pose.finale.id,chapter);
    assert.equal(actor().pose.dawn.rule,chapter);
    s.stageNumber--;
    assert.equal(actor().pose.finale,null);
    s.stageNumber++;
    s.endless=true;
    assert.equal(actor().pose.dawn,null);
    assert.equal(actor().pose.finale,null);
  }
});

test('The reveal band stays the exact width of the live beam even when clipped', () => {
  const {s,f,e,actor}=fixture(280);
  assert.equal(actor().pose.dawn.concealed,true);
  for (const center of [0,14,113,180,306,342,360]) {
    f.beamX=center;
    const {x0,x1,u0,u1}=beaconBand(s);
    assert.ok(x0>=0 && x1<=ARENA.width && x0<x1);
    assert.ok(u0>=0 && u1<=1);
    assert.equal(x0-center,Math.round((u0*2-1)*BEAM_RADIUS));
    assert.equal(x1-center,Math.round((u1*2-1)*BEAM_RADIUS));
    for(let x=0;x<=ARENA.width;x++) assert.equal(x>=x0&&x<=x1,Math.abs(x-center)<=BEAM_RADIUS);
  }
  for(const none of [null,NaN,Infinity,'12',-100,500]) {
    f.beamX=none;
    assert.equal(beaconBand(s),null);
  }
  e.frontierRevealed=true;
  assert.equal(actor().pose.dawn.concealed,false);
  e.frontierRevealed=false;
  assert.equal(dawnPose(s,e,10,true).concealed,false);
  f.rule='rail';
  assert.equal(actor().pose.dawn,null);
  assert.deepEqual(railGates(s),TRACKS);
  s.endless=true;
  assert.equal(railGates(s),null);
});

test('Only an intact bridge cable has two ends. A survivor gets the real pursuit hit count', () => {
  const {s,e,f,actor}=fixture(270);
  f.link={aId:e.id,bId:'escort',at:10,until:16};
  assert.equal(bridgeLink(s),f.link);
  s.trial=true;
  Object.assign(e,{frontierDue:16,frontierWindow:7,frontierPriority:true});
  assert.equal(actor().pose.dawn.cost,1);
  f.link.remainingId=e.id;
  assert.equal(bridgeLink(s),null);
  assert.equal(actor().pose.dawn.pursuing,true);
  assert.equal(actor().pose.dawn.cost,3);
  f.link.remainingId=null;
  for(const [key,value] of [['bId',e.id],['at',13],['until',12],['until',NaN]]) {
    const old=f.link[key];
    f.link[key]=value;
    assert.equal(bridgeLink(s),null);
    f.link[key]=old;
  }
  s.endless=true;
  assert.equal(bridgeLink(s),null);
});

test('Cable geometry runs between the two moving anchors and remains off the road', () => {
  for(const a of [[-156,32,-40],[22,7,-1310],[110,79,-1470]]) {
    const b=[-125,16,-690];
    const rods=[];
    buildCable({segment(...p){rods.push(p);}},a,b,true);
    assert.ok(rods.length>=6 && rods.length<=30);
    assert.deepEqual(rods[0].slice(0,3),a);
    assert.deepEqual(rods.at(-1).slice(4,7),b);
    for(const part of rods) {
      assert.ok(part.every(Number.isFinite));
      assert.ok(part[1]>0 && part[5]>0);
    }
  }
});

test('Removed modules cannot light again; the permanent core is distinct from no pulse', () => {
  const {s,e,f,actor}=fixture(300);
  Object.assign(e,{frontierDue:14,frontierWindow:4,frontierPriority:true});
  for (let m=0;m<8;m++) for(const bit of [0,1,2,4]) {
    f.modules=m;
    f.pulse={id:e.id,at:10,until:14,bit,hits:0};
    const d=actor().pose.dawn;
    assert.equal(d.modules,m);
    assert.equal(d.pulse,bit===0||Boolean(m&bit)?bit:null);
    assert.equal(d.charge,.5);
    assert.equal(d.cost,4);
  }
  f.pulse.id='another';
  assert.equal(actor().pose.dawn.pulse,null);
  f.pulse.id=e.id;
  s.time=14;
  assert.equal(actor().pose.dawn.pulse,null);
  s.time=12;
  e.frontierPriority=false;
  assert.equal(actor().pose.dawn.pulse,null);
  assert.equal(actor().pose.dawn.charge,0);
});
