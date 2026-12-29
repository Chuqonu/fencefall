import { TURN } from './actor-motion.js';
import { step } from './rig-shapes.js';

// Four feet support the lower jaw. Cheek gills lead the warning wave, the
// side-facing vents then open on the actual surge rather than a local timer.
export function salamanderPose(e,recoil=0) {
  const q=e?.pose;
  if (q?.finale?.id!=='sluice') return null;
  const a=q.cycles*TURN;
  const gait=q.motion;
  const current=q.finale.current;
  const surge=!!current?.surge;
  const warn=current?.warning||0;
  const side=current?.side||0;
  const turn=current?.flow||0;
  const scale=q.reduced?.2:1;
  const flare=(surge?1:warn*.58)*scale;
  const lunge=scale*(q.attack*5.39-recoil*2.34);
  const x=Math.sin(a)*gait*1.51+turn*1.64*scale;
  const z=lunge+Math.cos(a*2)*gait*.61;
  const h=16.53+Math.abs(Math.sin(a))*1.34*gait-lunge*.36+flare*2.36;
  const jaw=4.57+Math.sin(a-.72)*.71*gait+6.81*flare+q.attack*3.52*scale;
  const hue=surge?0xff6f39:warn>0?0xffca5f:0x77ffde;
  return {a,gait,flare,lunge,x,z,h,jaw,hue,side,turn,scale,surge,warn};
}

export function paddle(e,b,p,d,index) {
  // The front and opposite rear foot touch down together. Offsets refer
  // to world travel, even while a current displaces the whole animal.
  const fore=index===1;
  const f=step(e,b,(fore?0:.51)+(d===1?.5:0),5.61,.61);
  const sx=p.x+d*(fore?11.33:8.67),sz=p.z+(fore?6.44:-10.81);
  const fx=d*(fore?26.91:21.5)+f.x,fz=(fore?13.1:-11.8)+f.z;
  return {sx,sy:p.h-2.26,sz,fx,fy:f.lift+.58,fz,
    kx:d*(fore?29.67:23.72)+f.x*.57,ky:10.74+f.lift*.66,
    kz:sz-f.z*.15-(fore?5.88:8.44)};
}

export function gill(p,d,j) {
  const spring=Math.sin(p.a-j*.52)*d*p.gait;
  const angle=.68-j*.49+.09*spring+p.flare*.26;
  const length=(j===1?18.6:16.1)+p.flare*4.62;
  const ox=p.x+d*(18.34-j*.79),oy=p.h+10.6-j*4.32,oz=p.z+5.87-j*1.75;
  const tx=ox+d*(Math.cos(angle)*length+1.24*spring);
  const ty=oy+Math.sin(angle)*length+p.flare*3.48;
  const tz=oz-5.74+j*2.14+1.33*spring;
  return {ox,oy,oz,tx,ty,tz,mx:ox*.45+tx*.55,my:oy*.45+ty*.55+2.16,mz:oz*.45+tz*.55};
}

export function tail(p,t) {
  const drag=Math.sin(p.a-t*2.6)*t*p.gait;
  return {
    x:p.x*(1-t)+12*drag-7.92*p.turn*p.scale*t,
    y:p.h-3-.29*t+3.42*drag+t*t*9.6,
    z:p.z-12.53-34.63*t,
    r:11.28-10.7*t,
  };
}
