import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {settleRun} from '../src/systems/progression.js';

function makeAbandonRun(profile, runId, {time, kills, wavesCleared, phase = 'abandon'}) {
  const state = createRun({
    seed: 1717,
    difficulty: 'normal',
    stage: 1,
    profile,
    runId,
  });
  state.phase = phase;
  state.time = time;
  state.kills = kills;
  state.wave.current = Math.max(1, wavesCleared + 1);
  state.wave.cleared = wavesCleared;
  return state;
}

test('an instant abandon with zero time, kills, and waves pays 0 and stays idempotent', () => {
  for (const [index, phase] of ['abandon', 'playing'].entries()) {
    const profile = createProfile();
    profile.currencies.coins = 120;
    profile.currency = 120;
    const state = makeAbandonRun(profile, `instant-abandon-${index}`, {
      time: 0,
      kills: 0,
      wavesCleared: 0,
      phase,
    });

    const first = settleRun(profile, state);
    assert.equal(first.result, 'abandon');
    assert.equal(first.runId, state.runId);
    assert.equal(first.currency, 0);
    assert.equal(first.coins, 0);
    assert.equal(first.exp, 0);
    assert.equal(first.blueprints, 0);
    assert.equal(first.manuals, 0);
    assert.equal(first.wallMats, 0);
    assert.equal(profile.currencies.coins, 120);
    assert.equal(profile.currency, 120);

    const second = settleRun(profile, state);
    assert.equal(second, first);
    assert.equal(second.currency, 0);
    assert.equal(profile.currencies.coins, 120);
    assert.equal(profile.currency, 120);
  }
});

test('a non-empty abandon pays partial salvage strictly below defeat/victory and settles once', () => {
  const profile = createProfile();
  profile.currencies.coins = 100;
  profile.currency = 100;

  const abandonRun = makeAbandonRun(profile, 'partial-abandon-1', {
    time: 45,
    kills: 24,
    wavesCleared: 8,
    phase: 'abandon',
  });
  const first = settleRun(profile, abandonRun);
  assert.equal(first.result, 'abandon');
  assert.ok(first.coins > 0, 'partial abandon awards salvage coins');
  assert.ok(first.exp > 0, 'partial abandon awards commander EXP');
  assert.equal(first.currency, first.coins);
  assert.equal(profile.currencies.coins, 100 + first.coins);
  assert.equal(profile.currency, profile.currencies.coins);

  // Repeat settle must not pay again
  const second = settleRun(profile, abandonRun);
  assert.equal(second, first);
  assert.equal(profile.currencies.coins, 100 + first.coins);
  assert.equal(profile.currency, profile.currencies.coins);

  // Compare against defeat & victory on the same stage: abandon < defeat < victory
  const defeatProfile = createProfile();
  const defeatRun = makeAbandonRun(defeatProfile, 'compare-defeat', {
    time: 45,
    kills: 24,
    wavesCleared: 8,
    phase: 'defeat',
  });
  const defeatRes = settleRun(defeatProfile, defeatRun);

  const victoryProfile = createProfile();
  const victoryRun = makeAbandonRun(victoryProfile, 'compare-victory', {
    time: 120,
    kills: 130,
    wavesCleared: 20,
    phase: 'victory',
  });
  const victoryRes = settleRun(victoryProfile, victoryRun);

  assert.ok(first.coins < defeatRes.coins, `abandon (${first.coins}) < defeat (${defeatRes.coins})`);
  assert.ok(defeatRes.coins < victoryRes.coins, `defeat (${defeatRes.coins}) < victory (${victoryRes.coins})`);
});
