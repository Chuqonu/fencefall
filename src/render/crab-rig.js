// S310 River Works. Counter-rotating steel pincers, carapace guard plates,
// six staggered piston legs and a vulnerable, glass-covered boiler.
import { TURN } from './actor-motion.js';
import { SIDES,oval,shell,arc,disk,spike } from './rig-shapes.js';
import { crabPose,crabClaw,crabLeg } from './crab-pose.js';

const RED=0xc84129;
const ORANGE=0xff8840;
const RUST=0x87362c;
const IRON=0x466072;
const BLUE=0x163043;
const DARK=0x0d1725;
const WHITE=0xfde8af;
const STEEL=0xc1d5dc;

function leg(b,j,d) {
  const {sx,sy,sz,kx,ky,kz,fx,fy,fz}=j;
  const mx=kx*.46+fx*.54,my=fy*.61+ky*.39,mz=kz*.46+fz*.54;
  b.segment(sx,sy,sz,4.71,kx,ky,kz,2.88,RUST,.87,.78,.76);
  b.segment(sx,sy+2.21,sz,2.96,kx,ky+2.32,kz,2.24,ORANGE,.76,.79,.72,.05);
  oval(b,kx,ky,kz,4.26,4.22,4.48,IRON,.05,.81);
  b.segment(kx,ky,kz,3.14,mx,my,mz,1.89,RED,.84,1.1875,.68,.06);
  b.segment(kx+d*1.25,ky,kz+2.61,1.31,mx+d*1.58,my+1.04,mz+1.41,.74,STEEL,.84,.85,.72);
  b.segment(kx,ky-2.04,kz,1.96,kx+d*1.13,ky+4.69,kz,1.26,ORANGE,.86,.76,.54,.09);
  b.segment(mx,my,mz,2.47,fx,fy,fz,.58,BLUE,.96,.84,.72);
  b.segment(mx,my*.64+fy*.36,mz*.64+fz*.36,1.56,fx,fy,fz,.45,WHITE,.79,.62,.63,.11);
  b.foot?.(fx,fz,.81,fy-.58);
}

function claw(b,p,j,d) {
  const {sx,sy,sz,ex,ey,ez,cx,cy,cz,gape,tip,tipZ,hooked}=j;
  const accent=hooked?p.heat:ORANGE;
  b.segment(sx,sy,sz,5.62,ex,ey,ez,4.57,DARK,.94,.78,.72);
  b.segment(sx,sy+2.73,sz,4.04,ex,ey+3.66,ez,3.75,RED,1,.84,.61);
  b.segment(ex,ey,ez,4.78,cx,cy,cz,4.22,IRON,.89,1.1875,.66);
  b.segment(ex+d*1.67,ey+2.64,ez,2.55,cx+d*2,cy+2.86,cz,1.67,STEEL,1,.57,.83);
  oval(b,cx,cy,cz,7.54,8.21,7.42,RED,.06,.53);
  // Broad fixed outer shell with a tapered, inward-curving porcelain tip.
  const ox=cx+d*7.94;
  const tx=cx+d*(1.78+gape*.44);
  b.segment(cx+d*3.31,cy-2.7,cz,5.44,ox,cy+8.65,cz,5.28,ORANGE,.93,.71,.61,.08);
  b.segment(ox,cy+7.68,cz,5.76,ox-d*1.24,tip-4.63,tipZ-1.81,3.12,RED,1,.68,.56,.11);
  b.segment(ox-d*1.25,tip-6.07,tipZ-1.62,3.62,tx,tip+2.81,tipZ,.09,WHITE,.81,.57,.63,.19);
  b.segment(ox+d*3.46,cy+5.94,cz+2.07,1.81,ox+d*1.58,tip-4.03,tipZ+1.66,1.46,ORANGE,1,.53,.61,.14);
  for(let n=0;n<3;n++) {
    const y=cy+6.12+n*3.86;
    spike(b,ox-d*3.56,y,cz+1.84,1.64,ox-d*6.44,y+2.83,cz+2.81,STEEL,.07);
  }
  // Pivoting inner jaw. The cable lug is trapped between the two tips.
  const ix=cx-d*5.42;
  const flex=cx-d*(.34+gape);
  b.segment(cx-d*2.42,cy+1,cz+.83,4.37,ix,cy+8.69,cz+3.63,3.69,RUST,1,.75,.65);
  b.segment(ix,cy+7.68,cz+3.63,4.21,flex,tip-6.17,tipZ+1.13,2.19,ORANGE,1,.71,.65,.08);
  b.segment(flex,tip-6.99,tipZ+1.13,2.44,tx-d*gape,tip+.37,tipZ+.81,.07,WHITE,.76,.66,.74,.21);
  disk(b,cx,cy+.04,cz+5.84,4.75,1.82,BLUE,.04,.51,.71);
  disk(b,cx,cy,cz+7.29,3.12,.91,IRON,.02,.51,.72);
  arc(b,cx,cy,cz+7.36,3.62,-.38,4.98,.73,accent,hooked?1.42:.38,.49);
  oval(b,cx,cy,cz+8.16,1.56,1.58,.83,accent,hooked?1.65:.45,.63);
  if (hooked) {
    const {pinX:x,pinY:y,pinZ:z}=j;
    disk(b,x,y,z,3.74,1.04,BLUE,.07,.36,.74);
    arc(b,x,y,z+1.1,3.54,0,TURN,1.2,0xff8d37,1.22,.36);
    oval(b,x,y,z+1.37,1.74,1.99,.88,p.heat,1.61,.55);
    b.tow?.(x,y,z+1.81);
  }
}

function pod(b,p,d) {
  const {x,h,z}=p;
  const eyeX=x+d*(7.33+p.drive*.63);
  const eyeY=h+16.46+p.roll*d*.67-p.strike*2.26;
  const eyeZ=z+11.91;
  b.segment(x+d*4.38,h+6.78,z+7.74,3.38,eyeX,eyeY,eyeZ,2.32,BLUE,1,1.1875,.85);
  oval(b,eyeX,eyeY,eyeZ,4.94,4.72,4.63,ORANGE,.12,.61);
  disk(b,eyeX,eyeY+.55,eyeZ+3.29,3.96,2.04,BLUE,.06,.64,.66);
  const light=p.side?0xffda49:0x7efff5;
  disk(b,eyeX,eyeY+.55,eyeZ+4.61,2.73,1.65,light,.94,.64,.32);
  oval(b,eyeX,eyeY+1.33,eyeZ+6.41,.92,1.41,.72,DARK,0,.23);
  b.segment(eyeX-d*3.77,eyeY+2.59,eyeZ+6.31,1.03,eyeX+d*5.64,eyeY+5.34,eyeZ+3.48,2.3,
    RED,.77,.81,.59,.13);
  b.segment(eyeX-d*3.47,eyeY+3.14,eyeZ+6.64,.66,eyeX+d*5.87,eyeY+6.42,eyeZ+3.77,.98,
    WHITE,.81,.72,.77,.12);
  oval(b,eyeX-.74,eyeY+1.6,eyeZ+6.56,.64,.75,.61,WHITE,1.21,.12);
}

export function riverCrab(e,b,recoil=0) {
  const p=crabPose(e,recoil);
  const {x,h,z}=p;
  for(const d of SIDES) for(let i=-1;i<=1;i++) leg(b,crabLeg(e,b,p,d,i),d);
  oval(b,x,h-2.8,z,15.94,9.12,16.41,BLUE,.02,.63);
  oval(b,x,h+3.81,z-1.41,20.74,10.87,17.86,RUST,.03,.61);
  for(const d of SIDES) {
    for(let i=0;i<3;i++) {
      const y=h+10-i*1.14,qz=z-13+i*8.11;
      b.segment(x+d*2.02,y+2.91,qz,6.36,x+d*(16.11+Math.sin(i*1.57)*2.18),y-2.47,qz+3,4.81,
        i===1?ORANGE:RED,.91,.77,.66,.09);
      spike(b,x+d*14.68,y-.44,qz+1.61,3.39,x+d*20.61,y+6.92-i,qz-4.61,WHITE,.12);
    }
    // Hinged dorsal winches frame two independent sensor stalks.
    b.segment(x+d*7.83,h+11,z-9.43,4.62,x+d*11.14,h+22.07,z-14.64,3.87,BLUE,1,1.1875,.79);
    b.segment(x+d*10.91,h+20.31,z-13.62,4.23,x+d*11.72,h+23.61,z-15.47,4.05,ORANGE,1,1.1875,.71,.17);
    oval(b,x+d*11.72,h+23.53,z-15.47,2.79,1.32,2.67,p.heat,p.side?1.75:.49);
    b.segment(x+d*4,h+3,z+13.87,3.11,x+d*10,h-1.4,z+17.52,2.17,ORANGE,.82,.78,.61);
    spike(b,x+d*9.66,h-1.4,z+17.52,2.56,x+d*4,h-7,z+19.54,WHITE,.09);
    b.segment(x+d*1.76,h+5.73,z+16.73,1.77,x+d*15.24,h+10.57,z+10.25,1.27,BLUE,.76,.77,.69);
    for(let n=0;n<3;n++) {
      spike(b,x+d*(5.54+n*2.41),h+6.67+n*.88,z+15.12-n*.41,1.08,
        x+d*(5.88+n*2.07),h+4.21+n*.45,z+17.67-n*.64,STEEL,.09);
    }
    pod(b,p,d);
    claw(b,p,crabClaw(p,d),d);
  }
  disk(b,x,h+2.62,z+15.61,7.86,2.53,RED,.08,.62,.71);
  disk(b,x,h+2.62,z+17.65,6.18,1.99,DARK,.07,.62,.83);
  const light=p.exposed?0x5cfaff:p.side?0xff753d:0xfca34c;
  for(let i=0;i<3;i++) arc(b,x,h+2.62,z+19.47,4.94,i*TURN/3-p.a*.27,1.66,.96,light,p.exposed?1.66:.37,.62);
  oval(b,x,h+2.62,z+19.77,p.exposed?3.81:2.07,p.exposed?3.93:1.78,1.84,light,p.side||p.exposed?1.39:.58);
  if (p.side) arc(b,x,h+2.62,z+20.11,7.75,1.57,TURN*p.charge,1.36,0xffdc69,1.66,.62);
}
