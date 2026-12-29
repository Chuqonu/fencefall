// The falling package owns both its current location and its landing point.
// Supply, takeover, guiding and the final lock can change independently.
import { clamp, STEP } from '../shared.js';
import { readAirlift } from '../data/frontier-restart-signals.js';
import { elapsed,onStreet,pointAt,value } from './mission-points.js';

const ORANGE=0xff6440;
const BLUE=0x69bfff;
const CYAN=0x51f6f0;
const color=p=>p.armed?(p.guided?CYAN:BLUE):ORANGE;
const smooth=t=>t*t*(3-2*t);

function sampleCargo(view,alpha,now,reduced) {
  const p=view.pod;
  const pos=pointAt(p,alpha,8);
  if (!pos || p.at>now+STEP || !['lift','drop'].includes(p.phase)) return null;
  const lift=p.phase==='lift';
  const t=elapsed(p,Math.max(now,p.at));
  if (t===null || (lift && (!view.carrier || !onStreet(view.carrier)))) return null;
  const queen=!!p.queen;
  const armed=!!p.armed, guided=armed&&!!p.guided, locked=!lift&&view.landingLocked;
  const capture=lift?clamp(value(p.charge)/Math.max(1,value(p.need,1)),0,1):view.captureRatio;
  const ratio=armed?view.guideRatio:capture;
  const age=lift?0:t;
  const height=queen?17.62:14.22;
  // The crate drops to the street. Only its visual height changes. Its
  // projected centre stays inside the 56-unit takeover radius when tapped.
  const z=7.41+(height-7.41)*(1-age);
  const canopy=lift?0:smooth(Math.min(1,t/.135,(1-t)/.127));
  const side=p.side===1?1:-1;
  const drift=lift?side*.11:Math.sin(t*7.82)*.21;
  const turn=reduced?0:drift;
  const hue=color(p);
  return {...pos,key:'cargo',near:true,z,turn,visible:1,hue,side,lift,queen,
    shade:lift?0:12.31,locked,armed,guided,age,canopy,ratio:clamp(value(ratio),0,1)};
}

export function flightBay(state,e) {
  const f=state?.systems?.frontier;
  if (!f || f.rule!=='airlift' || state.endless) return null;
  const p=f.pod;
  const carrying=p?.phase==='lift' && p.carrierId===e.id;
  const released=p?.phase==='drop' && p.carrierId===e.id;
  const side=(carrying||released)?p.side===1?1:-1:0;
  const open=carrying?clamp(value(p.charge)/Math.max(1,value(p.need,1)),0,1)
    :released?clamp(1-(value(state.time)-value(p.at))/.77,0,1):0;
  return {carrying,released,open,side,hue:side?color(p):0xffcb56};
}

export function sampleAirlift(state,actors,alpha,now,reduced) {
  const view=readAirlift({...state,enemies:actors});
  if(!view) return null;
  const pod=view.pod?sampleCargo(view,alpha,now,reduced):null;
  const b=view.burst;
  const age=elapsed(b,now);
  const burst=age!==null&&onStreet(b)&&b.radius>0&&Number.isFinite(b.radius)
    ? {x:b.x,y:b.y,hue:color(b),age,armed:!!b.armed,radius:clamp(b.radius,1,160),hits:value(b.hits)} : null;
  if (!pod && !burst) return null;
  const p=view.pod;
  const pad=pod && !pod.lift && p.blastRadius>0 && Number.isFinite(p.blastRadius)
    && onStreet({x:p.targetX,y:p.targetY})
    ? {x:p.targetX,y:p.targetY,hue:pod.hue,radius:clamp(p.blastRadius,1,160),
       armed:pod.armed,guided:pod.guided,locked:pod.locked,age:pod.age} : null;
  const links=[];
  if (pod?.lift) {
    const e=view.carrier;
    links.push({x0:e.x+pod.side*(pod.queen?15:4),y0:e.y+8,z0:pod.queen?45:32,
      x1:pod.x,y1:pod.y,z1:pod.z+7,hue:pod.hue,width:2.42,gain:.79,spark:true});
  }
  return {kind:'airlift',pod,pad,burst,links,props:pod?[pod]:[],reduced};
}
