import test from 'node:test';
import assert from 'node:assert/strict';
import { actorInkBounds } from '../src/render/gl/textures-pbr.js';
import { createLightCollector, selectDeckLights } from '../src/render/gl/vfx3d.js';

test('Baked hardware crop leaves a padded UV rectangle with the original joint and muzzle', () => {
  const w=128,h=90;
  const ink=new Uint8ClampedArray(w*h*4);
  const bounds=()=>Array.from(actorInkBounds(ink,w,h));
  assert.deepEqual(bounds(),[0,0,1,1]);
  for(const [x,y] of [[46,12],[80,64],[47,67],[81,33]]) ink[(y*w+x)*4+3]=255;
  const [left,top,right,bottom]=bounds();
  assert.ok(Math.abs(left*w-40)<.0001 && Math.abs(right*w-88)<.0001);
  assert.ok(Math.abs(top*h-6)<.0001 && Math.abs(bottom*h-74)<.0001);
  for(let i=0;i<21;i++) {
    const angle=-Math.PI*(.1+.8*i/20);
    const project=(u,v)=>[
      (u-.5)*Math.cos(angle)+(v-.79)*Math.sin(angle),
      (u-.5)*Math.sin(angle)-(v-.79)*Math.cos(angle),
    ];
    for(const [u,v] of [[.5,.39],[.385,.26],[.55,.5],[.6,.72]]) {
      const s=(u-left)/(right-left),t=(v-top)/(bottom-top);
      const old=project(u,v),now=project(left+s*(right-left),top+t*(bottom-top));
      assert.ok(s>0 && s<1 && t>0 && t<1);
      assert.ok(Math.hypot(now[0]-old[0],now[1]-old[1])<1e-7);
    }
  }
  ink[3]=255;
  ink[ink.length-1]=255;
  assert.deepEqual(bounds(),[0,0,1,1]);
});

test('The near light list keeps the exact deck lighting and leaves street lighting untouched', () => {
  const src=createLightCollector();
  const out={count:0,posRad:new Float32Array(64),colInt:new Float32Array(64)};
  const lights=[[-1300,400],[-110,38],[-260,340],[-920,340],[-300,50],[110,220],[8,170],[-310,228]];
  lights.forEach(([z,r],i)=>{
    src.posRad.set([i,36,z,r],i*4);
    src.colInt.set([.11*i,.34,.94,i+.7],i*4);
  });
  src.count=lights.length;
  const original=src.posRad.slice();
  const result=selectDeckLights(src,out);
  assert.equal(result.count,5);
  for (const [j,i] of [1,2,5,6,7].entries()) {
    assert.deepEqual(result.posRad.slice(j*4,j*4+4),src.posRad.slice(i*4,i*4+4));
    assert.deepEqual(result.colInt.slice(j*4,j*4+4),src.colInt.slice(i*4,i*4+4));
  }
  assert.deepEqual(src.posRad,original);
  src.count=0;
  assert.equal(selectDeckLights(src,out).count,0);
  src.count=48;
  assert.equal(selectDeckLights(src,out).count,16);
});
