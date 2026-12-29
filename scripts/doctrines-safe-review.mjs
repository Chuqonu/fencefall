// Compare the exact same inventories in two recommendation modes. Generate
// inputs using a local 16748fa source archive, before automatic fits changed
// the items kept in a normal journey. No remote data or external imports.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  autoEquipBestGear, computeMetaStats, getActionableBadges, previewAutoEquipGear,
  previewSalvageAllLowerGear, restoreAutoEquipGear,
} from '../src/systems/progression.js';
import { GEAR_SET_IDS } from '../src/data/runes.js';
import { validateProfile } from '../src/storage.js';

const opts = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!opts.out || !opts.base || !opts.fixtures) throw Error('Supply --out, --base=<16748fa source>, --fixtures=<local synthetic fixtures>');
const out = resolve(opts.out), inputs = resolve(out, 'inputs');
mkdirSync(inputs, { recursive: true });
const load = file => import(pathToFileURL(resolve(opts.base, file)).href);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const save = (file, x) => writeFileSync(resolve(out, file), JSON.stringify(x));
const old = await load('src/systems/progression.js');
const { syntheticStarts, fight } = await load('scripts/doctrines-sim.mjs');
const { DOCTRINE_IDS, configureDoctrine } = await load('src/systems/doctrines.js');
const { getStageSpec } = await load('src/data/expeditions.js');
const originalStorage = await load('src/storage.js');
const labels = ['safe', 'route'];
const modes = ['keep', ...labels];
const stages = [10, 35, 50, 66, 100, 143, 175, 184, 199, 200, 201, 214, 219, 230, 250, 260, 269, 290, 300];
const seeds = [11, 42, 73, 104, 135];

function makeInputs() {
  const rows = [];
  function record(p, source, stage, seed) {
    const file = source + '-' + stage + '-' + seed + '.json';
    save('inputs/' + file, p);
    const spec = getStageSpec(stage);
    for (const id of DOCTRINE_IDS) rows.push({
      file, id, source, stage, seed, advised: spec.advice?.doctrine || spec.frontier?.doctrine || null,
    });
  }
  for (const seed of seeds) {
    const starts = syntheticStarts(stages, seed, 2, { keepGear: true });
    for (const [stage, p] of starts) record(p, 'income', stage, seed);
  }
  for (const [file, label] of [
    ['imprint/earned/full', 'old'], ['continuation/on/save', 'early'], ['continuation/final/save', 'final'],
  ]) {
    const p = originalStorage.validateProfile(read(resolve(opts.fixtures, file + '.json')).profile).value;
    p.settlementLedger = {};
    p.settledRuns = p.settledRuns.slice(-120);
    record(p, label, p.campaign.highestCleared, 11);
  }
  save('inputs/rows.json', rows);
  return rows;
}

function start(input) {
  const p = read(resolve(inputs, input.file));
  const { id } = input;
  if (input.source === 'income') {
    assert.ok(configureDoctrine(p, { id }).ok);
    old.autoFillGemPage(p);
  } else {
    const expected = old.previewDoctrineLoadout(p, { id });
    if (!expected.applied) assert.ok(old.applyDoctrineLoadout(p, { id, expected }).ok);
  }
  return p;
}

const totals = { checked: 0, blocked: 0, subsets: 0, distinct: 0 };
function inspect(input) {
  const p = start(input), before = structuredClone(p);
  const oldFit = old.previewAutoEquipGear(p);
  const report = { ...input, choices: p.gear.bag.length };
  const salvage = new Set(previewSalvageAllLowerGear(p).salvagedIds || []);
  const badges = getActionableBadges(p, 1700000000000);
  for (const mode of labels) {
    const begin = performance.now();
    const q = previewAutoEquipGear(p, { mode });
    const duration = performance.now() - begin;
    const moves = q.replacements;
    if (mode === 'route') {
      assert.deepEqual(moves, oldFit.replacements);
      assert.equal(q.powerGain, oldFit.powerGain);
    } else {
      assert.deepEqual(q, previewAutoEquipGear(p));
      assert.ok(q.powerGain >= 0 && q.preserved);
      assert.equal(badges.armoryGear, q.gearChanged);
      if (q.tradeAvailable) ++totals.distinct;
    }
    assert.ok(moves.every(c => c.toScore > c.fromScore && !salvage.has(c.to)));
    assert.deepEqual(q.before, computeMetaStats(p));
    report[mode] = {
      chosen: moves.map(c => c.to), changed: q.gearChanged, gain: q.powerGain, trade: q.tradeAvailable,
      preserve: q.preserved, duration,
    };
    // Every checkbox combination, preserving the exact item IDs in the
    // parent offer. A subset can be unsafe despite the full fit being safe.
    for (let mask = 1; mask < 2 ** moves.length; ++mask) {
      const part = moves.filter((_, i) => (mask >> i) & 1);
      const options = { mode, slots: part.map(c => c.slot) };
      const expected = previewAutoEquipGear(p, options);
      assert.deepEqual(expected.replacements, part);
      const action = autoEquipBestGear(p, { ...options, expected });
      assert.equal(action.ok, expected.ok);
      if (expected.ok) {
        assert.deepEqual(expected.after, computeMetaStats(p));
        if (mode === 'safe') assert.ok(expected.preserved && expected.powerGain >= 0);
        assert.ok(restoreAutoEquipGear(p, action).ok);
      } else {
        assert.equal(expected.reason, 'unsafeGearSelection');
        assert.ok(!expected.preserved || expected.powerGain < 0);
        ++totals.blocked;
      }
      ++totals.subsets;
    }
  }
  assert.deepEqual(p, before);
  ++totals.checked;
  return report;
}

function groups(reports) {
  const pairs = [];
  for (const input of reports) {
    if (input.source === 'income') {
      if (input.safe.trade) pairs.push({ ...input, trial: false });
    } else if (['old', 'final'].includes(input.source) && !input.route.preserve) {
      for (let stage = 210; stage <= input.stage; stage += 10) {
        for (const seed of seeds.slice(0, 3)) pairs.push({ ...input, stage, seed, trial: true });
      }
    }
  }
  return pairs;
}

function summarize(rows) {
  const result = {};
  for (const trial of [false, true]) {
    const output = result[trial ? 'trial' : 'income'] = {};
    for (const mode of modes) {
      const data = rows.filter(r => r.trial === trial && r.mode === mode);
      const count = key => data.filter(x => x[key]).length;
      const mean = key => Number((data.reduce((a, r) => a + r[key], 0) / data.length).toFixed(2));
      output[mode] = {
        n: data.length, wins: count('won'), stalls: count('stalled'), medals: count('medal'),
        duration: mean('duration'), hp: mean('hp'), gain: mean('gain'), stars: mean('stars'),
      };
    }
  }
  return result;
}

// --fights=yes always starts fresh. --pairs=<saved evidence> revalidates
// the live fixtures and loadouts without claiming to simulate them again.
function compare(pairs) {
  const reuse = opts.pairs && opts.fights !== 'yes' ? read(opts.pairs) : null;
  const rows = [];
  let actual = 0, checks = 0;
  function write() { save('pairs.json', { actual, checks, rows, total: pairs.length }); }
  for (const [ix, info] of pairs.entries()) {
    const { id, stage, seed, source, trial, advised } = info;
    const p = start(info), cache = new Map();
    for (const mode of modes) {
      const player = structuredClone(p);
      if (mode !== 'keep') {
        const expected = previewAutoEquipGear(player, { mode });
        if (expected.ok) assert.ok(autoEquipBestGear(player, { mode, expected }).ok);
      }
      const stats = computeMetaStats(player);
      assert.deepEqual(old.computeMetaStats(player), stats);
      const key = JSON.stringify(stats), reused = cache.has(key);
      const meta = {
        ix, source, id, stage, seed, mode, trial, advised, reused, power: stats.combatPower,
        changes: info[mode]?.changed || 0, preserved: info[mode]?.preserve ?? true, gain: info[mode]?.gain || 0,
      };
      if (reuse) {
        const previous = reuse.rows[rows.length];
        for (const [k, value] of Object.entries(meta)) assert.equal(previous[k], value, info.file + ' ' + mode + ' ' + k);
        rows.push(previous);
        if (!reused) { cache.set(key, previous); ++actual; checks += previous.checks; }
        continue;
      }
      if (!reused) {
        const r = fight(player, stage, seed, trial ? 'balanced' : id, { trial, check: true, guided: !trial, abandonAt: 360 });
        const result = originalStorage.validateProfile(player);
        assert.ok(result.ok, result.reason);
        cache.set(key, r);
        ++actual;
        checks += r.checks;
      }
      const r = cache.get(key);
      rows.push({
        ...meta, won: r.result === 'victory', duration: r.duration, stars: r.stars, hp: r.minHp, medal: r.medal,
        first: r.firstPick, actions: r.od, gun: r.gun, skills: r.skills, pauses: r.pauses, cards: r.cards,
        wave: r.wave, checks: r.checks, stalled: Boolean(r.stalled),
      });
    }
    if (!reuse && ix % 10 === 0) { write(); console.log(ix + 1, pairs.length, actual, checks); }
  }
  if (reuse) {
    assert.equal(actual, reuse.actual);
    assert.equal(checks, reuse.checks);
    assert.equal(rows.length, reuse.rows.length);
  }
  write();
  return { source: reuse ? 'rechecked' : 'replayed', actual, checks, ...summarize(rows) };
}

function bench() {
  const raw = read(resolve(opts.fixtures, 'inventory/mixed-full.json')).profile;
  const data = {};
  const samples = Math.min(300, Math.max(11, Number(opts.samples) || 31));
  for (const group of ['mixed', 'sets']) {
    const p = structuredClone(raw);
    assert.equal(p.gear.bag.length, 512);
    assert.equal(p.gems.bag.length, 1024);
    if (group === 'sets') {
      const equipped = Object.values(p.gear.equipped);
      for (const [i, item] of p.gear.bag.entries()) {
        const chosen = equipped.indexOf(item.id);
        if (chosen !== -1) item.setId = GEAR_SET_IDS[chosen % 3];
        else if (i % 5 !== 0) item.setId = GEAR_SET_IDS[i % 3];
      }
    }
    assert.ok(validateProfile(p).ok);
    const table = data[group] = {};
    const before = structuredClone(p);
    for (const [id, fn] of [
      ['safe', () => previewAutoEquipGear(p)], ['route', () => previewAutoEquipGear(p, { mode: 'route' })],
      ['badges', () => getActionableBadges(p, 1700000000000)], ['salvage', () => previewSalvageAllLowerGear(p)],
    ]) {
      const times = [];
      for (let i = -5; i < samples; ++i) {
        const begin = performance.now();
        fn();
        if (i >= 0) times.push(performance.now() - begin);
      }
      times.sort((a, b) => a - b);
      const at = p => Number(times[Math.floor(p * (times.length - 1))].toFixed(3));
      table[id] = { median: at(.5), p95: at(.95), samples };
    }
    assert.deepEqual(p, before);
  }
  return data;
}

const reports = makeInputs().map(inspect);
save('digest.json', reports);
const comparisons = groups(reports);
const summary = {
  totals, groups: comparisons.length,
  ...(opts.fights === 'yes' || opts.pairs ? { battles: compare(comparisons) } : {}),
  milliseconds: bench(),
};
save('summary.json', summary);
console.log(JSON.stringify(summary, null, 2));
