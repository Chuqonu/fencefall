// A single authored material mask atlas for all joints. Red carries paint
// value, green exposes worn steel, blue marks luminous engravings. Keeping
// this independent of palette, phase and species prevents cache churn.
const CELL = 96;
const W = CELL * 4, H = CELL * 3;
const INK = '#200000';
const LIP = '#c88200';
const LIGHT = '#c8abf0';
const PAINT = '#b00000';
const OIL = '#500000';

function paintCell(ctx, index) {
  const steel = index === 1 || index === 3 || index === 4;
  const cut = (x,y,tx,ty,size,color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.moveTo(x,y);
    ctx.lineTo(tx,ty);
    ctx.stroke();
  };
  const line = (x,y,tx,ty,r=2) => {
    cut(x,y+1.7,tx,ty+1.7,r,LIP);
    cut(x,y,tx,ty,r,INK);
  };
  const disk = (x,y,r,color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x,y,r,0,Math.PI*2);
    ctx.fill();
  };
  const rivet = (x,y) => {
    disk(x,y,3.6,INK);
    disk(x,y,2.4,'#7f3800');
    disk(x-.8,y-.8,1.4,LIP);
  };
  let seed = 147 + index * 71;
  const rnd = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0) / 4294967296);
  ctx.save();
  ctx.translate((index % 4)*CELL, (index >> 2)*CELL);
  ctx.beginPath();
  ctx.rect(0,0,CELL,CELL);
  ctx.clip();
  ctx.fillStyle = PAINT;
  ctx.fillRect(0,0,CELL,CELL);
  if (steel) {
    // Rolled edges, welded seams, steel bolts, gills and recessed vents.
    for (const s of [-1,1]) {
      line(48+s*36,4,48+s*36,94,2.6);
      for (const row of [18,76]) rivet(48+s*28,row);
    }
    if (index === 1) {
      line(8,26,88,26);
      line(8,69,88,69);
      cut(12,60,84,60,1.6,OIL);
    }
    if (index === 3) {
      for (let i=0; i<4; i++) line(20,31+i*8,76,31+i*8,4.1);
      for (const x of [24,70]) cut(x,65,x,73,3,LIGHT);
    }
    if (index === 4) {
      line(14,27,82,27,3);
      line(14,67,82,67,3);
      line(48,1,48,94,3);
      for (const x of [21,33,51,63]) {
        cut(x,53,x+8,41,7.3,INK);
        cut(x+1,53,x+9,41,2.2,LIP);
      }
      for (const x of [24,72]) cut(x,31,x,37,4,LIGHT);
    }
  } else if (index === 2) {
    // Frayed coat collar, webbing and a diagonal slash in the cloth.
    for (const s of [-1,1]) {
      cut(48+s*34,0,48+s*12,52,12,OIL);
      line(48+s*29,0,48+s*8,56,3.2);
      cut(48+s*36,0,48+s*27,88,4.1,INK);
    }
    for (let i=0;i<4;i++) line(14+i*7,67+i*5,54+i*7,48+i*5,1.4);
  } else if (index === 5) {
    // Symmetrical lines radiating across the Abyssal's shell.
    for (let i=0;i<4;i++) {
      const y = 12+i*19;
      for (const s of [-1,1]) {
        line(48,y,48+s*48,y+13,3.2);
        if (i%2) cut(48+s*26,y+11,48+s*44,y+16,2.4,LIGHT);
      }
    }
  } else if (index === 6) {
    // Torn sutures and branching veins on the rolling biomass.
    for(let i=0;i<16;i++) {
      let x=rnd()*96, y=rnd()*96;
      for(let k=0;k<6;k++) {
        const tx=x+rnd()*19-9, ty=y+rnd()*13-2;
        cut(x,y,tx,ty,4-k*.42,OIL);
        cut(x,y-.9,tx,ty-.9,1.4,INK);
        if (k%2) cut(x-2,y+2,tx+3,ty-4,1.4,LIP);
        x=tx; y=ty;
      }
    }
  } else if (index === 7) {
    // Overlapping scales and serrated ridges.
    for(let row=0;row<6;row++)for(let col=-1;col<=6;col++) {
      const x=18*col+(row%2)*9, y=row*16;
      line(x-9,y,x,y+7,2.4);
      line(x,y+7,x+9,y,2.4);
    }
  } else if (index === 8) {
    // Feather rachis and overlapping barbs.
    for (let y=6;y<110;y+=5) for(const sign of [-1,1]) {
      cut(48,y,48+sign*46,y-21,2.4,OIL);
      cut(48,y+1,48+sign*46,y-20,1,'#d30200');
    }
    cut(48,99,48,1,3.7,INK);
    cut(47,99,47,1,1.8,LIP);
  } else if (index === 9) {
    // The leading spar feeds a branching web of membrane veins.
    for (const sign of [-1,1]) for(let y=12;y<100;y+=21) {
      const end=48+sign*45;
      line(48,y,end,y-20,3);
      line(48+sign*22,y-10,end,y-6,2);
    }
    cut(48,97,48,-1,4,INK);
    cut(48,97,48,-1,1.6,LIGHT);
  } else if(index===10) {
    // Segmented chitin, reinforced edges and two small rows of pores.
    for (const y of [12,82]) line(0,y,96,y,4);
    for (const x of [18,34,50,66,82]) {
      disk(x,27,3.16,INK);
      disk(x,30,1.54,LIP);
      cut(x,43,x+1,65,2.4,OIL);
    }
  } else if(index===11) {
    // Facets of a compound eye.
    for(let row=0;row<9;row++) for(let i=0;i<9;i++) {
      const x=i*12+(row&1)*6, y=row*11;
      disk(x,y,5.42,'#660000');
      disk(x-1,y-1,4.27,'#f90400');
      disk(x-2,y-3,1.47,LIP);
    }
  }

  // Grain, indentations and fine directional scuffs are always fixed to
  // each moving part. Mipmapping filters them away in the distance.
  ctx.globalAlpha = steel ? .26 : .36;
  for(let i=0;i<154;i++) {
    const x=rnd()*96, y=rnd()*96;
    if (steel) cut(x,y,x+rnd()*19,y+rnd()*5, .4+rnd(), i%3 ? OIL : LIP);
    else disk(x,y,.4+rnd()*2.6,i%3 ? OIL : '#ee1800');
  }
  ctx.restore();
}

export function createRigSurfaces(gl) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(W,H)
    : globalThis.document?.createElement?.('canvas');
  if (canvas) { canvas.width = W; canvas.height = H; }
  const ctx = canvas?.getContext('2d',{alpha:false,willReadFrequently:true});
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  if (ctx) {
    for (let i=0;i<12;i++) paintCell(ctx,i);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
  } else {
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,
      new Uint8Array([176,0,0,255]));
  }
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAX_LEVEL,4);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D,null);
  return texture;
}
