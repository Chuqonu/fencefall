import test from 'node:test';
import assert from 'node:assert/strict';
import { ENEMIES } from '../src/data/enemies.js';
import { getStagePhases, getStageSpec, TOTAL_STAGES } from '../src/data/expeditions.js';

test('catalog first appearances follow the actual wave rosters, including summoned units', () => {
  const seen = new Map();
  const latest = Math.max(...Object.values(ENEMIES).map(def => def.firstStage));
  assert.ok(latest <= TOTAL_STAGES);
  for (let n = 1; n <= latest; ++n) {
    for (const phase of getStagePhases(n)) {
      for (const group of phase.groups) {
        const special = ENEMIES[group.kind].special;
        const kinds = [group.kind, special?.summonKind, special?.splitKind];
        if (group.isElite) kinds.push(special?.eliteSummonKind);
        for (const kind of kinds) if (kind && !seen.has(kind)) seen.set(kind, n);
      }
    }
  }
  for (const e of Object.values(ENEMIES)) assert.equal(e.firstStage, seen.get(e.id), e.id);
});

test('intel respects partial healing suppression, attack type and the difference between a shield and control immunity', () => {
  for (const stage of [9, 17, 19]) assert.doesNotMatch(getStageSpec(stage).summary.zh, /禁疗/);
  const warden = ENEMIES.boss_warden;
  assert.equal(warden.ballisticMult, .35);
  assert.equal(warden.statusImmune.includes('freeze'), false);
  assert.doesNotMatch(warden.description.zh, /免疫控制/);
  assert.match(warden.description.en, /Ice Storm/);
  assert.equal(ENEMIES.splitter.resists.fire, 1.5);
  assert.doesNotMatch(ENEMIES.splitter.description.zh, /范围爆破 \+50/);
  assert.doesNotMatch(ENEMIES.boss_chaos_maker.description.en, /S100|150\/200/);
  assert.doesNotMatch(ENEMIES.boss_chaos_maker.description.zh, /100\/150\/200/);
  for (const { description } of Object.values(ENEMIES)) {
    assert.ok(description.zh.trim().length > 0 && description.en.trim().length > 0);
  }
});
