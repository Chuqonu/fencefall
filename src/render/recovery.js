// Mission objects are sampled for display only. They never enter the enemy
// pool, aim assist, hit events, saves or the combat random stream.
import { sampleSalvage,sampleTrain } from './yard-state.js';
import { sampleAirlift } from './airlift-state.js';
import { sampleSluice } from './sluice-state.js';
import { samplePrism } from './prism-state.js';
import { ARENA, STEP, clamp } from '../shared.js';
import {
  readRescue, RESCUE_START_Y, RESCUE_EXIT_Y, RESCUE_FLASH, RESCUE_REPAIR,
} from '../data/frontier-restart-signals.js';

const finite=(x,fallback=0)=>Number.isFinite(x)?x:fallback;
const road=RESCUE_START_Y-RESCUE_EXIT_Y;
const blend=(a,b,t)=>a+(b-a)*t;

// Derivative of the dispatcher's cubic lane interpolation. Use this even
// when stationary, so the axle stays turned under a hook or during pause.
export function truckDirection(t,y) {
  const u=clamp((RESCUE_START_Y-y)/road,0,1);
  return clamp((finite(t.to,t.x)-finite(t.from,t.x))*6*u*(1-u)/road,-1.2,1.2);
}

export function sampleTruck(t,alpha,now,reduced) {
  if (!t?.ally || !Number.isFinite(t.x) || !Number.isFinite(t.y)
      || t.x<0 || t.x>ARENA.width || t.y<0 || t.y>ARENA.fenceY
      || !['moving','blocked','safe','lost'].includes(t.status)) return null;
  const prevX=finite(t.prevX,t.x),prevY=finite(t.prevY,t.y);
  const d=Math.max(0,finite(t.strideDistance));
  const prev=finite(t.prevStrideDistance,d);
  const distance=d-prev;
  const a=Math.hypot(prevX-t.x,prevY-t.y)<=2 && distance>=0 && distance<=2
    ? clamp(finite(alpha,1),0,1) : 1;
  const x=blend(prevX,t.x,a),y=blend(prevY,t.y,a);
  const stride=blend(prev,d,a);
  const turn=truckDirection(t,y);
  const maxHp=clamp(Math.floor(finite(t.maxHp,1)),1,8);
  const hp=clamp(Math.ceil(finite(t.hp)),0,maxHp);
  const lost=t.status==='lost';
  const safe=t.status==='safe';
  const finished=lost||safe;
  const visible=finished?clamp((finite(t.expireAt)-now)/.43,0,1):1;
  if (visible<.001) return null;
  const hit=clamp(finite(t.flashTimer)/RESCUE_FLASH,0,1);
  const repair=clamp(finite(t.repairTimer)/RESCUE_REPAIR,0,1);
  const guarded=!finished && finite(t.guardUntil)>now;
  const tire=reduced?0:stride*3/4.15;
  const bounce=reduced || lost ? 0 : .32*Math.sin(tire*1.38)+hit*.73;
  const blink=reduced?.75:.5+.5*Math.sin(stride*.68+.7);
  const lamp=lost ? 0xe35d3b : hit>.18 ? 0xff8f43 : guarded ? 0x7cebff : 0x46ffbe;
  return {x,y,stride,tire,turn,visible,hp,maxHp,bounce,blink,lamp,hit,repair,
    lost,safe,guarded,blocked:t.status==='blocked',reduced};
}

export function sampleMission(state,actors,alpha,reduced) {
  const f=state?.systems?.frontier;
  if (!f || state.endless) return null;
  const now=finite(state.time)-(1-clamp(finite(alpha,1),0,1))*STEP;
  if (f.rule==='salvage') return sampleSalvage(state,actors,alpha,now,reduced);
  if (f.rule==='fortress') return sampleTrain(state,actors,now,reduced);
  if (f.rule==='airlift') return sampleAirlift(state,actors,alpha,now,reduced);
  if (f.rule==='sluice') return sampleSluice(state,alpha,now,reduced);
  if (f.rule==='refraction') return samplePrism(state,actors,now,reduced);
  if (f.rule==='rescue') {
    const view=readRescue({...state,enemies:actors});
    if (!view) return null;
    const truck=sampleTruck(view.truck,alpha,now,reduced);
    if (!truck) return null;
    const hooked=truck.blocked && view.hook?.until>now && !view.target?.burrowed;
    const hazard=!hooked && !truck.safe && !truck.lost && !view.hazard?.burrowed ? view.hazard : null;
    // A nearly vertical tow chain lies exactly on the gun sight. Bend it
    // towards the lane centre so the laser does not erase the last links.
    const bow=hooked?(truck.x<180?1:-1)*Math.min(24,Math.abs(truck.y-view.target.y)*.16):0;
    return {kind:f.rule,truck,hazard,target:hooked?view.target:null,bow,
      urgent:hooked && view.hook.until-now<1.35};
  }
  return null;
}

export function rescuePose(state,e,now,approaching) {
  if (approaching || state?.endless || e?.id==null) return null;
  const f=state?.systems?.frontier;
  if (f?.rule!=='rescue') return null;
  const h=f.hook;
  if (e.id===h?.id && h.until>now && h.until>h.at) {
    return {need:clamp(Math.round(finite(h.need,1)),1,8),hook:true,side:f.truck?.to<180?-1:1,
      charge:clamp((now-h.at)/(h.until-h.at),0,1),hazard:false};
  }
  if (e.id===f.hazard?.id) return {need:1,hook:false,charge:0,hazard:true};
  return null;
}
