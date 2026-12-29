import { projectPoint } from './camera3d.js';
import { line,rim,orb,panel } from './ink.js';
import { SIDES,arc,oval } from './rig-shapes.js';
import { drawGlowSprite } from './textures.js';

const TURN=Math.PI*2;
const DARK='#0e1835';
const hex=n=>'#'+n.toString(16).padStart(6,'0');

export function prismRig(b,p) {
  const l=p.hue;
  const r=p.detached?7.76:6.53;
  const heat=p.armed?.64:.27;
  const shell=p.echo?0x6f457f:0x2872a3;
  b.segment(0,-10,0,.15,0,-.97,0,r*.97,shell,.83,.98,.79,.12,11);
  b.segment(0,-1.11,0,r,0,10.88,0,.08,l,.89,.97,.74,heat,11);
  for(const d of SIDES) {
    b.segment(0,10.11,0,.23,d*r,.06,3.2,.83,0xe4ffff,.98,.44,.65,.67);
    b.segment(d*r,.06,3.22,.88,0,-10.38,0,.33,l,.88,.57,.65,.36);
  }
  b.segment(.1,9.98,.91,.21,0,.05,r*.86,1.18,0xfffbec,.72,.75,.69,.94);
  oval(b,0,0,r*.88,1.74,2.81,1.62,l,p.armed?1.7:.8,.28,11);
  if(p.armed)arc(b,0,0,1.61,r+3.15,Math.PI*.5,TURN*p.charge,1.19,l,.82,.52);
}

export function paintMissionLinks(ctx,view) {
  if(!view?.links) return;
  ctx.save();
  ctx.lineCap='round';
  for(const a of view.links) {
    const p=projectPoint(a.x0,a.y0,a.z0),q=projectPoint(a.x1,a.y1,a.z1);
    if(a.current) continue; // soft edge already painted by the Canvas gate
    const tint=hex(a.hue);
    const width=Math.max(a.pulse||a.spark?1.2:3.7,a.width*(p.scale+q.scale)*.46);
    if (a.pulse) {
      ctx.setLineDash?.(a.guide?[4,4]:[]);
      ctx.globalAlpha=Math.min(.93,a.gain*1.75);
      line(ctx,p.sx,p.sy,q.sx,q.sy,width+.75,DARK);
      line(ctx,p.sx,p.sy,q.sx,q.sy,width,tint);
      ctx.setLineDash?.([]);
    } else {
      ctx.globalAlpha=Math.min(.42,a.gain*.42);
      line(ctx,p.sx,p.sy,q.sx,q.sy,width*1.84,tint);
      ctx.globalAlpha=Math.min(1,a.gain);
      line(ctx,p.sx,p.sy,q.sx,q.sy,width,tint);
      line(ctx,p.sx,p.sy,q.sx,q.sy,Math.max(.92,width*.36),'#f5ffff');
      if(!a.spark) drawGlowSprite(ctx,q.sx,q.sy,width*1.93,tint,.72);
    }
  }
  ctx.restore();
}

export function paintPrism(ctx,p) {
  if(!p)return;
  const q=projectPoint(p.x,p.y,p.z);
  const tint=hex(p.hue);
  const r=p.detached?7.76:6.53;
  ctx.save();
  ctx.translate(q.sx,q.sy);
  ctx.scale(q.scale,q.scale);
  ctx.rotate(p.turn*.35);
  ctx.lineJoin='round';
  panel(ctx,[0,-10.88,r,0,0,10.38,-r,0],p.echo?'#653990':'#236c9f',DARK,1.84);
  panel(ctx,[0,-10.88,-r,0,.44,1.31],tint,null);
  panel(ctx,[0,-10.88,r,0,.44,1.31],'#b6e3fc',null);
  panel(ctx,[.44,1.31,r,0,0,10.38],tint,null);
  line(ctx,0,-9.96,.44,1.31,1.28,'#ffffff');
  orb(ctx,0,.18,1.56,'#ffffff');
  drawGlowSprite(ctx,0,.29,9.45,tint,p.armed?.75:.33);
  if(p.armed)rim(ctx,0,0,r+3.15,-Math.PI*.5,TURN*p.charge,1.47,tint);
  ctx.restore();
}

// A small full-resolution bracket remains distinct on a 320 CSS px board.
export function drawPrismHud(ctx,view,slots) {
  const p=view?.prism;
  if(!p) return;
  const q=projectPoint(p.x,p.y,p.z);
  const tint=hex(p.hue);
  const r=Math.max(8,11.7*q.scale);
  slots.push({sx:q.sx,sy:q.sy,w:r+4,h:r+3,reserved:true});
  ctx.save();
  ctx.lineCap='round';
  for(const d of SIDES) {
    const x=q.sx+r*d;
    for(const [w,c] of [[3.31,DARK],[1.56,tint]]) {
      line(ctx,x,q.sy,x-d*2.6,q.sy-3.13,w,c);
      line(ctx,x,q.sy,x-d*2.6,q.sy+3.13,w,c);
    }
  }
  const guide=view.links.find(l=>l.guide);
  if(guide) {
    const q1=projectPoint(guide.x1,guide.y1,guide.z1);
    const a=Math.atan2(q1.sy-q.sy,q1.sx-q.sx);
    const distance=Math.hypot(q1.sy-q.sy,q1.sx-q.sx);
    if(distance>29) {
      const h=.58*distance;
      ctx.translate(q.sx+Math.cos(a)*h,q.sy+Math.sin(a)*h);
      ctx.rotate(a);
      panel(ctx,[-3.64,-3.69,4.77,0,-3.64,3.69,-1.67,0],tint,DARK,1);
      if (p.strong)panel(ctx,[-10.51,-3.54,-4.55,0,-10.51,3.54,-8.55,0],tint,DARK,1);
    }
  }
  ctx.restore();
}
