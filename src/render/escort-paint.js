import { crabClaw, crabPose } from './crab-pose.js';
import { projectPoint } from './camera3d.js';
import { paintChain } from './dawn-field.js';
import { drawGlowSprite } from './textures.js';

const BLUE='#102739';
const TYRE='#081423';
const MILK='#ecffed';
const JADE='#4bffc4';
const AQUA='#7cebff';
const AMBER='#ffb64e';
const RUST='#eb5c38';

function heading(t,p) {
  const q=projectPoint(t.x+t.turn*8,t.y-8,0);
  return Math.atan2(q.sx-p.sx,p.sy-q.sy);
}

function stroke(c,x,y,tx,ty,w,col) {
  c.beginPath();c.moveTo(x,y);c.lineTo(tx,ty);
  c.lineWidth=w;c.strokeStyle=col;c.stroke();
}

function shape(c,points,fill,edge=TYRE,w=.77) {
  c.beginPath();c.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2) c.lineTo(points[i],points[i+1]);
  c.closePath();
  c.fillStyle=fill;c.fill();
  if (edge) { c.strokeStyle=edge;c.lineWidth=w;c.stroke(); }
}

function plate(c,x,y,w,h,cut,col,edge=TYRE) {
  shape(c,[x+cut,y,x+w-cut,y,x+w,y+cut,x+w,y+h-cut,x+w-cut,y+h,
    x+cut,y+h,x,y+h-cut,x,y+cut],col,edge);
}

function plus(c,x,y,r,hue) {
  const w=r*.34;
  c.fillStyle=hue;
  c.fillRect(x-w,y-r,2*w,2*r);
  c.fillRect(x-r,y-w,2*r,2*w);
}

function lamp(t) {
  return t.lost ? RUST : t.hit>.18 ? AMBER : t.guarded ? AQUA : JADE;
}

export function paintTowLine(ctx,view,entries) {
  if (!view?.target || !view.truck) return;
  const a=entries.find(item=>item.enemy.id===view.target.id)?.anchor;
  if (!a) return;
  const p=projectPoint(view.truck.x,view.truck.y,14);
  let pin=[a.x,a.y-a.size.height*a.scale*.54];
  if (view.target.pose?.finale?.id==='rescue' && view.target.pose?.rescue?.hook) {
    const c=crabPose(view.target);
    const j=crabClaw(c,c.side);
    pin=[a.x+j.pinX*a.scale,a.y+(-j.pinY+j.pinZ*.28)*a.scale];
  }
  paintChain(ctx,pin,[p.sx,p.sy],view.urgent,view.bow*(a.scale+p.scale)*.5);
}

export function paintTruck(ctx,t) {
  const p=projectPoint(t.x,t.y,0);
  const tint=lamp(t);
  const cap=t.lost?'#898579':MILK;
  const body=t.lost?'#624237':'#27968f';
  const iron=t.lost?'#9f795c':'#a9ede5';
  ctx.save();
  ctx.translate(p.sx,p.sy);
  ctx.rotate(heading(t,p));
  ctx.scale(p.scale,p.scale);
  ctx.globalAlpha*=t.visible;
  ctx.lineJoin='round';
  ctx.fillStyle='rgba(1,8,14,.67)';
  ctx.beginPath();ctx.ellipse(0,2.36,17,14.7,0,0,Math.PI*2);ctx.fill();
  for(const d of [-1,1]) {
    for(const z of [-12,2,9.4]) {
      const x=12.76*d;
      plate(ctx,x-2.81,z-4.17,5.62,8.1,1.57,TYRE);
      stroke(ctx,x+1.27*d,z-3,x+1.27*d,z+3,1,'#477081');
      const y=z+2.6*Math.cos(t.tire+z);
      stroke(ctx,x,y,x+2.2*d,y,.9,iron);
    }
  }
  ctx.translate(0,-t.bounce+(t.lost?1.6:0));
  plate(ctx,-12.53,-19.47,25.06,30.14,3.5,BLUE);
  plate(ctx,-12.37,-21.13,24.74,14.31,2.8,body);
  shape(ctx,[-10.62,-19.57,-8.64,-23.4,8.64,-23.4,10.62,-19.57],cap);
  plate(ctx,-10.81,-19.77,21.62,6,1.4,'#152c3a');
  stroke(ctx,-9.21,-18.72,9,-18.72,.62,AQUA);
  plate(ctx,-11.61,-15.98,23.22,7.43,1.72,cap);
  plate(ctx,-9,-15.58,18,6.61,1.31,body);
  for(const d of [-1,1]) {
    stroke(ctx,0,-14.75,d*5.22,-10.58,1.92,tint);
    stroke(ctx,d*10.8,-15.9,d*14.62,-17.12,1.64,iron);
    plate(ctx,d*14.62-1.26,-19.2,2.52,4.38,1,iron);
    stroke(ctx,d*11.61,-6.67,d*11.61,9,3.04,cap);
    stroke(ctx,d*11.77,-4.67,d*11.77,7.21,1.27,tint);
  }
  plate(ctx,-10.28,-8.74,20.56,20.87,2.61,body);
  plate(ctx,-10.79,-10.04,21.58,15.58,2.06,iron);
  plate(ctx,-8.49,-9.06,16.98,13.37,1.59,BLUE);
  plus(ctx,0,-2.53,5.21,MILK);
  for(const d of [-1,1]) {
    const glow=t.blocked?RUST:AMBER;
    const x=d*7.57;
    drawGlowSprite(ctx,x,-11.04,5.4,glow,.3+.45*(d<0?t.blink:1-t.blink));
    plate(ctx,x-2.05,-12.23,4.1,2.41,.58,glow);
    plate(ctx,x-1.49,6.36,2.98,4.86,.77,tint);
    stroke(ctx,d*10.95,.31,d*10.95,9.04,1.44,tint);
    stroke(ctx,d*10.22,.54,d*10.22,8.71,.65,MILK);
    stroke(ctx,d*6.15,8.17,d*8.97,8.17,1.33,MILK);
    if (!t.lost) drawGlowSprite(ctx,x,8.68,6.81,tint,.73);
  }
  plate(ctx,-11.81,10.8,23.62,3.28,.84,iron);
  for(let i=-2;i<=2;i++) stroke(ctx,i*4.25-.94,13.56,i*4.25+.94,11.11,1.18,BLUE);
  stroke(ctx,-5.53,10.13,5.53,10.13,1.27,tint);
  if(t.hit>.02) {
    ctx.globalAlpha*=t.hit*.66;
    drawGlowSprite(ctx,0,-8,26,'#ff6032',.81);
  }
  ctx.restore();
}

function arrow(c,x,y,r,col) {
  shape(c,[x-r,y+r*.47,x,y-r*.44,x+r,y+r*.47,x+r,y+r*.99,x,y+.19*r,x-r,y+r*.99],col,TYRE,1.03);
}

function danger(c,x,y) {
  shape(c,[x,y-8.1,x+8.1,y+6.22,x-8.1,y+6.22],AMBER,'#3a150e',1.57);
  c.fillStyle='#442215';
  c.fillRect(x-1.1,y-3,2.2,4.23);c.fillRect(x-1.06,y+2.54,2.12,1.99);
}

// A segmented plate remains legible at the far bank. The wheels and light
// bar stay in the world pass, while this high-resolution cue survives smoke.
export function drawEscortHud(ctx,view,slots) {
  const t=view?.truck;
  if (!t) return;
  const p=projectPoint(t.x,t.y,0);
  const tint=lamp(t);
  const w=Math.max(28,t.maxHp*8+2);
  const x=Math.round(p.sx-w*.5);
  const y=Math.round(p.sy+Math.max(8,15.7*p.scale));
  const angle=heading(t,p);
  const pinY=-Math.max(15,27*p.scale);
  slots.push({sx:p.sx,sy:p.sy-6,w:w*.5+8,h:Math.max(24,29*p.scale),reserved:true});
  ctx.save();
  ctx.globalAlpha*=t.visible;
  ctx.lineJoin='round';
  ctx.lineCap='round';
  ctx.translate(p.sx,p.sy);
  ctx.rotate(angle);
  const r=Math.max(9,15.4*p.scale);
  if (t.lost) {
    for(const d of [-1,1]) {
      stroke(ctx,d*6,pinY-6,-d*6,pinY+6,4,TYRE);
      stroke(ctx,d*6,pinY-6,-d*6,pinY+6,2.51,RUST);
    }
  } else if (t.safe) {
    shape(ctx,[-8,pinY,-5,pinY-3,-2,pinY,6,pinY-9,9,pinY-6,-2,pinY+6],JADE,TYRE,1.3);
  } else if (view.hazard) {
    danger(ctx,0,pinY-3);
  } else if (!view.target) {
    arrow(ctx,0,pinY-3,5.84,tint);
    arrow(ctx,0,pinY-8.5,5.84,tint);
  }
  if (t.guarded || view.target || t.hit>.12) {
    const col=view.target?(view.urgent?'#ff593c':AMBER):tint;
    for(const d of [-1,1]) {
      const z=(r+2)*d;
      const pts=[z-2*d,-r,z+2*d,-r+4,z+2*d,r*.29,z-1*d,r*.62];
      for(const [weight,hue] of [[3.7,TYRE],[1.87,col]]) {
        ctx.beginPath();ctx.moveTo(pts[0],pts[1]);
        for(let i=2;i<pts.length;i+=2)ctx.lineTo(pts[i],pts[i+1]);
        ctx.lineWidth=weight;ctx.strokeStyle=hue;ctx.stroke();
      }
    }
  }
  ctx.restore();
  ctx.save();
  ctx.globalAlpha*=t.visible;
  ctx.fillStyle='#071923';ctx.fillRect(x-8,y-2,w+10,8);
  plus(ctx,x-4,y+2,3,tint);
  for(let i=0;i<t.maxHp;i++) {
    const x0=Math.round(w*i/t.maxHp),x1=Math.round(w*(i+1)/t.maxHp);
    ctx.fillStyle=i<t.hp?(t.repair>.02?'#d7fff8':tint):'#604650';
    ctx.fillRect(x+x0,y,x1-x0-1,4);
  }
  if(t.repair>.02 && !t.reduced && !t.lost) {
    const x0=x+w+6,y0=y-5-14*(1-t.repair);
    plus(ctx,x0,y0,5,TYRE);plus(ctx,x0,y0,3.92,JADE);
  }
  ctx.restore();
}
