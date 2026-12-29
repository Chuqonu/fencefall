// Cosmetic snapshots only. Reject out-of-board positions and never blend
// persisted, stale coordinates across a teleport or objective replacement.
import { ARENA, clamp } from '../shared.js';

export const value=(n,fallback=0)=>Number.isFinite(n)?n:fallback;

export function onStreet(p) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
    p.x>=0 && p.x<=ARENA.width && p.y>=0 && p.y<=ARENA.fenceY;
}

export function pointAt(p,alpha,maxStep=4) {
  if (!onStreet(p)) return null;
  const {x,y,prevX,prevY}=p;
  const a=1-clamp(value(alpha,1),0,1);
  if (!a || !Number.isFinite(prevX) || !Number.isFinite(prevY)
     || prevX<0 || prevY<0 || prevX>ARENA.width || prevY>ARENA.fenceY
     || Math.hypot(prevX-x,prevY-y)>maxStep) return {x,y};
  return {x:x+(prevX-x)*a,y:y+(prevY-y)*a};
}

export function elapsed(event,now) {
  if (!event || !Number.isFinite(now) || !Number.isFinite(event.at) || !Number.isFinite(event.until)
    || event.until<=event.at || event.at>now || now>=event.until) return null;
  return clamp((now-event.at)/(event.until-event.at),0,1);
}

// Same flash path in world units on the two renderers. Endpoints come
// straight from the resolved hit, including a target that has since died.
export function electricLink(list,from,to,index,age,quiet) {
  if (!onStreet(from) || !onStreet(to)) return;
  const dx=to.x-from.x,dy=to.y-from.y;
  const len=Math.max(1,Math.hypot(dx,dy));
  const gain=(quiet?.39:.91)*(1-age);
  const drift=(index%2?1:-1)*(quiet?0:Math.min(8,len*.13));
  let x=from.x,y=from.y,z=clamp(value(from.z,9),0,90);
  for (let k=1;k<=3;k++) {
    const w=k===1?drift:k===2?-drift*.71:0;
    const xx=clamp(from.x+dx*k/3-w*dy/len,0,ARENA.width);
    const yy=clamp(from.y+dy*k/3+w*dx/len,0,ARENA.fenceY);
    const zz=k===3?clamp(value(to.z,11),0,90):14;
    list.push({x0:x,y0:y,z0:z,x1:xx,y1:yy,z1:zz,width:3.7,hue:0x65f6ff,gain,spark:true});
    x=xx;y=yy;z=zz;
  }
}
