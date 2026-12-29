// Reconcile actual campaign ledgers and give the remaining materials a
// price in actions that already exist. No simulated income is added here.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SKILL_IDS, GEAR_SLOTS } from '../src/shared.js';
import { GEM_AFFIX_IDS, COMMANDER_MAX_LEVEL, getSkillMaxMetaLevel } from '../src/data/meta-catalog.js';
import {
  getStageBaseRewards, computeMetaStats, upgradeSkill, getDoctrineRewardSources, applyTargetWash,
  equipGearItem, forgeGearSlot, getSavedGearRoutes,
} from '../src/systems/progression.js';
import { validateProfile, exportSave } from '../src/storage.js';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.out || !args.careers) throw Error('Supply --out=<scratch> and --careers=<earned save directory>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (file, data) => writeFileSync(resolve(out, file), data);
const result = [];
const balance = p => structuredClone(p.currencies);
const difference = (before, after) => Object.fromEntries(Object.keys(before).map(key => [key, before[key] - after[key]]));
const stats = p => {
  const s = computeMetaStats(p);
  return {
    power: s.combatPower, attack: s.baseAtk, crit: s.critChance, criticalDamage: +s.critDamage.toFixed(3),
    expectedCritMultiplier: +(1 + s.critChance * (s.critDamage - 1)).toFixed(3),
  };
};

function capReport(rows) {
  const first = (field, n) => rows.find(r => r.after[field] >= n)?.stage;
  const capped = rows.filter(r => r.before.commander === COMMANDER_MAX_LEVEL);
  assert.ok(capped.every(r => r.exp === 0));
  const unusedBaseXP = capped.filter(r => r.result === 'victory')
    .reduce((n, r) => n + Math.round(getStageBaseRewards(r.stage).exp * [1, 1, 1.1, 1.25][r.stars]), 0);
  const affordable = amount => rows.find(r => r.stage >= 200 && r.after.coins >= amount)?.stage;
  return {
    firstCommanderMax: first('commander', COMMANDER_MAX_LEVEL), firstWallMax: first('wall', 120),
    firstSlotsMax: first('meanSlot', 150), battlesAtMax: capped.length, unusedBaseXP,
    affordable120k: affordable(120000), affordable350k: affordable(350000),
  };
}

function audit(label, source, log) {
  const clean = validateProfile(source);
  assert.ok(clean.ok);
  const original = clean.value;
  const p = structuredClone(original);
  const summary = { label, stage: p.campaign.highestCleared, before: stats(p), initial: balance(p) };
  if (log) summary.levels = capReport(log.rows);
  let upgrades = 0;
  for (const id of SKILL_IDS) {
    const maximum = getSkillMaxMetaLevel(id);
    while (p.skills[id] < maximum) {
      const action = upgradeSkill(p, id);
      assert.ok(action.ok, id + ' ' + action.reason);
      ++upgrades;
    }
    assert.equal(upgradeSkill(p, id).reason, 'maxLevel');
  }
  summary.skills = { upgrades, after: stats(p), spent: difference(summary.initial, balance(p)), wallet: balance(p) };
  assert.ok(validateProfile(p).ok);
  write(label + '-research.json', exportSave(p, null));

  const missing = () => GEM_AFFIX_IDS.filter(id => !p.gems.bag.some(g => g.rarity === 'supreme' && g.affixId === id));
  const needed = missing();
  const crafted = [];
  const wallet = balance(p);
  for (const affixId of needed) {
    const sources = getDoctrineRewardSources(p, { affixId, minRarity: 'supreme' });
    const expected = sources.wash?.offer;
    if (!expected || expected.reason || expected.remainingAtTier <= expected.pendingAtTier) continue;
    const paid = applyTargetWash(p, { gemId: expected.gemId, affixId, expected });
    assert.ok(paid.ok && paid.locked);
    crafted.push({ affixId, from: expected.oldAffixId, route: expected.routeId });
  }
  assert.equal(missing().length + crafted.length, needed.length);
  summary.targets = { needed, crafted, remaining: missing(), spent: difference(wallet, balance(p)) };
  assert.ok(validateProfile(p).ok);
  write(label + '-craft.json', exportSave(p, null));

  const loose = p.gear.bag.filter(item => !item.locked && !item.setId && !item.imprint
    && !getSavedGearRoutes(p, item.id).length && p.gear.equipped[item.slot] !== item.id && item.rarity === 'mythic');
  const equipped = { ...p.gear.equipped };
  const funds = balance(p);
  let forged = 0;
  for (const item of loose) {
    assert.ok(equipGearItem(p, item.id).ok);
    const forge = forgeGearSlot(p, item.slot);
    if (!forge.ok) {
      assert.ok(['insufficientCoins', 'insufficientForgingStones'].includes(forge.reason));
      break;
    }
    assert.equal(item.rarity, 'supreme');
    ++forged;
  }
  for (const slot of GEAR_SLOTS) if (equipped[slot]) assert.ok(equipGearItem(p, equipped[slot]).ok);
  assert.deepEqual(p.gear.equipped, equipped);
  summary.forge = { looseMythics: loose.length, forged, spent: difference(funds, balance(p)), wallet: balance(p) };
  assert.ok(validateProfile(p).ok);
  write(label + '-forge.json', exportSave(p, null));
  result.push(summary);
  console.log(label, 'levels', upgrades, 'new effects', crafted.length, 'still missing', summary.targets.remaining.join(','),
    'forged', forged, 'coins', p.currencies.coins, 'stones', p.currencies.forgingStones);
}

for (const starter of ['yes', 'no']) {
  const label = 'starter-' + starter;
  const file = resolve(args.careers, label, 'advised-42');
  audit(label, read(file + '-profile.json'), read(file + '.json'));
}
if (args.full) audit('collection', read(resolve(args.full)).profile, null);
write('summary.json', JSON.stringify(result, null, 2));
