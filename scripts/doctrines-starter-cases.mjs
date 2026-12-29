// Offline snapshots for welcome-pack review. Do not change the claimed
// flag of any existing profile. A fresh fixture supplies synthetic inventory.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProfile } from '../src/state.js';
import { STARTER_PACK } from '../src/data/meta-catalog.js';
import {
  createGemItem, equipGem, previewStarterPack, claimStarterPack,
  GEM_BAG_LIMIT, MAX_CURRENCY_AMOUNT,
} from '../src/systems/progression.js';
import { validateProfile, exportSave } from '../src/storage.js';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.out) throw Error('Supply --out=<fixture folder>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const fresh = () => createProfile('zh', { nowMs: 1700000000000 });
const rows = [];
function save(label, p) {
  assert.ok(!p.starterClaimed && !p.accountCode);
  const initial = validateProfile(p);
  assert.ok(initial.ok);
  const target = initial.value;
  const expected = previewStarterPack(target);
  assert.ok(expected.ok);
  writeFileSync(resolve(out, label + '.json'), exportSave(target, null));
  const result = claimStarterPack(target, { expected, confirmed: true });
  assert.ok(result.ok);
  assert.deepEqual(result.rewards, expected.rewards);
  assert.equal(result.autoEquipped, expected.willEquip);
  assert.equal(claimStarterPack(target).reason, 'alreadyClaimed');
  assert.ok(validateProfile(target).ok);
  rows.push({ label, expected, actual: result.rewards });
  console.log(label, result.bonus, result.convertedCoins, result.willEquip, result.pageIndex);
}
save('fresh', fresh());
const legacy = fresh();
const item = createGemItem(legacy, STARTER_PACK.starterGem);
assert.ok(equipGem(legacy, 'helmet', 0, item.id).ok);
legacy.gems.activePageIndex = 1;
save('legacy-conflict', legacy);

const p = fresh();
for (let i = 0; i < p.gems.pages[0].sockets.mark.length; ++i) {
  const gem = createGemItem(p, STARTER_PACK.starterGem);
  assert.ok(equipGem(p, 'mark', i, gem.id).ok);
}
save('page-full', p);
while (p.gems.bag.length < GEM_BAG_LIMIT) createGemItem(p, { rarity: 'common', affixId: 'flat_atk' });
save('full', p);
p.currencies.coins = p.currency = MAX_CURRENCY_AMOUNT - 580;
save('partial', p);
for (const key of Object.keys(STARTER_PACK.currencies)) p.currencies[key] = MAX_CURRENCY_AMOUNT;
p.currency = p.currencies.coins;
save('capped', p);

if (args.start) {
  const source = JSON.parse(readFileSync(args.start, 'utf8'));
  save('returning', source.profile || source);
}
writeFileSync(resolve(out, 'index.json'), JSON.stringify(rows, null, 2));
