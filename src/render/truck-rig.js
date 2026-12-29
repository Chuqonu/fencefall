// River Works field vehicle. Local -Z points away from the wall. The tyre
// tread is driven by distance and the two cab lights share the live alert.
import { SIDES, oval, shell } from './rig-shapes.js';
const INK=0x0e1929;
const TIRE=0x172631;
const PETROL=0x156361;
const TEAL=0x27b7a0;
const PEARL=0xe6f6e8;
const SILVER=0xa9cbd0;
const AMBER=0xffa943;
const GLASS=0x123444;

function wheels(b,t,d) {
  for(const z of [-11.5,5.7,13.16]) {
    const r=z<0?4.16:3.85;
    const y=r+.26;
    b.segment(8.91*d,y,z,r,14.52*d,y,z,r,TIRE,1,1.1875,.19,0,2);
    b.segment(14.48*d,y,z,r*.62,14.93*d,y,z,r*.61,SILVER,1,1.1875,.73,.04);
    b.segment(14.92*d,y,z,r*.32,15.14*d,y,z,r*.33,INK,1,1.1875,.63,.08);
    const a=t.tire+z;
    const dz=Math.cos(a)*1.56,dy=Math.sin(a)*1.56;
    b.segment(15.08*d,y+dy,z+dz,.52,15.13*d,y-dy,z-dz,.52,AMBER,1,.55,.66,.08);
    // The top rib rolls toward the cab. No time-based drift while blocked.
    const q=(a%Math.PI+Math.PI)%Math.PI;
    const tz=z+Math.cos(q)*r,ty=y+Math.sin(q)*r;
    b.segment(10*d,ty,tz,.48,14.18*d,ty,tz,.5,0x516471,1,.56,.23,.06);
  }
}

export function repairTruck(b,t) {
  const h=t.bounce-(t.lost?1.6:0);
  const paint=t.lost?0x4d4e51:PETROL;
  const roof=t.lost?0x787675:PEARL;
  const lamp=t.lamp;
  shell(b,0,5.42+h,0,11.49,2.45,17.76,INK,.02,.69);
  shell(b,0,8.61+h,2.05,12.72,2.67,15.21,paint,.06,.74);
  shell(b,0,10.19+h,-12.71,12.11,3.89,7.51,t.lost?paint:TEAL,.09,.67);
  shell(b,0,14.9+h,-9.3,11.02,3.47,6.41,GLASS,.04,.74,3);
  shell(b,0,18.51+h,-9.09,11.56,1.15,6.84,roof,.11,.63);
  shell(b,0,19.93+h,-8.99,8.38,.42,4.91,paint,.11,.67);
  // Double arrows on the raised cab, heavy plate and rear-mounted cabinet.
  shell(b,0,12.72+h,6.84,10.22,4.85,9.41,paint,.06,.76);
  shell(b,0,17.13+h,7.31,10.62,1.1,9.11,TEAL,.19,.74);
  shell(b,0,18.45+h,7.13,7.36,.56,6.51,INK,.06,.53);
  shell(b,0,19.12+h,7.16,1.89,.54,5.21,roof,.72,.42);
  shell(b,0,19.18+h,7.16,5.38,.57,1.86,roof,.72,.42);
  shell(b,0,5.44+h,18.36,12.41,1.48,1.98,SILVER,.06,.77);
  shell(b,0,11.92+h,16.94,6.01,3.21,.73,INK,.03,.87);
  for(let i=-1;i<=1;i++) shell(b,0,11.89+h+i*1.66,17.71,5.56,.35,.35,SILVER,.06,.67);
  for(const d of SIDES) {
    wheels(b,t,d);
    shell(b,d*12.21,9.23+h,6.92,2.53,1.24,10.57,roof,.04,.72);
    shell(b,d*11.79,10.98+h,9.18,1.03,1.38,8.61,TEAL,.26,.72);
    shell(b,d*10.39,8.47+h,17.53,2.67,1.09,.84,t.hit>.15?AMBER:0xf54c38,.98,.46);
    shell(b,d*8.86,12.92+h,16.81,1.11,2.84,.68,lamp,1.21,.53);
    b.segment(d*6.32,6.29+h,20.4,.78,d*3.94,4.5+h,20.4,.78,INK,1,.86,.67);
    b.segment(d*10.63,15.17+h,-8.88,1.04,d*14.21,15.63+h,-10.44,.84,SILVER,.91,.76,.75);
    shell(b,d*14.72,15.68+h,-10.34,1.36,1.97,1.35,INK,.09,.75);
    shell(b,d*11.34,13.31+h,-3.4,.89,3.68,1.18,roof,.23,.76);
    shell(b,d*10.72,19.84+h,-8.76,1.19,.65,4.53,lamp,.9,.61);
    shell(b,d*7.77,11.72+h,-19.96,3.11,.94,1.01,PEARL,1.58,.35);
    b.segment(0,20.77+h,-11.41,1.12,d*5.56,20.75+h,-7.11,1.06,lamp,.65,.72,.57,1.26);
    oval(b,d*7.16,20.79+h,-4.12,1.57,1.27,1.59,t.blocked?0xff5632:AMBER,
      .47+(d<0?t.blink:1-t.blink),.61);
  }
}
