/**
 * Fencefall — WebGL 2 Hardware Context, Extension Probing, HDR FBO Factory
 * & Adaptive Retina DPR Scaling (Zero-Dependency Pure ESM).
 *
 * Designed for 100% reliability across:
 * - iOS Safari / WKWebView (Apple Metal via ANGLE WebGL 2)
 * - Android Chrome / WebView (Vulkan / OpenGL ES 3.0 via ANGLE)
 * - Desktop Chromium / Firefox / Safari
 * - Headless SwiftShader & Node.js unit-test environments (returns `null` cleanly)
 */

const GL_CAPS_CACHE = new WeakMap();
const ADAPTIVE_DPR_STATE = new WeakMap();

const DEFAULT_CONTEXT_ATTRS = Object.freeze({
  alpha: false,
  antialias: false,
  depth: true,
  stencil: false,
  powerPreference: 'high-performance',
  desynchronized: true,
  preserveDrawingBuffer: false,
});

function clampNum(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function isWebGL2Context(gl) {
  return Boolean(
    gl
    && typeof gl.createProgram === 'function'
    && typeof gl.createVertexArray === 'function'
    && typeof gl.texStorage2D === 'function'
  );
}

/**
 * Tests whether a 2x2 FBO with the given internalFormat/format/type actually
 * passes `FRAMEBUFFER_COMPLETE` on this GPU driver (guards against iOS Safari /
 * SwiftShader / older mobile drivers that advertise extensions inconsistently).
 */
function testRenderableColorFormat(gl, internalFormat, format, type) {
  let tex = null;
  let fbo = null;
  const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
  const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D);
  try {
    tex = gl.createTexture();
    fbo = gl.createFramebuffer();
    if (!tex || !fbo) return false;

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 2, 2, 0, format, type, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    // Drain any GL error emitted during probing so subsequent draws stay clean.
    while (gl.getError() !== gl.NO_ERROR) { /* drain */ }
    return status === gl.FRAMEBUFFER_COMPLETE;
  } catch {
    return false;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    gl.bindTexture(gl.TEXTURE_2D, prevTex);
    if (fbo) gl.deleteFramebuffer(fbo);
    if (tex) gl.deleteTexture(tex);
  }
}

function safeGetExtension(gl, name) {
  try {
    return gl.getExtension(name) || null;
  } catch {
    return null;
  }
}

function probeGLCapabilities(gl) {
  const colorBufferFloat = safeGetExtension(gl, 'EXT_color_buffer_float');
  const colorBufferHalfFloat = safeGetExtension(gl, 'EXT_color_buffer_half_float');
  const textureFloatLinear = safeGetExtension(gl, 'OES_texture_float_linear');
  const textureHalfFloatLinear = safeGetExtension(gl, 'OES_texture_half_float_linear');
  const anisotropic =
    safeGetExtension(gl, 'EXT_texture_filter_anisotropic')
    || safeGetExtension(gl, 'WEBKIT_EXT_texture_filter_anisotropic')
    || safeGetExtension(gl, 'MOZ_EXT_texture_filter_anisotropic');
  const loseContext = safeGetExtension(gl, 'WEBGL_lose_context');

  const extensions = {
    colorBufferFloat,
    colorBufferHalfFloat,
    textureFloatLinear,
    textureHalfFloatLinear,
    anisotropic,
    loseContext,
  };

  let hdrSupported = false;
  if (colorBufferFloat || colorBufferHalfFloat) {
    hdrSupported = testRenderableColorFormat(gl, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT);
  }

  let maxAnisotropy = 1;
  if (anisotropic && Number.isFinite(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) {
    try {
      maxAnisotropy = Math.max(1, Math.min(8, Number(gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) || 1));
    } catch {
      maxAnisotropy = 1;
    }
  }

  const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
  const maxRenderbufferSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || maxTextureSize;
  const maxVertexUniformVectors = Number(gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS)) || 256;
  const maxFragmentUniformVectors = Number(gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)) || 224;
  const maxColorAttachments = Number(gl.getParameter(gl.MAX_COLOR_ATTACHMENTS)) || 4;

  let renderer = 'WebGL2';
  let vendor = 'Unknown';
  let unmaskedRenderer = '';
  const debugRendererInfo = safeGetExtension(gl, 'WEBGL_debug_renderer_info');
  try {
    renderer = String(gl.getParameter(gl.RENDERER) || 'WebGL2');
    vendor = String(gl.getParameter(gl.VENDOR) || 'Unknown');
    if (debugRendererInfo && Number.isFinite(debugRendererInfo.UNMASKED_RENDERER_WEBGL)) {
      unmaskedRenderer = String(gl.getParameter(debugRendererInfo.UNMASKED_RENDERER_WEBGL) || '');
    }
  } catch { /* ignore */ }

  const rendererProbeStr = `${unmaskedRenderer} ${renderer}`;
  const isSoftwareRenderer = /SwiftShader|llvmpipe|Software|Basic Render/i.test(rendererProbeStr);

  const caps = {
    hdrSupported,
    useHalfFloat: hdrSupported,
    colorInternalFormat: hdrSupported ? gl.RGBA16F : gl.RGBA8,
    colorFormat: gl.RGBA,
    colorType: hdrSupported ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
    floatLinear: Boolean(textureFloatLinear),
    // In WebGL 2 core spec, RGBA16F is guaranteed texture-filterable with LINEAR.
    halfFloatLinear: true,
    maxAnisotropy,
    anisotropicExt: anisotropic,
    maxTextureSize,
    maxRenderbufferSize,
    maxVertexUniformVectors,
    maxFragmentUniformVectors,
    maxColorAttachments,
    renderer,
    unmaskedRenderer,
    isSoftwareRenderer,
    vendor,
  };

  GL_CAPS_CACHE.set(gl, { caps, extensions });
  return { caps, extensions };
}

/**
 * Returns probed WebGL 2 capabilities for `gl` (probing lazily if needed).
 */
export function getGLCaps(gl) {
  if (!isWebGL2Context(gl)) return null;
  const cached = GL_CAPS_CACHE.get(gl);
  if (cached) return cached.caps;
  return probeGLCapabilities(gl).caps;
}

/**
 * Acquires a hardware-accelerated WebGL 2 rendering context with optimal mobile GPU
 * flags, HDR renderability probing, and graceful `webglcontextlost`/`restored` hooks.
 * Returns `null` cleanly if WebGL 2 is unavailable (e.g. headless Node tests or legacy browsers).
 */
export function createGLContext(canvas, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') return null;

  const attrs = { ...DEFAULT_CONTEXT_ATTRS, ...(options && typeof options === 'object' ? options : null) };
  let gl = null;
  try {
    gl = canvas.getContext('webgl2', attrs);
  } catch {
    gl = null;
  }

  // Some drivers reject `desynchronized: true` — retry once without it before giving up.
  if (!gl && attrs.desynchronized) {
    try {
      gl = canvas.getContext('webgl2', { ...attrs, desynchronized: false });
    } catch {
      gl = null;
    }
  }

  if (!isWebGL2Context(gl)) return null;

  let probed = probeGLCapabilities(gl);
  let lost = typeof gl.isContextLost === 'function' ? Boolean(gl.isContextLost()) : false;
  let disposed = false;

  const lostListeners = new Set();
  const restoredListeners = new Set();

  const handleContextLost = (event) => {
    if (event && typeof event.preventDefault === 'function') {
      event.preventDefault();
    }
    lost = true;
    for (const fn of lostListeners) {
      try { fn(event); } catch (err) { console.error('[webgl2] onContextLost error:', err); }
    }
  };

  const handleContextRestored = (event) => {
    lost = false;
    probed = probeGLCapabilities(gl);
    gl.disable(gl.DITHER);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    ctxBundle.caps = probed.caps;
    ctxBundle.extensions = probed.extensions;
    ctxBundle.useHalfFloat = probed.caps.useHalfFloat;
    for (const fn of restoredListeners) {
      try { fn(gl, probed.caps, event); } catch (err) { console.error('[webgl2] onContextRestored error:', err); }
    }
  };

  if (typeof canvas.addEventListener === 'function') {
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
  }

  // Baseline GL state for clean PBR rendering.
  gl.disable(gl.DITHER);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  // Seed 4-tier Dynamic Quality Controller with probed hardware/software GPU profile.
  getAdaptiveState(canvas, probed.caps);

  const ctxBundle = {
    gl,
    canvas,
    caps: probed.caps,
    extensions: probed.extensions,
    useHalfFloat: probed.caps.useHalfFloat,
    isLost() {
      if (disposed) return true;
      if (typeof gl.isContextLost === 'function' && gl.isContextLost()) return true;
      return lost;
    },
    onContextLost(fn) {
      if (typeof fn !== 'function') return () => {};
      lostListeners.add(fn);
      return () => { lostListeners.delete(fn); };
    },
    onContextRestored(fn) {
      if (typeof fn !== 'function') return () => {};
      restoredListeners.add(fn);
      return () => { restoredListeners.delete(fn); };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      lostListeners.clear();
      restoredListeners.clear();
      if (typeof canvas.removeEventListener === 'function') {
        canvas.removeEventListener('webglcontextlost', handleContextLost, false);
        canvas.removeEventListener('webglcontextrestored', handleContextRestored, false);
      }
      ADAPTIVE_DPR_STATE.delete(canvas);
    },
  };

  return ctxBundle;
}

function formatShaderSourceWithLines(source) {
  const lines = String(source || '').split('\n');
  return lines.map((line, idx) => `${String(idx + 1).padStart(3, ' ')} | ${line}`).join('\n');
}

function submitShader(gl, type, source) {
  if (!gl || typeof source !== 'string') return null;
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source.trimStart());
  gl.compileShader(shader);
  return shader;
}

function shaderReady(gl, shader, source, stage, label) {
  if (!shader) return false;
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return true;
  const log = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
  console.error(`[webgl2] ${stage} compile failed (${label}):\n${log}\n---\n${formatShaderSourceWithLines(source.trimStart())}`);
  return false;
}

export function compileShader(gl, type, source, label = 'shader') {
  const shader = submitShader(gl, type, source);
  if (!shader) return null;
  if (shaderReady(gl, shader, source, type === gl.VERTEX_SHADER ? 'VS' : 'FS', label)) return shader;
  gl.deleteShader(shader);
  return null;
}

function queueProgram(gl, vsSrc, fsSrc, label) {
  if (!gl) return null;
  const vs = submitShader(gl, gl.VERTEX_SHADER, vsSrc);
  if (!vs) return null;
  const fs = submitShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const program = fs && gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  return { program, vs, fs, vsSrc, fsSrc, label };
}

function finishProgram(gl, task) {
  if (!task) return null;
  const { program, vs, fs, vsSrc, fsSrc, label } = task;
  const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
  if (!linked) {
    // The link includes compilation. Only query individual shaders when a
    // failure needs the full driver log and a line-numbered source listing.
    shaderReady(gl, vs, vsSrc, 'VS', label);
    shaderReady(gl, fs, fsSrc, 'FS', label);
    const log = gl.getProgramInfoLog(program) || 'Unknown program link error';
    console.error(`[webgl2] Program link failed (${label}):\n${log}`);
  }
  gl.detachShader(program, vs);
  gl.detachShader(program, fs);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (linked) return program;
  gl.deleteProgram(program);
  return null;
}

export function compileProgram(gl, vsSrc, fsSrc, label = 'program') {
  return finishProgram(gl, queueProgram(gl, vsSrc, fsSrc, label));
}

// Submit a pipeline's programs together. Immediate shader-status queries
// serialize the browser and the GPU process on each stage of each program.
export function createShaderBatch(gl, descriptions) {
  const tasks = descriptions.map(([vs,fs,label]) => queueProgram(gl,vs,fs,label));
  return tasks.map(task => wrapProgram(gl, finishProgram(gl,task), task?.label));
}

export function createShaderProgram(gl, vsSrc, fsSrc, label = 'program') {
  return wrapProgram(gl, compileProgram(gl, vsSrc, fsSrc, label), label);
}

function wrapProgram(gl, program, label) {
  if (!program) return null;
  const uniformCache = new Map();
  const attribCache = new Map();
  let disposed = false;

  return {
    program,
    label,
    uniform(name) {
      if (disposed) return null;
      if (uniformCache.has(name)) return uniformCache.get(name);
      const loc = gl.getUniformLocation(program, name);
      uniformCache.set(name, loc);
      return loc;
    },
    attrib(name) {
      if (disposed) return -1;
      if (attribCache.has(name)) return attribCache.get(name);
      const loc = gl.getAttribLocation(program, name);
      attribCache.set(name, loc);
      return loc;
    },
    use() {
      if (!disposed) gl.useProgram(program);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      uniformCache.clear();
      attribCache.clear();
      gl.deleteProgram(program);
    },
  };
}

/**
 * Creates a single oversized fullscreen triangle VAO covering NDC [-1..1] with zero
 * diagonal overdraw seam. Binds a tiny static vec2 VBO at location 0 (`aPos`) so
 * every mobile/ANGLE/SwiftShader WebGL 2 driver executes cleanly without warnings,
 * while also remaining 100% compatible with `gl_VertexID` fullscreen shaders.
 */
export function createFullscreenVao(gl) {
  if (!gl) return null;
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  if (!vao || !vbo) {
    if (vao) gl.deleteVertexArray(vao);
    if (vbo) gl.deleteBuffer(vbo);
    return null;
  }

  const verts = new Float32Array([-1, -1, 3, -1, -1, 3]);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  let disposed = false;

  return {
    vao,
    vbo,
    vertexCount: 3,
    draw(glOverride = gl) {
      if (disposed || !glOverride) return;
      glOverride.bindVertexArray(vao);
      glOverride.drawArrays(glOverride.TRIANGLES, 0, 3);
      glOverride.bindVertexArray(null);
    },
    dispose(glOverride = gl) {
      if (disposed) return;
      disposed = true;
      const g = glOverride || gl;
      if (g) {
        g.deleteVertexArray(vao);
        g.deleteBuffer(vbo);
      }
    },
  };
}

/**
 * Helper for creating and uploading a WebGL buffer from a TypedArray.
 */
export function createBuffer(gl, data, target = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) {
  if (!gl) return null;
  const buf = gl.createBuffer();
  if (!buf) return null;
  gl.bindBuffer(target, buf);
  gl.bufferData(target, data, usage);
  gl.bindBuffer(target, null);
  return buf;
}

/**
 * Uploads an HTMLCanvasElement, OffscreenCanvas, ImageData, or TypedArray into a WebGL2 TEXTURE_2D,
 * with optional mipmap generation and anisotropic filtering.
 */
export function uploadTexture2D(gl, source, opts = {}) {
  if (!gl || !source) return null;
  const caps = getGLCaps(gl);
  const tex = gl.createTexture();
  if (!tex) return null;

  const internalFormat = opts.internalFormat ?? gl.RGBA8;
  const format = opts.format ?? gl.RGBA;
  const type = opts.type ?? gl.UNSIGNED_BYTE;
  const wrapS = opts.wrapS ?? opts.wrap ?? gl.REPEAT;
  const wrapT = opts.wrapT ?? opts.wrap ?? gl.REPEAT;
  const generateMipmaps = opts.mipmap !== false;
  const minFilter = opts.minFilter ?? (generateMipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  const magFilter = opts.magFilter ?? gl.LINEAR;
  const flipY = Boolean(opts.flipY);

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY ? 1 : 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, opts.premultiplyAlpha ? 1 : 0);

  if (ArrayBuffer.isView(source)) {
    const w = Math.max(1, Math.round(opts.width || 1));
    const h = Math.max(1, Math.round(opts.height || 1));
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, source);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, format, type, source);
  }

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);

  if (generateMipmaps) {
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  if (opts.anisotropy !== false && caps?.anisotropicExt && caps.maxAnisotropy > 1) {
    const req = Number.isFinite(opts.anisotropy) ? opts.anisotropy : 4;
    const level = clampNum(req, 1, caps.maxAnisotropy);
    gl.texParameterf(gl.TEXTURE_2D, caps.anisotropicExt.TEXTURE_MAX_ANISOTROPY_EXT, level);
  }

  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

/**
 * Creates a WebGL 2 framebuffer render target with a color texture and optional depth buffer.
 * Automatically prefers `RGBA16F` when `opts.hdr` / `opts.halfFloat` is requested and supported,
 * and seamlessly falls back to `RGBA8` if `RGBA16F` is unsupported or fails completeness.
 */
export function createRenderTarget(gl, width, height, opts = {}) {
  if (!gl) return null;
  const caps = getGLCaps(gl);
  const maxDim = Math.min(caps?.maxTextureSize || 2048, caps?.maxRenderbufferSize || 2048);

  const wantHdr = Boolean(opts.hdr || opts.halfFloat);
  const wantDepth = Boolean(opts.depth);
  const wantDepthTex = Boolean(opts.depthTexture);
  const filter = opts.filter ?? gl.LINEAR;
  const wrap = opts.wrap ?? gl.CLAMP_TO_EDGE;

  const wantAlpha = Boolean(opts.needAlpha);
  let curW = clampNum(Math.round(width || 1), 1, maxDim);
  let curH = clampNum(Math.round(height || 1), 1, maxDim);
  let useHalfFloat = Boolean(wantHdr && caps?.hdrSupported);
  // Prefer 32-bit packed HDR R11F_G11F_B10F (4 bytes/px vs 8 bytes/px RGBA16F) to cut mobile TBDR FBO bandwidth by 50%
  const canPackedHdr = Boolean(
    useHalfFloat
    && !wantAlpha
    && gl.R11F_G11F_B10F
    && gl.UNSIGNED_INT_10F_11F_11F_REV
  );
  let internalFormat = canPackedHdr ? gl.R11F_G11F_B10F : (useHalfFloat ? gl.RGBA16F : gl.RGBA8);
  let format = canPackedHdr ? gl.RGB : gl.RGBA;
  let type = canPackedHdr
    ? gl.UNSIGNED_INT_10F_11F_11F_REV
    : (useHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE);

  const fbo = gl.createFramebuffer();
  const texture = gl.createTexture();
  if (!fbo || !texture) {
    if (fbo) gl.deleteFramebuffer(fbo);
    if (texture) gl.deleteTexture(texture);
    return null;
  }

  let depthBuffer = null;
  let depthTex = null;
  let disposed = false;

  function allocate(w, h) {
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D);
    const prevRb = gl.getParameter(gl.RENDERBUFFER_BINDING);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);

    // Color attachment
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

    // Optional depth attachment
    if (wantDepthTex) {
      if (!depthTex) depthTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, depthTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    } else if (wantDepth) {
      if (!depthBuffer) depthBuffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);
    }

    let status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);

    // Stepwise HDR fallback: R11F_G11F_B10F -> RGBA16F -> RGBA8
    if (status !== gl.FRAMEBUFFER_COMPLETE && useHalfFloat && internalFormat === gl.R11F_G11F_B10F) {
      internalFormat = gl.RGBA16F;
      format = gl.RGBA;
      type = gl.HALF_FLOAT;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    }
    if (status !== gl.FRAMEBUFFER_COMPLETE && useHalfFloat) {
      useHalfFloat = false;
      internalFormat = gl.RGBA8;
      format = gl.RGBA;
      type = gl.UNSIGNED_BYTE;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    }

    // Secondary depth fallback: DEPTH_COMPONENT16 if DEPTH_COMPONENT24 failed.
    if (status !== gl.FRAMEBUFFER_COMPLETE && wantDepth && depthBuffer) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    gl.bindTexture(gl.TEXTURE_2D, prevTex);
    gl.bindRenderbuffer(gl.RENDERBUFFER, prevRb);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      console.error(`[webgl2] RenderTarget incomplete (status=0x${status.toString(16)}, ${w}x${h})`);
      return false;
    }
    return true;
  }

  if (!allocate(curW, curH)) {
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(texture);
    if (depthBuffer) gl.deleteRenderbuffer(depthBuffer);
    if (depthTex) gl.deleteTexture(depthTex);
    return null;
  }

  // Pre-allocated attachment tuples avoid per-frame GC inside TBDR invalidation calls
  const depthOnlyAttach = [gl.DEPTH_ATTACHMENT];
  const colorOnlyAttach = [gl.COLOR_ATTACHMENT0];
  const colorAndDepthAttach = [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT];

  function safeInvalidate(glOverride, attachments, restoreFbo) {
    if (disposed || !glOverride || typeof glOverride.invalidateFramebuffer !== 'function') return false;
    try {
      glOverride.bindFramebuffer(glOverride.FRAMEBUFFER, fbo);
      glOverride.invalidateFramebuffer(glOverride.FRAMEBUFFER, attachments);
      if (restoreFbo !== undefined) {
        glOverride.bindFramebuffer(glOverride.FRAMEBUFFER, restoreFbo);
      }
      return true;
    } catch {
      return false;
    }
  }

  const target = {
    fbo,
    texture,
    colorTex: texture,
    depthBuffer,
    depthTex,
    width: curW,
    height: curH,
    isHalfFloat: useHalfFloat,
    internalFormat,
    bind(glOverride = gl) {
      if (disposed || !glOverride) return;
      glOverride.bindFramebuffer(glOverride.FRAMEBUFFER, fbo);
      glOverride.viewport(0, 0, target.width, target.height);
    },
    invalidateDepth(glOverride = gl, restoreFbo = undefined) {
      if (!depthBuffer && !depthTex) return false;
      return safeInvalidate(glOverride, depthOnlyAttach, restoreFbo);
    },
    invalidateColor(glOverride = gl, restoreFbo = undefined) {
      return safeInvalidate(glOverride, colorOnlyAttach, restoreFbo);
    },
    invalidateDepthStencil(glOverride = gl, restoreFbo = undefined) {
      if (!depthBuffer && !depthTex) return false;
      return safeInvalidate(glOverride, depthOnlyAttach, restoreFbo);
    },
    invalidateAll(glOverride = gl, restoreFbo = undefined) {
      const att = (depthBuffer || depthTex) ? colorAndDepthAttach : colorOnlyAttach;
      return safeInvalidate(glOverride, att, restoreFbo);
    },
    resize(newW, newH) {
      if (disposed) return false;
      const nw = clampNum(Math.round(newW || 1), 1, maxDim);
      const nh = clampNum(Math.round(newH || 1), 1, maxDim);
      if (nw === target.width && nh === target.height) return false;
      curW = nw;
      curH = nh;
      const ok = allocate(nw, nh);
      if (ok) {
        target.width = curW;
        target.height = curH;
        target.isHalfFloat = useHalfFloat;
        target.internalFormat = internalFormat;
        target.depthBuffer = depthBuffer;
        target.depthTex = depthTex;
      }
      return ok;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
      if (depthBuffer) gl.deleteRenderbuffer(depthBuffer);
      if (depthTex) gl.deleteTexture(depthTex);
    },
  };

  return target;
}

const DEFAULT_FBO_DEPTH_CACHE = new WeakMap();

/**
 * Mobile TBDR optimization: safely invalidates transient DEPTH (and optional STENCIL)
 * attachments on the default WebGL 2 framebuffer (null) after final composite so
 * tile-based GPUs (Apple Metal, Adreno, Mali) skip unnecessary DRAM depth/stencil stores.
 * Uses WebGL 2 default-framebuffer attachment enums (gl.DEPTH, gl.STENCIL).
 */
export function invalidateDefaultFramebuffer(gl, includeStencil = false) {
  if (!gl || typeof gl.invalidateFramebuffer !== 'function' || !gl.DEPTH) return false;
  let cached = DEFAULT_FBO_DEPTH_CACHE.get(gl);
  if (!cached) {
    cached = {
      depth: [gl.DEPTH],
      depthStencil: gl.STENCIL ? [gl.DEPTH, gl.STENCIL] : [gl.DEPTH],
    };
    DEFAULT_FBO_DEPTH_CACHE.set(gl, cached);
  }
  try {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, includeStencil ? cached.depthStencil : cached.depth);
    return true;
  } catch {
    return false;
  }
}

// =========================================================================
// 4-TIER DYNAMIC QUALITY CONTROLLER & ADAPTIVE RETINA DPR SCALING
// (Ultra / High / Balanced / Lite — crisp Retina on fast GPUs, cool & locked
// 60fps on mid-range mobile & SwiftShader software rasterizers)
// =========================================================================

const TIER_ORDER = Object.freeze(['lite', 'balanced', 'high', 'ultra']);

export const QUALITY_TIERS = Object.freeze({
  ultra: Object.freeze({
    tier: 'ultra',
    dprCap: 2.25,
    maxLights: 36,
    bloomPasses: 4,
    particleScale: 1.15,
    texSize: 1024,
  }),
  high: Object.freeze({
    tier: 'high',
    dprCap: 2.0,
    maxLights: 32,
    bloomPasses: 3,
    particleScale: 1.0,
    texSize: 1024,
  }),
  balanced: Object.freeze({
    tier: 'balanced',
    dprCap: 1.35,
    maxLights: 18,
    bloomPasses: 2,
    particleScale: 0.65,
    texSize: 512,
  }),
  lite: Object.freeze({
    tier: 'lite',
    dprCap: 1.0,
    maxLights: 10,
    bloomPasses: 1,
    particleScale: 0.4,
    texSize: 512,
  }),
});

function resolveCapsArg(capsOrGl) {
  if (!capsOrGl) return null;
  if (isWebGL2Context(capsOrGl)) return getGLCaps(capsOrGl);
  return typeof capsOrGl === 'object' ? capsOrGl : null;
}

function getAdaptiveState(canvas, capsOrGl = null) {
  const caps = resolveCapsArg(capsOrGl);
  let st = canvas ? ADAPTIVE_DPR_STATE.get(canvas) : null;
  if (!st) {
    const isSoftware = Boolean(caps?.isSoftwareRenderer);
    const lowMaxTex = Boolean(caps && Number.isFinite(caps.maxTextureSize) && caps.maxTextureSize < 1024);
    const initialTierIndex = isSoftware ? 1 : (lowMaxTex ? 1 : 2); // software -> balanced, hardware -> high
    st = {
      scale: 1.0,
      emaFrameMs: isSoftware ? 18.0 : 15.5,
      framesSinceAdjust: 0,
      framesSinceTierAdjust: 0,
      sampleCount: 0,
      pressure:false,slow:0,recover:0,
      tierIndex: initialTierIndex,
      maxTierIndex: isSoftware ? 1 : 3,
      isSoftware,
      lowMaxTex,
      lockedTier: null,
    };
    if (canvas) ADAPTIVE_DPR_STATE.set(canvas, st);
  } else if (caps) {
    const isSoftware = Boolean(caps.isSoftwareRenderer);
    const lowMaxTex = Boolean(Number.isFinite(caps.maxTextureSize) && caps.maxTextureSize < 1024);
    if (isSoftware && !st.isSoftware) {
      st.isSoftware = true;
      st.maxTierIndex = 1;
      if (st.tierIndex > 1) st.tierIndex = 1;
    }
    if (lowMaxTex) st.lowMaxTex = true;
  }
  return st;
}

function materializeQuality(st, capsOverride = null) {
  const isSoftware = Boolean(capsOverride?.isSoftwareRenderer || st.isSoftware);
  const lowMaxTex = Boolean(
    st.lowMaxTex
    || (capsOverride && Number.isFinite(capsOverride.maxTextureSize) && capsOverride.maxTextureSize < 1024)
  );
  const maxIdx = isSoftware ? 1 : 3;
  const idx = st.lockedTier != null
    ? clampNum(st.lockedTier, 0, 3)
    : clampNum(st.tierIndex, 0, maxIdx);
  const tierName = TIER_ORDER[idx] || 'high';
  const base = QUALITY_TIERS[tierName] || QUALITY_TIERS.high;

  return {
    tier: base.tier,
    dprCap: isSoftware ? Math.min(base.dprCap, 1.0) : base.dprCap,
    maxLights: base.maxLights,
    bloomPasses: base.bloomPasses,
    particleScale: base.particleScale,
    texSize: (isSoftware || lowMaxTex) ? 512 : base.texSize,
    isSoftware,
    emaFrameMs: Number(st.emaFrameMs.toFixed(2)),
    scale: st.scale,
  };
}

/**
 * Returns the active 4-Tier Dynamic Quality profile for `canvas`:
 * `{ tier: 'ultra'|'high'|'balanced'|'lite', dprCap, maxLights, bloomPasses, particleScale, texSize }`.
 *
 * - Hardware GPU starts at `'high'` (`dprCap: 2.0, maxLights: 32, bloomPasses: 3, particleScale: 1.0, texSize: 1024`),
 *   promotes to `'ultra'` (`dprCap: 2.25, bloomPasses: 4`) when sustained EMA `< 11ms`,
 *   and steps down smoothly to `'balanced'` / `'lite'` when EMA `> 20ms`.
 * - Software GPU (`caps.isSoftwareRenderer`) starts cleanly at `'balanced'` with
 *   `dprCap: 1.0, texSize: 512, maxLights: 18, bloomPasses: 2` and can drop to `'lite'` if needed.
 */
export function getDynamicQuality(canvas, capsOrGl = null) {
  const caps = resolveCapsArg(capsOrGl);
  const st = getAdaptiveState(canvas, caps);
  return materializeQuality(st, caps);
}

/**
 * Optionally locks (or clears lock with `null`) the dynamic quality tier on `canvas`.
 */
export function setQualityTier(canvas, tierName, capsOrGl = null) {
  if (!canvas) return getDynamicQuality(null, capsOrGl);
  const st = getAdaptiveState(canvas, capsOrGl);
  if (tierName == null) {
    st.lockedTier = null;
  } else {
    const idx = TIER_ORDER.indexOf(String(tierName).toLowerCase());
    if (idx >= 0) {
      st.lockedTier = idx;
      st.tierIndex = idx;
      st.scale = 1.0;
      st.framesSinceTierAdjust = 0;
    }
  }
  return materializeQuality(st, resolveCapsArg(capsOrGl));
}

/**
 * Feeds frame render duration (ms) into the canvas's 4-Tier Dynamic Quality &
 * adaptive DPR controller.
 * - Demotes quality tier (`ultra -> high -> balanced -> lite`) smoothly if EMA > 20ms.
 * - Promotes quality tier (`lite -> balanced -> high` if EMA < 13.5ms, `high -> ultra` if EMA < 11ms).
 * - Preserves backward-compatible return value (`st.scale`).
 */
export function recordFrameTime(canvas, frameMs, capsOrGl = null) {
  if (!canvas || !Number.isFinite(frameMs) || frameMs <= 0) return 1.0;
  // Ignore tab-backgrounding or debugger pause spikes (> 1200ms), while still downscaling genuinely slow GPUs.
  const st = getAdaptiveState(canvas, capsOrGl);
  if (frameMs > 1200) return st.scale;

  st.sampleCount += 1;
  st.framesSinceAdjust += 1;
  st.framesSinceTierAdjust += 1;
  const alpha = st.sampleCount < 10 ? 0.25 : 0.08;
  st.emaFrameMs += (frameMs - st.emaFrameMs) * alpha;

  // A software renderer keeps its upsampled output independent of the
  // actor buffer. Reserve further reductions for sustained overload; a
  // single large wave, chapter upload or pause should not blur the game.
  if (st.isSoftware) {
    if (!st.pressure) {
      st.slow=st.emaFrameMs>102 ? (st.slow||0)+1 : 0;
      if (st.slow>=40) { st.pressure=true; st.slow=0; }
    } else {
      st.recover=st.emaFrameMs<52 ? (st.recover||0)+1 : 0;
      if (st.recover>=120) { st.pressure=false; st.recover=0; }
    }
  }

  // 1. 4-Tier Dynamic Quality Controller with asymmetric hysteresis (fast rescue, steady promotion)
  if (st.lockedTier == null) {
    const rescue = st.isSoftware && st.emaFrameMs > 35 && st.framesSinceTierAdjust >= 7;
    if ((rescue || st.framesSinceTierAdjust >= 36) && st.emaFrameMs > 20.0 && st.tierIndex > 0) {
      st.tierIndex -= 1;
      st.scale = rescue ? .90 : 1.0;
      st.framesSinceTierAdjust = 0;
      st.framesSinceAdjust = 0;
    } else if (st.framesSinceTierAdjust >= 84 && st.tierIndex < st.maxTierIndex) {
      const promoteThresh = st.tierIndex >= 2 ? 11.0 : 13.5;
      if (st.emaFrameMs < promoteThresh) {
        st.tierIndex += 1;
        st.scale = 1.0;
        st.framesSinceTierAdjust = 0;
        st.framesSinceAdjust = 0;
      }
    }
  }

  // 2. Fine-grained sub-tier DPR safety cushion at the floor ('lite' still exceeding 22ms)
  if (st.framesSinceAdjust >= 36) {
    const floor = st.isSoftware ? .82 : .72;
    if (st.emaFrameMs > (st.isSoftware ? 58 : 22) && st.tierIndex === 0 && st.scale > floor) {
      st.scale = Math.max(floor, +(st.scale - 0.10).toFixed(3));
      st.framesSinceAdjust = 0;
    } else if (st.emaFrameMs < (st.isSoftware ? 37 : 13.5) && st.scale < 1.0
        && (!st.isSoftware || st.framesSinceAdjust>=120)) {
      st.scale = Math.min(1.0, +(st.scale + 0.08).toFixed(3));
      st.framesSinceAdjust = 0;
    }
  }
  return st.scale;
}

/**
 * Resets adaptive DPR scale and quality tier for `canvas` back to its clean initial profile.
 */
export function resetAdaptiveDPR(canvas, capsOrGl = null) {
  if (!canvas) return;
  const caps = resolveCapsArg(capsOrGl);
  const prev = ADAPTIVE_DPR_STATE.get(canvas);
  const isSoftware = Boolean(caps ? caps.isSoftwareRenderer : prev?.isSoftware);
  const lowMaxTex = Boolean(caps ? (Number.isFinite(caps.maxTextureSize) && caps.maxTextureSize < 1024) : prev?.lowMaxTex);
  ADAPTIVE_DPR_STATE.set(canvas, {
    scale: 1.0,
    emaFrameMs: isSoftware ? 18.0 : 15.5,
    framesSinceAdjust: 0,
    framesSinceTierAdjust: 0,
    sampleCount: 0,
    pressure:false,slow:0,recover:0,
    tierIndex: isSoftware ? 1 : (lowMaxTex ? 1 : 2),
    maxTierIndex: isSoftware ? 1 : 3,
    isSoftware,
    lowMaxTex,
    lockedTier: null,
  });
}

/**
 * Resizes the WebGL 2 canvas backing store using the active 4-Tier Dynamic Quality
 * `dprCap` (up to `2.25x` Ultra / `2.0x` High / `1.35x` Balanced / `1.0x` Lite & Software),
 * automatically capping software rasterizers (SwiftShader/llvmpipe) to `1.0` DPR to prevent
 * GPU watchdog context loss.
 *
 * Only mutates `canvas.width`/`canvas.height` when dimensions actually change
 * (preserving GPU swapchain without spurious backbuffer clears).
 */
export function resizeCanvasAdaptive(gl, canvas, cssW, cssH, dprCap = 2.5, opts = {}) {
  if (!canvas) {
    const fallbackQ = getDynamicQuality(null, gl);
    return {
      width: 1,
      height: 1,
      sceneWidth:1,sceneHeight:1,rescue:false,
      cssWidth: 1,
      cssHeight: 1,
      dpr: 1,
      nativeDpr: 1,
      scale: 1,
      resized: false,
      emaFrameMs: 16,
      tier: fallbackQ.tier,
      quality: fallbackQ,
    };
  }

  const caps = gl ? getGLCaps(gl) : null;
  if (opts && Number.isFinite(opts.frameMs)) {
    recordFrameTime(canvas, opts.frameMs, caps);
  }

  const adaptiveEnabled = opts?.adaptive !== false;
  const quality = getDynamicQuality(canvas, caps);
  const rawCap = Number.isFinite(dprCap) && dprCap > 0 ? dprCap : 2.5;
  const tierCap = adaptiveEnabled ? Math.min(rawCap, quality.dprCap) : rawCap;
  const cap = caps?.isSoftwareRenderer ? Math.min(tierCap, 1.0) : tierCap;

  const rawDpr = typeof globalThis.window !== 'undefined' && Number.isFinite(globalThis.window.devicePixelRatio)
    ? globalThis.window.devicePixelRatio
    : (Number.isFinite(globalThis.devicePixelRatio) ? globalThis.devicePixelRatio : 1);
  const nativeDpr = Math.min(Math.max(1, rawDpr), cap);

  const st = getAdaptiveState(canvas, caps);
  const scale = adaptiveEnabled ? st.scale : 1.0;
  const minDpr = nativeDpr > 1.25 ? Math.max(1.0, nativeDpr * 0.65) : 0.72;
  let dpr = clampNum(nativeDpr * scale, minDpr, nativeDpr);

  const safeCssW = Math.max(1, Number.isFinite(cssW) && cssW > 0 ? cssW : (canvas.clientWidth || 360));
  const safeCssH = Math.max(1, Number.isFinite(cssH) && cssH > 0 ? cssH : (canvas.clientHeight || 640));

  const maxDim = Math.min(caps?.maxRenderbufferSize || 4096, caps?.maxTextureSize || 4096);

  // A fixed DPR floor scales quadratically with a large desktop window. On
  // software GL budget scene and presentation pixels independently. The
  // upsampling pass also applies the active lens, avoiding a second soft
  // browser resize on small screens. HUD and explicit captures opt out.
  const soft=quality.isSoftware && adaptiveEnabled;
  const rescue=soft && !!st.pressure;
  if (soft) {
    const area = safeCssW * safeCssH;
    const maxPixels = rescue ? 324 * 576 : 378 * 672;
    const fit = Math.min(1, Math.sqrt(maxPixels / area));
    dpr = Math.min(nativeDpr, fit);
  }

  const targetW = clampNum(Math.round(safeCssW * dpr), 1, maxDim);
  const targetH = clampNum(Math.round(safeCssH * dpr), 1, maxDim);

  // Software starts at a stable 324-pixel portrait width. On a busy
  // battlefield reduce only the scene first, retaining the full composite
  // for lens interpolation. A second cut requires a long >100 ms run.
  const trimmed=soft && (rescue || (st.sampleCount>90 && st.scale<.90));
  const scenePixels=trimmed ? 288*512 : 324*576;
  const ratio=soft ? Math.min(1,Math.sqrt(scenePixels/(targetW*targetH))) : 1;
  const sceneWidth=Math.max(1,Math.round(targetW*ratio));
  const sceneHeight=Math.max(1,Math.round(targetH*ratio));
  let resized = false;
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
    resized = true;
  }

  if (gl && typeof gl.viewport === 'function') {
    gl.viewport(0, 0, targetW, targetH);
  }

  return {
    width: targetW,
    height: targetH,
    sceneWidth,sceneHeight,rescue,
    cssWidth: safeCssW,
    cssHeight: safeCssH,
    dpr,
    nativeDpr,
    scale,
    resized,
    emaFrameMs: st.emaFrameMs,
    tier: quality.tier,
    quality,
  };
}

