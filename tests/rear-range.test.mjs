// Arena slot geometry remains a centered 2×5 grid under the wall (fenceY=512).
// In v6, the center gunner (HERO_BASE.range=640) covers the entire battlefield across
// all 5 columns and air/ground layers, while selectTarget enforces range, layer, and burrow rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/state.js';
import {ARENA, STEP, distance, slotGeometry} from '../src/shared.js';
import {HERO_BASE} from '../src/systems/hero.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {selectTarget, updateCombat} from '../src/systems/combat.js';

function fresh(label) {
  const state = createRun({seed: 14, difficulty: 'normal', runId: `rear-range-${label}`});
  state.enemies = [];
  state.projectiles = [];
  state.events = [];
  return state;
}

function hitIndex(x, y) {
  for (let index = 0; index < ARENA.rows * ARENA.cols; index += 1) {
    const slot = slotGeometry(index);
    if (x >= slot.left && x < slot.left + slot.width && y >= slot.top && y < slot.top + slot.height) return index;
  }
  return -1;
}

test('the defender block is a centered 2×5 grid under the wall and hero covers full arena', () => {
  assert.equal(ARENA.rows, 2);
  assert.equal(ARENA.cols, 5);
  assert.equal(ARENA.fenceY, 512);
  assert.equal(ARENA.frontY, 560);
  assert.equal(ARENA.backY, 612);
  assert.equal(ARENA.pitch, 48);
  assert.equal(ARENA.sideMargin, 60);
  assert.equal(ARENA.slotWidth, 48);
  assert.equal(ARENA.slotHeight, 48);
  assert.ok(ARENA.backY - ARENA.frontY < 84);
  assert.ok(ARENA.frontY > ARENA.fenceY);
  assert.equal(HERO_BASE.range, 640);
  const front = [];
  const back = [];
  for (let index = 0; index < ARENA.rows * ARENA.cols; index += 1) {
    const slot = slotGeometry(index);
    assert.equal(slot.width, ARENA.slotWidth);
    assert.equal(slot.height, ARENA.slotHeight);
    assert.ok(slot.width >= 40 && slot.height >= 40, 'sprite body fits the slot');
    assert.equal(hitIndex(slot.x, slot.y), index);
    (slot.row === 0 ? front : back).push(slot);
  }
  assert.equal(front[2].x, ARENA.width / 2);
  assert.equal(front[0].left, ARENA.sideMargin);
  assert.equal(ARENA.width - (front[4].left + front[4].width), ARENA.sideMargin);
  assert.equal(hitIndex(ARENA.sideMargin - 1, front[0].y), -1);
  assert.equal(hitIndex(front[4].left + front[4].width, front[4].y), -1);
  for (let col = 1; col < ARENA.cols; col += 1) {
    assert.equal(front[col].x - front[col - 1].x, ARENA.pitch);
    assert.ok(front[col].left >= front[col - 1].left + front[col - 1].width);
  }
  for (let col = 0; col < ARENA.cols; col += 1) {
    assert.equal(back[col].x, front[col].x);
    assert.ok(back[col].top >= front[col].top + front[col].height);
    assert.ok(back[col].top + back[col].height <= ARENA.height);
  }
});

test('the center gunner acquires fence-line and far-lane threats across all 5 columns and flying layers', () => {
  for (let col = 0; col < ARENA.cols; col += 1) {
    const colX = slotGeometry(col).x;
    const state = fresh(`col-${col}`);
    const enemy = spawnEnemy(state, 'walker', {x: colX, y: ARENA.fenceY - 12, hp: 1e6, speed: 0, exactStats: true});
    enemy.driftAmp = 0;
    const gap = distance({x: ARENA.heroX, y: ARENA.heroY}, enemy);
    assert.ok(HERO_BASE.range >= gap);

    updateCombat(state, STEP);
    assert.equal(state.projectiles.length, 1, `gunner fired at column ${col}`);
    assert.equal(state.projectiles[0].kind, 'gun_bullet');
    const aimAngle = Math.atan2(enemy.y - ARENA.heroY, enemy.x - ARENA.heroX);
    assert.ok(Math.abs(state.hero.angle - aimAngle) < 1e-6, `gunner aimed accurately at col ${col}`);
  }

  // Gunner acquires flying units (crow) in the upper lane (y >= 24)
  const airState = fresh('air');
  const crow = spawnEnemy(airState, 'crow', {x: 80, y: 40, hp: 1e6, speed: 0, exactStats: true});
  updateCombat(airState, STEP);
  assert.equal(airState.projectiles.length, 1);
  assert.equal(selectTarget(airState, {x: ARENA.heroX, y: ARENA.heroY}, 620, 'foremost', {hitsAir: true})?.id, crow.id);
});

test('selectTarget rejects enemies outside range, burrowed units, and air units when hitsAir=false', () => {
  const origin = {x: ARENA.heroX, y: ARENA.backY};
  const range = 220;
  const state = fresh('beyond');

  const outside = spawnEnemy(state, 'walker', {x: origin.x, y: origin.y - range - 60, hp: 1e6, speed: 0, exactStats: true});
  assert.ok(distance(origin, outside) > range);
  assert.equal(selectTarget(state, origin, range, 'foremost'), null, 'out-of-range enemy ignored');

  // Burrowed Tunnel Burrower inside range is untargetable until surfacing
  state.enemies = [];
  const burrower = spawnEnemy(state, 'burrower', {x: origin.x, y: 120, hp: 1e6, speed: 0, exactStats: true});
  assert.equal(burrower.burrowed, true);
  assert.equal(selectTarget(state, {x: ARENA.heroX, y: ARENA.heroY}, 640, 'foremost'), null, 'burrowed enemy untargetable');

  // Ground-only selector (hitsAir: false) ignores flying crow inside range
  state.enemies = [];
  spawnEnemy(state, 'crow', {x: origin.x, y: ARENA.fenceY - 40, hp: 1e6, speed: 0, exactStats: true});
  assert.equal(selectTarget(state, origin, range, 'foremost', {hitsAir: false}), null, 'ground-only ignores air');
  assert.ok(selectTarget(state, origin, range, 'foremost', {hitsAir: true}), 'anti-air acquires crow');
});
