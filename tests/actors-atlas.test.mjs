import test from 'node:test';
import assert from 'node:assert/strict';
import { heroMuzzleOffset } from '../src/render/defenders.js';
import { heroAssemblyPose, computeHero3DAnchors } from '../src/render/gl/actors3d.js';
import { buildBattleCamera3D } from '../src/render/gl/math3d.js';
import { CAMERA_3D } from '../src/render/camera3d.js';
import { ActorAtlasCache, rgbaMipBytes } from '../src/render/gl/textures-pbr.js';

test('The fixed plinth keeps the live muzzle on the assembly tip through aim, kick and reload', () => {
  const straight = heroMuzzleOffset();
  const reach = straight.pivotY - straight.y;
  for (const aspect of [.48, .5625, .81]) {
    const cam = buildBattleCamera3D(CAMERA_3D, aspect);
    const anchor = new Float64Array(3);
    const muzzle = new Float64Array(3);
    for (let i = 0; i <= 50; i++) for (const reload of [0, .25, .5, .93, 1]) {
      const angle = -Math.PI * (.06 + .88 * i / 50);
      const geom = computeHero3DAnchors(anchor, muzzle, {}, cam, angle, i / 50, reload);
      const pose = heroAssemblyPose(angle, geom.muz);
      const right = pose.right - Math.sin(pose.rotation) * reach;
      const up = pose.up + Math.cos(pose.rotation) * reach;
      const scale = geom.heroScale * geom.pxToWorld;
      for (let k = 0; k < 3; k++) {
        const tip = anchor[k] + (cam.right[k] * right + cam.up[k] * up) * scale;
        assert.ok(Math.abs(tip - muzzle[k]) < 1e-8);
      }
    }
  }
});

test('RGBA8 budget includes non-power-of-two, rectangular and single-texel mip tails', () => {
  assert.equal(rgbaMipBytes(1, 1), 4);
  assert.equal(rgbaMipBytes(2, 3, 3), 84);
  assert.equal(rgbaMipBytes(6, 2, 2), (12+3+1)*8);
  assert.equal(rgbaMipBytes(256, 256, 3), 1048572);
  for (const bad of [0, -.1, -4, 1.2, NaN, Infinity, '128']) assert.equal(rgbaMipBytes(bad, 2), 0);
});

test('Atlas defers byte-budget eviction through grouped draws and deletes exactly three textures per entry', () => {
  const deleted = [];
  const fakeGL = { getExtension: () => null, getParameter: () => 0, deleteTexture: tex => deleted.push(tex) };
  const cache = new ActorAtlasCache(fakeGL, { maxBytes: 2 * rgbaMipBytes(16, 16, 3) });
  const sprite = (id, size = 16) => cache._store(id, {
    width:size, height:size, albedoTex:id+'a', normalTex:id+'n', emissiveTex:id+'e'
  });
  const a = sprite('a');
  sprite('b');
  cache.beginFrame();
  assert.equal(cache._touch('a'), a);
  sprite('c');
  assert.equal(cache.size, 3);
  assert.equal(deleted.length, 0);
  cache.endFrame();
  assert.deepEqual(deleted, ['ba','bn','be']);
  assert.equal(cache.stats().bytes, cache.stats().maxBytes);
  sprite('d', 24);
  assert.equal(cache.size, 1);
  assert.equal(cache.stats().evictions, 3);
  cache.clear();
  assert.equal(cache.stats().bytes, 0);
  cache.dispose();
  cache.dispose();
  assert.equal(new Set(deleted).size, 12);
  assert.equal(deleted.length, 12);
});

test('Software atlas economizes small props while the hero, full-size vehicles and explicit sizes keep their detail', () => {
  const fakeGL = name => ({
    createProgram(){},createVertexArray(){},texStorage2D(){},getExtension(){return null;},
    RENDERER:1,getParameter:k=>k===1?name:0,
  });
  const soft = new ActorAtlasCache(fakeGL('ANGLE SwiftShader'));
  const full = new ActorAtlasCache(fakeGL('Hardware'));
  const forced = new ActorAtlasCache(fakeGL('llvmpipe'),{assetSizePx:256});
  for (const cache of [full,forced]) {
    assert.equal(cache.assetSizePx,256);
    assert.equal(cache.droneSizePx,256);
    assert.equal(cache.mineSizePx,256);
    assert.equal(cache.propSizePx,256);
  }
  assert.equal(soft.assetSizePx,256);
  assert.equal(soft.heroSizePx,256);
  assert.equal(full.heroSizePx,384);
  assert.equal(soft.droneSizePx,128);
  assert.equal(soft.mineSizePx,96);
  assert.equal(soft.propSizePx,128);
  for (const cache of [soft,full,forced]) cache.dispose();
});
