// The mine travels through a real catch interval. Use that exact interval
// for the net posts, success indication, steering cue and visual discharge.
import { clamp,STEP } from '../shared.js';
import {
  GATE_XS, GATE_Y, GATE_RADIUS, readSluice, readSluiceSplash,
} from '../data/frontier-restart-signals.js';
import { value, pointAt, onStreet, elapsed, electricLink } from './mission-points.js';

const MINT=0x4bffc6,BLUE=0x60e6ff,AMBER=0xffb74e,RED=0xff6740;
const validSide=n=>n===1 || n===-1;

export function surgeWarning(state) {
  const v=readSluice(state);
  if(!v || !validSide(v.side)) return null;
  const warning=v.reversing>0 ? clamp(1-v.reversing/1.8,0,1) : 0;
  return {warning,side:v.side,surge:!!v.surge,flow:clamp(value(v.flow),-1,1)};
}

function current(view,alpha,now,reduced) {
  if (!view || !validSide(view.side) || !Number.isFinite(view.remaining)) return null;
  const m=view.mine;
  const at=pointAt(m,alpha);
  if (!at || !Number.isFinite(m.at) || m.at>now+STEP || !Number.isFinite(m.until) || m.until<=now) return null;
  const side=view.side;
  const aligned=Math.abs(at.x-view.gateX)<=view.radius;
  const locked=m.locked===true;
  const input=validSide(view.input)?view.input:0;
  const flow=clamp(value(view.flow),-1,1);
  const surge=!!view.surge;
  const warning=view.reversing>0 && view.reversing<1.8;
  const urgent=!aligned && view.remaining<=1.8;
  const hue=locked?BLUE:surge||urgent?RED:warning||!aligned?AMBER:MINT;
  const phase=(now-value(m.at,now))*6;
  const bob=reduced ? 0 : Math.sin(phase)*1.25;
  return {...at,key:'buoy',near:true,z:11.45+bob,turn:flow*.39,visible:1,shade:13.2,
    hue,side,aligned,flow,input,surge,warning,locked,urgent,reduced,bob,
    wake:reduced?0:(phase/7)%1};
}

export function sampleSluice(state,alpha,now,reduced) {
  const view=readSluice(state);
  const mine=current(view,alpha,now,reduced);
  const event=mine?null:readSluiceSplash(state);
  const age=elapsed(event,now);
  const splash=age!==null && onStreet(event) && validSide(event.side)
    ? {x:event.x,y:event.y,z:9,age,ok:!!event.ok,side:event.side} : null;
  if (!mine && !splash) return null;
  const side=(mine||splash).side;
  const links=[],props=[];
  const selected=GATE_XS[Number(side>0)];
  const aligned=!!mine?.aligned || !!splash?.ok;
  for(const x of GATE_XS) {
    const open=x===selected;
    const hue=open?(splash && !splash.ok ? RED : mine?.locked ? BLUE : MINT):0x78879d;
    props.push({key:'net',fixed:true,x,y:GATE_Y,z:0,visible:1,radius:GATE_RADIUS,
      hue,open,aligned:open && aligned,side,turn:0});
  }
  if (mine) {
    props.push(mine);
    // Soft upstream edges stop at the physical posts. They never imply a
    // predicted trajectory or encode an extra collision check.
    for(const side of [-1,1]) {
      const x=selected+side*GATE_RADIUS;
      links.push({x0:x,y0:GATE_Y-51,z0:.8,x1:x,y1:GATE_Y-4,z1:.8,
        width:5.71,hue:mine.locked?BLUE:MINT,gain:.33,current:true});
    }
  }
  if (splash?.ok && Array.isArray(event.points)) {
    for(let i=0;i<Math.min(6,event.points.length);i++) {
      electricLink(links,splash,event.points[i],i,age,reduced);
    }
  }
  return {kind:'sluice',side,mine,splash,props,links};
}
