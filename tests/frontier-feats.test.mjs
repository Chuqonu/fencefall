import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun } from '../src/engine.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { getTrialFeats, getTrialRecord } from '../src/systems/frontier.js';

function trial(stage) {
  const p = createProfile();
  p.campaign.highestCleared = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile: p, stage, trial: true, seed: 11 });
  s.systems.frontier = { id: getStageSpec(stage).frontier.id, wave: 20 };
  return s;
}

const scenarios = [
  [270, { fastLinks: 5, guidedLinks: 3, volleys: 1 }, { fastLinks: 4 }, { guidedLinks: 2 }],
  [280, { darkGuided: 3, manualLights: 3, volleys: 0 }, { darkGuided: 2 }, { volleys: 1 }],
  [290, { review: { cartStop: { count: 9 } }, brakes: 4, volleys: 1 },
    { review: { cartStop: { count: 8 } } }, { brakes: 3 }, 4],
  [300, { blockMask: 15, review: { coreStop: { count: 3, wave: 20 } }, volleys: 0 },
    { blockMask: 13 }, { review: { coreStop: { count: 3, wave: 19 } } }],
  [210, { review: { discharged: { count: 2 } }, breaks: 9, volleys: 0 },
    { review: { discharged: { count: 1 } } }, { volleys: 1 }],
  [220, { interrupts: 5, pilotKills: 2 }, { interrupts: 4 }, { pilotKills: 1 }, 4],
  [230, { bossAction: { kind: 'prism', count: 3, result: 'countered' }, volleys: 1, meltdowns: 1 },
    { bossAction: { kind: 'prism', count: 2, result: 'missed' } }, { meltdowns: 2 }],
  [240, { review: { jam: { count: 4 } }, manualJams: 2 }, { review: { jam: { count: 2 } } }, { manualJams: 1 }, 3],
  [250, { review: { tideStop: { count: 4 } }, bossAction: { kind: 'valve', result: 'countered' }, vented: 1200, meltdowns: 1 },
    { bossAction: { kind: 'valve', result: 'missed' } }, { vented: 1199.999 }],
  [260, { blockMask: 15, review: { jam: { count: 2, wave: 20 } } }, { blockMask: 13 },
    { review: { jam: { count: 2, wave: 19 } } }, 6],
];

const achievements = s => getTrialFeats(s)?.filter(x => x.achieved).map(x => x.bit);

for (const [stage, full, partial, excess, limit] of scenarios) {
  test('trial ' + stage + ' keeps response and mastery independent with inclusive limits', () => {
    const s = trial(stage);
    const f = s.systems.frontier;
    Object.assign(f, full);
    if (limit) s.overdrive.uses = limit;
    const preview = getTrialFeats(stage);
    assert.equal(preview.length, 3);
    for (const item of preview) {
      assert.ok(item.name.zh && item.name.en && item.goal.zh && item.goal.en);
      assert.equal(item.met, false);
      assert.equal(item.achieved, false);
      assert.ok(['min', 'max', 'win'].includes(item.requirement));
      for (const other of item.limits) assert.ok(other.name.zh && other.name.en && other.target >= 0);
    }
    assert.deepEqual(achievements(s), []);
    assert.deepEqual(getTrialFeats(s).map(f => f.met), [false, true, true]);
    s.phase = 'defeat';
    assert.deepEqual(achievements(s), []);
    s.phase = 'victory';
    assert.deepEqual(achievements(s), [0, 1, 2]);
    Object.assign(f, partial);
    assert.deepEqual(achievements(s), [0, 2]);
    Object.assign(f, full, excess);
    assert.deepEqual(achievements(s), [0, 1]);
    Object.assign(f, full);
    if (limit) {
      s.overdrive.uses++;
      assert.deepEqual(achievements(s), [0, 1]);
      s.overdrive.uses--;
    }
    f.wave = 19;
    assert.deepEqual(achievements(s), [0]);
    f.wave = 20;
    f.id = 'wrong';
    assert.deepEqual(achievements(s), [0]);
    delete s.systems.frontier;
    assert.deepEqual(achievements(s), [0]);
    s.endless = true;
    assert.equal(getTrialFeats(s), null);
    s.endless = false;
    s.trial = false;
    assert.equal(getTrialFeats(s), null);
  });
}

test('trial records respect unlocks, legacy clears, individual bits and invalid input', () => {
  const p = trial(210).profileSnapshot;
  for (const stage of [null, [], {}, 200, -210, '210', 210.5, 211, Infinity]) {
    assert.equal(getTrialFeats(stage), null);
    assert.equal(getTrialRecord(p, stage), null);
  }
  p.campaign.frontierTrials = [210];
  const earned = () => getTrialRecord(p, 210).map(f => f.earned);
  delete p.campaign.frontierFeats;
  assert.deepEqual(earned(), [true, false, false]);
  for (const [bits, values] of [[1, [true, true, false]], [2, [true, false, true]], [3, [true, true, true]],
    [-1, [true, false, false]], ['3', [true, false, false]]]) {
    p.campaign.frontierFeats = { 210: bits };
    assert.deepEqual(earned(), values);
  }
  p.campaign.frontierFeats = { 210: 3 };
  p.campaign.frontierTrials = [];
  assert.deepEqual(earned(), [false, false, false]);
  p.campaign.frontierTrials = [210];
  p.campaign.highestCleared = 209;
  assert.deepEqual(earned(), [false, false, false]);
});
