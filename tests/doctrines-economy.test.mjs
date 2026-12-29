import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun } from '../src/engine.js';
import { GEAR_SLOTS, RARITIES, TOTAL_STAGES } from '../src/shared.js';
import {
  MAX_CURRENCY_AMOUNT, addCommanderExp, commanderExpNeeded, claimChapterStarChest, claimStageKeyMilestone,
  getActionableBadges, getPatrolPendingRewards, claimIdlePatrol, performQuickSweep, openSupplyCrate,
  claimMission, createGearItem, createGemItem, getGearItemScore, autoEquipBestGear, salvageAllLowerGear,
  previewTraining, applyTraining, getTrialRewardPreview, settleRun, equipGem, unequipGem, resolveGemWash,
  previewAutoEquipGear, restoreAutoEquipGear, computeMetaStats, equipGearItem,
} from '../src/systems/progression.js';
import { MAX_SWEEPS_PER_DAY, PATROL_MAX_HOURS, getGemAffixValue, getGemBucketForAffix } from '../src/data/meta-catalog.js';
import { configureDoctrine, DOCTRINE_IDS } from '../src/systems/doctrines.js';
import { validateProfile } from '../src/storage.js';

const now = new Date(2026, 2, 10, 12).getTime();
const day = 24 * 3600_000;

function profile(coins = 1e6) {
  const p = createProfile('zh', { nowMs: now });
  p.commander.level = 150;
  p.campaign.highestCleared = TOTAL_STAGES;
  p.campaign.selectedStage = TOTAL_STAGES;
  p.currency = coins;
  for (const key of Object.keys(p.currencies)) p.currencies[key] = coins;
  return p;
}

test('the same date window governs sweep badges, rollback, reload and the first sweep after midnight', () => {
  let p = profile();
  const left = (t) => getActionableBadges(p, t).menuBreakdown.sweepsLeft;
  assert.equal(left(now), MAX_SWEEPS_PER_DAY);
  for (let n = 1; n <= MAX_SWEEPS_PER_DAY; n++) {
    const receipt = performQuickSweep(p, now);
    assert.ok(receipt.ok);
    assert.equal(receipt.stage, TOTAL_STAGES);
    assert.equal(receipt.sweepsLeft, MAX_SWEEPS_PER_DAY - n);
    assert.equal(receipt.rewards.exp, 0);
    p = validateProfile(p).value;
    assert.equal(left(now), receipt.sweepsLeft);
  }
  for (const time of [now, now - day, now - 2 * day]) {
    const before = structuredClone(p);
    assert.equal(left(time), 0);
    assert.equal(performQuickSweep(p, time).reason, 'noSweepsLeft');
    assert.deepEqual(p, before);
  }
  assert.equal(left(now + day), MAX_SWEEPS_PER_DAY);
  assert.ok(performQuickSweep(p, now + day).ok);
  assert.equal(left(now), MAX_SWEEPS_PER_DAY - 1);
  assert.equal(performQuickSweep(p, now).sweepsLeft, MAX_SWEEPS_PER_DAY - 2);
  assert.equal(left(now + day), MAX_SWEEPS_PER_DAY - 2);
});

test('idle patrol previews are pure, bounded and show only experience and resources a capped profile can receive', () => {
  const p = profile(MAX_CURRENCY_AMOUNT);
  p.currency = p.currencies.coins = MAX_CURRENCY_AMOUNT - 20;
  p.commander = { level: 149, exp: commanderExpNeeded(149) - 3 };
  const before = structuredClone(p);
  assert.equal(getPatrolPendingRewards(p, now - day).claimable, false);
  const preview = getPatrolPendingRewards(p, now + 90 * day);
  assert.equal(preview.hours, PATROL_MAX_HOURS);
  assert.equal(preview.baseStage, TOTAL_STAGES);
  assert.equal(preview.coins, 20);
  assert.equal(preview.exp, 3);
  assert.equal(preview.blueprints + preview.manuals + preview.wallMats, 0);
  assert.deepEqual(p, before);
  const claim = claimIdlePatrol(p, now + 90 * day);
  assert.ok(claim.ok);
  assert.equal(claim.levelsGained, 1);
  assert.equal(claim.rewards.exp, 3);
  assert.equal(claim.rewards.coins, 20);
  assert.equal(claimIdlePatrol(p, now + 90 * day).reason, 'nothingToClaim');
  assert.equal(claimIdlePatrol(p, now + 89 * day).reason, 'nothingToClaim');
  assert.equal(getPatrolPendingRewards(p, now + 91 * day).exp, 0);
  assert.ok(validateProfile(p).ok);
});

test('malformed rewards, inherited object names and invalid purchase currencies never trigger a charge', () => {
  const p = profile();
  const before = structuredClone(p);
  for (const id of ['constructor', 'toString', '__proto__', 'prototype']) {
    assert.equal(claimMission(p, id).ok, false);
    assert.equal(openSupplyCrate(p, id, 1).ok, false);
    assert.equal(getGemAffixValue(id, 'epic'), null);
    assert.equal(getGemBucketForAffix(id), 'mark');
  }
  for (const count of [-1, 0, 0.1, 1.25, '1', Infinity, 11, null, NaN]) {
    assert.equal(openSupplyCrate(p, 'ordinary', count).ok, false);
  }
  for (const currency of ['coins', 'diamond', 'stone', null]) {
    assert.equal(openSupplyCrate(p, 'radiant', 1, { currency }).ok, false);
  }
  for (const value of [-1, NaN, Infinity, 1e16, '1000']) {
    assert.equal(addCommanderExp(p, value).ok, false);
    assert.equal(claimIdlePatrol(p, value).ok, false);
    assert.equal(performQuickSweep(p, value).ok, false);
  }
  assert.deepEqual(p, before);
});

test('chests, sweeps and lifetime counts stay truthful at numerical limits', () => {
  const p = profile(MAX_CURRENCY_AMOUNT);
  for (let i = 251; i <= 260; ++i) p.campaign.stars['stage_' + i] = 3;
  const chest = claimChapterStarChest(p, 25, 30);
  for (const key of ['coins', 'keys', 'diamonds', 'blueprints', 'manuals', 'washSolvent']) {
    assert.equal(chest.rewards[key], 0);
  }
  assert.equal(claimChapterStarChest(p, 25, 30).ok, false);
  const keys = claimStageKeyMilestone(p, 260);
  assert.equal(keys.keys + keys.diamonds, 0);
  const sweep = performQuickSweep(p, now);
  assert.equal(sweep.rewards.coins + sweep.rewards.exp + sweep.rewards.blueprints
    + sweep.rewards.manuals + sweep.rewards.wallMats, 0);
  p.totalCratesOpened = 1e10;
  assert.ok(openSupplyCrate(p, 'ordinary', 10).ok);
  assert.equal(p.totalCratesOpened, 1e10);
  assert.ok(validateProfile(p).ok);
});

test('training confirms the exact slot-by-slot distribution even when a different one has the same totals and price', () => {
  const p = profile();
  const req = { kind: 'squad', count: 5 };
  p.gear.slotLevels.gloves = 2;
  p.gear.slotLevels.helmet = 7;
  const old = previewTraining(p, req);
  [p.gear.slotLevels.gloves, p.gear.slotLevels.helmet] = [p.gear.slotLevels.helmet, p.gear.slotLevels.gloves];
  const next = previewTraining(p, req);
  assert.equal(old.from, next.from);
  assert.equal(old.to, next.to);
  assert.deepEqual(old.cost, next.cost);
  old.powerGain = next.powerGain; // exercise per-slot checks even if the displayed power ties
  const before = structuredClone(p);
  for (const changed of [
    old, { ...next, kind: 'skill' }, { ...next, id: 'gloves' }, { ...next, count: 1 },
    { ...next, powerGain: 0 }, { ...next, slots: {} }, { ...next, ok: false }, null,
  ]) {
    assert.equal(applyTraining(p, { ...req, expected: changed }).reason, 'staleTraining');
    assert.deepEqual(p, before);
  }
  const single = previewTraining(p, { kind: 'gear', id: 'bracer', count: 5 });
  assert.equal(applyTraining(p, { kind: 'gear', id: 'boots', count: 5, expected: single }).reason, 'staleTraining');
  assert.deepEqual(p, before);
  assert.ok(applyTraining(p, { ...req, expected: JSON.parse(JSON.stringify(next)) }).ok);
  for (const slot of GEAR_SLOTS) assert.equal(p.gear.slotLevels[slot], next.slots[slot].to);
});

test('role-specific score, badges and auto-equip agree on mixed bags and salvage protects reserve plans', () => {
  const p = profile();
  for (const slot of GEAR_SLOTS) {
    for (let n = 0; n < 5; ++n) {
      for (const rarity of RARITIES) createGearItem(p, { slot, rarity });
    }
  }
  const required = new Set();
  for (const [n, id] of DOCTRINE_IDS.entries()) {
    assert.ok(configureDoctrine(p, { id, page: n }).ok);
    let count = 0;
    const scores = {};
    for (const slot of GEAR_SLOTS) {
      const parts = p.gear.bag.filter((part) => part.slot === slot);
      const now = parts.find((part) => part.id === p.gear.equipped[slot]);
      scores[slot] = Math.max(...parts.map((part) => getGearItemScore(part, id)));
      if (getGearItemScore(now, id) < scores[slot]) count++;
    }
    assert.equal(getActionableBadges(p).armoryGear, count);
    const res = autoEquipBestGear(p);
    assert.equal(res.gearChanged || 0, count);
    assert.equal(getActionableBadges(p).armoryGear, 0);
    for (const slot of GEAR_SLOTS) {
      const part = p.gear.bag.find((item) => item.id === p.gear.equipped[slot]);
      assert.equal(getGearItemScore(part, id), scores[slot]);
      required.add(part.id);
    }
  }
  assert.ok(configureDoctrine(p, { id: null }).ok);
  salvageAllLowerGear(p);
  for (const id of required) assert.ok(p.gear.bag.some((part) => part.id === id));
});

test('every trial forecast matches the real awarded affix across four loadouts, with and without a medal', () => {
  for (const id of [null, ...DOCTRINE_IDS]) {
    for (let stage = 210; stage <= 260; stage += 10) {
      for (const medal of [false, true]) {
        const p = profile();
        p.campaign.firstCleared['stage_' + stage] = true;
        assert.ok(configureDoctrine(p, { id }).ok);
        const before = structuredClone(p);
        const forecast = getTrialRewardPreview(p, stage);
        assert.deepEqual(p, before);
        const s = startRun({ stage, profile: p, trial: true, seed: 11 });
        assert.equal(s.trial, true);
        s.phase = 'victory';
        s.wave.current = s.wave.cleared = 20;
        if (medal) {
          // Dedicated combat tests earn these counters in the engine. Here we
          // isolate all 48 preview/settlement combinations, without RNG.
          s.systems.doctrine = { focusHits: 100, burstElements: 4, elements: 31,
            earlyWaves: 15, eliteWaves: 15, burstWaves: 15, chainWaves: 15 };
          s.learnedSkills = ['armored_car', 'dry_ice'];
          s.upgrades = { gun_volley: 1, gun_burst: 1, gun_dmg_amp: 1, gun_pierce: 1, gun_split_2: 1, gun_split_4: 1 };
        }
        const paid = settleRun(p, s);
        assert.equal(Boolean(paid.doctrine?.isNew), Boolean(id && medal));
        assert.equal(paid.trial.affixId, medal ? forecast.withMedalAffixId : forecast.affixId);
        assert.equal(paid.gemDrops[0].affixId, paid.trial.affixId);
        assert.equal(paid.gemDrops[0].rarity, forecast.rarity);
        assert.equal(getTrialRewardPreview(p, stage).claimed, true);
      }
    }
  }
});

test('resolving a stale paid wash cannot invalidate a legacy socket or lose the pending result', () => {
  const p = profile();
  const current = createGemItem(p, { slot: 'helmet', rarity: 'supreme', affixId: 'crit_rate' });
  const other = createGemItem(p, { slot: 'helmet', rarity: 'supreme', affixId: 'gun_pierce' });
  current.pendingWash = { affixId: other.affixId, value: other.value };
  assert.ok(equipGem(p, 'helmet', 0, current.id).ok);
  assert.ok(equipGem(p, 'helmet', 1, other.id).ok);
  const before = structuredClone(p);
  assert.equal(resolveGemWash(p, current.id, true).reason, 'duplicateAffixInSlot');
  assert.deepEqual(p, before);
  assert.ok(unequipGem(p, 'helmet', 1).ok);
  assert.ok(resolveGemWash(p, current.id, true).ok);
  assert.ok(validateProfile(p).ok);
});

test('late route weights can choose an on-plan part over flat ATK while preserving the standard and Bulwark choices', () => {
  const p = profile();
  const make = (id, stat, value) => {
    const part = createGearItem(p, { slot: 'helmet', rarity: 'supreme' });
    part.subAffixes = [{ id, stat, value }];
    return part;
  };
  const atk = make('sub_flat_atk', 'baseAtk', 180);
  const gun = make('sub_gun_dmg', 'gunDmgPct', 0.22);
  const ice = make('sub_elem_ice', 'elem_ice', 0.3);
  const roles = [[null, atk], ['guard', atk], ['breach', gun], ['arc', ice]];
  for (const [route, preferred] of roles) {
    assert.ok(configureDoctrine(p, { id: route }).ok);
    const best = [atk, gun, ice].sort((a, b) => getGearItemScore(b, route) - getGearItemScore(a, route))[0];
    assert.equal(best.id, preferred.id);
    autoEquipBestGear(p);
    assert.equal(p.gear.equipped.helmet, preferred.id);
  }
});

test('gear preview gives exact live stats and undo restores the six pieces, including empty slots, after reload', () => {
  const p = profile();
  p.gear.equipped.helmet = null;
  const reserve = new Map();
  for (const slot of GEAR_SLOTS) reserve.set(slot, createGearItem(p, { slot, rarity: 'supreme' }));
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  const before = structuredClone(p);
  const quote = previewAutoEquipGear(p);
  assert.equal(quote.routeId, 'arc');
  assert.equal(quote.gearChanged, GEAR_SLOTS.length);
  assert.deepEqual(quote.before, computeMetaStats(p));
  assert.deepEqual(p, before);
  for (const change of quote.replacements) {
    assert.equal(change.from, p.gear.equipped[change.slot]);
    assert.equal(change.to, reserve.get(change.slot).id);
    assert.ok(change.toScore > change.fromScore);
  }
  const res = autoEquipBestGear(p, { expected: structuredClone(quote) });
  assert.ok(res.ok);
  assert.deepEqual(quote.after, computeMetaStats(p));
  assert.equal(res.powerGain, quote.powerGain);
  assert.equal(quote.powerGain, quote.after.combatPower - quote.before.combatPower);
  assert.equal(previewAutoEquipGear(p).reason, 'already_optimal');
  assert.deepEqual(p.currencies, before.currencies);
  const restored = validateProfile(p).value;
  const applied = restoreAutoEquipGear(restored, { undo: structuredClone(res.undo) });
  assert.ok(applied.ok);
  assert.equal(applied.powerGain + res.powerGain, 0);
  assert.deepEqual(restored, before);
  assert.equal(restoreAutoEquipGear(restored, { undo: res.undo }).reason, 'staleGear');
  assert.deepEqual(restored, before);
});

test('a stale gear preview or undo is rejected atomically even when the first replacement is still valid', () => {
  const p = profile();
  for (const slot of GEAR_SLOTS) createGearItem(p, { slot, rarity: 'mythic' });
  const quote = previewAutoEquipGear(p);
  const stale = structuredClone(quote);
  stale.replacements.at(-1).to = 'absent';
  const before = structuredClone(p);
  assert.equal(autoEquipBestGear(p, { expected: stale }).reason, 'staleGear');
  assert.deepEqual(p, before);
  assert.ok(configureDoctrine(p, { id: 'arc' }).ok);
  assert.equal(autoEquipBestGear(p, { expected: quote }).reason, 'staleGear');
  const changed = autoEquipBestGear(p);
  assert.ok(changed.ok);
  for (const alter of [
    (list) => { list.at(-1).from = 'absent'; },
    (list) => { list.at(-1).to = 'absent'; },
    (list) => { list.at(-1).slot = list[0].slot; },
    (list) => { list.at(-1).from = list[0].from; },
  ]) {
    const undo = structuredClone(changed.undo);
    const snapshot = structuredClone(p);
    alter(undo);
    assert.equal(restoreAutoEquipGear(p, { undo }).reason, 'staleGear');
    assert.deepEqual(p, snapshot);
  }
  const last = changed.undo.at(-1);
  const manual = createGearItem(p, { slot: last.slot, rarity: 'supreme' });
  assert.ok(equipGearItem(p, manual.id).ok);
  const current = structuredClone(p);
  assert.equal(restoreAutoEquipGear(p, changed).reason, 'staleGear');
  assert.deepEqual(p, current);
});
