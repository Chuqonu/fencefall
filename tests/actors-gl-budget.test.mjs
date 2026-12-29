import test from 'node:test';
import assert from 'node:assert/strict';
import { createShaderBatch, getDynamicQuality, resizeCanvasAdaptive, recordFrameTime, resetAdaptiveDPR } from '../src/render/gl/context.js';
import { overlaySize } from '../src/render/combat-labels.js';

test('Software scene pixels stay bounded on desktops without reducing the overlay', () => {
  const sw = {isSoftwareRenderer:true,maxTextureSize:8192};
  const canvas = {};
  getDynamicQuality(canvas,sw);
  for (const [w,h] of [[320,569],[375,667],[608,1080],[1215,2160],[1920,1080]]) {
    const info = resizeCanvasAdaptive(null,canvas,w,h,2);
    assert.ok(info.sceneWidth * info.sceneHeight <= 324*576 + 650);
    assert.ok(info.width * info.height <= 378*672 + 650);
    assert.ok(Math.abs(info.width * h / w - info.height) <= 1.5);
    assert.deepEqual(overlaySize(info),{width:w,height:h});
  }
  for (let i=0;i<8;i++) recordFrameTime(canvas,68,sw);
  assert.equal(getDynamicQuality(canvas,sw).tier,'lite');
  for (let i=0;i<120;i++) recordFrameTime(canvas,88,sw);
  const low = resizeCanvasAdaptive(null,canvas,608,1080,2);
  assert.equal(low.sceneWidth,288);
  assert.equal(low.width,378);
  assert.equal(overlaySize(low).height,1080);
  const full = resizeCanvasAdaptive(null,canvas,608,1080,1,{adaptive:false});
  assert.equal(full.width,608);
  assert.equal(full.height,1080);
  const gpu = resizeCanvasAdaptive(null,{},608,1080,2);
  assert.equal(gpu.width,608);
  assert.equal(gpu.height,1080);
  assert.equal(gpu.sceneWidth,608);
  assert.equal(gpu.sceneHeight,1080);
});

test('Scene, composite and HUD budgets respond only to sustained software load and recover gradually', () => {
  const sw={isSoftwareRenderer:true,maxTextureSize:8192};
  const canvas={};
  getDynamicQuality(canvas,sw);
  const draw=()=>resizeCanvasAdaptive(null,canvas,375,667,2);
  const cost=(ms,n)=>{ for (let i=0;i<n;i++) recordFrameTime(canvas,ms,sw); };
  const expected=(scene,output)=>{
    const view=draw();
    assert.equal(view.sceneWidth,scene);
    assert.equal(view.width,output);
    assert.equal(overlaySize(view).width,375);
  };
  expected(324,375);
  cost(1900,80); // backgrounded
  expected(324,375);
  cost(78,72);
  expected(324,375);
  cost(78,36);
  expected(288,375);
  cost(24,180);
  expected(324,375);
  resetAdaptiveDPR(canvas,sw);
  cost(160,32);
  expected(324,375);
  cost(160,32);
  expected(288,324);
  const capture=resizeCanvasAdaptive(null,canvas,375,667,1,{adaptive:false});
  assert.equal(capture.sceneWidth,375);
  cost(18,112);
  expected(288,324);
  cost(18,60);
  expected(324,375);
  cost(170,110);
  expected(288,324);
  resetAdaptiveDPR(canvas,sw);
  expected(324,375);
});

test('Shader batches queue all links and preserve per-stage compiler diagnostics on failure', t => {
  const log = [];
  let made = 0;
  const gl = {
    VERTEX_SHADER:1,FRAGMENT_SHADER:2,
    createShader:stage=>({stage}), shaderSource:(shader,source)=>{shader.source=source;},
    compileShader:()=>log.push('compile'),
    createProgram:()=>({index:made++}), attachShader(){},detachShader(){},
    linkProgram:()=>log.push('link'),
    getProgramParameter:program=>{ log.push('status'); return !program.index; },
    getShaderParameter:shader=>{log.push('shaderStatus');return shader.source!=='bad';},
    getProgramInfoLog:()=> 'link failed',getShaderInfoLog:()=> 'broken fragment',
    deleteShader:()=>log.push('dropShader'),deleteProgram:()=>log.push('dropProgram'),
  };
  const errors=t.mock.method(console,'error',()=>{});
  const [first,second] = createShaderBatch(gl,[['vs','fs','ok'],['vs','bad','broken']]);
  assert.ok(first);
  assert.equal(second,null);
  assert.deepEqual(log.slice(0,7),['compile','compile','link','compile','compile','link','status']);
  assert.equal(log.filter(x=>x==='shaderStatus').length,2);
  assert.equal(log.filter(x=>x==='dropShader').length,4);
  assert.equal(errors.mock.calls.length,2);
  assert.match(errors.mock.calls[0].arguments[0],/FS compile failed \(broken\).*broken fragment.*1 \| bad/s);
  first.dispose();
  assert.equal(log.filter(x=>x==='dropProgram').length,2);
});
