// Meta gear, slot reinforcements, and 30-socket gems flow cleanly from profile
// into live run metaStats and Primary Firearm (hero) stats, and every gem / sub-affix
// renders clear, value-preserving bilingual copy in both en and zh.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {prepare} from '../src/engine.js';
import {getGunStats, getHeroStats} from '../src/systems/hero.js';
import {
  GEAR_SUB_AFFIXES,
  GEM_AFFIXES,
  RARITIES,
  getGemAffixValue,
} from '../src/data/meta-catalog.js';
import {
  computeMetaStats,
  createGearItem,
  createGemItem,
  equipGearItem,
  equipGem,
  reinforceGearSlot,
  upgradeBastion,
} from '../src/systems/progression.js';
import {formatGemEffect, formatSubAffix} from '../src/i18n.js';

function heroUnit(state) {
  const unit = state.slots.map(slot => slot.unit).find(u => u && (u.kind === 'hero' || u.type === 'hero'));
  assert.ok(unit, 'run starts with an anchored hero');
  return unit;
}

test('CDR, Crit, Volley, Pierce gems and higher-tier gear scale live Primary Firearm stats on a started run', () => {
  const plainProfile = createProfile('en');
  const plain = createRun({seed: 21, difficulty: 'normal', stage: 1, profile: plainProfile, runId: 'gear-plain'});
  prepare(plain);

  const gearedProfile = createProfile('en');
  gearedProfile.commander.level = 10;
  gearedProfile.currencies.coins = 50000;
  gearedProfile.currency = 50000;
  gearedProfile.currencies.blueprints = 200;
  gearedProfile.currencies.wallMats = 200;

  // Equip T4 Legendary gloves + reinforce slot
  const gloves = createGearItem(gearedProfile, {slot: 'gloves', tier: 4, rarity: 'legendary', rng: () => 0.3});
  assert.equal(equipGearItem(gearedProfile, gloves.id).ok, true);
  for (let i = 0; i < 5; i += 1) {
    assert.equal(reinforceGearSlot(gearedProfile, 'gloves').ok, true);
  }

  // Upgrade Bastion for extra Wall HP / DR
  for (let i = 0; i < 4; i += 1) {
    assert.equal(upgradeBastion(gearedProfile).ok, true);
  }

  // Socket authentic core gems: skill_cdr (helmet), crit_rate (helmet), gun_volley (armor), gun_pierce (gloves)
  const cdrGem = createGemItem(gearedProfile, {slot: 'helmet', rarity: 'epic', affixId: 'skill_cdr'});
  const critGem = createGemItem(gearedProfile, {slot: 'helmet', rarity: 'legendary', affixId: 'crit_rate'});
  const volleyGem = createGemItem(gearedProfile, {slot: 'armor', rarity: 'legendary', affixId: 'gun_volley'});
  const pierceGem = createGemItem(gearedProfile, {slot: 'gloves', rarity: 'epic', affixId: 'gun_pierce'});

  assert.equal(equipGem(gearedProfile, 'helmet', 0, cdrGem.id).ok, true);
  assert.equal(equipGem(gearedProfile, 'helmet', 1, critGem.id).ok, true);
  assert.equal(equipGem(gearedProfile, 'armor', 0, volleyGem.id).ok, true);
  assert.equal(equipGem(gearedProfile, 'gloves', 0, pierceGem.id).ok, true);

  const geared = createRun({seed: 21, difficulty: 'normal', stage: 1, profile: gearedProfile, runId: 'gear-boosted'});
  prepare(geared);

  const plainMeta = computeMetaStats(plainProfile);
  const gearedMeta = computeMetaStats(gearedProfile);
  assert.ok(gearedMeta.baseAtk > plainMeta.baseAtk, 'gear + reinforcement raised baseAtk');
  assert.ok(gearedMeta.wallMaxHp > plainMeta.wallMaxHp, 'bastion raised wallMaxHp');
  assert.ok(gearedMeta.cdr > 0, 'CDR gem applied');
  assert.ok(gearedMeta.critChance > plainMeta.critChance, 'Crit gem applied');
  assert.equal(gearedMeta.gunVolleyBonus, 1, 'Armor Volley+1 gem applied');
  assert.equal(gearedMeta.gunPierceBonus, 1, 'Gloves Pierce+1 gem applied');

  const plainGun = getGunStats(plain);
  const gearedGun = getGunStats(geared);
  assert.ok(gearedGun.fireInterval < plainGun.fireInterval, `CDR lowered fire interval (${gearedGun.fireInterval} < ${plainGun.fireInterval})`);
  assert.equal(gearedGun.volleyCount, plainGun.volleyCount + 1, 'Armor gem added +1 parallel volley');
  assert.equal(gearedGun.pierce, plainGun.pierce + 1, 'Gloves gem added +1 gun pierce');
  assert.ok(gearedGun.critChance > plainGun.critChance, 'Crit gem raised gun critChance');

  const plainHero = getHeroStats(heroUnit(plain), plain);
  const gearedHero = getHeroStats(heroUnit(geared), geared);
  assert.ok(gearedHero.interval < plainHero.interval);
  assert.ok(gearedHero.damage > plainHero.damage);
  assert.equal(geared.fence.maxHp, gearedMeta.wallMaxHp);
  assert.ok(geared.fence.maxHp > plain.fence.maxHp);
});

test('all 36 gem affixes and 12 gear sub-affixes have clear bilingual text and formatted values', () => {
  const affixes = Object.values(GEM_AFFIXES);
  assert.equal(affixes.length, 36);

  for (const spec of affixes) {
    assert.equal(typeof spec.name?.en, 'string', `${spec.id} en name`);
    assert.equal(typeof spec.name?.zh, 'string', `${spec.id} zh name`);
    assert.ok(spec.name.en.trim().length > 0, `${spec.id} en name non-empty`);
    assert.ok(spec.name.zh.trim().length > 0, `${spec.id} zh name non-empty`);
    assert.equal(typeof spec.desc?.en, 'string', `${spec.id} en desc`);
    assert.equal(typeof spec.desc?.zh, 'string', `${spec.id} zh desc`);
    assert.ok(spec.desc.en.trim().length > 0, `${spec.id} en desc non-empty`);
    assert.ok(spec.desc.zh.trim().length > 0, `${spec.id} zh desc non-empty`);
    assert.ok(Array.isArray(spec.eligibleSlots) && spec.eligibleSlots.length > 0, `${spec.id} eligibleSlots`);

    // Find first legal rarity for this affix and verify formatGemEffect in both languages
    const validRarity = RARITIES.find((r) => getGemAffixValue(spec.id, r) !== null);
    assert.ok(validRarity, `${spec.id} has at least one valid rarity`);
    const val = getGemAffixValue(spec.id, validRarity);
    const enFmt = formatGemEffect(spec.id, val, 'en');
    const zhFmt = formatGemEffect(spec.id, val, 'zh');
    assert.ok(typeof enFmt === 'string' && enFmt.length > 0 && !enFmt.includes(spec.id), `${spec.id} en format: ${enFmt}`);
    assert.ok(typeof zhFmt === 'string' && zhFmt.length > 0 && !zhFmt.includes(spec.id), `${spec.id} zh format: ${zhFmt}`);
  }

  assert.equal(GEAR_SUB_AFFIXES.length, 12);
  for (const sub of GEAR_SUB_AFFIXES) {
    assert.ok(sub.name?.en?.trim().length > 0, `${sub.id} en name`);
    assert.ok(sub.name?.zh?.trim().length > 0, `${sub.id} zh name`);
    const sample = {id: sub.id, stat: sub.stat, value: sub.values[3]};
    const enSub = formatSubAffix(sample, 'en');
    const zhSub = formatSubAffix(sample, 'zh');
    assert.ok(enSub.includes('+'), `${sub.id} en formatted value: ${enSub}`);
    assert.ok(zhSub.includes('+'), `${sub.id} zh formatted value: ${zhSub}`);
  }
});
