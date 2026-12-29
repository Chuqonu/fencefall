// The collar rocks over the planted foot. Both arms follow that weight,
// while the suspended hooks lag behind the reels. All moving angles come
// from the sampled stride, attack timer and the director's own fuse.
import { TURN } from './actor-motion.js';

export function anchorPose(e,recoil=0) {
  const {cycles,motion,attack,reduced,dawn}=e.pose;
  const a=TURN*cycles;
  const roll=Math.sin(a-.48)*motion;
  const sway=Math.cos(a+.2)*motion;
  const settle=(.5+.5*Math.cos(2*(a-.15)))*motion;
  const charge=dawn?.charge || 0;
  const pursuit=!!dawn?.pursuing;
  const lit=!!dawn?.active;
  const bite=lit ? Math.min(1,charge*2.2) : 0;
  const exposed=!!dawn?.exposed;
  const press=reduced?attack*.2:attack;
  const hipY=22.1+1.75*settle-1.6*press;
  const y=hipY+12.76+1.31*settle-2.7*press-recoil*1.38;
  const x=roll*1.9;
  const z=2.1+sway*.78+press*5.7-recoil*2.45;
  const hot=pursuit ? 0xff6051 : exposed ? 0x59dcfd : 0xffac56;
  return {a,motion,x,y,z,hipY,sway,roll,press,charge,pursuit,lit,hot,bite,exposed,reduced};
}

export function anchorArm(p,side) {
  const {a,motion,roll,press,pursuit,bite,reduced,x,y,z}=p;
  const drive=Math.sin(a+.16)*motion*side;
  const swing=Math.sin(a-.82)*motion*side;
  const deploying=pursuit && side===1;
  const slack=pursuit && !deploying;
  const t=Math.min(1,p.charge*5.2);
  const lift=t*t*(3-2*t);
  const raised=(deploying?11.75*lift:slack?-4.6*lift:bite*3.2)*(reduced?.39:1);
  const flare=deploying?5.27*lift:slack?-2.98*lift:bite*2.72;
  const sx=15.9+x*.4*side;
  const sy=y+7.9+roll*1.6*side;
  const sz=z+side*roll*2.2;
  const ex=24.8+flare*.41;
  const ey=sy-10.45+drive*.91+raised*.35;
  const ez=sz+1.02+drive*4.15+press*3;
  const wx=28.68+flare+1.28*drive;
  const wy=ey-4.9+drive*2.7+raised*.65+press*3.64;
  const wz=ez+8.1+drive*4.3+press*8.2;
  const hx=wx+1.48+1.95*swing;
  const hy=Math.max(10.15,wy-14.96+2.7*press+Math.abs(swing)*1.7);
  const hz=wz+1.96+3.07*swing+press*4.91;
  const turn=side*(a*.5*(reduced?0:1)+p.charge*TURN);
  return {sx,sy,sz,ex,ey,ez,wx,wy,wz,hx,hy,hz,turn,deploying,slack};
}
