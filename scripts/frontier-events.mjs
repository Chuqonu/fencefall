// Replay a synthetic combat clip with and without the bounded queue change.
// A trace run checks event order. The timed runs have no callback on emit.
// node scripts/frontier-events.mjs --reference=../before --stage=300 --wave=16 --profile=restart --trial=yes
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
const root = resolve(args.root || '.');
const fixture = args.fixture && resolve(args.fixture);
const out = resolve(args.out || 'artifacts/frontier/events.json');
const stage = Number(args.stage || 300);
const wave = Number(args.wave || 16);
const seed = Number(args.seed || 9049);
const speed = Number(args.speed || 3);
const repeats = Number(args.repeats || 7);
const seconds = Number(args.seconds || 12);
const intervals = (args.fps || '60,10').split(',').map(Number);
const profileSource = args.profile || 'restart';
const mode = args.mode || 'aim';
assert.ok(Number.isInteger(repeats) && repeats >= 0 && repeats <= 100);
assert.ok(seconds > 0 && seconds <= 60);
assert.ok([1, 2, 3].includes(speed));
assert.ok(intervals.length && intervals.every(i => i >= 10 && i <= 240));
assert.ok(args.reference, 'Provide --reference pointing to the same game before the event queue change');
const local = (base, path) => import(pathToFileURL(resolve(base, path)));
const inputs = [resolve(args.reference), root];
const versions = await Promise.all(inputs.map(async base => ({
  ...await local(base, 'src/engine.js'),
  emit: (await local(base, 'src/shared.js')).emit,
})));

async function syntheticClip() {
  if (fixture) {
    const data = JSON.parse(readFileSync(fixture, 'utf8'));
    return data['fencefall.v1.run'] || data;
  }
  assert.ok(Number.isInteger(wave) && wave >= 1 && wave <= 20);
  assert.ok(['off', 'aim', 'react', 'selective'].includes(mode));
  const { simulateFrontier } = await local(root, 'scripts/frontier-sim.mjs');
  const { buildLegacyProfile } = await local(root, 'scripts/simulation-fixtures.mjs');
  const { buildJourney } = await local(root, 'scripts/doctrines-profile.mjs');
  assert.ok(['legacy', 'income', 'restart'].includes(profileSource));
  const profile = profileSource === 'legacy' ? buildLegacyProfile(200)
    : buildJourney({ through: profileSource === 'restart' ? 300 : 200, seed: 11, stars: 2 });
  let snapshot;
  simulateFrontier({ stage, seed, source: profileSource, profile, speed, mode, trial: args.trial === 'yes',
    reload: false, route: 'match', picks: 'hint',
    onTick(state) {
      if (!snapshot && state.wave.current === wave && state.phase === 'playing' && !state.eliteRoulette) {
        snapshot = versions[1].exportRun(state);
      }
    },
  });
  assert.ok(snapshot, 'The selected synthetic lineup did not reach that wave');
  return snapshot;
}

// Record arrivals before trimming by wrapping only the local array's push.
// Baseline code replaces the array on every overflow, so reattach each time.
// This probe is used only by the equivalence check.
function captureQueue(state) {
  let queue;
  let incoming = [];
  Object.defineProperty(state, 'events', {
    configurable: true, enumerable: true, get: () => queue,
    set(next) {
      queue = next;
      Object.defineProperty(queue, 'push', {
        configurable: true,
        value(event) {
          incoming.push(event);
          return Array.prototype.push.call(this, event);
        },
      });
    },
  });
  state.events = [];
  return () => {
    const frame = incoming;
    incoming = [];
    return frame;
  };
}

const measure = () => {
  const before = process.cpuUsage();
  const start = performance.now();
  return () => {
    const ms = performance.now() - start;
    const { user, system } = process.cpuUsage(before);
    return { ms, cpuMs: (user + system) / 1000 };
  };
};

function fight(api, raw, dt, inspect = false) {
  const state = api.prepare(structuredClone(raw));
  state.paused = state.hiddenPaused = false;
  assert.ok(api.setSpeed(state, speed).ok);
  state.events = [];
  const capture = inspect ? captureQueue(state) : null;
  const stopAt = state.time + seconds;
  const frames = [];
  let iterations = 0;
  const timing = measure();
  while (state.time + 1e-8 < stopAt && (state.phase === 'playing' || state.phase === 'draft')) {
    assert.ok(++iterations < 25000, 'Stalled clip');
    if (state.eliteRoulette && !state.eliteRoulette.resolved) assert.ok(api.claimEliteRoulette(state).ok);
    while (state.phase === 'draft') assert.ok(api.chooseDraft(state, 0).ok);
    api.advance(state, dt);
    const retained = api.takeEvents(state);
    if (capture) frames.push({ incoming: capture(), retained });
  }
  const sample = timing();
  const result = {
    phase: state.phase, rng: state.rng, tick: state.tick, time: state.time,
    kills: state.kills, wall: state.fence.hp, wave: state.wave.current, stats: state.stats,
  };
  return { frames, result, sample };
}

function eventCost(api, frames, inspect = false) {
  const state = { time: 0, events: [] };
  const timing = measure();
  for (const frame of frames) {
    for (const item of frame.incoming) {
      state.time = item.time;
      api.emit(state, item.type, item.data);
    }
    const retained = api.takeEvents(state);
    if (inspect) assert.deepEqual(retained, frame.retained);
  }
  return timing();
}

const quantiles = a => {
  if (a.length === 0) return null;
  const xs = [...a].sort((x, y) => x - y);
  return [.1, .5, .9].map(q => Number(xs[Math.ceil(q * xs.length) - 1].toFixed(3)));
};
function summary(samples) {
  return { cpuMs: quantiles(samples.map(x => x.cpuMs)), ms: quantiles(samples.map(x => x.ms)), samples };
}

const raw = await syntheticClip();
assert.ok(raw && raw.phase === 'playing', 'Use a live, playable synthetic clip');
const report = { stage: raw.stageNumber, seed: raw.seed, wave: raw.wave.current, start: raw.time, speed, seconds, repeats,
  versions: ['reference', 'current'], quantiles: ['p10', 'median', 'p90'], clips: [] };
mkdirSync(dirname(out), { recursive: true });
for (const fps of intervals) {
  const dt = 1 / fps;
  const [baseline, current] = versions.map(api => fight(api, raw, dt, true));
  assert.deepEqual(current.result, baseline.result);
  assert.deepEqual(current.frames, baseline.frames);
  const frames = baseline.frames.map(frame => ({
    retained: frame.retained,
    incoming: frame.incoming.map(({ time, type, ...data }) => ({ time, type, data })),
  }));
  for (const api of versions) eventCost(api, frames, true);
  const events = [[], []], full = [[], []];
  for (let i = repeats ? -2 : 0; i < repeats; i++) {
    for (const version of i % 2 ? [1, 0] : [0, 1]) {
      const short = eventCost(versions[version], frames);
      const whole = fight(versions[version], raw, dt);
      assert.deepEqual(whole.result, baseline.result);
      if (i >= 0) {
        events[version].push(short);
        full[version].push(whole.sample);
      }
    }
  }
  const incoming = frames.map(f => f.incoming.length);
  const retained = frames.map(f => f.retained.length);
  const sum = rows => rows.reduce((a, b) => a + b, 0);
  const totals = { frames: frames.length, arrivals: sum(incoming), retained: sum(retained),
    trimmedFrames: incoming.filter((n, i) => n > retained[i]).length, peak: Math.max(...incoming) };
  // Show where the existing visual cap took effect, separately from
  // gameplay counts. Every retained event was already checked above.
  const counts = Object.create(null);
  for (const frame of frames) {
    if (frame.incoming.length <= frame.retained.length) continue;
    for (const e of frame.incoming) counts[e.type] = (counts[e.type] || 0) + 1;
    for (const e of frame.retained) counts[e.type]--;
  }
  const trimmed = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
  assert.equal(sum(Object.values(trimmed)), totals.arrivals - totals.retained);
  report.clips.push({ fps, totals, incoming, retained, trimmed, result: baseline.result,
    queueOnly: events.map(summary), allCombat: full.map(summary) });
  console.log(fps, 'FPS simulation', totals);
  writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
}
