import test from 'node:test';
import assert from 'node:assert/strict';
import {advance, createProfile, createRun, setSpeed, simulate} from '../src/engine.js';

const FRAME = 1 / 60;
const FIXED_PROFILE = createProfile('en', {nowMs: 1700000000000});

// Same seed and the same speed changes, with several seconds of simulate().
function play(seed) {
  const state = createRun({seed, runId: 'invariants', difficulty: 'normal', profile: FIXED_PROFILE});
  state.nextDraftXp = 1e9;
  setSpeed(state, 1);
  simulate(state, 2);
  setSpeed(state, 3);
  simulate(state, 2);
  setSpeed(state, 1.5);
  simulate(state, 2);
  return state;
}

function withoutSpeed(state) {
  const copy = JSON.parse(JSON.stringify(state));
  delete copy.runId;
  delete copy.speed;
  return copy;
}

test('two runs with the same seed and the same actions match after several seconds of simulate()', () => {
  const first = play(22);
  const second = play(22);
  assert.equal(first.phase, 'playing');
  assert.equal(first.tick, 360);
  assert.ok(first.time > 5);
  assert.deepEqual(first, second);
  assert.notDeepEqual(withoutSpeed(first), withoutSpeed(play(23)));
});

test('pause does not advance the simulation clock', () => {
  const state = createRun({seed: 22, runId: 'pause', difficulty: 'normal', profile: FIXED_PROFILE});
  state.nextDraftXp = 1e9;
  simulate(state, 3);
  state.accumulator = FRAME * 0.5;
  const time = state.time;
  const tick = state.tick;
  const waveTime = state.waveTime;
  state.paused = true;
  simulate(state, 5);
  advance(state, 2);
  assert.equal(state.paused, true);
  assert.equal(state.time, time);
  assert.equal(state.tick, tick);
  assert.equal(state.waveTime, waveTime);
  assert.equal(state.accumulator, 0);
  state.paused = false;
  simulate(state, 1);
  assert.ok(state.time > time);
  assert.ok(state.tick > tick);
});

test('1x, 2x, 3x, and 10x spend the same number of fixed steps for the same simulation time', () => {
  const simSeconds = 4;
  function run(speed) {
    const state = createRun({seed: 22, runId: `speed-${speed}`, difficulty: 'normal', profile: FIXED_PROFILE});
    state.nextDraftXp = 1e9;
    setSpeed(state, speed);
    const frames = Math.round(simSeconds / speed / FRAME);
    for (let index = 0; index < frames; index += 1) advance(state, FRAME);
    return state;
  }
  const one = run(1);
  const dbl = run(2);
  const triple = run(3);
  const ten = run(10);
  assert.equal(one.speed, 1);
  assert.equal(dbl.speed, 2);
  assert.equal(triple.speed, 3);
  assert.equal(ten.speed, 10);
  assert.equal(one.phase, 'playing');
  assert.equal(dbl.phase, 'playing');
  assert.equal(triple.phase, 'playing');
  assert.equal(ten.phase, 'playing');
  assert.equal(one.tick, dbl.tick);
  assert.equal(one.tick, triple.tick);
  assert.equal(one.tick, ten.tick);
  assert.equal(one.tick, simSeconds * 60);
  assert.ok(Math.abs(one.time - dbl.time) < 1e-9);
  assert.ok(Math.abs(one.time - triple.time) < 1e-9);
  assert.ok(Math.abs(one.time - ten.time) < 1e-9);
  assert.ok(Math.abs(one.time - simSeconds) < 1e-6);
  assert.deepEqual(withoutSpeed(one), withoutSpeed(dbl));
  assert.deepEqual(withoutSpeed(one), withoutSpeed(triple));
  assert.deepEqual(withoutSpeed(one), withoutSpeed(ten));
});
