// Offline UI fixtures only, no network clients and no player data.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProfile } from '../src/state.js';
import { GEAR_SUB_AFFIXES, RARITY_INDEX } from '../src/data/meta-catalog.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import {
  GEAR_BAG_LIMIT, getGearExchangeInventory, getGearExchangeOptions, previewGearExchange, applyGearExchange,
  createGearItem, equipGearItem, previewDoctrineLoadout, saveDoctrineLoadout, previewImprint, applyImprint,
} from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';
const options = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!options.out) throw Error('Use --out=<local test fixtures>');
const out = resolve(options.out);
mkdirSync(out, { recursive: true });
const rows = [];

function create(stage = 300) {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.selectedStage = p.campaign.highestCleared = stage;
  p.settings.expedition = 'stage_' + stage;
  p.commander.level = 150;
  p.skills.gun = 30;
  p.bastion.level = 120;
  for (const slot of Object.keys(p.gear.slotLevels)) p.gear.slotLevels[slot] = 150;
  for (let n = 1; n <= stage; n++) {
    p.campaign.firstCleared['stage_' + n] = true;
    p.campaign.stars['stage_' + n] = 2;
  }
  p.currency = p.currencies.coins = 350000;
  Object.assign(p.currencies, { blueprints: 720, forgingStones: 180 });
  assert.ok(configureDoctrine(p, { id: 'breach', page: 0 }).ok);
  return p;
}
function part(p, ids, slot = 'helmet', rarity = 'supreme') {
  const item = createGearItem(p, { rarity, slot });
  item.subAffixes = ids.map(index => {
    const mod = GEAR_SUB_AFFIXES[index];
    return { id: mod.id, stat: mod.stat, value: mod.values[RARITY_INDEX[rarity]] };
  });
  return item;
}
function save(name, p, extra = {}) {
  const valid = validateProfile(p);
  assert.ok(valid.ok, name + ': ' + valid.reason);
  const text = exportSave(valid.value, null);
  const data = new Map();
  const loaded = importSave(text, {
    getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k),
  });
  assert.ok(loaded.ok, name + ' ' + loaded.reason);
  assert.deepEqual(valid.value.gear, loaded.profile.gear);
  writeFileSync(resolve(out, name + '.json'), text);
  const table = getGearExchangeInventory(loaded.profile);
  assert.ok(table.ok);
  const line = { name, available: table.available, ready: table.ready, ...extra };
  rows.push(line);
  console.log(name, line.available, line.ready, extra.target || '');
}
function engrave(p, itemIds, setId) {
  const expected = previewImprint(p, { itemIds, setId });
  assert.ok(expected.ok, expected.reason);
  assert.ok(applyImprint(p, { itemIds, setId, expected }).ok);
}

const p = create();
const target = part(p, [6, 5, 4]);
const high = part(p, [0, 1, 2]);
const alternate = part(p, [0, 8, 9]);
const locked = part(p, [0, 7, 8]);
locked.locked = true;
const saved = part(p, [0, 7, 9]);
assert.ok(equipGearItem(p, saved.id).ok);
const blueprint = previewDoctrineLoadout(p, { id: 'arc' });
assert.ok(saveDoctrineLoadout(p, { id: 'arc', expected: blueprint }).ok);
const imprinted = part(p, [0, 1, 5]);
assert.ok(equipGearItem(p, imprinted.id).ok);
engrave(p, [imprinted.id], 'tesla_grid');
const native = part(p, [0, 3, 7]);
native.setId = 'tempest_recon';
const active = part(p, [3, 4, 5]);
const armor = part(p, [0, 1, 2], 'armor');
assert.ok(equipGearItem(p, active.id).ok);
assert.ok(equipGearItem(p, armor.id).ok);
engrave(p, [active.id, armor.id], 'vanguard_ballistics');

const menu = getGearExchangeOptions(p, target.id);
const option = menu.alternatives.find(x => x.index === 0 && x.affixId === 'sub_gun_dmg');
assert.equal(option.donorCount, 2);
assert.equal(option.choice.donorId, alternate.id);
const expected = previewGearExchange(p, option.choice);
assert.ok(expected.ok && expected.affordable && expected.lostSets.length === 1);
const detail = { target: target.id, donors: [high.id, alternate.id], default: alternate.id, locked: locked.id,
  saved: saved.id, marked: imprinted.id, native: native.id, active: active.id, preview: option.choice };
save('choose', p, detail);
const short = structuredClone(p);
short.currency = --short.currencies.coins;
save('short', short, detail);
const swapped = applyGearExchange(p, { ...option.choice, expected });
assert.ok(swapped.ok);
save('after', p, { ...detail, refund: false });

for (const stage of [239, 240, 259, 260]) {
  const q = create(stage);
  for (const rarity of ['mythic', 'supreme']) {
    part(q, [4, 5, 6], 'helmet', rarity);
    part(q, [0, 1, 2], 'helmet', rarity);
  }
  save('gate-' + stage, q);
}

const undo = create();
const loose = part(undo, [6, 7, 8]);
const upgrade = part(undo, [0, 1, 2]);
part(undo, [4, 5, 9]);
assert.ok(equipGearItem(undo, loose.id).ok);
save('before-fit', undo, { target: loose.id, preferred: upgrade.id });
const dense = create();
while (dense.gear.bag.length < GEAR_BAG_LIMIT) createGearItem(dense, { rarity: 'supreme', slot: 'helmet' });
save('single-slot-512', dense);
if (options.careers) {
  for (const starter of ['yes', 'no']) {
    const real = JSON.parse(readFileSync(resolve(options.careers, 'starter-' + starter, 'advised-42-profile.json')));
    save('earned-' + starter, real);
  }
}
writeFileSync(resolve(out, 'index.json'), JSON.stringify(rows, null, 2));
