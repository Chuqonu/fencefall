// Fire Bullets (gun_fire_bullet) + Bullet Pierce (gun_pierce):
// - One gun shot hits and burns BOTH the first enemy and the pierced enemy behind it.
// - A second shot refreshes that burn duration without inflating dps or pierce.
// - A Riot Shield zombie (pierceBlock = 1) stops a pierce=1 bullet from reaching the enemy behind it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {ARENA, STEP} from '../src/shared.js';
import {DRAFT_CARD_MAP} from '../src/data/skills.js';
import {applyDraftCard, getGunStats, getHeroStats} from '../src/systems/hero.js';
import {getUnitStats} from '../src/data/towers.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';

function activeProjectiles(state) {
  return state.projectiles.filter((p) => p && p.life > 0);
}

function fly(state) {
  for (let i = 0; i < 120 && activeProjectiles(state).length > 0; i += 1) {
    state.gun.fireTimer = 10;
    updateCombat(state, STEP);
  }
  assert.equal(activeProjectiles(state).length, 0, 'projectile still in flight');
  state.projectiles = activeProjectiles(state);
}

function shootOnce(state) {
  state.events = [];
  state.projectiles = [];
  state.gun.fireTimer = 0;
  updateCombat(state, STEP);
  const live = activeProjectiles(state);
  assert.equal(live.length, 1, 'expected one gun_bullet');
  const proj = live[0];
  assert.equal(proj.kind, 'gun_bullet');
  assert.equal(proj.element, 'fire');
  assert.equal(proj.damageType, 'fire');
  assert.equal(proj.pierceLeft, 1);
  assert.equal(proj.burnDuration, 2.5);
  fly(state);
  return state.events.filter((e) => e.type === 'hit' && e.skillId === 'gun');
}

test('Fire Bullets and Bullet Pierce burn both the first enemy and the pierced enemy, and refresh cleanly', () => {
  assert.equal(DRAFT_CARD_MAP.gun_fire_bullet.name.en, 'Fire Bullets');
  assert.equal(DRAFT_CARD_MAP.gun_pierce.name.en, 'Bullet Pierce');
  assert.equal(DRAFT_CARD_MAP.gun_fire_bullet.effects.burnDuration, 2.5);
  assert.equal(DRAFT_CARD_MAP.gun_pierce.effects.pierceAdd, 1);

  const state = prepare(createRun({seed: 41, difficulty: 'normal', runId: 'hero-pierce-burn'}));
  const hero = state.slots[2].unit;

  assert.equal(applyDraftCard(state, 'gun_fire_bullet').ok, true);
  assert.equal(applyDraftCard(state, 'gun_pierce').ok, true);
  assert.equal(state.upgrades.gun_fire_bullet, 1);
  assert.equal(state.upgrades.gun_pierce, 1);

  const gunStats = getGunStats(state);
  const heroStats = getHeroStats(hero, state);
  const unitStats = getUnitStats(hero, state);
  assert.equal(gunStats.element, 'fire');
  assert.equal(gunStats.burnDuration, 2.5);
  assert.equal(gunStats.pierce, 1);
  assert.equal(heroStats.element, 'fire');
  assert.equal(heroStats.pierce, 1);
  assert.equal(unitStats.element, 'fire');
  assert.equal(unitStats.pierce, 1);

  const first = spawnEnemy(state, 'walker', {x: ARENA.heroX, y: ARENA.heroY - 160, hp: 1e6, exactStats: true});
  const pierced = spawnEnemy(state, 'walker', {x: ARENA.heroX, y: ARENA.heroY - 240, hp: 1e6, exactStats: true});
  first.speed = 0;
  pierced.speed = 0;

  // First shot hits both aligned walkers and applies fire burn to each
  const firstHits = shootOnce(state);
  assert.equal(firstHits.length, 2, 'shot must hit both first and pierced enemy');
  assert.ok(firstHits.every((h) => h.damageType === 'fire'));
  assert.ok(first.statuses.burn && first.statuses.burn.remaining > 0);
  assert.ok(pierced.statuses.burn && pierced.statuses.burn.remaining > 0);
  assert.equal(first.statuses.burn.skillId, 'gun');
  assert.equal(pierced.statuses.burn.skillId, 'gun');

  const expectedDps = first.statuses.burn.dps;
  assert.ok(expectedDps > 0);
  assert.equal(pierced.statuses.burn.dps, expectedDps);

  // Decay remaining slightly, then fire a second shot — refreshes remaining without inflating dps or pierce
  first.statuses.burn.remaining = 0.8;
  pierced.statuses.burn.remaining = 0.8;
  const secondHits = shootOnce(state);
  assert.equal(secondHits.length, 2);
  assert.equal(first.statuses.burn.remaining, 2.5);
  assert.equal(pierced.statuses.burn.remaining, 2.5);
  assert.equal(first.statuses.burn.dps, expectedDps);
  assert.equal(pierced.statuses.burn.dps, expectedDps);
  assert.equal(getGunStats(state).pierce, 1);
  assert.equal(state.slots.filter((s) => s.unit).length, 1);
});

test('a Riot Shield zombie (pierceBlock = 1) blocks a pierce=1 fire bullet from hitting behind it', () => {
  const state = prepare(createRun({seed: 42, difficulty: 'normal', runId: 'shield-pierce-block'}));
  assert.equal(applyDraftCard(state, 'gun_fire_bullet').ok, true);
  assert.equal(applyDraftCard(state, 'gun_pierce').ok, true);

  const shielder = spawnEnemy(state, 'shield', {x: ARENA.heroX, y: ARENA.heroY - 150, hp: 1e6, exactStats: true});
  const behind = spawnEnemy(state, 'walker', {x: ARENA.heroX, y: ARENA.heroY - 230, hp: 1e6, exactStats: true});
  shielder.speed = 0;
  behind.speed = 0;

  const hits = shootOnce(state);
  assert.equal(hits.length, 1, 'Riot Shield pierceBlock=1 must stop a pierce=1 ballistic round');
  assert.equal(behind.hp, 1e6, 'walker behind Riot Shield should not be hit');
  assert.equal(shielder.statuses.burn, null, 'Riot Shield is immune to Burn');
});
