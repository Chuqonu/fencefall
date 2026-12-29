import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile,startRun,setManualAim} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {setGemTarget} from '../src/systems/gem-goal.js';
import {getRematchStatus,updateRematch} from '../src/systems/rematch.js';
import {updateDrafts,claimEliteRoulette,draftXpCost} from '../src/systems/drafts.js';
import {unprojectScreen} from '../src/render/camera3d.js';
import {unstagePoint} from '../src/render/viewport.js';
import {createLaneKeys} from '../src/ui/lane-aim.js';
import {beaconPoint,captionX,masteryHint,rematchCue,supplyGains} from '../src/ui/rematch-field.js';
import {missionSummary,findMissionReward} from '../src/ui/rematch.js';

function profile(highest=200) {
  const p=createProfile('zh',{nowMs:1700000000000});
  p.campaign.highestCleared=highest;
  for(let n=10;n<=highest;n+=10)p.campaign.stars['stage_'+n]=3;
  return p;
}

function ticks(s,n=1) {
  while(n-->0){s.tick++;s.time+=STEP;updateRematch(s);}
}

function signal(stage) {
  const s=startRun({stage,seed:112,profile:profile(),rematch:true});
  s.wave.current=3;
  ticks(s);
  return s;
}

test('supply board counts only earned routes and highlights a new first reward before a retry',()=>{
  assert.deepEqual(missionSummary(profile(9)),{open:0,claimed:0,mastered:0,next:undefined});
  const p=profile(49);
  delete p.campaign.stars.stage_30;
  p.campaign.rematches={10:1,20:3};
  assert.deepEqual(missionSummary(p),{open:3,claimed:2,mastered:1,next:40});
  assert.equal(findMissionReward(p,'gun_volley','epic'),null);
  assert.equal(findMissionReward(p,'opening_draft','mythic').stage,40);
  p.campaign.rematches[40]=3;
  assert.equal(missionSummary(p).next,10);
  assert.equal(findMissionReward(p,'opening_draft','mythic'),null);
  p.campaign.firstCleared[30]=true;
  assert.equal(missionSummary(p).next,30);
});

test('a compatible pin can direct an unclaimed choice, without silently accepting a lower grade',()=>{
  const p=profile(50);
  const id='gun_volley';
  assert.equal(findMissionReward(p,id,'supreme'),null);
  const plan=findMissionReward(p,id,'mythic');
  assert.ok(plan.needsPin&&plan.tracked&&plan.stage===50);
  assert.ok(setGemTarget(p,{affixId:id,minRarity:'mythic'}).ok);
  const next=findMissionReward(p,id,'mythic');
  assert.equal(next.reward.affixId,id);
  assert.ok(next.reward.matched&&!next.needsPin);
  p.campaign.rematches={50:1};
  assert.equal(findMissionReward(p,id,'mythic'),null);
});

test('pointer input unprojects the drawn center through all lenses, including shake',()=>{
  for(const zoomScale of [.84,1,1.18])for(const shakeX of [-8,0,9]) {
    const tf={zoomScale,shakeX,shakeY:-3,pivotX:180,pivotY:240};
    for(const y of [20,85,185,360,468])for(const x of [42,84,136,224,276,318]) {
      const b=beaconPoint(x,y,tf);
      const p=unstagePoint(b.sx,b.sy,tf);
      const world=unprojectScreen(p.sx,p.sy);
      assert.ok(Math.abs(world.wx-x)<.000001&&Math.abs(world.wy-y)<.000001);
    }
    for(const offers of [[{x:136},{x:224}],[{x:140},{x:220}],[{x:28},{x:332}]]) {
      const left=captionX(offers,0,tf),right=captionX(offers,1,tf);
      assert.ok(left>=36&&right<=324);
      assert.ok(right-left>=65,'adjacent supply labels must not overlap');
    }
  }
});

test('a keyboard relay requires a second input, and a held key cannot leak into another signal',()=>{
  const s=signal(180);
  const api={getState:()=>s,act(action,{active,x,y}){
    assert.equal(action,'manualAim');
    setManualAim(s,active,x,y);
  }};
  const keys=createLaneKeys(api);
  assert.equal(keys.press('ArrowUp',s),false);
  s.paused=true;
  assert.equal(keys.press('ArrowRight',s),false);
  s.paused=false;
  assert.ok(keys.press('ArrowLeft',s));
  ticks(s,32);
  assert.equal(getRematchStatus(s).active.firstIndex,0);
  assert.match(rematchCue(s,'en',true).hint,/right/);
  assert.match(rematchCue(s,'zh',false).hint,/右/);
  assert.ok(keys.press('ArrowRight',s));
  keys.release('ArrowLeft');
  assert.ok(s.manualAim.active);
  ticks(s,28);
  keys.update(s);
  assert.ok(!s.manualAim.active);
  assert.equal(getRematchStatus(s).saved,1);
  assert.equal(rematchCue(s,'en',true).tone,'success');
  assert.equal(keys.press('ArrowLeft',s),false);
  s.wave.current=8;
  ticks(s);
  assert.ok(!s.manualAim.active);
  keys.press('ArrowRight',s);
  keys.release();
  setManualAim(s,true,20,200);
  keys.release('ArrowRight');
  assert.equal(s.manualAim.x,20);
  assert.ok(s.manualAim.active);
});

test('supply UI describes a live signal, real gains and missed drops without inventing benefits',()=>{
  for(const stage of [10,50,90,130,170]) {
    const s=signal(stage);
    for(const lang of ['zh','en']){
      const cue=rematchCue(s,lang,true);
      assert.ok(cue.announcement&&cue.label.includes('0/4')&&cue.hint);
      assert.equal(cue.ratio,1);
    }
    ticks(s,437);
    assert.equal(rematchCue(s,'en',true).hint,'Supply missed');
    s.endless=true;
    assert.equal(rematchCue(s,'zh'),null);
  }
  assert.match(supplyGains('zh',{effect:{}}),/已满/);
  assert.match(supplyGains('en',{effect:{charge:.15}}),/<1%/);
  assert.match(supplyGains('en',{effect:{skills:1,cooldown:.027}}),/<0.1s/);
  assert.match(supplyGains('zh',{effect:{heal:1200,blocks:1}}),/1,200.*抵挡/);
});

test('the active pickup protects a hold, then the elite crate and XP choices open in order',()=>{
  const s=signal(10);
  s.xp=draftXpCost(s.level);
  s.pendingRoulettes=[{wave:3,rolls:1,id:'elite-test'}];
  const xp=s.xp;
  assert.equal(updateDrafts(s).reason,'pacing_deferred');
  assert.equal(s.pendingRoulettes.length,1);
  assert.equal(s.xp,xp);
  setManualAim(s,true,84,200);
  ticks(s,40);
  assert.equal(getRematchStatus(s).saved,1);
  assert.ok(updateDrafts(s).ok);
  assert.equal(s.eliteRoulette.id,'elite-test');
  assert.equal(s.xp,xp);
  assert.ok(claimEliteRoulette(s).ok);
  ticks(s,185);
  assert.ok(updateDrafts(s).ok);
  assert.equal(s.phase,'draft');
  assert.equal(s.pendingRoulettes.length,0);
  assert.ok(s.xp<xp);
});

test('the last-chance cue points at the uncollected type and disappears if mastery is no longer possible',()=>{
  const s=signal(30);
  for(const nextWave of [8,13,18]) {
    setManualAim(s,true,84,180);
    ticks(s,38);
    setManualAim(s,false);
    s.wave.current=nextWave;
    ticks(s);
  }
  const view=getRematchStatus(s);
  assert.equal(view.pattern,2);
  assert.deepEqual(view.missing,['repair']);
  assert.equal(masteryHint(view,0),'taken');
  assert.equal(masteryHint(view,1),'last');
  assert.match(rematchCue(s,'zh',false).hint,/工程.*→/);
  assert.match(rematchCue(s,'en',false).hint,/Repair.*→/);
  assert.equal(masteryHint({...view,saved:2},1),'');
  assert.equal(masteryHint({...view,active:{...view.active,firstIndex:0}},1),'');
  setManualAim(s,true,276,180);
  ticks(s,36);
  assert.ok(getRematchStatus(s).perfect);
});

test('keyboard users can follow moving supplies but release immediately on pause, and never lock on to enemies',()=>{
  let s=signal(90);
  let calls=0;
  const keys=createLaneKeys({getState:()=>s,act(action,{active,x,y}){
    ++calls;
    assert.equal(action,'manualAim');setManualAim(s,active,x,y);
  }});
  keys.press('ArrowLeft',s);
  ticks(s,15);keys.update(s);
  assert.ok(s.manualAim.x>108);
  const n=calls;
  keys.update(s);
  assert.equal(calls,n);
  s.paused=true;
  keys.update(s);
  assert.ok(!s.manualAim.active);
  s.paused=false;
  keys.press('ArrowRight',s);
  for(let i=0;i<5;i++){ticks(s,10);keys.update(s);}
  assert.ok(!s.manualAim.active&&getRematchStatus(s).saved===1);
  s=signal(140);
  keys.press('ArrowRight',s);
  const aimed={...s.manualAim};
  s.systems.rematch.active.tags[1].x+=30;
  keys.update(s);
  assert.deepEqual(s.manualAim,aimed);
});
