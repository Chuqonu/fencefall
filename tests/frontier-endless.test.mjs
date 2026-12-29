import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createRun, exportRun, prepare, setManualAim, setSpeed, triggerOverdrive,
} from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import { STEP, WAVES_PER_STAGE } from '../src/shared.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { ENEMIES } from '../src/data/enemies.js';
import { readEndlessLane } from '../src/data/frontier-signals.js';
import { updateWaves, getWaveInfo } from '../src/systems/waves.js';
import { addProjectile, applyWallDamage } from '../src/systems/combat.js';
import { getFrontierCue, getFrontierObjective, getTrialFeats, updateFrontier } from '../src/systems/frontier.js';
import { validEndlessSignal } from '../src/systems/frontier-endless.js';

const signal = s => s.systems.waves.endlessSignal;
const missiles = s => s.projectiles.filter(p => p.owner === 'enemy');

function begin(wave, stage = 1) {
  const s = prepare(createRun({ stage, seed: 11, runId: 'deep-' + stage + '-' + wave }));
  s.director.nextWave = WAVES_PER_STAGE;
  s.wave.current = wave - 1;
  s.systems.waves = { endlessIndex: wave - 1 - WAVES_PER_STAGE, endlessNextAt: 0 };
  s.time = 123;
  s.endless = true;
  updateWaves(s, STEP);
  assert.equal(s.wave.current, wave);
  assert.equal(s.wave.total, wave);
  assert.equal(getWaveInfo(s).current, wave);
  assert.equal(getTrialFeats(s), null);
  assert.equal(getFrontierObjective(s), null);
  return s;
}
function tick(s, seconds) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    s.time += STEP;
    updateFrontier(s, STEP, applyWallDamage, addProjectile);
  }
}
function reload(s) {
  const save = validateRun(exportRun(s));
  assert.ok(save.ok, save.reason);
  const restored = prepare(save.value);
  assert.ok(restored.paused);
  assert.deepEqual(readEndlessLane(s), readEndlessLane(restored));
  assert.deepEqual(getFrontierCue(s, 'zh'), getFrontierCue(restored, 'zh'));
  assert.deepEqual(getFrontierCue(s, 'en'), getFrontierCue(restored, 'en'));
  restored.paused = false;
  return restored;
}

test('the first forty Endless waves keep their roster, followed by twelve replacements with the original budget', () => {
  const spec = getStageSpec(1);
  for (const w of [21, 23, 30, 45, 57, 60, 61, 65, 66, 72, 76, 98, 114, 145, 100000]) {
    const s = begin(w);
    const slots = [...s.enemies, ...s.director.queue];
    assert.equal(slots.length, Math.min(60, 24 + (w - 20) * 4));
    let substitutions = 0;
    for (let i = 0; i < slots.length; i++) {
      const original = spec.enemies[i % spec.enemies.length];
      const hp = Math.round(spec.walkerHp * ENEMIES[original].hpMult * 1.8 * Math.pow(1.16, Math.min(w - 20, 120)));
      assert.equal(slots[i].hp, Math.min(hp, 1e9));
      if (slots[i].kind !== original) substitutions++;
    }
    assert.equal(substitutions, w <= 60 ? 0 : 12);
    assert.equal(s.enemies[0].dropsRoulette, (w - 20) % 3 === 0);
    if (w <= 60) assert.equal(getFrontierCue(s), null);
    reload(s);
  }
});

test('aiming has a real 3x response window and carries exact partial progress across pause, drafts, roulette and reload', () => {
  let s = begin(65);
  assert.ok(setSpeed(s, 3).ok);
  const first = readEndlessLane(s);
  assert.ok(first.remaining / s.speed > 2);
  assert.equal(first.step, 1);
  assert.equal(first.count, 1);
  assert.equal(first.halfWidth, 60);
  assert.equal(first.x, 60);
  assert.match(getFrontierCue(s).hint, /left/);
  assert.match(getFrontierCue(s, 'zh').hint, /左/);
  setManualAim(s, true, 280, 200);
  tick(s, 2.5);
  assert.equal(readEndlessLane(s).progress, 0);
  setManualAim(s, true, 115, 260);
  tick(s, .4);
  assert.ok(Math.abs(readEndlessLane(s).progress - .5) < 1e-5);
  s = reload(s);
  for (const [key, held, release] of [['paused', true, false], ['hiddenPaused', true, false], ['phase', 'draft', 'playing'], ['eliteRoulette', {}, null]]) {
    const old = readEndlessLane(s);
    s[key] = held;
    tick(s, 1);
    assert.deepEqual(readEndlessLane(s), old);
    s[key] = release;
  }
  setManualAim(s, true, 60, 100);
  tick(s, .4);
  assert.equal(signal(s).result, 'held');
  assert.equal(getFrontierCue(s).tone, 'success');
  assert.equal(readEndlessLane(s), null);
  tick(s, 9);
  assert.equal(missiles(s).length, 0);
  reload(s);
});

test('two locks reward partial interception, a timed Overdrive clears both and a missed salvo fires once', () => {
  for (const method of ['none', 'partial', 'aim', 'overdrive']) {
    let s = begin(80, 260);
    const mark = readEndlessLane(s);
    assert.equal(mark.count, 2);
    assert.ok(mark.remaining / 3 >= 2.7);
    if (method === 'partial' || method === 'aim') {
      setManualAim(s, true, mark.x, 180);
      tick(s, .8);
      s = reload(s);
      const next = readEndlessLane(s);
      assert.equal(next.step, 2);
      assert.notEqual(next.x, mark.x);
      assert.equal(next.progress, 0);
      if (method === 'aim') setManualAim(s, true, next.x, 180);
    }
    if (method === 'overdrive') {
      s.overdrive.charge = 100;
      assert.ok(triggerOverdrive(s).ok);
    }
    tick(s, 8.5);
    const shots = method === 'none' ? 8 : method === 'partial' ? 4 : 0;
    assert.equal(missiles(s).length, shots);
    assert.equal(signal(s).result, shots ? 'fired' : method === 'aim' ? 'held' : 'overdrive');
    s = reload(s);
    tick(s, 10);
    assert.equal(missiles(s).length, shots);
    assert.equal(getTrialFeats(s), null);
  }
});

test('the next direction is announced and imported older waves do not create a surprise charge midway', () => {
  const pre = begin(64);
  pre.wave.time = 8;
  assert.match(getFrontierCue(pre).hint, /left/);
  assert.match(getFrontierCue(pre, 'zh').label, /下波/);
  const s = begin(65);
  delete s.systems.waves.endlessSignal;
  const restored = reload(s);
  tick(restored, 12);
  assert.equal(missiles(restored).length, 0);
  assert.equal(readEndlessLane(restored), null);
});

test('invalid side, timer, progress, charge and wave combinations are rejected', () => {
  const s = begin(65);
  for (const corrupt of [
    { first: 2 }, { second: 0 }, { duration: 88 }, { elapsed: -3 }, { wave: 70 }, { step: 1 },
    { held: .7 }, { uses: 12 }, { ended: 900 }, { result: 'fired', ended: 123 },
    { result: 'held', ended: 123 }, { result: 'overdrive', ended: 123 }, { result: '__proto__' },
  ]) {
    const bad = exportRun(s);
    Object.assign(signal(bad), corrupt);
    assert.equal(validEndlessSignal(bad), false);
    assert.equal(validateRun(bad).ok, false, JSON.stringify(corrupt));
  }
  const battle = begin(65);
  battle.endless = false;
  assert.equal(validEndlessSignal(battle), false);
});
