import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, exportRun, prepare, startRun, step, takeEvents } from '../src/engine.js';
import { getStagePhases, walkerHp } from '../src/data/expeditions.js';
import { DIFFICULTIES, STEP } from '../src/shared.js';
import { validateRun } from '../src/storage.js';
import { updateWaves } from '../src/systems/waves.js';
import { ENEMIES } from '../src/data/enemies.js';

test('intro runners replace regular walkers, grant normal XP and do not alter wave count or full-health spawns', () => {
  for (const stage of [1, 2]) {
    const phases = getStagePhases(stage);
    assert.equal(phases.length, 20);
    const opening = phases[0].groups;
    assert.equal(opening.reduce((total, g) => total + g.count, 0), 4);
    const runner = opening[0];
    assert.equal(runner.kind, 'walker');
    assert.equal(runner.count, 1);
    assert.ok(runner.hp < walkerHp(stage));
    assert.ok(runner.speedScale > 1);
    assert.equal(runner.scoutXp, undefined);
    assert.ok(phases[1].groups[0].hp >= walkerHp(stage));
  }
  assert.equal(getStagePhases(3)[0].groups[0].hp, walkerHp(3));
  assert.equal(walkerHp(1), 45);
});

test('a fresh gunner gets multiple visible hits and the first draft in wave one', () => {
  for (const stage of [1, 2]) {
    for (const seed of [1, 2, 3, 4, 8, 11, 12, 20, 42, 73, 101, 22942]) {
      const profile = createProfile('zh', { nowMs: 1700000000000 });
      const s = startRun({ profile, stage, seed, runId: 'intro-' + stage + '-' + seed });
      let hits = 0;
      for (let i = 0; i < 320 && s.phase === 'playing'; i++) {
        step(s);
        if (!s.kills && s.enemies[0]) assert.equal(s.enemies[0].xp, ENEMIES.walker.xp);
        for (const event of takeEvents(s)) if (event.type === 'hit') hits++;
      }
      const context = 'S' + stage + '/' + seed + ' @ ' + s.time;
      assert.equal(s.phase, 'draft', context);
      assert.equal(s.wave.current, 1, context);
      assert.equal(s.kills, 1, context);
      assert.equal(s.draft.options.length, 3, context);
      assert.ok(hits >= 4 && hits <= 14, context);
      assert.ok(s.time >= 2.6 && s.time <= (stage === 1 ? 4.2 : 5), context);
      const held = s.time;
      for (let i = 0; i < 10; i++) step(s);
      assert.equal(s.time, held);
    }
  }
});

test('W1 vanguards preserve every regular, random spawn lane and raw XP budget at all four difficulties', () => {
  for (const stage of [3, 9, 51, 105, 200, 260, 300, 301, 360]) assert.equal(getStagePhases(stage)[0].openingScout, undefined);
  for (let stage = 10; stage <= 50; ++stage) {
    const phases = getStagePhases(stage);
    const { groups, from, openingScout } = phases[0];
    assert.ok(openingScout);
    assert.ok(phases.slice(1).every(p => !p.openingScout));
    for (const [difficulty, diff] of Object.entries(DIFFICULTIES)) {
      const s = startRun({ profile: createProfile(), stage, seed: 42, runId: 'squad-' + stage, difficulty });
      s.time = from;
      updateWaves(s, STEP);
      const roster = groups.flatMap(g => new Array(Math.max(1, Math.round(g.count * diff.count))).fill(g.kind));
      assert.equal(s.enemies.length, 1);
      assert.equal(s.wave.totalInWave, roster.length);
      assert.equal(s.director.queue.length, roster.length - 1);
      const scout = s.enemies[0];
      assert.equal(scout.xp, Math.max(ENEMIES[scout.kind].xp, openingScout.xp));
      assert.equal(scout.hp, Math.round(Math.min(groups[0].hp, openingScout.maxHp) * diff.health));
      assert.equal(scout.hitShield, 0);
      assert.ok(s.director.queue.every(i => i.at > from + .65 && i.spawnX == null));
      const expectedRaw = roster.reduce((n, k) => n + ENEMIES[k].xp, 0);
      s.time = s.director.queue.at(-1).at;
      updateWaves(s, STEP);
      const early = s.enemies.filter(e => e.waveNum === 1);
      assert.deepEqual(early.map(e => e.kind).sort(), roster.sort());
      assert.equal(early.reduce((n, e) => n + e.xp, 0), expectedRaw);
      for (const e of early.slice(1)) {
        assert.equal(e.hitShield, ENEMIES[e.kind].hitShield || 0);
        assert.ok(e.xp >= 1 && e.xp <= ENEMIES[e.kind].xp);
      }
    }
  }
});

test('W1 queued XP redistribution round-trips and an old untuned queue is never recalculated', () => {
  const s = startRun({ profile: createProfile(), stage: 35, seed: 11, runId: 'advance-35' });
  s.time = getStagePhases(35)[0].from;
  updateWaves(s, STEP);
  const saved = validateRun(exportRun(s));
  assert.ok(saved.ok, saved.reason);
  const after = prepare(saved.value);
  assert.deepEqual(after.director.queue, s.director.queue);
  const affected = snap => snap.director.queue.find(i => i.squadXp !== undefined);
  const item = affected(s);
  for (const patch of [
    { squadXp: 0 }, { squadXp: 1.1 }, { squadXp: ENEMIES[item.kind].xp }, { waveNum: 2 },
    { scoutXp: 7 }, { isElite: true }, { isBoss: true }, { kind: 'unknown' },
  ]) {
    const snap = exportRun(s);
    Object.assign(affected(snap), patch);
    assert.equal(validateRun(snap).ok, false);
  }
  const legacy = exportRun(s);
  for (const i of legacy.director.queue) delete i.squadXp;
  const accepted = validateRun(legacy);
  assert.ok(accepted.ok, accepted.reason);
  const restored = prepare(accepted.value);
  restored.paused = false;
  restored.time = restored.director.queue.at(-1).at;
  updateWaves(restored, STEP);
  for (const e of restored.enemies.slice(1)) assert.equal(e.xp, ENEMIES[e.kind].xp);
});
