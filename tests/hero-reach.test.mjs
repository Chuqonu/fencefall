// Solo gunner full-arena reach (640px), parallel Volley+ hitting a lone Boss with all bullets,
// sequential Burst+, Damage Amp, and Rapid Fire stats.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun, prepare} from '../src/engine.js';
import {ARENA, STEP} from '../src/shared.js';
import {DRAFT_CARD_MAP} from '../src/data/skills.js';
import {HERO_BASE, applyDraftCard, getGunStats, getHeroStats} from '../src/systems/hero.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';

test('solo gunner has full 640px arena range and Volley+ fires parallel bullets that all hit a lone Boss', () => {
  const state = prepare(createRun({seed: 3, stage: 5, runId: 'hero-reach'}));
  const hero = state.slots[2].unit;

  assert.equal(HERO_BASE.range, 640);
  assert.equal(DRAFT_CARD_MAP.gun_dmg_amp.effects.gunDmgPct, 0.60);
  assert.equal(DRAFT_CARD_MAP.gun_rapid_fire.effects.fireRatePct, 0.10);

  assert.equal(applyDraftCard(state, 'gun_volley').ok, true);
  const gunStats = getGunStats(state);
  const heroStats = getHeroStats(hero, state);
  assert.equal(heroStats.range, 640);
  assert.equal(gunStats.volleyCount, 2);
  assert.equal(heroStats.multishot, 1);

  // Lone Boss at the far top of the arena (y = 80, distance = 480 < 640) is within reach
  // and gets hit by BOTH parallel volley bullets!
  const boss = spawnEnemy(state, 'boss_corpse_ball', {x: ARENA.heroX, y: 80, hp: 1e6, exactStats: true});
  boss.speed = 0;

  state.gun.fireTimer = 0;
  state.events = [];
  updateCombat(state, STEP);

  assert.equal(state.projectiles.length, 2, 'Volley+1 should spawn 2 parallel gun_bullets');
  const shot = state.events.find((e) => e.type === 'shot');
  assert.equal(shot?.isVolley, true);

  for (let i = 0; i < 120 && state.projectiles.length > 0; i += 1) {
    state.gun.fireTimer = 10;
    updateCombat(state, STEP);
  }
  const bossHits = state.events.filter((e) => e.type === 'hit' && e.skillId === 'gun');
  assert.equal(bossHits.length, 2, 'both parallel volley bullets must hit a lone Boss');
  assert.ok(boss.hp < 1e6);

  // Verify Burst+ and Rapid Fire also update live stats
  assert.equal(applyDraftCard(state, 'gun_burst').ok, true);
  assert.equal(applyDraftCard(state, 'gun_rapid_fire').ok, true);
  const upgraded = getGunStats(state);
  assert.equal(upgraded.burstCount, 2);
  assert.ok(upgraded.fireInterval < gunStats.fireInterval);
});
