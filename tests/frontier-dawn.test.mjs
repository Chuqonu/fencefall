import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProfile, exportRun, prepare, setManualAim, startRun, triggerOverdrive,
} from '../src/engine.js';
import { STEP } from '../src/shared.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { BEAM_RADIUS, TRACKS } from '../src/data/frontier-signals.js';
import { validateRun } from '../src/storage.js';
import { addProjectile, applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import {
  frontierDamage, getFrontierCue, getFrontierObjective, getFrontierReview, getTrialFeats, getTrialRecord,
  tideBoost, updateFrontier, validateFrontierState,
} from '../src/systems/frontier.js';
import { updateWaves } from '../src/systems/waves.js';

function encounter(stage, wave, trial = false) {
  const p = createProfile();
  p.campaign.highestCleared = stage;
  p.campaign.firstCleared['stage_' + stage] = true;
  const s = startRun({ profile: p, stage, trial, seed: 11, runId: 'late-' + stage });
  assert.equal(s.trial, trial);
  waveStart(s, wave);
  return s;
}

function waveStart(s, wave) {
  s.enemies.length = s.director.queue.length = 0;
  s.time = getStagePhases(s.stageNumber)[wave - 1].from + 2;
  s.director.nextWave = wave - 1;
  s.wave.current = wave;
  updateWaves(s, STEP);
  for (const e of s.enemies) e.y = 64;
  if (wave !== 16) assert.ok(leader(s));
  assert.ok(validateFrontierState(zone(s), s.stageNumber));
}

const zone = s => s.systems.frontier;
const leader = s => s.enemies.find(e => (e.isElite || e.isBoss) && !e.dead);
const target = (s, id) => s.enemies.find(e => e.id === id);
function tick(s, dt = STEP) {
  s.time += dt;
  updateFrontier(s, dt, applyWallDamage, addProjectile);
}
function hit(s, e, type = 'physical', dot = false) {
  return frontierDamage(s, e, 100, type, type === 'physical' ? 'gun' : 'electro_pierce', dot);
}
function kill(s, e) {
  // A carrier or escort may still have V14's per-hit shield.
  for (let i = 0; i < 16 && !e.dead && e.hp > 0; i++) {
    damageEnemy(s, e, 1e10, { damageType: 'physical', skillId: 'gun', noCrit: true, allowProcs: false });
  }
  assert.ok(e.dead || e.hp <= 0);
}
function drive(s) {
  s.overdrive.charge = s.overdrive.maxCharge;
  assert.ok(triggerOverdrive(s).ok);
  tick(s);
}
function resume(s) {
  const saved = validateRun(exportRun(s));
  assert.ok(saved.ok, 'S' + s.stageNumber + ' · W' + s.wave.current + ' · ' + saved.reason);
  const after = prepare(saved.value);
  assert.ok(after.paused);
  assert.deepEqual(zone(after), zone(s));
  assert.deepEqual(getFrontierCue(after, 'zh'), getFrontierCue(s, 'zh'));
  assert.deepEqual(getFrontierCue(after, 'en'), getFrontierCue(s, 'en'));
  assert.deepEqual(getFrontierObjective(after), getFrontierObjective(s));
  assert.deepEqual(getTrialFeats(after), getTrialFeats(s));
  after.paused = false;
  return after;
}

function reject(s, mutate) {
  const snapshot = exportRun(s);
  mutate(zone(snapshot), snapshot);
  assert.equal(validateRun(snapshot).ok, false);
}

test('a tether uses a real escort and the pursuit window survives death, pause and reload', () => {
  let s = encounter(261, 3);
  const count = s.enemies.length;
  tick(s);
  const link = zone(s).link;
  assert.equal(s.enemies.length, count);
  assert.ok(link && link.aId !== link.bId);
  assert.ok(target(s, link.aId).isElite && target(s, link.bId).frontierAuxiliary);
  assert.match(getFrontierCue(s, 'zh').label, /锚索/);
  kill(s, target(s, link.bId));
  assert.equal(link.remainingId, link.aId);
  s = resume(s);
  assert.match(getFrontierCue(s).label, /Pursue/);
  hit(s, leader(s), 'fire', true);
  assert.ok(zone(s).link);
  hit(s, leader(s));
  assert.equal(zone(s).link, null);
  assert.equal(getFrontierObjective(s).count, 1);
  assert.equal(hit(s, leader(s)), 132);
  assert.equal(getFrontierReview({ ...s, phase: 'victory' }).key, 'linkCut');
  assert.equal(getFrontierObjective(resume(s)).count, 1);
});

test('the trial requires spaced follow-up hits, an aimed impact, or the second kill', () => {
  for (const method of ['spaced', 'aim', 'kill']) {
    const s = encounter(270, 3, true);
    tick(s);
    kill(s, target(s, zone(s).link.bId));
    const e = leader(s);
    hit(s, e);
    hit(s, e);
    assert.equal(zone(s).link.hits, 1);
    if (method === 'spaced') {
      tick(s, .5);
      hit(s, e);
      assert.equal(zone(s).link.hits, 2);
      tick(s, .5);
      hit(s, e);
    } else if (method === 'aim') {
      setManualAim(s, true, e.x, e.y);
      hit(s, e);
      assert.equal(zone(s).guidedLinks, 1);
    } else kill(s, e);
    assert.equal(zone(s).link, null);
    assert.equal(zone(s).fastLinks, 1);
  }
  const s = encounter(270, 3, true);
  tick(s);
  tick(s, 6.5);
  assert.equal(zone(s).volleys, 1);
  assert.equal(zone(s).review.snap.wave, 3);
  assert.ok(s.projectiles.some(p => p.owner === 'enemy'));
});

test('beam edges are inclusive, off-beam leaders can be revealed by aimed fire or six deliberate hits', () => {
  const first = encounter(271, 3);
  const e = leader(first);
  const x = 180 + 166 * Math.sin((first.time + STEP) * Math.PI / 4.65);
  e.x = x + (x > 180 ? -BEAM_RADIUS : BEAM_RADIUS);
  tick(first);
  assert.equal(e.frontierRevealed, true);
  assert.equal(getFrontierObjective(first).count, 1);
  for (const method of ['aim', 'hits']) {
    let s = encounter(280, 3, true);
    tick(s);
    assert.equal(zone(s).beamX, null);
    assert.match(getFrontierCue(s).label, /Dark/);
    assert.equal(hit(s, leader(s)), 48);
    s = resume(s);
    if (method === 'aim') {
      setManualAim(s, true, 120, 50);
      hit(s, leader(s));
      assert.equal(zone(s).manualLights, 1);
      assert.equal(zone(s).darkGuided, 1);
    } else {
      for (let i = 0; i < 5; i++) {
        tick(s, .56);
        hit(s, leader(s));
      }
    }
    assert.equal(leader(s).frontierRevealed, true);
    assert.equal(zone(s).darkLights, 1);
    assert.equal(zone(resume(s)).review.beaconLit.count, 1);
  }
});

test('hiding a second time belongs to the Queen, and a missed light actually launches a salvo', () => {
  const s = encounter(280, 20, true);
  const boss = leader(s);
  assert.equal(boss.kind, 'boss_wasp_queen');
  tick(s);
  setManualAim(s, true, boss.x, boss.y);
  hit(s, boss);
  assert.ok(boss.frontierRevealed);
  boss.hp = boss.maxHp * .4;
  tick(s, 2.7);
  assert.equal(boss.frontierHiddenTwice, true);
  assert.equal(boss.frontierRevealed, false);
  const x = 180 + 166 * Math.sin((s.time + 4.8) * Math.PI / 4.65);
  boss.x = x > 180 ? 55 : 305;
  tick(s, 4.8);
  assert.equal(zone(s).review.fog.count, 1);
  assert.equal(boss.frontierRevealed, true);
  assert.ok(s.projectiles.length >= 6);
});

test('rail gates accelerate carriers, consume each crossing once and can be jammed by control or Overdrive', () => {
  let s = encounter(281, 3);
  let e = leader(s);
  assert.ok(e.frontierCarrier && !e.frontierGate);
  assert.ok(tideBoost(s, e, 1) > 1.5);
  assert.equal(tideBoost(s, e, .8), 1);
  e.y = TRACKS[0];
  tick(s);
  assert.equal(e.frontierGate, 1);
  assert.equal(e.frontierStacks, 3);
  s = resume(s);
  e = leader(s);
  hit(s, e, 'fire');
  hit(s, e, 'ice', true);
  assert.equal(e.frontierStacks, 3);
  for (const type of ['ice', 'electric', 'ice']) {
    hit(s, e, type);
    tick(s, .2);
  }
  assert.equal(zone(s).brakes, 1);
  e.y = TRACKS[0] - 20;
  tick(s);
  e.y = TRACKS[0] + 5;
  tick(s);
  assert.equal(e.frontierDue, 0);
  e.y = TRACKS[1];
  tick(s);
  drive(s);
  assert.equal(e.frontierGate, 2);
  assert.equal(zone(s).jammedRails, 2);
  assert.equal(zone(s).review.cartStop.count, 1);
  assert.equal(getFrontierObjective(s).count, 1);
  resume(s);
});

test('an entry alert applies to the final rail boss, vanguards and every trial carrier, with a real projectile penalty', () => {
  for (const [stage, wave, trial, arms] of [[283, 3, false, false], [284, 3, false, true], [290, 20, false, true],
    [290, 5, false, false], [290, 5, true, true]]) {
    const s = encounter(stage, wave, trial);
    tick(s);
    assert.equal(!!leader(s).frontierDue, arms);
    if (!arms) continue;
    tick(s, 5);
    assert.equal(zone(s).volleys, 1);
    assert.equal(zone(s).review.railShell.count, 1);
    assert.ok(s.projectiles.length >= 4);
  }
});

test('the three early sectors remove real weapons from the Citadel, and alternating hits stop its exposed core', () => {
  let s = encounter(300, 3, true);
  assert.equal(zone(s).modules, 7);
  for (const wave of [3, 4]) {
    if (wave !== 3) waveStart(s, wave);
    tick(s);
    const link = zone(s).link;
    assert.ok(link);
    kill(s, target(s, link.bId));
    hit(s, target(s, link.aId));
  }
  s = resume(s);
  assert.equal(zone(s).modules, 6);
  assert.equal(zone(s).blockMask, 1);
  waveStart(s, 10);
  tick(s);
  setManualAim(s, true, 100, 100);
  for (const e of s.enemies.filter(e => e.isElite)) hit(s, e);
  setManualAim(s, false);
  assert.equal(zone(s).modules, 4);
  assert.equal(zone(s).blockMask, 3);
  waveStart(s, 15);
  for (const e of s.enemies.filter(e => e.isElite)) kill(s, e);
  assert.equal(zone(s).modules, 0);
  assert.equal(zone(s).blockMask, 7);
  waveStart(s, 18);
  tick(s);
  assert.equal(zone(s).pulse.bit, 0);
  hit(s, leader(s));
  tick(s, .2);
  hit(s, leader(s));
  assert.equal(zone(s).pulse.hits, 1);
  s = resume(s);
  hit(s, leader(s), 'electric');
  drive(s);
  assert.equal(zone(s).pulse, null);
  assert.equal(zone(s).blockMask, 15);
  waveStart(s, 20);
  tick(s);
  assert.equal(zone(s).pulse.bit, 0);
  assert.equal(leader(s).kind, 'boss_chaos_maker');
  setManualAim(s, true, 180, 50);
  hit(s, leader(s));
  tick(s, .2);
  hit(s, leader(s));
  assert.equal(zone(s).review.coreStop.wave, 20);
  assert.equal(zone(s).review.coreStop.count, 2);
  tick(s, 2.7);
  hit(s, leader(s));
  tick(s, .2);
  hit(s, leader(s));
  assert.equal(zone(s).review.coreStop.count, 3);
  assert.equal(getFrontierObjective(s).count, 4);
  s.phase = 'victory';
  assert.deepEqual(getTrialFeats(s).map(g => g.achieved), [true, true, true]);
});

test('surviving weapons attach to the core one by one with different counters and no replay after interruption', () => {
  let s = encounter(300, 20);
  tick(s);
  for (const [bit, type] of [[1, 'physical'], [2, 'energy'], [4, 'ice'], [0, 'physical']]) {
    assert.equal(zone(s).pulse.bit, bit);
    s = resume(s);
    if (bit) {
      hit(s, leader(s), 'fire');
      assert.equal(zone(s).pulse.hits, 0);
    }
    for (let i = 0; i < 4; i++) {
      hit(s, leader(s), type);
      tick(s, .2);
    }
    assert.equal(zone(s).pulse, null);
    if (bit) tick(s, 2.8);
  }
  assert.equal(zone(s).review.moduleStop.count, 3);
  assert.equal(zone(s).review.coreStop.count, 1);
  assert.equal(zone(s).modules, 0);
  assert.equal(zone(s).blockMask, 8);
});

test('snapshots reject malformed signals, phantom weapons, impossible counters and unsupported actor fields', () => {
  const linked = encounter(270, 3, true);
  tick(linked);
  for (const patch of [{ until: linked.time + 900 }, { hits: -1 }, { bId: zone(linked).link.aId },
    { remainingId: 'e0' }, { pursuitAt: 0 }, { guided: 1 }]) {
    reject(linked, f => Object.assign(f.link, patch));
  }
  reject(linked, f => { f.fastLinks = 1; });
  const beacon = encounter(280, 3);
  tick(beacon);
  reject(beacon, f => { f.beamX = -55; });
  reject(beacon, f => { f.darkLights = 1; });
  reject(beacon, (_, s) => { leader(s).frontierRevealed = 1; });
  const rail = encounter(281, 3);
  reject(rail, (_, s) => { leader(s).frontierGate = 3; });
  reject(rail, (_, s) => { leader(s).frontierGate = -1; });
  reject(rail, f => { f.brakes = 8; });
  const final = encounter(300, 20);
  tick(final);
  for (const patch of [{ bit: 2 }, { hits: 4 }, { at: '1' }, { lastType: 'magic' }, { until: final.time + 10 }]) {
    reject(final, f => Object.assign(f.pulse, patch));
  }
  reject(final, f => { f.modules = 8; });
  reject(final, f => { f.quota = 1; });
  reject(final, f => { f.sectorScore = 8; });
  reject(final, (_, s) => { delete s.systems.frontier; });
});

test('Dawn pulses use one existing escort on W16 and reserve a second only if the W18 captain was lost', () => {
  for (const wave of [16, 18]) {
    let s = encounter(300, wave, true);
    if (wave === 18) kill(s, leader(s));
    const size = s.enemies.length;
    const roster = s.enemies.map(e => [e.id, e.hp, e.xp, e.isElite, e.dropsRoulette]);
    tick(s, 1.09);
    assert.equal(zone(s).pulse, null);
    tick(s, .02);
    const { id, relay } = zone(s).pulse;
    assert.equal(relay, wave);
    assert.equal(zone(s).relayWave, wave);
    assert.equal(target(s, id).frontierRelay, true);
    assert.equal(target(s, id).isElite, false);
    assert.equal(target(s, id).frontierPriority, true);
    assert.equal(s.enemies.length, size);
    assert.deepEqual(s.enemies.map(e => [e.id, e.hp, e.xp, e.isElite, e.dropsRoulette]), roster);
    s = resume(s);
    reject(s, f => { f.relayWave = 17; });
    reject(s, f => { f.relayWave = 19; });
    reject(s, f => { delete f.pulse.relay; });
    reject(s, f => { f.pulse.relay = wave === 16 ? 18 : 16; });
    reject(s, (_, snap) => { target(snap, id).frontierRelay = 1; });
    reject(s, (_, snap) => { target(snap, id)._spawnedInWave = false; });
    reject(s, (_, snap) => { delete target(snap, id).frontierRelay; });
    kill(s, target(s, id));
    assert.equal(zone(s).pulse, null);
    assert.equal(zone(s).review.moduleStop.count, 1);
    s = resume(s);
    tick(s, 3);
    assert.equal(zone(s).pulse, null, 'the same escort wave cannot prime twice');
  }
  const captain = encounter(300, 18);
  tick(captain, 1.2);
  assert.equal(zone(captain).pulse.id, leader(captain).id);
  assert.equal(zone(captain).pulse.relay, 18);
  assert.equal(captain.enemies.some(e => e.frontierRelay), false);
  const earlier = encounter(299, 18);
  kill(earlier, leader(earlier));
  tick(earlier, 1.2);
  assert.equal(zone(earlier).pulse, null);
});

test('a lingering relay cannot replace the final boss counter, including on a resumed W20', () => {
  let s = encounter(300, 18, true);
  const f = zone(s);
  f.blockMask = 7;
  f.modules = 0;
  tick(s);
  assert.equal(f.pulse.bit, 0);
  assert.ok(getFrontierCue(s, 'en').label.startsWith('Relay'));
  assert.ok(getFrontierCue(s, 'zh').label.startsWith('中继核'));
  const id = f.pulse.id;
  f.wave = s.wave.current = 20;
  s.director.nextWave = 20;
  s = resume(s);
  kill(s, target(s, id));
  assert.equal(zone(s).review.coreStop.wave, 18);
  assert.equal(getTrialFeats(s)[2].limits[0].count, 0);
});

test('Morning Star allows a visible entrance and still charges if slowed or hit hard first', () => {
  for (const branch of ['position', 'burst', 'delay']) {
    let s = encounter(300, 20);
    leader(s).y = 20;
    tick(s, .8);
    assert.equal(zone(s).pulse, null);
    s = resume(s);
    const boss = leader(s);
    if (branch === 'position') boss.y = 45;
    if (branch === 'burst') boss.hp = Math.floor(boss.maxHp * .82);
    tick(s, branch === 'delay' ? 2.01 : STEP);
    assert.equal(zone(s).pulse.id, boss.id);
    assert.equal(zone(s).pulse.relay, undefined);
    reject(s, f => { f.relayWave = 18; f.pulse.relay = 18; });
    assert.equal(zone(s).pulse.hits, 0);
    assert.equal(zone(s).pulse.until, s.time + 4.6);
  }
});

function bareCore(legacy = false) {
  const s = encounter(300, 20, true);
  const f = zone(s);
  f.modules = 0;
  f.blockMask = 7;
  if (legacy) delete f.coreFocused;
  tick(s);
  assert.equal(f.pulse.bit, 0);
  return s;
}

test('the new trial keeps the charging core in view for three beats before a passive interrupt', () => {
  let s = bareCore();
  assert.equal(zone(s).coreFocused, false);
  assert.ok(getFrontierCue(s, 'en').hint.includes('Overdrive'));
  assert.ok(getTrialFeats(s)[2].goal.zh.includes('手瞄'));
  for (let i = 0; i < 3; i++) {
    hit(s, leader(s), i % 2 ? 'electric' : 'physical');
    assert.equal(zone(s).pulse.hits, i + 1);
    tick(s, 1.03);
    hit(s, leader(s), i % 2 ? 'physical' : 'electric');
    assert.equal(zone(s).pulse.hits, i + 1);
    s = resume(s);
    tick(s, .08);
  }
  hit(s, leader(s), 'electric');
  assert.equal(zone(s).pulse, null);
  assert.equal(zone(s).review.coreStop.count, 1);
  assert.equal(zone(s).coreFocused, false);
  assert.equal(getTrialFeats(s)[2].limits[0].count, 0);
  tick(s, 1.51);
  assert.equal(zone(s).pulse.bit, 0);
  setManualAim(s, true, leader(s).x, leader(s).y);
  hit(s, leader(s));
  assert.equal(zone(s).pulse.hits, 2);
  assert.equal(zone(s).pulse.focus, 'aim');
  assert.equal(zone(s).coreFocused, false);
  s = resume(s);
  setManualAim(s, true, leader(s).x, leader(s).y);
  tick(s, .16);
  hit(s, leader(s));
  assert.equal(zone(s).pulse, null);
  assert.equal(zone(s).coreFocused, true);
  assert.equal(getTrialFeats(s)[2].limits[0].count, 1);
  tick(s, 1.51);
  kill(s, leader(s));
  assert.equal(zone(s).review.coreStop.count, 3);
  s.phase = 'victory';
  assert.equal(getTrialFeats(s)[2].achieved, true);
});

test('a shot under Overdrive or a deliberate activation qualifies only on a successful final interrupt', () => {
  let s = bareCore();
  drive(s);
  assert.equal(zone(s).pulse.focus, 'boost');
  assert.equal(zone(s).pulse.hits, 2);
  s = resume(s);
  tick(s, 4.3);
  assert.equal(zone(s).volleys, 1);
  assert.equal(zone(s).coreFocused, false);

  s = bareCore();
  hit(s, leader(s));
  drive(s);
  tick(s, .2);
  hit(s, leader(s), 'electric');
  assert.equal(zone(s).coreFocused, true);
  assert.equal(zone(s).review.coreStop.count, 1);
  s = resume(s);
  assert.equal(zone(s).coreFocused, true);

  s = encounter(300, 20, true);
  zone(s).modules = 0;
  zone(s).blockMask = 7;
  leader(s).y = 16;
  drive(s);
  assert.equal(zone(s).pulse, null);
  leader(s).y = 48;
  tick(s);
  hit(s, leader(s));
  assert.equal(zone(s).pulse.focus, 'active');
  kill(s, leader(s));
  assert.equal(zone(s).coreFocused, true);
  const relay = encounter(300, 18, true);
  zone(relay).modules = 0;
  zone(relay).blockMask = 7;
  tick(relay);
  drive(relay);
  kill(relay, leader(relay));
  assert.equal(zone(relay).review.coreStop.wave, 18);
  assert.equal(zone(relay).coreFocused, false);
});

test('pre-existing trial snapshots and records retain their original Until Dawn condition', () => {
  let s = bareCore(true);
  assert.equal(zone(s).coreFocused, undefined);
  assert.equal(getTrialFeats(s)[2].goal.zh.includes('手瞄'), false);
  for (let i = 0; i < 3; i++) {
    if (i) tick(s, 2.61);
    s = resume(s);
    for (const type of ['physical', 'electric', 'physical', 'electric']) {
      hit(s, leader(s), type);
      tick(s, .16);
    }
    assert.equal(zone(s).pulse, null);
    assert.equal(zone(s).review.coreStop.count, i + 1);
  }
  s.phase = 'victory';
  assert.equal(getTrialFeats(s)[2].achieved, true);
  const profile = s.profileSnapshot;
  profile.campaign.frontierTrials = [300];
  profile.campaign.frontierFeats = { 300: 3 };
  assert.deepEqual(getTrialRecord(profile, 300).map(feat => feat.earned), [true, true, true]);
});

test('the focus flag is rejected on forged pulses, old snapshots, ordinary stages and modules', () => {
  const s = bareCore();
  for (const value of [1, null, 'yes', true]) reject(s, f => { f.coreFocused = value; });
  reject(s, f => { f.pulse.focus = 'other'; });
  reject(s, f => { f.pulse.focus = 'boost'; });
  const older = bareCore(true);
  reject(older, f => { f.pulse.focus = 'aim'; });
  const module = encounter(300, 20, true);
  tick(module);
  reject(module, f => { f.pulse.focus = 'boost'; });
  const ordinary = encounter(300, 20);
  tick(ordinary);
  assert.equal(zone(ordinary).coreFocused, undefined);
  reject(ordinary, f => { f.coreFocused = false; });
  const other = encounter(270, 3, true);
  reject(other, f => { f.coreFocused = false; });
});
