import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRoadPBR } from '../src/render/gl/textures-pbr.js';
import { createRoadReflections, MAX_REFLECTIONS, makeWetMask, groundGloss } from '../src/render/gl/road-reflections.js';

const camera={eye:[0,500,520]};
const road={wetMask:new Uint8Array(128*128).fill(255)};
const actor={x:182,y:392,pose:{visible:1}};

test('Each ground highlight lies on the camera-to-mirrored-light ray and tracks movement', () => {
  const r=createRoadReflections();
  for (const px of [-82,12,67]) {
    r.begin(camera,road);
    const add=r.select(actor,0,1,false,0);
    add(px,50,-240,2.5,0xff8800,1.3);
    assert.equal(r.count,1);
    const t=500/550;
    assert.ok(Math.abs(r.data[0]-px*t)<1e-5);
    assert.ok(Math.abs(r.data[2]-(520-760*t))<1e-5);
    assert.equal(r.data[7],0xff8800);
    assert.equal(r.data[6],-1);
    assert.ok(r.data[3]<r.data[4]);
  }
});

test('Wet reflections reserve room for a boss in a full swarm without carrying history across frames', () => {
  const r=createRoadReflections();
  r.begin(camera,road);
  for(let i=0;i<350;i++) {
    const add=r.select(actor,0,1,true,0);
    if (add) for(let j=0;j<7;j++) add(42,32,-80,1.4,0x9eaabb,1.9);
  }
  const n=r.count;
  assert.ok(n>0 && n<MAX_REFLECTIONS);
  const boss=r.select({...actor,isBoss:true},0,1,true,0);
  for(let i=0;i<24;i++) boss(42,32,-80,1.4,0x9eaabb,1.9);
  assert.equal(r.count,MAX_REFLECTIONS);
  assert.equal(r.data.length,MAX_REFLECTIONS*8);
  assert.equal(r.select(actor,0,1,true,0),null);
  r.begin(camera,null);
  assert.equal(r.count,0);
  assert.equal(r.select(actor,0,1,true,0),null);
});

test('Buried, concealed, off-road and fully faded lights reveal no position', () => {
  const r=createRoadReflections();
  r.begin(camera,road);
  for (const special of [{burrowed:true},{frontierRevealed:false},{pose:{visible:.02}}]) {
    assert.equal(r.select({...actor,...special},0,1,false,0),null);
  }
  const add=r.select(actor,0,1,false,0);
  add(-287,21,-30,3,0xff8811,1.4);
  add(0,56,9,3,0xff8811,1.4);
  assert.equal(r.count,0);
});

test('Road gloss follows roughness, water and occlusion; bilinear sampling spans the UV seam', () => {
  const grid=new Uint8Array(128*128*4);
  grid.fill(255);
  for(let i=0;i<128*64;i++) {
    grid[i*4]=0;
    grid[i*4+1]=0;
  }
  grid[2]=0;
  const mask=makeWetMask(grid,128);
  assert.equal(mask.length,16384);
  assert.equal(mask[0],0);
  const dry=groundGloss(mask,0,-30);
  const wet=groundGloss(mask,0,-270);
  const edge=groundGloss(mask,0,0);
  assert.ok(wet>dry && wet<=1 && dry>=0);
  assert.ok(Math.abs(edge-(dry+wet)/2)<1e-7);
  assert.ok(Math.abs(edge-groundGloss(mask,0,-310))<1e-7);
  assert.equal(groundGloss(mask,180,-270),0);
});

test('Double yellow road paint covers just the narrow lines, even with descending smoothstep edges', () => {
  const uploads=[];
  const gl={createTexture(){return{};},deleteTexture(){},bindTexture(){},pixelStorei(){},
    texParameteri(){},generateMipmap(){},texImage2D(...args){uploads.push(args.at(-1));}};
  const tex=generateRoadPBR(gl,'wasteland',{texSize:256});
  const width=tex.size;
  const red=x=>uploads[0][(width*64+Math.round(x*width))*4];
  for(const u of [.487,.513]) {
    assert.ok(red(u)>red(.47)+45);
    assert.ok(red(u)>red(.5)+45);
  }
  assert.equal(tex.wetMask.length,128*128);
  tex.dispose();
});
