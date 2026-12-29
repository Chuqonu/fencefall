import { railPose, railBlade, railTube } from './rail-pose.js';
import { panel, line, rim, orb } from './ink.js';
import { SIDES } from './rig-shapes.js';
import { drawGlowSprite } from './textures.js';

const INK='#0b182a';
const RED=['#ffa056','#cb4e29','#762534'];
const GOLD=['#fff5bf','#f4ac4a','#98481d'];
const STEEL=['#d3e7ed','#718b9e','#32445c'];
const IRON=['#78919c','#324358','#101729'];

function chimney(c,p,d,light) {
  const q=railTube(p,d);
  const x=17.28,y=-q.y+q.z*.29, cap=-q.ty+q.tz*.29-y;
  c.save();c.scale(d,1);c.translate(x,y);
  panel(c,[-8,2,-9,-7,-5,-12,5,-12,9,-7,9,6],RED);
  line(c,7,0,7,cap,2.81,INK);
  line(c,7,-1,7,cap,1.42,'#d4e8e8');
  panel(c,[-5,1,-4,cap,4,cap,5,1],IRON);
  line(c,-3,-1,-3,cap+1,1.04,'#94adbc');
  if (cap< -8) {
    panel(c,[-6,-4,-6,-8,6,-8,6,-4],RED);
    line(c,-5,cap+5,5,cap+5,1.5,light);
  }
  c.translate(0,cap);
  c.scale(1,.59+p.raised*.4);
  orb(c,0,0,7.11,'#48657a',INK,1.22);
  rim(c,0,0,6.41,3.42,2.17,1.09,'#c1d6d7');
  orb(c,0,0,5.21,INK);
  const hot=p.active||p.exposed;
  orb(c,0,0,2.69+p.charge*1.07,hot?light:'#4a2938');
  if (hot) {
    orb(c,-.45,-.34,1.3+p.charge*1.28,'#fff3c7');
    drawGlowSprite(c,0,0,8,light,p.glow*.43);
  }
  c.restore();
}

function roller(c,p) {
  c.save();c.translate(0,-6.61);
  panel(c,[-24,-6.83,24,-6.83,24,6.83,-24,6.83],['#536173',INK,'#31354a']);
  for (let i=0;i<4;i++) {
    const q=railBlade(p,i);
    const facing=q.z+q.h*.21;
    if (facing<-.19) continue;
    const y=-q.h*5.92+q.z*1.4;
    const tip=-q.h*9.14+q.z*2.09+facing*1.44;
    line(c,-22,y,22,y,1.97,'#465774');
    for(let j=-2;j<=2;j++) {
      const x=j*8.26;
      panel(c,[x-3.73,y-1.08,x+3.73,y-1.08,x+2.62,tip,x-2.27,tip],i%2?GOLD:STEEL,INK,.58);
      line(c,x-2.06,tip,x+2.12,tip,.76,i%2?'#fbe7a3':'#c8e0e8');
    }
  }
  for (const d of SIDES) {
    c.save();c.scale(d,1);
    panel(c,[22,-7,25,-7,27,-4,27,4,25,7,22,7],STEEL);
    line(c,26,-4,26,4,1.84,'#d95130');
    c.restore();
  }
  c.restore();
}

export function paintRailbreaker(c,e,l) {
  const p=railPose(e,l.recoil||0);
  const hot='#'+p.hot.toString(16).padStart(6,'0');
  c.save();
  c.lineCap='round';c.lineJoin='round';
  const y=-p.h+p.z*.29;
  panel(c,[-23,-4,-28,-7,-27,-21,27,-21,28,-7,23,-4],IRON);
  panel(c,[-24,-16,-24,y-4,-10,y-11,10,y-11,24,y-4,24,-16],RED);
  panel(c,[-12,y,-10,y-16,10,y-16,12,y],RED);
  panel(c,[-10,y-11,-8,y-17,8,y-17,10,y-11],INK);
  line(c,-3,y-14,3,y-14,1.61,hot);
  panel(c,[-11,y-15,-9,y-22,9,y-22,11,y-15],IRON);
  for(let j=0;j<3;j++) line(c,-3,y-20+j*1.5,3,y-20+j*1.5,.81,'#deb87b');
  for(const d of SIDES) line(c,d*6,y-21,d*6,y-16,1.31,'#96aec0');
  for (const d of SIDES) {
    chimney(c,p,d,hot);
    c.save();c.scale(d,1);
    line(c,27,-8,27,-16,2.48,'#4b6271');
    line(c,27,-10+Math.cos(p.drive)*2.3,27,-18+Math.cos(p.drive)*2.3,1.1,'#b4d1d9');
    panel(c,[11,y-3,25,y-7,26,y+12,16,y+13],RED);
    panel(c,[13,y-1,25,y-5,24,y+1,13,y+3],INK);
    panel(c,[13,y+.14,24,y-3,23,y+.25,13,y+2],hot,null);
    line(c,13,y-1,25,y-5,1.66,'#ffa94c');
    orb(c,19.36,y+7.46,4.29,'#587083',INK);
    orb(c,19.36,y+7.46,3.07,'#a4bfcc');
    orb(c,19.36,y+7.46,2.21,'#ffeda5');
    c.restore();
  }
  const h=y+3.24;
  orb(c,0,h-3.26,14.6,'#893029',INK);
  orb(c,0,h-1,14.56,'#d35031',INK);
  orb(c,0,h,12.9,'#202534','#e29347',2.14);
  rim(c,0,h,13.2,3.46,2.16,1.32,'#ffd596');
  orb(c,0,h,9.12,INK,'#654b41');
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4;
    orb(c,11.37*Math.sin(a),h+Math.cos(a)*11.37,.82,'#c9dce1');
  }
  for(let i=0;i<3;i++) {
    const x=(i-1)*5.12;
    const live=!p.active || i<p.slots;
    line(c,x,h-(i===1?6.89:4.68),x,h+4.45,2.98,live?hot:'#445267');
    if(live) line(c,x-.41,h-4,x-.41,h+3,1.11,'#ffefc9');
  }
  drawGlowSprite(c,0,h,12,hot,.15*p.glow);
  roller(c,p);
  c.restore();
}
