import { SIDES, oval, shell, spike, disk, arc } from './rig-shapes.js';
import { salamanderPose, paddle, gill, tail } from './salamander-pose.js';

const BACK=0x186075;
const FIN=0x37a49e;
const PEA=0x82e6cf;
const THROAT=0x78bfc4;
const DARK=0x081933;
const JADE=0x36c7c5;
const PEARL=0xffefcc;
const IRON=0x354863;
const STEEL=0x98bccf;

function legs(b,l,d) {
  const {sx,sy,sz,kx,ky,kz,fx,fy,fz}=l;
  b.segment(sx,sy,sz,5.57,kx,ky,kz,4.52,BACK,1,.31,.21);
  b.segment(kx,ky,kz,4.61,fx,fy+1.57,fz,2.84,FIN,.8,.26,.23);
  oval(b,kx,ky,kz,4.85,4.32,5.11,JADE,.05,.14);
  b.segment(kx-d*3.67,ky-1.44,kz,1.45,fx-d*1.84,fy+1.22,fz,1.17,PEA,.84,.26,.14,.14);
  oval(b,fx,fy+1.18,fz,5.76,1.89,4.47,BACK,.06,.24);
  for(let i=-1;i<=1;i++) {
    const tx=fx+i*5.13+d*1.66, tz=fz+7.64-i*i*1.83;
    b.segment(fx+i*2.31,fy+1.45,fz+.44,2.41,tx,fy+.43,tz,.89,FIN,.5,.46,.12);
    oval(b,tx,fy+.46,tz,1.21,1.02,1.66,PEA,.14,.08);
  }
  b.foot?.(fx,fz,1.12,fy-.58);
}

function frond(b,p,d,j) {
  const {ox,oy,oz,mx,my,mz,tx,ty,tz}=gill(p,d,j);
  b.segment(ox,oy,oz,2.94,mx,my,mz,3.38,FIN,.65,.55,.31,.06);
  b.segment(mx-d*1.93,my-.48,mz,3.68,tx,ty,tz,.19,p.hue,.47,.77,.26,.29+p.flare*.23,11);
  b.segment(ox,oy+1.41,oz+1.75,1.59,mx,my+1.41,mz+1.24,1.31,JADE,.84,.48,.47,.22);
  b.segment(mx,my+1.61,mz+1.14,1.24,tx,ty+.31,tz,.14,PEA,.79,.46,.51,.13);
}

function pushGate(b,p,d) {
  const h=p.h+19.1+p.flare*3.85;
  const x=p.x+d*11.72;
  const z=p.z-7.41;
  shell(b,x,h-1.57,z,6.31,10.52,7.17,BACK,.02,.55);
  shell(b,x,h,z,4.92,8.73,6.13,STEEL,.08,.73);
  shell(b,x,h,z+4.72,3.99,7.94,2.21,DARK,.02,.68);
  for(const j of SIDES){
    const ox=x+j*4.31;
    b.segment(ox,h-6,z+6.17,1.24,ox,h+7.82,z+5.39,1.03,STEEL,.98,.8,.76);
    oval(b,ox,h+7.04,z+6.36,1.14,1.14,1.12,0xe6b061,.09,.71);
  }
  for(let i=0;i<3;i++) {
    const y=h+4.12-i*4.41;
    const lit=i===1 || p.surge || (p.warn>.31 && d===p.side);
    b.segment(x-3.39,y,z+7.15,1.26,x+3.39,y,z+7.15,1.26,
      lit?p.hue:FIN,1,.94,.49,lit?.72+p.flare*.58:.12);
  }
  b.segment(x-d*5.5,h+7.84,z+4.65,1.66,x+d*5.59,h+7.84,z+4.65,1.66,IRON,1.41,.89,.77);
}

function eye(b,p,d) {
  const x=p.x+d*13.73,y=p.h+11.25+p.flare*1.59,z=p.z+17.49;
  const look=p.turn*1.36;
  oval(b,x,y,z,7.17,7.96,6.81,FIN,.13,.23);
  disk(b,x,y+.74,z+4.4,6.13,2.89,DARK,.05,.62,.52);
  disk(b,x,y+.96,z+5.99,4.43,2.36,p.hue,.74,.62,.19);
  oval(b,x+look,y+1.72,z+8,1.93,2.71,1.55,DARK,.02,.12);
  oval(b,x+look-.84,y+2.74,z+9.18,.84,.86,.69,PEARL,1.31,.09);
  b.segment(x-d*7.93,y+.61,z+7.54,1.41,x+d*5.41,y+8.03,z+1.21,3.46,BACK,1,.72,.29,.06);
  b.segment(x-d*8.08,y+1.64,z+8.18,.86,x+d*6.89,y+9,z+2.04,1.69,JADE,.86,.74,.32,.24);
  arc(b,x,y+.74,z+4.76,6.51,3.61,2.12,.91,PEA,.19,.62,.49);
}

function bite(b,p) {
  const y=p.h+4.01,z=p.z+20.22,x=p.x;
  const bottom=y-3.01-p.jaw*.82;
  oval(b,x,bottom,z-1.11,19.02,5.38,12.22,THROAT,.03,.23);
  oval(b,x,bottom+2.37,z,19.43,3.04,10.94,FIN,.06,.24);
  oval(b,x,y-1.01-p.jaw*.37,z,18.2,3.19+p.jaw*.51,10.7,DARK,.0,.13);
  oval(b,x,y+.47,z-4.16,20.53,5.43,13.87,BACK,.0,.27);
  oval(b,x,y+2.83,z+1.03,14.22,4.07,8.69,FIN,.02,.29);
  for(const d of SIDES) {
    oval(b,x+d*3.72,y+5.26,z+8.47,1.71,1.22,1.16,DARK,.0,.09);
    // A wet, dark lip wraps the roots of both tooth rows. The hinge
    // itself stays attached when the throat opens to discharge water.
    b.segment(d*16.39,bottom+1.19,z+4.44,2.43,d*18.21,y+1.06,z+2.91,2.61,BACK,1,.57,.21);
    b.segment(0,y+3.11,z+10.29,1.91,d*8.81,y+2.74,z+9.79,1.86,FIN,1,.61,.24);
    b.segment(d*8.58,y+2.72,z+9.77,1.98,d*16.86,y+.76,z+5.62,1.7,JADE,1,.48,.26);
    b.segment(d*.38,bottom+.77,z+10.62,1.36,d*12.24,bottom+.57,z+8.52,1.32,PEA,1,.63,.28);
    // Teeth on the lower jaw recoil with the jaw hinge.
    for(let i=0;i<3;i++) {
      const fz=z+10.82-i*i*.84,fx=x+d*(3.09+i*4.78);
      const fy=y+1.94-i*.59;
      spike(b,fx,fy,fz,1.74,fx-d*.81,fy-3.9-i*.83,fz+1.4,PEARL,.18);
    }
    for(let i=0;i<2;i++){
      const fz=z+10.64-i*1.86,fx=x+d*(5.6+i*5.49);
      spike(b,fx,bottom+1.51,fz,1.63,fx-d*.48,bottom+5.4,fz+1.16,PEARL,.23);
    }
    b.segment(x+d*.08,bottom-.96,z+10.71,1.17,x+d*15.8,bottom+1.09,z+5.19,1.4,p.hue,.84,.47,.16,.42);
  }
}

export function spillwayGiant(e,b,recoil=0) {
  const p=salamanderPose(e,recoil);
  let a=tail(p,0);
  for(let i=1;i<=5;i++) {
    const n=tail(p,i/5);
    b.segment(a.x,a.y,a.z,a.r,n.x,n.y,n.z,n.r,i%2?BACK:FIN,.83,.55,.22);
    b.segment(a.x,a.y+a.r*.61,a.z,2.2,n.x,n.y+n.r*.79,n.z,1.41,JADE,1,.52,.37,.11);
    a=n;
  }
  for(const d of SIDES) for(const i of SIDES) legs(b,paddle(e,b,p,d,i),d);
  oval(b,p.x,p.h-2.54,p.z-4.22,18.14,10.41,21.11,BACK,.02,.18);
  for(const d of SIDES) {
    pushGate(b,p,d);
    for(let i=0;i<3;i++)frond(b,p,d,i);
  }
  oval(b,p.x,p.h+5.83,p.z+8.18,22.65,11.61,16.77,BACK,.03,.21);
  oval(b,p.x,p.h+9.48,p.z+6.24,19.68,8.67,14.68,FIN,.07,.22,7);
  oval(b,p.x,p.h+11.26,p.z+14.64,6.96,5.71,6.73,BACK,.02,.19,7);
  for(const d of SIDES) {
    b.segment(p.x,p.h+16.96,p.z+13.12,1.09,p.x+d*5.24,p.h+14.61,p.z+17.03,.66,PEA,.83,.57,.54,.22);
  }
  for(const d of SIDES) {
    eye(b,p,d);
    for(let i=0;i<3;i++){
      oval(b,p.x+d*(3.27+i*1.01),p.h+17.86-i*.48,p.z+7.11-i*3.62,1.33,.67,1.72,PEA,.12,.27);
    }
  }
  bite(b,p);
}
