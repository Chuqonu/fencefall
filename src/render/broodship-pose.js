// A twin-duct cargo queen. Rotation advances with travel and active hovering
// time, so frozen, pushed or backgrounded flights cannot spin up on resume.
import { TURN } from './actor-motion.js';

export function broodshipPose(e,recoil=0) {
  const q=e?.pose;
  if(q?.finale?.id!=='airlift') return null;
  const a=q.cycles*TURN;
  const bay=q.finale.bay;
  const side=bay?.side||0;
  const release=bay?.released;
  const load=bay?.carrying;
  const play=q.reduced?.17:1;
  const hinge=bay?.open||0;
  const deployment=(load?.31+.69*hinge:release?hinge:0)*play;
  const thrust=q.attack*play;
  const bob=Math.sin(a-.46)*q.motion;
  const bank=play*(q.travelX+side*deployment*.29);
  const x=2.11*bank+.55*q.motion*Math.cos(a);
  const y=20.78+1.41*bob-2.04*thrust-1.71*recoil;
  const z=5.21*thrust-2.88*recoil+Math.cos(a-.14)*q.motion*1.08;
  return {x,y,z,a,bank,bob,thrust,play,side,release,load,deployment,hue:bay?.hue??0xffb444};
}

export function fanAxis(p,d) {
  const sway=Math.sin(p.a-.81)*p.play;
  const x=p.x+d*(32.02+1.12*sway+1.27*p.thrust);
  const y=p.y+8.21-6.32*p.bank*d-.84*sway;
  const z=p.z-4.12+d*p.bank*4.12;
  const tilt=.87+.28*p.thrust+.09*sway;
  const rot=p.a*d/5+(d<0?.27:0);
  return {x,y,z,tilt,rot,sway};
}

// Endpoints rotate in the real inclined plane of the nacelle.
export function fanBlade(axis,i) {
  const t=axis.rot+i*TURN/5;
  const k=1/Math.sqrt(1+axis.tilt*axis.tilt);
  const y=Math.sin(t)*9.69*k;
  const r=t-.31;
  const iy=Math.sin(r)*2.56*k;
  return {
    x0:Math.cos(r)*2.56,y0:iy,z0:-iy*axis.tilt,
    x1:Math.cos(t)*9.69,y1:y,z1:-y*axis.tilt,
  };
}

export function clampArm(p,d) {
  const open=p.side===d?p.deployment:0;
  const x=p.x+d*12.9,y=p.y-4.16,z=p.z+3.44;
  const ex=x+d*(6.34+open*4),ey=y-5.72+open*1.63,ez=z+3.69;
  const tx=ex-d*(5.82-open*6.3),ty=ey-6.92+open*2.36,tz=ez+7.12;
  return {x,y,z,ex,ey,ez,tx,ty,tz,open};
}
