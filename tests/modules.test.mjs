import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_SKILL_IDS,
  BASE_TYPES,
  CURRENCIES,
  DAMAGE_TYPES,
  GEAR_SLOTS,
  RARITIES,
  SKILL_IDS,
  TOTAL_STAGES,
} from '../src/shared.js';
import {SKILLS, DRAFT_CARDS} from '../src/data/skills.js';
import {ENEMIES, ENEMY_KINDS, REGULAR_ENEMY_KINDS, BOSS_KINDS} from '../src/data/enemies.js';
import {CHAPTERS, STAGE_ORDER} from '../src/data/expeditions.js';
import {GEAR_SLOT_INFO, GEM_AFFIXES, RARITY_INFO, WALL_SKILLS} from '../src/data/meta-catalog.js';
import {TOWERS} from '../src/data/towers.js';
import {formatNum, t} from '../src/i18n.js';

test('v6 1:1 skill, enemy, campaign, and meta catalogs are cleanly defined with zero harvest/PvZ types', () => {
  assert.equal(SKILL_IDS.length, 14);
  assert.equal(SKILL_IDS[0], 'gun');
  assert.equal(ACTIVE_SKILL_IDS.length, 13);
  assert.equal(DAMAGE_TYPES.length, 6);
  assert.equal(GEAR_SLOTS.length, 6);
  assert.equal(RARITIES.length, 7);
  assert.equal(CURRENCIES.length, 8);
  assert.equal(TOTAL_STAGES, 300);
  assert.equal(STAGE_ORDER.length, TOTAL_STAGES);
  assert.equal(CHAPTERS.length, 30);
  assert.equal(REGULAR_ENEMY_KINDS.length, 18);
  assert.equal(BOSS_KINDS.length, 11);
  assert.equal(ENEMY_KINDS.length, 30);
  assert.ok(DRAFT_CARDS.length >= 100);
  assert.equal(WALL_SKILLS.length, 10);

  // Backwards-compat turret shim keeps 6 base entries with zero harvest/PvZ types
  assert.equal(BASE_TYPES.length, 6);
  assert.equal(BASE_TYPES.includes('harvest'), false);
  for (const type of BASE_TYPES) {
    assert.ok(TOWERS[type], `TOWERS.${type}`);
    assert.equal(typeof TOWERS[type].name.en, 'string');
    assert.equal(typeof TOWERS[type].name.zh, 'string');
  }
});

test('interface and dynamic catalog strings exist in Chinese and English', () => {
  assert.equal(t('zh', 'title'), '最后一道防线');
  assert.equal(t('en', 'title'), 'Fencefall');
  assert.equal(t('en', 'play'), 'Deploy');
  assert.equal(t('zh', 'play'), '出击');
  assert.notEqual(t('en', 'missing-key'), undefined);
  assert.equal(t('en', 'missing-key'), 'missing-key');

  const coreKeys = [
    'subtitle', 'tabBattle', 'tabArmory', 'tabSkills', 'tabBastion', 'tabCodex',
    'campaignTitle', 'stageIntel', 'patrolTitle', 'starterPackTitle', 'chooseOneOfThree',
    'roulette5', 'victory', 'defeat', 'abandoned', 'duplicateAffixInSlot', 'legacyRunReset',
  ];
  for (const key of coreKeys) {
    const en = t('en', key);
    const zh = t('zh', key);
    assert.ok(typeof en === 'string' && en.length > 0 && en !== key, `en.${key}`);
    assert.ok(typeof zh === 'string' && zh.length > 0 && zh !== key, `zh.${key}`);
  }

  for (const sid of SKILL_IDS) {
    assert.ok(SKILLS[sid], `SKILLS.${sid}`);
    assert.notEqual(t('en', `skill.${sid}.name`), `skill.${sid}.name`);
    assert.notEqual(t('zh', `skill.${sid}.name`), `skill.${sid}.name`);
  }
  for (const eid of ENEMY_KINDS) {
    assert.ok(ENEMIES[eid], `ENEMIES.${eid}`);
    assert.notEqual(t('en', `enemy.${eid}.name`), `enemy.${eid}.name`);
    assert.notEqual(t('zh', `enemy.${eid}.name`), `enemy.${eid}.name`);
  }
  for (const slot of GEAR_SLOTS) {
    assert.ok(GEAR_SLOT_INFO[slot]);
    assert.notEqual(t('en', `slot.${slot}`), `slot.${slot}`);
    assert.notEqual(t('zh', `slot.${slot}`), `slot.${slot}`);
  }
  for (const rarity of RARITIES) {
    assert.ok(RARITY_INFO[rarity]);
    assert.notEqual(t('en', `rarity.${rarity}.name`), `rarity.${rarity}.name`);
    assert.notEqual(t('zh', `rarity.${rarity}.name`), `rarity.${rarity}.name`);
  }
  for (const affixId of Object.keys(GEM_AFFIXES)) {
    assert.notEqual(t('en', `gemAffix.${affixId}.name`), `gemAffix.${affixId}.name`);
    assert.notEqual(t('zh', `gemAffix.${affixId}.name`), `gemAffix.${affixId}.name`);
  }
  for (const ws of WALL_SKILLS) {
    assert.notEqual(t('en', `wallSkill.${ws.id}.name`), `wallSkill.${ws.id}.name`);
    assert.notEqual(t('zh', `wallSkill.${ws.id}.name`), `wallSkill.${ws.id}.name`);
  }

  // Compact number formatting in zh and en
  assert.match(formatNum(12500, 'en'), /K/i);
  assert.match(formatNum(12500, 'zh'), /万/);
  assert.match(formatNum(350_000_000, 'en'), /M/i);
  assert.match(formatNum(350_000_000, 'zh'), /亿/);
});
