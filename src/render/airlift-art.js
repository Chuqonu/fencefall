import { projectPoint } from './camera3d.js';
import { SIDES,oval,shell,disk } from './rig-shapes.js';
import { panel,line,orb,rim } from './ink.js';
import { projectedRing } from './mission-rings.js';
import { drawGlowSprite } from './textures.js';

const TURN=Math.PI*2;
const DARK='#0b1727';
const WHITE='#f5faec';
const INK=0x132039;
const ALLOY=0x9cadc4;
const hex=n=>'#'+n.toString(16).padStart(6,'0');

function canopy(b,p) {
  const gap=p.canopy;
  if (gap<.09) return;
  const w=14.72*gap;
  const y=10.71+gap*13.46;
  const h=6.31*gap;
  if(p.armed) for (const d of SIDES) {
    b.segment(d*1.47*gap,y-2.93,1,2.48*gap,d*w*1.16,y+h,0,3.96*gap,0x386dae,.89,.84,.41,.22);
    b.segment(d*1.52*gap,y-.95,2.48*gap,1.14*gap,d*w*1.18,y+h+2.5*gap,1.82*gap,1.54*gap,p.hue,.96,.83,.51,.76);
    b.segment(d*w*.92,y+h*.26,.17,1.61*gap,d*w*1.31,y+h*1.39,.17,.13,ALLOY,.83,.59,.55,.31);
  } else for(let i=-1;i<=1;i++) {
    const x=i*w*.58;
    const top=y+h*(1-.28*Math.abs(i));
    b.segment(x,y-2.21,0,w*.44,x*.54,top,0,w*.27,i===0?ALLOY:0xc94a39,
      1.26,.39,.14,.17,9);
    b.segment(x,y-2.44,w*.43,w*.084,x*.52,top,w*.32,w*.051,p.hue,.69,.57,.43,.36);
  }
  for(const d of SIDES) {
    const rootY=p.armed?y+.42*h:y-2.1;
    b.segment(w*d*.86,rootY,0,.72,6.91*d,6.42,1,.58,ALLOY,1,.68,.63,.18);
    b.segment(w*d*.39,y-1.57,w*.31,.62,3.94*d,6.42,6.11,.51,p.hue,1,.68,.53,.3);
  }
}

export function cargoRig(b,p) {
  canopy(b,p);
  shell(b,0,0,0,9.42,7.94,8.3,INK,.06,.74);
  shell(b,0,0,0,9.66,5.53,8.59,p.armed?0x1f6993:0x9c3225,.09,.53);
  for(const d of SIDES) {
    shell(b,0,d*6.16,0,10.26,1.51,8.89,ALLOY,.07,.78);
    b.segment(d*8,-6.71,7.67,1.32,d*8,6.76,7.47,1.33,p.hue,.8,.84,.53,.52);
    b.segment(d*8,5.75,-8.8,1.49,d*8,6.71,7.41,1.36,p.hue,.8,.93,.46,.41);
  }
  disk(b,0,1.42,7.45,5.73,1.39,INK,.02,.39,.73);
  if(p.armed) {
    disk(b,0,1.56,8.33,4.09,1.23,p.hue,.94,.39,.64);
    oval(b,0,1.76,9.19,2.41,2.46,1.38,INK,0,.18);
    oval(b,0,1.96,10,1.14,1.16,.73,0xffffff,.72);
  } else {
    b.segment(0,-2.88,10.12,.21,0,5.16,7.72,4.37,p.hue,.52,.95,.31,.76);
    b.segment(-3.18,4.7,8.66,.81,3.18,4.7,8.66,.81,0xffdfaf,1,.57,.42,.61);
  }
}

export function paintCargo(c,p) {
  const q=projectPoint(p.x,p.y,p.z);
  const hue=hex(p.hue);
  c.save();
  c.translate(q.sx,q.sy);
  c.scale(q.scale,q.scale);
  c.rotate(p.turn*.67);
  c.lineJoin='round';c.lineCap='round';
  if(p.canopy>.09) {
    const w=p.canopy*14.72,y=-9.45-11.85*p.canopy;
    for(const d of SIDES) {
      line(c,d*w*.87,p.armed?y-1.39:y+1,d*7,-5,1.47,'#addbea');
      line(c,d*w*.39,y+1,d*4,-5,.87,hue);
    }
    if(p.armed) {
      for(const d of SIDES) {
        panel(c,[d*w*.11,y+3.31,d*w*.11,y-1.42,d*w*1.33,y-8.24,d*w*.99,y-.16],
          [hue,'#3883af','#122a51'],DARK,1.26);
        line(c,d*w*.12,y-1.38,d*w*1.29,y-8,1.46,hue);
      }
    } else {
      const fabric=['#ffe4ac','#fb6543','#9e2b39'];
      panel(c,[-w,y+2,-w*.83,y-2,-w*.4,y-5,0,y-6.62,w*.4,y-5,w*.83,y-2,w,y+2,
        w*.69,y+.89,w*.33,y+2,0,y+1,-w*.34,y+2,-w*.66,y+.89],fabric,DARK,1.21);
      panel(c,[-w*.31,y+1.49,-w*.18,y-5.81,w*.16,y-5.81,w*.31,y+1.49,0,y+.73],WHITE,null);
    }
  }
  panel(c,[-10,-6,-7,-9,7,-9,10,-6,10,7,7,9,-7,9,-10,7],
    p.armed?['#76e7f4','#245887',DARK]:['#ffbd6b','#b23528',DARK],DARK,1.5);
  panel(c,[-10,-5,10,-5,10,6,-10,6],DARK);
  for(const d of SIDES)line(c,8*d,-5,8*d,6,2.34,hue);
  if(p.armed) {
    orb(c,0,0,4.17,DARK,hue,1.56);
    orb(c,0,0,1.43,WHITE);
  } else {
    panel(c,[-4.21,-3.42,4.21,-3.42,3.44,1.73,0,4.76,-3.44,1.73],hue,null);
    line(c,-2.31,-2.27,2.31,-2.27,.84,WHITE);
  }
  drawGlowSprite(c,0,0,10.87,hue,.19);
  c.restore();
}

function impactArea(c,v) {
  const p=v.pad||v.burst;
  if(!p) return;
  const spot=projectPoint(p.x,p.y,0);
  const hue=hex(p.hue);
  const lock=p.locked;
  const a=v.burst?1-p.age:1;
  projectedRing(c,p,p.radius);
  c.globalAlpha=(v.burst?.18:lock?.11:.06)*a;
  c.fillStyle=hue;
  c.fill();
  c.globalAlpha=.86*a;
  c.setLineDash?.(lock||v.burst?[]:[6,5]);
  c.lineWidth=2.79;c.strokeStyle=DARK;c.stroke();
  c.lineWidth=lock?1.91:1.24;c.strokeStyle=hue;c.stroke();
  c.setLineDash?.([]);
  if(v.burst) {
    projectedRing(c,p,p.radius*(v.reduced?.88:.11+.89*p.age));
    c.lineWidth=2.13;c.strokeStyle=hue;c.stroke();
    if(!v.reduced) for(let i=0;i<7;i++) {
      const angle=i*TURN/7;
      const distance=(.14+.6*p.age)*p.radius*spot.scale;
      const dx=Math.sin(angle)*distance,dy=Math.cos(angle)*distance*.72;
      line(c,spot.sx+dx*.46,spot.sy+dy*.53,spot.sx+dx,spot.sy+dy,1.47,hue);
    }
  } else {
    const x=spot.sx,y=spot.sy;
    for (const [w,col] of [[3.42,DARK],[1.57,hue]]) {
      for(const d of SIDES) {
        line(c,x+d*4.71,y,x+d*8.41,y,w,col);
        line(c,x,y+d*4.71,x,y+d*8.41,w,col);
      }
    }
    if(lock)orb(c,x,y,2.31,hue,DARK);
    else if(p.guided)rim(c,x,y,4.42,0,TURN,1.04,WHITE);
  }
  c.globalAlpha=1;
}

export function drawAirliftHud(c,v,slots) {
  c.save();c.lineJoin='round';c.lineCap='round';
  impactArea(c,v);
  const p=v.pod;
  if (p) {
    const q=projectPoint(p.x,p.y,p.z);
    const x=q.sx,y=q.sy;
    const hue=hex(p.hue);
    const r=Math.max(8.71,q.scale*13);
    const progress=p.ratio;
    // On a dense wave the soldier directly in front of the box can
    // hide the mesh. A small reticle keeps its location and allegiance.
    if (p.canopy>.41) {
      const w=Math.max(5.6,q.scale*15.43)*p.canopy;
      const cy=y-q.scale*(9.61+p.canopy*11.29);
      if(p.armed) {
        for(const d of SIDES) for(const [size,col] of [[2.61,DARK],[1.16,hue]]) {
          line(c,x+d*w*.18,cy,x+d*w*1.25,cy-w*.51,size,col);
        }
      } else {
        for(const [size,col] of [[2.54,DARK],[1.26,hue]]) {
          rim(c,x,cy+w*.78,w*1.21,Math.PI*1.19,Math.PI*.62,size,col);
        }
      }
    }
    if(p.armed) {
      orb(c,x,y,2.33,DARK,hue,1.11);
      orb(c,x,y,.92,WHITE);
    } else {
      panel(c,[x-2.85,y-2.33,x+2.85,y-2.33,x+2.31,y+1.67,x,y+3.21,x-2.31,y+1.67],hue,DARK,1.03);
      line(c,x-1.28,y-1.22,x+1.28,y-1.22,.82,WHITE);
    }
    slots.push({sx:x,sy:y-4.61,w:r+4.26,h:r+7.31,reserved:true});
    if(v.pad) {
      const aim=projectPoint(v.pad.x,v.pad.y,0);
      const dx=aim.sx-x,dy=aim.sy-y;
      const dist=Math.hypot(dx,dy);
      if(dist>24) {
        c.setLineDash?.([2.35,3.04]);c.globalAlpha=.74;
        line(c,x+dx*(r+2)/dist,y+dy*(r+2)/dist,aim.sx-dx*8/dist,aim.sy-dy*8/dist,1.19,hue);
        c.setLineDash?.([]);c.globalAlpha=1;
      }
    }
    for (const side of SIDES) {
      const a=side>0?-.7:Math.PI-.7;
      rim(c,x,y,r,a,1.4,3.58,DARK);
      rim(c,x,y,r,a,1.4,1.59,hue);
    }
    if(!p.locked && !p.guided) {
      rim(c,x,y,r,Math.PI*.17,Math.PI*.66,3.66,DARK);
      rim(c,x,y,r,Math.PI*.17,Math.PI*.66,1.03,'#69798a');
      if(progress>.001)rim(c,x,y,r,Math.PI*(.83-.66*progress),Math.PI*.66*progress,1.97,WHITE);
    } else if(p.guided) {
      panel(c,[x-2.94,y+r-2,x+2.94,y+r-2,x,y+r+2.33],hue,DARK,1.07);
    }
  }
  c.restore();
}
