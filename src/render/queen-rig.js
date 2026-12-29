import { TURN } from './actor-motion.js';
import { SIDES,arc,disk,oval,spike } from './rig-shapes.js';
import { queenWing } from './queen-pose.js';

const BRASS=0xb56634;
const PALE=0xfff2bb;
const NIGHT=0x102538;

function pendant(b,p,w,d) {
  const {lx:x,ly:y,lz:z}=w;
  const radius=p.dark?4.56:5.86;
  const light=p.dark?.39:1.43;
  // Double hanging yoke with a pivot pin at the leading spar.
  const pivotX=w.x*.87;
  b.segment(pivotX,w.y+.83,w.z,1.44,x,y+5.11,z,.89,p.rim,1,.91,.78,.14);
  oval(b,pivotX,w.y+.83,w.z,1.84,1.91,1.86,p.shell,.08,.65);
  disk(b,x,y,z,6.66,2.79,p.shell,.13,.56,.82);
  disk(b,x,y,z+2.72,radius,1.48,p.dark?NIGHT:0x3ac9bb,.23,.56,.64);
  arc(b,x,y,z+3.49,5.88,0,TURN,1.12,p.rim,.27,.56);
  for(const k of SIDES) {
    // Sliding louvres close to a single slit in the blackout.
    const travel=p.dark?1.93:4.48;
    b.segment(x+k*3.8,y+k*travel-1.26,z+4.77-k*travel*.54,1.01,
      x-k*3.82,y+k*travel+1.27,z+3.48-k*travel*.54,1.05,
      p.dark?BRASS:PALE,1,.85,.81,.24);
  }
  if (p.dark) {
    b.segment(x-2.31,y+.76,z+4.38,.85,x+2.31,y-.76,z+5.05,.83,p.lamp,.85,.71,.72,.92);
  } else {
    oval(b,x,y,z+4.31,3.22,3.41,1.98,p.lamp,light,.35,11);
    oval(b,x+d*.86,y+.86,z+6.24,.89,1.21,.74,PALE,1.96,.31);
  }
  spike(b,x,y-5.1,z+1.71,1.77,x+d*.42,y-10.61,z+3.84,p.rim,.22);
  if (p.active) arc(b,x,y,z+4.32,7.77,1.56,TURN*p.pulse,1.24,p.lamp,1.51,.56);
}

function lightWing(b,p,w,d,i) {
  const {rootX:rx,rootY:ry,rootZ:rz,ex,ey,ez,x,y,z}=w;
  const fill=i?0x387b99:p.dark?0x377387:0x71dcd7;
  const r=i?4.68:6.12;
  b.segment(rx,ry,rz,2.56,ex,ey,ez,r,fill,.15,1.125,.37,.21,9);
  b.segment(ex*.86,ey-.84,ez,r,x,y,z,r*.55,fill,.14,1.125,.47,.24,9);
  b.segment(rx,ry,rz+1.63,.86,ex,ey,ez+r*.82,.82,p.rim,1,.61,.71,.23);
  b.segment(ex,ey,ez+r*.81,.82,x,y,z+r*.36,.55,p.rim,1,.65,.69,.29);
  b.segment(ex,ey,ez+r*.77,.52,x*.83,y+.48,z-r*.82,.34,0x95ffff,1,.71,.44,.47);
  const tip=x+d*(i?5.96:8.16);
  spike(b,x,y,z,2.21,tip,y+2.37,z-2.46,p.rim,.33);
  if (!i) pendant(b,p,w,d);
  else {
    b.segment(x,y,z,1.8,x+d*2.66,y+4.15,z-6.11,.32,p.lamp,.88,.71,.61,.81);
    oval(b,x,y,z,1.84,1.68,1.91,p.lamp,1.11);
  }
}

function glassWing(b,p,w,d,i) {
  const {rootX:rx,rootY:ry,rootZ:rz,ex,ey,ez,x,y,z}=w;
  const lift=i?5.5:8.4;
  const deep=i?0x525998:0x3688ba;
  const pale=i?0xdfabff:0x9eefff;
  const glow=p.active?.64:.24;
  const dx=d*(i?6.13:10.27);
  // A diamond spar with counter-rotating light and dark triangular faces.
  b.segment(rx,ry,rz,1.37,ex,ey,ez,6.77,deep,1,.98,.83,.09,11);
  b.segment(ex,ey,ez,6.77,x+dx,y+lift,z-4.1,.21,pale,.91,.97,.76,glow,11);
  b.segment(rx,ry,rz+1.21,1.21,x,y,z+5.16,1.03,p.rim,.86,.68,.82,.33);
  for(let j=0;j<3;j++) {
    const q=.50+j*.19;
    const x0=rx+(x-rx)*q,y0=ry+(y-ry)*q,z0=rz+(z-rz)*q;
    const l=(i?9.38:11.71)-j*1.17;
    b.segment(x0,y0,z0,3.45,x0+dx*.67,y0+l,z0-7.21,.13,pale,.81,.96,.71,.36,11);
    b.segment(x0,y0,z0+1.57,3.16,x0+dx*.52,y0-l*.36,z0+10.41,.15,
      j===1?p.lamp:deep,.89,.98,.76,j===1?glow:.14,11);
    b.segment(x0,y0+2.8,z0+3.54,.79,x0+dx*.49,y0-l*.36,z0+10.41,.49,p.rim,1,.71,.72,.47);
  }
  oval(b,x,y,z,2.11,2.08,1.97,p.lamp,1.27);
}

export function queenWings(b,p,d) {
  for(let i=1;i>=0;i--) {
    const w=queenWing(p,d,i);
    if (p.mirror) glassWing(b,p,w,d,i);
    else lightWing(b,p,w,d,i);
  }
}

// The light source lives on the brow. The shutters and lens centre remain
// visible even when the secondary wing crosses under the crown.
export function queenCrown(b,p) {
  const h=p.h+12.79,z=p.z+11.73;
  if(p.mirror) {
    for(let i=-1;i<=1;i++) {
      const x=i*4.74;
      b.segment(x,h-1.61,z,2.61,x*1.79,h+7.57-Math.abs(i)*1.32,z-2,3.12,p.rim,.88,.99,.72,.23,11);
      b.segment(x*1.79,h+7.57-Math.abs(i)*1.32,z-2,3.12,x*2.28,h+16-Math.abs(i)*5.83,z-3.91,.06,p.lamp,.88,.96,.69,.43,11);
    }
  } else {
    disk(b,0,h+1.4,z,5.53,2.18,NIGHT,.02,.63,.75);
    arc(b,0,h+1.4,z+2,5.12,0,TURN,.96,p.rim,.46,.63);
    oval(b,0,h+1.4,z+2.43,p.dark?3.7:2.91,p.dark?1.12:3.39,1.63,p.lamp,1.43,.62,11);
    for(const d of SIDES) {
      b.segment(d*4.1,h+1.41,z,1.33,d*10.71,h+7.42,z-4.71,.78,BRASS,1,.65,.72);
      spike(b,d*10.71,h+7.42,z-4.71,1.23,d*11.6,h+13.3,z-6.22,PALE,.17);
    }
  }
}
