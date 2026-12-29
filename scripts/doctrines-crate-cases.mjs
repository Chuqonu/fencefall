// Local import fixtures for the supply screen. All accounts and rewards in
// this script are synthetic. Open a copy and leave the saved preview intact.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  createGemItem, createGearItem, GEAR_BAG_LIMIT, GEM_BAG_LIMIT,
  MAX_CURRENCY_AMOUNT, openSupplyCrate,
} from '../src/systems/progression.js';
import { validateProfile, exportSave } from '../src/storage.js';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.start || !args.out) throw Error('Supply --start=<synthetic save> and --out=<fixture folder>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const source = JSON.parse(readFileSync(args.start, 'utf8'));
const profile = validateProfile(source.profile || source);
assert.ok(profile.ok && !profile.value.accountCode && !profile.value.unlimitedDiamonds);
const rows = [];
for (const [label, gemFree, gearFree, keys, diamonds, room] of [
  ['full', 0, 0, 156, 31820], ['partial', 2, 3, 30, 1800],
  ['gems-only', 0, 10, 3, 1800], ['gear-only', 10, 0, 2, 1800],
  ['wallet-full', 0, 0, 30, 1800, 0], ['wallet-low', 5, 5, 29, 1800, 10],
  ['exact', 10, 10, 29, 1800], ['insufficient', 0, 0, 2, 179],
]) {
  const p = structuredClone(profile.value);
  assert.ok(p.gems.bag.length <= GEM_BAG_LIMIT - gemFree);
  assert.ok(p.gear.bag.length <= GEAR_BAG_LIMIT - gearFree);
  while (p.gems.bag.length < GEM_BAG_LIMIT - gemFree) createGemItem(p, { rarity: 'common', affixId: 'flat_atk' });
  while (p.gear.bag.length < GEAR_BAG_LIMIT - gearFree) createGearItem(p, { rarity: 'common', slot: 'helmet' });
  p.currencies.keys = keys;
  p.currencies.diamonds = diamonds;
  if (room !== undefined) {
    for (const k of ['coins', 'forgingStones', 'manuals', 'washSolvent']) p.currencies[k] = MAX_CURRENCY_AMOUNT - room;
    p.currency = p.currencies.coins;
  }
  assert.ok(validateProfile(p).ok);
  writeFileSync(resolve(out, label + '.json'), exportSave(p, null));
  const before = structuredClone(p.currencies);
  const receipt = openSupplyCrate(p, 'radiant', 10);
  const received = Object.fromEntries(Object.keys(before).map(k => [k, p.currencies[k] - before[k]]));
  const row = {
    label, gemFree, gearFree, keys, diamonds, room, paidWith: receipt.paidWith,
    reported: receipt.currencies, received, reason: receipt.reason,
    convertedGems: receipt.gems?.filter(g => g.autoConverted).length,
    salvagedGear: receipt.gear?.filter(g => g.autoSalvaged).length,
    lost: receipt.lost,
  };
  rows.push(row);
  console.log(label, row.paidWith || row.reason, received.coins, received.forgingStones, row.convertedGems, row.salvagedGear);
}
writeFileSync(resolve(out, 'index.json'), JSON.stringify(rows, null, 2));
