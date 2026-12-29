// Companion line work for the Canvas renderer. Positions are in the same
// model space as the surrounding hand-drawn enemies.
import { TURN } from './actor-motion.js';
import { drawGlowSprite } from './textures.js';

const SIDES = [-1,1];
const INK = '#090b1c';
const IVORY = '#f7f8f5';
const GOLD = '#e2ae5f';
const MOON = '#a5eaff';
const FLARE = '#ff7a42';

function circle(ctx,x,y,r,color) {
  ctx.beginPath();
  ctx.arc(x,y,r,0,TURN);
  ctx.fillStyle=color;
  ctx.fill();
}

function arc(ctx,x,y,r,from,to,color,width) {
  ctx.beginPath();
  ctx.strokeStyle=color;
  ctx.lineWidth=width;
  ctx.arc(x,y,r,from,to);
  ctx.stroke();
}

function facet(ctx,x,y,rx,ry,angle,base,highlight) {
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(angle);
  ctx.fillStyle=base;
  ctx.beginPath();
  ctx.moveTo(0,-ry);
  ctx.lineTo(rx,0);
  ctx.lineTo(0,ry);
  ctx.lineTo(-rx,0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle='#131322';
  ctx.lineWidth=.46;
  ctx.stroke();
  ctx.fillStyle=highlight;
  ctx.beginPath();
  ctx.moveTo(0,-ry);
  ctx.lineTo(.4*rx,0);
  ctx.lineTo(0,.65*ry);
  ctx.lineTo(-rx,0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function eclipseColor(f) {
  return f.last ? FLARE : MOON;
}

// Corona and eclipse, drawn behind the existing moving cloak and hood.
export function paintSunCorona(ctx, pose) {
  const f=pose.finale;
  const active=eclipseColor(f);
  const spin=Math.sin(pose.cycle*TURN)*.08;
  const offset=f.last ? 4.7-4.18*f.charge : 7.18-4.6*f.charge;
  ctx.save();
  ctx.translate(0,-50.7);
  drawGlowSprite(ctx,0,0,43,active,.68);
  circle(ctx,0,0,25.6,'#121021');
  circle(ctx,0,0,24.86,f.last ? FLARE : '#ffd077');
  circle(ctx,0,0,23.73,f.last ? '#ffc37e' : IVORY);
  // Two opaque, offset discs make the luminous crescent disappear into
  // totality as the half-health firing signal approaches full charge.
  const cover=ctx.createRadialGradient(offset-4,-3,3,offset,.24,23.87);
  cover.addColorStop(0, '#1c1634');
  cover.addColorStop(.8,'#090818');
  cover.addColorStop(1,'#181431');
  circle(ctx,offset,-.24,22.45+f.charge*1.39,cover);
  arc(ctx,offset,-.24,22.45+f.charge*1.39,2.73,4.83,active,.71);
  for(let i=0;i<8;i++) {
    const a=i*TURN/8+spin;
    const lit=f.last && i<Math.floor(8*f.charge);
    arc(ctx,0,0,28.36,a+.08,a+.72,'#100e26',3.7);
    arc(ctx,0,0,28.36,a+.08,a+.72,lit ? active : GOLD,1.77);
    arc(ctx,0,0,27.24,a+.08,a+.39,IVORY,.36);
    const x=Math.cos(a)*28.1, y=Math.sin(a)*28.1;
    facet(ctx,x,y,1.74,i%2 ? 3.77 : 6.11,a+Math.PI/2,lit ? '#d0443b' : '#527492',lit ? '#ffce71' : MOON);
  }
  for (const side of SIDES) {
    const a=side*Math.PI*.5;
    arc(ctx,0,0,32,a,a+Math.PI*f.charge,active,f.last ? 1.45 : .75);
  }
  ctx.restore();
}

export function paintSunCore(ctx, pose) {
  const f=pose.finale;
  const active=eclipseColor(f);
  const x=1.84+1.34*f.charge;
  ctx.save();
  ctx.translate(0,-31.63);
  drawGlowSprite(ctx,0,0,17.44,active,.61+.26*f.charge);
  circle(ctx,0,0,8.72,INK);
  circle(ctx,0,0,7.14,active);
  circle(ctx,x,-.27,6.17,INK);
  arc(ctx,0,0,8.42,.63,5.36,GOLD,1.24);
  arc(ctx,0,0,7.43,2.04,4.51,IVORY,.66);
  for(const side of SIDES) {
    facet(ctx,0,side*9.48,1.36,2.21,0,GOLD,active);
  }
  ctx.restore();
}

export function paintSunMask(ctx, pose, y) {
  const f=pose.finale;
  const active=eclipseColor(f);
  for (const d of SIDES) {
    facet(ctx,d*7.63,y-8.21,2.07,9.51,d*.58,'#3d2a44',GOLD);
    facet(ctx,d*7.31,y+1.42,1.29,5.61,d*.09,'#654020',GOLD);
    facet(ctx,d*3.68,y-4.94,1.33,4.82,d*1.14,'#6f491b',GOLD);
    drawGlowSprite(ctx,d*3.52,y,5.4,active,.65);
    facet(ctx,d*3.41,y-.43,1.17,2.82,d*1.28,active,IVORY);
    facet(ctx,d*3.51,y+3.12,.48,2.15,d*1.13,'#7d582e',GOLD);
  }
  facet(ctx,0,y-6.62,1.69,2.42,0,active,IVORY);
  facet(ctx,0,y+4.11,1.42,3.48,0,'#8c591d',GOLD);
}

export function paintSunWrist(ctx, pose, x, y) {
  const f=pose.finale;
  const active=eclipseColor(f);
  circle(ctx,x,y,4.76,INK);
  drawGlowSprite(ctx,x,y,8.44,active,.65);
  circle(ctx,x,y,1.82,active);
  circle(ctx,x,y,1.14,IVORY);
  arc(ctx,x,y,4.12,-.57,4.34,GOLD,1.08);
  if(f.last) arc(ctx,x,y,6.13,Math.PI,Math.PI+f.charge*TURN,active,.82);
}

function strut(ctx,x1,y1,x2,y2,width,color) {
  ctx.beginPath();
  ctx.strokeStyle=color;
  ctx.lineWidth=width;
  ctx.moveTo(x1,y1);
  ctx.lineTo(x2,y2);
  ctx.stroke();
}

export function paintGateCore(ctx,f) {
  const color=f.charge<.01 ? '#79ffdd' : f.warning>.65 ? '#ff4739' : '#ffb842';
  circle(ctx,0,-23.4,9.8,INK);
  arc(ctx,0,-23.4,7.36,0,TURN,'#5a7182',1.66);
  arc(ctx,0,-23.4,5.8,.62,5.56,color,1.18);
  circle(ctx,0,-23.4,3.15,color);
  drawGlowSprite(ctx,0,-23.4,11,color,.48);
}

export function paintGateHalf(ctx,f,d,spread) {
  const color=f.last ? '#ff8056' : '#ffd163';
  const x=d*(15.5+spread);
  const tower=d*21.5;
  ctx.fillStyle='#1c354c';
  ctx.fillRect(tower-5.5,-70,11,11);
  ctx.fillStyle='#6d8591';
  ctx.fillRect(tower-5.7,-70,11.4,1.31);
  for (let i=0;i<2;i++) ctx.fillRect(tower-5.5+i*7,-73.5,4,3.7);
  for (let i=0;i<3;i++) {
    ctx.fillStyle=f.warning>(i+.34)/3 ? (f.warning>.72 ? '#ff5738' : color) : INK;
    ctx.fillRect(tower-3.81,-62-i*2.42,7.62,1.26);
  }
  ctx.fillStyle='rgba(11,42,72,.83)';
  ctx.fillRect(x-10.4,-42.1,20.8,33.4);
  for (const end of SIDES) {
    strut(ctx,x+d*7.36,-24+end*15.73,x-d*8.21,-24+end*11,2.14,'#849dae');
    strut(ctx,x+d*7.18,-24+end*15.11,x-d*8.11,-24+end*10.42,.83,color);
  }
  const a=d>0 ? -Math.PI/2 : Math.PI/2;
  const dx=d*(1.08+spread);
  arc(ctx,dx,-24,9.71,a,a+Math.PI,INK,5.35);
  arc(ctx,dx,-24,9.71,a,a+Math.PI,color,3.14);
  arc(ctx,dx,-24,6.74,a+.09,a+Math.PI-.09,MOON,1.18);
  for(let i=0;i<3;i++) {
    const t=a+.31+i*1.23;
    circle(ctx,dx+Math.cos(t)*9.71,-24+Math.sin(t)*9.71,.84,INK);
  }
  if(d===1 && f.charge>.94) {
    circle(ctx,0,-24,5.57,INK);
    circle(ctx,0,-25,2,color);
    ctx.fillStyle=color;
    ctx.fillRect(-.91,-25,1.82,4.23);
  }
  const edge=x+d*5.36;
  ctx.fillStyle=INK;
  ctx.fillRect(edge-3.35,-36.42,6.7,24.84);
  for(let i=0;i<6;i++) {
    ctx.fillStyle=f.stacks>i*2+(d>0?1:0) ? color : '#334062';
    ctx.fillRect(edge-2.42,-35.2+i*3.92,4.84,2.84);
  }
}

export function paintPilotFins(ctx,pose) {
  const {charge}=pose.finale;
  const phase=pose.cycle*TURN;
  for (const d of SIDES) {
    const y=-45-Math.sin(phase+d*.42)*1.42*pose.motion;
    const crest=y-12.36-6.04*charge;
    const outer=d*(30.54+charge*2.38);
    const gradient=ctx.createLinearGradient(d*11,-38,outer,crest);
    gradient.addColorStop(0,'#053147');
    gradient.addColorStop(.48,'#0c808b');
    gradient.addColorStop(1,'#62ffe1');
    ctx.fillStyle=gradient;
    ctx.beginPath();
    ctx.moveTo(d*12,y+9);
    ctx.quadraticCurveTo(d*26,y-4.5,outer,crest);
    ctx.lineTo(outer+d*1.2,y+.8);
    ctx.lineTo(outer-d*3.7,y-1.6);
    ctx.lineTo(outer-d*2.4,y+5.5);
    ctx.lineTo(d*17,y+10);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth=1.22;
    ctx.strokeStyle=GOLD;
    ctx.stroke();
    for(let i=0;i<3;i++) strut(ctx,d*(19+i*3),y+3-i*2.84,d*(21+i*3),y+7-i*2.84,1.17,'#50fcd9');
    facet(ctx,outer,crest,1.21,4.11,d*.33,'#189898','#81fff2');
    const by=-15+Math.sin(phase+d*1.23)*2.26;
    strut(ctx,d*31.61,by-5.44,d*31.61,by+6.73,.88,GOLD);
    circle(ctx,d*31.61,by,2.37,GOLD);
    circle(ctx,d*31.61,by-2.06,1.67,MOON);
    drawGlowSprite(ctx,d*31.61,by-2.06,7,MOON,.56);
  }
}

export function paintCompass(ctx,pose) {
  const f=pose.finale;
  const light=f.last ? '#6fffd4' : '#6bf1ff';
  ctx.save();
  ctx.translate(0,-48.7);
  circle(ctx,0,0,11.6,INK);
  arc(ctx,0,0,10.54,0,TURN,GOLD,1.78);
  arc(ctx,0,0,8.87,-2.23,2.24,light,.71);
  arc(ctx,0,0,12.67,Math.PI+.16,Math.PI+.16+f.charge*Math.PI*.89,light,1.34);
  for(let i=0;i<8;i++) {
    const a=i*TURN/8,x=Math.cos(a),y=Math.sin(a),r=i%2 ? 7.4 : 6.15;
    strut(ctx,x*r,y*r,x*9,y*9,.78,'#ffcf87');
  }
  const a=2.64-2.29*f.charge+.18*Math.sin(pose.cycle*TURN)*pose.motion;
  const x=Math.cos(a), y=-Math.sin(a);
  facet(ctx,x*3.94,y*3.94,1.59,4.92,Math.PI*.5-a,'#b83c2c','#ff8048');
  facet(ctx,-x*3.13,-y*3.13,1.52,3.91,Math.PI*.5-a,'#5184a0',light);
  circle(ctx,0,0,1.47,'#ffde9e');
  ctx.restore();
}

function plate(ctx,points,fill,edge=INK) {
  ctx.beginPath();
  ctx.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2) ctx.lineTo(points[i],points[i+1]);
  ctx.closePath();
  ctx.fillStyle=fill;
  ctx.fill();
  ctx.strokeStyle=edge;
  ctx.lineWidth=.8;
  ctx.stroke();
}

export function paintInverter(ctx,pose) {
  const f=pose.finale;
  const a=pose.cycle*TURN;
  const core=f.exposed ? '#fff1bb' : '#'+f.tint.toString(16).padStart(6,'0');
  const split=f.exposed ? 5.55 : .32;
  ctx.save();
  ctx.translate(0,-32.61-pose.attack*2.8);
  drawGlowSprite(ctx,0,0,30,'#5652e0',.37);
  for(const d of SIDES) {
    const primary=d>0 ? '#ed58dc' : '#50e6ff';
    const dark=d>0 ? '#47206a' : '#194970';
    const x=d*(6.46+split);
    const outer=d*(23.62+split*.32);
    const h=-11.6-Math.sin(a+d*1.3)*2.76*pose.motion;
    facet(ctx,outer,h,5.7,15.08,d*.26,dark,'#7788b6');
    facet(ctx,outer,h,1.91,8.01,d*.26,primary,IVORY);
    const g=ctx.createLinearGradient(x-8,-19,x+8,15);
    g.addColorStop(0,'#a8bad7');
    g.addColorStop(.28,dark);
    g.addColorStop(.8,'#191532');
    plate(ctx,[x*.54,-23,x*1.85,-19,x*2.43,-3,x*1.91,13,x*.72,25,
      x*.16,19,x*.21,-5],g,primary);
    facet(ctx,x*1.23,-22,2.48,10.45,d*.45,dark,primary);
    strut(ctx,x*1.15,-20,x*1.51,-7,1.1,primary);
    facet(ctx,d*(5.84+split),-14.51,1.5,4.72,d*1.14,primary,IVORY);
    const start=d>0 ? -1.33 : 1.81;
    arc(ctx,0,0,18.7+split,start,start+2.66,dark,4.17);
    arc(ctx,0,0,18.7+split,start,start+2.66,primary,1.57);
    arc(ctx,0,0,18.25+split,start+.18,start+.92,'#d6fbff',.45);
  }
  circle(ctx,0,0,12.21,INK);
  arc(ctx,0,0,11.55,0,TURN,'#99c3e5',1.53);
  drawGlowSprite(ctx,0,0,16.48,core,.69);
  facet(ctx,0,0,f.exposed ? 4.12 : 7.29,9.8,0,core,IVORY);
  for(let i=0;i<4;i++) {
    const t=Math.PI*.84-i*Math.PI*.224;
    const x=Math.cos(t)*20.1,y=Math.sin(t)*17.44;
    if(i<f.stacks) drawGlowSprite(ctx,x,y,6.51,core,.72);
    facet(ctx,x,y,2.84,4.61,0,i<f.stacks ? core : INK,i<f.stacks ? IVORY : '#4b5874');
  }
  if(f.warning>0) arc(ctx,0,0,14.77,-.5*Math.PI,f.warning*TURN-.5*Math.PI,'#ff6f22',1.62);
  ctx.restore();
}

export function paintBattery(ctx,pose) {
  const f=pose.finale;
  const c=f.charge;
  const brace=c>0 ? Math.min(1,.14+c*3.2) : 0;
  const scan=Math.sin(pose.cycle*TURN)*4.1*pose.motion;
  const light=f.last || c>.68 ? '#ff512f' : '#ffb94c';
  const hull=ctx.createLinearGradient(0,-49,0,-8);
  hull.addColorStop(0,'#9aab83');
  hull.addColorStop(.28,'#586c53');
  hull.addColorStop(.54,'#435444');
  hull.addColorStop(1,'#172328');
  plate(ctx,[-16,-50,16,-50,23,-34,16,-12,-16,-12,-23,-34],hull,'#4a574a');
  plate(ctx,[-13,-43,13,-43,11,-31,-11,-31],'#262f43','#b2bcc2');
  plate(ctx,[-17,-27,17,-27,12,-14,-12,-14],'#364243','#86998d');
  strut(ctx,-8,-36,8,-36,2.57,'#b72e29');
  strut(ctx,scan-3,-36,scan+3,-36,1.73,'#ffe886');
  drawGlowSprite(ctx,scan,-36,6.12,'#ff5944',.68);
  plate(ctx,[-18,-11.73,18,-11.73,17,-5,-17,-5],'#e68b33');
  for(let i=-2;i<=2;i++) strut(ctx,i*6-2,-5.2,i*6+2,-11.51,2.29,INK);
  for(let i=0;i<3;i++) strut(ctx,-9,-23+i*3,9,-23+i*3,1.88,INK);
  for(const d of SIDES) {
    const braceX=d*(25.41+brace*5.42);
    strut(ctx,d*16,-20,braceX,-10,5.13,INK);
    strut(ctx,d*16,-20,braceX,-10,2.72,'#819296');
    ctx.fillStyle='#485a4d';
    ctx.fillRect(braceX-3.15,-12,6.3,10);
    strut(ctx,braceX-5,-2,braceX+5,-2,2.61,INK);
    strut(ctx,braceX-2,-8,braceX+2,-8,2.06,'#ff8b3c');
    circle(ctx,d*13,-20,3.49,INK);
    circle(ctx,d*13,-20,2.11,light);
    drawGlowSprite(ctx,d*13,-20,6.32,light,.4);
    const tx=d*(17.73+c*3.41);
    const ty=-51.8-7.11*c+pose.attack*2.8;
    const bx=d*13+scan*.24;
    strut(ctx,bx,-32,tx,ty,12.37,INK);
    strut(ctx,bx,-32,tx,ty,10.52,'#47555d');
    strut(ctx,bx-1.54,-32,tx-1.54,ty,6.83,'#859490');
    strut(ctx,bx-2.14,-32,tx-2.14,ty,1.06,'#afb7ae');
    for(let i=1;i<=3;i++) {
      const x=bx+(tx-bx)*i/5;
      const y=-32+(ty+32)*i/5;
      strut(ctx,x-6,y-d*1.31,x+6,y+d*1.31,1.92,i===2 ? '#ea8438' : INK);
    }
    circle(ctx,tx,ty,8.32,'#182832');
    arc(ctx,tx,ty,7.25,0,TURN,'#a9b6b2',1.81);
    circle(ctx,tx,ty,5.83,INK);
    arc(ctx,tx,ty,4.68,0,TURN,'#555e56',1.11);
    drawGlowSprite(ctx,tx,ty,10.3,light,.19+.57*c);
    circle(ctx,tx,ty,1.88+c*2.24,light);
    circle(ctx,tx-.3,ty-.42,.84+c*1.24,IVORY);
    if (c>0) arc(ctx,tx,ty,9.45,-Math.PI*.5,TURN*c-Math.PI*.5,light,1.43);
    strut(ctx,d*4,-45,d*4,-56,1.35,'#283043');
    for(let i=0;i<3;i++) circle(ctx,d*(11+2*i),-28, .69,'#d6cab2');
    circle(ctx,d*13,-20,1.24,'#fff2c2');
  }
  plate(ctx,[-6.3,-57,6.3,-57,6.3,-51,-6.3,-51],'#37494a');
  strut(ctx,-4,-54,4,-54,1.68,light);
}

export function paintFurnace(ctx,pose) {
  const f=pose.finale;
  const heat=f.charge;
  const core=heat>.74 ? '#ff3e19' : heat>.33 ? '#ff941f' : '#8bf4ff';
  const iron='#3b2730';
  const salt='#b0ddee';
  for (const d of SIDES) {
    for(let i=0;i<3;i++) {
      const x=d*(18.57+i*4.11);
      const y=-49-i*1.23;
      facet(ctx,x,y,3.58,i===1 ? 12.81 : 7.89,d*(i+.6)*.13,'#598397',salt);
      strut(ctx,x-d,y+3,x+d*1.42,y-4,.96,core);
    }
    ctx.fillStyle='#201720';
    ctx.fillRect(d*13.73-2.43,-38.44,4.86,17.41);
    for(let j=0;j<5;j++) {
      ctx.fillStyle=heat>(j+.44)/5 ? '#ffad3d' : '#53596b';
      ctx.fillRect(d*13.73-1.92,-24.5-j*3.07,3.84,1.82);
    }
  }
  ctx.save();
  ctx.translate(0,-31.4);
  circle(ctx,0,0,11.21,INK);
  circle(ctx,0,0,9.72,iron);
  circle(ctx,0,0,8.41,core);
  drawGlowSprite(ctx,0,0,15.37,core,.38+heat*.54);
  circle(ctx,0,0,2.1+heat*2.71,'#fffacc');
  arc(ctx,0,0,9.8,0,TURN,'#b57942',1.36);
  for(let i=0;i<8;i++) {
    const a=i*TURN/8;
    const u=a+heat*.63-.54;
    const r=2.54+heat*3.68;
    const x=Math.cos(a),y=Math.sin(a);
    strut(ctx,x*8.92,y*8.92,Math.cos(u)*r,Math.sin(u)*r,3.35,iron);
    circle(ctx,x*9.46,y*9.46,1.06,'#c29772');
  }
  if(heat>0) arc(ctx,0,0,11.73,-Math.PI*.5,heat*TURN-Math.PI*.5,core,1.12);
  ctx.restore();
}
