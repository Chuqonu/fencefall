import test from 'node:test';
import assert from 'node:assert/strict';
import { createBiomePBRCache, rgbaMipBytes } from '../src/render/gl/textures-pbr.js';
import { beginMaterialJob } from '../src/render/gl/material-jobs.js';
import { PREVIEW_SIZE } from '../src/render/gl/material-preview.js';

function fakePlatform(t) {
  const jobs = [];
  const frames = new Set();
  const textures = new Set();
  const gl = {
    createTexture() { const tex = {}; textures.add(tex); return tex; },
    deleteTexture(tex) { assert.ok(textures.delete(tex), 'texture released exactly once'); },
    bindTexture() {}, pixelStorei() {}, texParameteri() {}, generateMipmap() {},
    texImage2D(...args) { assert.equal(args.at(-1).length, 4 * args[3] * args[4]); },
  };
  const previous = {};
  for (const key of ['Worker','requestAnimationFrame','cancelAnimationFrame']) {
    previous[key] = Object.getOwnPropertyDescriptor(globalThis,key);
  }
  t.after(() => {
    for (const [key,desc] of Object.entries(previous)) {
      if (desc) Object.defineProperty(globalThis,key,desc);
      else delete globalThis[key];
    }
  });
  globalThis.requestAnimationFrame = cb => { frames.add(cb); return cb; };
  globalThis.cancelAnimationFrame = cb => frames.delete(cb);
  globalThis.Worker = class {
    constructor(url) {
      assert.ok(url.startsWith('blob:'));
      jobs.push(this);
    }
    postMessage({size,rig}) {
      this.size = size;
      this.biome = rig.biome;
    }
    emit(name) {
      const img = new Uint8Array(4 * this.size * this.size);
      const pixels = { albedo:img, normalData:img, roughData:img, emissive:img, crackData:img };
      this.onmessage({target:this,data:{name,pixels}});
    }
    finish() { for (const name of ['road','rampart','facade']) this.emit(name); }
    terminate() { assert.ok(!this.stopped); this.stopped = true; }
  };
  return {jobs,frames,textures,gl};
}

test('A chapter replaces its preview atomically and only requests one static repaint', t => {
  const {jobs,gl,textures} = fakePlatform(t);
  const cache = createBiomePBRCache(gl,4,{ progressive:true,texSize:512 });
  const entry = cache.get('eclipse');
  assert.equal(cache.get('eclipse'),entry);
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].biome,'eclipse');
  assert.equal(textures.size,11);
  assert.equal(entry.road.size,PREVIEW_SIZE);
  jobs[0].emit('road');
  jobs[0].emit('rampart');
  assert.equal(textures.size,18);
  assert.equal(cache.needsRedraw(),false);
  assert.equal(entry.rampart.size,PREVIEW_SIZE);
  jobs[0].emit('facade');
  assert.ok(jobs[0].stopped);
  assert.equal(textures.size,11);
  assert.equal(cache.needsRedraw(),true);
  assert.equal(entry.road.size,512);
  assert.equal(entry.rampart.size,512);
  assert.equal(entry.facade.size,512);
  cache.beginFrame();
  assert.equal(cache.needsRedraw(),false);
  assert.equal(cache.stats().bytes,rgbaMipBytes(512,512,11));
  cache.dispose();
  assert.equal(textures.size,0);
});

test('Interrupted bakes never publish stale data after pause, restore or chapter change', t => {
  const {jobs,gl,textures} = fakePlatform(t);
  const cache = createBiomePBRCache(gl,4,{ progressive:true,texSize:512 });
  cache.get('tide');
  jobs[0].emit('road');
  const delayed = jobs[0].onmessage;
  cache.suspend();
  assert.equal(textures.size,11);
  assert.ok(cache.needsRedraw());
  cache.get('tide');
  assert.equal(jobs.length,2);
  delayed({target:jobs[0],data:{name:'facade',pixels:{}}});
  assert.equal(cache.stats().revision,0);
  jobs[1].emit('road');
  cache.get('convoy');
  assert.equal(jobs.length,3);
  assert.equal(textures.size,11);
  assert.equal(cache.stats().count,1);
  jobs[2].finish();
  assert.equal(cache.stats().revision,1);
  assert.equal(cache.stats().biome,'convoy');
  assert.ok(jobs.every(job=>job.stopped));
  cache.clear();
  cache.dispose();
  assert.equal(textures.size,0);
  assert.equal(cache.get('tide'),null);
});

test('Material LRU reserves the incoming mip chain before a chapter swap', t => {
  const {jobs,gl,textures} = fakePlatform(t);
  const cache = createBiomePBRCache(gl,4,{ progressive:true,texSize:512,maxBytes:32*1024*1024 });
  for (const biome of ['convoy','tide','relay','siege','molten','eclipse']) {
    cache.get(biome);
    jobs.at(-1).finish();
    const s = cache.stats();
    assert.ok(s.peakBytes <= s.maxBytes);
    assert.ok(s.count<=2);
  }
  assert.equal(cache.stats().evictions,4);
  const recent = cache.get('molten');
  assert.equal(recent.preview,false);
  assert.equal(jobs.length,6);
  cache.dispose();
  assert.equal(textures.size,0);
});

test('Worker failure activates cooperative slices and cancellation releases pending work', t => {
  const {jobs,frames} = fakePlatform(t);
  const layers = function* () {
    for (const name of ['road','rampart','facade']) yield {name};
  };
  const accepted = [], status = [];
  const stop = beginMaterialJob({
    rig:{biome:'tide'},size:512,source:()=>'',layers,
    accept:layer=>accepted.push(layer.name), status:(...args)=>status.push(args),
  });
  jobs[0].onerror({preventDefault(){},message:'synthetic restriction'});
  assert.ok(jobs[0].stopped);
  assert.deepEqual(status,[['worker',''],['slices','synthetic restriction']]);
  const [cb]=frames;
  frames.delete(cb);
  cb();
  assert.deepEqual(accepted,['road']);
  assert.equal(frames.size,1);
  stop();
  stop();
  assert.equal(frames.size,0);
});
