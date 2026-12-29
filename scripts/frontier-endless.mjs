// All branches play the campaign and first forty Endless waves. Later
// control comparisons fork the same checked wave-60 snapshot in memory.
// No player files, imports, fabricated victories or virtual elapsed rewards.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  advance, step, claimEliteRoulette, createProfile, enterEndless, exportRun, prepare,
  setManualAim, setSpeed, startRun, takeEvents, triggerOverdrive,
} from '../src/engine.js';
import { STEP, TOTAL_STAGES, WAVES_PER_STAGE } from '../src/shared.js';
import { readEndlessLane } from '../src/data/frontier-signals.js';
import { getWaveInfo } from '../src/systems/waves.js';
import { getFrontierCue, getFrontierObjective, getFrontierReview, getTrialFeats } from '../src/systems/frontier.js';
import { settleRun } from '../src/systems/progression.js';
import { validateRun, validateProfile } from '../src/storage.js';
import { buildJourney } from './doctrines-profile.mjs';
import { buildLegacyProfile, chooseBestDraft } from './simulation-fixtures.mjs';

const plan = {
  prefSkills: ['thermobaric', 'electro_pierce', 'dry_ice', 'cyclone'],
  truePctPriority: true, gunElem: ['electric', 'fire', 'ice'],
};
const rounded = n => Math.round(n * 10) / 10;

function makeFixture(profileName, stage, seed) {
  if (profileName === 'fresh') {
    assert.equal(stage, 1, 'A new commander can start stage 1');
    return createProfile('zh', { nowMs: 1700000000000 });
  }
  if (profileName === 'scaled') return buildJourney({ through: stage - 1, seed, stars: 2 });
  if (/^after[1-9][0-9]{0,2}$/.test(profileName)) {
    const through = Number(profileName.slice(5));
    assert.ok(stage <= through && through <= TOTAL_STAGES);
    const p = buildJourney({ through, seed, stars: 2 });
    p.campaign.selectedStage = stage;
    p.settings.expedition = 'stage_' + stage;
    return p;
  }
  assert.equal(profileName, 'legacy');
  return buildLegacyProfile(200, { highest: Math.max(stage - 1, 200), selected: stage });
}

function load(s) {
  const data = validateRun(exportRun(s));
  assert.ok(data.ok, s.runId + ' W' + s.wave.current + ' ' + data.reason);
  const run = prepare(data.value);
  assert.equal(run.paused, true);
  assert.equal(run.wave.current, s.wave.current);
  assert.equal(run.wave.total, s.wave.total);
  assert.equal(run.endless, true);
  assert.equal(run.trial, false);
  assert.equal(getFrontierObjective(run), null);
  assert.equal(getFrontierReview(run), null);
  assert.equal(getTrialFeats(run), null);
  assert.deepEqual(readEndlessLane(run), readEndlessLane(s));
  assert.deepEqual(getFrontierCue(run, 'zh'), getFrontierCue(s, 'zh'));
  run.paused = false;
  return run;
}

function respond(s, mode, latency, tracking) {
  const early = !s.endless || s.wave.current <= 60;
  const ready = s.overdrive.charge >= s.overdrive.maxCharge && !(s.overdrive.activeTimer > 0);
  if (early || mode === 'ready') {
    if (mode !== 'off' && ready) assert.ok(triggerOverdrive(s).ok);
    return;
  }
  const lane = readEndlessLane(s);
  const key = lane && s.wave.current + '-' + lane.step;
  if (tracking.last !== key) {
    tracking.last = key;
    tracking.since = s.time;
    if (s.manualAim?.active) setManualAim(s, false);
  }
  if (!lane || s.time - tracking.since < latency * s.speed) return;
  if (ready && (mode === 'react' || mode === 'overdrive')) {
    assert.ok(triggerOverdrive(s).ok);
  } else if (mode === 'react' || mode === 'aim') {
    assert.ok(setManualAim(s, true, lane.x, 220).ok);
  }
}

function saveExample(dir, base, profile, s) {
  if (!dir || ![64, 65, 80, 103].includes(s.wave.current)) return;
  const restored = load(s);
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, base + '-w' + s.wave.current + '.json'), JSON.stringify({
    'fencefall.v1.profile': profile,
    'fencefall.v1.run': exportRun(restored),
  }));
}

// A high-density 300 ms combat sample can exhaust the event ring. Read
// permanent damage and immunity counters after each fixed step instead.
// Player input is still sampled once per 100 ms of wall time at any speed.
export function measureEndlessSample(s, stats) {
  const steps = Math.round(.1 * s.speed / STEP);
  for (let i = 0; i < steps; ++i) {
    if (s.phase !== 'playing' || s.paused || s.hiddenPaused || (s.eliteRoulette && !s.eliteRoulette.resolved)) break;
    const damage = s.stats.fenceDamage || 0, shields = s.fence.immunityHits || 0;
    const hp = s.fence.hp;
    step(s);
    if (s.stats.fenceDamage > damage || s.fence.hp < hp) stats.firstDamage ??= s.wave.current;
    stats.shieldsSpent += Math.max(0, shields - (s.fence.immunityHits || 0));
    stats.minWallPct = Math.min(stats.minWallPct, rounded(100 * s.fence.hp / s.fence.maxHp));
  }
}

export function playEndless({
  stage = 1, seed = 11, profileName = 'fresh', through = 100, mode = 'ready',
  latency = .55, fork = new Map(), samples, verbose = false,
}) {
  const base = ['endless', stage, seed, profileName].join('-');
  const runId = base + '-' + (mode === 'off' ? 'off' : 'ready');
  const saved = fork.get(runId);
  const profile = saved ? structuredClone(saved.profile) : makeFixture(profileName, stage, seed);
  assert.equal(validateProfile(profile).ok, true);
  let s = saved ? load(saved.s) : startRun({ profile, stage, seed, runId });
  assert.equal(setSpeed(s, 3).ok, true);
  const row = { stage, seed, profileName, mode, latency, atk: s.metaStats.baseAtk, hp: s.fence.maxHp };
  const stats = saved ? structuredClone(saved.stats) : {
    plays: 0, rolls: 0, peak: 0, firstDamage: null, shieldsSpent: 0, stamps: 0, minWallPct: 100,
    maxAge: 0, overdrives: 0, held: 0, fired: 0, partial: 0,
  };
  const waves = saved ? structuredClone(saved.waves) : [];
  const tracking = { last: null, since: 0 };
  let idle = 0, recorded = 0, verified = 0;
  const tick = () => {
    const before = s.time;
    if (s.eliteRoulette && !s.eliteRoulette.resolved) {
      assert.ok(claimEliteRoulette(s).ok, 'elite supply ' + runId);
      stats.rolls++;
    }
    while (s.phase === 'draft') {
      assert.ok(++stats.plays < 5000, 'endless draft loop ' + runId);
      chooseBestDraft(s, plan);
    }
    respond(s, mode, latency, tracking);
    if (s.endless) measureEndlessSample(s, stats);
    else advance(s, .1);
    idle = before === s.time ? idle + 1 : 0;
    takeEvents(s);
    assert.ok(idle < 100 && s.time < 600 + through * 50, 'stall ' + runId);
    if (!s.endless) return;
    stats.maxAge = Math.max(stats.maxAge, rounded(s.wave.time));
    assert.ok(s.wave.time < 180, 'stalled W' + s.wave.current + ' ' + runId + ' with ' + s.enemies.length + ' enemies');
    stats.peak = Math.max(stats.peak, s.enemies.length);
    const sig = s.systems.waves.endlessSignal;
    if (sig?.result && recorded !== sig.wave) {
      recorded = sig.wave;
      if (sig.result === 'overdrive') stats.overdrives++;
      if (sig.result === 'held') stats.held++;
      if (sig.result === 'fired') {
        stats.fired++;
        if (sig.step) stats.partial++;
      }
      if (waves.at(-1)?.wave === sig.wave) Object.assign(waves.at(-1), { signal: sig.result, lane: sig.first, second: sig.second, progress: rounded(sig.elapsed) });
    }
    if (sig && !sig.result && sig.wave !== verified && sig.elapsed > 1.2 && s.phase === 'playing') {
      s = load(s);
      stats.stamps++;
      verified = sig.wave;
    }
  };
  if (!saved) {
    while (['playing', 'draft'].includes(s.phase)) tick();
    const campaign = settleRun(profile, s);
    row.campaign = {
      phase: s.phase, time: rounded(s.time), hp: s.fence.hp, kills: s.kills, plays: stats.plays,
      rolls: stats.rolls, coins: campaign.coins, route: s.metaStats.doctrine?.id ?? null,
    };
    if (s.phase !== 'victory') return { ...row, result: 'campaign_loss' };
    assert.ok(enterEndless(s).ok);
    assert.equal(getFrontierCue(s), null);
    assert.equal(s.systems.frontier, undefined);
  } else row.campaign = saved.campaign;
  const settled = JSON.stringify(profile);
  let lastWave = s.wave.current;
  let lastElapsed = s.time;
  while (['playing', 'draft'].includes(s.phase) && s.wave.current < through) {
    tick();
    if (s.wave.current === lastWave) continue;
    assert.equal(s.wave.current, lastWave + 1);
    assert.equal(s.wave.total, s.wave.current);
    assert.equal(getWaveInfo(s).current, s.wave.current);
    lastWave = s.wave.current;
    const current = s.enemies.filter(e => e.waveNum === lastWave);
    const queue = s.director.queue.filter(e => e.waveNum === lastWave);
    const health = [...current.map(e => e.maxHp), ...queue.map(e => e.hp)];
    assert.ok(health.every(n => Number.isFinite(n) && n > 0));
    waves.push({
      wave: lastWave, time: rounded(s.time), delta: rounded(s.time - lastElapsed), wall: s.fence.hp,
      remainingShields: s.fence.immunityHits || 0, kills: s.kills, peak: stats.peak, plays: stats.plays, rolls: stats.rolls,
      count: s.wave.totalInWave, maxHp: Math.max(0, ...health), active: s.enemies.length,
      kinds: [...new Set([...current, ...queue].map(e => e.kind))],
    });
    lastElapsed = s.time;
    if (s.phase === 'playing' && (lastWave === 21 || lastWave % 10 === 0 || lastWave === through)) {
      s = load(s);
      stats.stamps++;
    }
    if (!saved && lastWave === 60 && s.phase === 'playing') {
      fork.set(runId, structuredClone({ s, profile, stats, campaign: row.campaign, waves }));
    }
    if (samples && s.phase === 'playing') saveExample(samples, base + '-' + mode, profile, s);
    if (verbose && lastWave % 10 === 0) console.log(stage, profileName, seed, mode, 'W' + lastWave, stats);
  }
  assert.equal(s.endless, true);
  assert.equal(s.trial, false);
  if (s.phase === 'defeat') {
    settleRun(profile, s);
    assert.equal(JSON.stringify(profile), settled, 'endless paid a second campaign reward');
  }
  return {
    ...row, result: s.phase === 'defeat' ? 'defeat' : 'limit', reached: s.wave.current,
    time: rounded(s.time), kills: s.kills, ...stats, waves,
  };
}

function main() {
  const args = Object.fromEntries(process.argv.slice(2).map(item => item.replace(/^--/, '').split('=')));
  const through = Number(args.through || 100);
  assert.ok(Number.isInteger(through) && through >= 21 && through <= 100000);
  const stages = (args.stages || '1').split(',').map(Number);
  const seeds = (args.seeds || '11,42').split(',').map(Number);
  const profiles = (args.profiles || 'fresh,scaled,legacy').split(',');
  const modes = (args.modes || 'ready').split(',');
  const latency = Number(args.latency || .55);
  assert.ok(Number.isFinite(latency) && latency >= 0 && latency < 10);
  assert.ok(stages.every(n => Number.isInteger(n) && n >= 1 && n <= TOTAL_STAGES));
  assert.ok(seeds.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff));
  assert.ok(modes.every(mode => ['ready', 'off', 'aim', 'react', 'ignore', 'overdrive'].includes(mode)));
  const path = resolve(args.out || 'artifacts/frontier-endless.json');
  const rows = [];
  mkdirSync(dirname(path), { recursive: true });
  for (const stage of stages) for (const profileName of profiles) for (const seed of seeds) {
    const fork = new Map();
    for (const mode of modes) {
      const row = playEndless({
        stage, profileName, mode, seed, through, fork, samples: args.samples, latency, verbose: args.verbose === 'true',
      });
      rows.push(row);
      console.log(stage, profileName, seed, mode, row.result, 'W' + (row.reached || 0),
        'first hit', row.firstDamage ?? '-', 'peak', row.peak ?? '-', 'reloads', row.stamps ?? '-',
        'held', row.held, 'OD', row.overdrives, 'missed', row.fired, 'max wave age', row.maxAge);
      writeFileSync(path, JSON.stringify({ through, stages, seeds, profiles, modes, latency, rows }, null, 2) + '\n');
    }
  }
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) main();
