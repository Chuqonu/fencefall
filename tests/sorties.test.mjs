// 200-stage campaign progression, milestone wave rosters, unlocking, stars, and first-clear rewards.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {createController} from '../src/boot.js';
import {
  CHAPTERS,
  EXPEDITIONS,
  STAGE_ORDER,
  STAGES,
  TOTAL_STAGES,
  WAVES_PER_STAGE,
  getStagePhases,
  getStageSpec,
  highestClearedStage,
  highestUnlockedStage,
  isStageUnlocked,
  nextStageId,
  stageClearRecord,
  totalStarsEarned,
} from '../src/data/expeditions.js';
import {updateWaves} from '../src/systems/waves.js';
import {settleRun} from '../src/systems/progression.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function seesKind(state, kind) {
  const enemies = Array.isArray(state.enemies) ? state.enemies : [];
  const queue = Array.isArray(state.director?.queue) ? state.director.queue : [];
  return enemies.some(enemy => enemy && enemy.kind === kind)
    || queue.some(item => item && item.kind === kind);
}

function schedule(expedition, time, runId) {
  const state = createRun({expedition, seed: 3, runId});
  state.time = time;
  updateWaves(state, 0);
  return state;
}

test('exactly 360 sequential campaign stages exist across 36 chapters with 20 waves each and landmark bosses', () => {
  assert.equal(TOTAL_STAGES, 360);
  assert.equal(STAGE_ORDER.length, TOTAL_STAGES);
  assert.equal(CHAPTERS.length, 36);
  assert.equal(WAVES_PER_STAGE, 20);

  for (let n = 1; n <= TOTAL_STAGES; n += 1) {
    const id = `stage_${n}`;
    const s = STAGES[id];
    assert.ok(s, `stage ${id}`);
    assert.equal(s.stage, n);
    assert.equal(EXPEDITIONS[id], s);
    assert.ok(s.name.en.includes(`Stage ${n}`));
    assert.ok(s.name.zh.includes(`第 ${n} 关`));
    assert.ok(s.firstClearBonus >= 80);
  }

  // Verify iconic landmark bosses & lazy 20-wave phase expansion
  const landmarks = {
    5: 'boss_corpse_ball',
    10: 'boss_corpse_ball',
    15: 'boss_glutton',
    20: 'boss_abyssal',
    35: 'boss_harvester',
    40: 'boss_elem_breaker',
    45: 'boss_flame_overlord',
    50: 'boss_storm_vanguard',
    54: 'boss_warden',
    100: 'boss_chaos_maker',
    150: 'boss_chaos_maker',
    174: 'boss_flame_overlord',
    200: 'boss_chaos_maker',
  };
  for (const [nStr, expectedBoss] of Object.entries(landmarks)) {
    const n = Number(nStr);
    const spec = getStageSpec(n);
    assert.equal(spec.boss, expectedBoss, `stage ${n} boss`);
    const phases = getStagePhases(n);
    assert.equal(phases.length, 20, `stage ${n} phases`);
    assert.equal(phases[19].isBossWave, true, `stage ${n} wave 20 is boss wave`);
  }

  assert.equal(nextStageId('stage_1'), 'stage_2');
  assert.equal(nextStageId('stage_199'), 'stage_200');
  assert.equal(nextStageId('stage_200'), 'stage_201');
  assert.equal(nextStageId('stage_260'), 'stage_261');
  assert.equal(nextStageId('stage_299'), 'stage_300');
  assert.equal(nextStageId('stage_300'), 'stage_301');
  for (let n = 301; n < TOTAL_STAGES; n++) {
    assert.equal(nextStageId('stage_' + n), 'stage_' + (n + 1));
  }
  assert.equal(nextStageId('stage_360'), null);
});

test('createRun preserves stage_1..stage_200 and milestone stages spawn their signature v6 enemies and bosses', () => {
  assert.equal(createRun({expedition: 'stage_1'}).expedition, 'stage_1');
  assert.equal(createRun({expedition: 'stage_200'}).expedition, 'stage_200');
  assert.equal(seesKind(schedule('stage_4', 60, 's4-bball'), 'basketball'), true);
  assert.equal(seesKind(schedule('stage_5', 230, 's5-boss'), 'boss_corpse_ball'), true);
  assert.equal(seesKind(schedule('stage_6', 60, 's6-crow'), 'crow'), true);
  assert.equal(seesKind(schedule('stage_8', 60, 's8-shield'), 'shield'), true);
  assert.equal(seesKind(schedule('stage_9', 60, 's9-bandage'), 'bandage'), true);
  assert.equal(seesKind(schedule('stage_15', 230, 's15-glutton'), 'boss_glutton'), true);
  assert.equal(seesKind(schedule('stage_16', 60, 's16-armored'), 'armored'), true);
  assert.equal(seesKind(schedule('stage_20', 230, 's20-abyssal'), 'boss_abyssal'), true);
  assert.equal(seesKind(schedule('stage_35', 230, 's35-harvester'), 'boss_harvester'), true);
  assert.equal(seesKind(schedule('stage_45', 230, 's45-flame'), 'boss_flame_overlord'), true);
  assert.equal(seesKind(schedule('stage_100', 230, 's100-chaos'), 'boss_chaos_maker'), true);
  assert.equal(seesKind(schedule('stage_200', 230, 's200-chaos'), 'boss_chaos_maker'), true);
});

test('stage unlocking, 1-3 star mastery, and one-time first-clear bonus work sequentially', async () => {
  const profile = createProfile('zh');
  assert.equal(highestClearedStage(profile), 0);
  assert.equal(highestUnlockedStage(profile), 1);
  assert.equal(isStageUnlocked(profile, 'stage_1'), true);
  assert.equal(isStageUnlocked(profile, 'stage_2'), false);

  // Controller blocks locked Stage 2 before Stage 1 is cleared
  const api = await createController({storage: memoryStorage(), profile});
  assert.equal(api.act('start', {expedition: 'stage_2'}).reason, 'stageLocked');
  assert.equal(api.act('start', {expedition: 'stage_1'}).ok, true);

  // Clearing Stage 1 with full wall HP grants 3 stars + firstClearBonus bundle and unlocks Stage 2
  const run1 = createRun({expedition: 'stage_1', runId: 'clear-s1-first', seed: 1, profile});
  run1.phase = 'victory';
  run1.time = 150;
  run1.kills = 120;
  run1.wave.current = 20;
  run1.wave.cleared = 20;
  const s1 = settleRun(profile, run1);
  assert.equal(s1.stars, 3);
  assert.equal(s1.isFirstClear, true);
  assert.ok(s1.firstClearBonus && s1.firstClearBonus.coins > 0 && s1.firstClearBonus.diamonds >= 30);
  assert.ok(s1.firstClearBonus.gemId, 'first clear awards guaranteed gem');
  assert.equal(stageClearRecord(profile, 'stage_1').clears, 1);
  assert.equal(stageClearRecord(profile, 'stage_1').stars, 3);
  assert.equal(highestClearedStage(profile), 1);
  assert.equal(highestUnlockedStage(profile), 2);
  assert.equal(isStageUnlocked(profile, 'stage_2'), true);
  assert.equal(isStageUnlocked(profile, 'stage_3'), false);
  assert.equal(totalStarsEarned(profile), 3);

  // Re-clearing Stage 1 with damaged wall keeps best 3 stars and does NOT pay firstClearBonus again
  const run1Again = createRun({expedition: 'stage_1', runId: 'clear-s1-second', seed: 2, profile});
  run1Again.phase = 'victory';
  run1Again.time = 150;
  run1Again.kills = 120;
  run1Again.wave.current = 20;
  run1Again.wave.cleared = 20;
  run1Again.fence.hp = run1Again.fence.maxHp * 0.6;
  const s1Again = settleRun(profile, run1Again);
  assert.equal(s1Again.stars, 2);
  assert.equal(s1Again.isFirstClear, false);
  assert.equal(s1Again.firstClearBonus, null);
  assert.equal(stageClearRecord(profile, 'stage_1').stars, 3);
});

test('endless mode spawns escalating waves past Wave 20 with stage enemies and periodic elites', () => {
  const state = createRun({expedition: 'stage_20', seed: 5, runId: 'endless-roles'});
  state.phase = 'playing';
  state.endless = true;
  state.director.nextWave = WAVES_PER_STAGE;
  state.director.queue = [];
  state.director.done = true;
  state.time = 240;

  let sawBasketball = false;
  let sawHeavy = false;
  let sawElite = false;
  for (let i = 0; i < 6; i += 1) {
    state.enemies = [];
    state.director.queue = [];
    updateWaves(state, 0);
    sawBasketball = sawBasketball || seesKind(state, 'basketball');
    sawHeavy = sawHeavy || seesKind(state, 'heavy');
    sawElite = sawElite || state.director.queue.some(q => q.isElite) || state.enemies.some(e => e.isElite);
    state.time += 14;
  }
  assert.ok(state.wave.current > WAVES_PER_STAGE, `expected wave > 20, got ${state.wave.current}`);
  assert.equal(sawBasketball, true);
  assert.equal(sawHeavy, true);
  assert.equal(sawElite, true);
});
