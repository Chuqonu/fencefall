// A circle in combat space becomes a perspective contour on the sloped
// street. Clip samples to the arena before projection, including the wall.
import { ARENA,clamp } from '../shared.js';
import { projectPoint } from './camera3d.js';

const COUNT=36;
let unit=null;
export function projectedRing(c,focus,radius) {
  if(!unit) {
    unit=[];
    for(let i=0;i<COUNT;i++) {
      const a=i*Math.PI*2/COUNT;
      unit.push([Math.cos(a),Math.sin(a)]);
    }
  }
  c.beginPath();
  for(let i=0;i<COUNT;i++) {
    const v=unit[i];
    const p=projectPoint(clamp(focus.x+v[0]*radius,0,ARENA.width),
      clamp(focus.y+v[1]*radius,0,ARENA.fenceY),0);
    if(i===0)c.moveTo(p.sx,p.sy);
    else c.lineTo(p.sx,p.sy);
  }
  c.closePath();
}
