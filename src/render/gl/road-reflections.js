// Project emissive joint lights onto the same wet asphalt as the ground
// pass. No colour history, screen copies or doubled enemy silhouettes.
export const MAX_REFLECTIONS = 80;
const RESERVED = 16;

// Compact the road's roughness, water and occlusion channels at upload.
// The same 16 KiB map serves every joint without per-light texture reads.
export function makeWetMask(roughData, size) {
  const mask=new Uint8Array(128*128);
  const step=size/128;
  const center=Math.floor(step/2);
  for(let y=0;y<128;y++) for(let x=0;x<128;x++) {
    const p=((y*step+center)*size+x*step+center)*4;
    const rough=roughData[p]/255;
    const water=roughData[p+1]/255;
    const ao=roughData[p+2]/255;
    mask[y*128+x]=(.05+.19*(1-rough)+.76*water)*ao*255;
  }
  return mask;
}

// Identical UV mapping to buildRoadGeometry. Bilinear sampling avoids
// visible steps when a moving light crosses a puddle or the repeat seam.
export function groundGloss(mask,x,z) {
  const u=(x/360+.5)*128-.5, v=(-z/310)*128-.5;
  const i=Math.floor(u), j=Math.floor(v), fx=u-i, fy=v-j;
  const a=(j&127)*128, b=((j+1)&127)*128;
  const c=i&127, d=(i+1)&127;
  const top=mask[a+c]*(1-fx)+mask[a+d]*fx;
  const bottom=mask[b+c]*(1-fx)+mask[b+d]*fx;
  const edge=Math.min(1, Math.max(0,(180-Math.abs(x))*.09));
  return (top*(1-fy)+bottom*fy)*edge/255;
}

// Intersection of the camera-to-mirrored-light ray with the road plane.
// Written to a fixed pool. Sensor highlights move with their bones even
// during attacks, knockback, boss transitions or an angled lane change.
export function createRoadReflections() {
  const data = new Float32Array(MAX_REFLECTIONS*8);
  let eye=null, wet=null, count=0, limit=0, scale=0, brightness=0;
  function begin(camera,road) {
    eye=camera.eye;
    wet=eye?.[1]>0 ? road?.wetMask : null;
    count=0;
    limit=0;
  }
  function select(e,fog,actorScale,crowded,flash) {
    if (!wet || e.burrowed || e.pose.visible<.18 || e.frontierRevealed===false) return null;
    const priority=e.isBoss || e.isElite;
    if (!priority && e.y < (crowded ? 352 : 136)) return null;
    const end = e.isBoss ? MAX_REFLECTIONS : MAX_REFLECTIONS-RESERVED;
    if (count>=end) return null;
    const n=e.isBoss ? RESERVED : e.isElite ? 5 : crowded ? 1 : 3;
    limit=Math.min(end,count+n);
    brightness=e.pose.visible*(1.-fog*.71)*(1.+flash*.54)*(e.isBoss ? .118 : .17);
    scale=actorScale;
    return emit;
  }
  function emit(x,y,z,radius,tint,power) {
    if (count>=limit || y<=1.5) return;
    const t=eye[1]/(eye[1]+y);
    const px=eye[0]+(x-eye[0])*t;
    const pz=eye[2]+(z-eye[2])*t;
    if (Math.abs(px)>180 || pz>16) return;
    const energy=brightness*Math.min(2.25,power)*t*groundGloss(wet,px,pz);
    if (energy<.011) return;
    const o=count++*8;
    // Same instance format as contact shadows. Negative aura selects the
    // additive highlight. Every 24-bit RGB value fits exactly in float32.
    data[o]=px;
    data[o+1]=.38;
    data[o+2]=pz;
    data[o+3]=Math.min(13,2.94*scale+radius*1.67)*t;
    data[o+4]=Math.min(52,8.24*scale+y*.58+radius*.82)*t;
    data[o+5]=energy;
    data[o+6]=-1;
    data[o+7]=tint;
  }
  return { data,begin,select,get count(){return count;} };
}
