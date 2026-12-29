import { projectPoint } from './camera3d.js';
import { panel,orb,line,rim } from './ink.js';
import { SIDES,oval,arc,shell,disk } from './rig-shapes.js';
import { projectedRing } from './mission-rings.js';

const TURN=Math.PI*2;
const STEEL=0xb0c5cb;
const SLATE=0x33415c;
const GOLD=0xffbd4a;
const DARK=0x0d1929;
const INK='#091524';
const FROST='#e0f7fc';
const MINT='#73ffe0';
const AMBER='#ffc164';
const HOT='#ff7747';
const PLATE=['#f1f6f5','#8198a4','#303f4c'];
const hex=n=>'#'+n.toString(16).padStart(6,'0');

export function scrapRig(b,p) {
  shell(b,0,0,0,8.72,3.17,6.54,SLATE,.09,.72);
  for(const d of SIDES) {
    b.segment(-7,2.88,-d*3.78,1.77,7,3.22,d*3.78,1.89,d>0?STEEL:GOLD,.92,.88,.76,.19);
    shell(b,d*6.16,.49,4.81,1.34,3.11,1.46,p.hue,.52,.64);
  }
  disk(b,0,4.17,1.53,4.24,1.1,DARK,.08,1.53,.47);
  oval(b,0,5.19,1.82,2.04,1.87,2.71,p.hue,.71,.41);
}

export function coilRig(b,p) {
  const light=p.reverse?0xff6436:0x3d98f0;
  disk(b,0,0,-2.47,11.74,2.64,SLATE,.06,.58,.68);
  arc(b,0,0,1.4,10.64,-.27,Math.PI+.54,2.66,GOLD,.14,.58);
  for(const d of SIDES) {
    const x=d*9.76;
    const north=(d===1)!==p.reverse;
    b.segment(x,0,2.12,3.08,x,-8.31,7.12,3.07,STEEL,1.31,.94,.76);
    b.segment(x,-4.21,4.89,3.17,x,-8.37,7.17,3.36,north?light:0xff5243,1,.9,.42,.51);
    b.segment(x,-7.86,7.12,3.02,x,-9.12,7.86,3.09,0xfaffee,1,.92,.51,.26);
  }
  disk(b,0,1.18,3.22,5.34,1.66,DARK,.05,.53,.73);
  arc(b,0,1.11,5.01,5.08,1.57,p.charge*TURN,1.36,p.hue,.66,.53);
  oval(b,0,1.57,5.84,2.37,2.67,1.21,p.hue,.92,.49);
}

export function switchRig(b,p) {
  shell(b,0,2.77,0,23.71,2.71,23.1,DARK,.05,.76);
  // Project from the same switch centre as the hit test. Rail caps and
  // pressure plates are still visible beneath the centred weapon glyph.
  for (const d of SIDES) {
    const x=d*21.83;
    b.segment(x,1.47,-40,2.52,x,1.47,40,2.52,SLATE,1.24,.91,.76);
    b.segment(x,3.84,-40,1.53,x,3.84,40,1.53,STEEL,.86,.91,.77);
    shell(b,x,5.46,-22.61,4.47,4.01,6.14,p.hue,p.selected?.96:.29,.58);
    shell(b,x,4.62,23.73,3.91,3.01,5.88,p.hue,p.selected?.91:.24,.58);
  }
  for (const z of [-31,31])b.segment(-27.1,1.24,z,1.94,27.1,1.24,z,1.94,SLATE,.87,.96,.67);
  shell(b,0,6.31,0,13.76,3.21,8.93,SLATE,.08,.76);
  for(const d of SIDES) {
    shell(b,16.11*d,6.12,0,2.71,4.18,11.8,STEEL,.05,.71);
    shell(b,16.11*d,9.17,0,2.77,1.24,8.38,p.hue,p.selected?.98:.41,.41);
    b.segment(6*d,3.7,3,1.21,9.1*d,5,16.2,1.42,GOLD,1.3,.92,.7,.16);
  }
  const y=p.selected?7.63:12.31;
  b.segment(0,5,-10,1.71,0,y,-15.24,1.61,STEEL,1,.91,.74);
  b.segment(-7,y,-15.24,1.95,7,y,-15.24,1.95,p.hue,1,.82,.72,.62);
}

export function couplingRig(b,p) {
  disk(b,0,0,0,8.6,2.57,DARK,.04,.54,.71);
  arc(b,0,0,1.7,7.76,0,TURN,1.76,p.hue,p.active?.97:.42,.54);
  for(const d of SIDES)shell(b,5.2*d,.6,3.41,1.89,4.67,1.62,STEEL,.13,.67);
}

// Crates and switches retain their steel footprint under the brighter,
// full-resolution symbols. A symbol by itself remains usable in a crowd.
export function paintSteel(c,p) {
  const at=projectPoint(p.x,p.y,p.z);
  c.save();c.translate(at.sx,at.sy);c.scale(at.scale,at.scale);c.rotate(p.turn);
  c.lineJoin='round';c.lineCap='round';
  const color=hex(p.hue);
  if(p.key==='switch') {
    for (const d of SIDES) {
      line(c,21.82*d,-21.11,21.82*d,21.11,5.31,INK);
      line(c,21.82*d,-21.11,21.82*d,21.11,2.51,'#afbcc4');
      line(c,-27.12,17.31*d,27.12,17.31*d,2.51,'#485064');
      for (const h of [-14,14])orb(c,21.82*d,h,4.1,color,INK,.82);
    }
    panel(c,[-18,-7,-15,-11,15,-11,18,-7,18,4,-18,4],PLATE,INK,1.21);
    panel(c,[-13,-10,13,-10,13,4,-13,4],INK);
    line(c,-8,-13,8,-13,2.44,color);
    for(const d of SIDES) {
      line(c,d*16,-8,d*16,1,2.82,color);
      line(c,d*6,4,d*9,8,1.53,AMBER);
    }
  } else if(p.key==='coil') {
    orb(c,0,0,11.66,'#334256',INK,1.1);
    rim(c,0,0,9.8,Math.PI-.27,Math.PI+.54,4.76,AMBER);
    for(const d of SIDES) {
      line(c,9.27*d,0,9.27*d,8,5.36,'#95aebe');
      line(c,9.27*d,4.23,9.27*d,7.78,5.81,(d>0)!==p.reverse?'#519eda':'#e54937');
    }
  } else if(p.key==='scrap') {
    panel(c,[-9,-4,-2,-7,9,-5,8,6,-7,6],PLATE);
    line(c,-6.89,-4.28,6.89,2.61,2.57,AMBER);
    line(c,-6.89,2.61,6.89,-4.28,2.57,'#ccd8d4');
  } else orb(c,0,0,8.72,INK,color,1.31);
  c.restore();
}

function scrapHud(c,p,slots) {
  const {sx:x,sy:y,scale}=projectPoint(p.x,p.y,p.z);
  const hue=hex(p.hue);
  const r=Math.max(5.86,9.42*scale);
  slots.push({sx:x,sy:y,w:r+2.82,h:r+2.82,reserved:true});
  c.save();c.translate(x,y);c.scale(r,r);
  // A cut-corner ingot, deliberately distinct from XP or gems.
  panel(c,[-1,-.48,-.53,-.93,.69,-.75,1,-.12,.68,.76,-.62,.8,-1,.41],
    '#1a2631',INK,.57);
  panel(c,[-1,-.48,-.53,-.93,.69,-.75,1,-.12,.68,.76,-.62,.8,-1,.41],
    '#273748',hue,.21);
  panel(c,[-.73,-.24,-.28,-.62,.53,-.53,.72,-.13,.3,.37,-.52,.32],PLATE,null);
  line(c,-.34,.36,.16,-.45,.24,INK);
  line(c,.02,.54,.48,-.12,.19,hue);
  c.restore();
  if(p.hold) {
    rim(c,x,y,r+2.61,0,TURN,3.88,INK);
    rim(c,x,y,r+2.61,-Math.PI*.5,TURN*p.hold,1.98,MINT);
  }
}

function magnetHud(c,m,chips,slots) {
  const q=projectPoint(m.x,m.y,m.z);
  const r=Math.max(8.97,q.scale*12.61);
  let closest=24,combined=0;
  const points=chips.map(p=>projectPoint(p.x,p.y,p.z));
  for(let i=0;i<points.length;i++) {
    const a=points[i];
    const dist=Math.hypot(q.sx-a.sx,q.sy-a.sy);
    closest=Math.min(closest,dist);
    if(dist>23)continue;
    for(let j=0;j<i;j++) {
      const b=points[j];
      if(Math.hypot(a.sx-b.sx,a.sy-b.sy)<12)
        combined=Math.max(combined,chips[i].count);
    }
  }
  // The magnet itself is not a hit target. Hang its polarity gauge clear
  // of a tightening cluster, leaving all five tappable scrap centres fixed.
  const amount=Math.min(1,Math.max(0,(24-closest)/12));
  const slide=Math.max(m.boss?.36:0,amount*amount*(3-2*amount));
  const x=q.sx+slide*Math.tanh((q.sx-180)*.026)*18.74;
  let drop=slide*25.34;
  for(const p of points) {
    const depth=p.sy-q.sy;
    const cross=Math.min(1,Math.max(0,(29-Math.abs(p.sx-x))/12));
    const reach=Math.min(1,Math.max(0,(58-depth)/21));
    drop=Math.max(drop,(depth+27.6)*cross*reach*slide);
  }
  const y=q.sy+drop;
  if(slide>.09) {
    line(c,q.sx,q.sy,x,y,3.3,INK);
    line(c,q.sx,q.sy,x,y,1.27,m.reverse?HOT:'#91cee9');
  }
  if(combined>=2 && typeof c.fillText==='function') {
    const tx=x+(x<180?1:-1)*(r+14.96);
    slots.push({sx:tx,sy:y,w:11.32,h:7.14,reserved:true});
    panel(c,[tx-10,y-6,tx+9,y-6,tx+11,y-4,tx+11,y+6,tx-10,y+6],INK,MINT,.86);
    c.fillStyle=MINT;c.textAlign='center';c.textBaseline='middle';c.font='900 10px system-ui,sans-serif';
    c.fillText('×'+combined,tx,y+.47,19);
  }
  slots.push({sx:x,sy:y,w:r+4,h:r+3,reserved:true});
  c.save();c.translate(x,y);
  rim(c,0,0,r,Math.PI-.24,Math.PI+.48,5.32,INK);
  rim(c,0,0,r,Math.PI-.24,Math.PI+.48,2.63,m.urgent||m.warned?HOT:AMBER);
  for(const d of SIDES) {
    const dx=r*d;
    line(c,dx,0,dx,5.51,5.72,INK);
    line(c,dx,0,dx,5.51,3.64,(d>0)!==m.reverse?'#58ceff':'#ff583f');
    line(c,dx-1.14,5.32,dx+1.14,5.32,1.41,FROST);
  }
  orb(c,0,.46,5.82,INK,'#617c93',.77);
  rim(c,0,.46,5.11,-Math.PI*.5,m.charge*TURN,1.31,m.reverse?HOT:MINT);
  panel(c,[-2.85,1.1,.57,-3.32,.31,-.34,2.67,-.31,-.62,4.14,-.48,1.24],FROST,null);
  if(m.reverse || m.warned) for(const d of SIDES) {
    const dx=(r+6.33)*d;
    panel(c,[dx,0,dx-d*3.41,-3.91,dx-d*3.41,3.91],HOT,INK,.9);
  }
  c.restore();
}

function pathLinks(c,view) {
  for(const l of view.links) {
    if(!l.chain)continue;
    const a=projectPoint(l.x0,l.y0,l.z0),b=projectPoint(l.x1,l.y1,l.z1);
    const len=Math.hypot(b.sx-a.sx,b.sy-a.sy);
    if(len<12.7)continue;
    c.globalAlpha=.92;
    c.setLineDash?.([3.81,2.76]);
    line(c,a.sx,a.sy,b.sx,b.sy,2.64,INK);
    line(c,a.sx,a.sy,b.sx,b.sy,1.17,hex(l.hue));
    c.setLineDash?.([]);c.globalAlpha=1;
  }
}

export function drawSalvageHud(c,v,slots) {
  c.save();c.lineJoin='round';c.lineCap='round';
  pathLinks(c,v);
  const f=v.flash;
  if(f) {
    c.globalAlpha=1-f.age;
    for(const p of f.points) {
      const hue=f.hit?MINT:HOT;
      projectedRing(c,p,(.16+f.age*.84)*f.radius);
      c.strokeStyle=hue;c.lineWidth=1.48;c.stroke();
      const q=projectPoint(p.x,p.y,0);
      rim(c,q.sx,q.sy,5.44+f.age*6.12,0,TURN,2,hue);
    }
    c.globalAlpha=1;
  }
  if(v.magnet)magnetHud(c,v.magnet,v.chips,slots);
  for(const chip of v.chips)if(!chip.hold)scrapHud(c,chip,slots);
  for(const chip of v.chips)if(chip.hold)scrapHud(c,chip,slots);
  c.restore();
}

function insignia(c,role,ink) {
  if(role==='gun') {
    for(const d of SIDES) {
      line(c,d*2.46,2,d*2.46,-3.97,2.72,ink);
      orb(c,d*2.46,-3.93,1.72,ink);
      orb(c,d*2.46,-3.93,.82,INK);
    }
    panel(c,[-4.6,1,4.6,1,5.7,4.41,-5.7,4.41],ink,null);
  } else {
    panel(c,[-5.4,-4,0,-1.36,5.4,-4,5.4,-1.14,0,1.19,-5.4,-1.14],ink,null);
    panel(c,[-4.75,.64,0,2.92,4.75,.64,4.75,3.26,0,5.81,-4.75,3.26],ink,null);
  }
}

function junction(c,p,slots) {
  const q=projectPoint(p.x,p.y,p.z);
  const x=q.sx,y=q.sy;
  const r=p.key==='switch'?12:7.32;
  const hue=hex(p.hue);
  slots.push({sx:x,sy:y,w:r+2,h:r+2,reserved:true});
  c.save();c.translate(x,y);
  if(p.key==='switch') {
    panel(c,[-14,-7,-9,-12,9,-12,14,-7,14,7,9,12,-9,12,-14,7],['#495868','#192b3e',INK],hue,1.4);
    line(c,-7.3,-9.7,7.3,-9.7,.85,'#9fb8c5');
    for(const d of SIDES)orb(c,11.13*d,.45,.92,hue);
    if (p.selected) {
      panel(c,[-7,-14,0,-19,7,-14,0,-8],MINT,INK,1.49);
      line(c,-2.47,-14,-.52,-12.61,1.32,INK);
      line(c,-.53,-12.61,2.65,-15.72,1.32,INK);
    }
    c.save();c.scale(1.42,1.42);insignia(c,p.role,hue);c.restore();
  } else {
    orb(c,0,0,r+.63,INK,INK,1.61);
    rim(c,0,0,r,0,TURN,p.active?1.79:1.04,hue);
    c.save();c.scale(.86,.86);insignia(c,p.role,hue);c.restore();
    if(p.progress>0)rim(c,0,0,r,-Math.PI*.5,TURN*p.progress,1.72,FROST);
    if(p.active && !p.hold) {
      const angle=TURN*p.winding-Math.PI*.5;
      orb(c,Math.cos(angle)*r,Math.sin(angle)*r,1.37,FROST,INK,.54);
      for(const d of SIDES) {
        const y=d*(r+1.37);
        panel(c,[0,y,3.06,y+d*3.16,-3.06,y+d*3.16],HOT,INK,1.04);
      }
    }
  }
  if(p.hold>0 && !p.selected) {
    rim(c,0,0,r+3.26,0,TURN,3.68,INK);
    rim(c,0,0,r+3.26,-Math.PI*.5,p.hold*TURN,2.09,MINT);
  }
  c.restore();
}

export function drawTrainHud(c,v,slots) {
  c.save();c.lineJoin='round';c.lineCap='round';
  pathLinks(c,v);
  for(const sw of v.switched)junction(c,sw,slots);
  for(const p of v.pins)junction(c,p,slots);
  if(v.flash) {
    const {x,y,age,freed}=v.flash;
    const q=projectPoint(x,y,0);
    const hue=freed?MINT:HOT;
    c.globalAlpha=1-age;
    const r=5.11+(v.reduced?5.2:age*13.91);
    rim(c,q.sx,q.sy,r,0,TURN,1.83,hue);
    for(const d of SIDES) {
      line(c,q.sx+d*(r+1.48),q.sy,q.sx+d*(r+5.57),q.sy,1.73,hue);
    }
  }
  c.restore();
}
