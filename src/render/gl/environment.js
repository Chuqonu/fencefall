// Retain the opaque city and street on software rasterizers. Copying depth as
// well as HDR radiance keeps the gantry, cars and curbs genuine occluders.
// Actors, moving lights, the cracked rampart and all effects remain live.
import { createBuffer, createRenderTarget, createShaderProgram } from './context.js';

const LIGHT_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec4 posRad;
layout(location=2) in vec4 colInt;
uniform mat4 vp;
out vec2 uv;
out vec3 radiance;
out vec2 ground;
void main() {
  uv = corner;
  float r = posRad.w;
  float fade = clamp(1.0 - posRad.y / max(1.0,r),0.0,1.0);
  ground = posRad.xz + corner * vec2(r * .50,r * .84);
  radiance = colInt.rgb * min(2.0,colInt.a) * fade * fade;
  gl_Position = vp * vec4(ground.x, .20, ground.y, 1.);
}`;

const LIGHT_FS = `#version 300 es
precision highp float;
in vec2 uv;
in vec3 radiance;
in vec2 ground;
out vec4 light;
void main() {
  float q = max(0.,1.-dot(uv,uv));
  float edge = 1.0-smoothstep(158.,180.,abs(ground.x));
  float streak = max(0., 1.-abs(uv.x)*8.);
  light = vec4(radiance * q*q*q * edge * (.047+.070*streak*streak), 0.);
}`;

export function createEnvironmentCache(gl) {
  const program = createShaderProgram(gl, LIGHT_VS, LIGHT_FS, 'world:light-pools');
  if (!program) return null;
  const vao = gl.createVertexArray();
  const data = new Float32Array(8 * 8);
  gl.bindVertexArray(vao);
  const corners = createBuffer(gl, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.ARRAY_BUFFER, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const vbo = createBuffer(gl, data, gl.ARRAY_BUFFER, gl.STREAM_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  for (let i = 1; i <= 2; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, (i-1)*16);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.bindVertexArray(null);

  let frame = null;
  let key = null;
  let hits = 0;
  let misses = 0;

  function copy(src, dest, target) {
    const {width, height} = target;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dest.fbo);
    gl.blitFramebuffer(0,0,width,height,0,0,width,height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
  }

  function render(target, sceneKey, draw) {
    if (!frame || target.width !== frame.width || target.height !== frame.height) {
      frame?.dispose();
      frame = createRenderTarget(gl, target.width, target.height, {hdr:target.isHalfFloat, depth:true});
      key = null;
    }
    if (!frame || target.internalFormat !== frame.internalFormat) return draw();
    if (key !== sceneKey) {
      misses++;
      const draws = draw();
      copy(target, frame, target);
      key = sceneKey;
      return draws;
    }
    hits++;
    copy(frame, target, target);
    return 0;
  }

  // Local point lights only. The steady streetlamps are already in the cached
  // HDR pass. A pool takes four vertices and never covers the whole viewport.
  function lightPools(cam, lights) {
    let n = 0;
    for (let i = 0; i < lights.movingCount && n < 8; i++) {
      const p = i * 4;
      if (lights.posRad[p+2] > 80 || lights.colInt[p+3] < .25) continue;
      for (let j = 0; j < 4; j++) {
        data[n*8+j] = lights.posRad[p+j];
        data[n*8+4+j] = lights.colInt[p+j];
      }
      n++;
    }
    if (!n) return 0;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE,gl.ONE);
    program.use();
    gl.uniformMatrix4fv(program.uniform('vp'), false, cam.viewProj);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n*8);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    return 1;
  }

  function dispose() {
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(corners);
    gl.deleteBuffer(vbo);
    frame?.dispose();
    program.dispose();
  }

  return { render, lightPools, dispose, stats: () => ({hits,misses}) };
}
