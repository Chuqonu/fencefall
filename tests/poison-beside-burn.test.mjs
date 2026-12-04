// A poison tick on a burning enemy keeps its own green number.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEffects} from '../src/render/effects.js';

function paint(events) {
  const effects = createEffects();
  effects.ingest(events);
  const marks = [];
  const ctx = {
    fillStyle: '#000',
    globalAlpha: 1,
    save() {},
    restore() {},
    fillRect(x, y, w, h) {
      marks.push({x, y, w, h, color: ctx.fillStyle});
    },
  };
  effects.draw(ctx, {});
  return marks;
}

test('a poison tick stays green to the right of a fire/burn tick on the same enemy', () => {
  const marks = paint([
    {type: 'hit', damage: 2, x: 120, y: 200, towerType: 'burn'},
    {type: 'hit', damage: 1.5, x: 120, y: 200, towerType: 'poison'},
  ]);
  const burn = marks.filter(mark => mark.color === '#ff6d32');
  const poison = marks.filter(mark => mark.color === '#a8f04a');
  assert.ok(burn.length > 0, 'burn number is drawn in v6 fire orange-red (#ff6d32)');
  assert.ok(poison.length > 0, 'poison number is drawn in v6 toxin green (#a8f04a)');
  const burnX = Math.min(...burn.map(mark => mark.x));
  const poisonX = Math.min(...poison.map(mark => mark.x));
  assert.ok(poisonX > burnX, 'the poison number sits to the right of the burn number');
});

test('v6 elemental and true %HP damage numbers render in distinct color channels without merging into burn', () => {
  const marks = paint([
    {type: 'hit', amount: 180, x: 140, y: 210, damageType: 'fire'},
    {type: 'hit', amount: 220, x: 140, y: 210, damageType: 'ice'},
    {type: 'hit', amount: 950, x: 140, y: 210, damageType: 'fire', isPercentHp: true},
  ]);
  assert.ok(marks.some(mark => mark.color === '#ff6d32'), 'fire damage uses #ff6d32');
  assert.ok(marks.some(mark => mark.color === '#78eeff'), 'ice damage uses #78eeff');
  assert.ok(marks.some(mark => mark.color === '#ff3456'), '%HP damage uses crimson #ff3456');
});
