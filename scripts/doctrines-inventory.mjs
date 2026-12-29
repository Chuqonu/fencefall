// Offline stress cases for inventory UI and migration. These are deliberately
// constructed fixtures, not examples of rewards earned on a real account.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProfile } from '../src/state.js';
import { RARITIES } from '../src/shared.js';
import { GEM_AFFIX_IDS, getGemAffixValue } from '../src/data/meta-catalog.js';
import { DOCTRINE_IDS, configureDoctrine } from '../src/systems/doctrines.js';
import { setBlueprint } from '../src/systems/blueprints.js';
import {
  GEM_BAG_LIMIT, GEAR_BAG_LIMIT, MAX_CURRENCY_AMOUNT, createGemItem, createGearItem,
  washGem, autoFillGemPage, previewGemFit, previewGemSynthesis, previewGemRecycle,
  getPatrolPendingRewards, getTrialRewardPreview, claimIdlePatrol,
} from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const out = resolve(args.out || '../scratch/progression/inventory');
const nowMs = 1700000000000;
mkdirSync(out, { recursive: true });
const rows = [];
function fixture(stage = 210) {
  const p = createProfile('zh', { nowMs });
  p.commander.level = Math.min(150, stage + 2);
  p.campaign.highestCleared = p.campaign.selectedStage = stage;
  p.settings.expedition = 'stage_' + stage;
  for (let i = 1; i <= stage; ++i) {
    p.campaign.firstCleared['stage_' + i] = true;
    p.campaign.stars['stage_' + i] = 3;
  }
  p.currencies.washSolvent = 150;
  p.currencies.coins = p.currency = 200000;
  p.metaRng = 123456;
  return p;
}
function emit(name, p) {
  const canonical = validateProfile(p);
  assert.ok(canonical.ok);
  const raw = exportSave(canonical.value, null);
  const map = new Map();
  const reread = importSave(raw, {
    getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k),
  });
  assert.ok(reread.ok);
  const { profile } = reread;
  assert.deepEqual(profile.gems, canonical.value.gems);
  assert.deepEqual(profile.patrol, canonical.value.patrol);
  const q = previewGemRecycle(profile);
  const s = previewGemSynthesis(profile);
  const fit = previewGemFit(profile);
  const patrol = getPatrolPendingRewards(profile, nowMs + 24 * 3600_000);
  rows.push({
    name, gems: p.gems.bag.length, parts: p.gear.bag.length,
    fit: fit.gemsChanged, synthesis: s.count, recycled: q.count, coins: q.coins,
    lost: q.lostCoins, gemConversions: patrol.gemOverflowCount, partConversions: patrol.gearOverflowCount,
  });
  writeFileSync(resolve(out, name + '.json'), raw);
}
function populate(p, count) {
  for (let i = 0; i < count; ++i) {
    const affixId = GEM_AFFIX_IDS[i % GEM_AFFIX_IDS.length];
    const legal = RARITIES.filter((r) => getGemAffixValue(affixId, r) !== null);
    const rarity = legal[Math.floor(i / GEM_AFFIX_IDS.length) % legal.length];
    const g = createGemItem(p, { affixId, rarity });
    if (i % 53 === 0) g.locked = true;
    else if (i % 67 === 0 && ['epic', 'legendary', 'mythic', 'supreme'].includes(rarity)) {
      washGem(p, g.id, { previewOnly: true });
    }
  }
  for (const [page, id] of DOCTRINE_IDS.entries()) {
    assert.ok(configureDoctrine(p, { id, page }).ok);
    assert.ok(setBlueprint(p, { id: ['gun_cryo_bullet', 'combo_energy_amp', 'combo_drone_blade'][page] }).ok);
    autoFillGemPage(p);
  }
}
const early = fixture(5);
for (let i = 0; i < 3; ++i) createGemItem(early, { affixId: 'gun_volley', rarity: 'rare' });
emit('early-volley', early);

const single = fixture(300);
for (let i = 0; i < GEM_BAG_LIMIT; ++i) createGemItem(single, { rarity: 'supreme', affixId: 'crit_rate' });
single.currency = single.currencies.coins = MAX_CURRENCY_AMOUNT;
emit('single-capped', single);

const mixed = fixture();
populate(mixed, GEM_BAG_LIMIT);
while (mixed.gear.bag.length < GEAR_BAG_LIMIT) createGearItem(mixed, { rarity: 'legendary' });
emit('mixed-full', mixed);

const room = fixture();
populate(room, GEM_BAG_LIMIT - 1);
while (room.gear.bag.length < GEAR_BAG_LIMIT - 1) createGearItem(room, { rarity: 'epic' });
assert.ok(claimIdlePatrol(room, nowMs + 10799999).ok);
assert.ok(getTrialRewardPreview(room, 210));
emit('one-space', room);
console.table(rows);
writeFileSync(resolve(out, 'cases.json'), JSON.stringify(rows, null, 2));
