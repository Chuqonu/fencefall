import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {PROGRESSION_RULES, settleRun} from '../src/systems/progression.js';

const STATS = {time: 250, kills: 132, wave: 20};

function victory(profile, runId, seed, stage = 1) {
  const state = createRun({seed, difficulty: 'normal', stage, profile, runId});
  state.phase = 'victory';
  state.time = STATS.time;
  state.kills = STATS.kills;
  state.wave.current = STATS.wave;
  state.wave.cleared = STATS.wave;
  return state;
}

test('one victory pays once when settled twice', () => {
  const profile = createProfile();
  const startingCoins = profile.currencies.coins;
  const state = victory(profile, 'victory-once', 12, 1);
  const first = settleRun(profile, state);

  assert.equal(first.result, 'victory');
  assert.equal(first.runId, state.runId);
  assert.equal(first.stars, 3);
  assert.equal(first.isFirstClear, true);
  assert.ok(first.coins > 0);
  assert.equal(first.currency, first.coins);
  assert.equal(profile.currencies.coins, startingCoins + first.coins);
  assert.equal(profile.currency, startingCoins + first.coins);
  assert.equal(profile.campaign.highestCleared, 1);
  assert.equal(profile.campaign.stars.stage_1, 3);
  assert.equal(profile.best.normal.victories, 1);
  assert.deepEqual(profile.settledRuns, [state.runId]);

  const second = settleRun(profile, state);
  assert.equal(second, first);
  assert.equal(second.currency, first.currency);
  assert.equal(profile.currencies.coins, startingCoins + first.coins);
  assert.equal(profile.currency, startingCoins + first.coins);
  assert.equal(profile.best.normal.victories, 1);
  assert.deepEqual(profile.settledRuns, [state.runId]);
});

test('the first run does not pay again after exceeding the 128-entry settlement ledger window', () => {
  const profile = createProfile();
  const startingCoins = profile.currencies.coins;
  const firstId = 'paid-0';
  const opening = settleRun(profile, victory(profile, firstId, 100, 1));
  assert.equal(opening.result, 'victory');
  assert.equal(opening.isFirstClear, true);
  assert.ok(opening.coins > 0);

  let totalPaid = opening.coins;
  // Exceed the 128-entry settlementLedger window so paid-0 is evicted from the ledger
  // and must be caught by profile.settledRuns paid-id memory.
  const extra = PROGRESSION_RULES.settledRunLimit + 8;
  let repeatPayout = null;
  for (let index = 1; index <= extra; index += 1) {
    const paid = settleRun(profile, victory(profile, `paid-${index}`, 100 + index, 1));
    assert.equal(paid.result, 'victory');
    assert.equal(paid.isFirstClear, false);
    if (repeatPayout === null) repeatPayout = paid.coins;
    assert.equal(paid.coins, repeatPayout);
    totalPaid += paid.coins;
  }

  const distinct = extra + 1;
  assert.ok(distinct > PROGRESSION_RULES.settledRunLimit);
  assert.equal(profile.settledRuns.length, distinct);
  assert.equal(new Set(profile.settledRuns).size, distinct);
  assert.equal(profile.settledRuns[0], firstId);
  assert.equal(profile.settlementLedger[firstId], undefined, 'firstId aged out of the 128-entry ledger');
  assert.equal(profile.currencies.coins, startingCoins + totalPaid);
  assert.equal(profile.currency, startingCoins + totalPaid);
  assert.equal(profile.best.normal.victories, distinct);

  // A fresh run state with no settlement relies on settledRuns paid-id memory to block replay.
  const replay = victory(profile, firstId, 900, 1);
  assert.equal(replay.settlement, null);
  const before = profile.currencies.coins;
  const again = settleRun(profile, replay);

  assert.equal(profile.currencies.coins, before);
  assert.equal(profile.currency, startingCoins + totalPaid);
  assert.equal(profile.best.normal.victories, distinct);
  assert.equal(profile.settledRuns.filter(id => id === firstId).length, 1);
  assert.equal(again.runId, firstId);
  assert.equal(again.coins, 0);
});
