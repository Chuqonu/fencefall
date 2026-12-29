// Isolate input tolerance from damage and card choices. The engine uses a
// logical arena width of 360 units. Replays below call the actual supply
// state machine at 60 Hz without generating any enemies or rewards.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STEP } from '../src/shared.js';
import { createProfile, startRun, setManualAim } from '../src/engine.js';
import { getRematchStatus, updateRematch, validateRematchState } from '../src/systems/rematch.js';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.out) throw Error('Supply --out=<evidence folder>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const p = createProfile('zh', { nowMs: 1700000000000 });
p.campaign.highestCleared = 90;
p.campaign.stars.stage_90 = 1;
const s = startRun({ profile: p, stage: 90, rematch: true, runId: 'sweep-tolerance', seed: 11 });

function play({ pattern, speed, lag, period, error, fixed = false }) {
  const state = structuredClone(s);
  state.wave.current = state.director.nextWave = 3;
  if (pattern === 1) delete state.systems.rematch.pattern;
  const delay = Math.round(lag * speed / STEP);
  const ticks = Math.round(period * speed / STEP);
  for (let i = 0; i <= 340; ++i) {
    ++state.tick;
    state.time += STEP;
    updateRematch(state, STEP);
    const current = getRematchStatus(state);
    if (!current.active) break;
    if (i >= delay && (i - delay) % ticks === 0) {
      const offset = error * Math.cos((i - delay) / ticks);
      const x = fixed ? 84 : current.active.offers[0].x + offset;
      setManualAim(state, true, x, 185);
    }
  }
  assert.ok(validateRematchState(state.systems.rematch, state));
  return getRematchStatus(state).saved;
}
const rows = [];
for (const pattern of [1, 2]) for (const speed of [1, 2, 3]) {
  const fixed = play({ pattern, speed, lag: 0, period: .1, error: 0, fixed: true });
  assert.equal(fixed, Number(pattern === 1));
  for (const lag of [.35, .7, .85, 1, 1.2]) for (const period of [.05, .1, .15]) {
    for (const error of [0, 8, 15]) {
      const config = { pattern, speed, lag, period, error };
      rows.push({ ...config, fixed, saved: play(config) });
    }
  }
}
writeFileSync(resolve(out, 'sweep.json'), JSON.stringify(rows));
for (const pattern of [1, 2]) for (const speed of [1, 2, 3]) {
  const entries = rows.filter(x => x.pattern === pattern && x.speed === speed);
  const misses = entries.filter(x => !x.saved);
  console.log(pattern, speed, entries.length - misses.length, '/', entries.length, 'fixed', entries[0].fixed);
}
