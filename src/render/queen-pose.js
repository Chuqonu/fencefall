import { TURN } from './actor-motion.js';

// S280 and S320 share a thorax and leg cadence. The quay has suspended
// lamps on a flexible spar, the mine has a three-facet wing and a rigid tip.
export function queenPose(e,recoil=0) {
  const f=e?.pose?.finale;
  if (!f || (f.id!=='beacon' && f.id!=='refraction')) return null;
  const mirror=f.id==='refraction';
  const {cycle,motion,attack,travelX,reduced,dawn}=e.pose;
  const a=cycle*TURN,bob=Math.cos(a)*motion;
  const h=(10.83+.69*bob-attack*1.14)*2.22;
  const z=(attack*2.4-recoil*3.66)*2.22;
  const bank=(reduced?.15:1)*travelX;
  const dark=Boolean(dawn?.concealed);
  const active=mirror?!!e.frontierCrystal:!!dawn?.active;
  const pulse=active?f.warning:0;
  const lamp=mirror?(active?0xff9cfa:0x88eeff):dark?0xff8939:0x82ffed;
  const rim=mirror?0xc8e3ff:0xffba61;
  const shell=mirror?0x502e75:0x194159;
  return {mirror,a,h,z,bob,bank,attack,motion,reduced,dark,active,pulse,lamp,rim,shell};
}

export function queenWing(p,d,i) {
  const rootX=d*6.06,rootY=p.h+4.12-i*1.41,rootZ=p.z+3.16-i*6.91;
  const flap=Math.sin(p.a+i*.71)*p.motion;
  const lag=Math.sin(p.a+i*.71-.75)*p.motion;
  const span=(i?27.52:40.21)-(p.mirror?3.1:4.42)*flap*flap;
  const x=d*span;
  const y=p.h+(i?2.12:12.93)+flap*(i?9.4:11.62)-d*p.bank*6.23;
  const z=p.z+(i?-22.36:6.35)+flap*2.18;
  const ex=(rootX+x)*.54+d*1.14,ey=(rootY+y)*.5+(i?1.91:5.17),ez=(rootZ+z)*.5-(i?2.57:1.03);
  // Pendants lag a reversal at the elbow. A lamp stays upright through
  // the beat rather than following the angle of the primary spar.
  const lx=x*.87+d*lag*1.34;
  const ly=y-(i?8.5:11.81)-lag*1.71;
  const lz=z+(i?2.03:3.61)+lag*1.82;
  return {rootX,rootY,rootZ,ex,ey,ez,x,y,z,lx,ly,lz,flap,lag};
}
