/** Graphic and spoken cues for optional supply runs. The rule follows the
 * world X axis. Project both edges of each winning strip through the same
 * perspective and shake transform as the terrain and pointer input.
 */
import {ARENA} from '../shared.js';
import {getRematchSpec,getRematchStatus,REMATCH_ITEMS} from '../systems/rematch.js';
import {projectPoint} from '../render/camera3d.js';
import {stagePoint} from '../render/viewport.js';

export const supplyColors={ammo:'#ffcf62',tech:'#6fe4ff',repair:'#79f5b1'};
const TAU=Math.PI*2;
const text=(lang,id)=>REMATCH_ITEMS[id]?.title[lang]||'';
export function supplyGains(lang,last) {
  const zh=lang==='zh',effect=last?.effect;
  if(!effect)return zh?'错过补给':'Supply missed';
  const amounts=[];
  if(effect.ammo)amounts.push(zh?'装填 '+effect.ammo:'Reload +'+effect.ammo);
  if(effect.charge)amounts.push((zh?'充能 +':'Charge +')+(effect.charge<.5?'<1':Math.round(effect.charge))+'%');
  if(effect.skills)amounts.push((zh?'冷却 −':'Cooldown −')+(effect.cooldown<.05?'<0.1':effect.cooldown.toFixed(1))+'s');
  if(effect.heal)amounts.push((zh?'修复 +':'Wall +')+effect.heal.toLocaleString('en-US'));
  if(effect.blocks)amounts.push(zh?'抵挡 +1':'Block +1');
  return amounts.join(' · ')||(zh?'已满，收取计数有效':'Full · Pickup counted');
}

// A missed beacon cancels mastery, but does not cancel the first reward.
// Surface the last chance only while the all-three objective is attainable.
export function masteryHint(r,index) {
  const a=r?.active;
  if(!a||a.index===0||a.firstIndex!=null||r.saved!==a.index||
     r.missing.length>r.total-a.index||!r.missing.length)return '';
  const offer=a.offers[index];
  if(!offer.needed)return 'taken';
  return offer.lastChance?'last':'new';
}

export function rematchCue(state,lang,keyboard) {
  const r=getRematchStatus(state);
  if(!r)return null;
  const zh=lang==='zh';
  const {active:a,last,saved}=r;
  const done=(zh?'补给 ':'Supplies ')+saved+'/4';
  if(a) {
    const link=a.firstIndex!=null;
    const sides=a.offers.map(o=>text(lang,o.id));
    const aim=keyboard?(zh?'按住 ← 或 →':'Hold ← or →'):(zh?'按住光带':'Hold a lane');
    const lastCall=a.offers.findIndex((_,i)=>masteryHint(r,i)==='last');
    const lastHint=lastCall<0?'':(zh?'末次':'Last ')+sides[lastCall]+(lastCall?' →':' ←');
    const action=link?(a.firstIndex===0?(zh?'转到右侧 →':'Link right →'):(zh?'← 转到左侧':'← Link left')):
      lastHint?lastHint:
      r.kind==='gate'?(zh?'按住亮起的一侧':'Hold lit side'):
      r.kind==='link'?(zh?'先取一侧，再转向':'Pick, then cross'):
      r.kind==='sweep'&&!keyboard?(zh?'跟随光带':'Follow a lane'):aim;
    const side=link?1-a.firstIndex:a.overdriveIndex;
    const prefix=zh?'左侧'+sides[0]+'，右侧'+sides[1]+'。':'Left '+sides[0]+', right '+sides[1]+'. ';
    const spoken=link?action:prefix+action;
    return {label:done+' · '+a.timeLeft.toFixed(1)+'s',hint:action,
      announcement:spoken+(zh?'。超载收取':' · Overdrive takes ')+sides[link?a.firstIndex:side],
      tone:'supply',ratio:a.timeLeft/a.duration};
  }
  if(last&&state.time-last.at<2.4*(state.speed||1)) {
    const taken=last.result==='taken';
    return {label:taken?'✓ '+text(lang,last.id)+' · '+saved+'/4':done,
      hint:supplyGains(lang,last),tone:taken?'success':'info',ratio:saved/4};
  }
  if(r.nextWave==null)return null;
  const until=r.nextWave-state.wave.current;
  if(until>1&&state.time>4)return null;
  return {label:done+(zh?' · 第 '+r.nextWave+' 波':' · W'+r.nextWave),
    hint:getRematchSpec(r.stage).hint[lang],ratio:saved/4,tone:'info'};
}

export function beaconPoint(x,y,transform) {
  const p=projectPoint(x,y);
  return transform?stagePoint(p.sx,p.sy,transform):p;
}

function poly(c,points,color,stroke=null) {
  c.beginPath();
  for(let i=0;i<points.length;i+=2) i?c.lineTo(points[i],points[i+1]):c.moveTo(points[i],points[i+1]);
  c.closePath();
  c.fillStyle=color;
  c.fill();
  if(stroke) {c.strokeStyle=stroke;c.stroke();}
}

function crate(c,id,color) {
  c.lineWidth=1.4;
  poly(c,[-16,-8,-10,-14,10,-14,16,-8,16,9,12,13,-12,13,-16,9],'#0a141d','#051117');
  poly(c,[-14,-8,-9,-12,9,-12,14,-8],color);
  c.fillStyle='#294052';c.fillRect(-13,-6,26,15);
  c.fillStyle='#13212b';c.fillRect(-9,-5,18,14);
  c.fillStyle=color;c.fillRect(-15,-4,3,11);c.fillRect(12,-4,3,11);
  c.fillRect(-12,10,5,2);c.fillRect(7,10,5,2);
  if(id==='ammo') {
    for(let i=-5;i<=5;i+=5) {
      poly(c,[i-1.7,-2,i,-5,i+1.7,-2,i+1.7,5,i-1.7,5],color);
      c.fillStyle='#fff6cc';c.fillRect(i-2,6,4,1.4);
    }
  } else if(id==='repair') {
    c.fillRect(-2.3,-5,4.6,13);c.fillRect(-6.5,-.8,13,4.6);
  } else poly(c,[-1,-6,6,-6,1,0,6,0,-4,9,-1,3,-6,3],color);
}

function lane(c,o,at,tf,color,ready) {
  const half=o.radius, left=o.x-half, right=o.x+half;
  const tl=beaconPoint(left,20,tf),tr=beaconPoint(right,20,tf);
  const bl=beaconPoint(left,468,tf),br=beaconPoint(right,468,tf);
  c.lineWidth=1.3;
  poly(c,[tl.sx,tl.sy,tr.sx,tr.sy,br.sx,br.sy,bl.sx,bl.sy],
    color+(ready?'20':'09'),color+(ready?'99':'55'));
  if(!ready)return;
  c.strokeStyle=color+'bd';
  c.lineWidth=2;
  c.beginPath();
  for(let y=0;y<4;y++) {
    const d=80+(y*100+(at*65)%100);
    for(const x of [left,right]) {
      const p=beaconPoint(x,d,tf),q=beaconPoint(x,d+22,tf);
      c.moveTo(p.sx,p.sy);c.lineTo(q.sx,q.sy);
    }
  }
  c.stroke();
}

// Push only the captions apart when perspective brings the two lanes
// close together. The box center and the actual hit area remain aligned.
export function captionX(offers,index,tf) {
  const left=beaconPoint(offers[0].x,360,tf).sx;
  const right=beaconPoint(offers[1].x,360,tf).sx;
  const offset=Math.max(0,(68-(right-left))*.5);
  return index===0?Math.max(36,left-offset):Math.min(324,right+offset);
}

function beacon(c,o,index,r,tf,lang) {
  const a=r.active;
  const source=beaconPoint(o.x,o.y,tf);
  const anchor=beaconPoint(o.x,360,tf);
  const x=Math.max(42,Math.min(318,anchor.sx));
  const y=anchor.sy;
  const chosen=a.firstIndex===index;
  const color=o.ready||chosen?supplyColors[o.id]:'#9ca9b3';
  const target=a.overdriveIndex===index;
  if(r.kind==='tag') {
    c.lineWidth=1.5;
    c.strokeStyle=color;
    c.beginPath();c.moveTo(x,y);c.lineTo(source.sx,source.sy);c.stroke();
    c.beginPath();c.arc(source.sx,source.sy,11,0,TAU);c.stroke();
  }
  c.save();
  c.translate(x,y);
  c.fillStyle='#020910d9';
  c.beginPath();c.arc(0,0,24,0,TAU);c.fill();
  c.strokeStyle=o.ready||chosen?color:'#6c737e';c.lineWidth=1.6;
  c.beginPath();c.arc(0,0,21,0,TAU);c.stroke();
  if(o.progress>0||chosen) {
    c.lineWidth=4.5;c.strokeStyle='#faffff';
    c.beginPath();c.arc(0,0,21,-Math.PI/2,-Math.PI/2+(chosen?1:o.progress)*TAU);c.stroke();
  }
  if(!o.ready&&!chosen)c.globalAlpha=.62;
  crate(c,o.id,color);
  c.globalAlpha=1;
  const label=chosen?(lang==='zh'?'已选':'Set'):a.firstIndex!=null?(lang==='zh'?'接力':'Link'):text(lang,o.id);
  c.translate(captionX(a.offers,index,tf)-x,0);
  const hint=masteryHint(r,index);
  if(hint||!o.ready&&!chosen) {
    const last=hint==='last';
    const flag=last?'#ffd678':!o.ready?'#b5bdc5':hint==='new'?color:'#afc6d3';
    const tag=!o.ready?(lang==='zh'?'等待':'Wait'):last?(lang==='zh'?'末次':'LAST'):
      hint==='new'?(lang==='zh'?'还缺':'Need'):'✓';
    const w=tag==='✓'?11:21;
    poly(c,[-w,-44,w,-44,w,-31,w-4,-27,-w,-27],last&&o.ready?flag:'#08131df8',flag);
    c.font='bold 11px system-ui, sans-serif';c.textAlign='center';c.textBaseline='middle';
    c.fillStyle=last&&o.ready?'#172532':flag;
    c.fillText(tag,0,-35,w*2-5);
  }
  const size=target?66:56;
  poly(c,[-size/2,25,size/2,25,size/2,42,size/2-4,46,-size/2,46],'#07131ef4',color);
  c.font='bold 13px system-ui, sans-serif';c.textAlign='center';c.textBaseline='middle';
  c.fillStyle=color;
  c.fillText(label,target?5:0,36,size-14);
  if(target) {
    c.translate(-24,35);
    poly(c,[-1,-6,5,-6,1,-1,5,-1,-4,7,-1,2,-5,2],'#ffd664');
  }
  c.restore();
}

export function createSupplySignals(doc,frame,field) {
  let surface=null,c=null;
  function paint(s,lang,reduced) {
    const active=s?.systems?.rematch?.active;
    if(!active||s.paused||s.hiddenPaused||s.phase!=='playing'||s.eliteRoulette||s.endless) {
      if(surface&&!surface.hidden)surface.hidden=true;
      return;
    }
    const r=getRematchStatus(s);
    if(!r?.active)return;
    if(!surface) {
      surface=doc.createElement('canvas');
      surface.className='ff-supply-signals';
      surface.setAttribute('data-testid','supply-signals');
      surface.setAttribute('aria-hidden','true');
      surface.width=ARENA.width*1.5;
      surface.height=ARENA.height*1.5;
      frame.append(surface);
      c=surface.getContext('2d');
      c?.setTransform(1.5,0,0,1.5,0,0);
    }
    if(!c)return;
    if(surface.hidden)surface.hidden=false;
    const tf=field.__ffCameraTransform;
    c.clearRect(0,0,ARENA.width,ARENA.height);
    for(const offer of r.active.offers)lane(c,offer,reduced?0:s.time,tf,supplyColors[offer.id],offer.ready);
    r.active.offers.forEach((offer,i)=>beacon(c,offer,i,r,tf,lang));
  }
  return {paint};
}
