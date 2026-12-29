// Porcelain wings, blue-steel spine and removable weapons of the final
// citadel. Local Y is up; each piece becomes real closed geometry in the
// same joint batch as a regular enemy.
import { SIDES, oval, shell, spike, arc, disk } from './rig-shapes.js';
import { starPose, starArm } from './star-pose.js';

const NIGHT=0x11253d;
const ABYSS=0x040e20;
const CERAMIC=0xe9f6ee;
const SAPPHIRE=0x3373a6;
const EDGE=0xb0cbd3;
const GOLD=0xd99740;
const AMBER=0xffcb6a;
const LIGHT=0x8efbff;
const POLAR=0x05d8f4;

// A station is not a recoloured dot. The bridge has a shackle, the
// lighthouse has a lens and a hood, the train has two parallel rails.
function station(b,m,pose) {
  const {x,y,z,color,active,mounted}=m;
  const power=active ? 1.14+pose.charge*1.11 : .44;
  if (!mounted) return;
  const front=z+2.18;
  disk(b,x,y,z,7.02,2.15,NIGHT,0,.55);
  arc(b,x,y,z+1.11,6.77,m.angle-.51,4.75,1.02,active ? color : GOLD,active?.94:.15,.55);
  if (active) {
    arc(b,x,y,z+1.97,9.38,m.angle+Math.PI*.5,Math.PI*2*pose.charge,1.51,color,1.34,.55);
    for(const side of SIDES) {
      const u=m.angle+Math.PI*.5*side;
      const c=Math.cos(u),s=Math.sin(u);
      spike(b,x+c*8,y+s*6.91,front-s*4,1.58,x+c*12.37,y+s*10.64,front-s*6.1,
        CERAMIC,.45);
    }
  }
  if (m.bit===1) {
    arc(b,x,y,front,3.96,.19,5.32,1.47,color,power,.65);
    b.segment(x-4.3,y+.2,front,1.2,x+1,y-.1,front+1.86,1.0,AMBER,1,.85,.84,power*.8);
    arc(b,x-4.71,y+3.51,front-1.34,1.97,.41,5.93,.78,CERAMIC,.22,.62);
  } else if (m.bit===2) {
    shell(b,x,y-3.56,front+2.13,4.36,.92,1.8,CERAMIC,.32);
    oval(b,x,y+.56,front,3.3,4.43,3.4,color,power,.34);
    oval(b,x-.78,y+1.66,front+2.6,1.14,1.53,.61,CERAMIC,1.41,.22);
    b.segment(x-4.67,y+3.6,front-2.12,1.27,x+4.67,y+3.6,front-2.12,1.27,
      GOLD,1.49,.82,.74,.24);
    spike(b,x,y+4,front-2.16,2.16,x,y+9.55,front-4.33,AMBER,.67);
  } else {
    for(const side of SIDES) {
      const px=x+side*2.43;
      b.segment(px,y-4.45,front+2.25,1.37,px,y+4.51,front-1.65,1.37,
        color,1.2,1,.75,power,1);
    }
    b.segment(x-3.13,y-1.74,front+2.19,.88,x+3.11,y+1.7,front+1.2,.85,AMBER,1,1,.62,.44);
  }
}

function race(b,p) {
  const {ringY:y,ringZ:z,tilt,radius:r}=p;
  for(const m of p.stations) {
    const a=m.angle;
    const len=Math.PI*2/3-.52;
    arc(b,0,y,z,r,a+.26,len,1.86,NIGHT,0,tilt);
    arc(b,0,y,z+1.55,r+.18,a+.27,len-.02,.87,AMBER,.46,tilt);
    arc(b,0,y,z+.42,r-3.33,a+.39,len-.26,.68,SAPPHIRE,.31,tilt);
    for(const side of SIDES) {
      const c=Math.cos(a+.26*side),s=Math.sin(a+.26*side);
      b.segment(c*(r-3.88),y+s*24.78,z-s*14.43,1.07,c*(r+2.46),y+s*30.36,z-s*17.65,1.3,
        m.mounted?GOLD:EDGE,.86,1,.71,.1);
    }
    station(b,m,p);
  }
}

// Hide the dark structural spars under separate enameled scales. Wing
// tips open in pairs during a charge, then settle on an interruption.
function pinion(b,p,d) {
  const {y,z,bob,roll,open}=p;
  const sy=y+5.41+d*roll*.95;
  const spread=3.22*open;
  for(let i=0;i<3;i++) {
    const root=d*(11.18+i*1.58);
    const rootY=sy-i*2.74;
    const tx=d*(27.1+i*6.46+spread);
    const ty=sy+22.72-i*8.12+open*(5.6-i*4.64)+bob*(1.07+i*.44);
    const tz=z-7.67-i*1.18;
    const mx=root*.31+tx*.69;
    const my=rootY*.31+ty*.69;
    b.segment(root,rootY,z-2.24,3.03,mx,my,tz,4.73-i*.4,
      i===1?SAPPHIRE:CERAMIC,.39,.72,.39,.03,1);
    b.segment(mx,my,tz,4.45-i*.4,tx,ty,tz-1.86,.13,
      i===1?GOLD:CERAMIC,.43,.68,.32,.09,1);
    b.segment(root,rootY,z-.53,1.12,tx,ty,tz-.82,.22,
      i===1?LIGHT:GOLD,1,.51,.68,i===1?.74:.17);
  }
}

function arm(b,p,d,attack) {
  const {y,z,open,bob,roll}=p;
  const g=starArm(p,d,attack);
  const root=g.shoulder*d, sy=g.shoulderY;
  const elbow=d*g.elbow, hand=d*g.hx;
  const {ey,ez,hy,hz,grip}=g;
  b.segment(root,sy,z,4.42,elbow,ey,ez,3.6,SAPPHIRE,.86,.54,.63);
  oval(b,elbow,ey,ez,3.7,3.55,3.31,NIGHT,0,.81);
  b.segment(elbow,ey,ez,4.19,hand,hy,hz,3.41,CERAMIC,.95,.74,.54,0,1);
  b.segment(elbow,ey+.22,ez+3.13,1.3,hand,hy,hz+2.06,.91,GOLD,.82,.43,.91,.14);
  // A flared cuff, a recessed gem and hooked knuckles. The grasp bends
  // towards the selected station without stretching the upper arm.
  b.segment(hand,hy-.41,hz-1,4.21,hand,hy+2.14,hz+1.62,4.47,NIGHT,1,1.1875,.82,0,3);
  oval(b,hand,hy+.74,hz+4.12,1.82,2.14,1.41,grip?AMBER:LIGHT,.86+grip,.36);
  b.segment(hand,hy-.62,hz+1.07,3.88,hand-d,hy-3.05,hz+1.77,3.96,SAPPHIRE,1,.53,.73);
  for(let i=-1;i<=1;i++) {
    const q=hand+2.26*i;
    const tx=q-d*(.81+grip*1.36)+i*.33;
    const ty=hy-4.36+Math.abs(i)*.48;
    b.segment(q,hy-1.26,hz+2.41,1.08,tx,ty,hz+4.12,.99,GOLD,1,.74,.74,.18);
    b.segment(tx,ty,hz+4.12,1.03,tx-d*.73,ty-1.52+grip,hz+5.35,.73,EDGE,.84,.42,.67);
    spike(b,tx-d*.73,ty-1.52+grip,hz+5.35,.78,
      tx-d*(2.14+grip),ty-2.87+grip*2.22,hz+4.31,CERAMIC,.24);
  }
  b.segment(hand-d*3.72,hy+.16,hz+1.71,1.4,hand-d*4.81,hy-2.41,hz+4.32,.96,GOLD,1,.78,.81,.11);
  spike(b,hand-d*4.81,hy-2.41,hz+4.32,1.04,hand-d*3.38,hy-3.87,hz+5.76,CERAMIC,.18);
  for(let i=0;i<2;i++) {
    const sx=root+d*(2.86+i);
    const h=sy+1.4-i*3.81;
    b.segment(sx-d*6,h-1,z+2.76,3.78,sx+d*6,h+1.19,z-.22,3.18,
      i?EDGE:CERAMIC,1.46,.66,.53,.08,1);
    b.segment(sx-d*6,h-1.41,z+8.13,.93,sx+d*6,h+.78,z+4.96,.91,
      i?GOLD:LIGHT,1,.71,.8,i?.14:.71);
  }
}

function core(b,p) {
  const x=0,y=p.y-4,z=p.z+10.12;
  const active=p.core;
  const r=active?6.8+1.49*p.charge:6.48;
  const light=active?0xff9d31:POLAR;
  for(const d of SIDES) {
    b.segment(d*7.73,y-.84,z-4.76,2.81,d*7.44,y+.21,z,1.62,GOLD,1,1.1875,.91,.11);
    oval(b,d*7.61,y+.21,z+1.16,.83,.81,.62,LIGHT,.51);
  }
  disk(b,x,y,z,8.54,2.04,ABYSS,0,.63,-1);
  arc(b,x,y,z+1.4,8.04,0,Math.PI*2,.91,GOLD,.23,.63);
  if(active) arc(b,x,y,z+1.87,9.64,p.yaw,Math.PI*2*p.charge,1.13,AMBER,1.31,.63);
  for(let i=0;i<4;i++) {
    const a=i*Math.PI*.5;
    const c=Math.cos(a),s=Math.sin(a);
    spike(b,0,y,z+2.82,3.12,c*r,y+s*r*.86,z+2.82-s*r*.53,light,active?1.77:1.58);
  }
  oval(b,0,y,z+3.56,1.53,1.84,1.37,CERAMIC,1.28,.22);
}

function helm(b,p) {
  const h=p.y+15.33;
  const z=p.z+4;
  oval(b,0,h,z,9.14,10.48,8.85,CERAMIC,.05,.41,1);
  disk(b,0,h-.55,z+6.14,7.78,3.04,ABYSS,0,.48,-1);
  for(const d of SIDES) {
    b.segment(d*7.57,h+4.26,z+6.29,2.03,d*5.81,h-6.94,z+10.17,1.28,
      CERAMIC,.74,.75,.54,.08,1);
    b.segment(d*6.92,h+1.12,z+9.85,1.56,d*.7,h-.54,z+10.37,1.41,
      POLAR,1,.4,.54,1.68);
    b.segment(d*8.57,h+5.24,z+5.91,2.04,d*.51,h+2.25,z+10.26,1.62,
      GOLD,.75,.46,.76,.19);
    spike(b,d*6.8,h+5.63,z+5.81,2.12,d*13.74,h+11.92,z-.67,AMBER,.21);
    spike(b,d*6.73,h-.87,z+9.29,1.34,d*3.12,h-5.31,z+11.72,EDGE,.27);
  }
  spike(b,0,h+3.1,z+10.58,1.85,0,h+11.44,z+5.22,AMBER,.45);
  spike(b,0,h-.8,z+9.94,1.43,0,h-6.45,z+12.18,GOLD,.19);
}

export function morningStar(e,b,recoil) {
  const p=starPose(e,recoil);
  const {y,z,roll}=p;
  race(b,p);
  for(const d of SIDES) pinion(b,p,d);
  b.segment(0,9.44,z-3.1,3.98,0,y+7.36,z,12.36,NIGHT,.84,.6,.68,0,1);
  b.segment(0,y-18,z+2.6,5.73,0,y+7.7,z+2.14,12.12,SAPPHIRE,.7,.42,.75,0,3);
  for(const d of SIDES) {
    // Copper hinge with two long, tapered greaves and a shorter blue keel.
    for(let i=0;i<3;i++) {
      const sy=y-14.73-i*2.82;
      const sz=z+5.9-i*1.03;
      b.segment(d*(8.11-i*.82),sy+2.26,sz-2.15,1.86,d*.56,sy,sz+3.66,1.32,
        i===1?GOLD:EDGE,.85,.72,.72,.11);
    }
    const leg=d*6.21;
    const tip=d*(11.1+p.open*3.52)+roll*2.3;
    b.segment(leg,y-12,z,4.57,tip,8.21+p.bob*d,z+7.48,.26,CERAMIC,.7,.7,.55,0,1);
    b.segment(leg,y-13,z+3,1.24,tip,9.12+p.bob*d,z+10.1,.23,GOLD,1,.56,.75,.21);
    b.segment(d*3.45,y-14,z+1.28,2.94,d*2.91,10.65,z+8.68,.24,SAPPHIRE,.92,.59,.55,.14);
    b.segment(d*11.7,y+7.42,z+2.14,4.53,d*2.51,y+1.14,z+9.12,2.17,
      CERAMIC,.86,.68,.58,.11,1);
    for(let i=0;i<2;i++) {
      b.segment(d*10.74,y+.62-i*5,z+5.82,1.4,d*5.61,y-3.63-i*5,z+8.53,1.02,
        GOLD,1,.66,.77,.17);
    }
    const jet=d*(4.44+roll*.4);
    oval(b,jet,10.73+p.bob,z+9.94,2.12,1.23,2.61,LIGHT,.92,.52);
    spike(b,jet,10.28+p.bob,z+9.94,1.71,jet+roll*.81,4.22+p.bob*d,z+11.46,LIGHT,.98);
    arm(b,p,d,e.pose.attack);
  }
  core(b,p);
  helm(b,p);
}
