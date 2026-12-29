// Catch nets use fixed world dimensions. The camera scales the glowing
// indicators independently so even a distant buoy remains legible.
import { projectPoint } from './camera3d.js';
import { SIDES, shell, oval, disk, arc } from './rig-shapes.js';
import { panel, line, orb, rim } from './ink.js';
import { drawGlowSprite } from './textures.js';

const TURN=Math.PI*2;
const DARK='#071625';
const WHITE='#eefffd';
const BRIGHT='#71ffda';
const ORANGE='#ff9957';
const hex=n=>'#'+n.toString(16).padStart(6,'0');
const IRON=0x2b546b;
const STEEL=0xa9c9d4;

export function buoyRig(b,m) {
  const glow=m.urgent||m.surge?1:.51;
  const r=10.91;
  oval(b,0,0,0,r,r,r,IRON,.06,.75);
  for (let i=0;i<8;i++) {
    const a=TURN*i/8;
    const x=Math.cos(a),y=Math.sin(a);
    b.segment(x*8,y*8,-.45,2.67,x*13.71,y*13.71,-2.3,1.41,STEEL,.87,.82,.72);
    oval(b,x*13.77,y*13.77,-2.36,1.87,1.91,1.86,m.hue,glow,.48);
  }
  disk(b,0,1.76,7.07,8.71,2.03,0x0e2031,.04,.32,.71);
  arc(b,0,1.76,8.42,8.73,0,TURN,1.41,m.hue,glow,.32,.61);
  disk(b,0,1.97,9.35,4.22,1.27,m.hue,glow,.32,.41);
  oval(b,-1.37,3.2,10.31,1.46,1.61,.71,0xffffec,.49,.13);
}

export function gateRig(b,g) {
  const x=g.radius;
  const h=g.open?17:6;
  const glow=g.open?g.aligned?1.16:.71:.12;
  b.segment(-x,1.51,3.85,2.2,x,1.51,3.85,2.2,0x132739,2.76,.92,.75);
  b.segment(-x,2.16,6.64,1.32,x,2.16,6.64,1.32,g.hue,1,.9,.67,glow);
  for(const d of SIDES) {
    shell(b,d*(x+2),h*.5,0,4.63,h*.59,5.44,IRON,.09,.71);
    shell(b,d*(x+2),h-.5,0,5.08,2.1,5.69,STEEL,.04,.82);
    shell(b,d*(x+2),h+1.61,0,3.73,1.81,4.23,g.hue,glow,.34);
    if (g.open) {
      // Each diamond is fastened to the sagging wire at the top.
      for (let i=0;i<4;i++) {
        const end=d*x*i/4, start=d*x*(i+1)/4;
        const a=7.2+i*i*.44, z=7.2+(i+1)*(i+1)*.44;
        b.segment(end,a,-4,1.14,start,z,-4,1.14,g.hue,.9,.76,.65,glow);
        b.segment(end,2.31,6.54,.84,start,z,-4,.86,0x78e9d4,.84,.7,.61,.26);
        b.segment(start,2.31,6.54,.82,end,a,-4,.88,0x4db8bd,.84,.7,.61,.22);
      }
    }
  }
}

function ground(c,x,y,tint,o,w) {
  const a=projectPoint(x,y,0);
  const b=projectPoint(x,y-45,0);
  const grad=c.createLinearGradient(a.sx,a.sy,b.sx,b.sy);
  grad.addColorStop(0,tint);grad.addColorStop(1,'rgba(28,92,99,0)');
  c.globalAlpha=o;
  line(c,a.sx,a.sy,b.sx,b.sy,w,grad);
}

// Anchored meshes form the actual gate silhouettes. Faint upstream
// reflections taper toward the vanishing point.
export function paintGate(c,g) {
  const q=projectPoint(g.x,g.y,0);
  const x=projectPoint(g.x+g.radius,g.y,0).sx-q.sx;
  const y=q.sy;
  const h=g.open?12.17:4.86;
  const tint=hex(g.hue);
  c.save();
  if (g.open) for(const side of SIDES) ground(c,g.x+side*g.radius,g.y,tint,.59,2.11);
  c.globalAlpha=g.open?1:.68;
  const dark='#132637';
  line(c,q.sx-x,y+1.46,q.sx+x,y+1.46,4.71,dark);
  line(c,q.sx-x,y+2.24,q.sx+x,y+2.24,1.42,tint);
  for(const d of SIDES) {
    const xx=q.sx+d*x;
    panel(c,[xx-3,y+2,xx-3,y-h,xx+3,y-h,xx+3,y+2],['#7294a7','#395362',DARK]);
    line(c,xx-3,y-h+.6,xx+3,y-h+.6,2.38,tint);
    if (g.open) {
      for(let i=0;i<4;i++) {
        const y0=y-4.83-i*i*.31,y1=y-4.83-(i+1)*(i+1)*.31;
        const x0=q.sx+d*i*x/4,x1=q.sx+d*(i+1)*x/4;
        line(c,x0,y+1.6,x1,y1,.91,'#56acb8');
        line(c,x1,y+1.6,x0,y0,.94,'#6ed8c3');
        line(c,x0,y0,x1,y1,1.28,tint);
      }
    }
  }
  c.restore();
}

export function paintBuoy(c,m) {
  const q=projectPoint(m.x,m.y,m.z);
  const sg=projectPoint(m.x,m.y,0);
  const tint=hex(m.hue);
  c.save();
  c.translate(sg.sx,sg.sy);
  c.fillStyle='rgba(4,16,28,.76)';
  c.beginPath();c.ellipse(0,1,15*sg.scale,5*sg.scale,0,0,TURN);c.fill();
  c.translate(q.sx-sg.sx,q.sy-sg.sy);
  c.scale(q.scale,q.scale);
  c.rotate(m.turn*.6);
  for(let i=0;i<8;i++) {
    const t=TURN*i/8;
    line(c,8*Math.cos(t),8*Math.sin(t),14*Math.cos(t),14*Math.sin(t),4.36,DARK);
    orb(c,14*Math.cos(t),14*Math.sin(t),1.87,tint);
  }
  orb(c,0,0,11.42,'#2e516d',DARK,1.82);
  orb(c,0,0,8.47,DARK,tint,1.57);
  orb(c,0,0,4.36,tint);
  orb(c,-1.47,-1.21,1.63,WHITE);
  drawGlowSprite(c,0,0,11,tint,.4);
  c.restore();
}

function pointer(c,x,y,s,color,down=false) {
  for(const [w,tint] of [[3.88,DARK],[1.74,color]]) {
    for(const d of SIDES) {
      if(down) line(c,x+s*d,y-s*.91,x,y,w,tint);
      else line(c,x-s,y+s*d,x,y,w,tint);
    }
  }
}

function netHud(c,g,slots) {
  const q=projectPoint(g.x,g.y,0);
  const width=projectPoint(g.x+g.radius,g.y,0).sx-q.sx;
  const x=q.sx, y=q.sy+6.78;
  const tint=hex(g.hue);
  if(!g.open) {
    c.globalAlpha=.66;
    for(const d of SIDES)line(c,x-2.83,y-d*2.83,x+2.83,y+d*2.83,1.34,'#ff9f78');
    c.globalAlpha=1;
    return;
  }
  slots.push({sx:x,sy:y,w:width+3,h:6.77,reserved:true});
  for (const d of SIDES) {
    const xx=x+d*width;
    orb(c,xx,y-4.39,2.21,tint,DARK,1.06);
    if(!g.aligned) pointer(c,x+d*width*.61,y+2.9,3.02,tint,true);
  }
  if(g.aligned) {
    for(const [w,color] of [[4.61,DARK],[2.13,BRIGHT]]) {
      line(c,x-4.31,y,x-1.39,y+3.18,w,color);
      line(c,x-1.39,y+3.18,x+4.84,y-3.41,w,color);
    }
  } else pointer(c,x,y+3.12,4.14,tint,true);
}

function mineHud(c,m,slots) {
  const q=projectPoint(m.x,m.y,m.z);
  const x=q.sx,y=q.sy;
  const r=Math.max(8.2,17.1*q.scale);
  const hue=hex(m.hue);
  const s=m.side;
  slots.push({sx:x+3.6*s,sy:y,w:r+9,h:r+4,reserved:true});
  // Water streaks indicate the actual current. The high-contrast triangular
  // command always points to the lit net, even while a backwash reverses it.
  const drift=m.flow;
  if(Math.abs(drift)>.12) {
    const strength=Math.abs(drift);
    const flip=Math.sign(drift);
    const sx=x-flip*(r+2);
    const sy=y+2.97;
    c.globalAlpha=.85-strength*.15;
    for(let i=0;i<2;i++) {
      const dx=(m.wake+i*.43)%1;
      const k=sx-flip*dx*8;
      const ly=sy+4*i;
      line(c,k,ly,k-flip*strength*13,ly+1.27,1.08,m.surge?ORANGE:'#9fe7fa');
    }
    c.globalAlpha=1;
  }
  for(const d of SIDES) {
    const t=d>0?.43:Math.PI+.43;
    rim(c,x,y,r,t,Math.PI-.86,3.28,DARK);
    rim(c,x,y,r,t,Math.PI-.86,1.34,hue);
  }
  if(m.surge||m.warning) {
    for(const a of [-1.12,1.12]) {
      const z=x+Math.sin(a)*(r+2.6);
      line(c,z,y-r-3.24,z+Math.sin(a)*2,y-r+.57,1.75,ORANGE);
    }
  }
  const steering=m.locked || m.input===s;
  const xx=x+s*(r+7.6);
  if(steering) {
    panel(c,[xx,y,xx-s*7,y-4.29,xx-s*7,y+4.29],m.locked?'#66ecff':BRIGHT,DARK,1.43);
  } else {
    pointer(c,xx,y,s*3.64,m.input===-s?ORANGE:BRIGHT);
    pointer(c,xx-s*4.62,y,s*3.64,m.input===-s?ORANGE:BRIGHT);
  }
}

export function drawSluiceHud(c,v,slots) {
  c.save();c.lineJoin='round';c.lineCap='round';
  for(const p of v.props) if (p.key==='net') netHud(c,p,slots);
  if(v.mine) mineHud(c,v.mine,slots);
  if(v.splash) {
    const b=v.splash;
    const pt=projectPoint(b.x,b.y,b.z);
    const tint=b.ok?BRIGHT:ORANGE;
    const r=(15+34*b.age)*pt.scale;
    c.globalAlpha=1-b.age;
    rim(c,pt.sx,pt.sy,r,0,TURN,2,tint);
    for (let i=0;i<8;i++) {
      const a=i*TURN/8, dx=Math.sin(a)*r,dy=Math.cos(a)*r;
      line(c,pt.sx+dx*.56,pt.sy+dy*.56,pt.sx+dx,pt.sy+dy,1.37,tint);
    }
  }
  c.restore();
}
