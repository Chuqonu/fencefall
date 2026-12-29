import { salamanderPose, paddle, tail, gill } from './salamander-pose.js';
import { SIDES } from './rig-shapes.js';
import { line,panel,rim,orb } from './ink.js';
import { drawGlowSprite } from './textures.js';

const TURN=Math.PI*2;
const PEARL='#fff3db';
const DARK='#091730';
const SKIN=['#6addca','#238497','#143657'];
const PAD=['#479fa4','#175e79','#082943'];
const FIN=['#c1f8da','#60c6bd','#15566f'];
const METAL=['#acc9d1','#648b98','#314564'];
const STEEL='#a3c2c7';

function leg(c,j,d) {
  const {sx,kx,fx}=j;
  const sy=-j.sy+j.sz*.25,ky=-j.ky+j.kz*.25,fy=-j.fy+j.fz*.25;
  c.fillStyle='rgba(5,20,32,.59)';
  c.beginPath();c.ellipse(fx,fy+j.fy+.4,7.11,2.62,0,0,TURN);c.fill();
  line(c,sx,sy,kx,ky,10.78,DARK);
  line(c,sx,sy,kx,ky,8.11,'#16617d');
  line(c,kx,ky,fx,fy,7.16,DARK);
  line(c,kx,ky,fx,fy,5.6,'#328694');
  line(c,kx-1.81*d,ky,fx-1.41*d,fy,1.64,'#99efd3');
  orb(c,kx,ky,4.88,'#33998e',DARK);
  rim(c,kx,ky,3.21,3.53,1.71,1.52,'#72e2bc');
  panel(c,[fx-5.64,fy-.92,fx,fy-3.33,fx+5.64,fy-.92,fx+6.35,fy+2.19,
    fx+d*1.81,fy+3.27,fx-5.61,fy+2.19],PAD);
  for(const i of [-1,0,1]) {
    const x=fx+i*5.11+d*1.64,y=fy+3.18-i*i*1.18;
    line(c,fx+i*2.88,fy-1,x,y,2.61,'#499b96');
    orb(c,x,y,1.25,'#99d9bf');
  }
}

function frond(c,g,hue) {
  const {ox,mx,tx}=g;
  const y=-g.oy+g.oz*.25,ny=-g.my+g.mz*.25,ty=-g.ty+g.tz*.25;
  panel(c,[ox,y-2,mx,ny-3.44,tx,ty,mx,ny+3.66,ox,y+3.13],FIN);
  panel(c,[mx,ny-2.87,tx,ty,mx,ny+1.82],hue,null);
  line(c,ox,y,mx,ny,1.26,'#96e8cf');
  line(c,mx,ny,tx,ty,1.07,'#9cf1df');
}

function gate(c,p,d,hue) {
  const x=11.72,y=-18.41-p.flare*3.85;
  c.save();c.scale(d,1);
  panel(c,[x-6,y-8,x+6,y-8,x+7,y+11,x-6,y+11],METAL);
  panel(c,[x-4.62,y-5.54,x+4.62,y-5.54,x+4.62,y+10.33,x-4.62,y+10.33],DARK);
  line(c,x-6,y-8.26,x+6,y-8.26,1.93,STEEL);
  for(const j of SIDES)orb(c,x+j*4.21,y-6.47,1.13,'#ecb55a',DARK,.46);
  for(let i=0;i<3;i++) {
    const lit=i===1 || p.surge || (p.warn>.31 && d===p.side);
    line(c,x-3.32,y-3.21+i*4.08,x+3.32,y-3.21+i*4.08,2.01,lit?hue:'#307582');
  }
  c.restore();
}

function eye(c,p,d,hue) {
  const y=-8.08-p.flare*1.59;
  const x=13.86;
  const look=d*p.turn*1.35;
  c.save();c.scale(d,1);c.translate(x,y);
  orb(c,0,0,7.41,'#298b88',DARK);
  orb(c,0,0,6.42,DARK);
  orb(c,0,0,4.58,hue);
  orb(c,look,.71,2.14,DARK);
  orb(c,look+.85*d,-.63,1.14,PEARL);
  panel(c,[-8.35,-.36,1.66,-8.71,8.12,-8.51,4.92,-3.35,-4.82,.93],SKIN);
  line(c,-6,-2,4.58,-8.23,1.41,'#7bdac7');
  rim(c,0,.19,6.47,.38,2.36,1.32,'#8ee6d2');
  c.restore();
}

export function paintSpillway(c,e,L) {
  const p=salamanderPose(e,L.recoil||0);
  const tint='#'+p.hue.toString(16).padStart(6,'0');
  c.save();c.lineCap='round';c.lineJoin='round';
  for(let i=5;i>0;i--) {
    const j=tail(p,i/5),n=tail(p,(i-1)/5);
    panel(c,[n.x-n.r,-n.y+n.z*.28,n.x+n.r,-n.y+n.z*.28,
      j.x+j.r,-j.y+j.z*.28,j.x-j.r,-j.y+j.z*.28],i%2?PAD:SKIN);
  }
  for(const d of SIDES) for(const i of SIDES) leg(c,paddle(e,{},p,d,i),d);
  for(const d of SIDES) for(let j=2;j>=0;j--) frond(c,gill(p,d,j),tint);
  c.translate(p.x,-p.h+p.z*.25);
  for(const d of SIDES) gate(c,p,d,tint);
  panel(c,[-20,6,-22,-4,-14,-12.91,-3,-16.91,3,-16.91,14,-12.91,
    22,-4,20,6,10,10,-10,10],SKIN);
  for (const d of SIDES) for(let i=0;i<3;i++) {
    orb(c,(3.11+i*1.16)*d,-12.63+i*2.68,1.12,'#79d2be');
  }
  for(const d of SIDES)line(c,0,-10.28,d*4.47,-7.46,1.11,'#9eeec8');
  const j=4.87+p.jaw*.89;
  panel(c,[-18,3,-16,j-1,-6,j+4.2,6,j+4.2,16,j-1,18,3],FIN);
  panel(c,[-18,3,-10,1,0,0,10,1,18,3,13,j-1,0,j+2,-13,j-1],DARK);
  for(const d of SIDES) {
    c.save();c.scale(d,1);
    for(let i=0;i<3;i++) {
      const x=3.06+i*4.96, y=1.63+i*.48;
      panel(c,[x-2.02,y,x+1.98,y,x-.57,y+3.85+i*.86],PEARL,DARK,.43);
    }
    for(let i=0;i<2;i++) {
      const x=5.6+i*5.3,y=j+.8-i*.99;
      panel(c,[x-1.91,y,x-.5,y-4.26,x+1.91,y-.45],PEARL,DARK,.43);
    }
    line(c,.13,j+3.8,11,j+1.89,1.43,tint);
    c.restore();
  }
  panel(c,[-19,-1,-14,-4,0,-7.41,14,-4,19,-1,15,3.51,0,1.92,-15,3.51],PAD);
  panel(c,[-11,-2,0,-6.21,11,-2,8,.79,0,1.64,-8,.79],SKIN,null);
  for(const d of SIDES) {
    orb(c,d*3.8,-1.64,1.48,DARK);
    eye(c,p,d,tint);
  }
  if(p.surge)drawGlowSprite(c,0,j-1,14,tint,.26);
  c.restore();
}
