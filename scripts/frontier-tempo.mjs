// Replay earned *synthetic* first-attempt profiles. A reference checkout and
// the current checkout use the same gear, starting seed and draft policy.
// node scripts/frontier-tempo.mjs --dir=artifacts/rebuilt --stages=10-50 --scale=77 --offset=2187729
//   --reference=../reference --out=artifacts/frontier/tempo.json
import assert from 'node:assert/strict';
import { TOTAL_STAGES } from '../src/shared.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
assert.ok(args.dir, 'Point --dir at synthetic rebuilt-yes and rebuilt-no profiles.');
const data = resolve(args.dir);
const out = resolve(args.out || 'artifacts/frontier/tempo.json');
const kits = (args.kits || 'yes,no').split(',');
const scale = Number(args.scale ?? 1);
const offset = Number(args.offset ?? 0);
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const round = n => Math.round(n * 100) / 100;
assert.ok([scale, offset].every(Number.isSafeInteger));
assert.ok(kits.every(k => k === 'yes' || k === 'no'));
const stages = new Set();
for (const range of (args.stages || '1-' + TOTAL_STAGES).split(',')) {
  const [a, b = a] = range.split('-').map(Number);
  assert.ok(Number.isInteger(a) && Number.isInteger(b) && a >= 1 && a <= b && b <= TOTAL_STAGES);
  for (let n = a; n <= b; n++) stages.add(n);
}

async function simulator(root) {
  const local = path => import(pathToFileURL(resolve(root, path)));
  const { fight } = await local('scripts/doctrines-sim.mjs');
  const advice = args.opening === 'advice' && (await local('src/systems/opening-advice.js')).openingAdvice;
  return (profile, stage, seed, policy) => {
    const waves = [];
    const pressure = {};
    let active, nextSample, priorPick, lastKill = 0, finalPair = null;
    let bossAt = null, bossEnd = null, killGap = 0, picked = null;
    const stats = fight(structuredClone(profile), stage, seed, policy, {
      check: args.check !== 'no', guided: true, abandonAt: 360,
      chooseCard(state, scores, choices) {
        if (active) {
          active.picks++;
          if (priorPick !== state.time) active.pauses++;
          priorPick = state.time;
        }
        if (choices.length || !advice) return;
        const first = advice(state);
        picked = first?.id;
        return first?.index;
      },
      observeTick(s, events) {
        if (!s.director.nextWave) return;
        const wave = s.wave.current;
        if (active?.wave !== wave) {
          if (active) active.duration = round(s.time - active.from);
          active = {
            wave, from: round(s.time), inherited: s.enemies.filter(e => !e.dead && e.hp > 0 && e.waveNum < wave).length,
            peak: 0, queue: 0, delay: 0, hits: 0, damaging: 0, wallDamage: 0, kills: 0, picks: 0, pauses: 0,
          };
          waves.push(active);
        }
        active.peak = Math.max(active.peak, s.enemies.length);
        active.queue = Math.max(active.queue, s.director.queue.length);
        if (s.director.queue.length) active.delay = Math.max(active.delay, round(s.time - s.director.queue[0].at));
        for (const e of events) {
          if (e.type === 'boss_spawn') bossAt = s.time;
          if (e.type === 'enemy_kill') {
            if (e.isBoss) bossEnd = s.time;
            if (lastKill > 0) killGap = Math.max(killGap, s.time - lastKill);
            lastKill = s.time;
            active.kills++;
          }
          if (e.type === 'wall_hit') {
            active.hits++;
            if (e.amount > 0) {
              active.wallDamage += e.amount;
              active.damaging++;
            }
          }
        }
        // This is time spent in attack stance. It is not an attribution of
        // damage to individual enemies. A tracked actor may miss or be blocked.
        nextSample ??= s.time;
        if (s.time + 1e-7 < nextSample) return;
        nextSample += .25;
        const alive = s.enemies.filter(e => !e.dead && e.hp > 0);
        for (const e of alive) {
          if (e.attacking) pressure[e.kind] = (pressure[e.kind] || 0) + .25;
        }
        if (wave === 20 && !s.director.queue.length && alive.length && alive.length <= 2) {
          finalPair ??= { since: round(s.time), kinds: alive.map(e => e.kind) };
        } else if (alive.length) finalPair = null;
      },
    });
    if (active) active.duration = round(stats.duration - active.from);
    const won = stats.result === 'victory';
    assert.ok(!stats.stalled, 'Stalled run S' + stage + ' seed ' + seed);
    assert.ok(!won || waves.length === 20);
    return {
      ...stats, waves, pressure, picked, killGap: round(killGap),
      bossLifetime: bossEnd == null || bossAt == null ? null : round(bossEnd - bossAt),
      tailAfterBoss: !won || bossEnd == null ? null : round(Math.max(0, stats.duration - bossEnd)),
      finalPair: !won || !finalPair ? null : { ...finalPair, seconds: round(Math.max(0, stats.duration - finalPair.since)) },
    };
  };
}

function summarize(entries) {
  const sum = key => entries.reduce((total, row) => total + Number(row[key] || 0), 0);
  const average = key => round(sum(key) / Math.max(1, entries.length));
  return {
    n: entries.length,
    wins: entries.filter(x => x.result === 'victory').length,
    stars: sum('stars'), medals: sum('medal'), checks: sum('checks'),
    coins: sum('coins'), exp: sum('exp'), meanSeconds: average('duration'),
    meanFirstKill: average('firstKill'), meanFirstPick: average('firstPick'),
    meanDrafts: average('drafts'), meanPauses: average('pauses'),
    peak: Math.max(0, ...entries.map(x => x.peak)),
    queueDelay: Math.max(0, ...entries.flatMap(x => x.waves.map(w => w.delay))),
    tailAfterBoss: Math.max(0, ...entries.map(x => x.tailAfterBoss || 0)),
  };
}

const reference = args.reference ? await simulator(args.reference) : null;
const current = await simulator(args.root || '.');
const runs = [];
mkdirSync(dirname(out), { recursive: true });
for (const kit of kits) {
  const directory = join(data, 'rebuilt-' + kit);
  const audit = read(join(directory, 'audit.json'));
  const start = runs.length;
  for (const r of audit) {
    const stage = r.stage;
    if (r.attempt !== 1 || !stages.has(stage)) continue;
    const profile = read(join(directory, 'S' + stage + '-1.json'));
    const seed = (Math.imul(r.seed, scale) + offset) >>> 0;
    const run = { kit, stage, seed };
    if (reference) run.before = reference(profile, stage, seed, r.policy);
    run.after = current(profile, stage, seed, r.policy);
    runs.push(run);
    if (runs.length % 10 === 0) console.log('Completed', runs.length, 'profiles through S' + stage);
  }
  const kitRuns = runs.slice(start);
  assert.ok(kitRuns.length > 0, 'No matching stages in rebuilt-' + kit);
  if (reference) console.log(kit, 'before', summarize(kitRuns.map(r => r.before)));
  console.log(kit, 'after', summarize(kitRuns.map(r => r.after)));
  writeFileSync(out, JSON.stringify(runs));
}
