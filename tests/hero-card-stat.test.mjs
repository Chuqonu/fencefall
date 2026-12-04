// Draft cards carry accurate bilingual (en/zh) descriptions naming the combat stat
// or mechanic they actually modify.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {DRAFT_CARDS, DRAFT_CARD_MAP} from '../src/data/skills.js';
import {generateDraft} from '../src/systems/drafts.js';

const GUN_STAT_WORDS = {
  gun_dmg_amp: {en: ['dmg', 'damage'], zh: ['伤害']},
  gun_burst: {en: ['burst'], zh: ['连发']},
  gun_volley: {en: ['parallel', 'bullet', 'volley'], zh: ['齐射', '并行子弹']},
  gun_rapid_fire: {en: ['fire rate', 'attack speed'], zh: ['射速', '攻速']},
  gun_split_2: {en: ['split', 'secondary'], zh: ['分裂', '次级子弹']},
  gun_split_4: {en: ['4', 'secondary', 'split'], zh: ['4', '分裂', '散射']},
  gun_sub_amp: {en: ['secondary', 'damage'], zh: ['次级子弹', '伤害']},
  gun_explosive: {en: ['blast', 'explos'], zh: ['爆炸']},
  gun_explosive_amp: {en: ['blast', 'radius'], zh: ['爆炸', '半径']},
  gun_split_blast: {en: ['split', 'explos'], zh: ['分裂', '爆炸']},
  gun_pierce: {en: ['pierce'], zh: ['穿透']},
  gun_ricochet: {en: ['bounce'], zh: ['反弹', '弹射']},
  gun_pierce_bounce: {en: ['bounce', 'pierce'], zh: ['弹射', '穿透']},
  gun_fire_bullet: {en: ['fire', 'burn'], zh: ['火焰', '灼烧']},
  gun_electro_bullet: {en: ['electric', 'paralyze'], zh: ['电系', '麻痹']},
  gun_cryo_bullet: {en: ['ice', 'freeze'], zh: ['冰系', '冰冻']},
  gun_cryo_shards: {en: ['shard', 'ice'], zh: ['冰片', '冰冻']},
};

function includesAny(text, words) {
  const hay = String(text || '').toLowerCase();
  return words.some((w) => hay.includes(String(w).toLowerCase()));
}

function assertBilingualCard(card) {
  assert.ok(card && typeof card === 'object', 'card missing');
  assert.equal(typeof card.name?.en, 'string', `${card.id} name.en`);
  assert.equal(typeof card.name?.zh, 'string', `${card.id} name.zh`);
  assert.ok(card.name.en.trim().length > 0, `${card.id} empty name.en`);
  assert.ok(card.name.zh.trim().length > 0, `${card.id} empty name.zh`);
  assert.equal(typeof card.description?.en, 'string', `${card.id} description.en`);
  assert.equal(typeof card.description?.zh, 'string', `${card.id} description.zh`);
  assert.ok(card.description.en.trim().length > 0, `${card.id} empty description.en`);
  assert.ok(card.description.zh.trim().length > 0, `${card.id} empty description.zh`);
}

function collectDraftedCards() {
  const seen = new Map();
  for (let seed = 1; seed <= 48; seed += 1) {
    const state = prepare(createRun({seed, difficulty: 'normal', runId: `hero-card-stat-${seed}`}));
    state.metaStats.skillLevels.gun = 14;
    for (const card of generateDraft(state)) {
      if (!seen.has(card.id)) seen.set(card.id, card);
    }
  }
  return [...seen.values()];
}

const drafted = collectDraftedCards();

test('all 115 v6 draft cards expose non-empty bilingual names and descriptions', () => {
  assert.ok(DRAFT_CARDS.length >= 100);
  for (const card of DRAFT_CARDS) {
    assertBilingualCard(card);
  }
});

test('every Gun tree card names its changed stat/mechanic in both English and Chinese', () => {
  for (const [id, words] of Object.entries(GUN_STAT_WORDS)) {
    const card = DRAFT_CARD_MAP[id];
    assert.ok(card, `missing gun card ${id}`);
    assertBilingualCard(card);
    assert.ok(
      includesAny(card.description.en, words.en),
      `${id} description.en "${card.description.en}" does not mention ${words.en.join('/')}`
    );
    assert.ok(
      includesAny(card.description.zh, words.zh),
      `${id} description.zh "${card.description.zh}" does not mention ${words.zh.join('/')}`
    );
  }
});

test('drafted damage and non-damage cards both expose matching bilingual stat descriptions', () => {
  assert.ok(drafted.length >= 6, `expected drafted cards, got ${drafted.length}`);
  const dmgCard = drafted.find((c) => c.id === 'gun_dmg_amp');
  assert.ok(dmgCard, 'expected gun_dmg_amp in drafted pool');
  assertBilingualCard(dmgCard);
  assert.ok(includesAny(dmgCard.description.en, ['dmg', 'damage']));
  assert.ok(includesAny(dmgCard.description.zh, ['伤害']));

  const nonDmgGun = drafted.find((c) => c.skillId === 'gun' && c.id !== 'gun_dmg_amp');
  assert.ok(nonDmgGun, 'expected a non-damage-amp gun card in drafted pool');
  const words = GUN_STAT_WORDS[nonDmgGun.id];
  assert.ok(words, `unexpected gun card ${nonDmgGun.id}`);
  assert.ok(includesAny(nonDmgGun.description.en, words.en));
  assert.ok(includesAny(nonDmgGun.description.zh, words.zh));
});
