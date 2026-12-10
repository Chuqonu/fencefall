import test from 'node:test';
import assert from 'node:assert/strict';
import {createController} from '../src/boot.js';
import {createDefaultProfile} from '../src/state.js';
import {validateProfile} from '../src/storage.js';
import {getElementLinearRgb, isColorblindMode, setColorblindMode} from '../src/render/gl/palette-cvd.js';
import {projectileColors} from '../src/render/renderer.js';

test('device motion changes only affect automatic mode; explicit motion and palette survive reopening', async (t) => {
  let preferReduced = true;
  const previousMedia = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  Object.defineProperty(globalThis, 'matchMedia', {configurable: true, value: () => ({matches: preferReduced})});
  t.after(() => {
    if (previousMedia) Object.defineProperty(globalThis, 'matchMedia', previousMedia);
    else delete globalThis.matchMedia;
  });
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
  const ctrl = await createController({storage});
  const settings = ctrl.getProfile().settings;
  assert.equal(settings.reducedMotion, true);
  preferReduced = false;
  ctrl.syncAccessibility();
  assert.equal(settings.reducedMotion, false);
  ctrl.act('reducedMotion', {value: true});
  ctrl.syncAccessibility();
  assert.equal(settings.reducedMotion, true);

  const projectile = {damageType: 'ice', kind: 'gun_bullet'};
  const standard = projectileColors(projectile).main;
  const standardLinear = getElementLinearRgb('ice');
  t.after(() => setColorblindMode(false));
  ctrl.act('colorblind', {value: true});
  assert.notEqual(projectileColors(projectile).main, standard);
  assert.notDeepEqual(getElementLinearRgb('ice'), standardLinear);

  const reopened = await createController({storage});
  assert.equal(isColorblindMode(), true);
  assert.equal(reopened.getProfile().settings.reducedMotion, true);
  reopened.act('reducedMotion', {value: 'system'});
  assert.equal(reopened.getProfile().settings.reducedMotion, false);
  reopened.act('colorblind', {value: false});
  assert.equal(projectileColors(projectile).main, standard);
});

test('existing profiles retain their recorded motion setting', () => {
  const legacy = createDefaultProfile();
  delete legacy.settings.followSystemMotion;
  delete legacy.settings.colorblind;
  legacy.settings.reducedMotion = true;
  const result = validateProfile(legacy);
  assert.equal(result.ok, true);
  assert.equal(result.value.settings.followSystemMotion, false);
  assert.equal(result.value.settings.reducedMotion, true);
  assert.equal(result.value.settings.colorblind, false);
});
