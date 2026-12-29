// Procedural rigs in model space. +Y is up, +Z faces the gate. The renderers
// only consume tapered segments between joints, so all moving accessories
// (weapon tips, horns, blades and lamps) follow the same skeleton as the body.
import { footCycle, strideLength, TURN } from './actor-motion.js';

import { DARK, STEEL, BONE, AMBER, CYAN, CORAL, SIDES, oval, shell, spike } from './rig-shapes.js';
import { cliffGunner, furnaceRig, gateCore, gateHalf, inverter, pilotRig, sunEater } from './frontier-rigs.js';

const CAST = Object.freeze({
  // Tunic, skin, leg armour, optical insert
  walker:     [0x67464b, 0x9fbc78, 0x394559, 0xffc648],
  heavy:      [0x708648, 0x9cbd65, 0x536377, 0xffb436],
  twohead:    [0x94344c, 0xa7bc7a, 0x50435b, 0xff4c7c],
  basketball: [0xda4725, 0x88a080, 0x354763, 0xffcd51],
  tennis:     [0x53aa9e, 0x95b67a, 0x304563, 0xc6ff48],
  antenna:    [0x445776, 0x6ea8a5, 0x283246, 0x61f2ff],
  shield:     [0x395c72, 0x8ba590, 0x465266, 0x76dcff],
  armored:    [0x58778b, 0x7fa38a, 0x576374, 0x70faff],
  bandage:    [0xb4af90, 0x91a782, 0x5b5d55, 0x62ff87],
  flame:      [0x743125, 0xa35c40, 0x483646, 0xff6526],
  berserker:  [0xa52f3d, 0xb1a674, 0x493449, 0xff3732],
});

export const FRONTIER_TINT = Object.freeze({
  convoy:0xffca52, tide:0x47f2d5, relay:0xea83ff,
  siege:0xff9149, molten:0xffb636, eclipse:0xd8e2ff,
});

// Contact offsets are measured in arena travel, then projected through the
// local road derivative. The velocity vector includes lateral lane drift.
function step(e, b, offset, clearance, contact = .5) {
  const {cycle, gait, travelX, travelY, reduced} = e.pose;
  const s = footCycle(cycle, offset, strideLength(e.kind) * contact, clearance, contact);
  return {
    // A turned GL rig already points down the path. Its forward displacement
    // becomes world X/Z in the same transform as the body and foot shadows.
    x: b.forwardScale ? 0 : s.forward * travelX * (b.stepX || 1) * gait,
    z: s.forward * (b.forwardScale || travelY * (b.stepZ || 2.9)) * gait,
    lift: s.lift * gait * (reduced ? .5 : 1),
  };
}

// Two-link inverse kinematics in the sagittal plane. Heel travel is linear
// throughout stance. Knee flexion absorbs the hip's rise instead of stretching
// the shin or swinging the whole body like a pendulum.
function leg(b, side, hipX, hipY, hipZ, footX, footZ, lift, width, color, detail, backwards=false) {
  const ankleY = 1.62 * width + lift;
  const dz = footZ-hipZ;
  const dy = hipY-ankleY;
  const reach = Math.max(.01,Math.hypot(dz,dy));
  const length = 7.65*width;
  const bend = Math.sqrt(Math.max(.20,length*length - reach*reach*.25)) * (backwards ? -1 : 1);
  const kneeX = (hipX + footX)*.5 + side * .69*width;
  const kneeY = (hipY + ankleY)*.5 + dz*bend/reach;
  const kneeZ = (hipZ + footZ)*.5 + dy*bend/reach;
  const radius = 1.86*width;
  b.segment(hipX,hipY,hipZ,1.31*radius,kneeX,kneeY,kneeZ,radius,color,.94,.27);
  b.segment(kneeX,kneeY,kneeZ,radius,footX,ankleY,footZ,radius*.78,color,.89,.72,.56);
  shell(b,footX,lift+1.22*width,footZ+.85*width,2.10*width,1.21*width,3.25*width,0x232c38);
  if (detail) {
    shell(b,kneeX,kneeY,kneeZ+1.15*width,radius,1.67*width,1.08*width,STEEL);
    if (detail>1) shell(b,footX,lift+1.58*width,footZ+3.1*width,1.94*width,.61*width,1.14*width,0x667789);
  }
  b.foot?.(footX,footZ,width,lift);
}

function skull(b,x,y,z,r,skin,eye,detail,visor=false) {
  b.segment(x,y-.95*r,z+.20*r,.49*r,x,y+1.07*r,z,1.04*r,skin,.91,.18,.09,0,0);
  const nose = z+.87*r;
  if (visor || !detail) {
    shell(b,x,y+.1*r,nose,.83*r,.36*r,.30*r,0x0a121f);
    shell(b,x,y+.15*r,nose+.32*r,.72*r,.115*r,.10*r,eye,2.25);
    if (detail) {
      // Two angled jaws and a recessed breather below the ballistic visor.
      shell(b,x,y-.52*r,nose,.50*r,.34*r,.36*r,0x363e4a,0,.64,3);
      for (const d of SIDES) {
        b.segment(x+d*.67*r,y+.4*r,nose,.16*r,x+d*.51*r,y-.65*r,nose+.1*r,.23*r,STEEL,.74,.84,.91);
      }
    }
    return;
  }

  for (const d of SIDES) {
    const socket = x+d*.39*r;
    // Recessed, inward-slanting sockets with a mismatched optical implant.
    oval(b,socket,y+.16*r,nose,.38*r,.30*r,.21*r,0x17202a);
    oval(b,socket,y+.14*r,nose+.17*r,.19*r,.15*r,.085*r,d>0 ? eye : CYAN,2.8);
    b.segment(x+d*.8*r,y+.67*r,nose-.06*r,.22*r,x+d*.09*r,y+.31*r,nose+.08*r,.13*r,skin,.91,.26);
    if (detail>1) {
      oval(b,x+d*.79*r,y+.07*r,z-.1*r,.20*r,.39*r,.34*r,d>0 ? skin : STEEL);
      b.segment(x+d*.89*r,y-.04*r,z+.14*r,.07*r,x+d*.48*r,y-.38*r,nose-.11*r,.10*r,skin);
    }
  }
  oval(b,x,y-.54*r,nose-.08*r,.52*r,.29*r,.34*r,0x351c27);
  if (detail>1) {
    for(let i=-2;i<=2;i++) shell(b,x+i*.165*r,y-.43*r,nose+.23*r,.067*r,(.095+.05*(i%2))*r,.048*r,BONE);
    for(const d of SIDES) spike(b,x+d*.39*r,y-.33*r,nose+.19*r,.095*r,
      x+d*.36*r,y-.77*r,nose+.25*r,0xfff8c3);
    spike(b,x,y+.02*r,nose+.09*r,.14*r,x,y-.21*r,nose+.27*r,0x363232);
  }
}

function shield(b,x,y,z,w,h,base,trim,detail) {
  // The contact face narrows at the knee. Notches, worn steel seams and
  // illuminated optics retain the silhouette of the original tower shields.
  b.segment(x,y-h,z,w*.78,x,y+h,z,w,base,.29,.94,.95,0,4);
  shell(b,x,y+h*.70,z+w*.25,w*.86,h*.13,w*.095,DARK);
  shell(b,x,y+h*.72,z+w*.35,w*.59,h*.055,w*.048,trim,1.38);
  if (detail) {
    for (const d of SIDES) {
      b.segment(x+d*w*.76,y-h,z,w*.072,x+d*w*.96,y+h,z,w*.072,STEEL,2,1,.96);
      shell(b,x+d*w*.44,y-h*.56,z+w*.24,w*.18,h*.06,w*.061,AMBER,.58);
      if (detail>1) {
        b.segment(x+d*w*.66,y+h*.89,z,w*.083,x+d*w*.46,y+h*1.12,z,w*.097,DARK,1.38,.9,.74);
      }
    }
  }
}

function human(e,b,d,recoil) {
  const kind = e.kind;
  const [coat,skin,legColor,eye] = CAST[kind] || CAST.walker;
  const big = kind==='heavy';
  const wide = big ? 1.67 : kind==='twohead' ? 1.32 : kind==='berserker' ? 1.17 : 1;
  const size = big ? 1.36 : 1;
  const {cycle,motion,attack} = e.pose;
  const a = cycle*TURN;
  const shift = Math.sin(a)*1.02*motion;
  const twist = Math.cos(a)*motion;
  const hips = (12.5+Math.sin(a)**2*1.02*motion-.6*recoil) * size;
  const chest = hips+size*(10.6-.7*attack-1.24*recoil);
  const cx = shift*wide;
  const cz = (1.8+attack*2.2-recoil*3.1)*size;
  const headY = chest+4.92*size;
  const headZ = cz+2.37*size;
  const armored = kind==='armored'||kind==='shield'||big;
  for(const side of SIDES) {
    const foot=step(e,b,side===1 ? .5 : 0,4.2*size);
    leg(b,side,side*2.46*wide+shift*.35,hips,twist*side,
      side*3.46*wide+foot.x,foot.z,foot.lift,size,legColor,d);
  }
  // Pelvis, hunched ribcage and independent shoulders.
  b.segment(shift*.36,hips-.7,0,4.21*wide,cx,chest+1.52*size,cz,7.17*wide,coat,.66,armored ? .91 : .33,armored ? .84 : .11,0,armored ? 3 : 2);
  if(d) {
    shell(b,shift*.36,hips+.35,1.08*size,4.42*wide,.96*size,3.2*size,0x292e32);
    shell(b,shift*.36,hips+.44,4*size,1.15*wide,.73*size,.5,STEEL);
    b.segment(cx,chest,cz,2.69*size,cx,headY,headZ,2.22*size,skin);
    if (kind==='walker'||kind==='twohead') {
      for(const side of SIDES) for(let i=0;i<2;i++)
        b.segment(cx+side*3.9,chest-2-i*1.9,cz+3.25,.35,cx+side*.54,chest-3.2-i*1.9,cz+4,.39,0xceb6a0);
      b.segment(cx,chest-.3,cz+4.4,.73,cx+twist,chest-7.6,cz+4.1,1.04,CORAL,.31,.75);
    }
    if (armored) {
      shell(b,cx,chest-2*size,cz+3.43*wide,5.18*wide,3.2*size,1.23,0x526477,0,.84,3);
      shell(b,cx,chest-1.1*size,cz+3.43*wide+1.3,4.17*wide,.47*size,.3,eye,1.45);
    }
  }

  for(const side of SIDES) {
    const stride = -twist*side;
    const cyber = side>0 && (kind==='walker'||kind==='berserker');
    const reach = stride + attack*1.25;
    const sx = cx+side*6.54*wide;
    const ex = sx+side*1.72*size;
    const wx = ex+side*(.52-attack*2.25)*size;
    const sy = chest-.7*size+shift*side*.42;
    const ey = sy-(5.84-.72*reach)*size;
    const wy = ey-(5.15-reach*.95-attack*2.45)*size;
    const sz = cz+stride*1.36*size;
    const ez = sz+(1.06+reach*2.3)*size;
    const wz = ez+(2.74+reach*1.1+attack*2.38)*size;
    b.segment(sx,sy,sz,2.46*wide,ex,ey,ez,1.68*wide,coat,.97,armored ? .86 : .26);
    b.segment(ex,ey,ez,1.79*wide,wx,wy,wz,1.35*wide,cyber?STEEL:skin,.9,cyber ? .81 : .21,cyber ? .91 : .13);
    if (d || big) oval(b,wx,wy-.5*size,wz,1.6*wide,1.98*size,1.71*size,cyber?DARK:skin);
    if(armored || kind==='berserker') {
      shell(b,sx,sy+.5,sz,3.06*wide,2.42*size,3.12*size,kind==='berserker'?0xc93134:STEEL);
      if(d) shell(b,sx,sy+.8,sz+3.04*size,2.2*wide,.5,.29,eye,.98);
    }
    if(d>1) for(let j=-1;j<=1;j++) {
      const px=wx+j*1.14;
      spike(b,px,wy-.6,wz+.85,.51,px-side*.43,wy-3.85*size,wz+2.2,cyber?STEEL:BONE);
    }
    if(kind==='shield' && side<0) {
      shield(b,cx-2,hips+2.72,Math.max(7.5,wz),10.4,11.76,0x466982,CYAN,d);
    }
    if(kind==='basketball' && side>0) {
      const ballY=wy-3.5+attack*6;
      oval(b,wx,ballY,wz+2,3.5,3.5,3.5,0xfc7024,.16);
      if (d) shell(b,wx,ballY,wz+2,3.53,.39,3.53,0x291e14);
    }
    if(kind==='tennis' && side===1) {
      b.segment(wx,wy,wz,.76,wx+4,wy+6,wz+1,.78,STEEL);
      oval(b,wx+6,wy+8,wz+1,3.95,4.5,.68,0x98ee93,.23);
      oval(b,wx+6,wy+8,wz+1.2,3.06,3.72,.73,0x344e4b);
      oval(b,wx-2,wy+1,wz+1,1.93,1.93,1.93,0xc6fc46,1.18);
    }
    if(kind==='berserker' && side===1) {
      b.segment(wx,wy,wz,2.4,wx+2.9,wy+12+attack*3,wz+9,2,0x353441,.52,1,.68);
      b.segment(wx,wy,wz+1.46,1.03,wx+2.9,wy+12+attack*3,wz+10.42,.84,0xff572e,.48,.88,.75,1.23);
      if(d)for(let i=0;i<5;i++)spike(b,wx+2.5+i*.57,wy+1.9*i,wz+1.42*i,.9,
        wx+4.5+i*.57,wy+1.9*i+1.2,wz+1.42*i+.16,STEEL);
    }
    if(big) shell(b,wx,wy,wz,4.4,4.6,4.35,0x605f59);
    if(kind==='flame'){
      shell(b,sx,sy+1,sz-3,1.93,6.55,1.93,0x823d26);
      spike(b,sx,sy+6,sz-3,2.64,sx+twist*2,sy+11+1.9*side*twist,sz-3,0xff631c,2.6);
    }
  }

  const r=big?4.75:3.87;
  if(kind==='twohead') {
    skull(b,cx-4.36,headY,headZ,3.76,skin,eye,d);
    skull(b,cx+4.36,headY+1,headZ,3.78,skin,CYAN,d);
  } else {
    skull(b,cx,headY,headZ,r,skin,eye,d,armored);
    if (armored) {
      b.segment(cx,headY+.49*r,headZ-.44,r*1.08,cx,headY+1.36*r,headZ-.5,r*.76,
        big ? 0x758e4d : 0x506e86,.99,.64,.85,0,3);
      shell(b,cx,headY+.66*r,headZ+.47*r,r*1.06,.13*r,.54*r,STEEL);
      if (d>1) for(const side of SIDES){
        shell(b,cx+side*r,headY-.06*r,headZ,.2*r,.58*r,.63*r,DARK);
        oval(b,cx+side*r,headY+.33*r,headZ+.47*r,.1*r,.21*r,.25*r,eye,1.23);
      }
    } else if(kind==='antenna') {
      for(const side of SIDES) {
        b.segment(cx+side*5,chest,cz-1,.67,cx+side*(7+twist),chest+15,cz-3,.4,STEEL);
        oval(b,cx+side*(7+twist),chest+15,cz-3,1.35,1.24,1.28,CYAN,2.4);
      }
    } else if(kind==='bandage') {
      for(const j of [0,1]) shell(b,cx,headY+7.8,headZ,j?1:3.25,j?3.25:1,.8,eye,2);
      if(d) for(const k of [-1,1])shell(b,cx,headY+k*2.1,headZ+.3,3.75,.93,3.65,BONE,0,.1);
    } else if(kind==='flame') {
      spike(b,cx,headY+1,headZ,3.26,cx+twist,headY+9.9,headZ-3,0xff9518,2.25);
    } else if(d) {
      for (let i=0; i<(d>1?5:2); i++) {
        const x=cx+(i-1)*r*.33;
        spike(b,x,headY+.73*r,headZ-.66,r*.19,x-r*(.22+i*.08),headY+(1.14+(i%3)*.18)*r,headZ-r*.37,0x272837);
      }
      if (d>1 && kind==='walker') {
        b.segment(cx-r*.91,headY,headZ,.28,cx-r*1.36,headY-.95*r,headZ+1,.19,0x92414f);
        oval(b,cx-r*1.36,headY-.95*r,headZ+1,.31,.42,.31,CYAN,2.21);
      }
    }
  }
}

function beast(e,b,d,recoil) {
  const {cycle,motion,attack} = e.pose;
  const reptile=e.kind==='lizard';
  const ice=e.kind==='frostbeast';
  const pup=e.kind==='mini_rusher';
  const hide=ice?0x7fc7e9:reptile?0x278896:pup?0x8469ab:0x885443;
  const trim=ice?CYAN:reptile?0x58e7ff:pup?0xff5488:AMBER;
  const a=cycle*TURN;
  const twist=motion*Math.sin(a);
  const bounce=motion*Math.cos(a*2);
  const weight=ice?1.45:pup ? .72 : 1;
  const h=(ice?14.2:reptile?5.6:pup?5.2:9.4) + bounce*weight*.68-recoil;
  const w=(reptile?4.90:ice?6.65:4.21)*weight;
  const bodyZ=attack*2.14-recoil*2;
  const lunge=attack*2;
  b.segment(-twist*1.44,h,bodyZ-8*weight,w*.77,twist,h+.8*weight,bodyZ+6.4*weight,w,hide,1.13,.11,.11,0,reptile ? 7 : 0);
  // Digitigrade legs, set diagonally in the trot. Fore and hind knees break
  // in opposite directions, with the paws planted on the street plane.
  for(const side of SIDES) {
    for(const end of SIDES) {
      const paw=step(e,b,(side===end ? 0 : .5)+(end>0 ? .07 : 0),3.36*weight,.39);
      const z=bodyZ+end*5.07*weight;
      const x=w*side*.7;
      const fx=x+side*2.46*weight+paw.x;
      const fz=end*5.07*weight+paw.z;
      const lift=paw.lift;
      const kx=(x+fx)*.5+side*(reptile?4.85:1.69);
      const ky=h*.55+lift*.56;
      const kz=(z+fz)*.5-end*2.93*weight;
      b.segment(x,h,z,2.15*weight,kx,ky,kz,1.39*weight,hide);
      b.segment(kx,ky,kz,1.36*weight,fx,lift+.92*weight,fz,.96*weight,ice?0x4b7794:DARK);
      if(d) shell(b,fx,lift+.84*weight,fz+.53,1.43*weight,.84*weight,2.46*weight,STEEL);
      b.foot?.(fx,fz,weight*.7,lift);
    }
  }
  const hx=twist*1.7;
  const hz=bodyZ+(ice?10.84:9.03)*weight+lunge;
  const hy=h+(ice?-.44:1.24)*weight;
  oval(b,hx,hy,hz,4.67*weight,4.14*weight,4.28*weight,hide);
  shell(b,hx,hy-1.3*weight,hz+3.56*weight,3.3*weight,1.64*weight,3.71*weight,ice?0x4994c6:0x624840);
  for(const side of SIDES) {
    oval(b,hx+side*2.41*weight,hy+weight,hz+3.45*weight,1.05*weight,.60*weight,1.02,trim,2.42);
    spike(b,hx+side*3*weight,hy+1.9*weight,hz-1.5,1.49*weight,
      hx+side*(ice?9.1:5.51)*weight,hy+(ice?7.51:6.56)*weight,hz-2.3*weight,ice?0x94f1ff:hide,ice ? .40 : 0);
    if(d)spike(b,hx+side*2.35*weight,hy-.8*weight,hz+5*weight,.68*weight,hx+side*2.68*weight,
      hy-4.1*weight,hz+6.4*weight,BONE);
  }
  const spine=ice?5:d||reptile?4:2;
  for(let i=0;i<spine;i++) {
    const z=bodyZ+(4-2.79*i)*weight;
    spike(b,twist,h+w*.53,z,1.82*weight,twist*1.25,h+w+(ice?7.55:4.4)*weight,z-2.26*weight,
      ice?0x74c9ee:reptile?0xffb93d:STEEL,.12);
  }
  if(reptile || d) {
    b.segment(-twist,h,bodyZ-6*weight,1.96*weight,-twist*4,h+.6,bodyZ-11*weight,1.42*weight,hide);
    spike(b,-twist*4,h+.6,bodyZ-11*weight,1.44*weight,-twist*8,h+4,bodyZ-18*weight,trim,.33);
  }
}

function flier(e,b,d,recoil) {
  const {cycle,motion,attack} = e.pose;
  const bird=e.kind==='crow';
  const queen=e.kind==='boss_wasp_queen';
  const w=queen?2.28:1;
  const a=cycle*TURN;
  const pulse=Math.sin(a)*motion;
  const h=(10.2+Math.cos(a)*1.22*motion-attack*1.64)*w;
  const z=(attack*3.2-recoil*3.4)*w;
  const wing=bird?0x59458d:0x8bc9d7;
  const trim=bird?0xb97bff:0xc1fd46;
  const carapace=bird?0x28344f:0x28242e;
  oval(b,0,h,z,4*w,4.52*w,7.21*w,carapace);
  if(!bird) {
    for(let i=0;i<3;i++) oval(b,0,h+.22*i*w,z-(2.5+2.3*i)*w,
      (4.5-.35*i)*w,(4.41-.22*i)*w,1.54*w,AMBER,.10,.51);
    spike(b,0,h,z-8*w,2*w,0,h-2*w,z-14*w,trim,.45);
  }
  oval(b,0,h+2*w,z+4.84*w,3.47*w,3.56*w,3.66*w,carapace);
  spike(b,0,h+1.23*w,z+7*w,1.91*w,0,h-.88*w,z+11*w,bird?0xffad34:trim,.46);
  for(const side of SIDES) {
    oval(b,side*1.91*w,h+2.95*w,z+7.7*w,1.11*w,.91*w,.63*w,trim,2.75);
    const wingCount = bird ? 1 : 2;
    for(let i=0;i<wingCount;i++) {
      const flap=Math.sin(a+i*.64)*motion;
      const lift=(bird?8.6:5.53)*flap;
      const elbowX=side*(9.4-.77*i)*w;
      const elbowY=h+(3.65+lift*.5)*w;
      const elbowZ=z+(2.26-i*5.95)*w;
      const tipX=side*(18.52-3.15*i-2.52*flap*flap)*w;
      const tipY=h+(4.82+lift)*w;
      const tipZ=z+(-4.57-4.52*i)*w;
      b.segment(side*2.37*w,h+1.5*w,z-i*4*w,3*w,elbowX,elbowY,elbowZ,3.84*w,wing, .60,.33,.51);
      b.segment(elbowX,elbowY,elbowZ,3.92*w,tipX,tipY,tipZ,.31*w,wing,.47,.24,.38);
      if(d || queen) for(let f=0;f<(bird?4:2);f++){
        const x=elbowX+side*f*1.58*w;
        b.segment(x,elbowY,elbowZ-f*w,1.35*w,x+side*3*w,tipY-(4+f*.42)*w,
          tipZ-(2.3+f)*w,.16*w,bird?0x29273e:0xdefaff,.34,.3,.65,.23);
      }
      if(d&&queen) b.segment(elbowX,elbowY+2*w,elbowZ,.29*w,tipX,tipY,tipZ,.15*w,CYAN,.5,1,.62,1.68);
    }
    const legY=h-4*w;
    b.segment(side*1.82*w,h,z,.84*w,side*4*w,legY,z+2*w,.59*w,carapace);
    spike(b,side*4*w,legY,z+2*w,.72*w,side*3*w,legY-2.32*w,z+5.51*w,BONE);
    if(queen)spike(b,side*2*w,h+3*w,z+3*w,1.35*w,side*6*w,h+9*w,z-2*w,AMBER,.46);
  }
}

function crawler(e,b,d,recoil) {
  const {cycle,motion,attack} = e.pose;
  const a=cycle*TURN;
  const burrow=e.kind==='burrower';
  if(e.burrowed) {
    oval(b,0,.8,0,9.8,1.96,12,0x473b33);
    for(let i=0;i<8;i++){
      const t=i*Math.PI/4+a*.19;
      const x=10*Math.cos(t), z=11*Math.sin(t);
      spike(b,x,.74,z,2.16,x*1.12,2.45+1.53*Math.cos(a*2+i),z*1.07,0x8c7863);
    }
    shell(b,0,2.6,1,3.3,.5,1.58,AMBER,1.7);
    return;
  }
  const h=10.71+Math.sin(a*2)*.92*motion;
  const z=attack*2.64-recoil*2.41;
  const main=burrow?0x65585a:0x72873c;
  const trim=burrow?AMBER:0xb5fa48;
  for(const side of SIDES) {
    for(let i=0;i<3;i++) {
      const f=step(e,b,(side>0 ? .5 : 0)+i*.46,2.17,.42);
      const ez=(i-1)*6+f.z*.45;
      const x=side*(12.7-1.7*Math.abs(i-1));
      const j=h+.75+f.lift;
      b.segment(side*5,h,z+ez,1.55,side*10.58,j,ez,1.22,main);
      spike(b,side*10.58,j,ez,1.39,x+f.x,f.lift,(i-1)*6+f.z,STEEL);
      if (d) b.foot?.(x+f.x,(i-1)*6+f.z,.54,f.lift);
    }
    oval(b,side*3.18,h+1.32,z-1,5.23,7.23,8.32,main);
    oval(b,side*3.23,h+2.55,z+6.78,1.21,1.05,1.01,trim,2.25);
    spike(b,side*6.62,h-.45,z+6,2.67,side*3.84,h-4.2,z+12.2,burrow?STEEL:BONE);
    if(d) spike(b,side*5.8,h+4.9,z,1.38,side*7,h+10.8,z-3.78,trim,.35);
  }
  shell(b,0,h+1.5,z+5.98,.72,5.86,1.57,trim,1.16);
  if(burrow) shell(b,0,h+7.73,z+2,3.3,1.5,2.02,AMBER,2.06);
}

function juggernaut(e,b,d,recoil) {
  const guardian=e.kind==='boss_warden';
  const gate=e.pose.finale?.id==='convoy' ? e.pose.finale : null;
  const giant=e.kind==='boss_troll';
  const glutton=e.kind==='boss_glutton';
  const fire=e.kind==='boss_flame_overlord';
  const furnace=e.pose.finale?.id==='molten';
  const {cycle,motion,attack}=e.pose;
  const a=cycle*TURN;
  const lean=Math.sin(a)*motion;
  const turn=Math.cos(a)*motion;
  const h=21.33+lean*lean*2.32;
  const chest=h+20.86-attack*3.52-recoil*2.64;
  const z=2.14+attack*4.31-recoil*3.04;
  const skin=furnace ? 0x473640 : fire?0x67333b:guardian?0x405776:glutton?0x983e5d:0x75964c;
  const trim=e.enraged ? 0xff5135 : fire?0xff731a:guardian?CYAN:glutton?0xa7fa54:0x7fff9e;
  const armor=furnace ? 0x332630 : fire?0x60251c:guardian?0x617689:glutton?0x533340:0x586241;
  const x=lean*1.57;
  for(const side of SIDES) {
    const f=step(e,b,side>0 ? .5 : 0,4.83);
    leg(b,side,side*7.84,h,turn*1.37*side,side*9.76+f.x,f.z,f.lift,1.93,armor,d);
    if(fire) b.segment(side*9,chest-1,z-6,9,side*19+lean*2.7,4,z-12+turn*4,3,0xa32412,.22,.05);
  }
  b.segment(x*.3,h-2.32,0,12.54,x,chest+4,z,17.18,skin,.72,guardian ? .95 : .19,.21);
  if(giant || glutton) {
    oval(b,x,h+7,z,16.92,15.75,12.54,skin);
    if(glutton) {
      oval(b,x,h+8,z+10.3,12.89,10.84,5.87,0x3a101f);
      oval(b,x,h+8,z+12.65,7.91,5.26+attack*2.1,5.35,trim,1.13);
      for(const side of SIDES)for(let i=-2;i<=2;i++) {
        spike(b,x+i*3.66,h+8+side*(8.55-i*i*.54),z+15.11,1.84,
          x+i*3.28,h+8+side*(2.91+attack*1.82),z+18.39,BONE);
      }
      for(const side of SIDES) {
        b.segment(x+side*11,h+12,z+12,2.03,x+side*17,chest,z+3,1.37,STEEL);
        for(let i=0;i<3;i++) shell(b,x+side*(10+i),h+6+i*3.5,z+15-i,2.4,.72,1.04,BONE);
      }
    } else {
      for(const side of SIDES) for(let i=0;i<4;i++) {
        b.segment(x+side*11.82,chest-i*3.2,z+8.77,1.44,x+side*2.57,chest-1.23-i*3.3,z+12.45,1.13,
          i===0?STEEL:0xb3ba69);
      }
      b.segment(x-14,h+2.41,z+8.2,2.1,x+8,chest+6.17,z+8.15,2.51,0x573d33,.48,.61);
    }
  } else {
    shell(b,x,chest-5,z,16.4,10.84,10.2,armor);
    for(const side of SIDES) for(let i=0;i<3;i++)
      b.segment(x+side*(13-i),chest+1-i*4,z+10.62,1.65,x,chest-2-i*4,z+12,1.32,
        furnace ? 0x8f513c : fire?trim:STEEL,.71,1,.7,fire && !furnace ? .92 : 0);
    if (furnace) furnaceRig(e,b,x,chest-9.8,z+15.7);
    else if (!gate) oval(b,x,chest-7,z+11.85,3.21,4.62,2.34,trim,1.72);
  }
  if (gate) gateCore(e,b,x,21.4,z+12.26);
  for (const side of SIDES) {
    const stride=turn*side;
    const sx=x+side*16.9, sz=z+stride*2.37;
    const elbowX=sx+side*6.31;
    const ey=chest-10.7+stride*2.1;
    const ez=sz+4.15+stride*6;
    const wrist=elbowX-side*2.05;
    const wy=ey-8.83+attack*4.72+(giant&&side>0?4:0);
    const wz=guardian ? Math.min(ez+6.18+attack*8.4,12.7+attack*8) : ez+6.18+attack*8.4;
    b.segment(sx,chest,sz,6.22,elbowX,ey,ez,4.31,skin);
    b.segment(elbowX,ey,ez,5.12,wrist,wy,wz,4.42,armor,1,.72,.52);
    oval(b,wrist,wy-.9,wz,5.12,5.04,5.17,skin);
    shell(b,sx,chest+2.8,sz,7.23,5.85,7.73,armor,0,.72,3);
    shell(b,sx,chest+3.2,sz+7.79,5.07,.74,.7,trim,1.42);
    if (furnace) {
      shell(b,wrist,wy+2,wz,5.32,2.29,5.5,0x3b2934,0,.88,3);
      for(let i=0;i<2;i++) {
        b.segment(sx+side*(i*3),chest+1,sz+5.63,1.18,elbowX+side*2,
          ey+i*4,ez+3.82,1.04,i ? 0x783f36 : 0x7e7976,.78,.91,.86);
      }
    }
    if(guardian) {
      const rail = gate ? (1-gate.charge)**2*9.32 : 0;
      const surface = 19+attack*8.1+stride*(gate ? .68 : 2.83);
      const lift = 26+lean*side*(gate ? .34 : 1.65);
      const spread = rail+attack*2.4;
      const px = side*(13.21+spread);
      shield(b,px,lift,surface,12.78,21.77,gate ? 0x27456c : 0x405775,trim,2);
      if (gate) gateHalf(e,b,side,px,lift,surface,spread,sx,chest,sz);
      else {
        for(let j=0;j<3;j++) shell(b,px+(j-1)*4.92,lift-.8,surface+3.86,1.68,1.71,.61,AMBER,.86);
        b.segment(side*3.41,lift-17.9,surface+3,.71,side*.87,lift+18.1,surface+3.3,.67,CYAN,1,.68,.63,1.46);
      }
      // Articulating shoulder lamps remain visible above both halves.
      shell(b,sx,chest+12,sz,4.19,5.12,5.58,0x3c4959,0,.77,3);
      shell(b,sx,chest+12,sz+5.5,2.67,2.53,1.73,DARK);
      oval(b,sx,chest+12.4,sz+7.03,1.36,1.31,1.47,AMBER,2.24);
    } else {
      for(let i=0;i<3;i++) {
        const px=x+side*(12.34+i*5.26);
        if (!furnace) spike(b,px,chest+5,sz,3.11,px+side*(1.03+i*1.37),
          chest+11.37+2.86*(i%2),sz-4.48,fire?trim:BONE,fire?1.45:0);
        spike(b,wrist-2.64+i*2.6,wy-2.2,wz+3,1.23,wrist-3.36+i*3.11,
          wy-6.17,wz+6.94,fire?trim:BONE,fire ? .95 : 0);
      }
      if(giant&&side>0) {
        b.segment(wrist,wy-4,wz,1.68,wrist+6,wy+19,wz+5,1.78,0x594646);
        shell(b,wrist+6,wy+17,wz+6,6.84,4.22,5.43,0x6a8290);
        shell(b,wrist+6,wy+17,wz+11,4.84,1.18,.73,trim,1.3);
      }
    }
  }
  const headY=chest+10.74, headZ=z+5;
  skull(b,x,headY,headZ,7.45,skin,trim,2,guardian);
  if (guardian) {
    b.segment(x,headY+3.18,headZ-1.82,8.12,x,headY+10.32,headZ-2.81,5.31,0x536981,1,.73,.84,0,3);
    for(const side of SIDES) {
      shell(b,x+side*8.64,headY+.2,headZ,1.76,7.35,5.9,STEEL);
      shell(b,x+side*6.68,headY+.81,headZ+6.63,1.12,5.6,1.35,DARK);
    }
  } else if(fire) {
    for(const side of SIDES) {
      b.segment(x+side*5,headY+3.2,headZ,3.11,x+side*11,headY+6,headZ-2.87,2.45,armor,.88,.74,.64);
      spike(b,x+side*11,headY+6,headZ-2.87,2.45,x+side*9.75,headY+15.63,headZ-6.21,trim,1.43);
    }
    spike(b,x,headY+5,headZ,3.17,x+lean*1.8,headY+12.83,headZ-2.15,AMBER,2.55);
  } else if(giant) {
    for(const side of SIDES)spike(b,x+side*5.61,headY-4.13,headZ+4.84,2.28,
      x+side*8.8,headY+2.56,headZ+9.9,BONE);
  }
}

function harvester(e,b) {
  const {cycle,motion,attack}=e.pose;
  const a=cycle*TURN;
  const y=30+.68*Math.sin(3*a)*motion;
  const battery=e.pose.finale?.id==='siege';
  const paint=battery ? 0x576c51 : 0xb46a24;
  const bright=e.enraged?CORAL:AMBER;
  for(const side of SIDES) {
    const x=side*20.8;
    shell(b,x,14.4,0,7.6,14.32,20.5,0x292938);
    for(let i=0;i<10;i++) {
      const angle=a+i/10*TURN;
      const h=14+Math.sin(angle)*13;
      const z=Math.cos(angle)*20.4;
      shell(b,x,h,z,7.71,2.74,3.4,0x4d5964);
    }
    shell(b,x,y-4,-8,7.65,5.42,14.8,paint);
    shell(b,x,y+10,-5.52,4.2,10.52,5.87,0x424d5b);
    shell(b,x,y+21,-5.52,3.67,1.3,4.23,0x9fabb0);
    for(let i=0;i<3;i++) {
      shell(b,x,y+7+i*2,-.25,2.97,.42,1.07,bright,1.1);
    }
  }
  if (battery) return cliffGunner(e,b,y);
  shell(b,0,y-3,0,17.46,15.79,16.5,paint);
  shell(b,0,y+9,-2,13,9.92,10.44,0x323d4e);
  shell(b,0,y+11,9.4,10.36,5.18,2.47,0x192332);
  shell(b,0,y+11.2,11.87,9.54,1.36,.84,bright,2.31);
  for(const side of SIDES) {
    shell(b,side*10.47,y+20,-1.13,1.88,2.18,1.87,bright,1.21);
    shell(b,side*14.82,y+6,-5.85,2.16,7.29,10.46,STEEL);
  }
  // Counter-rotating drill head and eight teeth trace a helix along the shaft.
  const front = 17+attack*6;
  b.segment(0,22,front-6,14,0,19,front+11,6.48,STEEL,.95,.54,.87);
  for(let i=0;i<4;i++)for(let j=0;j<4;j++){
    const u=2*a+i*Math.PI/2-j*.47;
    const r=13.67-j*1.78;
    const px=Math.sin(u)*r, py=21+Math.cos(u)*r;
    spike(b,px,py,front+j*3,2.47,px*1.05,py-1,front+j*3+4.8,j%2?DARK:AMBER,.27);
  }
  spike(b,0,19,front+9,6.51,0,17.25,front+20,0xe8e4d8);
}

function leviathan(e,b,recoil) {
  const {cycle,motion,attack}=e.pose;
  const a=cycle*TURN;
  const h=31+Math.sin(a)*2.21*motion+attack*3.14;
  const z=attack*2.54-recoil*2.21;
  const body=0x205177;
  const trim=e.enraged?CORAL:CYAN;
  for(const side of SIDES)for(let i=0;i<3;i++){
    let x=side*11.2,y=h-2.8,depth=z+(i-1)*9;
    const wave = a + i*2.1 + side*.42;
    for(let j=0;j<5;j++){
      const t=(j+1)/5;
      const tx=side*(12+Math.sin(t*2.19)*17+Math.sin(wave-j*.9)*4*motion);
      const ty=h*(1-t)+3.22+Math.sin(wave-2.1)*t*2;
      const tz=z+(i-1)*(9+7*t)+Math.cos(wave-j*.65)*5.32+7.28*t;
      const r=4.66-j*.8;
      b.segment(x,y,depth,r,tx,ty,tz,r-.78,body,.94,.12,.28);
      if (j%2===0) oval(b,tx,ty,tz+r-.82,.61*r,.33*r,.48*r,trim,.63);
      x=tx;y=ty;depth=tz;
    }
  }
  oval(b,0,h,z,20.4,19.21,17.69,body,0,.41,5);
  oval(b,0,h+10.14,z-2.34,19.47,18.23,16.12,0x18507c,0,.64,5);
  if (e.pose.finale?.id==='tide') pilotRig(e,b,h,z);
  else {
    oval(b,0,h+12.6,z+13.94,5.84,6.1,4.2,DARK);
    oval(b,0,h+12.6,z+17.88,3.91,4.84,2.31,trim,1.34);
    shell(b,0,h+12.6,z+20,.92,3.22,1.61,DARK);
  }
  oval(b,0,h-4.91,z+15.67,12.42,6.51,4.31,0x071420);
  for(const side of SIDES) {
    for(let i=0;i<3;i++){
      b.segment(side*15,h+15-i*4,z-7,4.11,side*(27-2*i),h+13-i*5,z-10.62,1.27,body,.62,.59,.75,0,5);
      b.segment(side*16.2,h+14.8-i*4,z-3,1.04,side*(26.87-2*i),h+14.2-i*5,z-9.44,.72,trim,.72,.29,.51,.73);
      b.segment(side*13,h+8.6-i*3.8,z+12,1.05,side*18,h+6.5-i*3.75,z+8.5,.89,trim,.99,.54,.71,1.38);
    }
    b.segment(side*12.3,h+2.3,z+14.1,2.74,side*2.9,h-1.57,z+19.67,1.48,0x548c9b,.85,.53,.59);
    for (let j=0;j<3;j++) oval(b,side*(4.12+j*2.14),h-4.18+j*.89,z+19.3-j*.43,1.31-j*.17,1.14,1.27,AMBER,2.13);
    spike(b,side*5.39,h-8.57,z+17.3,2.68,side*2.63,h-14.4,z+22.82,BONE);
  }
}

function orb(e,b) {
  const {cycle,attack}=e.pose;
  const a=cycle*TURN;
  const y=25.74+attack*2.65;
  const trim=e.enraged?CORAL:0xff7450;
  oval(b,0,y,0,23.45,24.7,24.4,0x52603d,0,.11,6);
  // Fixed nerve core sees the gate while the outer ring tumbles around it.
  skull(b,0,y+4.3,22.63,7.56,0x8c995c,AMBER,2,false);
  for(const d of SIDES){
    b.segment(d*5.61,y+3.71,24.31,1.14,d*16.46,y+1.82,16.41,1.71,0x803f38);
    for(let i=0;i<4;i++) {
      const t = i*1.56+a;
      const tx = d*(13.47+Math.sin(t)*5.74), ty=y+Math.cos(t)*14.51;
      const tz = 15.61-Math.sin(t)*3.75;
      spike(b,tx,ty,tz,2.93,tx*1.34,y+(ty-y)*1.57,tz*1.47,i%2 ? STEEL:BONE);
    }
  }
  // Each embedded skull rolls over the top of the shell at its own latitude.
  for(let i=0;i<13;i++) {
    const x=20.8*Math.sin(2.4*i), r=Math.sqrt(560-x*x);
    const sy=y+Math.sin(i*2.23-a)*r;
    const z=Math.cos(i*2.23-a)*r;
    oval(b,x,sy,z,5.13,5.2,4.75,i%2 ? 0x865545 : 0xa38969,0,.19,6);
    for(const side of SIDES) {
      oval(b,x+side*1.62,sy+.29,z+4.04,1.72,1.46,1.37,DARK);
      if (i%3) oval(b,x+side*1.62,sy+.38,z+5.23,.71,.65,.44,trim,1.84);
    }
    const dx=x*1.41;
    spike(b,x,sy,z,2.45,dx,y+(sy-y)*1.32,z*1.29,BONE);
  }
}

function gyroscope(b,x,y,z,r,tilt,a,color,glow,segments=14) {
  for (let i=0;i<segments;i++) {
    const t=a+TURN*i/segments;
    const u=t+TURN/segments+.024;
    const xx=Math.cos(t)*r, tx=Math.cos(u)*r;
    b.segment(x+xx,y+xx*tilt,z+r*Math.sin(t),.62,
      x+tx,y+tx*tilt,z+r*Math.sin(u),.62,color,.9,.12,.88,glow);
  }
}

function spectre(e,b,recoil) {
  const {cycle,motion,attack} = e.pose;
  const a=cycle*TURN;
  const h=31.23+Math.sin(a)*2.37*motion-attack*2.58;
  const z=attack*5.7-recoil*2.33;
  const storm=e.kind==='boss_storm_vanguard';
  const chaos=e.kind==='boss_chaos_maker';
  const trim=e.enraged?0xff7a41:storm?0x72ffd2:chaos?0xf0cd56:0xea72ff;
  const plate=storm?0x289888:chaos?0x723ca7:0xa3bfd6;
  if(!storm && !chaos) {
    b.segment(0,h-25,z,.92,0,h,z,20.26,0x465270,1,1,.90,0,5);
    b.segment(0,h,z,20.26,0,h+26,z,1.46,plate,1,1,.91,0,5);
    for(const side of SIDES) {
      for (let i=0;i<3;i++) {
        const x = side*(6.2+i*3.74);
        b.segment(x,h+1,z+20,1.24,x*.34,h+20,z+4,.91,DARK,1,.66,.61);
        b.segment(x,h+1,z+21, .73,x*.34,h+20,z+5,.55,trim,1,.54,.73,1.37);
      }
      spike(b,side*11,h+5,z-4,4.89,side*16,h+25,z-6,plate,.26);
    }
    oval(b,0,h+2,z+17.84,6.2,6.92,5.41,DARK);
    oval(b,0,h+2,z+21.25,4.54,5.41,4.1,trim,2.4);
    for(const side of SIDES) {
      gyroscope(b,0,h,z,29.1+side*2.13,side*.48,a*side,side>0?0x94eaff:trim,.86);
      const u=a+(side===1?Math.PI:0);
      const x=29.1*Math.cos(u);
      oval(b,x,h+x*side*.48,z+29.1*Math.sin(u),2.54,2.54,2.54,trim,1.8);
    }
    return;
  }
  b.segment(0,h-23,z,4.27,0,h+10,z,15.76,plate,.72,.64,.55);
  shell(b,0,h+5,z,12.62,8.14,10.4,DARK,0,.83,4);
  for(const side of SIDES) {
    const sx=side*17.3, sy=h+8.66+Math.cos(a)*side*1.67;
    b.segment(sx,sy,z,5.46,sx+side*4,h-6,z+3,4.57,plate);
    b.segment(sx+side*4,h-6,z+3,4.67,sx+side*3,h-12+attack*6.32,z+14,4.96,plate,.94,.66,.67);
    shell(b,sx,sy,z,7.62,5.82,8.11,plate,0,.85,3);
    b.segment(sx+side*6,sy+3,z+4,1.09,sx-side*5,sy-1.63,z+7.46,1.04,trim,1,.75,.94,1.64);
    spike(b,sx+side*2,sy+2.6,z,4.05,sx+side*9,sy+13.5,z-2.37,trim,.65);
    if(chaos) {
      spike(b,sx*1.36,sy,z-8,4.52,sx*1.52,h-20,z-7.47,plate);
      for(let i=0;i<2;i++){
        const x=side*(6.43+i*2.2);
        spike(b,x,h+18,z,2.54,x+side*(1.38+i*2),h+32-i*4,z-1.22,trim,.41);
      }
    }
  }
  skull(b,0,h+16,z+4.68,6.9,plate,trim,2,true);
  if(chaos) {
    b.segment(0,h+19,z+2,6.89,0,h+25,z+1,7.7,0xb57732,.94,.77,.84,0,4);
    for(const side of SIDES) {
      b.segment(side*2,h+22,z+9,1.38,side*8,h+26,z+7,.48,trim,.51,.83,.87,.96);
      b.segment(side*7,h+2,z+8,1.67,side*14,h+8,z+3,2.71,trim,.82,.78,.75,.39);
    }
    for(let i=0;i<5;i++) {
      const u=a+TURN*i/5;
      const x=Math.cos(u)*30.17,y=h-4+Math.cos(u)*8.15,dz=z+Math.sin(u)*28.16;
      b.segment(x,y-6,dz,.19,x,y+2,dz,2.78,plate,1,.96,.71);
      spike(b,x,y+2,dz,2.73,x,y+6,dz,trim,.87);
    }
  } else {
    for(let i=0;i<3;i++) {
      const height=h-19+i*7.54;
      gyroscope(b,0,height,z,9.22+i*3.98,(i-1)*.34,a,trim,.55,9);
    }
  }
  oval(b,0,h+4,z+10.68,5.12,5.32,2.6,trim,1.81);
  shell(b,0,h+4,z+13.45,2.32,2.43,.65,DARK);
}

function insignia(e,b) {
  const chapter=e.frontier;
  const tint=FRONTIER_TINT[chapter] || AMBER;
  const boss=e.isBoss;
  const low = ['hyena','lizard','wasp','crow','burrower','splitter','mini_rusher'].includes(e.kind);
  const h = boss ? 44 : low ? 11 : e.kind==='heavy' ? 32 : 23;
  const w = boss ? 22 : low ? 6 : e.kind==='heavy' ? 13 : 8;
  if(chapter==='eclipse'&&boss) {
    gyroscope(b,0,49,-5,34,.66,e.pose.cycle*TURN,tint,1.84,18);
  }
  for (const side of SIDES) {
    const x=side*w;
    if (chapter==='tide') {
      spike(b,x,h,-3,w*.18,side*w*1.68,h+w*.59,-7,tint,.85);
      spike(b,x,h-4,-3,w*.17,side*w*1.5,h+w*.07,-7,CYAN,.35);
    } else if (chapter==='convoy') {
      shell(b,x,h,-1,w*.29,w*.33,w*.19,0x325d7d);
      for(const k of [-1,1])shell(b,x,h+k*w*.16,w*.165,w*.27,w*.055,w*.06,tint,.89);
    } else if (chapter==='relay'||chapter==='eclipse') {
      const y=h+w*.43+Math.sin(e.pose.cycle*TURN)*side;
      b.segment(x,y-w*.57,-2,.01,x,y,-2,w*.23,tint,.81,.82,.75,.77);
      spike(b,x,y,-2,w*.23,x,y+w*.49,-2,tint,.67);
    } else if (chapter==='siege') {
      b.segment(x,h,-5,w*.21,x*1.2,h+w*.5,5,w*.14,STEEL,1,.68,.89);
      oval(b,x*1.2,h+w*.5,5,w*.11,w*.11,w*.11,tint,2.41);
    } else if (chapter==='molten') {
      b.segment(x,h,-5,w*.23,x*1.1,h+w*.67,-8,w*.16,0x7c3730,.94,1,.8);
      spike(b,x*1.1,h+w*.67,-8,w*.13,x*1.18,h+w,-9,tint,1.93);
    } else if(e.isElite) {
      spike(b,x*.76,h,-1,1.94,x*1.18,h+6.2,-4,tint,.74);
    }
  }
}

export function buildRig(e,b,detail=1,recoil=0) {
  if (e.pose.finale?.id === 'eclipse') return sunEater(e,b,recoil);
  if (e.pose.finale?.id === 'relay') return inverter(e,b,recoil);
  switch(e.kind) {
    case 'hyena': case 'lizard': case 'mini_rusher': case 'frostbeast':
      beast(e,b,detail,recoil); break;
    case 'crow': case 'wasp': case 'boss_wasp_queen':
      flier(e,b,detail,recoil); break;
    case 'burrower': case 'splitter':
      crawler(e,b,detail,recoil); break;
    case 'boss_glutton': case 'boss_troll': case 'boss_warden': case 'boss_flame_overlord':
      juggernaut(e,b,detail,recoil); break;
    case 'boss_abyssal': leviathan(e,b,recoil); break;
    case 'boss_harvester': harvester(e,b); break;
    case 'boss_corpse_ball': orb(e,b); break;
    case 'boss_elem_breaker': case 'boss_storm_vanguard': case 'boss_chaos_maker':
      spectre(e,b,recoil); break;
    default: human(e,b,detail,recoil);
  }
  if (!e.pose.finale && (e.frontier || e.isElite)) insignia(e,b);
}
