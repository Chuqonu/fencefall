// Flight surfaces are curved sections between moving spars. A crow folds
// its wrist and fans its primaries. Hornets have two smaller, offset pairs
// of wings rooted at the thorax and a separate, curling sting.
import { queenPose } from './queen-pose.js';
import { queenWings,queenCrown } from './queen-rig.js';
import { TURN } from './actor-motion.js';
import { AMBER, BONE, CYAN, DARK, SIDES, STEEL, oval, shell, spike } from './rig-shapes.js';

const RAVEN = 0x282544;
const VIOLET = 0xba87ff;
const FEATHER = 8;
const MEMBRANE = 9;
// From the outermost remex inwards. The second primary reaches farthest.
const PRIMARY_X = [21.41,22.15,20.74,18.62,15.91,12.43];

function foil(b,x,y,z,r,tx,ty,tz,tr,ink,depth,material,light=0) {
  b.segment(x,y,z,r,tx,ty,tz,tr,ink,depth,1.125,.21,light,material);
}

// Variant units carry the chapter light on the wing root. This also keeps
// mounted plates away from the moving membranes and the Queen's crown.
function flightMark(e,b,side,x,y,z,w,tint) {
  if (!tint) return;
  b.segment(x,y,z,.87*w,x+side*1.23*w,y+1.49*w,z-.55*w,1.25*w,DARK,.86,.93,.76);
  const tx=x+side*1.31*w;
  if (e.frontier==='convoy') {
    shell(b,tx,y+1.68*w,z-.18*w,1.73*w,1.59*w,1.12*w,0x424e5e,0,.82,4);
    shell(b,tx,y+1.68*w,z+.91*w,1.28*w,.31*w,.28*w,tint,1.54);
  } else {
    oval(b,tx,y+1.76*w,z+.21*w,.86*w,.96*w,.91*w,tint,1.73);
  }
}

function crow(e,b,d,recoil,tint) {
  const {cycle,motion,attack,travelX} = e.pose;
  const t = cycle*TURN;
  const beat = Math.sin(t)*motion;
  const sweep = Math.cos(t)*motion;
  const bank = (e.pose.reduced ? .18 : 1) * travelX;
  const h = 10.4 + .92*sweep - attack*2.12;
  const z = attack*3.4 - recoil*3.72;
  const neck = h + 2.65 + sweep*.51;
  const face = z + 5.14 + .38*beat;
  const mantle = 0x534382;

  // Tapered chest, collar and hooked beak.
  b.segment(0,h+.5,z-6.7,2.6,0,h+.76,z+3.47,4.38,RAVEN,1.11,.09,.16,0,FEATHER);
  oval(b,0,neck,face,3.84,3.51,3.72,0x322956);
  b.segment(0,neck-.21,face+2.9,1.85,0,neck-.67,face+6.3,.62,AMBER,1.21,.47,.24,.43);
  if (d) {
    spike(b,0,neck-.56,face+5.9,.86,0,neck-2.3,face+6.86,0xe99f36,.24);
    spike(b,0,neck-1.42,face+2.3,1.44,0,neck-1.83-attack*1.08,face+5.84,0x7c4736);
    oval(b,0,h+.3,z+3.8,3.42,3.8,2.15,mantle,.05,.17,FEATHER);
  }
  const count = d>1 ? 5 : d ? 3 : 1;
  for (let i=0;i<count;i++) {
    const side = i - (count-1)*.5;
    foil(b,0,h,z-3,2.1,side*2.5,h+.5+beat*1.16,z-12.7+Math.abs(side),count>1?.8:3.2,
      i%2 ? RAVEN : mantle,.24,FEATHER);
  }

  for(const side of SIDES) {
    flightMark(e,b,side,side*4.47,h+2.76+beat,z,1,tint);
    const eye = side*1.96;
    // At long range a pair of sub-pixel eyes can disappear between samples.
    // Keep a broader forward-facing optic and the outer primary luminous.
    oval(b,eye,neck+.73,face+2.92,d?1.13:1.49,d ? .68 : 1.03,.92,VIOLET,d?2.72:3.18);
    if(d) {
      if(d>1) oval(b,side*.73,neck+.66,face+4.42,.24,.26,.38,0x42292f);
      b.segment(eye*.41,neck+.93,face+3.4,.41,eye*1.82,neck+2.12,face+1.73,.94,mantle,.73,.1);
      spike(b,eye*1.28,neck+2.23,face,.86,eye*2.18,neck+3.52,face-3.3,RAVEN);
      if(d>1) {
        oval(b,eye,neck+.92,face+3.48,.39,.31,.3,0xfff8ff,3.4);
        for(let i=0;i<3;i++)spike(b,side*(1.2+i*.81),neck-1.43,face+1.29,
          .95,side*(1.84+i),neck-4.26-i*.73,face+.46,0x433466);
      }
    }
    const lean = -side*bank*3.84;
    const elbowX = side*(7.82-sweep*.67);
    const elbowY = h+2.31+beat*4.1+lean*.42;
    const elbowZ = z-1.68+1.02*sweep;
    const wristX = side*(12.37 - 1.74*beat*beat);
    const wristY = h+3.86+6.78*beat+lean*.75;
    const wristZ = z+2.73+sweep*2.26;
    foil(b,side*1.84,h+1.5,z,3.65,elbowX,elbowY,elbowZ,4.78,mantle,.47,FEATHER);
    foil(b,elbowX,elbowY,elbowZ,4.66,wristX,wristY,wristZ,3.49,0x443668,.36,FEATHER);
    // The long pinions open on the downstroke and tuck during recovery.
    const n = d>1 ? 6 : d ? 4 : 3;
    const spread = 1.03 - .22*sweep;
    for(let i=0;i<n;i++) {
      const f = i/(n-1);
      const lag = Math.sin(t-.52-.32*f)*motion;
      const x = side*(PRIMARY_X[Math.round(f*5)]-2.23*beat*beat);
      const y = h+3.74+lag*(8.92-3.28*f)+lean-.94*f+.57*Math.sin(f*Math.PI);
      const depth = z+3.64-(2.41+10.92*f)*spread+sweep*2.66;
      const rx = wristX-side*4.13*f;
      const ry = wristY-(wristY-elbowY)*f;
      const rz = wristZ-(wristZ-elbowZ)*f;
      const r = d>1 ? 2.57 : d ? 3.11 : 4.24;
      const tip = (1.32+.39*f)*(d>1 ? 1 : d ? 1.48 : 2.07);
      const edge = !i && d<2;
      b.segment(rx,ry,rz,r,x,y,depth,tip,edge ? 0xad93df : i%2 ? 0x494073 : 0x373356,
        .21,1.0625,.16,edge ? (d ? .22 : .61) : 0,FEATHER);
      if (!i) b.segment(rx,ry+.2,rz,d ? .48 : .91,x,y+.11,depth,d ? .14 : .44,
        VIOLET,.77,.03,.28,d>1 ? .46 : 1.37);
      if (d>1) {
        // Shorter, delayed secondaries form a continuous inner vane.
        const f2=.58+.10*f;
        const ay=ry+(y-ry)*f2+.82+.42*sweep;
        b.segment(rx-side*.8,ry+.32,rz,2.09,rx+(x-rx)*f2,ay,rz+(depth-rz)*f2,
          1.52,i%2 ? 0x675592 : 0x574988,.23,1.0625,.25,.01,FEATHER);
      }
    }
    if (d>1) {
      // Metallic wing knuckle, two rows of smaller coverts.
      oval(b,elbowX,elbowY+.43,elbowZ,1.26,1.41,1.52,STEEL,.09,.74);
      for(let k=0;k<4;k++) {
        const f = k/4;
        const wx = side*(3.85+f*5.71);
        const wy = h+2.17+beat*(2.45+f*3.3)+lean*f;
        foil(b,wx,wy,z,1.27,wx+side*1.81,wy-.87+Math.sin(t-.24)*motion*1.45,z-6.55+f,1.04,
          k%2 ? 0x463764 : 0x63518f,.34,FEATHER);
      }
    }
    // Talons fold against the keel when travelling, open at the wall.
    const clawZ = z+1.8+attack*4.33;
    const clawY = h-3.55+.62*sweep;
    b.segment(side*1.63,h-.56,z,.83,side*2.79,clawY,clawZ,.62,0x533f42);
    spike(b,side*2.79,clawY,clawZ,.72,side*1.84,clawY-2.36,clawZ+2.63,BONE);
    if (d) spike(b,side*2.79,clawY,clawZ,.61,side*3.35,clawY-2.14,clawZ+2.1,BONE);
  }
}

function hornet(e,b,d,recoil,tint) {
  const {cycle,motion,attack,travelX} = e.pose;
  const queen = e.kind === 'boss_wasp_queen';
  const w = queen ? 2.22 : 1;
  const t = cycle*TURN;
  const bob = Math.cos(t)*motion;
  const h = (10.83+.69*bob-attack*1.14)*w;
  const z = (attack*2.4-recoil*3.66)*w;
  const variant=queen ? queenPose(e,recoil) : null;
  const gold = variant ? variant.rim : queen ? e.enraged ? 0xff6139 : 0xfdc74d : 0xffbb32;
  const venom = variant ? variant.lamp : e.enraged ? 0xff443c : 0xb2f646;
  const chitin = variant ? variant.shell : queen ? 0x4c284d : 0x30303c;
  const bank = (e.pose.reduced ? .15 : 1)*travelX;

  // Three chitin bands on a hinged abdomen. The point of the sting curls
  // beneath the thorax toward the target just before the ranged strike.
  const curl = .24*bob + attack*1.54;
  let px=0, py=h, pz=z-2*w;
  const bands = queen ? 6 : 4;
  let baseWidth = 2.16*w;
  for(let i=0;i<bands;i++) {
    const f = i/bands;
    const bend = (1.03-f*.57) - curl*(.56+f);
    const length = (queen ? 12.4 : 10.4)*w/bands;
    const x = bank*w*(1.7+f)*f;
    const y = py+Math.sin(bend)*length;
    const depth = pz-Math.cos(bend)*length;
    const u = (i+1)/bands;
    const r = (1.36+1.03*(1-u)+Math.sin(u*Math.PI)*2.43)*w;
    const dy=(y-py)*.12, dz=(depth-pz)*.12;
    b.segment(px,py-dy,pz-dz,baseWidth,x,y+dy,depth+dz,r,i%2 ? chitin : gold,
      .94,1.1875,.59,i%2 ? 0 : .12,10);
    baseWidth=r;
    px=x; py=y; pz=depth;
  }
  spike(b,px,py,pz,1.62*w,px,py+(.46-attack*2.7)*w,pz+(-5.1+attack*8.1)*w,venom,.84);

  oval(b,0,h,z,3.9*w,4.21*w,4.75*w,chitin,.02,.62,7);
  const face=z+4.03*w;
  b.segment(0,h-.88*w,face,2.25*w,0,h+4.5*w,face,4.6*w,chitin,.78,.24,.56);
  oval(b,0,h+4.33*w,face+1.23*w,2.73*w,.74*w,1.74*w,gold,.12,.58);
  if(d) {
    spike(b,0,h+4.34*w,face+2.42*w,.95*w,0,h+1.34*w,face+3.27*w,gold,.18);
    if (queen && !variant) {
      b.segment(0,h+4.23*w,face,.82*w,0,h+7.47*w,face-.84*w,1.28*w,gold,.78,.92,.91,.19);
      spike(b,0,h+7.47*w,face-.84*w,1.32*w,0,h+10.73*w,face-2.77*w,gold,.36);
      oval(b,0,h+6.68*w,face+.18*w,.73*w,.81*w,.74*w,venom,1.77);
    }
  }
  if (variant) queenCrown(b,variant);
  for(const side of SIDES) {
    // Large compound eyes and asymmetric forward-pointing mandibles.
    flightMark(e,b,side,side*3.74*w,h+2.56*w,z-.71*w,w,tint);
    const ex = side*2.68*w;
    if (d) oval(b,ex,h+1.98*w,face+1.89*w,2.04*w,2.11*w,1.82*w,DARK,.01,.44);
    b.segment(ex*.67,h+.47*w,face+3.12*w,1.31*w,
      ex*1.24,h+3.49*w,face+2.92*w,1.74*w,venom,.91,.13,.23,.51,11);
    spike(b,ex*.67,h+1.31*w,face+2.05*w,1.12*w,ex*.17,h-1.21*w,face+4.26*w,BONE);
    if (d) {
      // Antennae flex against the wing beat.
      const ax = side*(4.05+.68*bob)*w;
      b.segment(ex*.48,h+4.21*w,face,.34*w,ax,h+7.1*w,face+1.4*w,.26*w,gold);
      b.segment(ax,h+7.1*w,face+1.4*w,.27*w,ax*1.66,h+6.5*w,face+3.3*w,.13*w,DARK);
      if (d>1) {
        oval(b,ax*1.66,h+6.5*w,face+3.3*w,.41*w,.52*w,.45*w,venom,1.62);
        oval(b,ex*1.08,h+3.01*w,face+4.04*w,.37*w,.35*w,.39*w,0xfbffee,1.63);
      }
    }
    if (variant) queenWings(b,variant,side);
    else for(let i=0;i<2;i++) {
      const flap = Math.sin(t+i*.71)*motion;
      const rootX = side*2.73*w;
      const rootY = h+(1.87-i*.64)*w;
      const rootZ = z+(1.42-i*3.1)*w;
      const radius = (i ? 2.86 : 3.07)*w;
      const tx = side*(18.31-5.71*i-2.04*flap*flap)*w;
      const ty = h+(5.34-4.28*i+flap*5.49-side*bank*2.76)*w;
      const tz = z+(2.66-12.91*i+flap*1.1)*w;
      foil(b,rootX,rootY,rootZ,radius*.47,tx,ty,tz,radius,
        i?0x599eb8:0x90dcf4,.16,MEMBRANE,i ? .18 : .28);
      if (d) {
        b.segment(rootX,rootY,rootZ+radius*.32,.43*w,tx,ty,tz+radius*.55,.16*w,
          queen ? gold : 0x67bdcf,.82,.44,.74,.17);
        if (d>1) {
          b.segment(rootX,rootY,rootZ,.22*w,tx,ty,tz,.16*w,0x2f697d,.82,.22,.2);
          b.segment((rootX+tx)*.5,(rootY+ty)*.5+.22*w,(rootZ+tz)*.5,.13*w,
            tx-side*w,ty-.22*w,tz-radius*.62,.08*w,CYAN,.92,.28,.3,.42);
        }
      }
      if (queen) {
        const fx = side*(22.47-i*4.19)*w;
        b.segment(tx,ty,tz,.91*w,fx,ty+.33*w,tz-2.45*w,.11*w,gold,.96,.66,.72,.38);
        oval(b,tx,ty,tz,.74*w,.78*w,.74*w,venom,2.24);
      }
    }
    // Three pairs of jointed tarsi. Rear legs are tucked at distance.
    const legs = d || queen ? 3 : 1;
    for(let i=0;i<legs;i++) {
      const kx = side*(5.75+i*2.27)*w;
      const ky = h + (-.6-i*.71+Math.sin(t+i*.91)*motion*.55)*w;
      const kz = z + (3.43-3.68*i)*w;
      const tx = side*(6.13+i*1.92+attack*.94)*w;
      const ty = h - (5.41-.68*i)*w;
      const tz = kz + (3.26-i*.46)*w;
      b.segment(side*1.87*w,h-.63*w,kz,.87*w,kx,ky,kz+.82*w,.56*w,gold,.92,.52,.61);
      if (d) {
        oval(b,kx,ky,kz+.82*w,.7*w,.74*w,.74*w,chitin,.01,.69);
        b.segment(kx,ky,kz+.82*w,.58*w,tx,ty,tz,.32*w,chitin);
        spike(b,tx,ty,tz,.43*w,tx-side*.82*w,ty-1.39*w,tz+1.32*w,queen?gold:BONE);
      } else {
        spike(b,kx,ky,kz+.82*w,.69*w,tx,ty-1.3*w,tz,chitin);
      }
    }
    if(queen) {
      // Swept crown, mandible guards and luminous venom chambers.
      if (!variant) spike(b,ex*.78,h+3*w,face,1.23*w,side*5.71*w,h+10.36*w,face-4.69*w,gold,.41);
      spike(b,ex,h+2.11*w,face,1.41*w,side*7.33*w,h+4.87*w,face-3.77*w,0xc85d44,.29);
      b.segment(ex*.81,h-.4*w,face+2.28*w,.72*w,side*4.17*w,h-3.11*w,face+3.11*w,.49*w,gold);
      oval(b,side*4.14*w,h+2*w,z-2.62*w,1.36*w,1.64*w,2.41*w,venom,.62+attack*.57,.18,7);
    }
  }
}

export function buildFlier(e,b,d,recoil,tint) {
  if (e.kind==='crow') crow(e,b,d,recoil,tint);
  else hornet(e,b,d,recoil,tint);
}
