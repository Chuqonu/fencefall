import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, step, takeEvents } from '../src/engine.js';
import { getStagePhases, walkerHp } from '../src/data/expeditions.js';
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
