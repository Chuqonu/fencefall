import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, exportRun, prepare, triggerOverdrive } from '../src/engine.js';
import { validateRun } from '../src/storage.js';
import {
  CHAPTERS, TOTAL_STAGES, getStageSpec, getStagePhases, isStageUnlocked, nextStageId,
} from '../src/data/expeditions.js';
import { ENEMIES } from '../src/data/enemies.js';
import { SKILLS } from '../src/data/skills.js';
import { updateWaves } from '../src/systems/waves.js';
import { damageEnemy, applyWallDamage, addProjectile } from '../src/systems/combat.js';
import { updateMovement } from '../src/systems/movement.js';
import {
  getFrontierCue, getFrontierObjective, updateFrontier, validateFrontierState,
} from '../src/systems/frontier.js';
import { STEP } from '../src/shared.js';

function atWave(stage, wave, delay = 0) {
  const s = prepare(createRun({ stage, seed: 11, runId: 'frontier-' + stage }));
  s.time = getStagePhases(stage)[wave - 1].from + delay;
  s.director.nextWave = wave - 1;
  s.wave.current = wave;
  updateWaves(s, STEP);
  const f = s.systems.frontier;
  assert.equal(validateFrontierState(f, stage), true);
  return s;
}

function tick(s, dt = STEP) {
  s.time += dt;
  updateFrontier(s, dt, applyWallDamage, addProjectile);
}

function shot(s, enemy, damageType = 'physical', amount = 100) {
  return damageEnemy(s, enemy, amount, { damageType, skillId: 'gun', noCrit: true, allowProcs: false });
}

test('all sectors are reachable from the old finale, with real lineups, lane plans and bilingual objectives', () => {
  assert.equal(TOTAL_STAGES, 360);
  assert.equal(CHAPTERS.length, TOTAL_STAGES / 10);
  assert.equal(getStageSpec(200).boss, 'boss_chaos_maker');
  assert.equal(getStageSpec(200).frontier, undefined);
  assert.equal(getFrontierObjective(200), null);
  const names = new Set();
  const layouts = new Set();
  const rules = new Set();
  for (let n = 201; n <= TOTAL_STAGES; n++) {
    const p = { campaign: { highestCleared: n - 1 } };
    assert.equal(isStageUnlocked(p, n), true);
    if (n < TOTAL_STAGES) assert.equal(isStageUnlocked(p, n + 1), false);
    assert.equal(nextStageId(n - 1), 'stage_' + n);
    const s = getStageSpec(n);
    assert.equal(s.chapter, Math.ceil(n / 10));
    assert.equal(s.frontier.id, s.biome);
    assert.equal(s.era, 6);
    names.add(s.shortName.zh);
    layouts.add(s.frontier.formation);
    rules.add(s.frontier.id);
    assert.ok(s.frontier.skills.every(id => SKILLS[id]));
    assert.ok(s.allEnemyKinds.every(k => ENEMIES[k]));
    assert.equal(new Set(s.enemies).size, 3);
    const objective = getFrontierObjective(n);
    assert.ok(objective.target > 0 && objective.count === 0 && !objective.achieved);
    for (const text of [s.shortName, s.focus, s.frontier.counter, objective.name, objective.goal]) {
      assert.ok(text.zh.length > 0 && text.en.length > 0);
    }
    const phases = getStagePhases(n);
    assert.equal(phases.length, 20);
    assert.equal(phases, getStagePhases(s.id));
    assert.equal(phases.at(-1).isBossWave, !!s.boss);
    if (n % 10 === 0) assert.ok(s.boss && s.bossTitle.en && s.bossTitle.zh);
    let supplies = 0;
    for (const ph of phases) {
      assert.ok(ph.groups.length > 0);
      assert.ok(Object.isFrozen(ph.groups));
      assert.equal(ph.frontierRule, s.frontier.cycle[Math.floor((ph.wave - 1) / 5) % s.frontier.cycle.length]);
      for (const g of ph.groups) {
        assert.ok(s.allEnemyKinds.includes(g.kind));
        assert.ok(Number.isInteger(g.count) && g.count > 0);
        assert.ok(Number.isFinite(g.delay) && g.delay >= 0);
        assert.ok(Number.isFinite(g.interval) && g.interval >= 0);
        assert.ok(Number.isFinite(g.hp) && g.hp > 0);
        if (!g.isBoss) assert.ok(g.laneX >= 30 && g.laneX <= 330);
        if (g.dropsRoulette) supplies++;
      }
    }
    assert.equal(supplies, 3);
  }
  assert.equal(layouts.size, 5);
  assert.equal(names.size, TOTAL_STAGES - 200);
  assert.equal(rules.size, (TOTAL_STAGES - 200) / 10);
  assert.equal(nextStageId(TOTAL_STAGES), null);
  assert.equal(getStageSpec(TOTAL_STAGES + 1), null);
});

test('plate armor is weaker after deliberate gun volleys, not instant multi-hit callbacks', () => {
  const s = atWave(201, 3);
  const e = s.enemies.find(e => e.isElite);
  assert.equal(e.frontier, 'convoy');
  assert.equal(e.frontierStacks, 8);
  assert.equal(shot(s, e), 36);
  assert.equal(shot(s, e), 36);
  assert.equal(e.frontierStacks, 6);
  for (let i = 0; i < 3; i++) {
    tick(s, .2);
    shot(s, e);
  }
  assert.equal(e.frontierStacks, 0);
  assert.equal(s.systems.frontier.breaks, 1);
  assert.equal(shot(s, e), 140);
  assert.equal(getFrontierCue(s, 'zh').tone, 'success');
  tick(s, 3.1);
  assert.equal(shot(s, e), 100);
});

test('tide accelerates advancing ground groups but respects slow and player interruption', () => {
  const normal = atWave(211, 5);
  const surge = structuredClone(normal);
  const slow = structuredClone(normal);
  const stop = structuredClone(normal);
  assert.equal(getFrontierCue(stop, 'en').tone, 'danger');
  stop.overdrive.charge = 100;
  assert.equal(triggerOverdrive(stop).ok, true);
  tick(stop);
  assert.equal(stop.systems.frontier.interrupts, 1);
  assert.equal(stop.systems.frontier.tideAt, 0);
  assert.equal(getFrontierCue(stop, 'zh').tone, 'success');
  for (const s of [normal, surge, slow]) {
    const e = s.enemies[0];
    e.y = 120;
    e.everHit = true;
    if (s === slow) e.statuses.slow = { power: 0.5, remaining: 1 };
    if (s !== normal) {
      tick(s, 2.7);
      tick(s, 0.5);
    }
    updateMovement(s, STEP);
  }
  const advance = s => s.enemies[0].y - 120;
  assert.ok(advance(surge) > advance(normal) * 1.6);
  assert.ok(Math.abs(advance(slow) / advance(normal) - .5) < .001);
});

test('prisms have a minimum same-type damage floor and mixing physical with elemental breaks them', () => {
  const s = atWave(221, 3);
  const e = s.enemies[0];
  const hits = Array.from({ length: 6 }, () => shot(s, e));
  assert.ok(hits[0] > hits[1] && hits[1] > hits[2] && hits[2] > hits[3]);
  assert.equal(hits[3], hits[5]);
  assert.ok(hits[5] >= 25);
  assert.ok(shot(s, e, 'fire') >= 140);
  assert.equal(s.systems.frontier.breaks, 1);
  assert.equal(e.frontierStacks, 0);
});

test('salvo is visible before impact, preserves its exact clock through save, and rewards both interruptions', () => {
  for (const choice of ['overdrive', 'direct', 'ignore']) {
    const s = atWave(231, 3);
    s.enemies[0].y = 100;
    tick(s);
    assert.ok(s.enemies[0].frontierPriority);
    assert.equal(getFrontierCue(s, 'zh').tone, 'danger');
    const snap = validateRun(exportRun(s));
    assert.equal(snap.ok, true, snap.reason);
    const next = prepare(snap.value);
    const f = next.systems.frontier;
    const before = structuredClone(f);
    updateFrontier(next, 1, applyWallDamage);
    assert.deepEqual(f, before);
    next.paused = false;
    if (choice === 'overdrive') {
      next.overdrive.charge = 100;
      assert.ok(triggerOverdrive(next).ok);
    }
    if (choice === 'direct') shot(next, next.enemies[0], 'physical', 1e10);
    tick(next, 4.6);
    assert.equal(next.projectiles.filter(p => p.owner === 'enemy').length, choice === 'ignore' ? 4 : 0);
    assert.equal(next.fence.hp, next.fence.maxHp);
    assert.equal(f.stopped, choice === 'ignore' ? 0 : 1);
    assert.equal(f.volleys, choice === 'ignore' ? 1 : 0);
    assert.equal(f.salvo, null);
  }
});

test('cooling counts actual heat, prevents off-meter farming and respects paused state', () => {
  const s = atWave(241, 3);
  const f = s.systems.frontier;
  shot(s, s.enemies[0], 'ice');
  assert.equal(f.vented, 0);
  tick(s, 7);
  const hot = f.heat;
  shot(s, s.enemies[0], 'ice');
  shot(s, s.enemies[0], 'electric');
  assert.equal(f.vented, 3.8);
  assert.ok(f.heat < hot);
  s.overdrive.charge = 100;
  triggerOverdrive(s);
  tick(s);
  assert.equal(f.vented, 53.8);
  s.paused = true;
  const paused = f.heat;
  updateFrontier(s, 1, applyWallDamage);
  assert.equal(f.heat, paused);
  s.paused = false;
  tick(s, 12);
  assert.equal(f.meltdowns, 1);
  assert.ok(s.fence.hp < s.fence.maxHp);
});

test('the Eclipse boss changes pattern at half health, and endless cannot award a second objective', () => {
  const s = atWave(260, 20, 0.5);
  const e = s.enemies.find(e => e.isBoss);
  e.y = 100;
  const f = s.systems.frontier;
  assert.equal(f.rule, 'relay');
  shot(s, e, 'physical', 1e11);
  assert.equal(e.hp, e.maxHp / 2);
  tick(s);
  assert.equal(f.rule, 'siege');
  assert.equal(f.salvo.id, e.id);
  assert.ok(e.frontierPriority);
  f.blockMask = 7;
  assert.equal(getFrontierObjective(s).achieved, false);
  s.phase = 'victory';
  assert.equal(getFrontierObjective(s).achieved, true);
  s.endless = true;
  s.phase = 'playing';
  const saved = structuredClone(f);
  tick(s, 6);
  assert.deepEqual(f, saved);
  assert.equal(getFrontierObjective(s), null);
  assert.equal(getFrontierCue(s), null);
});

test('frontier state rejects forged, malformed and cross-sector values, including cyclic-like identifiers', () => {
  const s = atWave(231, 3);
  s.enemies[0].y = 180;
  tick(s);
  const f = s.systems.frontier;
  assert.equal(validateFrontierState(f, 231), true);
  assert.equal(validateFrontierState(f, 221), false);
  assert.equal(validateFrontierState(f, 200), false);
  assert.equal(validateFrontierState(undefined, 200), true);
  for (const patch of [
    {rule:'__proto__'}, {id:'convoy'}, {wave:21}, {salvo:{ id:'constructor', at:0, until:1 }},
    {salvo:{id:'e2',at:100,until:9}}, {heat:101}, {vented:-1}, {breaks:NaN}, {lastOverdrive:Infinity},
    {tideAt:-1}, {notice:'prototype'}, {blockMask:20}, {startedAt:null}, {cooled:0.5}, {stopped:1e12},
  ]) assert.equal(validateFrontierState({...f, ...patch}, 231), false, JSON.stringify(patch));
});

test('surviving leaders stop shielding, retaliating and earning marks when their five-wave sector ends', () => {
  const s = atWave(251, 3);
  const old = s.enemies.find(e => e.frontierRule === 'convoy');
  old.y = 110;
  tick(s);
  assert.ok(old.frontierDue > 0 && old.frontierStacks === 8);
  for (const wave of [6, 11]) {
    s.time = getStagePhases(251)[wave - 1].from;
    s.director.nextWave = wave - 1;
    s.director.queue.length = 0;
    updateWaves(s, STEP);
    const f = s.systems.frontier;
    assert.equal(f.rule, wave === 6 ? 'tide' : 'convoy');
    assert.equal(old.frontierStacks, 0);
    assert.equal(old.frontierPriority, false);
    assert.equal(old.frontierDue, 0);
    for (let i = 0; i < 5; ++i) {
      shot(s, old);
      tick(s, .2);
    }
    assert.equal(f.breaks, 0);
    assert.equal(f.blockMask, 0);
  }
});

test('a broken leader no longer gets a focus callout after death', () => {
  const s = atWave(201, 3);
  const e = s.enemies[0];
  const f = s.systems.frontier;
  for (let i = 0; i < 4; ++i) {
    shot(s, e);
    tick(s, .2);
  }
  assert.equal(f.notice, 'break');
  assert.equal(getFrontierCue(s)?.tone, 'success');
  e.dead = true;
  assert.equal(getFrontierCue(s), null);
});
