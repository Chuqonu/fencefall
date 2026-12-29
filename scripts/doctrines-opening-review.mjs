// Re-run current first-pick advice, every alternative in the recorded
// losing hands, and held-out seeds against local advice-only variants.
// Inputs are fixed earned profiles. Never modify the running game or saves.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.base || !args.out) throw Error('Use --base=<frozen engine with advice variants> --out=<scratch>');
const base = resolve(args.base), out = resolve(args.out);
const local = path => import(pathToFileURL(resolve(base, path)).href);
const { fight } = await local('scripts/doctrines-sim.mjs');
const { startRun, step } = await local('src/engine.js');
const { openingAdvice } = await local('src/systems/opening-advice.js');
const { openingAdvice: half } = await local('src/systems/opener-half.js');
const { openingAdvice: full } = await local('src/systems/opener-full.js');
const methods = { current: openingAdvice, half, full };
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const root = resolve(args.profiles || resolve(base, 'restored'));
const offsets = (args.offsets || '33049,60013,89041').split(',').map(Number);
const records = [];
mkdirSync(out, { recursive: true });

for (const starter of ['yes', 'no']) {
  const dir = resolve(root, 'rebuilt-' + starter);
  for (const r of read(resolve(dir, 'audit.json'))) records.push({ ...r, starter, path: resolve(dir, r.file) });
}

function opening(record, offset) {
  const { stage, starter, plan, attempt } = record, seed = (record.seed + offset) >>> 0;
  const p = read(record.path);
  const state = startRun({ stage, seed, profile: p });
  while (state.phase === 'playing' && state.time < 26) step(state);
  if (state.phase !== 'draft') return null;
  const options = state.draft.options.map(c => c.id);
  const { gunVolleyBonus: volley, skillLevels } = state.metaStats;
  const proposals = Object.fromEntries(Object.entries(methods).map(([id, fn]) => [id, fn(state)?.id || null]));
  return { stage, starter, plan, attempt, seed, options, proposals, volley, gun: skillLevels.gun };
}

function run(record, hand, index) {
  const profile = read(record.path);
  const battle = fight(profile, record.stage, hand.seed, record.policy, {
    guided: true, check: true, abandonAt: 360,
    chooseCard(s, scores, cards) {
      if (cards.length) return;
      assert.deepEqual(s.draft.options.map(c => c.id), hand.options);
      if (index != null) return index;
      return scores.indexOf(Math.max(...scores));
    },
  });
  return {
    pick: battle.cards[0], result: battle.result, wave: battle.wave, duration: battle.duration,
    stars: battle.stars, hp: battle.minHp, medal: battle.medal, checks: battle.checks,
  };
}

function report(label, rows) {
  const outcomes = {};
  for (const id of Object.keys(rows[0]?.results || {})) {
    const wins = rows.filter(r => r.results[id].result === 'victory').length;
    const stars = rows.reduce((n, r) => n + r.results[id].stars, 0);
    const medals = rows.filter(r => r.results[id].medal).length;
    const gained = rows.filter(r => r.results.current.result !== 'victory' && r.results[id].result === 'victory').length;
    const lost = rows.filter(r => r.results.current.result === 'victory' && r.results[id].result !== 'victory').length;
    const changed = rows.filter(r => r.results.current.pick !== r.results[id].pick).length;
    outcomes[id] = { wins, stars, medals, gained, lost, changed };
  }
  console.log(label, rows.length, outcomes);
  writeFileSync(resolve(out, label + '.json'), JSON.stringify({ label, outcomes, rows }));
}

if (args.prior !== 'no') {
  const losses = records.filter(r => r.result !== 'victory');
  const matches = [];
  for (const r of losses) {
    const order = x => Math.abs(x.stage - r.stage);
    const other = records.filter(o => o.starter === r.starter && o.result === 'victory' && o.plan === r.plan
      && o.stage !== r.stage && !matches.includes(o)).sort((a, b) => order(a) - order(b) || a.stage - b.stage);
    if (other.length) matches.push(other[0]);
  }
  for (const [label, group] of [['failures', losses], ['nearby', matches]]) {
    const rows = [];
    for (const record of group) {
      const hand = opening(record, 0);
      assert.ok(hand);
      const original = run(record, hand, null);
      assert.equal(original.result, record.result);
      assert.equal(original.duration, record.duration);
      const picks = hand.options.map((id, i) => id === original.pick ? original : run(record, hand, i));
      const current = picks.find(x => x.pick === hand.proposals.current) || original;
      rows.push({ ...hand, results: { original, current }, picks, possible: picks.some(x => x.result === 'victory') });
    }
    report(label, rows);
  }
}

const first = records.filter(r => r.attempt === 1 && r.stage >= 95 && r.stage <= 210).sort((a, b) => a.stage - b.stage);
for (const offset of offsets) {
  const hands = [], rows = [];
  let actual = 0, checks = 0, counted = 0, offered = 0;
  for (const record of first) {
    const hand = opening(record, offset);
    if (!hand) continue;
    ++counted;
    if (!hand.options.includes('gun_volley')) continue;
    ++offered;
    if (hand.volley < 2 || hand.gun < 10) continue;
    hands.push(hand);
    if (new Set(Object.values(hand.proposals)).size === 1) continue;
    const results = {}, cache = new Map();
    for (const [id, target] of Object.entries(hand.proposals)) {
      if (!cache.has(target)) {
        const r = run(record, hand, target ? hand.options.indexOf(target) : null);
        ++actual;
        checks += r.checks;
        cache.set(target, r);
      }
      results[id] = cache.get(target);
    }
    rows.push({ ...hand, results });
  }
  const label = 'blind-' + offset;
  report(label, rows);
  writeFileSync(resolve(out, label + '-inputs.json'), JSON.stringify({ actual, checks, counted, offered, hands }));
}
