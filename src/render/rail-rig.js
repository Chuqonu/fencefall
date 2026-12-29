// S290 Railbreaker. Wheeled chassis, four rows of hardfaced teeth,
// twin elevating chimney guns and a three-port, tilting firebox.
import { SIDES,oval,shell,disk,arc } from './rig-shapes.js';
import { railBlade,railPose,railTube } from './rail-pose.js';

const INK=0x111828;
const IRON=0x344457;
const STEEL=0x9bb4bf;
const BRASS=0xeaa34c;
const RED=0xc54b2c;
const RUBY=0x762938;
const IVORY=0xffdfaa;

function bogie(b,p,d) {
  for(const az of [-11.6,8.7]) {
    const x=d*20.6;
    b.segment(x-d*4,8.3,az,8.02,x+d*4.61,8.3,az,8.02,INK,1,1.1875,.64,.05);
    b.segment(x+d*3.56,8.3,az,6.11,x+d*6.03,8.3,az,6.11,IRON,1,1.1875,.8);
    b.segment(x+d*5,8.3,az,3.54,x+d*6.94,8.3,az,3.54,BRASS,1,1.1875,.69);
    b.foot?.(x,az,2.14,.18);
  }
  const rodY=8.3+Math.cos(p.drive)*3.44,rodZ=Math.sin(p.drive)*3.44;
  b.segment(d*27.65,rodY,rodZ-11.6,1.43,d*27.65,rodY,rodZ+8.7,1.43,STEEL,.84,.94,.82);
  for(const z of [-11.6,8.7]) oval(b,d*27.96,rodY,z+rodZ,1.32,1.84,1.86,RUBY,.05,.88);
  b.segment(d*25,16,-15.4,2.1,d*25,15,20.1,2.78,IRON,.75,.86,.79);
  b.segment(d*25,17.72,-12.6,1.64,d*25,16.31,19.45,1.55,BRASS,.65,.81,.66);
}

function chimney(b,p,d) {
  const {x,y,z,dy,dz,ty,tz}=railTube(p,d);
  shell(b,x,y-1,z,8.51,8.67,10.11,RUBY,.06,.61);
  oval(b,x+d*6.18,y,z,4.16,5.67,5.94,IRON,.05,.8);
  b.segment(x,y,z,5.31,x,ty,tz,4.36,IRON,1,1.1875,.81,.08);
  b.segment(x,y+dy*3,z+dz*3,6.61,x,y+dy*9,z+dz*9,6.23,RED,1,1.1875,.69,.12);
  const rim=p.active?p.hot:BRASS;
  b.segment(x,ty-dy*6,tz-dz*6,4.96,x,ty-dy*5,tz-dz*5,5.24,rim,1,1.1875,.62,p.active?p.glow:.08);
  b.segment(x,ty-dy*4.37,tz-dz*4.37,4.89,x,ty,tz,6.81,STEEL,1,1.1875,.83,.03);
  b.segment(x,ty-dy*1.02,tz-dz*1.02,7.3,x,ty+dy*.86,tz+dz*.86,7.3,IRON,1,1.1875,.66,.09);
  b.segment(x,ty,tz,5.33,x,ty+dy*1.16,tz+dz*1.16,5.33,INK,1,1.1875,.56);
  const radius=2.58+p.charge*1.56;
  b.segment(x,ty+dy*.34,tz+dz*.34,radius,x,ty+dy*1.45,tz+dz*1.45,radius,
    p.active||p.exposed?p.hot:0x422432,1,1.1875,.46,p.active||p.exposed?p.glow:.06);
  // The rod shortens as its cam turns the vertical stack into a barrel.
  const ex=x+d*5.59;
  const ey=ty-dy*5.62,ez=tz-dz*5.62;
  b.segment(ex,y-2,z-3,1.81,ex,ey,ez,1.38,STEEL,.96,.85,.79);
  oval(b,ex,ey,ez,1.94,2.08,1.99,BRASS,.12,.78);
}

function ram(b,p) {
  b.segment(-23.78,10.2,21.5,6.62,23.78,10.2,21.5,6.62,INK,1,1.1875,.69);
  for(const d of SIDES) {
    b.segment(d*22.17,10.2,21.5,7.83,d*25.13,10.2,21.5,7.83,STEEL,1,1.1875,.8);
    b.segment(d*24.52,10.2,21.5,5.34,d*27.16,10.2,21.5,5.34,RED,1,1.1875,.64,.12);
    b.foot?.(d*16,21.5,2.14,.34);
  }
  for(let i=0;i<4;i++) {
    const {y0,z0,y1,z1}=railBlade(p,i);
    b.segment(-21.86,y0,z0,1.57,21.86,y0,z0,1.57,IRON,.93,.8,.73);
    const metal=i%2?BRASS:STEEL;
    for(let j=-2;j<=2;j++) {
      const x=j*8.25;
      b.segment(x,y0,z0,3.87,x-j*.26,y1,z1,1.02,metal,.54,.92,.76,.14);
    }
  }
}

function boiler(b,p) {
  const h=p.h,z=15+p.z;
  b.segment(0,h,-16+p.z,13.18,0,h,z,14.62,RUBY,1,1.1875,.64,.08);
  for(const dist of [-11,1.3,10]) {
    b.segment(0,h,dist+p.z,14.38,0,h,dist+2+p.z,14.45,BRASS,.96,1.1875,.72,.12);
  }
  shell(b,0,h+10.8,p.z-5.67,8.24,5.81,10.13,RED,.07,.67);
  shell(b,0,h+15.48,p.z-6.73,8.93,1.74,10.58,IRON,.09,.7);
  for(const d of SIDES) {
    const x=d*6.34;
    b.segment(x,h+17,p.z-15.58,1.25,x,h+17,p.z+2.61,1.14,STEEL,.61,.81,.79);
    for(let i=0;i<3;i++) {
      const offset=i*3.11;
      b.segment(d*19,h+7.74,p.z+2+offset,1.31,d*23.48,h+6.34,p.z+1+offset,.92,IRON,.74,.88,.73);
    }
  }
  shell(b,0,h+17.14,p.z-7.03,4.73,.69,5.53,INK,.03,.52);
  for(let i=0;i<3;i++) {
    const k=p.z-10.16+i*3.05;
    b.segment(-3.6,h+17.75,k,.59,3.6,h+17.75,k,.59,BRASS,.95,.86,.68,.18);
  }
  disk(b,0,h,z,14.95,3.45,RED,.06,.28,.72);
  disk(b,0,h,z+3.15,12.8,1.63,IRON,.04,.28,.78);
  arc(b,0,h,z+4.24,12.66,.12,Math.PI*1.94,1.4,BRASS,.24);
  disk(b,0,h,z+4.27,9.63,1.34,INK,.02,.28,.45);
  for(let i=0;i<3;i++) {
    const x=(i-1)*5.19;
    const light=p.active && i>=p.slots ? IRON : p.hot;
    const glow=p.active && i>=p.slots ? .03 : p.glow;
    const top=i===1?7.62:4.96;
    b.segment(x,h-5.81,z+7.12,1.69,x,h+top,z+5.81-top*.28,1.56,light,.74,.82,.49,glow);
  }
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4;
    const y=Math.cos(a)*10.77;
    oval(b,Math.sin(a)*11.12,h+y,z+5.02-y*.28,.83,.89,.91,STEEL,.12,.8);
  }
  for(const d of SIDES) {
    const x=d*19.34;
    shell(b,x,h-2.64,z-8.78,6.41,9.66,10.75,RED,.05,.72);
    b.segment(x-d*6.38,h+3.25,z,2.36,x+d*5.87,h+6.33,z-1.51,2.33,INK,1.12,.83,.69);
    b.segment(x-d*4.69,h+3.33,z+1.82,1.08,x+d*4.44,h+5.66,z+.63,1.61,p.hot,.89,.71,.31,p.glow);
    b.segment(x-d*5.3,h+5.84,z+1.31,.94,x+d*5.73,h+8.34,z-.08,.89,BRASS,.83,.74,.66,.13);
    disk(b,x,h-5.51,z+1.72,4.58,2.37,IRON,.06,.51,.83);
    disk(b,x,h-5.03,z+3.45,3.16,1.49,STEEL,.11,.51,.78);
    disk(b,x,h-4.83,z+4.71,2.16,1.09,IVORY,.67,.51,.26);
    b.segment(x+d*5.43,h-4.9,z-5,1.91,x+d*7.02,h-4.57,z-15,1.71,BRASS,1,.75,.81);
  }
}

export function railbreaker(e,b,recoil=0) {
  const p=railPose(e,recoil);
  shell(b,0,15,0,21.51,5.04,22.1,IRON,.04,.72);
  shell(b,0,18.6+p.kick*.5,0,24.46,3.25,17.94,RUBY,.05,.79);
  for(const d of SIDES) {
    bogie(b,p,d);
    chimney(b,p,d);
  }
  boiler(b,p);
  ram(b,p);
}
