import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA_3D } from '../src/render/camera3d.js';
import { buildBattleCamera3D } from '../src/render/gl/math3d.js';
import { createActors3D } from '../src/render/gl/actors3d.js';

// Exercise the real pipeline and stream reservation. Only GL calls are
// replaced. The browser suite separately compiles and executes its shaders.
function drawRecorder() {
  const indexed = [];
  const gl = {
    drawingBufferHeight:640,
    getProgramParameter:()=>true,
    getUniformLocation:(_,name)=>name,
    drawElementsInstanced:(_mode,_size,_format,_offset,count)=>indexed.push(count),
  };
  for (const creator of ['Program','Shader','Buffer','VertexArray','Texture']) {
    gl['create'+creator]=()=>({});
    gl['delete'+creator]=()=>{};
  }
  for (const method of [
    'useProgram','shaderSource','compileShader','attachShader','linkProgram','detachShader',
    'bindBuffer','bufferData','bufferSubData','bindVertexArray','enableVertexAttribArray',
    'vertexAttribPointer','vertexAttribDivisor','drawArraysInstanced','activeTexture','bindTexture',
    'texImage2D','texParameteri','generateMipmap','pixelStorei','enable','disable','depthMask','depthFunc',
    'cullFace','blendEquation','blendFunc','uniformMatrix4fv','uniform3fv','uniform3f','uniform1i','uniform1f',
  ]) gl[method]=()=>{};
  return { gl, indexed };
}

test('Air hardware never replays the previous enemy mesh submission', () => {
  const {gl,indexed}=drawRecorder();
  const renderer=createActors3D(gl,{},CAMERA_3D);
  const cam=buildBattleCamera3D(CAMERA_3D,360/640);
  const state={stageNumber:1,enemies:[{id:'pilot',kind:'crow',layer:'air',x:182,y:250}]};
  renderer.renderEnemies(cam,state,0,null);
  assert.equal(indexed.length,1);
  assert.equal(renderer.renderAerialHardware(cam,state,0,null),0);
  assert.equal(indexed.length,1);
  state.enemies=[];
  renderer.renderEnemies(cam,state,.01,null);
  renderer.renderAerialHardware(cam,state,.01,null);
  assert.equal(indexed.length,1);
  renderer.dispose();
});

test('A full 438-unit queue grows once and reuses the same bounded stream on replay', () => {
  const {gl,indexed}=drawRecorder();
  const renderer=createActors3D(gl,{},CAMERA_3D);
  const cam=buildBattleCamera3D(CAMERA_3D,360/640);
  const state={stageNumber:1,enemies:Array.from({length:438},(_,i)=>({
    id:'unit-'+i,kind:'heavy',x:22+i%10*34,y:50+Math.floor(i/10)*9,
  }))};
  renderer.renderEnemies(cam,state,0,null);
  const first=renderer.getRigStats();
  assert.equal(first.actors,438);
  assert.equal(first.dropped,0);
  assert.ok(first.parts[0]>5200);
  assert.deepEqual(indexed,[first.parts[0]]);
  renderer.renderEnemies(cam,state,.02,null);
  assert.deepEqual(renderer.getRigStats(),first);
  assert.ok(first.streamBytes<2*1024*1024);
  renderer.dispose();
});

test('The first creature never waits for a program link or a uniform lookup queued behind the street',()=>{
  for(const spawn of [false,true]) {
    const {gl}=drawRecorder();
    let programs=0,freed=0;
    gl.createProgram=()=>({number:++programs});
    gl.deleteProgram=()=>{freed++;};
    const locations=[];
    gl.getUniformLocation=(program,name)=>{locations.push([program.number,name]);return name;};
    const actors=createActors3D(gl,{},CAMERA_3D);
    const loaded=programs;
    assert.equal(loaded,3);
    assert.equal(actors.getRigStats(),null);
    const cam=buildBattleCamera3D(CAMERA_3D,360/640);
    const state={stageNumber:1,enemies:[]};
    actors.renderEnemies(cam,state,0,null);
    if(spawn) {
      const already=locations.filter(([n])=>n===3).length;
      state.enemies.push({id:'first',kind:'walker',layer:'ground',x:139,y:130});
      actors.renderEnemies(cam,state,.1,null);
      assert.ok(already>0);
      assert.equal(locations.filter(([n])=>n===3).length,already);
      assert.equal(programs,loaded);
    }
    actors.dispose();actors.dispose();
    assert.equal(freed,loaded);
  }
});
