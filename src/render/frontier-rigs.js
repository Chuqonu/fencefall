// Campaign finale attachments. All poses use the same movement and attack
// clocks as the underlying enemy, with charge driven by live battle rules.
import { TURN } from './actor-motion.js';
import { SIDES, oval, shell, spike, arc, disk } from './rig-shapes.js';

const MIDNIGHT = 0x161931;
const OBSIDIAN = 0x09091c;
const BRASS = 0xcd9046;
const SUN = 0xffc359;
const MOON = 0xa9e6ff;

// Black lunar disk crossing a live sun. Before half health the Inverter
// powers the rim. In the last phase two firing arcs close on the gap.
function corona(b, x, y, z, phase, f) {
  const {last, charge} = f;
  const spin = Math.sin(phase)*.08;
  const hot = last ? 0xff634b : SUN;
  const cold = last ? 0xffefb8 : MOON;
  const offset = last ? 4.7-4.18*charge : 7.18-4.6*charge;
  const tilt = .38;
  disk(b,x,y,z,25.18,1.94,hot,1.66+charge,tilt);
  disk(b,x+offset,y+.5,z+3.22,22.45+charge*1.39,1.37,OBSIDIAN,0,tilt,-1);
  arc(b,x+offset,y+.5,z+3.55,22.51+charge*1.39,1.65,2.48,.31,cold,.61,tilt);
  // Alternating dark teeth and bright interval markers on a broken astrolabe.
  for(let i=0;i<8;i++) {
    const a=i*TURN/8+spin;
    const glowing = last && i < Math.floor(8*charge);
    const tx=Math.cos(a), ty=Math.sin(a);
    const extension = 30.25+(i%2 ? 1.33 : 4.82);
    arc(b,x,y,z+1.33,28.4,a+.09,.61,1.04,glowing ? hot : BRASS,glowing ? 1.83 : .08,tilt);
    spike(b,x+tx*26.62,y+ty*24.66,z-ty*9.46,1.76,
      x+tx*extension,y+ty*extension*.93,z-ty*extension*tilt,glowing ? hot : cold,.35);
  }
  if (last) {
    for(const side of SIDES) {
      const a = side>0 ? Math.PI*.5 : -Math.PI*.5;
      arc(b,x,y,z+1.86,31.92,a,Math.PI*charge,1.22,hot,1.86,tilt);
    }
  } else {
    arc(b,x,y,z+2.36,26.05,.72+spin,3.99,1.18,cold,.89,tilt);
  }
}

// The Sun Eater is a hovering reliquary. The outer wedges, shroud and
// crescent mask are separate volumes, including the black eclipse itself.
export function sunEater(e,b,recoil) {
  const f=e.pose.finale;
  const {attack,cycle,motion}=e.pose;
  const a=cycle*TURN;
  const breathe=Math.sin(a)*motion;
  const lateral=Math.cos(a)*motion;
  const y=34.9+breathe*1.94-attack*2.62-recoil*1.7;
  const z=attack*5.3-recoil*3.14;
  const coat=f.last ? 0x492047 : 0x312958;
  const trim=f.last ? 0xff7143 : MOON;
  const gold=f.last ? 0xef8140 : BRASS;
  const energy=f.exposed ? 0xffffff : trim;
  const open=f.last ? 1+f.charge*.72 : f.charge*.24;
  corona(b,0,y+11,z-17,a,f);
  // Inverted tapered cloak, with independently lagging torn hem plates.
  b.segment(lateral,5,z-3,6.7,0,y+12,z-4,16.2,0x211338,.62,.55,.16,0,2);
  for(const d of SIDES) {
    for(let i=0;i<3;i++) {
      const x=d*(7.43+i*5.74);
      const end=5.24+3.44*(i%2)+d*lateral;
      const px=x+d*(1.5+i*1.26)+Math.sin(a-i*.78)*motion*2.46;
      b.segment(x,y+4,z-2.4,6.05,px,end,z-4.1-i*1.05,.66,coat,.36,.64,.25,0,2);
      b.segment(x+d*3.52,y+2,z-1.7,.95,px,end,z-3.82-i*.91,.22,gold,.36,.16,.83,.06);
    }
  }
  b.segment(0,y-21,z+1.3,4.25,0,y+9.23,z+1.94,13.6,MIDNIGHT,.76,.61,.78,0,4);
  for (const d of SIDES) {
    // Brass ribs sweep toward the solar aperture in the breastplate.
    for(let i=0;i<3;i++) {
      b.segment(d*(12.8-i),y+3.41-i*4.92,z+5.02,1.33,
        d*3,y+.53-i*4.91,z+11.04,.84,gold,.82,.66,.84,.04);
    }
    const sx=d*16.48;
    const sy=y+6.46+d*lateral;
    const elbowX=d*(22.5+open*2.1);
    const elbowY=y-4.46-attack*2.17+open*2.35;
    const wristX=d*(22.47+open*3.11);
    const wristY=y-15+open*7.41+attack*5.61+breathe*d;
    const wristZ=z+12.71+attack*7.53;
    b.segment(sx,sy,z,4.74,elbowX,elbowY,z+3.12,3.18,coat,.84,.22,.28);
    oval(b,elbowX,elbowY,z+3.18,3.27,3.11,3.06,MIDNIGHT,0,.72);
    b.segment(elbowX,elbowY,z+3.12,3.65,wristX,wristY,wristZ,2.84,gold,.94,.72,.75,0,3);
    oval(b,wristX,wristY,wristZ,3.24,3.7,3.47,OBSIDIAN,0,.82);
    oval(b,wristX,wristY+.54,wristZ+2.81,1.76,1.67,1.03,energy,1.41+f.charge);
    arc(b,wristX,wristY+.17,wristZ+1.8,3.89,-.72,4.91,.69,gold,.07,.58);
    if (f.last) arc(b,wristX,wristY+.17,wristZ+2.54,5.69,Math.PI,TURN*f.charge,.52,energy,1.08,.58);
    for(let i=-1;i<=1;i++) {
      const px=wristX+i*2.12;
      const bendY=wristY-4.11+open;
      const bendX=px+i*.63-d*.71;
      b.segment(px,wristY-1.18,wristZ+1.18,.84,bendX,bendY,wristZ+3.5,.69,gold,.79,.34,.83);
      spike(b,bendX,bendY,wristZ+3.5,.71,bendX-d*1.45,wristY-8.07+Math.abs(i)*1.44+open,
        wristZ+6.21,energy,.38);
    }
    // Three layers of crescent-shaped pauldron plates, their edges line
    // up like a segmented shell with the elbow swinging underneath.
    for(let i=0;i<3;i++) {
      const x=sx+d*i*1.33;
      const h=sy+3-i*2.61;
      b.segment(x-5,h,z+1,3.42,x+5,h+1.08*d,z+.1,3.1,i ? MIDNIGHT : coat,1.72,.71,.71,0,3);
      b.segment(x-5,h-.83*d,z+5.86,.83,x+5,h+.83*d,z+5.47,.92,i===1 ? trim : gold,.95,.41,.81,i===1 ? .86 : .13);
    }
    spike(b,sx+d*3,sy+1.42,z+.75,3.76,sx+d*(7.8+open*1.72),sy+13.62,z-3.28,gold,.08);
    arc(b,sx,sy+.53,z+3.63,6.58,d<0 ? .87 : .18,2.12,.83,gold,.14,.51);
    for(let i=0;i<3;i++) oval(b,sx+(i-1)*3,sy+1.63,z+5.91,.53,.62,.63,BRASS,.14,.72);
  }

  // Crescent-shaped reactor, with an independent foreground shadow.
  const aperture=y-5.48;
  disk(b,0,aperture,z+10,7.95,2.56,OBSIDIAN,0,.38,-1);
  disk(b,0,aperture,z+12.51,6.72,1.32,energy,1.76+f.charge,.38);
  disk(b,1.88+f.charge*1.76,aperture+.25,z+14.85,6.44,.86,OBSIDIAN,0,.38,-1);
  arc(b,0,aperture,z+13.24,7.81,-.93,5.15,.86,BRASS,.11,.38);

  const face=y+15.82;
  const front=z+8.47;
  oval(b,0,face,z+2.24,11.53,12.63,9.76,coat,0,.34,2);
  disk(b,0,face,front+2,8.82,4.23,OBSIDIAN,0,.32,-1);
  for(const d of SIDES) {
    b.segment(d*8.57,face+3.27,front+1.64,2.32,
      d*7.71,face-7.04,front+4.71,1.12,BRASS,.8,.54,.94);
    b.segment(d*7.47,face+7.64,front+2.24,1.72,
      d*.48,face+4.32,front+5.58,1.41,gold,.9,.48,.73,.12);
    b.segment(d*7.46,face+1.61,front+5.28,.77,d*2.2,face-.26,front+6.25,1.07,energy,1,.27,.79,2.64);
    b.segment(d*5.87,face-2.84,front+5.74,.78,d*2.11,face-5.06,front+6.27,.52,gold,.77,.23,.92,.07);
    spike(b,d*6.67,face+6.31,front+2.06,2.52,d*11.31,face+13.55+open*1.6,front-3.12,gold,.24);
  }
  arc(b,0,face+.64,front+.87,10.11,.1,2.96,.65,BRASS,.14,.44);
  arc(b,0,face+6.56,front+3.85,3.31,.38,2.36,.48,BRASS,.06,.44);
  oval(b,0,face+6.53,front+5.29,1.61,2.42,1.02,energy,.81+f.charge*2.1);
  spike(b,0,face-1.71,front+5.15,1.64,0,face-7.23,front+7.11,gold,.12);

  // The displaced shards orbit the upper body rather than crossing its
  // face. Their tips turn from ice white to amber when the salvo arms.
  for(let i=0;i<4;i++) {
    const u=a+TURN*i/4;
    const x=Math.cos(u)*33.54;
    const h=y-7.65+Math.sin(u)*9.18;
    const depth=z+Math.sin(u)*24.16;
    b.segment(x,h-5.52,depth,.19,x,h,depth,2.19,coat,1,.94,.81);
    spike(b,x,h,depth,2.19,x,h+5.24,depth,i%2 ? trim : gold,.74);
  }
}

// The heavy customs gate is a moving lock. Each bank contains six real
// plates. Removing them exposes the central regulator without hiding the
// original Warden's helmet or confusing the remaining plate count.
export function gateHalf(e,b,side,cx,y,z,rail,shoulderX,shoulderY,shoulderZ) {
  const {stacks,last,warning,charge}=e.pose.finale;
  const light=last ? 0xff7448 : 0xffc64f;
  const blue=0x365576;
  const steel=0x758ca4;
  // Cast-steel reinforcing webs, illuminated strips and the half lock.
  for(const end of SIDES) {
    const px=cx+side*1.3;
    b.segment(px+side*9.9,y+end*16,z+2.73,1.34,px-side*8.52,y+end*12.15,z+4.28,1.42,
      steel,.68,.94,.85);
    b.segment(px+side*9.25,y+end*15.5,z+3.64,.41,px-side*8.52,y+end*11.58,z+5.31,.54,
      light,.72,.94,.82,.61);
  }
  const start=side>0 ? -Math.PI*.5 : Math.PI*.5;
  const dx=side*(.7+rail);
  arc(b,dx,y,z+5.8,9.37,start,Math.PI,2.23,light,.05,.12);
  arc(b,dx,y,z+6.4,6.54,start+.11,Math.PI-.22,.81,0x67e8ff,.92,.12);
  for(let i=0;i<3;i++) {
    const angle=start+.31+i*1.23;
    oval(b,dx+Math.cos(angle)*9.25,y+Math.sin(angle)*9.25,z+8.01,.86,.91,.93,MIDNIGHT,0,.84);
  }
  if (side===1 && charge>.94) {
    disk(b,0,y,z+6.2,5.47,1.54,OBSIDIAN,0,.12);
    shell(b,0,y+1,z+8.05,1.75,1.96,.81,light,1.46);
    shell(b,0,y-1,z+8.02,.83,1.49,.69,light,1.51);
  }
  const edge=cx+side*6.65;
  shell(b,edge,y,z+3.87,3.16,12.47,.98,OBSIDIAN);
  for(let i=0;i<6;i++) {
    const lit=stacks>i*2+(side>0?1:0);
    const py=y+9.75-3.9*i;
    shell(b,edge,py,z+4.94,2.57,1.49,.69,lit ? light : 0x384664,lit ? .71 : 0,.75);
  }
  // The bridge towers charge from below before the retaliation.
  shell(b,shoulderX+side*4,shoulderY+15.63,shoulderZ-3,5.21,10.16,6.08,blue,0,.74,3);
  shell(b,shoulderX+side*4,shoulderY+24.52,shoulderZ-3,5.76,2.02,6.21,steel,0,.74,4);
  for(let i=0;i<2;i++) {
    const x=shoulderX+side*(1.34+i*5.31);
    shell(b,x,shoulderY+27.56,shoulderZ-3.1,1.71,2.06,4.94,blue);
  }
  const beacon=warning>.72 ? 0xff4734 : light;
  for(let i=0;i<3;i++) {
    const lit=warning>(i+.34)/3;
    shell(b,shoulderX+side*5,shoulderY+16.7+i*2.34,shoulderZ+3.3,3.47,.63,.81,
      lit ? beacon : MIDNIGHT,lit ? 1.65 : .09);
  }
}

export function gateCore(e,b,x,y,z) {
  const {charge,warning}=e.pose.finale;
  const color=charge<.01 ? 0x79ffdd : warning>.65 ? 0xff4739 : 0xffb842;
  disk(b,x,y,z,8.38,1.76,MIDNIGHT);
  arc(b,x,y,z+1.7,7.1,0,TURN,1.13,0x7994ab,0);
  arc(b,x,y,z+2.1,5.52,.62,4.92,.82,color,1.53);
  disk(b,x,y,z+2.91,3.52,1.14,color,1.48);
}

// A pressure gauge sits inside a brass compass above the navigator's eyes.
// The pointer crosses the dial as the surge approaches. Side fins fan out
// and expose glowing guide vanes at high tide.
export function pilotRig(e,b,h,z) {
  const {charge,last}=e.pose.finale;
  const tilt=.48;
  const phase=e.pose.cycle*TURN;
  const light=last ? 0x6fffd4 : 0x6bf1ff;
  const bronze=0xba8851;
  const cy=h+15.62;
  const front=z+15.4;
  for(const d of SIDES) {
    const x=17.27*d;
    const outer=d*(30.55+2.48*charge);
    const y=h+14.52+Math.sin(phase+.42*d)*1.42*e.pose.motion;
    // Double ribs anchor the triangular diving planes to the mantle.
    b.segment(x,h+5.41,z-2.15,5.73,outer,y+11.24+4.7*charge,z-13.51,1.27,0x148392,.53,.46,.38,0,7);
    b.segment(x,h+6.23,z-3,4.7,outer+2*d,y+2.42,z-11,1.17,0x49c8be,.68,.36,.26,.19,7);
    b.segment(x,h+9.22,z-2.3,1.11,outer,y+11.24+4.7*charge,z-13.51,.66,bronze,.81,.65,.83);
    spike(b,outer,y+8.91+4.7*charge,z-12,1.86,outer+d*1.26,y+15.53+5.41*charge,z-14,light,.67);
    for(let i=0;i<3;i++) {
      const x0=x+d*(2.54+i*2.77);
      const y0=h+9.53+i*3.33;
      const z0=z-2-i*2;
      b.segment(x0,y0,z0,1.02,x0+d*(2.41+i*.72),y0-5.17,z0,1.06,light,1,.51,.52,.4+charge*1.02);
    }
    const buoy=30.22*d;
    const by=13.9+Math.sin(phase+d*1.23)*2.26;
    b.segment(buoy,by-8,z+14.6,.63,buoy,by+8,z+15.44,.38,bronze);
    oval(b,buoy,by,z+14.88,2.21,4.26,2.14,bronze,0,.83);
    oval(b,buoy,by+3.72,z+14.88,1.58,2.42,1.75,light,1.48);
  }
  disk(b,0,cy,front,10.51,2.31,0x102837,0,tilt);
  arc(b,0,cy,front+2.31,10.35,0,TURN,1.37,bronze,.12,tilt);
  arc(b,0,cy,front+2.6,8.67,-2.23,4.47,.57,light,.48,tilt);
  arc(b,0,cy,front+3.31,12.6,.16,Math.PI*.89*charge,1.11,light,1.66,tilt);
  for(let i=0;i<8;i++) {
    const a=i*TURN/8;
    const x=Math.cos(a), y=Math.sin(a);
    const len=i%2===0?6.15:7.4;
    b.segment(x*len,cy+y*len*.9,front+3.1-y*len*tilt,.56,
      x*9,cy+y*8.1,front+3.1-y*9*tilt,.38,0xffcf87,.88,.42,.78,.12);
  }
  const a=2.64-2.29*charge+.18*Math.sin(phase)*e.pose.motion;
  const x=Math.cos(a), y=Math.sin(a);
  spike(b,0,cy,front+4.14,1.74,x*8.82,cy+y*7.96,front+4.14-y*8.82*tilt,0xff7139,1.43);
  spike(b,0,cy,front+4.19,1.61,-x*7.27,cy-y*6.54,front+4.19+y*7.27*tilt,light,.98);
  oval(b,0,cy,front+5.37,1.38,1.38,1.52,0xffe8bd,.44,.89);
}

function crystal(b,x,y,z,rx,ry,dx,color,glow=.3) {
  b.segment(x-dx,y-ry,z-.12,.1,x,y,z,rx,color,.86,.88,.79,glow);
  b.segment(x,y,z,rx,x+dx,y+ry,z+.12,.1,color,.86,.88,.79,glow);
  b.segment(x,y,z+rx*.81,.43,x+dx,y+ry,z+.24,.08,0xdbf6ff,1,.64,.82,glow*.7);
}

// The Inverter is formed by two opposing, floating halves. Its four
// satellite prisms physically illuminate with repeated hits of one type.
export function inverter(e,b,recoil) {
  const f=e.pose.finale;
  const {cycle,motion,attack}=e.pose;
  const a=cycle*TURN;
  const y=33.32+Math.sin(a)*motion*2.49+attack*2.51;
  const z=attack*2.25-recoil*3.41;
  const core=f.exposed ? 0xfff1bb : f.tint;
  const split=f.exposed ? 5.55 : .32;
  const pink=0xf64cda;
  const blue=0x43e9ff;
  for (const d of SIDES) {
    const x=d*(6.46+split);
    const body=d>0 ? 0x402560 : 0x184977;
    const trim=d>0 ? pink : blue;
    // The pale upper and dark lower shell glide past one another.
    b.segment(x*.67,y-23.67,z-1,.67,x,y+1,z,10.25,body,1.11,.74,.76,0,5);
    b.segment(x,y+1,z,10.25,x*1.29,y+22,z-1,3.75,0x4d6389,.95,.82,.88,0,3);
    b.segment(x*1.44,y+20,z+3,1.52,x*1.65,y+7,z+8,.98,trim,.72,.88,.73,.66);
    const lift=y+12.3+Math.sin(a+d*1.3)*2.76*motion;
    crystal(b,d*(23.65+split*.32),lift,z-5.3,5.43,14.86,d*4.5,body,.08);
    crystal(b,d*(24.5+split*.32),lift+.16,z-.4,1.74,7.77,d*2.38,trim,.88);
    // Paired phase tracks. Only the connected coils light up.
    arc(b,0,y,z+11.21,18.72+split,d<0 ? 1.81 : -1.33,2.66,1.72,body,.07,.54);
    arc(b,0,y,z+12.41,18.72+split,d<0 ? 1.81 : -1.33,2.66,.81,trim,1.26,.54);
    b.segment(d*(2.47+split),y+14.21,z+9.61,1.16,d*(9.94+split),y+17.3,z+7.41,1.63,trim,.76,.52,.61,1.95);
    spike(b,d*6.17,y+19,z-1,2.42,d*11.26,y+31.53,z-2.4,trim,.64);
    spike(b,d*3.17,y-12.13,z,2.78,d*7.19,y-27.45,z-2,trim,.46);
  }
  disk(b,0,y,z+11.68,12.29,2.49,OBSIDIAN,0,.35,-1);
  arc(b,0,y,z+13.61,11.68,0,TURN,.92,0xaecff1,.21,.35);
  crystal(b,0,y+.34,z+15.48,f.exposed ? 4.35 : 6.53,8.92,0,core,f.exposed ? .47 : .81);
  for(const d of SIDES) {
    b.segment(d*5.23,y-.27,z+19.86,.51,0,y+8.72,z+15.66,.41,0xe4edff,.63,.62,.88,.29);
    b.segment(d*5.23,y-.27,z+19.86,.64,0,y-8.63,z+15.64,.46,0x4e2769,.83,.62,.76);
    b.segment(d*26.18,y+6.54,z-1.56,1.11,d*16.2,y+1.42,z+1,.89,0x696597,1,.43,.78);
  }
  // Element-specific core and count are redundant cues for colour blindness.
  for (let i=0;i<4;i++) {
    const angle=-Math.PI*.84+i*Math.PI*.224;
    const x=Math.cos(angle)*20.1;
    const h=y+Math.sin(angle)*17.44;
    const depth=z+13-Math.sin(angle)*10.73;
    const energized=i<f.stacks;
    crystal(b,x,h,depth,2.47,4.28,0,energized ? core : 0x334461,energized ? 1.16 : .05);
  }
  if (f.warning>0) {
    arc(b,0,y,z+14.47,14.81,.5*Math.PI,f.warning*TURN,1.12,0xff6f22,1.88,.35);
  }
}

export function cliffGunner(e,b,y) {
  const f=e.pose.finale;
  const {attack,cycle,motion}=e.pose;
  const {charge}=f;
  const brace=charge>0 ? Math.min(1,.14+charge*3.2) : 0;
  const scanner=Math.sin(cycle*TURN)*motion*4.1;
  const gunmetal=0x323c4a;
  const green=0x5f7755;
  const band=0xe8793b;
  const hot=f.last || charge>.68 ? 0xff512f : 0xffb94c;
  const steel=0x8b9da0;
  shell(b,0,y-6,1,18.44,15.29,18.78,green,0,.78,4);
  shell(b,0,y+8,-1,15.42,9.11,12.18,gunmetal,0,.85,3);
  // Angled upper glacis. The scan strip is proud of the hull so the
  // high rampart camera can see it between both gun assemblies.
  shell(b,0,y+5,18.47,10.83,4.12,2.33,gunmetal,0,.78,3);
  shell(b,0,y+5,21.08,9.31,2.41,.84,OBSIDIAN);
  shell(b,0,y+5.4,22.13,8.31,1.01,.71,0xb82722,.98);
  shell(b,scanner,y+5.4,22.81,2.67,.8,.58,0xffecc3,1.64);
  shell(b,0,y+14,9.81,7.31,2.65,4.46,0x515e56,0,.84,3);
  shell(b,0,y+16,7.16,4.61,1.58,4.47,gunmetal,0,.84,4);
  for(const side of SIDES) {
    b.segment(side*15.66,y+4,16.21,1.31,side*7.52,y+13.72,10.28,1.18,steel,.63,.72,.84);
    for(let i=0;i<3;i++) {
      const vx=side*(11+i*2.47);
      b.segment(vx,y+6.96,17.36,.58,vx+side*1.6,y+1.72,20.21,.63,steel,.7,.61,.76);
    }
    oval(b,side*11.29,y-11.61,23.09,.77,.77,.77,steel,0,.9);
  }
  shell(b,0,y-6,19.27,12.51,5.32,1.78,gunmetal,0,.96,3);
  shell(b,0,y-15,19.31,18.3,3.87,3.37,band,0,.79);
  for(let i=-2;i<=2;i++) {
    const x=i*6.6;
    b.segment(x-1.99,y-18.12,22.8,1.32,x+1.99,y-11.72,22.8,1.32,MIDNIGHT,.31,.89,.76);
  }
  // Paired hydraulic braces spread under recoil. A separate muzzle stage
  // slides out as the spotter transmits its target.
  for (const d of SIDES) {
    const x=d*14;
    const sx=x+scanner*.29;
    const bx=d*(16.31+charge*3.61);
    const by=y+26.6+charge*7.17-attack*1.42;
    const bz=18.45+charge*4.28-attack*4.61;
    const fx=d*(26.45+brace*5.53);
    b.segment(d*17.3,y+2,7,3.64,fx,9.86,14,2.64,steel,.91,.92,.83);
    shell(b,fx,7.23,15,3.84,5.82,6.23,green,0,.89,3);
    shell(b,fx,2.12,18,4.71,1.76,5.53,gunmetal);
    shell(b,fx,7.23,21.51,2.77,1.11,.66,band,.34);
    shell(b,d*13.92,y-5,18.24,3.32,3.29,2.56,gunmetal);
    oval(b,d*13.92,y-4,20.53,2.17,2.03,1.93,hot,1.39);
    shell(b,sx,y+14,-4,7.44,7.52,8.16,green,0,.84,4);
    b.segment(sx,y+14,-5,6.61,bx,by,bz,4.8,gunmetal,1,.57,.88,0,3);
    for(let i=0;i<3;i++) {
      const t=.28+i*.19;
      const cx=sx+(bx-sx)*t;
      const cy=y+14+(by-y-14)*t;
      const cz=-5+(bz+5)*t;
      disk(b,cx,cy,cz,7.13-i*.19,2.34,i===1 ? band : steel,0,.58,.88);
    }
    const pitch=(by-y-14)/(bz+5);
    disk(b,bx,by,bz,7.12,3.29,green,0,pitch,.86);
    disk(b,bx,by+pitch*2.55,bz+2.55,5.53,1.15,OBSIDIAN,0,pitch,-1);
    arc(b,bx,by+pitch*3.1,bz+3.1,5.53,0,TURN,.85,steel,.16,pitch);
    const aperture=1.42+2.21*charge;
    disk(b,bx,by+pitch*4.16,bz+4.16,aperture,.73,hot,.38+charge*1.64,pitch);
    disk(b,bx,by+pitch*5.1,bz+5.1,aperture*.42,.47,0xffe9b4,.48+charge,pitch);
    arc(b,bx,by+pitch*4.26,bz+4.26,7.28,-Math.PI*.5,TURN*charge,1.04,hot,1.86,pitch);
    // A pitched compact rangefinder, distinct from the hull's scanner.
    b.segment(d*5,y+13,0,1.17,d*5,y+29,0,.78,gunmetal);
  }
  shell(b,0,y+26,0,6.47,3.18,3.15,green,0,.76,3);
  shell(b,0,y+26,3.44,4.53,1.12,.75,hot,1.5+charge);
}

// Salt crystals remain cold white at the edges. The cast-iron furnace
// opens its shutters to reveal the charge, then cools to a blue pilot flame.
export function furnaceRig(e,b,x,y,z) {
  const f=e.pose.finale;
  const heat=f.charge;
  const core=heat>.74 ? 0xff3e19 : heat>.33 ? 0xff941f : 0x8bf4ff;
  const basalt=0x3b2730;
  const salt=0xb0ddee;
  const hot=0xff9a37;
  for (const d of SIDES) {
    const shoulder=x+d*17;
    for(let i=0;i<3;i++) {
      const shift = (i-1)*4.73;
      const cx=shoulder+shift*d;
      const cy=y+18+i*1.33;
      const cz=z-11-i*2;
      const rise=i===1 ? 12.83 : 7.82;
      crystal(b,cx,cy,cz,3.54,rise,d*(i+.6),salt,.24+heat*.14);
      b.segment(cx-1.6*d,cy-3,cz+3.13,.84,cx+1.42*d,cy+rise*.48,cz+3.73,.47,
        core,.91,.76,.83,.37+heat);
    }
    const tube=x+d*14.1;
    shell(b,tube,y,z,3.14,9.36,3.74,basalt,0,.92,3);
    for(let i=0;i<5;i++) {
      const active=heat>(i+.44)/5;
      shell(b,tube,y-5.74+i*3.14,z+4.18,1.94,.81,.34,active ? hot : 0x595c67,active ? 1.29 : 0);
    }
  }

  const tilt=.47;
  const r=8.34;
  disk(b,x,y,z,r+2.12,2.91,basalt,0,tilt,.85);
  disk(b,x,y,z+2.42,r,1.54,core,.66+heat*1.19,tilt);
  disk(b,x,y,z+3.61,1.57+heat*2.17,1.66,0xffedc2,.86+heat*1.31,tilt);
  arc(b,x,y,z+3.1,r+1.32,0,TURN,1.06,0xb47646,.18,tilt);
  const count=8;
  for(let i=0;i<count;i++) {
    const a=i*TURN/count;
    const u=a+heat*.63-.54;
    const inside=2.54+heat*3.68;
    const dy=Math.sin(a)*r, ty=Math.sin(u)*inside;
    b.segment(x+Math.cos(a)*r,y+dy*.9,z+4.4-dy*tilt,2.3,
      x+Math.cos(u)*inside,y+ty*.9,z+5.3-ty*tilt,1.12,basalt,.39,.92,.91,0,3);
    oval(b,x+Math.cos(a)*(r+1.43),y+dy,z+4.14-dy*tilt,.83,.83,.83,0x9e938a,.17,.84);
  }
  arc(b,x,y,z+3.89,r+3.22,-Math.PI*.5,heat*TURN,1.05,core,1.76,tilt);
}
