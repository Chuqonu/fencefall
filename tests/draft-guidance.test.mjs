import test from 'node:test';
import assert from 'node:assert/strict';
import {ENEMIES} from '../src/data/enemies.js';
import {getCard, SKILLS} from '../src/data/skills.js';
import {createRunState} from '../src/state.js';
import {buildRoute, draftMatchup} from '../src/ui/build-panel.js';

function matchup(state, cardId, enemyId) {
  const card = getCard(cardId);
  const info = {id: card.id, card, skillId: card.skillId, skill: SKILLS[card.skillId]};
  return draftMatchup(info, state, {defs: [ENEMIES[enemyId]]}, 'en');
}

test('matchup names a valid target and combines projectile resistance with elemental weakness', () => {
  const state = createRunState();
  assert.match(matchup(state, 'learn_fuel_bomb', 'wasp').text, /Ground only/);
  state.metaStats.skillLevels.fuel_bomb = 31;
  assert.match(matchup(state, 'learn_fuel_bomb', 'wasp').text, /\+50%/);
  assert.match(matchup(state, 'gun_electro_bullet', 'shield').text, /-25%/);
  assert.match(matchup(state, 'learn_electro_pierce', 'shield').text, /\+50%/);
  assert.match(matchup(state, 'learn_dry_ice', 'boss_abyssal').text, /Freeze heals/);
});

test('tracked build follows a reachable path, recognizes commitment and acquired cards', () => {
  const state = createRunState();
  const target = getCard('gun_split_4');
  assert.deepEqual(buildRoute(state, target), {acquired: false, next: ['gun_dmg_amp']});
  state.upgrades.gun_dmg_amp = 1;
  assert.deepEqual(buildRoute(state, target).next, ['gun_split_2']);
  state.upgrades.gun_fire_bullet = 1;
  assert.deepEqual(buildRoute(state, target).next, []);
  delete state.upgrades.gun_fire_bullet;
  state.upgrades.gun_split_2 = 1;
  assert.deepEqual(buildRoute(state, target).next, ['gun_split_4']);
  state.upgrades.gun_split_4 = 1;
  assert.equal(buildRoute(state, target).acquired, true);
});

test('tracking checks alternative skill access and full slots without changing run state', () => {
  const state = createRunState();
  const target = getCard('gun_split_blast');
  state.learnedSkills = ['dry_ice', 'armored_car', 'arc_electron', 'drone'];
  assert.deepEqual(buildRoute(state, target).next, []);
  state.learnedSkills.pop();
  state.metaStats.unlockedSkills = ['thermobaric'];
  assert.deepEqual(buildRoute(state, target).next.sort(), ['gun_dmg_amp', 'learn_thermobaric']);
  assert.deepEqual(state.upgrades, {});
  assert.equal(state.learnedSkills.length, 3);
});
