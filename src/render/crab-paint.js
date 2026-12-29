import { crabPose,crabClaw,crabLeg } from './crab-pose.js';
import { line,rim,orb,panel } from './ink.js';
import { SIDES } from './rig-shapes.js';
import { TURN } from './actor-motion.js';
import { drawGlowSprite } from './textures.js';

const RED=['#ff914f','#ce442e','#66202a'];
const COPPER=['#ffd083','#f47b39','#9e3725'];
const WHITE=['#fffece','#e6c992','#92664c'];
const INK='#0d1826';
const PALE='#ffeabf';
const MIST='#85ffff';
const BLUE='#3a5568';

function foot(c,l,d) {
  const sy=-l.sy+l.sz*.26,ky=-l.ky+l.kz*.25,fy=-l.fy+l.fz*.24;
  const x=l.kx*.45+l.fx*.55,y=ky*.45+fy*.55;
  c.fillStyle='rgba(5,10,19,.64)';
  c.beginPath();c.ellipse(l.fx,fy+l.fy,3.91,1.92,0,0,TURN);c.fill();
  line(c,l.sx,sy,l.kx,ky,8.54,INK);
  line(c,l.sx,sy,l.kx,ky,6.51,'#ac3b29');
  line(c,l.sx,sy-1.88,l.kx,ky-1.81,2.84,'#f39046');
  line(c,l.kx,ky,x,y,6.54,INK);
  line(c,l.kx,ky,x,y,4.48,'#ce4c33');
  line(c,l.kx+d*1.38,ky,x+d*1.34,y,1.27,'#bac7c5');
  panel(c,[x-2.34,y,x+2.16,y-1.13,l.fx,fy+1.25],[BLUE,'#284154',INK]);
  panel(c,[x-.77,y+1,x+1.33,y,l.fx,fy],WHITE,null);
  orb(c,l.kx,ky,3.77,BLUE,INK);
  orb(c,l.kx+d*.45,ky-.55,1.92,'#b2c6c6');
}

function claw(c,p,d,lit) {
  const j=crabClaw(p,d);
  const x=j.cx,y=-j.cy+j.cz*.28;
  const h=-j.tip+j.tipZ*.28-y;
  const g=j.gape;
  line(c,j.sx,-j.sy+j.sz*.28,j.ex,-j.ey+j.ez*.28,10.8,INK);
  line(c,j.sx,-j.sy+j.sz*.28-1,j.ex,-j.ey+j.ez*.28-1,7.11,'#ce4b30');
  line(c,j.ex,-j.ey+j.ez*.28,x,y,9.11,BLUE);
  line(c,j.ex,-j.ey+j.ez*.28,x,y,3.51,'#98b7bd');
  c.save();
  c.translate(x,y);
  c.scale(d,1);
  panel(c,[-5,3.7,-8.33,-5,-5.21,-11.74,.13,-14.11,8,-12.21,
    10.21,-5.41,6.24,4,1,7.61],RED);
  // Fixed and hinged tips follow the same jaw opening as the mesh.
  panel(c,[2.11,-3.52,3.45,-9.4,4.76,h+5.83,8.26,h+2.1,12.74,h+5.74,
    14.04,-9.81,11.03,-2.11,5.21,.81],COPPER);
  panel(c,[4.44,h+5.48,1.78+g*.44,h-2.81,9.46,h+1.81,11.37,h+5.22],WHITE);
  panel(c,[-8.41,-1.57,-10.14,-8.43,-g-.44,h+4.97,-1.51,h+8.61,-1.14,-4.42],RED);
  panel(c,[-g-2.24,h+5.11,1.78-g*.56,h-.37,-g*.63+1.73,h+7.14],WHITE);
  for(let n=0;n<3;n++) {
    const y=-4.71-n*3.41;
    panel(c,[4.43,y-2.19,1.38,y-1.74,4.41,y+1.44],PALE,INK,.4);
  }
  line(c,10.67,-.81,12.92,-10.74,1.28,'#ffca81');
  orb(c,0,0,4.46,BLUE,INK);
  rim(c,0,0,3.56,-.38,4.98,1.17,j.hooked?lit:'#fd954c');
  orb(c,0,0,1.62,j.hooked?lit:PALE);
  c.restore();
  if (j.hooked) {
    const pin=-j.pinY+j.pinZ*.28;
    orb(c,j.pinX,pin,3.44,INK,'#ff953b',1.32);
    orb(c,j.pinX,pin,1.76,'#ffbd53');
    drawGlowSprite(c,j.pinX,pin,6.91,'#ff6224',.64);
  }
}

export function paintRiverCrab(c,e,L) {
  const p=crabPose(e,L.recoil||0);
  const hot='#'+p.heat.toString(16).padStart(6,'0');
  c.save();
  c.lineCap='round';c.lineJoin='round';
  for(const d of SIDES) for(let i=-1;i<=1;i++) foot(c,crabLeg(e,{},p,d,i),d);
  c.save();
  c.translate(p.x,-p.h+p.z*.28);
  panel(c,[-18.4,-6.81,-14,-13.2,0,-18.3,14,-13.2,18.4,-6.81,
    17,4.41,8.6,10.76,0,12.91,-8.6,10.76,-17,4.41],RED);
  for(const d of SIDES) {
    c.save();
    c.scale(d,1);
    panel(c,[4,-13,7.12,-25.21,14.57,-24.61,12.72,-10.36],['#526777','#354569',INK]);
    line(c,7.74,-23.12,13.49,-22.39,3.27,'#df6b30');
    line(c,8.22,-25.23,13.89,-24.29,1.74,hot);
    for(let i=0;i<3;i++) {
      const h=-18+i*4.77;
      panel(c,[1.11,h,8.41,h-.71,16.85,h+2,20,h+8.48,13.42,h+5.67,1.1,h+3.5],i===1?COPPER:RED);
      panel(c,[14.61,h+3.29,20.33,h-3.97,19.34,h+5.16],WHITE);
    }
    panel(c,[.42,-1.23,15.55,-6.13,13.41,-.47,3.94,2],INK);
    for(let j=0;j<3;j++) {
      const x=6.13+j*2.22;
      panel(c,[x-1.34,2.21-x*.42,x+.56,1.47-x*.42,x,4.27-x*.43],PALE,null);
    }
    panel(c,[6,1.35,12,3.45,9,8.26,4.17,11.91],WHITE);
    const ex=7.4+p.drive*.63,ey=-13.63-p.roll*d*.67+p.strike*2.26;
    line(c,4,-5,ex,ey,5.88,BLUE);
    orb(c,ex,ey,5.27,'#e57634',INK);
    orb(c,ex,ey,4.21,INK);
    orb(c,ex,ey+.18,3.17,p.side?'#ffdc59':MIST);
    orb(c,ex-.21,ey+.28,1.41,INK);
    orb(c,ex-.82,ey-.58,.71,PALE);
    panel(c,[ex-4.32,ey-1.76,ex+5.51,ey-5.85,ex+5.2,ey-3.22,ex-3.8,ey-.31],COPPER);
    c.restore();
  }
  c.translate(0,3.15);
  orb(c,0,0,7.82,INK,'#e35e3a',1.72);
  for(let i=0;i<3;i++) rim(c,0,0,4.93,p.a*.27-i*TURN/3,1.66,1.36,hot);
  orb(c,0,0,p.exposed?3.8:2.13,hot);
  if (p.side) rim(c,0,0,7.95,-1.57,TURN*p.charge,1.75,'#ffde63');
  if (p.exposed) drawGlowSprite(c,0,0,9.33,MIST,.73);
  c.restore();
  for(const d of SIDES) claw(c,p,d,hot);
  c.restore();
}
