import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProfile, startRun, togglePause, step, setManualAim, triggerOverdrive, exportRun, enterEndless,
} from '../src/engine.js';
import { STEP } from '../src/shared.js';
import { getGemAffixValue } from '../src/data/meta-catalog.js';
import { setGemTarget } from '../src/systems/gem-goal.js';
import { spawnEnemy } from '../src/systems/movement.js';
import {
  REMATCH_WAVES, getRematchSpec, isRematchUnlocked, beginRematch, updateRematch, getRematchStatus, validateRematchState,
} from '../src/systems/rematch.js';
import { createGemItem, getRematchView, settleRun, GEM_BAG_LIMIT, MAX_CURRENCY_AMOUNT } from '../src/systems/progression.js';
import { validateProfile, validateRun, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';

function owner(stage = 200) {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.campaign.highestCleared = p.campaign.selectedStage = stage;
  p.settings.expedition = 'stage_' + stage;
  for (let n = 1; n <= stage; ++n) {
    p.campaign.stars['stage_' + n] = 3;
    p.campaign.firstCleared['stage_' + n] = true;
  }
  return p;
}
const start = (p, stage, runId) => startRun({ stage, seed: 11, profile: p, runId, rematch: true });
const raw = s => s.systems.rematch;
const active = s => getRematchStatus(s)?.active;
function load(p, s = null) {
  const entries = new Map();
  return importSave(exportSave(p, s ? exportRun(s) : null), {
    getItem: k => entries.get(k) ?? null, setItem: (k, v) => entries.set(k, v), removeItem: k => entries.delete(k),
  });
}
// Boundary fixture. The live operation matrix replays actual campaigns.
// These helpers advance only the supply mechanic and relevant counters.
function ticks(s, n = 1) {
  for (let i = 0; i < n; ++i) {
    ++s.tick;
    s.time += STEP;
    updateRematch(s, STEP);
  }
}
function wave(s, n) {
  setManualAim(s, false);
  s.wave.current = s.director.nextWave = n;
  s.wave.cleared = n - 1;
  ticks(s);
}
function win(s) {
  s.wave.current = s.wave.cleared = s.director.nextWave = 20;
  s.director.queue = [];
  s.director.done = true;
  s.wave.done = true;
  s.kills = 340;
  s.phase = 'victory';
  return s;
}
function hold(s, index) {
  const a = active(s);
  const side = a.offers[index];
  assert.ok(side.ready);
  for (let i = 0; i < Math.round(a.holdTime / STEP); ++i) {
    setManualAim(s, true, active(s).offers[index].x, side.y);
    ticks(s);
  }
}
function finish(s, n, mode) {
  wave(s, n);
  const a = active(s);
  if (mode === 'guided') mode = a.suggestedIndex ?? 0;
  if (mode === null) ticks(s, Math.round(a.duration / STEP) + 1);
  else if (mode === 'overdrive') {
    s.overdrive.activeTimer = 0;
    s.overdrive.charge = s.overdrive.maxCharge;
    assert.ok(triggerOverdrive(s).ok);
  } else {
    if (!a.offers[mode].ready) ticks(s, 110);
    hold(s, mode);
    if (active(s)) hold(s, 1 - mode);
  }
  assert.equal(active(s), null);
  assert.ok(validateRematchState(raw(s), s));
}
function complete(p, n, id, calls = Array(4).fill('guided')) {
  const s = start(p, n, id);
  for (const [index, w] of REMATCH_WAVES.entries()) finish(s, w, calls[index]);
  return win(s);
}

test('only previously cleared chapter bosses allow a separate operation and legacy saves keep their original shape', () => {
  const p = owner(200);
  assert.ok(!Object.hasOwn(validateProfile(p).value.campaign, 'rematches'));
  for (const n of [0, 1, 5, 9, 11, 199, 201, 210, 260, 300, '10', null, NaN]) {
    assert.equal(getRematchSpec(n), null);
    assert.equal(getRematchView(p, n), null);
    assert.equal(isRematchUnlocked(p, n), false);
  }
  for (const n of [10, 50, 90, 130, 170]) {
    const locked = owner(n - 1);
    assert.equal(raw(start(locked, n, 'locked-' + n)), undefined);
    locked.campaign.highestCleared = n;
    assert.equal(isRematchUnlocked(locked, n), false);
    locked.campaign.stars['stage_' + n] = 2;
    assert.ok(isRematchUnlocked(locked, n));
    assert.equal(raw(startRun({ profile: locked, stage: n })), undefined);
    const s = start(locked, n, 'first-' + n);
    assert.ok(raw(s));
    assert.equal(beginRematch(s), false);
    assert.ok(validateRun(exportRun(s)).ok);
    assert.equal(load(owner(n - 1), s).reason, 'invalid_run');
  }
  for (const bad of [[], null, { 10: 0 }, { 10: 2 }, { '010': 1 }, { 200: 4 }, { 200: '3' },
    { 190: true }, { 210: 1 }, { 10: {} }, { 11: 3 }, { '10e0': 1 }, { '0x64': 3 }]) {
    const invalid = structuredClone(p);
    invalid.campaign.rematches = bad;
    assert.equal(validateProfile(invalid).ok, false);
  }
});

test('all five operations scan only the indicated horizontal bands and remain stationary while disabled or paused', () => {
  for (const [stage, kind, radius] of [[10, 'fixed', 60], [50, 'gate', 60], [90, 'sweep', 34], [130, 'tag', 42], [170, 'link', 60]]) {
    const p = owner(stage);
    const s = start(p, stage, 'bands-' + stage);
    wave(s, 3);
    assert.equal(getRematchStatus(s).kind, kind);
    const a = active(s);
    assert.equal(a.offers[0].radius, radius);
    assert.ok(a.offers[0].x + radius < a.offers[1].x - radius);
    const original = structuredClone(raw(s));
    a.offers[0].x = 500;
    assert.deepEqual(raw(s), original);
    setManualAim(s, true, 180, 80);
    ticks(s, 10);
    assert.ok(active(s).offers.every(x => !x.progress));
    const before = structuredClone(raw(s));
    for (const flag of ['paused', 'hiddenPaused']) {
      s[flag] = true;
      for (let i = 0; i < 30; ++i) step(s);
      s[flag] = false;
      assert.deepEqual(raw(s), before);
    }
    s.phase = 'draft';
    updateRematch(s, STEP);
    s.phase = 'playing';
    assert.deepEqual(raw(s), before);
    s.eliteRoulette = { resolved: false };
    updateRematch(s, STEP);
    delete s.eliteRoulette;
    assert.deepEqual(raw(s), before);
    const side = active(s).offers[0];
    setManualAim(s, true, side.x, 500);
    ticks(s, 8);
    assert.ok(active(s).offers[0].progress > 0);
    const copy = load(p, s);
    assert.ok(copy.ok, copy.reason);
    assert.deepEqual(active(copy.run), active(s));
    togglePause(copy.run, false);
    const resumed = copy.run;
    if (kind === 'gate') {
      setManualAim(resumed, false);
      ticks(resumed, 100);
      assert.ok(!active(resumed).offers[0].ready && active(resumed).offers[1].ready);
      hold(resumed, 1);
    } else {
      setManualAim(resumed, false);
      ticks(resumed, 8);
      hold(resumed, 0);
    }
    if (kind === 'link') {
      assert.equal(active(resumed).firstIndex, 0);
      assert.equal(active(resumed).offers[0].ready, false);
      assert.equal(active(resumed).overdriveIndex, 0);
      const saved = load(p, resumed);
      assert.ok(saved.ok);
      togglePause(saved.run, false);
      hold(saved.run, 1);
      assert.equal(getRematchStatus(saved.run).last.id, side.id);
      hold(resumed, 1);
    }
    assert.equal(getRematchStatus(resumed).saved, 1);
    assert.equal(getRematchStatus(resumed).last.via, 'aim');
  }
});

test('a moving marked carrier leaves a reachable beacon even after a one-shot kill', () => {
  const s = start(owner(), 140, 'carrier');
  const left = spawnEnemy(s, 'walker', { x: 66, y: 100 });
  left.x = 66;
  left.y = 100;
  wave(s, 3);
  const original = active(s).offers[0];
  assert.equal(original.enemyId, left.id);
  assert.equal(original.x, 66);
  left.x = 112;
  left.y = 145;
  ticks(s);
  assert.equal(active(s).offers[0].x, 112);
  s.enemies.length = 0;
  ticks(s);
  assert.equal(active(s).offers[0].x, 112);
  assert.equal(active(s).offers[0].y, 145);
  hold(s, 0);
  assert.equal(getRematchStatus(s).saved, 1);
});

test('supplies make bounded, immediate changes to real magazine, active cooldowns, wall and charge', () => {
  for (const n of [10, 20, 30]) {
    const s = start(owner(), n, 'effect-' + n);
    s.overdrive.charge = 75;
    s.fence.hp = Math.round(s.fence.maxHp * .97);
    s.gun.mag = 0;
    s.gun.reloadTimer = 1.5;
    s.learnedSkills = ['dry_ice', 'electro_pierce'];
    s.skillCooldowns = { dry_ice: .5, electro_pierce: 5 };
    const oldHits = s.fence.immunityHits;
    finish(s, 3, 0);
    const { id, effect } = getRematchStatus(s).last;
    if (id === 'ammo') {
      assert.equal(s.gun.mag, s.gun.maxMag);
      assert.equal(s.gun.reloadTimer, 0);
      assert.equal(effect.charge, 25);
      assert.equal(s.overdrive.charge, 100);
    } else if (id === 'tech') {
      assert.equal(effect.skills, 2);
      assert.equal(effect.cooldown, 3);
      assert.equal(s.skillCooldowns.dry_ice, 0);
      assert.equal(s.skillCooldowns.electro_pierce, 2.5);
    } else {
      assert.equal(s.fence.hp, s.fence.maxHp);
      assert.equal(s.fence.immunityHits, oldHits + 1);
      assert.equal(effect.blocks, 1);
    }
  }
  const idle = start(owner(), 10, 'no-cooldown');
  finish(idle, 3, 0);
  assert.equal(idle.overdrive.charge, 20);
});

test('an Overdrive activation before a beacon does not spend twice, including during a two-side link', () => {
  const s = start(owner(), 200, 'one-boost');
  s.overdrive.charge = 100;
  assert.ok(triggerOverdrive(s).ok);
  wave(s, 3);
  for (let i = 0; i < 10; ++i) updateRematch(s, 0);
  assert.equal(getRematchStatus(s).saved, 0);
  const wanted = active(s).offers[1].id;
  hold(s, 1);
  s.overdrive.activeTimer = 0;
  s.overdrive.charge = 100;
  assert.ok(triggerOverdrive(s).ok);
  assert.equal(getRematchStatus(s).last.id, wanted);
  assert.equal(getRematchStatus(s).last.via, 'overdrive');
  for (let i = 0; i < 20; ++i) updateRematch(s, 0);
  wave(s, 8);
  assert.equal(getRematchStatus(s).saved, 1);
  assert.equal(s.overdrive.uses, 2);
  assert.ok(active(s));
  assert.ok(validateRematchState(raw(s), s));
});

test('all 20 operation prizes fit the announced rarity and honor upgrades never pay a second core', () => {
  const p = owner();
  assert.ok(!Object.hasOwn(p.campaign, 'rematches'));
  for (let stage = 10; stage <= 200; stage += 10) {
    p.campaign.selectedStage = stage;
    const before = structuredClone(p);
    const q = getRematchView(p, stage);
    assert.ok(q.unlocked && !q.claimed && !q.mastered);
    assert.notEqual(getGemAffixValue(q.reward.affixId, q.reward.rarity), null);
    assert.deepEqual(p, before);
    const attempt = complete(p, stage, 'win-' + stage, [0, 0, 0, null]);
    const receipt = settleRun(p, attempt);
    const paid = receipt.rematch;
    assert.ok(paid.isNew && paid.achieved && paid.claimed && !paid.mastered);
    assert.deepEqual(paid.reward, q.reward);
    assert.equal(receipt.isFirstClear, false);
    assert.equal(receipt.gemDrops[0].id, paid.gemId);
    assert.equal(receipt.gemDrops[0].affixId, q.reward.affixId);
    assert.equal(receipt.gemDrops[0].rarity, q.reward.rarity);
    assert.equal(p.campaign.selectedStage, stage);
    assert.equal(p.campaign.rematches[stage], 1);
    const held = structuredClone(p);
    assert.equal(settleRun(p, attempt), receipt);
    assert.deepEqual(p, held);
    const repeated = settleRun(p, complete(p, stage, 'other-' + stage, stage <= 20 ? [0, 1, 0, 0] : [0, 0, 0, 0]));
    assert.equal(repeated.rematch.saved, 4);
    assert.equal(repeated.rematch.perfect, false);
    assert.equal(repeated.rematch.reward, null);
    assert.equal(p.campaign.rematches[stage], 1);
    const full = settleRun(p, complete(p, stage, 'perfect-' + stage));
    assert.equal(full.rematch.isNew, false);
    assert.ok(full.rematch.newMastery && full.rematch.mastered);
    assert.equal(full.rematch.gemId, null);
    assert.equal(p.campaign.rematches[stage], 3);
    assert.ok(validateProfile(p).ok);
  }
  assert.equal(Object.keys(p.campaign.rematches).length, 20);
  for (const source of [load(p).profile, compactTransferProfile(p), decodeSyncToken(encodeSyncToken(null, p)).profile]) {
    const valid = validateProfile(source);
    assert.ok(valid.ok);
    assert.deepEqual(valid.value.campaign.rematches, p.campaign.rematches);
  }
});

test('defeat, abandonment, missing calls, regular replays and a mismatched account never issue an operation award', () => {
  const p = owner();
  for (const phase of ['defeat', 'abandon']) {
    const s = complete(p, 140, 'failed-' + phase);
    s.phase = phase;
    if (phase === 'defeat') s.fence.hp = 0;
    const r = settleRun(p, s);
    assert.ok(r.rematch.perfect && !r.rematch.achieved && !r.rematch.isNew);
    assert.equal(r.rematch.reward, null);
    assert.ok(!p.campaign.rematches);
  }
  const missed = complete(p, 140, 'miss', [0, null, 0, null]);
  const r = settleRun(p, missed);
  assert.equal(r.rematch.saved, 2);
  assert.equal(r.rematch.isNew, false);
  assert.equal(r.rematch.claimed, false);
  assert.ok(!p.campaign.rematches);
  const old = startRun({ profile: p, stage: 140, runId: 'normal' });
  assert.equal(settleRun(p, win(old)).rematch, undefined);
  const denied = owner(130);
  const original = structuredClone(denied);
  const token = complete(p, 140, 'locked');
  assert.equal(load(denied, token).reason, 'invalid_run');
  assert.equal(settleRun(denied, token).coins, 0);
  assert.deepEqual(denied, original);
});

test('milestone prizes follow a compatible unmet target on the starting save, including through reload', () => {
  for (const stage of [50, 100, 150, 200]) {
    const p = owner();
    const choice = { affixId: stage === 50 ? 'gun_volley' : 'laser_pct_burn', minRarity: stage === 50 ? 'mythic' : 'supreme' };
    assert.ok(setGemTarget(p, choice).ok);
    const q = getRematchView(p, stage);
    assert.ok(q.reward.matched && q.reward.tracked);
    assert.equal(q.reward.affixId, choice.affixId);
    const s = complete(p, stage, 'pin-' + stage);
    assert.ok(setGemTarget(p, { affixId: 'crit_rate', minRarity: 'supreme' }).ok);
    const done = settleRun(p, s);
    assert.deepEqual(done.rematch.reward, q.reward);
    assert.equal(p.blueprints.gemTarget.affixId, 'crit_rate');
    const e = load(p, s);
    assert.ok(e.ok, e.reason);
    const before = structuredClone(e.profile);
    assert.deepEqual(settleRun(e.profile, e.run).rematch, done.rematch);
    assert.deepEqual(e.profile, before);
    assert.ok(enterEndless(e.run).ok);
    assert.equal(raw(e.run), undefined);
    assert.equal(getRematchStatus(e.run), null);
    assert.equal(beginRematch(e.run), false);
    assert.ok(validateRun(exportRun(e.run)).ok);
    delete e.run.settlement;
    assert.equal(settleRun(e.profile, e.run).rematch.gemId, done.rematch.gemId);
    assert.deepEqual(e.profile, before);
    const packed = validateProfile(compactTransferProfile(p)).value;
    const prior = structuredClone(packed);
    const clone = exportRun(e.run);
    delete clone.settlement;
    assert.equal(settleRun(packed, clone).coins, 0);
    assert.deepEqual(packed, prior);
  }
  const p = owner();
  assert.ok(setGemTarget(p, { affixId: 'laser_pct_burn', minRarity: 'supreme' }).ok);
  const fallback = getRematchView(p, 50);
  assert.ok(fallback.reward.tracked && !fallback.reward.matched);
  assert.equal(fallback.reward.affixId, fallback.reward.fallback);
  createGemItem(p, { rarity: 'supreme', affixId: 'laser_pct_burn' });
  assert.equal(getRematchView(p, 100).reward.matched, false);
});

test('one remaining slot prioritizes the operation prize, capped conversions are exact and never repeated', () => {
  const p = owner();
  for (let n = 0; n < GEM_BAG_LIMIT; ++n) createGemItem(p, { rarity: 'common', affixId: 'crit_rate' });
  for (const [stage, slots, wallet, credit] of [[10, 0, 250, 200], [50, 0, 360, 300], [200, 0, 360, 350],
    [200, 0, 4, 4], [200, 0, 0, 0], [200, 1, 0, 0]]) {
    const player = structuredClone(p);
    player.gems.bag.length -= slots;
    player.currency = player.currencies.coins = MAX_CURRENCY_AMOUNT - wallet;
    const q = getRematchView(player, stage);
    assert.equal(q.convertedCoins, credit);
    assert.equal(q.freeSlots, slots);
    const earned = settleRun(player, complete(player, stage, 'cup'));
    assert.equal(earned.rematch.convertedCoins, credit);
    assert.equal(Boolean(earned.rematch.gemId), Boolean(slots));
    assert.equal(player.gems.bag.length, GEM_BAG_LIMIT);
    const next = load(player);
    assert.ok(next.ok, next.reason);
    assert.equal(getRematchView(next.profile, stage).convertedCoins, 0);
    next.profile.gems.bag.pop();
    const duplicate = settleRun(next.profile, complete(next.profile, stage, 'new-cup'));
    assert.equal(duplicate.rematch.isNew, false);
    assert.equal(duplicate.rematch.gemId, null);
  }
});

test('malformed, transplanted, pre-wave, duplicate and expired decisions are rejected before they can yield rewards', () => {
  const p = owner();
  const s = start(p, 180, 'integrity');
  finish(s, 3, 'overdrive');
  wave(s, 8);
  const original = exportRun(s);
  assert.ok(validateRun(original).ok);
  for (const mutation of [
    (m) => { m.stage = 170; }, (m) => { m.start = 0; }, (m) => { m.runId += 'X'; },
    (m) => { ++m.seed; }, (m) => { m.tick = Infinity; }, (m) => { m.active.wave = 13; },
    (m) => { m.active.firstIndex = 2; }, (m) => { m.active.at = 0; },
    (m) => { m.active.tags[0].x = '84'; }, (m) => { m.active.tags[1].enemyId = 'e10'; },
    (m) => { m.active.hold[0] = 1; }, (m) => { m.active.hold[0] = NaN; },
    (m) => { m.picks[0].to = -1; }, (m) => { m.picks[0].uses = 1; },
    (m) => { m.picks[0].via = 'aim'; }, (m) => { m.picks[0].index = -1; },
    (m) => { m.picks.push(m.picks[0]); }, (m) => { m.last.effect.charge = 1e9; },
    (m, t) => { t.endless = true; }, (m, t) => { t.wave.current = 1; },
    (m, t) => { t.profileSnapshot.campaign.highestCleared = 179; },
    (m, t) => { t.director.nextWave = 1; },
  ]) {
    const changed = structuredClone(original);
    mutation(raw(changed), changed);
    assert.equal(validateRun(changed).ok, false);
    const profile = structuredClone(p);
    assert.equal(settleRun(profile, changed).coins, 0);
    assert.deepEqual(profile, p);
  }
  const last = complete(p, 180, 'end');
  settleRun(p, last);
  const saved = exportRun(last);
  assert.ok(validateRun(saved).ok);
  for (const mutate of [
    r => { r.rematch.reward = false; }, r => { r.rematch.reward.matched = true; },
    r => { r.rematch.counts.ammo = 12; }, r => { r.rematch.kind = 'gate'; },
    r => { r.rematch.isNew = false; }, r => { r.rematch.gemId = 'unpaid'; },
  ]) {
    const bad = structuredClone(saved);
    mutate(bad.settlement);
    assert.equal(validateRun(bad).ok, false);
  }
  const unresolved = structuredClone(saved);
  unresolved.director.done = false;
  assert.equal(validateRun(unresolved).ok, false);
  delete saved.systems.rematch;
  assert.equal(validateRun(saved).ok, false);
});

test('both V14 stage key formats and sparse older expeditions keep their exact replay eligibility', () => {
  for (const version of [1, 2, 3]) {
    const migrated = validateProfile({
      version, currency: 30, expeditions: { stage_10: { clears: 2 }, stage_20: { stars: 2 }, stage_40: { clears: 1 } },
    });
    assert.ok(migrated.ok);
    const p = migrated.value;
    assert.equal(p.campaign.highestCleared, 40);
    assert.ok(isRematchUnlocked(p, 10));
    assert.ok(isRematchUnlocked(p, 20));
    assert.equal(isRematchUnlocked(p, 30), false);
    const first = win(startRun({ profile: p, stage: 30, seed: 7, runId: 'unplayed-' + version }));
    assert.ok(settleRun(p, first).isFirstClear);
    assert.ok(isRematchUnlocked(p, 30));
  }
  for (const highest of [200, 260, 300]) {
    for (const legacy of [
      { firstCleared: { stage_200: true } }, { firstCleared: { 200: true } },
      { stars: { stage_200: 1 } }, { stars: { 200: 2 } },
      { stars: { stage_200: 0, 200: 1 } }, { stars: { stage_200: 3, 200: 0 } },
    ]) {
      const p = owner(highest);
      delete p.campaign.stars;
      delete p.campaign.firstCleared;
      Object.assign(p.campaign, legacy);
      const loaded = load(p);
      assert.ok(loaded.ok, loaded.reason);
      assert.equal(loaded.profile.campaign.highestCleared, highest);
      assert.equal(loaded.profile.campaign.selectedStage, highest);
      assert.equal(isRematchUnlocked(loaded.profile, 200), true);
      const s = start(loaded.profile, 200, 'record-' + highest);
      assert.ok(raw(s));
      assert.ok(load(loaded.profile, s).ok);
      assert.ok(isRematchUnlocked(validateProfile(compactTransferProfile(loaded.profile)).value, 200));
    }
  }
  for (const invalid of ['2', 4, 1.5, true, 0, -1]) {
    const c = { highestCleared: 200, stars: { stage_200: invalid, 200: 0 } };
    assert.equal(isRematchUnlocked({ campaign: c }, 200), false);
  }
});

test('an ordinary victory repairs missing stage proof without re-paying a recorded clear', () => {
  const p = owner(200);
  delete p.campaign.stars;
  delete p.campaign.firstCleared;
  const profile = load(p).profile;
  assert.ok(profile);
  assert.equal(isRematchUnlocked(profile, 200), false);
  const attempt = start(profile, 200, 'restore-final');
  assert.equal(raw(attempt), undefined);
  const result = settleRun(profile, win(attempt));
  assert.equal(result.isFirstClear, false);
  assert.equal(result.firstClearBonus, null);
  assert.ok(result.coins > 0 && !result.rematch);
  assert.ok(isRematchUnlocked(profile, 200));
  const earned = settleRun(profile, complete(profile, 200, 'after-ordinary'));
  assert.ok(earned.rematch.isNew);
  assert.equal(earned.isFirstClear, false);
  assert.ok(isRematchUnlocked(load(profile).profile, 200));

  const lower = owner(200);
  const prior = startRun({ profile: lower, stage: 50, runId: 'replay-proof', seed: 1 });
  settleRun(lower, win(prior));
  delete lower.campaign.firstCleared.stage_50;
  delete lower.campaign.stars.stage_50;
  const restored = load(lower).profile;
  assert.equal(isRematchUnlocked(restored, 50), false);
  const recovered = startRun({ profile: restored, stage: 50, runId: 'replace-proof', seed: 2 });
  assert.equal(settleRun(restored, win(recovered)).isFirstClear, false);
  assert.ok(isRematchUnlocked(restored, 50));
});

test('the tutorial and old saves retain their layout, later missions require a deliberate side change for mastery', () => {
  const p = owner();
  for (let stage = 10; stage <= 200; stage += 10) {
    // Exhaust all 16 left/right orders through the real hold, gate and
    // relay logic. The fixture skips enemy movement and never pays a prize.
    let blind = 0, singleSwitch = 0, hints = 0;
    const options = [];
    const original = start(p, stage, 'routes-' + stage);
    assert.equal(getRematchStatus(original).pattern, stage <= 20 ? 1 : 2);
    for (let bits = 0; bits < 16; ++bits) {
      const s = structuredClone(original);
      let greedy = true, changes = 0;
      for (const [i, n] of REMATCH_WAVES.entries()) {
        const pick = (bits >> i) & 1;
        wave(s, n);
        if (i > 0 && (pick !== ((bits >> (i - 1)) & 1))) ++changes;
        const a = active(s);
        const item = a.offers[pick];
        const alternate = a.offers[1 - pick];
        if (!bits) options.push(a.offers.map(x => x.id));
        if (!item.needed && alternate.needed) greedy = false;
        if (item.needed || alternate.needed) assert.ok(a.offers[a.suggestedIndex]?.needed);
        else assert.equal(a.suggestedIndex, null);
        if (!item.ready) ticks(s, 110);
        hold(s, pick);
        if (active(s)) {
          assert.equal(active(s).suggestedIndex, 1 - pick);
          hold(s, 1 - pick);
        }
        assert.equal(getRematchStatus(s).last.id, item.id);
        assert.ok(validateRematchState(raw(s), s));
      }
      const q = getRematchStatus(s);
      assert.equal(q.saved, 4);
      assert.equal(q.perfect, !q.missing.length);
      if (q.perfect) {
        ++blind;
        if (changes === 1) ++singleSwitch;
      }
      if (!changes) assert.equal(q.perfect, stage <= 20);
      if (greedy) {
        ++hints;
        assert.ok(q.perfect);
      }
      assert.equal(s.events.filter(e => e.type === 'equip').length, 4);
    }
    assert.ok(hints > 0);
    if (stage >= 30) {
      assert.equal(blind, 8);
      assert.equal(singleSwitch, 5);
      for (let side = 0; side < 2; ++side) assert.equal(new Set(options.map(x => x[side])).size, 2);
    }
    const guided = start(p, stage, 'guided-' + stage);
    for (const [i, n] of REMATCH_WAVES.entries()) {
      wave(guided, n);
      const a = active(guided);
      for (const x of a.offers) {
        assert.equal(x.lastChance, x.needed && !options.slice(i + 1).flat().includes(x.id));
      }
      const pick = a.suggestedIndex ?? 0;
      if (!a.offers[pick].ready) ticks(guided, 110);
      hold(guided, pick);
      if (active(guided)) hold(guided, 1 - pick);
    }
    assert.equal(getRematchStatus(guided).perfect, true);
  }
});

test('a held old sweep origin cannot claim a new moving crate and failed signals are silent', () => {
  const p = owner();
  for (const stage of [90, 100, 110, 120]) {
    const s = start(p, stage, 'sweep-' + stage);
    wave(s, 3);
    setManualAim(s, true, 84, 200);
    ticks(s, 340);
    const q = getRematchStatus(s);
    assert.equal(q.saved, 0);
    assert.equal(q.last.result, 'missed');
    assert.equal(s.events.filter(e => e.type === 'equip').length, 0);
    finish(s, 8, 'overdrive');
    assert.equal(getRematchStatus(s).saved, 1);
    updateRematch(s, 0);
    assert.equal(s.events.filter(e => e.type === 'equip').length, 1);
    assert.ok(load(p, s).ok);
  }
});

test('legacy rotations can resume mid-sweep or mid-link, but altered layout versions cannot replace a live decision', () => {
  const p = owner();
  for (const stage of [30, 50, 90, 130, 190]) {
    const s = start(p, stage, 'old-' + stage);
    delete raw(s).pattern;
    finish(s, 3, 0);
    wave(s, 8);
    ticks(s, 12);
    if (stage === 190) hold(s, 0);
    const current = getRematchStatus(s);
    assert.equal(current.pattern, 1);
    if (stage === 90) assert.equal(current.active.offers[0].radius, 42);
    const imported = load(p, s);
    assert.ok(imported.ok);
    assert.deepEqual(getRematchStatus(imported.run), current);
    togglePause(imported.run, false);
    if (stage === 190) hold(imported.run, 1);
    else hold(imported.run, 0);
    assert.ok(validateRun(exportRun(imported.run)).ok);
    assert.equal(getRematchStatus(imported.run).saved, 2);
    const old = structuredClone(s);
    raw(old).pattern = 2;
    assert.equal(validateRun(exportRun(old)).ok, false);
  }
  const s = start(p, 40, 'new');
  finish(s, 3, 1);
  wave(s, 8);
  for (const edit of [
    r => { delete r.pattern; }, r => { r.pattern = 1; }, r => { r.pattern = '2'; },
    r => { r.picks[0].id = 'old'; }, r => { delete r.picks[0].id; },
    r => { r.active.ids.reverse(); }, r => { r.active.ids.length = 1; },
  ]) {
    const hand = structuredClone(s);
    edit(raw(hand));
    assert.equal(validateRun(exportRun(hand)).ok, false);
  }
});
