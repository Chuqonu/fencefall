// Paired careers without a starter pack or crate purchases. Each branch
// starts from scratch and makes only ordinary engine and progression calls.
// With --audit=yes, recompute purchase totals from already earned checkpoints.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProfile, setManualAim, triggerOverdrive } from '../src/engine.js';
import { getStageSpec, highestUnlockedStage } from '../src/data/expeditions.js';
import { getSlotReinforceCost, getSkillUpgradeCost, getBastionUpgradeCost } from '../src/data/meta-catalog.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import { getRematchStatus } from '../src/systems/rematch.js';
import { autoEquipBestGear, autoFillGemPage } from '../src/systems/progression.js';
import { validateProfile, exportSave } from '../src/storage.js';
import { fight } from './doctrines-sim.mjs';
import { invest, describe } from './doctrines-profile.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.out) throw Error('Supply --out=<checkpoint folder>');
const out = resolve(args.out);
const through = Number(args.through || 120);
const seed = Number(args.seed || 42);
const plans = (args.plans || 'rematch,ordinary,none').split(',');
assert.ok(Number.isInteger(through) && through >= 1 && through <= 200);
assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff);
mkdirSync(out, { recursive: true });
const emit = (name, data) => writeFileSync(resolve(out, name), typeof data === 'string' ? data : JSON.stringify(data));
const read = name => JSON.parse(readFileSync(resolve(out, name), 'utf8'));
const fresh = () => createProfile('zh', { nowMs: 1700000000000 });
const opportunities = [10, 20, 30, 40];
const summaries = [];

function spending(p) {
  const start = fresh();
  const categories = { gear: 0, skills: 0, wall: 0 };
  const spent = { coins: 0, manuals: 0, blueprints: 0, wallMats: 0 };
  function add(category, cost) {
    categories[category] += cost.coins;
    for (const [key, n] of Object.entries(cost)) spent[key] += n;
  }
  for (const [slot, level] of Object.entries(p.gear.slotLevels)) {
    for (let i = start.gear.slotLevels[slot]; i < level; ++i) add('gear', getSlotReinforceCost(i));
  }
  for (const [id, level] of Object.entries(p.skills)) {
    for (let i = start.skills[id]; i < level; ++i) add('skills', getSkillUpgradeCost(id, i));
  }
  for (let i = start.bastion.level; i < p.bastion.level; ++i) add('wall', getBastionUpgradeCost(i));
  const received = {};
  for (const key of Object.keys(spent)) {
    received[key] = spent[key] + p.currencies[key] - start.currencies[key];
    assert.ok(Number.isSafeInteger(received[key]) && received[key] >= 0);
  }
  return { categories, spent, received };
}

function control(s) {
  const view = getRematchStatus(s);
  const a = view?.active;
  if (!a) {
    if (s.manualAim?.active) setManualAim(s, false);
    if (s.overdrive.charge >= s.overdrive.maxCharge) triggerOverdrive(s);
    return;
  }
  if (a.duration - a.timeLeft < 1.8 || s.tick % 15) return;
  const open = a.offers.filter(q => q.ready);
  const chosen = open.find(q => !view.counts[q.id]) || open[0];
  if (chosen) setManualAim(s, true, chosen.x, chosen.y);
}

function equip(p, stage, attempt) {
  if (stage === 1) return;
  const spec = getStageSpec(stage);
  const expected = spec.advice?.doctrine || spec.frontier?.doctrine || 'breach';
  const id = DOCTRINE_IDS[(DOCTRINE_IDS.indexOf(expected) + attempt) % 3];
  assert.ok(configureDoctrine(p, { id, page: DOCTRINE_IDS.indexOf(id) }).ok);
  autoEquipBestGear(p);
  autoFillGemPage(p);
}

for (const plan of plans) {
  assert.ok(['none', 'ordinary', 'rematch'].includes(plan));
  if (args.audit === 'yes') {
    const saved = read(plan + '-save.json').profile;
    const check = validateProfile(saved);
    const prior = read(plan + '.json');
    assert.ok(check.ok && check.value.campaign.highestCleared === prior.summary.through);
    summaries.push({ ...prior.summary, purchases: spending(check.value) });
    continue;
  }
  let p = fresh();
  const investAll = () => invest(p, { buyCrates: false, safeSynthesis: true });
  investAll();
  const rows = [], pins = [], first = {};

  function game(stage, attempt, extra = false) {
    equip(p, stage, attempt);
    const before = describe(p);
    const key = (seed + 997 * stage + attempt * 1000003 + (extra ? 50000017 : 0)) >>> 0;
    const runId = ['study', stage, key, extra ? 'extra' : 'campaign'].join('-');
    const row = fight(p, stage, key, p.doctrines.active || 'balanced', {
      runId, rematch: extra && plan === 'rematch', guided: true, check: true, abandonAt: 300,
      control: extra ? control : undefined, overdrive: !extra,
    });
    const grant = p.settlementLedger[runId].rematch;
    if (grant?.isNew) pins.push({ stage, gemId: grant.gemId, reward: grant.reward });
    investAll();
    const valid = validateProfile(p);
    assert.ok(valid.ok);
    p = valid.value;
    const next = describe(p);
    const bag = p.gems.bag;
    const slots = Object.values(p.gems.pages[p.gems.activePageIndex].sockets).flat().filter(Boolean);
    const ids = new Set(bag.map(g => g.id));
    const cores = bag.filter(g => g.bucket === 'quint').length;
    for (const [k, ok] of Object.entries({
      oneCore: cores > 0, threeCores: cores >= 3, fullPage: slots.length === 18,
      opening: bag.some(g => g.affixId === 'opening_draft'), supreme: bag.some(g => g.rarity === 'supreme'),
    })) {
      if (ok && first[k] === undefined) first[k] = stage;
    }
    rows.push({
      plan, stage, attempt, extra, won: row.result === 'victory', wave: row.wave, seconds: row.duration,
      first: row.firstPick, cards: row.drafts, pauses: row.pauses, checks: row.checks, stars: row.stars,
      skill: row.skills, gunDamage: row.gun, health: row.minHp, route: row.plan, ready: grant?.achieved || false,
      boosts: row.od, medal: row.medal, coins: row.coins, before, next, slots: slots.length, cores,
      preserved: pins.filter(x => ids.has(x.gemId)).length, onPage: pins.filter(x => slots.includes(x.gemId)).length,
    });
    return row.result === 'victory';
  }

  function checkpoint(stage) {
    const normal = rows.filter(r => !r.extra);
    const extra = rows.filter(r => r.extra);
    const sum = (xs, k) => xs.reduce((a, r) => a + r[k], 0);
    const avg = (xs, k) => +(sum(xs, k) / xs.length).toFixed(2);
    const waves = [21, 41, 81, 101].map(n => {
      const section = normal.filter(x => x.stage >= n && x.stage < n + 20);
      return !section.length ? null : {
        from: n, n: section.length, first: avg(section, 'first'), seconds: avg(section, 'seconds'),
        hp: avg(section, 'health'), losses: section.filter(x => !x.won).length,
      };
    }).filter(Boolean);
    const summary = {
      plan, seed, through: stage, first, battles: rows.length, losses: normal.filter(r => !r.won).length,
      extra: extra.length, qualified: pins.length, extraTime: Math.round(sum(extra, 'seconds')), earned: sum(rows, 'coins'),
      normalTime: Math.round(sum(normal, 'seconds')), checks: sum(rows, 'checks'), waves,
      kept: rows.at(-1).preserved, equipped: rows.at(-1).onPage, ...describe(p), purchases: spending(p),
    };
    emit(plan + '.json', { summary, pins, rows });
    emit(plan + '-save.json', exportSave(p, null));
    console.log(plan, stage, summary.battles, summary.losses, summary.qualified, summary.kept, summary.equipped, first);
    return summary;
  }

  for (let n = 1; n <= through; ++n) {
    assert.ok(highestUnlockedStage(p) >= n);
    let won = false;
    for (let i = 0; i < 10 && !won; ++i) won = game(n, i);
    assert.ok(won, 'failed ' + n);
    if (plan !== 'none' && opportunities.includes(n)) game(n, 0, true);
    if (n % 10 === 0 || n === through) {
      const summary = checkpoint(n);
      if (n === through) summaries.push(summary);
    }
  }
}
emit(args.audit === 'yes' ? 'audit.json' : 'summary.json', summaries);
