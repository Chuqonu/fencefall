// Last two districts. Selection, flash and movement are read only. The
// overlays consume the same coordinates as aiming, including a backwards
// orbit on attached wagons and a magnet whose operator has fallen.
import { clamp } from '../shared.js';
import { readSalvage,readFortress,SCRAP_RANGE,SCRAP_BLAST } from '../data/frontier-restart-signals.js';
import { pointAt,elapsed,onStreet,value } from './mission-points.js';

const GOLD=0xffc951, MINT=0x6bffd4, RED=0xff704a, ICE=0x84d9ff;
const fraction=x=>clamp(value(x),0,1);
const steel=(key,pos,z,hue,turn=0)=>({key,x:pos.x,y:pos.y,z,hue,turn,visible:1,near:true});
const cable=(a,b,hue,width=3.11,gain=.68)=>({
  x0:a.x,y0:a.y,z0:a.z,x1:b.x,y1:b.y,z1:b.z,width,hue,gain,spark:true,
});

// Join real neighbours with the shortest nonredundant edges. A complete
// five-piece chain needs at most four strokes. Membership uses the live
// physics sample, while each endpoint moves on the interpolated sample.
function chains(current,chips,links) {
  const n=current.length;
  const set=[],sizes=[],edges=[],wires=[];
  let held=-1;
  for(let i=0;i<n;i++) {
    set.push(i);sizes.push(1);
    if(chips[i].hold>0) held=i;
    for(let j=0;j<i;j++) {
      const dx=current[i].x-current[j].x,dy=current[i].y-current[j].y;
      const d=dx*dx+dy*dy;
      if(d<=SCRAP_RANGE*SCRAP_RANGE)edges.push({i,j,d});
    }
  }
  edges.sort((a,b)=>a.d-b.d);
  for(const {i,j} of edges) {
    if(set[i]===set[j])continue;
    const first=Math.min(set[i],set[j]),second=Math.max(set[i],set[j]);
    for(let k=0;k<n;k++)if(set[k]===second)set[k]=first;
    sizes[first]+=sizes[second];sizes[second]=0;
    wires.push([i,j]);
  }
  const chosen=held<0?sizes.indexOf(Math.max(...sizes)):set[held];
  for(let i=0;i<n;i++) {
    const p=chips[i];
    p.count=sizes[set[i]];
    p.focused=set[i]===chosen;
    p.linked=p.count>1;
    p.hue=p.linked?(p.focused?MINT:ICE):GOLD;
    if(held>=0 && p.focused)p.hue=0xffeb8b;
  }
  for(const [i,j] of wires) {
    const a=chips[i],b=chips[j];
    const l=cable(a,b,a.hue,a.focused?4.21:2.73,a.focused?.92:.61);
    l.chain=true;
    links.push(l);
  }
}

export function sampleSalvage(state,actors,alpha,now,reduced) {
  const v=readSalvage({...state,enemies:actors});
  if (!v) return null;
  const chips=[],current=[],links=[],props=[];
  const items=Array.isArray(v.scraps)?v.scraps:[];
  const m=v.magnet,center=pointAt(m,alpha);
  const magnet=center && m.until>now && Number.isFinite(m.until)
    ? {...steel('coil',center,13.2,m.reversing?RED:ICE),charge:fraction(m.charge),reverse:!!m.reversing,
      warned:m.reverseAt>now&&m.reverseAt-now<.93,urgent:m.until-now<1.33,
      phase:reduced?0:(now-value(m.at,now))*3.16,shade:14.73} : null;
  if (magnet) {
    if(onStreet(v.carrier)) {
      const from={x:v.carrier.x,y:v.carrier.y,z:m.boss?37:19};
      links.push(cable(from,magnet,magnet.hue,3.51,.61));
    }
    props.push(magnet);
  }
  for(let i=0;i<Math.min(items.length,5);i++) {
    const p=items[i],q=pointAt(p,alpha);
    if(!q)continue;
    current.push(p);
    const twist=reduced?0:Math.sin(value(p.wave)*2)*.52;
    const chip={...steel('scrap',q,4.74,GOLD,twist),hold:fraction(p.hold),shade:9.64};
    chips.push(chip);props.push(chip);
  }
  if(chips.length)chains(current,chips,links);
  const age=elapsed(v.flash,now);
  const flash=age!==null && Array.isArray(v.flash.points)
    ? {points:v.flash.points.slice(0,5).filter(onStreet),age,hit:!!v.flash.detonated,
       radius:clamp(value(v.flash.radius,SCRAP_BLAST),1,128)} : null;
  return props.length || flash ? {kind:'salvage',chips,links,props,magnet,flash,reduced} : null;
}

const weapon=k=>k==='ram'||k==='gun';
const tone=role=>role==='gun'?0xffbc78:0xf4f6ff;

export function sampleTrain(state,actors,now,reduced) {
  const t=state?.systems?.frontier?.train;
  if (t && (!Array.isArray(t.wings) || t.wings.length>2 || t.wings.some(w=>!w))) return null;
  const v=readFortress({...state,enemies:actors});
  if (!v)return null;
  const links=[],props=[],switches=[],pins=[];
  for(const s of v.switches) {
    if(!onStreet(s) || !weapon(s.role))continue;
    const point={...steel('switch',s,0,s.selected?MINT:tone(s.role)),near:false,role:s.role,
      hold:fraction(s.hold),selected:!!s.selected,shade:18.61};
    switches.push(point);
    props.push(point);
  }
  for(const item of v.links.slice(0,2)) {
    if (!onStreet(item)||!weapon(item.role)||!onStreet(v.engine)||!onStreet(v[item.role])) continue;
    const driver=v.engine,car=v[item.role];
    const active=!!item.active;
    const winding=active && t.until>now && t.until>t.at ? fraction((now-t.at)/(t.until-t.at)) : 0;
    const hold=fraction(item.hold);
    const hue=hold>0?MINT:active?RED:GOLD;
    const point={...steel('coupler',item,7.4,hue),role:item.role,active,hold,
      progress:fraction(item.progress),winding};
    const cableTint=hold>0?MINT:active?RED:0xffb74a;
    const front={x:driver.x,y:driver.y,z:driver.isBoss?17:9};
    const rear={x:car.x,y:car.y,z:8};
    const l=cable(front,rear,cableTint,active?5.11:3.76,.71);
    l.chain=true;
    links.push(l);
    pins.push(point);
    props.push(point);
  }
  const event=v.flash;
  const age=elapsed(event,now);
  const flash=age!==null && onStreet(event) && weapon(event.role)
    ? {x:event.x,y:event.y,role:event.role,freed:!!event.stopped,manual:!!event.manual,age} : null;
  return props.length || flash ? {kind:'fortress',switched:switches,pins,links,props,flash,reduced}:null;
}
