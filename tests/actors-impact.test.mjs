import test from 'node:test';
import assert from 'node:assert/strict';
import { admitImpact, sampleImpactLayers, visibilityGain } from '../src/render/impact-layer.js';
import { bossExclusion, coversBoss, drawArrivalPlate, drawBattleNotice, labelWidth, placeNumber, reserveHorizon, reserveStreakTile, streakTile } from '../src/render/combat-labels.js';
import { createActorSampler } from '../src/render/actor-motion.js';

const boss={id:'core',kind:'boss_chaos_maker',isBoss:true,x:223,y:75,radius:31,hp:9000,maxHp:10000};
const blast={kind:'explosion',x:223,y:76,radius:50,timer:.25,maxTimer:.26};
const storm={kind:'fire_cyclone',x:210,y:98,radius:78,timer:1.4,maxTimer:1.8};
const projectile={kind:'gun_bullet',id:'player',x:207,y:104,vx:50,vy:-740};

test('Forty-two blasts and ten cyclones do not erase an active boss, threats or the sampled input', () => {
  const enemyShot={...projectile,kind:'boss_bolt',id:'alarm',owner:'enemy'};
  const effects=Array.from({length:42},(_,i)=>({...blast,x:218+i%9,y:77+i%3,id:'hit'+i}));
  const hazards=Array.from({length:10},(_,i)=>({...storm,x:214+i%5,y:85+i,id:'wind'+i}));
  const drone={id:'airframe',kind:'drone',x:90,y:241};
  const mine={id:'ground',kind:'frag_mine',x:239,y:450};
  hazards.push(drone,mine);
  const s={time:118,tick:7090,phase:'playing',enemies:[boss],effects,hazards,
    projectiles:[projectile,enemyShot]};
  const original=JSON.stringify(s);
  const sample=createActorSampler();
  const view=sample(s);
  assert.equal(view.effects.length,1);
  assert.equal(view.effects[0].vfxCount,42);
  assert.equal(view.effects[0].vfxBehind,true);
  assert.ok(view.effects[0].vfxWeight>0 && view.effects[0].vfxWeight<.2);
  assert.equal(view.hazards.filter(Boolean).length,3);
  assert.equal(view.hazards[10],drone);
  assert.equal(view.hazards[11],mine);
  assert.equal(view.effectFocus.id,boss.id);
  assert.equal(view.effectUnderlay,true);
  assert.equal(view.projectiles.length,s.projectiles.length);
  assert.equal(view.projectiles[1],enemyShot);
  assert.equal(JSON.stringify(s),original);
  assert.deepEqual(sample(s).effects,view.effects);
});

test('Different lanes, enemy warnings, major blasts and distinct damage types remain separate', () => {
  const warning={...blast,owner:'enemy'};
  const items=[blast,{...blast,x:32},{...blast,x:314},{...blast,damageType:'poison'},
    {...blast,kind:'mega_explosion'},warning,{...blast,kind:'teleport_portal'}];
  const result=sampleImpactLayers({effects:items},[boss],null,false);
  assert.equal(result.effects.length,items.length);
  assert.equal(result.effects[5],warning);
  assert.equal(result.effects[6],items[6]);
  const single=[blast];
  assert.equal(sampleImpactLayers({effects:single},[],null,false).effects,single);
  assert.equal(sampleImpactLayers({effects:single},[],null,true).effects[0].vfxWeight,.53);
});

test('A fresh matching impact keeps its own centre while the previous expired one disappears', () => {
  const old=Object.freeze({...blast,id:'expired',timer:.01});
  const fresh=Object.freeze({...blast,id:'fresh',x:blast.x+2});
  const view=sampleImpactLayers({effects:Object.freeze([old,fresh])},[boss],null,false);
  assert.equal(view.effects.length,1);
  assert.equal(view.effects[0].id,'fresh');
  assert.equal(view.effects[0].x,fresh.x);
  assert.ok(!Object.hasOwn(fresh,'vfxCount'));
});

test('The nearest active commander takes priority, and a dead boss does not hide or dim a later shot', () => {
  const e={...boss,id:'escort',isBoss:false,frontierPriority:true,frontierDue:14};
  const earlier={...e,id:'first',frontierDue:12};
  const dead={...boss,dead:true};
  const focus=actors=>sampleImpactLayers({},actors,null,false).focus;
  assert.equal(focus([e,boss]),boss);
  assert.equal(focus([dead,e,earlier]),earlier);
  assert.equal(focus([dead]),null);
  assert.equal(visibilityGain(null,223,75),1);
  assert.ok(visibilityGain(boss,223,75)>0 && visibilityGain(boss,223,75)<.2);
  assert.equal(visibilityGain(boss,75,317),1);
  assert.equal(visibilityGain(boss,NaN,20),1);
});

test('The visible impact cache holds one regular and one critical accent, then expires', () => {
  const cues=[];
  assert.ok(admitImpact(cues,50,130,false,3));
  assert.ok(!admitImpact(cues,51,137,false,3.04));
  assert.ok(admitImpact(cues,50,130,true,3.05));
  assert.ok(!admitImpact(cues,49,129,true,3.07));
  assert.ok(admitImpact(cues,116,148,true,3.07));
  assert.ok(admitImpact(cues,51,137,true,3.09));
  for(let i=0;i<300;i++) admitImpact(cues,180,60+i,true,4+i*.12);
  assert.equal(cues.length,48);
});

test('The crest, local charge and combo do not occupy the entry banner', () => {
  const s={time:5,enemies:[boss],combo:{count:734},wave:{bossSpawned:true}};
  const placed=[];
  let pin=[];
  const c={save(){},restore(){},fillRect(x,y){pin.push(y);}};
  const armed={...boss,frontier:'citadel',frontierPriority:true,frontierStacks:3};
  assert.equal(drawArrivalPlate(c,s,armed,181,102,70,45,false,placed),true);
  assert.ok(pin.length>=4 && pin.every(y=>y>=116));
  assert.equal(drawArrivalPlate(c,s,armed,181,218,131,45,false,placed),false);
  assert.ok(placed[0].boss && placed[0].reserved);
  reserveStreakTile(placed,s);
  assert.ok(placed[1].reserved && placed[1].sy>174);
  assert.equal(streakTile({...s,combo:{count:2}}),null);
  assert.equal(streakTile({...s,enemies:[],wave:{}}),null);
  assert.ok(streakTile(s).x>300);
});

test('Citadel wave relays stay attached below small carriers and have priority over overlapping bars', () => {
  for(const relay of [16,18]) {
    const pulse={id:'carrier',relay};
    const e={id:pulse.id,kind:'wasp',layer:'air',hp:80,maxHp:100,x:272,y:1.5,
      frontier:'citadel',frontierPriority:true,frontierStacks:3};
    const state={time:18,systems:{frontier:{pulse}},enemies:[e]};
    const mask=bossExclusion(state);
    assert.ok(coversBoss(mask,210,86,16));
    const cells=[],placed=[];
    const c={save(){},restore(){},fillRect(x,y,w,h){cells.push({x,y,w,h});}};
    const draw=x=>drawArrivalPlate(c,state,e,x,94,82,13,false,placed);
    assert.ok(draw(216));
    assert.equal(cells.filter(a=>a.h===3).length,4);
    assert.ok(cells.every(a=>a.w<=3 || a.y>=128));
    assert.ok(placed[0].reserved && !placed[0].boss);
    e.frontierPriority=false;
    assert.equal(draw(216),false);
    assert.equal(bossExclusion(state),null);
    e.frontierPriority=true;
    state.endless=true;
    assert.equal(draw(216),false);
    assert.equal(bossExclusion(state),null);
  }
});


test('Dense incendiary pools show a representative boundary without consuming enemy or evolved fields', () => {
  const pool={kind:'thermo_fire',x:220,y:77,radius:74,timer:1,maxTimer:2};
  const hazards=Array.from({length:38},(_,i)=>Object.freeze({...pool,x:220+i%4,y:78+i%3,id:'fire'+i}));
  const small={...pool,radius:29,timer:1.98};
  const warning={...pool,owner:'enemy'};
  const mine={kind:'frag_mine',x:222,y:82};
  hazards.push(small,warning,{...pool,evolved:true},{...pool,kind:'fuel_fire'},
    {...pool,x:25},{...pool,y:230},mine);
  Object.freeze(hazards);
  const view=sampleImpactLayers({hazards},[boss],null,false);
  const shown=view.hazards.filter(Boolean);
  assert.equal(shown.length,7);
  assert.equal(view.hazards.length,hazards.length);
  assert.equal(view.hazards[38],null);
  assert.equal(view.hazards[39],warning);
  assert.equal(view.hazards.at(-1),mine);
  assert.equal(shown[0].vfxCount,39);
  assert.equal(shown[0].radius,74);
  assert.ok(shown[0].vfxWeight>0 && shown[0].vfxWeight<shown.at(-2).vfxWeight);
  assert.equal(view.underlay,false);
  assert.equal(hazards.filter(Boolean).length,45);
  assert.ok(!Object.hasOwn(hazards[0],'vfxWeight'));
  const single=[pool];
  assert.equal(sampleImpactLayers({hazards:single},[],null,false).hazards,single);
  assert.equal(sampleImpactLayers({hazards:single},[],null,true).hazards[0].vfxWeight,.62);
});

test('A nearly burned out pool yields to a fresh neighbouring flame', () => {
  const fading=Object.freeze({kind:'fuel_fire',x:110,y:311,radius:60,timer:.03,maxTimer:2});
  const fresh=Object.freeze({...fading,x:107,radius:47,timer:2});
  const view=sampleImpactLayers({hazards:[fading,fresh]},[],null,false);
  assert.equal(view.hazards[0],null);
  assert.equal(view.hazards[1].x,107);
  assert.equal(view.hazards[1].radius,47);
  assert.equal(view.hazards[1].vfxCount,2);
});


test('Far enemies share one protected strip even with many overlapping enrage badges',()=>{
  const marks=[];
  reserveHorizon(marks,NaN,81,102,19);
  reserveHorizon(marks,194,288,310,23);
  assert.equal(marks.length,0);
  for(let i=0;i<40;i++) reserveHorizon(marks,146+i*1.8,82+i%4,101+i,22);
  assert.equal(marks.length,1);
  assert.ok(marks[0].reserved && marks[0].horizon);
  reserveStreakTile(marks,{systems:{frontier:{}},combo:{count:56}});
  const text=labelWidth('ENRAGE!',11.5);
  for(let i=0;i<32;i++) placeNumber(marks,175+i*.3,105,text,11.5,true);
  const shown=marks.filter(p=>!p.reserved);
  assert.equal(shown.length,2);
  assert.ok(shown.every(p=>Math.abs(p.sx-marks[0].sx)>=p.w+marks[0].w));
  assert.equal(labelWidth('超载',12),24);
});

test('Both HUDs use the same low left notice, above the shield and off the gun',()=>{
  const texts=[];
  const noop=()=>{};
  const ctx={save:noop,restore:noop,beginPath:noop,moveTo:noop,lineTo:noop,
    closePath:noop,fill:noop,stroke:noop,fillRect:noop,fillText:(...args)=>texts.push(args)};
  const banner={at:100,duration:1650,priority:2,titleEn:'Fire rate +45%',titleZh:'射速 +45%',
    subEn:'Skill haste +25%',subZh:'技能冷却加速 +25%'};
  for(const lang of ['zh','en']) for(const reduced of [false,true]) {
    drawBattleNotice(ctx,banner,350,reduced,lang);
    assert.equal(texts.at(-2)[0],lang==='zh'?banner.titleZh:banner.titleEn);
    assert.equal(texts.at(-1)[0],lang==='zh'?banner.subZh:banner.subEn);
  }
  assert.ok(texts.every(([,x,y,w])=>x-w*.5>0 && x+w*.5<142 && y>550 && y<600));
  drawBattleNotice(ctx,banner,1751,false,'en');
  drawBattleNotice(ctx,banner,50,false,'zh');
  assert.equal(texts.length,8);
});
