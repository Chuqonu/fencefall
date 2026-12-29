// A bridge tether is a real, depth-tested 3D cable. Both endpoints are
// already in world space, with the same altitude and stance as the actor.
// The chain is static relative to those endpoints, including during pause.
export function buildCable(b,from,to,urgent,bow=0) {
  const dx=to[0]-from[0], dy=to[1]-from[1], dz=to[2]-from[2];
  const width=Math.hypot(dx,dy,dz*.32);
  if (!Number.isFinite(width) || width<7) return;
  const sag=Math.max(0,Math.min(18,width*.11,from[1]-2,to[1]-2));
  const count=4*Math.min(6,Math.max(2,Math.ceil(width/56)));
  const color=urgent ? 0xff482a : 0xff983e;
  let px=from[0], py=from[1], pz=from[2];
  for(let i=1;i<=count;i++) {
    const t=i/count;
    const x=from[0]+dx*t+4*bow*t*(1-t), y=from[1]+dy*t-4*sag*t*(1-t), z=from[2]+dz*t;
    const brass=i%2;
    b.segment(px,py,pz,brass?2.18:1.76,x,y,z,1.98,
      brass?color:0x9c613e,1,1.1875,.72,brass?.75:.24,1);
    if (i<count && i%(count/4)===0) {
      const n=3.1/Math.hypot(x-px,y-py,z-pz);
      const sx=(x-px)*n,sy=(y-py)*n,sz=(z-pz)*n;
      b.segment(x-sx,y-sy,z-sz,3.17,x+sx,y+sy,z+sz,3.17,0x332934,1,1.1875,.72,.06,1);
      b.segment(x-sx*.52,y-sy*.52,z-sz*.52,3.38,x+sx*.52,y+sy*.52,z+sz*.52,3.38,
        urgent ? 0xff8e54 : 0xffdc87,1,1.1875,.58,1.02,1);
    }
    px=x; py=y; pz=z;
  }
}
