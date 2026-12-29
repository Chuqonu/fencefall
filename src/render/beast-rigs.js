// The four silhouettes follow the original field guide. Local Y is height
// above the road, local Z is the direction of travel. Every paw or claw
// shares the projection-corrected contact curve used by the humanoids.
import { TURN } from './actor-motion.js';
import { AMBER, BONE, CORAL, CYAN, DARK, SIDES, STEEL, oval, shell, spike, step } from './rig-shapes.js';

const COAT = 0x9c603e;
const BRINDLE = 0x543332;
const SCALE = 0x23869b;
const SAPPHIRE = 0x124364;

function hyena(e,b,d,recoil) {
  const { cycle, attack, motion } = e.pose;
  const a = cycle*TURN;
  const yaw = Math.sin(a)*motion;
  const bound = Math.cos(a*2)*motion;
  const fore = 10.63-bound*.86-attack*1.24-recoil;
  const hind = 8.19+bound*.77;
  const reach = attack*2.82-recoil*2.41;

  // A sloping back with high forequarters and a short, bristling hackle.
  b.segment(-yaw,hind,-7.76,3.51,yaw,fore,5.95+reach,5.96,COAT,1.05,.18,.09,0,0);
  if (d) {
    oval(b,-yaw,hind,-5.17,4.27,3.54,4.52,BRINDLE);
    for (let i=0;i<5;i++) {
      const x=yaw*(1-i*.44);
      const h=fore+3.33-i*.76;
      const z=4.81+reach-i*2.51;
      spike(b,x,h,z,1.55,x+.32,h+4.18-i*.39,z-3.19,i%2 ? BRINDLE : 0x363443);
    }
    b.segment(-yaw,hind,-7.24,1.71,-yaw*3.31,hind+.86,-12.33,1.12,COAT);
    spike(b,-yaw*3.31,hind+.86,-12.33,1.24,-yaw*6.21,hind+3.21,-15.6,BRINDLE);
  } else {
    spike(b,yaw,fore+2.51,4.22,2.73,-yaw,fore+6.94,-4.12,BRINDLE);
  }

  for (const side of SIDES) {
    for (const end of SIDES) {
      const front=end>0;
      const paw=step(e,b,(side===end?0:.5)+(front ? .073 : 0),3.79,.39);
      const x=side*(front?4.36:3.31);
      const y=front?fore:hind;
      const z=front?3.36+reach:-5.27;
      const fx=x+side*(front?1.21:1.63)+paw.x;
      const fz=end*5.13+paw.z;
      const kx=(x+fx)*.5+side*.97;
      const dy=y-(paw.lift+1.23);
      const dz=fz-z;
      const span=Math.max(1,Math.hypot(dy,dz));
      const bend=Math.sqrt(Math.max(.75,(front?43:36)-span*span*.25));
      const ky=Math.max(paw.lift+1.84,(y+paw.lift+1.23)*.5-end*dz*bend/span);
      const kz=(z+fz)*.5-end*dy*bend/span;
      const cyber=(side<0)===front;
      b.segment(x,y,z,front?2.42:2.13,kx,ky,kz,1.39,front?COAT:BRINDLE,.92,.17);
      b.segment(kx,ky,kz,1.31,fx,paw.lift+1.19,fz,.87,cyber?STEEL:0x705345,.95,.27,cyber ? .88 : .12);
      if(d) {
        oval(b,kx,ky,kz,1.38,1.38,1.36,cyber?DARK:BRINDLE);
        oval(b,fx,paw.lift+.91,fz+.81,1.54,.95,2.16,cyber?STEEL:BRINDLE);
        if(d>1) for (const toe of [-1,0,1]) {
          spike(b,fx+toe*.86,paw.lift+.91,fz+1.88,.49,fx+toe,paw.lift+.12,fz+3.43,BONE);
        }
      }
      b.foot?.(fx,fz,.71,paw.lift);
    }
    if(d) {
      // Shoulder stripes and a steel-capped collar.
      oval(b,yaw+side*4.36,fore,2.01+reach,2.71,3.67,4.32,COAT);
      for(let i=0;i<3;i++) {
        b.segment(yaw+side*3.86,fore+2.6-i*.96,2.02+reach,1,
          yaw+side*6.71,fore+1.79-i*1.33,4.36+reach,.44,BRINDLE,.74,.24);
      }
    }
  }

  const x=1.27*yaw, y=fore+.67, z=7.58+reach;
  b.segment(x,y-2.83,z,3.6,x,y+3.72,z-.23,4.86,0xa86e43,1.09,.48,.13);
  const bite=Math.max(0,attack);
  b.segment(x,y-1.24,z+2.25,2.64,x,y-2.33,z+6.67,1.84,0x624649,.85,.47,.18);
  shell(b,x,y-1.97,z+6.69,1.64,.94,.74,0x201e26);
  if (d) {
    b.segment(x,y-2.39,z+1.61,2.4,x,y-4.23-bite*1.84,z+6.13,1.84,0x472937,.83,.34);
    shell(b,x,y-3.82-bite*.81,z+5.57,1.76,.33,.76,0x9d3944,0,.11);
  }
  for (const side of SIDES) {
    const sx=x+side*2.56;
    const ear=x+side*(6.46+.45*yaw);
    spike(b,sx,y+2.36,z-1.41,2.17,ear,y+7.65,z-3.59,side>0?STEEL:BRINDLE);
    if (d) {
      spike(b,sx,y+2.47,z-.46,1.31,ear-side*.4,y+6.69,z-2.86,0x44282d);
      oval(b,sx,y+.82,z+3.44,1.59,1.36,.8,DARK,.02,.49);
      b.segment(sx+side*1.76,y+2.16,z+2.71,.95,x+side*.52,y+1.1,z+4.03,.43,
        side>0?STEEL:BRINDLE,.68,.35);
      if(d>1) {
        for(const i of [0,1]) spike(b,sx+side*(1.12-i*.29),y+.26-i*1.41,z+1.38,1.12,
          sx+side*2.86,y-1.21-i*1.84,z-.02,COAT);
      }
    }
    oval(b,sx,y+.71,z+4.04,1.01,.81,.67,side>0?CORAL:AMBER,1.58);
    if(d>1) oval(b,sx,y+.79,z+4.64,.39,.51,.18,0xfffbeb,.69);
    spike(b,x+side*1.66,y-2.93,z+5.93,.47,x+side*1.51,y-5.01,z+6.74,BONE);
  }
}

function thunderLizard(e,b,d,recoil) {
  const {cycle,motion,attack}=e.pose;
  const t=cycle*TURN;
  const swing=Math.sin(t)*motion;
  const flex=Math.cos(t)*motion;
  const x=1.46*swing;
  const y=11.23-Math.cos(t*2)*.74*motion-recoil;
  const z=attack*3.61-recoil*2.63;

  // Counterweight tail. Each vertebra lags the last, conserving the reach
  // of the whole tail as the hips swing through a diagonal sprint.
  let px=-x*.75, py=y, pz=-3.72;
  const n=d>1?6:d?4:3;
  const len=16.55/n;
  for(let i=0;i<n;i++) {
    const f=(i+1)/n;
    const yaw=Math.sin(t-f*2.26)*.58*motion;
    const pitch=.24+f*f*.78+.09*flex;
    const tx=px+Math.sin(yaw)*Math.cos(pitch)*len;
    const ty=py+Math.sin(pitch)*len;
    const tz=pz-Math.cos(yaw)*Math.cos(pitch)*len;
    const r=2.69-2.21*f;
    b.segment(px,py,pz,r+2.21/n,tx,ty,tz,r,i%2?SCALE:SAPPHIRE,1,1.1875,.36,.04,7);
    if(d>1 && i%2) oval(b,tx,ty,tz,r+.1,r+.09,r+.1,CYAN,.38,.38);
    px=tx;py=ty;pz=tz;
  }
  oval(b,px,py,pz,1.07,1.37,1.1,AMBER,1.72);
  b.segment(-x*.75,y,-4.84,4.24,x,y+2.73,z+3.41,5.92,SCALE,.96,.21,.28,0,7);
  if (d) {
    for(let i=0;i<4;i++) spike(b,x-i*.41*swing,y+5.21-i*.86,z+2.36-i*2.7,1.46,
      x-i*.42*swing,y+9.37-1.14*i,z-.71-i*2.71,i%2?SCALE:0x4972a2,.11);
    oval(b,x,y+.18,z+4.32,4.51,4.63,2.25,SAPPHIRE,.05,.29,7);
  }

  for(const side of SIDES) {
    // Strong, folded hind legs. Forelimbs are short scythes, not paws.
    const f=step(e,b,side<0 ? 0 : .5,4.16,.47);
    const kx=side*8.77, ky=y-3.41+f.lift*.66, kz=1.11+f.z*.39;
    const fx=side*7.86+f.x, fy=f.lift;
    b.segment(-x*.7+side*3.41,y,-2.12,3.15,kx,ky,kz,2.46,SCALE,.94,.19,.31,0,7);
    b.segment(kx,ky,kz,2.17,fx,fy+3.12,f.z-2.13,1.33,SAPPHIRE,.92,.38,.42);
    b.segment(fx,fy+3.12,f.z-2.13,1.2,fx,fy+.72,f.z+1.43,1.41,STEEL,.91,.3,.33);
    if(d) {
      shell(b,fx,fy+.78,f.z+1.31,1.91,.8,2.43,SAPPHIRE);
      for(const claw of SIDES) spike(b,fx+claw*.86,fy+1.17,f.z+2.74,.65,
        fx+claw*1.53,fy+.14,f.z+4.44,BONE);
    }
    b.foot?.(fx,f.z,.82,f.lift);

    const thrust=Math.max(0,attack)*(side<0?1.0:.74)+flex*side*.27;
    const ex=side*8.55+x, ey=y+.86+thrust, ez=2.69+z+thrust*1.55;
    const wx=side*10.08+x, wy=y-2.26+thrust*1.46, wz=8.72+z+thrust*2.13;
    b.segment(x+side*3.52,y+3.24,z+2.68,2.56,ex,ey,ez,1.89,SCALE,.89,.16,.48,0,7);
    b.segment(ex,ey,ez,1.77,wx,wy,wz,1.28,0x3385ad,.73,.54,.76);
    spike(b,wx,wy,wz,1.31,wx+side*1.67,wy-3.65,wz+4.33,0xb6eeff,.25);
    if(d) {
      spike(b,wx-side*.57,wy-.54,wz,.83,wx-side*.44,wy-4.24,wz+4.01,0xb6efff,.22);
      spike(b,ex,ey+1,ez,1.26,ex+side*1.5,ey+2.18,ez-3.61,STEEL);
      if(d>1) oval(b,wx,wy,wz,1.45,1.43,1.72,CYAN,.57,.44);
    }
  }

  const hy=y+4.87+flex*.46, hz=z+6.36;
  b.segment(x,hy-1.52,hz-2.65,5.31,x,hy-.68,hz+3.66,4.49,0x388fa4,.76,.53,.42,.05,7);
  b.segment(x,hy-1.53,hz+2.36,3.57,x,hy-2.76,hz+6.21,2.66,SCALE,.54,.51,.32);
  if(d) {
    b.segment(x,hy-2.36,hz+1.73,3.24,x,hy-4.68-attack*1.26,hz+6.13,2.38,SAPPHIRE,.52,.68,.18);
    spike(b,x,hy+1.67,hz,1.04,x,hy+6.12,hz-4.73,CYAN,.62);
    if(d>1) shell(b,x,hy-3.8-attack*.28,hz+5.14,1.91,.34,1.56,0xa54756,0,.15);
  }
  for(const side of SIDES) {
    const ox=x+side*2.69;
    const crest=x+side*5.14;
    oval(b,ox,hy+.16,hz+3.4,1.34,1.12,.92,0xfde94a,1.83);
    b.segment(x+side*.74,hy+1.47,hz+3.62,.46,crest,hy+4.27,hz+.34,.71,0xffcc29,.66,.91,.44,.57);
    b.segment(crest,hy+4.27,hz+.34,.74,x+side*8.13,hy+1.62,hz-1.82,.15,AMBER,.71,.92,.65,.61);
    if (d>1) {
      b.segment(ox*.5+x*.5,hy+1.22,hz+3.87,.53,crest,hy+3.41,hz+.21,.88,0x255a6c,.61,.76,.45);
      b.segment(x+side*1.1,hy+3.12,hz+.96,.75,x+side*1.27,hy+3.76,hz-1.37,.28,0x359cbe,.53,.41,.43);
    }
    if(d) {
      oval(b,ox,hy+.16,hz+4.22,.22,.81,.16,DARK);
      spike(b,x+side*2.26,hy-2.87,hz+5.61,.47,x+side*2.24,hy-4.76,hz+6.35,BONE);
      if(d>1) oval(b,x+side*1.28,hy-1.95,hz+6.25,.41,.38,.33,DARK);
    }
  }
}

function iceShard(b,x,y,z,r,tx,ty,tz,base,tip,glow) {
  // Short base prism followed by the brighter, cut face.
  const mx=x+(tx-x)*.42, my=y+(ty-y)*.42, mz=z+(tz-z)*.42;
  b.segment(x,y,z,r,mx,my,mz,r*.81,base,.91,.92,.74,.06,0);
  b.segment(mx,my,mz,r*.86,tx,ty,tz,.13,tip,.86,.89,.73,glow,0);
}

function glacier(e,b,d,recoil) {
  const {cycle,attack,motion}=e.pose;
  const t=cycle*TURN;
  const roll=Math.sin(t)*motion;
  const sway=Math.cos(t)*motion;
  const y=14.74-.84*Math.cos(t*2)*motion-1.43*recoil;
  const z=attack*1.85-recoil*2.12;
  const x=roll*.64;
  const crystal=0x74d6f2;
  const blue=0x3a749e;
  const deep=0x1c405f;

  // Squat four-legged blockade. Opposite legs carry the load with a long
  // double-support phase while the upper shell rocks between the shoulders.
  for (const side of SIDES) {
    for (const end of SIDES) {
      const f=step(e,b,(side===end?0:.5)+(end>0 ? .08 : 0),2.41,.59);
      const px=side*11.4+f.x, pz=end*6.55+f.z;
      const ky=7.15+f.lift*.5;
      const kz=(end*7.85+pz)*.5-1.36*end;
      b.segment(x+side*9.88,y,end*5.41+z,4.75,px,ky,kz,3.9,blue,.98,.83,.5);
      b.segment(px,ky,kz,3.82,px,f.lift+.22,pz,4.44,deep,.94,.91,.61);
      if (d) {
        shell(b,px,f.lift+1.4,pz+.84,4.55,1.26,4.43,blue,0,.54,0);
        spike(b,px,ky,kz,2.42,px+side*5.33,ky+3.18,kz+1.22,crystal,.2);
        if (d>1 && end>0) for(const toe of [-1,0,1]) {
          spike(b,px+toe*2.53,f.lift+2.04,pz+3.93,1.1,
            px+toe*2.9,f.lift+.24,pz+6.58,0xc9edf7,.16);
        }
      }
      b.foot?.(px,pz,1.47,f.lift);
    }
  }
  b.segment(x,y-6.14,z,13.2,x,y+8.51,z-1.47,13.63,blue,1,.92,.61,.03,5);
  for(const side of SIDES) {
    const cx=x+side*10.38;
    const h=y+roll*side;
    b.segment(cx,h-4.1,z,8.54,cx*.89,h+8.77,z-1.31,6.62,
      side<0?0x4c97b9:0x3876a2,1.37,.96,.55,.03,5);
    if(d) {
      iceShard(b,cx,h+4.12,z+.21,5.17,cx+side*6.35,h+14.48,z-3.54,blue,crystal,.17);
      iceShard(b,cx,h+.33,z+7.38,3.69,cx+side*9.16,h+8.27,z+9.16,deep,0xc1f9ff,.21);
      // Broad, sloped facets catch the sky. The bright ridges remain part
      // of the shell rather than floating above its silhouette.
      b.segment(x+side*6.62,h+.26,z+11.24,4.41,x+side*5.37,h+6.37,z+8.87,
        5.42,side>0?0x4287b1:0x5cadd2,.52,.83,.47,.07,0);
      b.segment(x,h+1.94,z+13.54,.48,x+side*7.21,h+4.87,z+12.24,
        .71,0x9bdffb,.73,.83,.37,.35,0);
      if(d>1) {
        b.segment(cx,h-1.2,z+12.18,.41,cx+side*4.41,h+3.48,z+8.41,.81,0xb9f4ff,.6,.76,.55,.3,0);
        spike(b,cx,h+.22,z+12.48,.74,cx+side*1.81,h+4.18,z+11.33,0x5e9cc6,.21);
      }
    } else {
      spike(b,cx,h+3.28,z+.52,5.47,cx+side*7.91,h+13.21,z-1.92,crystal,.26);
    }
  }
  const ridgeY=y+5.51;
  const peaks=d?5:3;
  for(let i=0;i<peaks;i++) {
    const u=i/(peaks-1);
    const px=x+(u-.5)*16;
    const top=y+13.62+Math.sin(u*Math.PI)*5.15+(i%2)*1.55+.68*sway;
    const tz=z-6.13+3.44*(i%2);
    if(d) {
      iceShard(b,px,ridgeY,tz+2.91,3.93,px+(u-.5)*4,top,tz,blue,i%2?0x8bd7ff:0xc0f6ff,.22);
      if(d>1) spike(b,px+.78,ridgeY+1.3,tz+5,1.1,px-1.93,top-1.11,tz+1.12,CYAN,.25);
    } else {
      spike(b,px,ridgeY,tz+2.91,4.71,px+(u-.5)*4,top,tz,crystal,.34);
    }
  }

  // Armoured arch protects a projecting, biting frost skull.
  const hz=z+10.64+attack*2.8;
  const hy=y-3.43-attack*.91;
  shell(b,x,hy+1.73,hz-3.57,8.34,5.64,5.72,deep,.01,.42,0);
  oval(b,x,hy,hz,5.43,4.83,5.26,0x78acd1,.02,.46,7);
  shell(b,x,hy-3.45-attack*1.36,hz+2.84,3.93,1.55,3.11,deep);
  for(const side of SIDES) {
    const sx=x+side*2.73;
    b.segment(x+side*.46,hy+.71,hz+3.86,.73,sx+side*2.31,hy+2.51,hz+2.35,1.31,deep);
    oval(b,sx,hy+.6,hz+4.34,1.48,.76,.9,0xb7faff,2.46);
    spike(b,sx,hy-1.3,hz+4.89,.89,sx+side*.48,hy-5.73,hz+6.75,0xe4f3f5,.13);
    if (d>1) {
      b.segment(x+side*.36,hy+2,hz+4.22,.65,sx+side*2.72,hy+3.21,hz+2.21,.48,crystal,.75,.67,.73,.25);
      for(let n=0;n<2;n++) shell(b,x+side*(.63+n*1.05),hy-2.34,hz+5.55,.39,.84,.42,BONE,0,.1);
    }
  }
  if(d) oval(b,x,hy-1.31,hz+4.92,1.36,.94,1.32,DARK);
}

function parasite(e,b,d,recoil) {
  const {cycle,attack,motion}=e.pose;
  const t=cycle*TURN;
  const y=6.24+Math.cos(t*2)*motion*.56-recoil*.82;
  const z=attack*2.41-recoil*1.56;
  const wax=0x7fa42e;
  const shellColor=0x405c27;
  for(const side of SIDES) {
    for(const end of SIDES) {
      const f=step(e,b,(side===end ? 0 : .5)+(end>0 ? .17 : 0),2.04,.37);
      const ez=end*3.65+z;
      const py=y+.61+f.lift*.59;
      const px=side*(6.83+end*.69);
      const fx=side*8.12+f.x;
      const fz=end*4.44+f.z;
      b.segment(side*2.05,y,ez*.65,1.16,px,py,ez,.86,wax,.89,.43,.24);
      spike(b,px,py,ez,1.13,fx,f.lift,fz,shellColor);
      if (d) oval(b,px,py,ez,.91,.87,.92,0xaad847,.17,.13);
      b.foot?.(fx,fz,.42,f.lift);
    }
  }
  b.segment(0,y-2.83,z,3.15,0,y+2.79,z-1.62,4.15,shellColor,1.46,.84,.17,0,7);
  spike(b,0,y+1,z-1.93,3.69,0,y+5.54,z-5.47,wax,.09);
  for(const side of SIDES) {
    const x=side*1.72;
    if(d) oval(b,x,y+.28,z+4.43,1.46,1.21,.92,DARK);
    oval(b,x,y+.33,z+5.17,.98,.74,.71,AMBER,2.38);
    b.segment(x,y-1.06,z+4.15,.74,side*2.48,y-2.64,z+4.69,.52,0xc5ef6c);
    spike(b,side*2.48,y-2.64,z+4.69,.54,side*(.45+attack*.74),y-3.72,z+6.36,BONE);
    if(d) {
      b.segment(side*.14,y+.97,z+5.16,.32,side*3.55,y+2.71,z+3.37,.69,wax);
      if(d>1) for(let i=0;i<3;i++) spike(b,x,y+2.27,z-i*1.86,1.01,
        x+side*.92,y+4.43-i*.25,z-i*1.86-1.87,0xaac746,.16);
    }
  }
}

export function buildBeast(e,b,d,recoil) {
  if (e.kind==='lizard') thunderLizard(e,b,d,recoil);
  else if (e.kind==='frostbeast') glacier(e,b,d,recoil);
  else if (e.kind==='mini_rusher') parasite(e,b,d,recoil);
  else hyena(e,b,d,recoil);
}
