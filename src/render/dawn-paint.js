// Original linework for the four final wardens. Canvas shares joint and
// weapon states with the mesh renderer, while retaining V14's ink edges.
import { drawGlowSprite } from './textures.js';
import { starPose, starArm as armPose } from './star-pose.js';

const TURN=Math.PI*2;
const SIDES=[-1,1];
const INK='#09152a';
const GOLD='#e0a34b';
const PALE='#effbff';
const AQUA='#79f6ff';
const ENAMEL=['#fbfffa','#c3d8de','#527991'];
const BRASS=['#fff1a6','#eda74c','#783a24'];
const BLUE=['#81d1f8','#3e85b0','#163556'];

function line(ctx,x,y,tx,ty,width,tint) {
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(tx,ty);
  ctx.lineWidth=width;ctx.strokeStyle=tint;ctx.stroke();
}

function rim(ctx,x,y,r,from,length,width,tint) {
  if (!(length>.001)) return;
  ctx.beginPath();ctx.arc(x,y,r,from,from+length);
  ctx.lineWidth=width;ctx.strokeStyle=tint;ctx.stroke();
}

function orb(ctx,x,y,r,tint,edge=null,width=.81) {
  ctx.beginPath();ctx.arc(x,y,r,0,TURN);
  ctx.fillStyle=tint;ctx.fill();
  if (edge) {ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke();}
}

function panel(ctx,xy,colors,edge=INK,width=.84) {
  let top=xy[1],bottom=top;
  ctx.beginPath();
  ctx.moveTo(xy[0],xy[1]);
  for(let i=2;i<xy.length;i+=2) {
    ctx.lineTo(xy[i],xy[i+1]);
    top=Math.min(top,xy[i+1]);
    bottom=Math.max(bottom,xy[i+1]);
  }
  ctx.closePath();
  if (typeof colors==='string') ctx.fillStyle=colors;
  else {
    const g=ctx.createLinearGradient(0,top,0,Math.max(top+.1,bottom));
    g.addColorStop(0,colors[0]);g.addColorStop(.43,colors[1]);g.addColorStop(1,colors[2]);
    ctx.fillStyle=g;
  }
  ctx.fill();
  if (edge) {ctx.strokeStyle=edge;ctx.lineWidth=width;ctx.stroke();}
}

function starStation(ctx,m,p) {
  const tint='#'+m.color.toString(16).padStart(6,'0');
  ctx.save();
  ctx.translate(m.x,-Math.sin(m.angle)*(p.radius+m.arm));
  if(m.active) {
    drawGlowSprite(ctx,0,0,15,tint,.68);
    rim(ctx,0,0,8.7,-m.angle-p.charge*TURN,p.charge*TURN,1.42,tint);
    for(const side of SIDES) {
      ctx.save();
      ctx.rotate(-m.angle+side*Math.PI*.5);
      panel(ctx,[7.8,-1.3,12,0,7.8,1.3],PALE,INK,.51);
      ctx.restore();
    }
  }
  orb(ctx,0,0,7.29,INK,GOLD,1.03);
  rim(ctx,0,0,6.15,-.83,3.94,.68,m.active?tint:PALE);
  if(m.bit===1) {
    rim(ctx,0,0,3.7,.84,5.18,2.22,tint);
    line(ctx,-4.22,0,.65,.3,1.83,'#ffdb83');
    rim(ctx,-4.72,-3.51,1.97,.41,5.93,1.31,PALE);
  } else if(m.bit===2) {
    panel(ctx,[-4.63,-3.72,0,-9,4.63,-3.72],BRASS);
    orb(ctx,0,0,3.63,tint);
    orb(ctx,-1.04,-1.23,1.29,PALE);
    line(ctx,-4.3,3.72,4.3,3.72,1.58,PALE);
  } else {
    for(const side of SIDES) {
      line(ctx,side*2.19,-4.23,side*2.19,4.23,2.33,tint);
    }
    line(ctx,-3.44,1.72,3.44,-1.72,1.64,'#ffe68c');
  }
  if (m.active) drawGlowSprite(ctx,0,0,9,tint,.51+p.charge*.34);
  ctx.restore();
}

function starWing(ctx,p,d) {
  for(let i=2;i>=0;i--) {
    const tx=27.1+i*6.46+p.open*3.22;
    const ty=-29.33+i*8.12-p.open*(5.6-i*4.64)-p.bob*(1.07+i*.44);
    const cx=11.92+i*1.58;
    const cy=-6.02+d*p.roll+i*2.74;
    const mx=tx*.66+cx*.34, my=ty*.66+cy*.34;
    panel(ctx,[cx-2,cy-2,mx-2,my-4,tx,ty,mx+3.47,my+2.4,cx+2,cy+3],i===1?BLUE:ENAMEL);
    line(ctx,cx,cy,tx-1.86,ty+1.5,1.08,i===1?AQUA:GOLD);
    orb(ctx,mx,my,.72,INK);
  }
}

function starArm(ctx,p,d,attack) {
  const g=armPose(p,d,attack);
  const {elbow:ex,hx,grip}=g;
  const ey=p.y-g.ey+.41*(g.ez-p.z);
  const hy=p.y-g.hy+.43*(g.hz-p.z);
  const sy=p.y-g.shoulderY;
  line(ctx,13.94,sy,ex,ey,8.89,INK);
  line(ctx,13.94,sy,ex,ey,6.35,'#346b93');
  orb(ctx,ex,ey,3.83,INK,GOLD);
  panel(ctx,[ex-4.1,ey,ex,ey-1.88,ex+4.67,ey+1.3,hx+3.31,hy,hx-2.74,hy],ENAMEL);
  line(ctx,ex+1.73,ey+2,hx+.9,hy-1.72,1.08,GOLD);
  orb(ctx,hx,hy,4.21,'#162841',INK);
  orb(ctx,hx,hy-.31,1.58,grip?'#ffce81':AQUA);
  for(let i=-1;i<=1;i++) {
    const q=hx+2.24*i;
    const tx=q-.81-grip*1.36;
    line(ctx,q,hy+1.42,tx,hy+4.7,1.87,GOLD);
    line(ctx,tx,hy+4.7,tx-1.6,hy+6.2-Math.abs(i)-grip,1.16,PALE);
  }
  line(ctx,hx-3.76,hy+.46,hx-4.72,hy+3.28,2.26,GOLD);
  line(ctx,hx-4.72,hy+3.28,hx-3.2,hy+4.3,1.2,PALE);
  for(let i=1;i>=0;i--) {
    const h=sy+3.33*i;
    panel(ctx,[9,h-2,17,h-6,22.74,h-2.56,22,h+1.24,12,h+3.5],ENAMEL);
    line(ctx,11,h+.24,21.74,h-1.65,1.32,i?GOLD:AQUA);
    orb(ctx,19,h-3.12,.64,INK);
  }
}

export function paintMorningStar(ctx,e,L) {
  const p=starPose(e,L.recoil || 0);
  ctx.save();
  ctx.fillStyle='rgba(5,11,18,.64)';
  ctx.beginPath();ctx.ellipse(0,-2,19+p.bob,6,0,0,TURN);ctx.fill();
  drawGlowSprite(ctx,0,-3,10,AQUA,.28);
  ctx.translate(0,-p.y-3.72);
  ctx.lineJoin='round';
  const len=TURN/3-.52;
  for(const m of p.stations) {
    const start=-m.angle-.26-len;
    rim(ctx,0,0,p.radius,start,len,4.11,INK);
    rim(ctx,0,0,p.radius,start,len,1.87,'#ffca7b');
    rim(ctx,0,0,p.radius-3.6,start+.12,len-.24,1.21,'#6aa6da');
    for(const side of SIDES) {
      const a=-m.angle+.26*side;
      line(ctx,29.12*Math.cos(a),29.12*Math.sin(a),35.31*Math.cos(a),35.31*Math.sin(a),
        1.92,m.mounted?GOLD:'#b8d7ec');
    }
    if(m.mounted) starStation(ctx,m,p);
  }
  for(const d of SIDES) {
    ctx.save();ctx.scale(d,1);
    starWing(ctx,p,d);
    const x=11.1+p.open*3.52+d*p.roll*2.3;
    panel(ctx,[0,12,11,12,x,33.6-p.bob*d,6.02,28],ENAMEL);
    line(ctx,8.41,15,x,32.67,1.32,GOLD);
    panel(ctx,[0,13,6.1,15,2.62,31],BLUE);
    const jet=4.44+p.roll*.4;
    panel(ctx,[jet-1.34,31,jet+1.34,31,jet,37.52-p.bob],AQUA,null);
    drawGlowSprite(ctx,jet,31,4,AQUA,.31);
    ctx.restore();
  }
  panel(ctx,[-13.25,-6,0,-12,13.25,-6,7.33,22,0,24,-7.33,22],BLUE);
  for(const d of SIDES) {
    ctx.save();ctx.scale(d,1);
    panel(ctx,[13,-9,15,-2.31,1.61,3.42,.49,-2.12],ENAMEL);
    for(let i=0;i<2;i++) line(ctx,10.62,3.12+5*i,3.27,7.14+i*5,2.17,GOLD);
    for(let i=0;i<3;i++) {
      const y=19+i*2.76;
      line(ctx,8-i*.72,y-2,0,y,2.44,i===1?GOLD:'#9bbdd1');
    }
    starArm(ctx,p,d,e.pose.attack);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(0,9.58);
  orb(ctx,0,0,8.54,INK,GOLD,1.32);
  const hue=p.core?'#ffac37':'#00ebff';
  if(p.core)rim(ctx,0,0,9.82,-Math.PI*.5,TURN*p.charge,1.74,hue);
  drawGlowSprite(ctx,0,0,13,hue,.61);
  const r=p.core?6.8+1.49*p.charge:6.48;
  panel(ctx,[-r,0,-1.83,-1.83,0,-r,1.83,-1.83,r,0,1.83,1.83,0,r,-1.83,1.83],hue,null);
  orb(ctx,0,0,1.43,PALE);
  ctx.restore();
  // White visor, slatted cheek pieces and a forward gold beak.
  ctx.translate(0,-11.8);
  orb(ctx,0,-.63,9.84,'#cddae2',INK,1.1);
  orb(ctx,0,.31,7.85,INK);
  for(const d of SIDES) {
    ctx.save();ctx.scale(d,1);
    panel(ctx,[6.2,-3.18,10.31,-5.5,8.31,8,3.1,4.81],ENAMEL);
    panel(ctx,[0,-1.94,6.43,-6.12,13.53,-11.62,8.92,-3.67,0,0],BRASS);
    line(ctx,6.17,.14,.64,1.58,2.52,'#00f4ff');
    line(ctx,6.17,2.15,3.5,4.86,1.13,PALE);
    ctx.restore();
  }
  panel(ctx,[-1.91,-3.46,0,-11.82,1.91,-3.46,0,0],BRASS);
  panel(ctx,[-1.39,1.54,1.39,1.54,0,7.18],BRASS,null);
  ctx.restore();
}
