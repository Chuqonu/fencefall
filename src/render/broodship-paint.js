import { TURN } from './actor-motion.js';
import { SIDES } from './rig-shapes.js';
import { broodshipPose,clampArm,fanAxis,fanBlade } from './broodship-pose.js';
import { line,panel,rim,orb } from './ink.js';
import { drawGlowSprite } from './textures.js';

const INK='#0b1426';
const BRASS='#c88231';
const GOLD='#ffc157';
const SKY='#9bfff7';
const PEARL='#fef2d4';
const COAT=['#839abd','#415478','#1d294b'];
const STEEL=['#e1f5fb','#899bc2','#435774'];
const PLATE=['#ffed9b','#e29735','#803e22'];

function engine(c,p,d,heat) {
  const axis=fanAxis(p,d);
  const hue=p.side===d?heat:GOLD;
  const x=axis.x,y=-axis.y+axis.z*.24;
  line(c,p.x+11*d,-p.y-5,x,y,11.52,INK);
  line(c,p.x+11*d,-p.y-6,x,y,8.74,'#465981');
  line(c,p.x+11*d,-p.y-8,x,y-2.38,2.15,'#b6c6df');
  line(c,p.x+11*d,-p.y-3.27,x,y+2.7,1.73,hue);
  c.save();
  c.translate(x,y);
  panel(c,[-8,4,8,4,6.66,16.41,-6.66,16.41],COAT);
  panel(c,[-7.91,10.53,7.91,10.53,7.42,13.82,-7.42,13.82],PLATE);
  panel(c,[-4.73,16.05,4.73,16.05,.42,22.1-p.bob],SKY,INK,.89);
  drawGlowSprite(c,0,18.13,6,SKY,.54);
  c.scale(1,.89);
  orb(c,0,0,13.42,'#405b72',INK,1.52);
  orb(c,0,0,10.92,INK,'#b4c5d6',2.12);
  for(let j=0;j<3;j++)rim(c,0,0,12.28,.04+j*TURN/3,.42,2.28,hue);
  for(let i=0;i<5;i++) {
    const u=fanBlade(axis,i);
    const ax=u.x0,ay=-u.y0+u.z0*.23;
    const tx=u.x1,ty=-u.y1+u.z1*.23;
    const nx=-ty*.23,ny=tx*.23;
    panel(c,[ax,ay,tx+nx,ty+ny,tx-nx,ty-ny,ax-nx*.87,ay-ny*.87],STEEL,INK,.44);
  }
  orb(c,0,0,4.68,'#445675',INK,1.06);
  orb(c,0,0,3.04,hue,INK,.58);
  orb(c,-.78,-1.17,.93,PEARL);
  c.restore();
}

function gripper(c,p,d,hue) {
  const a=clampArm(p,d);
  const y=-a.y+.23*a.z;
  const ey=-a.ey+.23*a.ez;
  const ty=-a.ty+.23*a.tz;
  line(c,a.x,y,a.ex,ey,7.63,INK);
  line(c,a.x,y,a.ex,ey,5.91,'#a4b9cc');
  line(c,a.ex,ey,a.tx,ty,5.11,INK);
  line(c,a.ex,ey,a.tx,ty,3.84,'#465885');
  panel(c,[a.tx-1.87,ty-1,a.tx+1.91,ty-1,a.tx-d*3.67,ty+2.28-a.open*4],a.open?hue:PEARL);
  orb(c,a.ex,ey,3.91,'#344164',INK);
  orb(c,a.ex,ey,1.85,a.open?hue:GOLD);
}

export function paintBroodship(c,e,L) {
  const p=broodshipPose(e,L.recoil||0);
  const heat='#'+p.hue.toString(16).padStart(6,'0');
  c.save();
  c.lineCap='round';c.lineJoin='round';
  for(const d of SIDES)engine(c,p,d,heat);
  for(const d of SIDES)gripper(c,p,d,heat);
  c.translate(p.x,-p.y+p.z*.24);
  c.rotate(p.bank*.11);
  for(const d of SIDES) {
    c.save();c.scale(d,1);
    panel(c,[6,-3,9,-10,15,-20,17,-18,15,-1],COAT);
    line(c,8,-9,15,-19,1.53,GOLD);
    c.restore();
  }
  panel(c,[-17,-6,-12,-15,-7,-19,7,-19,12,-15,17,-6,
    14,6,8,11,-8,11,-14,6],COAT);
  panel(c,[-9,8,-6,4,6,4,9,8,9,15,6,18,-6,18,-9,15],INK);
  for(const d of SIDES) {
    const w=3.71+(p.side===d?p.deployment*3.64:0);
    c.save();c.scale(d,1);
    panel(c,[w-3.37,7,w+3.37,7,w+3.37,16,w,18,w-3.37,16],COAT);
    for(const h of [10,13.44])line(c,.44,h+1.63,w,h,2.09,heat);
    c.restore();
  }
  for(let i=0;i<3;i++) {
    const y=-19+i*3.17;
    const w=8.5+i;
    panel(c,[-w,y,-w-1,y+3.6,w+1,y+3.6,w,y],i===1?PLATE:COAT);
    line(c,-w+.61,y,w-.61,y,.86,i===1?PEARL:'#99b1c4');
  }
  panel(c,[-16,-4,-9,-8,0,-11,9,-8,16,-4,13,6,0,10,-13,6],INK);
  for(const d of SIDES) {
    c.save();c.scale(d,1);
    panel(c,[.31,-11,13.34,-9.16,16.41,-5.22,12,-4.8,.31,-7.39],STEEL);
    panel(c,[.21,-9.12,15.36,-6.89,15.67,-3.14,8,-4.41,.21,-6.11],PLATE);
    panel(c,[1.73,.16,12,-2.47,11,1.96,3.31,2.78],SKY,null);
    line(c,2.64,.33,10.17,-1.11,.81,PEARL);
    panel(c,[4.71,6.21,14,-.72,16,2.61,7,8.29],COAT);
    panel(c,[14,2.13,17.73,-.52,18.14,8.31],p.side===d?heat:GOLD);
    c.restore();
  }
  drawGlowSprite(c,0,.44,9.61,'#51e5f9',.21);
  c.restore();
}
