// Reusable joint primitives. Local Y points up, positive Z faces the wall.
import { TURN, footCycle, strideLength } from './actor-motion.js';

export const DARK = 0x182235;
export const STEEL = 0x83a2b8;
export const BONE = 0xdcd7b0;
export const AMBER = 0xffb32e;
export const CYAN = 0x48edff;
export const CORAL = 0xff465d;
export const SIDES = [-1,1];

// Contact offsets are measured in arena travel, then projected through the
// local road derivative. The velocity vector includes lateral lane drift.
export function step(e, b, offset, clearance, contact = .5) {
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

export function oval(b,x,y,z,rx,ry,rz,color,glow=0,metal=.04,material) {
  b.segment(x,y-ry,z,rx,x,y+ry,z,rx,color,rz/rx,0,metal,glow,material);
}
export function shell(b,x,y,z,rx,ry,rz,color,glow=0,metal=.74,material) {
  b.segment(x,y-ry,z,rx,x,y+ry,z,rx,color,rz/rx,1,metal,glow,material);
}
export function spike(b,x,y,z,r,tx,ty,tz,color,glow=0) {
  b.segment(x,y,z,r,tx,ty,tz,.06,color,.82,.55,.48,glow);
}

// Arc radii live in the local XY plane tilted toward the spectator. Each
// quadrant owns at least six angular samples. The same bevel profile serves
// both as a tapered limb and as the cross-section of a circular sweep.
export function arc(b, x,y,z, radius, start, sweep, width, tint, glow=0, tilt=.28, metal=.72) {
  if (!(sweep>.001) || !(width>0)) return;
  const count = Math.ceil(sweep/(Math.PI/2));
  const length = sweep/count;
  for(let i=0; i<count; i++) {
    const a = (start+i*length)/TURN;
    const mode = 1.25 + .5*(a-Math.floor(a));
    b.segment(x,y,z,radius,x,y+tilt,z+1,width,tint,length,mode,metal,glow,1);
  }
}

export function disk(b,x,y,z,r,depth,tint,glow=0,tilt=.28,metal=.32) {
  b.segment(x,y-depth*tilt,z-depth,r,x,y+depth*tilt,z+depth,r,tint,1,0,metal,glow,-1);
}
