// Paired holdout for auto-equip scoring. Neither build receives generated
// replacement items. Both use the same drops from a two-star income model,
// keeping all parts instead of turning spare parts into upgrade currency.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GEAR_SLOTS, TOTAL_STAGES } from '../src/shared.js';
import { DOCTRINE_IDS, DOCTRINES, configureDoctrine } from '../src/systems/doctrines.js';
import {
  autoEquipBestGear, autoFillGemPage, computeMetaStats, equipGearItem, getGearItemScore,
  previewAutoEquipGear, restoreAutoEquipGear,
} from '../src/systems/progression.js';
import { fight, syntheticStarts } from './doctrines-sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((s) => s.replace(/^--/, '').split('=')));
const stages = (args.stages || '10,50,100,150,175,190,199,200,206,214,222,243,249,260').split(',').map(Number);
const seeds = (args.seeds || '29,60,91,122,153').split(',').map(Number);
const out = resolve(args.out || '../scratch/progression/gear-holdout');
assert.ok(stages.every((n) => Number.isInteger(n) && n > 1 && n <= TOTAL_STAGES));
assert.ok(seeds.every(Number.isInteger));
mkdirSync(out, { recursive: true });

function hits(item, id) {
  const wanted = DOCTRINES[id].gearStats;
  return item.subAffixes.filter((affix) => wanted.includes(affix.stat)).length;
}

// Before the fit experiment every part with a matching stat gained 135
// score, irrespective of grade or how much the build had already grown.
function priorScore(item, id) {
  return getGearItemScore(item) + 135 * hits(item, id);
}

function oldChoice(p, id) {
  for (const slot of GEAR_SLOTS) {
    const current = p.gear.equipped[slot];
    let best = p.gear.bag.find((item) => item.id === current);
    for (const part of p.gear.bag) {
      if (part.slot !== slot || priorScore(part, id) <= priorScore(best, id)) continue;
      best = part;
    }
    if (best.id !== current) assert.ok(equipGearItem(p, best.id).ok);
  }
}

function newChoice(p) {
  const initial = { ...p.gear.equipped };
  const quote = previewAutoEquipGear(p, { mode: 'route' });
  if (!quote.ok) {
    assert.equal(quote.reason, 'already_optimal');
    return;
  }
  const result = autoEquipBestGear(p, { mode: 'route', expected: quote });
  assert.ok(result.ok);
  assert.deepEqual(quote.after, computeMetaStats(p));
  assert.ok(restoreAutoEquipGear(p, result).ok);
  assert.deepEqual(p.gear.equipped, initial);
  assert.ok(autoEquipBestGear(p, { mode: 'route', expected: quote }).ok);
}

const rows = [];
let actualFights = 0;
for (const seed of seeds) {
  const starts = syntheticStarts(stages, seed, 2, { keepGear: true });
  for (const stage of stages) {
    const profile = starts.get(stage);
    const matches = new Map();
    for (const id of DOCTRINE_IDS) {
      for (const version of ['prior', 'matched']) {
        const p = structuredClone(profile);
        assert.ok(configureDoctrine(p, { id }).ok);
        autoFillGemPage(p);
        if (version === 'matched') newChoice(p);
        else oldChoice(p, id);
        const parts = GEAR_SLOTS.map((slot) => p.gear.bag.find((g) => g.id === p.gear.equipped[slot]));
        const gear = parts.map((item) => item.id);
        const targeted = parts.reduce((sum, item) => sum + hits(item, id), 0);
        const stats = computeMetaStats(p);
        const key = JSON.stringify([id, gear]);
        const reused = matches.has(key);
        if (!reused) {
          matches.set(key, fight(p, stage, seed, 'balanced', { check: args.check === 'yes', abandonAt: 360 }));
          actualFights++;
        }
        const run = matches.get(key);
        rows.push({
          seed, stage, id, version, candidates: profile.gear.bag.length,
          targeted, gear, reused, attack: stats.baseAtk, hp: stats.wallMaxHp,
          power: stats.combatPower, crit: stats.critChance, gunDmgPct: stats.gunDmgPct,
          outcome: run.result, duration: run.duration, minHp: run.minHp, wave: run.wave, gun: run.gun,
        });
      }
    }
    console.log(seed, stage, matches.size, 'distinct builds');
  }
  writeFileSync(resolve(out, 'gear.json'), JSON.stringify({ stages, seeds, actualFights, rows }));
}
console.log('Unique fights', actualFights);
