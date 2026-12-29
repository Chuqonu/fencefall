// Curved foundry spars and rotating lighthouse shutters, or cut mineral
// wings. Geometry and moving lamp pivots are sampled from queen-pose.
import { line,rim,orb,panel } from './ink.js';
import { queenPose,queenWing } from './queen-pose.js';
import { SIDES } from './rig-shapes.js';
import { TURN } from './actor-motion.js';
import { drawGlowSprite } from './textures.js';

const NAVY='#0b1e36';
const FOAM='#ebffff';
const INK='#0c1930';
const PALE=['#fffad9','#efad57','#984723'];
const SEA=['#84cdda','#25627b','#0e2139'];
const ICE=['#dbfbff','#8dddea','#374992'];
const GEM=['#d7a8f9','#7642a8','#371e53'];
const opt=(color)=>'#'+color.toString(16).padStart(6,'0');
const sy=(y,z)=>-y+z*.28;

function lantern(ctx,p,w,hue) {
  const x=w.lx,y=sy(w.ly,w.lz);
  line(ctx,w.x*.87,sy(w.y,w.z),x,y-4.6,1.71,'#b86c35');
  orb(ctx,w.x*.87,sy(w.y,w.z),1.54,NAVY,'#ffcc74');
  ctx.save();ctx.translate(x,y);
  panel(ctx,[-1.32,4.31,1.44,4.31,.14,10.51],PALE);
  orb(ctx,0,0,6.88,NAVY,'#5c9aab',.87);
  rim(ctx,0,0,5.82,0,TURN,1.22,'#ffbe6b');
  if (p.dark) {
    orb(ctx,0,0,4.55,'#0a2228');
    line(ctx,-3.49,-.95,3.49,1.37,1.23,hue);
  } else {
    orb(ctx,0,0,4.12,'#5ae8cb');
    drawGlowSprite(ctx,0,0,12.8,hue,.66);
    orb(ctx,-.29,-.25,2.43,hue);
    orb(ctx,-.71,-.95,1.08,FOAM);
  }
  const st=p.dark?2.19:4.1;
  for(const d of SIDES) line(ctx,-3.41,st*d-1.2,3.41,st*d+1.13,1.49,p.dark?'#cc7741':'#fff0b2');
  if(p.active) rim(ctx,0,0,7.68,-Math.PI/2,TURN*p.pulse,1.2,hue);
  ctx.restore();
}

function wing(ctx,p,d,i,hue) {
  const w=queenWing(p,d,i);
  const {rootX:rx,ex,x}=w;
  const y=sy(w.y,w.z),ey=sy(w.ey,w.ez),ry=sy(w.rootY,w.rootZ);
  if(p.mirror) {
    const tip=x+d*(i?6.13:10.27);
    panel(ctx,[rx,ry,ex,ey-5.23,tip,y-7.72,x*.87,y+4.6,ex,ey+4.91],i?GEM:ICE);
    panel(ctx,[rx,ry,ex,ey+.91,tip,y-7.72,x*.87,y+4.62],i?'#7467a7':'#62a8ec',null);
    for(let j=0;j<3;j++) {
      const f=.5+j*.19;
      const a=rx+(x-rx)*f,h=ry+(y-ry)*f,len=(i?9.38:11.71)-j*1.17;
      panel(ctx,[a-d*2.8,h,a+d*6.72,h-len,a+d*3.85,h+2.1,a+d*3.23,h+len*.67],
        i?GEM:ICE,'#293654',.59);
      line(ctx,a+d*3.23,h+len*.67,a+d*1.32,h-.55,.82,j===1?hue:FOAM);
      line(ctx,a+d*1.32,h-.55,a+d*6.61,h-len,.77,FOAM);
    }
    line(ctx,rx,ry,x,y+.51,1.16,'#effbff');
    orb(ctx,x,y,1.91,hue);
    return;
  }
  const r=i?4.21:5.71;
  ctx.beginPath();
  ctx.moveTo(rx,ry);ctx.quadraticCurveTo(ex,ey-r*1.1,x,y-2.41);
  ctx.bezierCurveTo(x+d*3.84,y+1.73,ex,ey+r*1.48,rx,ry+1.11);
  const grad=ctx.createLinearGradient(rx,ry,x,y);
  grad.addColorStop(0,'#20516d');grad.addColorStop(.47,p.dark?'#307482':'#69c5bc');
  grad.addColorStop(1,p.dark?'#7aaca3':'#b7ffd7');
  ctx.fillStyle=grad;ctx.fill();
  ctx.strokeStyle=INK;ctx.lineWidth=.89;ctx.stroke();
  line(ctx,rx,ry,ex,ey+r*.42,1.31,'#f7c16d');
  line(ctx,ex,ey+r*.42,x,y+.63,1.18,'#ffdd7b');
  line(ctx,ex,ey+r*.42,x*.85,y-r*.62,.92,hue);
  panel(ctx,[x-d*1.32,y-3.1,x+d*(i?6.17:8.44),y-3.21,x,y+1.74],PALE);
  if(!i)lantern(ctx,p,w,hue);
  else orb(ctx,x,y,1.88,hue);
}

export function paintQueen(ctx,e,L) {
  const p=queenPose(e,L.recoil||0);
  if(!p)return false;
  const metal=p.mirror?ICE:PALE;
  const shell=p.mirror?GEM:SEA;
  const hue=opt(p.lamp);
  const h=sy(p.h,p.z);
  const gold=opt(p.rim);
  ctx.save();
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const d of SIDES)for(let i=0;i<3;i++) {
    const x=d*(12.75+i*5.03);
    const y=h+1.31+i*1.57-Math.sin(p.a+i*.91)*p.motion*1.21;
    const tx=d*(13.6+i*4.26+2.09*p.attack),ty=h+12.01-1.51*i;
    line(ctx,0,h,x,y,3.27,INK);line(ctx,0,h,x,y,2.16,gold);
    line(ctx,x,y,tx,ty,2.51,INK);line(ctx,x,y,tx,ty,1.32,opt(p.shell));
    line(ctx,tx,ty,tx-d*1.83,ty+3.08,1.12,gold);
    orb(ctx,x,y,1.52,opt(p.shell),gold);
  }
  // Hinged tail behind both sets of wings.
  let y=p.h,z=p.z-4.44;
  const bands=[];
  for(let i=0;i<6;i++) {
    const k=i/6,bend=1.03-k*.57-(.24*p.bob+p.attack*1.54)*(.56+k);
    y+=Math.sin(bend)*4.59;z-=Math.cos(bend)*4.59;
    bands.push({x:p.bank*2.22*(1.7+k)*k,y:sy(y,z),r:(1.36+1.03*(1-k)+Math.sin((i+1)/6*Math.PI)*2.43)*2.22});
  }
  const tail=bands[5];
  panel(ctx,[tail.x-3,tail.y,tail.x,tail.y-8+12*p.attack,tail.x+3,tail.y],hue);
  for(let i=5;i>=0;i--) {
    const a=bands[i];
    ctx.save();ctx.translate(a.x,a.y);ctx.scale(1,.68);
    orb(ctx,0,0,a.r,i%2?opt(p.shell):gold,INK,.89);
    rim(ctx,0,0,a.r-.91,3.39,1.42,.73,i%2?'#5fa3bf':FOAM);
    ctx.restore();
  }
  for(const d of SIDES) {
    wing(ctx,p,d,1,hue);
    wing(ctx,p,d,0,hue);
  }
  ctx.translate(0,h+2.41);
  panel(ctx,[-10.6,-8.7,-6.2,-11,6.48,-11,10.6,-8.7,8.21,3.7,2.21,7.54,-3.2,7.3,-8.21,3.7],shell);
  for(const d of SIDES) {
    ctx.save();ctx.scale(d,1);
    panel(ctx,[2.25,-8.4,15.66,-16.13,9.4,-4.12],metal);
    panel(ctx,[4.34,1.2,.53,7.13,7.28,3.42],metal);
    line(ctx,3.13,-8.7,9.77,-14.9,1.18,gold);
    line(ctx,9.77,-14.9,15.68,-12.37,.96,NAVY);
    orb(ctx,15.71,-12.37,1.11,hue);
    panel(ctx,[2.05,-4.2,8.66,-7.93,10.38,-4.72,6.71,1.87,3.56,-.41],hue,INK,1.28);
    orb(ctx,6.82,-4.72,1.17,FOAM);
    ctx.restore();
  }
  if(p.mirror) {
    for(let i=-1;i<=1;i++) {
      panel(ctx,[i*4.71-2.41,-8,i*8.77-3.44,-15,i*11.21,-27+Math.abs(i)*6.16,
        i*8.33+3.22,-15,i*4.74+2.61,-8],metal);
      line(ctx,i*4.71,-9.72,i*11.21,-27+Math.abs(i)*6.16,1.02,hue);
    }
  } else {
    orb(ctx,0,-10.74,5.33,NAVY,gold,1.12);
    if(p.dark)line(ctx,-3.91,-10.72,3.91,-10.72,1.84,hue);
    else orb(ctx,0,-10.74,3.74,hue);
    for(const d of SIDES) {
      line(ctx,d*3.3,-11.62,d*10.17,-18.87,1.43,gold);
      panel(ctx,[d*9.08,-17.9,d*11.75,-24.18,d*11.36,-18.23],PALE);
    }
  }
  ctx.restore();
  return true;
}
