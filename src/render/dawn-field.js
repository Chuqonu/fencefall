// Canvas counterpart to the WebGL ground ribbons and cable. The same
// world boundaries and already sampled actor anchors drive both views.
import { ARENA } from '../shared.js';
import { projectPoint } from './camera3d.js';
import { beaconBand, bridgeLink, railGates, sideBattery } from './dawn-signals.js';

const TAU=Math.PI*2;

function line(ctx,x,y,tx,ty,width,stroke) {
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.lineTo(tx,ty);
  ctx.lineWidth=width;
  ctx.strokeStyle=stroke;
  ctx.stroke();
}

function beam(ctx,b) {
  const tl=projectPoint(b.x0,0), tr=projectPoint(b.x1,0);
  const bl=projectPoint(b.x0,ARENA.fenceY), br=projectPoint(b.x1,ARENA.fenceY);
  ctx.beginPath();
  ctx.moveTo(tl.sx,tl.sy);
  ctx.lineTo(tr.sx,tr.sy);
  ctx.lineTo(br.sx,br.sy);
  ctx.lineTo(bl.sx,bl.sy);
  ctx.closePath();
  const haze=ctx.createLinearGradient(0,tl.sy,0,bl.sy);
  haze.addColorStop(0,'rgba(143,255,244,.055)');
  haze.addColorStop(.27,'rgba(122,255,240,.20)');
  haze.addColorStop(1,'rgba(76,235,239,.12)');
  ctx.fillStyle=haze;
  ctx.fill();
  ctx.save();
  ctx.clip();
  for(const u of [.07,.28,.78,.90]) {
    if (u<b.u0 || u>b.u1) continue;
    const t=(u-b.u0)/(b.u1-b.u0);
    line(ctx,tl.sx+(tr.sx-tl.sx)*t,tl.sy,bl.sx+(br.sx-bl.sx)*t,bl.sy,
      u===.28 ? 3 : 1.5,'rgba(169,255,243,.14)');
  }
  ctx.restore();
  for(const [a,z,clipped] of [[tl,bl,b.u0>0],[tr,br,b.u1<1]]) {
    if (clipped) continue;
    line(ctx,a.sx,a.sy,z.sx,z.sy,5.6,'rgba(83,232,243,.17)');
    line(ctx,a.sx,a.sy,z.sx,z.sy,1.2,'#94faee');
  }
}

function crossing(ctx,y) {
  const left=projectPoint(0,y),right=projectPoint(ARENA.width,y);
  const span=right.sx-left.sx;
  const h=3.1+left.scale*5.6;
  const top=left.sy-h*.5;
  ctx.fillStyle='rgba(12,10,19,.72)';
  ctx.fillRect(left.sx,top,span,h);
  for(let i=0;i<22;i++) {
    const x=left.sx+span*(i+.28)/22;
    line(ctx,x,top+h,x+span*.018,top,h*.6,'rgba(242,146,69,.52)');
  }
  for(const yy of [top,top+h]) {
    line(ctx,left.sx,yy,right.sx,yy,1,'rgba(222,182,111,.75)');
  }
  for(const x of [left.sx+2,right.sx-2]) {
    ctx.fillStyle='#3f2828';
    ctx.fillRect(x-4,top-3,8,h+6);
    ctx.fillStyle='#ff9651';
    ctx.fillRect(x-3,top-2,6,h+4);
    ctx.fillStyle='#ffe27d';
    ctx.fillRect(x-2,top,4,h);
  }
}

export function paintDawnGround(ctx,state) {
  const band=beaconBand(state);
  const gates=railGates(state);
  const lane=sideBattery(state);
  if (!band && !gates && !lane) return;
  ctx.save();
  if (lane) paintSideBattery(ctx,lane);
  if (band) beam(ctx,band);
  if (gates) for(const y of gates) crossing(ctx,y);
  ctx.restore();
}

function pin(entries,id) {
  const item=entries.find(({enemy:e})=>e.id===id && !e.dead && !e.burrowed && e.hp>0);
  const a=item?.anchor;
  return a ? [a.x,a.y-a.size.height*a.scale*.49] : null;
}

export function paintDawnCable(ctx,state,ground,air) {
  const l=bridgeLink(state);
  if (!l) return;
  const from=pin(ground,l.aId)||pin(air,l.aId);
  const to=pin(ground,l.bId)||pin(air,l.bId);
  if (!from || !to) return;
  paintChain(ctx,from,to,l.until-state.time<1.35);
}

export function paintChain(ctx,from,to,hot,bow=0) {
  const [x,y]=from, [tx,ty]=to;
  const length=Math.hypot(tx-x,ty-y);
  if (length<7) return;
  const sag=Math.min(22,length*.14);
  const ax=(x+tx)*.5+2*bow, ay=(y+ty)*.5+sag;
  const color=hot?'#ff5c45':'#eba263';
  ctx.save();
  ctx.lineCap='round';
  ctx.beginPath();
  ctx.moveTo(x,y);
  ctx.quadraticCurveTo(ax,ay,tx,ty);
  ctx.lineWidth=4.1;ctx.strokeStyle='#321c20';ctx.stroke();
  ctx.lineWidth=2.35;ctx.strokeStyle=color;ctx.stroke();
  ctx.setLineDash?.([4,4]);
  ctx.lineWidth=1.1;ctx.strokeStyle='#ffefba';ctx.stroke();
  ctx.setLineDash?.([]);
  for(const t of [.24,.5,.76]) {
    ctx.save();
    ctx.translate(x+(tx-x)*t+4*bow*t*(1-t),y+(ty-y)*t+2*sag*t*(1-t));
    ctx.rotate(Math.atan2(ty-y+2*sag*(1-2*t),tx-x+4*bow*(1-2*t)));
    ctx.fillStyle='#281e25';ctx.fillRect(-2.6,-3.1,5.2,6.2);
    ctx.fillStyle=t===.5?'#fff5c5':color;ctx.fillRect(-1.55,-2.3,3.1,4.6);
    ctx.restore();
  }
  ctx.restore();
}

// A concealed unit stays targetable. Give its body a cold, hazy outline;
// the aiming brackets and six segments above it remain at full opacity.
export function paintMist(ctx,sz) {
  const w=Math.max(10,sz.width*.64),h=Math.max(10,sz.height*.57);
  ctx.save();
  ctx.translate(0,-sz.height*.48);
  ctx.scale(w,h);
  ctx.fillStyle='rgba(46,213,213,.17)';
  ctx.beginPath();
  ctx.arc(0,0,1,0,TAU);
  ctx.fill();
  for(const a of [.15,.65]) {
    ctx.beginPath();
    ctx.arc(0,0,.96,TAU*a,TAU*(a+.24));
    ctx.lineWidth=1.35/Math.min(w,h);
    ctx.strokeStyle='rgba(123,255,235,.86)';
    ctx.stroke();
  }
  ctx.restore();
}

// Retain the same shape cues as the meshes when WebGL is unavailable.
export function paintDawnBadge(ctx,size,enemy) {
  const d=enemy.pose.dawn;
  if (d.rule==='tether' && !d.active && enemy.frontierAuxiliary) return;
  const r=enemy.isBoss?1.46:1;
  const y=-size.height*.56;
  const w=size.width*.44;
  ctx.save();
  for(const side of [-1,1]) {
    ctx.save();
    ctx.translate(side*w,y);
    ctx.scale(r*side,r);
    if (d.rule==='tether') {
      const shift=d.pursuing?-4:0;
      line(ctx,-3,0,1,shift,2.4,'#482826');
      ctx.beginPath();
      ctx.arc(2,shift,3.48,-1.1,3.66);
      ctx.strokeStyle='#371a16';ctx.lineWidth=3.6;ctx.stroke();
      ctx.strokeStyle=d.pursuing?'#ff7252':'#ffbc78';ctx.lineWidth=2;ctx.stroke();
    } else if (d.rule==='beacon') {
      const dy=d.concealed?-6:-3;
      line(ctx,-3,3,1,dy,3.2,'#285657');
      ctx.beginPath();
      ctx.ellipse(1,dy,2.12,2.77,.33,0,TAU);
      ctx.fillStyle='#a2fff0';ctx.fill();
      ctx.strokeStyle='#16385b';ctx.lineWidth=1;ctx.stroke();
    } else if (d.rule==='rail') {
      const dy=d.active?-5:-2;
      ctx.fillStyle='#241b23';ctx.fillRect(-3,dy-1,6,11);
      ctx.fillStyle='#8c4233';ctx.fillRect(-2,dy,4,9);
      ctx.fillStyle=d.active?'#ffba65':'#ee8353';
      ctx.fillRect(-2,dy+1,4,2);ctx.fillRect(-2,dy+5,4,2);
    } else {
      ctx.beginPath();
      ctx.moveTo(0,-6);ctx.lineTo(3,0);ctx.lineTo(0,6);ctx.lineTo(-3,0);ctx.closePath();
      ctx.fillStyle=d.active?'#ffe990':'#adfbff';ctx.fill();
      ctx.strokeStyle='#19385e';ctx.lineWidth=1.2;ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function batteryBand(ctx,lane,from,to,held) {
  if (to-from<.001) return;
  const l=projectPoint(lane.left,from),r=projectPoint(lane.right,from);
  const bl=projectPoint(lane.left,to),br=projectPoint(lane.right,to);
  const hot=lane.urgent;
  const glow=held?'#62ffe3':hot?'#ff5951':'#ff943f';
  const bright=held?'#bcfff0':hot?'#ffdac3':'#ffe29b';
  ctx.beginPath();
  ctx.moveTo(l.sx,l.sy);ctx.lineTo(r.sx,r.sy);
  ctx.lineTo(br.sx,br.sy);ctx.lineTo(bl.sx,bl.sy);ctx.closePath();
  ctx.fillStyle=held?'rgba(37,220,195,.14)':hot?'rgba(255,57,39,.18)':'rgba(255,121,54,.13)';
  ctx.fill();
  for(const [a,b,d] of [[l,bl,1],[r,br,-1]]) {
    line(ctx,a.sx+d,a.sy,b.sx+d,b.sy,3.5,'rgba(32,13,25,.83)');
    line(ctx,a.sx+d,a.sy,b.sx+d,b.sy,2.21,glow);
    const rows=Math.floor((b.sy-a.sy)/9);
    for(let n=0;n<rows;n++) {
      const y=a.sy+9*n+1;
      const u=(y-a.sy)/(b.sy-a.sy);
      const x=a.sx+(b.sx-a.sx)*u+d*1.65;
      line(ctx,x,y,x+d*4.34,y+4.72,1.36,bright);
    }
  }
  if (held && from>0) line(ctx,l.sx,l.sy,r.sx,r.sy,1.71,bright);
}

function paintSideBattery(ctx,lane) {
  batteryBand(ctx,lane,0,lane.front,false);
  batteryBand(ctx,lane,lane.front,ARENA.fenceY,true);
  const warn=lane.urgent?'#ff6857':'#ffb354';
  // Each bracket points to the inside of the real input boundary. The
  // coloured rail climbs only while the player's aim is in this lane.
  for(const y of [116,238,354,444]) {
    const tint=y>=lane.front?'#68ffe1':warn;
    for (const d of [-1,1]) {
      const pin=projectPoint(d<0?lane.right:lane.left,y);
      const span=6+pin.scale*5.8;
      const x=pin.sx+d*5;
      ctx.beginPath();
      ctx.moveTo(x,pin.sy-span*.87);ctx.lineTo(x+d*span,pin.sy);
      ctx.lineTo(x,pin.sy+span*.87);ctx.lineTo(x+d*span*.33,pin.sy);ctx.closePath();
      ctx.strokeStyle='#2b1822';ctx.lineWidth=2.3;ctx.stroke();
      ctx.fillStyle=tint;ctx.fill();
    }
  }
  for(const [y,dy] of [[83,1],[462,-1]]) {
    const p=projectPoint(lane.center,y);
    const w=7+p.scale*4.4;
    ctx.beginPath();
    ctx.moveTo(p.sx-w,p.sy-dy*4);
    ctx.lineTo(p.sx,p.sy+dy*7);
    ctx.lineTo(p.sx+w,p.sy-dy*4);
    ctx.closePath();
    ctx.strokeStyle='#24121d';ctx.lineWidth=2.1;ctx.stroke();
    ctx.fillStyle=y>=lane.front?'#7fffe7':warn;
    ctx.fill();
  }
}
