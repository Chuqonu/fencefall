// The drill, running gear and counterweights share a distance-driven shaft.
// Firing is independent: only a real rail warning can elevate the two guns.
import { TURN } from './actor-motion.js';

export function railPose(e,recoil=0) {
  const q=e?.pose,dawn=q?.dawn;
  if (q?.finale?.id!=='rail') return null;
  const active=!!dawn?.active;
  const exposed=!!dawn?.exposed;
  const charge=active?dawn.charge:0;
  const u=Math.min(1,charge*4.6);
  const raised=u*u*(3-2*u);
  const drive=q.seed*TURN+q.stride*.287;
  const reduced=q.reduced;
  const roll=Math.cos(drive)*q.motion;
  const kick=(q.attack*1.76-recoil*1.33)*(reduced?.12:1);
  const h=27.9+Math.sin(drive*2)*q.motion*.59-kick*.65;
  const z=kick*1.2;
  const slots=active?Math.min(3,Math.max(0,Math.floor(q.finale.stacks))):0;
  const hot=exposed?0x71edff:active?(charge>.72?0xff5037:0xff962a):q.finale.last?0xff7536:0xffc552;
  return {drive,roll,h,z,kick,charge,slots,hot,active,exposed,
    glow:exposed?.82:active?.86+charge*.84:.42,
    rotor:drive+(reduced?0:q.stride*.09)-kick*.25,
    pitch:1.49-raised*1.02,raised,reduced};
}

export function railTube(p,d) {
  const x=17.28*d,y=p.h+2.77+p.roll*d*.24,z=p.z-9.18;
  const dy=Math.sin(p.pitch),dz=Math.cos(p.pitch);
  const reach=19.1+2.9*p.raised;
  return {x,y,z,dy,dz,ty:y+dy*reach,tz:z+dz*reach};
}

// The cutter has four rows. The trailing pair is hidden behind the drum
// in the flat camera. The 3D pass still submits all four, with depth.
export function railBlade(p,i) {
  const a=p.rotor+i*TURN/4;
  const h=Math.cos(a),z=Math.sin(a);
  return {h,z,y0:10.2+h*5.62,z0:21.5+z*5.62,y1:10.2+h*9.71-z*.82,z1:21.5+z*9.71+h*.82};
}
