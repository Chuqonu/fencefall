import { TURN } from './actor-motion.js';
import { SIDES,arc,oval,disk,shell } from './rig-shapes.js';
import { broodshipPose,clampArm,fanAxis,fanBlade } from './broodship-pose.js';

const COAT=0x475278;
const DARK=0x1b2546;
const INK=0x0a1427;
const SILVER=0xb9d1d7;
const IRON_RING=0x3e586e;
const SKY=0x6fffff;
const GOLD=0xffb641;
const BRASS=0xaf602e;
const PEARL=0xffeec7;

function fan(b,p,d) {
  const axis=fanAxis(p,d);
  const {x,y,z,tilt:t}=axis;
  const hue=p.side===d?p.hue:GOLD;
  const sx=p.x+d*11.1,sy=p.y+3.18,sz=p.z-7.67;
  const mx=x-d*12.31;
  // An armoured spar links each independently gimballed duct to the hull.
  b.segment(sx,sy,sz,6.95,mx,y,z,5.4,COAT,1.41,.91,.69,.08,4);
  b.segment(sx,sy+3.89,sz+5.41,1.94,mx,y+5,z+5.41,1.77,SILVER,1,.93,.8);
  b.segment(sx,sy-2.1,sz+7.03,2.38,mx,y-1.83,z+6.78,2.01,DARK,.91,.84,.72);
  b.segment(sx,sy-2.04,sz+8.73,.98,mx,y-1.86,z+8.42,.94,hue,.95,.8,.44,.53);
  disk(b,x,y,z,13.34,4.82,DARK,.12,t,.68);
  disk(b,x,y+3.13*t,z+3.13,10.81,1.66,INK,.02,t,.34);
  arc(b,x,y+3.66*t,z+3.66,12.18,.07,TURN,1.79,SILVER,.11,t);
  for(let j=0;j<3;j++) {
    arc(b,x,y+4.06*t,z+4.06,12.23,.04+j*TURN/3,.41,1.96,hue,.39,t);
  }
  arc(b,x,y+3.97*t,z+3.97,10.48,.09,TURN,1.01,COAT,.03,t,.63);
  for(let i=0;i<5;i++) {
    const w=fanBlade(axis,i);
    const oy=y+5.61*t,oz=z+5.61;
    b.segment(x+w.x0,oy+w.y0,oz+w.z0,1.17,x+w.x1,oy+w.y1,oz+w.z1,2.27,
      0x8596b0,.53,.82,.73,.07);
  }
  disk(b,x,y+5.19*t,z+5.19,4.31,1.59,IRON_RING,.08,t,.79);
  disk(b,x,y+6.44*t,z+6.44,2.94,1.1,hue,.76,t,.53);
  oval(b,x-.93,y+7.74*t,z+7.22,.91,.97,.79,PEARL,.84,.18);
  // Separate thrust outlet, tucked underneath the circular intake.
  b.segment(x,y-4.33,z+1.83,7.76,x-d*1.31,y-11.31,z+4.11,6.72,BRASS,1,1.1875,.73,.13);
  b.segment(x-d*1.31,y-10.42,z+4.11,6.82,x-d*1.51,y-15.47,z+4.62,5.69,DARK,1,1.1875,.71);
  b.segment(x-d*1.37,y-12.48,z+4,6.87,x-d*1.49,y-13.99,z+4.67,6.41,GOLD,1,1.1875,.61,.39);
  b.segment(x-d*1.5,y-14.11,z+4.62,4.37,x-d*2.76,y-24.85+p.bob,z+3.51,.74,SKY,.94,.41,.31,.89);
}

function arm(b,p,d) {
  const {x,y,z,ex,ey,ez,tx,ty,tz,open}=clampArm(p,d);
  b.segment(x,y,z,4.29,ex,ey,ez,3.23,SILVER,.9,1.1875,.73,.07);
  oval(b,ex,ey,ez,4.22,4.01,3.95,DARK,.03,.67);
  disk(b,ex,ey,ez+3.32,2.34,1.14,open?p.hue:GOLD,.57,.44,.68);
  b.segment(ex,ey,ez,3.02,tx,ty,tz,1.79,COAT,.77,.91,.76,.05);
  b.segment(tx,ty,tz,2.47,tx-d*3.71,ty-.74+open*3.15,tz+2.42,.56,
    open?p.hue:PEARL,.71,.87,.66,.25);
}

function cargoBay(b,p) {
  const {x,y,z}=p;
  const h=y-12.31;
  shell(b,x,h,z+2.27,10.36,5.94,11.16,INK,.02,.65);
  disk(b,x,h+1.1,z+11.46,7.44,2.57,COAT,.06,.42,.8);
  const heat=p.side?p.hue:GOLD;
  for(const d of SIDES) {
    const width=3.65+(p.side===d?p.deployment*3.64:0);
    shell(b,x+d*width,h+.45,z+14.33,3.16,5.81,1.47,BRASS,.09,.69,4);
    b.segment(x+d*width,h+2.98,z+15.66,1.11,x+d*.53,h+.74,z+16.22,1.24,
      heat,.89,.91,.53,.61);
    b.segment(x+d*width,h-.67,z+16.76,.94,x+d*.53,h-2.91,z+17.31,1.03,
      heat,.89,.91,.53,.48);
  }
}

export function broodship(e,b,recoil=0) {
  const p=broodshipPose(e,recoil);
  const {x,y,z}=p;
  for(const d of SIDES)fan(b,p,d);
  oval(b,x,y,z-2,16.65,13.32,23.52,COAT,.06,.61,4);
  oval(b,x,y+6.42,z-4.04,13.29,10.81,18.96,DARK,.03,.64);
  for(let i=0;i<3;i++) {
    const k=z-15.33+i*6.74;
    const h=y+13.67+i*.68;
    shell(b,x,h,k,11.67+i*.21,4.26,3.44,i===1?GOLD:COAT,.1,.72);
    b.segment(x-8.06,h+3.96,k,1.01,x+8.06,h+3.96,k,1.01,i===1?PEARL:SILVER,1,.76,.71);
  }
  for (const d of SIDES) {
    // Rear vertical stabilisers and luminous leading edges.
    b.segment(x+d*7.16,y+3.3,z-16.51,5.31,x+d*14.49,y+15.9,z-25.94,1.74,COAT,.5,.87,.71,.05);
    b.segment(x+d*8.28,y+5.67,z-14.03,1.43,x+d*15.36,y+16.19,z-25.77,.85,GOLD,.73,.77,.69,.32);
    arm(b,p,d);
  }
  cargoBay(b,p);
  const h=y+3.23;
  b.segment(x,h+5.51,z+14.74,1.54,x,h+10.42,z+11.26,2.81,BRASS,.68,.94,.61,.21);
  oval(b,x,h+7.31,z+15.16,1.36,1.36,1.28,GOLD,.53,.38);
  oval(b,x,h,z+9.55,16.38,9.91,13.2,INK,.02,.41);
  for(const d of SIDES) {
    b.segment(x+d*.49,h+7.83,z+12.44,3.01,x+d*14.77,h+5.46,z+8.1,4.47,SILVER,.94,.84,.76,.1);
    b.segment(x+d*.77,h+7.91,z+15.27,2.21,x+d*15.38,h+5.27,z+10.53,2.11,GOLD,1.06,.84,.67,.21);
    b.segment(x+d*2.21,h-.81,z+22.19,1.39,x+d*11.91,h+2.16,z+17.79,2.33,SKY,.81,.89,.32,.94);
    b.segment(x+d*4.99,h+.39,z+22.62,.63,x+d*10.31,h+2.32,z+19.19,.81,PEARL,.84,.79,.26,.54);
    b.segment(x+d*4.71,h-6.11,z+17.11,2.14,x+d*14.66,h-1.37,z+12.16,3.13,COAT,.91,.91,.68,.06);
    b.segment(x+d*15.37,h-2.76,z+10.66,2.71,x+d*18.03,h-7.41,z+13.38,.67,
      p.side===d?p.hue:GOLD,.83,.66,.61,.16);
  }
}
