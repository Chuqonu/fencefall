// Paired hinges pivot on a deep, six-foot dredger. The hauling claw is
// identified by the occupied lane, never by a sample of wall-clock time.
import { TURN } from './actor-motion.js';
import { step } from './rig-shapes.js';

export function crabPose(e,recoil=0) {
  const q=e.pose,r=q.rescue;
  const a=q.cycles*TURN;
  const gait=q.motion;
  const roll=Math.sin(a-.41)*gait;
  const drive=Math.cos(a+.37)*gait;
  const strike=q.attack*(q.reduced?.24:1);
  const lift=1.73*Math.pow(Math.cos(a),2)*gait;
  const side=r?.hook ? r.side : 0;
  const charge=side?r.charge:0;
  const rise=side?Math.min(1,charge*6):0;
  const wind=rise*rise*(3-2*rise);
  const exposed=!!q.finale.exposed;
  const h=20.12+lift-2.71*strike-recoil*1.86;
  const x=1.38*roll,z=1.12*drive+strike*4.11-recoil*1.56;
  const heat=exposed?0x7bf9ff:side?0xff4c30:0xffcd54;
  return {x,h,z,a,side,wind,heat,exposed,charge,strike,roll,drive,gait,reduced:q.reduced};
}

export function crabLeg(e,b,p,d,i) {
  // A metachronal wave travels from the rear hip toward the front.
  const f=step(e,b,(d>0?.55:0)+(i+1)*.18,5.92,.61);
  const side=1-Math.abs(i);
  const sx=p.x+d*(10.5+side*2.77),sy=p.h+1.9,sz=p.z+i*7.18;
  const kx=p.x+d*(21.32+side*4.75)+f.x*.39;
  const ky=p.h+1.82+f.lift*.74-i*3.8;
  const kz=i*14.2+f.z*.47;
  const fx=d*(28.36+side*5.43)+f.x;
  const fy=f.lift+.58;
  const fz=i*18.3+f.z;
  return {sx,sy,sz,kx,ky,kz,fx,fy,fz};
}

export function crabClaw(p,d) {
  const hooked=d===p.side;
  const tense=hooked?p.wind:0;
  const play=p.reduced?.32:1;
  const swing=Math.sin(p.a-.2)*d*p.gait;
  const reach=swing*3.84+p.strike*6.76+tense*2.71*play;
  const sx=p.x+d*13.86,sy=p.h+2.71,sz=p.z+4.93;
  const ex=p.x+d*(24.29+tense*2.11),ey=p.h+2.02+swing*1.13,ez=p.z+7.21+reach*.68;
  const cx=p.x+d*(29.38+tense*2.14+swing*1.31);
  const cy=p.h+6.43+swing*2.81+tense*7.31*play;
  const cz=p.z+19.58+reach;
  const gape=hooked?1.12+(1-tense)*4.68 : p.exposed?9.46:6.17-swing*1.72-p.strike*3.21;
  const tip=cy+20.92+tense*2.21;
  const tipZ=cz+3.72+reach*.42;
  return {sx,sy,sz,ex,ey,ez,cx,cy,cz,gape,tip,tipZ,hooked,tense,
    pinX:cx+1.86*d,pinY:tip-4.66,pinZ:tipZ+1.45};
}
