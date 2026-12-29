// Twin salvaged ship anchors. The flukes hang below geared capstans.
// Each shoulder is driven by its planted side, each cable by arm inertia.
import { TURN } from './actor-motion.js';
import { anchorPose,anchorArm } from './anchor-pose.js';
import { SIDES,arc,disk,oval,shell,spike,step } from './rig-shapes.js';

const NIGHT=0x12243a;
const MARINE=0x2d627e;
const SLATE=0x587f91;
const STEEL=0xb3d5dc;
const COPPER=0xbb6637;
const BRASS=0xf7b269;
const LIGHT=0x99efff;
const WHITE=0xfaf1cc;

// Grooves and ribbed metal strips catch a different light as the boot
// rotates past the other knee. Contact and cast shadows use this same foot.
function boot(b,e,p,side) {
  const foot=step(e,b,side<0?0:.5,5.4,.57);
  const x=9.2*side+foot.x,y=foot.lift,z=foot.z;
  const knee=side*10.63+foot.x*.38;
  const h=p.hipY*.55+foot.lift*.75;
  const d=5.86+foot.z*.49;
  b.segment(p.x+6.1*side,p.hipY,-2.8,5.88,knee,h,d,4.18,NIGHT,.81,.83,.88);
  b.segment(knee,h,d,5.17,x,y+2.9,z,3.98,SLATE,.99,1.1875,.73);
  b.segment(x,y+1.61,z-3.71,4.71,x,y+1.88,z+10.71,5.61,NIGHT,.32,1.1875,.52,.05);
  b.segment(x,y+3.25,z+1.63,4.59,x,y+3.45,z+11.33,5.22,COPPER,.56,1.1875,.74,.03);
  b.segment(x,y+4.04,z+2.83,4.36,x,y+4.16,z+8.82,4.71,SLATE,.60,.88,.76,.02);
  for(const k of SIDES) {
    b.segment(x+1.95*k,y+3.86,z+10.89,.71,x+2.33*k,y+3.58,z+11.74,.58,BRASS,1,.82,.7,.33);
  }
  oval(b,knee,h,d+2.32,4.54,5.71,4.22,MARINE,.03,.55);
  b.segment(knee,h+3.81,d+4.68,3.66,knee,h-1.88,d+6.2,2.04,BRASS,.43,.83,.77,.07);
  shell(b,knee,h+1.98,d+6.48,2.6,.74,.49,WHITE,.41);
  b.foot?.(x,z+3.3,1.96,y);
}

function flukes(b,p,a,side) {
  const x=side*a.hx,y=a.hy,z=a.hz;
  const hot=p.hot;
  const strength=a.deploying?2.06:p.lit?.64:.23;
  const spread=a.deploying?1.23:1;
  // The shackle slides inside the winch throat. Alternate link planes.
  for(let i=1;i<=3;i++) {
    const t=i*.25;
    const lx=side*(a.wx*(1-t)+a.hx*t);
    const ly=a.wy*(1-t)+a.hy*t;
    const lz=a.wz*(1-t)+a.hz*t;
    if(i===2) arc(b,lx,ly,lz,1.94,0,TURN,.99,BRASS,.15,.54);
    else oval(b,lx,ly,lz,.91,2.5,1.12,STEEL,.09,.81);
  }
  const r=7.08*spread;
  const qz=z+2.14;
  b.segment(x,y+2.6,z,2.38,x,y-6.24,qz,1.83,SLATE,.74,.82,.91);
  b.segment(x-4.45,y+1.04,z+1.8,1.36,x+4.45,y+1.04,z+1.8,1.36,BRASS,.84,.83,.72,.13);
  arc(b,x,y+.62,z+.49,r,Math.PI+.18,Math.PI-.36,1.93,COPPER,.06,.28);
  arc(b,x,y+.62,z+2.08,r,Math.PI+.18,Math.PI-.36,.72,hot,strength,.28);
  for(const d of SIDES) {
    const sx=x+d*r*.91;
    b.segment(sx,y-3.21,z+1.19,1.99,x+d*(r+2.23),y+5.51,z-1.08,.14,STEEL,.87,.77,.87,.18);
    spike(b,sx,y-.46,z+.91,2.56,x+d*(r-3.69),y+3.41,z+1.49,BRASS,.24);
    if(a.deploying) spike(b,sx,y-.54,z+2.19,1.17,x+d*(r+1.82),y+4.48,z+.12,hot,1.78);
  }
  spike(b,x,y+1.5,z+2.38,1.37,x,y-6.04,z+4.46,WHITE,.3);
}

function capstan(b,p,side) {
  const a=anchorArm(p,side);
  const sx=a.sx*side,ex=a.ex*side,x=a.wx*side;
  const y=a.wy,z=a.wz;
  const heat=a.deploying?1.9:p.lit?.32+p.charge*.6:.12;
  b.segment(sx,a.sy,a.sz,6.73,ex,a.ey,a.ez,4.59,NIGHT,.88,.6,.68);
  b.segment(ex,a.ey,a.ez,5.56,x,y,z,6.47,MARINE,1,.84,.64);
  oval(b,ex,a.ey,a.ez,5.37,5.43,5.01,COPPER,.06,.81);
  for(const d of SIDES) b.segment(ex+d*side*2.66,a.ey-2,a.ez+2.32,1.33,x+d*side*2.45,y,z+1.08,1.23,STEEL,1,0,.86);
  // Shoulder mast and two cut-back armour plates.
  const lift=a.deploying?4.8:0;
  b.segment(sx,a.sy-2,a.sz-2,4.75,sx+side*5.31,a.sy+14.5+lift,a.sz-8.3,2.76,COPPER,.82,1.1875,.84);
  b.segment(sx+side*4.49,a.sy+11.84+lift,a.sz-7.3,3.11,sx+side*5.96,a.sy+16.38+lift,a.sz-9,2.31,p.hot,.93,.84,.79,heat+.21);
  b.segment(sx+side*5.82,a.sy+16.28+lift,a.sz-9,1.68,sx+side*7.19,a.sy+22.6+lift,a.sz-10.61,.64,NIGHT,.77,.88,.75);
  oval(b,sx+side*7.19,a.sy+22.6+lift,a.sz-10.61,1,.84,1,p.hot,1.54);
  b.segment(sx-side*6.11,a.sy+.93,a.sz,5.68,sx+side*9.38,a.sy-2.52,a.sz+1.38,8.65,MARINE,1,1.1875,.82,.02);
  b.segment(sx-side*6.42,a.sy+3.35,a.sz,4.71,sx+side*8.72,a.sy+1.46,a.sz+.81,7.78,SLATE,1,1.1875,.68);
  b.segment(sx-side*5.62,a.sy+3.89,a.sz+4.48,1.76,sx+side*8.87,a.sy+1.61,a.sz+7.64,2.27,BRASS,.88,.74,.76,.13);
  for(let i=0;i<3;i++) {
    const tx=sx+side*(2.12+i*2.22);
    b.segment(tx,a.sy-4.97,a.sz+7.72,.61,tx+side*.79,a.sy-.88,a.sz+7.64,.81,
      i===1?LIGHT:STEEL,1,.76,.75,i===1?.55:.17);
  }
  disk(b,x,y,z,7.74,4.54,SLATE,.04,.48,.75);
  disk(b,x,y,z+3.91,6.86,2.04,COPPER,.08,.48,.71);
  disk(b,x,y,z+5.68,5.28,.92,NIGHT,.03,.48,.5);
  for(let i=0;i<3;i++) {
    const angle=a.turn+TURN*i/3;
    arc(b,x,y,z+6.61,4.72,angle,1.42,1.03,p.hot,heat+.25,.48);
  }
  disk(b,x,y,z+6.85,2.14,.92,BRASS,.21,.48,.73);
  oval(b,x,y,z+7.89,1.22,1.68,1.36,p.hot,heat+.37);
  flukes(b,p,a,side);
}

export function anchorWarden(e,b,recoil=0) {
  const p=anchorPose(e,recoil);
  const {x,y,z,hipY}=p;
  for(const side of SIDES) boot(b,e,p,side);
  oval(b,x,hipY,0,11.6,6.36,8.7,NIGHT,.02,.67);
  b.segment(x,hipY,1,8.67,x,y+11,z,15.61,MARINE,.77,1.1875,.86);
  shell(b,x,hipY+.6,6.21,10.55,2.08,4.01,COPPER,.13,.79);
  for(const d of SIDES) {
    b.segment(x+d*7.17,hipY,6.22,4.48,x+d*11.66,y+7,z+2.42,5.33,SLATE,.82,1.1875,.75);
    b.segment(x+d*1.22,y+2.61,z+10.21,2.05,x+d*13.54,y+8.74,z+4.8,2.43,STEEL,.69,.74,.76);
    b.segment(x+d*13.63,y+4.38,z-4.02,2.78,x+d*14.16,y+15.21,z-8.27,1.77,NIGHT,.95,1.03,.78,.06);
    capstan(b,p,d);
  }
  // Bridge eye, central pressure gauge and locking tick.
  disk(b,x,y-.89,z+10.12,8.76,2.43,COPPER,.08,.5,.76);
  disk(b,x,y-.89,z+12.47,7.16,1.52,NIGHT,.02,.50,.72);
  arc(b,x,y-.89,z+14.06,6.78,.17,TURN-.35,.92,p.exposed?LIGHT:BRASS,.24,.5);
  if(p.lit) arc(b,x,y-.89,z+15.11,8.59,1.57,TURN*p.charge,1.27,p.hot,1.41,.5);
  const heat=p.lit?1.18+p.charge:.26;
  for(const d of SIDES) {
    b.segment(x,y-3.96,z+16.26,1.06,x+d*4.24,y-1.76,z+15.51,1.13,p.hot,1,.78,.62,heat);
    spike(b,x+d*3.73,y-1.98,z+15.61,1.45,x+d*4.33,y+.43,z+14.62,p.hot,heat);
  }
  b.segment(x,y-3.84,z+16.18,1.12,x,y+2.78,z+14.31,.97,p.hot,.93,.64,.72,heat+.09);
  shell(b,x,y+.40,z+15.26,2.41,.78,.54,p.hot,heat+.10);
  arc(b,x,y+3.11,z+14.42,1.54,.0,TURN,.80,WHITE,.56,.50);
  const h=y+13.81-p.press*2.45;
  const q=z+5.88+p.press*2.01;
  shell(b,x,h-2.81,q-2.84,9.37,3.92,8.01,NIGHT,.02,.8);
  oval(b,x,h+1,q,8.36,7.61,7.75,MARINE,.04,.76);
  b.segment(x,h+5.33,q-1.21,8.63,x,h+7.69,q-1.81,6.69,STEEL,.91,1.1875,.71);
  disk(b,x,h+1.12,q+5.26,6.81,2.91,BRASS,.09,.61,.78);
  disk(b,x,h+1.12,q+7.31,5.21,2.05,NIGHT,0,.61,.6);
  for(const d of SIDES) {
    b.segment(x+d*.43,h+1.07,q+9.78,1.15,x+d*4.31,h+2.18,q+9.21,1.47,p.pursuit?p.hot:LIGHT,.92,.51,.7,1.94);
    b.segment(x+d*6.06,h-4.48,q+6.24,1.36,x+d*5.87,h+4.87,q+6.07,1.79,COPPER,1,.81,.83,.14);
  }
  shell(b,x,h-2.23,q+9.21,2.09,1.17,1.48,SLATE,.04,.67);
  oval(b,x,h+7.76,q+.95,2.12,1.31,2.15,p.hot,1.27);
}
