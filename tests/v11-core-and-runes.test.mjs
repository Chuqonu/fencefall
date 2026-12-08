import test from 'node:test';
import assert from 'node:assert/strict';

import { GEM_AFFIXES, getGemAffixValue } from '../src/data/meta-catalog.js';
import { ENEMIES } from '../src/data/enemies.js';
import { TOTAL_STAGES, getStageSpec } from '../src/data/expeditions.js';
import {
  AFFIX_TO_BUCKET,
  GEAR_SET_IDS,
  GEAR_SETS,
  RUNE_AFFIXES,
  RUNE_AFFIX_IDS,
  RUNE_BUCKETS,
  VALID_RUNE_KEYS,
  getRuneRefineCost,
  getRuneRefineMultiplier,
  getRuneValue,
  makeRuneKey,
} from '../src/data/runes.js';
import {
  allocateRune,
  clearRunePage,
  computeGearSetBonuses,
  computeRunePageBonuses,
  createDefaultRunesState,
  fillRuneCategory,
  migrateV4ToV5,
  refineRune,
  resolveWishlistDrop,
  setRunePage,
  setRuneWishlist,
  synthesizeRunes,
} from '../src/systems/runes.js';
import { createDefaultProfile, createRunState } from '../src/state.js';
import { rollEliteRoulette } from '../src/systems/drafts.js';
import { applyWallDamage, updateCombat } from '../src/systems/combat.js';
import { updateSkills } from '../src/systems/skills.js';
import { updateStatuses } from '../src/systems/status.js';
import { spawnEnemy, updateMovement } from '../src/systems/movement.js';
import { computeMetaStats } from '../src/systems/progression.js';

test('v11 Runes catalog maps 100% of all 36 live GEM_AFFIXES with zero omissions & exact refineLv=0 parity', () => {
  const liveIds = Object.keys(GEM_AFFIXES);
  assert.equal(liveIds.length, 36);
  assert.equal(RUNE_AFFIX_IDS.length, 36);
  assert.equal(VALID_RUNE_KEYS.length, 169);

  for (const id of liveIds) {
    assert.ok(AFFIX_TO_BUCKET[id], `missing bucket mapping for ${id}`);
    assert.ok(RUNE_BUCKETS[AFFIX_TO_BUCKET[id]], `invalid bucket for ${id}`);
    const spec = RUNE_AFFIXES[id];
    for (const rar of spec.validRarities) {
      assert.equal(
        getRuneValue(id, rar, 0),
        getGemAffixValue(id, rar),
        `exact parity mismatch for ${id}@${rar}`
      );
    }
  }
  assert.equal(GEAR_SET_IDS.length, 6);
  assert.equal(
    RUNE_BUCKETS.mark.cap + RUNE_BUCKETS.seal.cap + RUNE_BUCKETS.glyph.cap + RUNE_BUCKETS.quint.cap,
    30
  );
});

test('v11 Runes page operations: 9/9/9/3 caps, Fill-9, preset swap, clear, 3-to-1 synthesis, uncapped refinement', () => {
  const prof = createDefaultProfile();
  prof.runes = createDefaultRunesState();
  prof.runes.inventory['crit_rate@rare'] = { qty: 9, lockedQty: 1 };
  prof.runes.inventory['gun_volley@mythic'] = { qty: 3, lockedQty: 0 };

  assert.equal(fillRuneCategory(prof, { category: 'marks', runeId: 'crit_rate@rare' }).count, 9);
  assert.equal(allocateRune(prof, { category: 'quint', runeId: 'gun_volley@mythic', count: 5 }).count, 3);
  assert.equal(setRunePage(prof, { pageIndex: 1 }).activePageId, 'page_2');
  assert.equal(setRunePage(prof, { pageIndex: 0 }).activePageId, 'page_1');

  const syn = synthesizeRunes(prof, { runeKey: 'crit_rate@rare', all: true });
  assert.equal(syn.ok, true);
  // 9 owned - 1 locked = 8 unlocked -> floor(8/3) = 2 crafted, 3 remain (1 locked + 2 unlocked)
  assert.equal(syn.crafted, 2);
  assert.equal(prof.runes.inventory['crit_rate@rare'].qty, 3);
  assert.equal(prof.runes.inventory['crit_rate@epic'].qty, 2);

  // Uncapped vertical refinement (R1 -> R100 strictly climbs!)
  assert.equal(getRuneRefineMultiplier(0), 1);
  assert.ok(getRuneRefineMultiplier(49) > 4.35);
  assert.ok(getRuneRefineMultiplier(99) > 10.0);
  assert.ok(getRuneRefineCost(99).cores === 10);

  const rf = refineRune(prof, { affixId: 'crit_rate' });
  assert.equal(rf.ok, true);
  assert.equal(rf.refineLv, 1);

  assert.equal(clearRunePage(prof, { pageIndex: 0 }).cleared, true);
  assert.equal(prof.runes.pages[0].alloc.marks, 0);

  // Empty-slot starter grace grants baseline stats on blank page
  const blankBonus = computeRunePageBonuses(prof.runes);
  assert.equal(blankBonus.emptyGraceSlots, 30);
  assert.equal(blankBonus.flatAtk, 9);
  assert.equal(blankBonus.wallHp, 90);
  assert.ok(Math.abs(blankBonus.cdr - 0.027) < 1e-9);
});

test('v11 Policy D Wishlist guarantees target on 3rd Mythic+ pull', () => {
  const prof = createDefaultProfile();
  assert.equal(setRuneWishlist(prof, 'quint', 'gun_volley').ok, true);
  const neverRng = () => 0.99;
  assert.equal(resolveWishlistDrop(prof, 'mythic', neverRng), null);
  assert.equal(resolveWishlistDrop(prof, 'mythic', neverRng), null);
  const guaranteed = resolveWishlistDrop(prof, 'mythic', neverRng);
  assert.equal(guaranteed, makeRuneKey('gun_volley', 'mythic'));
  assert.equal(prof.runes.wishlistPity, 0);
});

test('v11 lossless idempotent migrateV4ToV5 refunds pendingWash solvent, handles overflow & quarantine', () => {
  const v4 = createDefaultProfile();
  v4.currencies.washSolvent = 5;
  v4.gems = {
    bag: [
      // 5 mythic quints (overflows 3-slot cap -> 2 staged to Page II + essence compensation!)
      ...Array.from({ length: 5 }, (_, i) => ({ id: `q${i}`, slot: 'armor', affixId: 'gun_volley', rarity: 'mythic', locked: i === 0 })),
      // 1 epic gem with uncommitted pendingWash -> refunds +1 washSolvent
      { id: 'w1', slot: 'helmet', affixId: 'crit_rate', rarity: 'epic', locked: false, pendingWash: { affixId: 'flat_atk' } },
      // 1 mythic gem with uncommitted pendingWash -> refunds +4 washSolvent
      { id: 'w2', slot: 'gloves', affixId: 'crit_dmg', rarity: 'mythic', locked: true, pendingWash: { affixId: 'flat_atk' } },
      // 20 duplicates -> collapsed into 1 compact stack
      ...Array.from({ length: 20 }, (_, i) => ({ id: `d${i}`, slot: 'boots', affixId: 'flat_atk', rarity: 'common', locked: i < 3 })),
      // 1 corrupted entry -> quarantined with essence grant
      { id: 'bad1', slot: 'helmet', affixId: 'does_not_exist', rarity: 'rare' },
    ],
    sockets: {
      armor: ['q0', 'q1', 'q2', 'q3', 'q4'],
      helmet: ['w1', null, null, null, null],
      gloves: ['w2', null, null, null, null],
    },
  };
  const snapshotBefore = JSON.stringify(v4);

  const m1 = migrateV4ToV5(v4, { timestamp: '2026-12-08T00:00:00.000Z' });
  assert.equal(m1.ok, true);
  assert.equal(JSON.stringify(v4), snapshotBefore, 'input v4 save must not be mutated');
  assert.equal(m1.report.migratedCount, 27);
  assert.equal(m1.report.quarantinedCount, 1);
  assert.equal(m1.report.overflowCount, 2);
  assert.equal(m1.report.refundedWashSolvent, 5);
  assert.equal(m1.profile.currencies.washSolvent, 10);
  assert.equal(m1.profile.runes.inventory['flat_atk@common'].qty, 20);
  assert.equal(m1.profile.runes.inventory['flat_atk@common'].lockedQty, 3);
  assert.equal(m1.profile.runes.pages[0].alloc.quints, 3);
  assert.equal(m1.profile.runes.pages[1].alloc.quints, 2);

  // Strict idempotency
  const m2 = migrateV4ToV5(m1.profile, { timestamp: '2026-12-08T00:00:00.000Z' });
  assert.equal(m2.alreadyMigrated, true);
  assert.equal(JSON.stringify(m2.profile), JSON.stringify(m1.profile));
});

test('v11 standalone Gear 2pc/4pc Tactical Set bonuses activate inside computeMetaStats', () => {
  const prof = createDefaultProfile();
  const baseStats = computeMetaStats(prof);
  const bag = [];
  const equipped = {};
  const slots = ['helmet', 'armor', 'bracer', 'gloves', 'pants', 'boots'];
  slots.forEach((slot, idx) => {
    const id = `set_item_${idx}`;
    bag.push({
      id,
      slot,
      tier: 5,
      rarity: 'epic',
      locked: false,
      subAffixes: [],
      setId: idx < 4 ? 'vanguard_ballistics' : 'aegis_bastion',
    });
    equipped[slot] = id;
  });
  prof.gear.bag = bag;
  prof.gear.equipped = equipped;

  const setCheck = computeGearSetBonuses(prof);
  assert.equal(setCheck.counts.vanguard_ballistics, 4);
  assert.equal(setCheck.counts.aegis_bastion, 2);
  assert.ok(GEAR_SETS.vanguard_ballistics.bonus2.gunDmgPct === 0.18);

  const meta = computeMetaStats(prof);
  assert.ok(meta.gunDmgPct >= baseStats.gunDmgPct + 0.18 - 1e-6);
  assert.ok(meta.gunPierceBonus >= baseStats.gunPierceBonus + 1);
  assert.ok(meta.wallImmunityHits >= baseStats.wallImmunityHits + 3);
});

test('v11 Rebalanced Stage 1-200 curve eliminates S2/S5 cliffs and S200 runaway ratio', () => {
  const s1 = getStageSpec(1);
  const s2 = getStageSpec(2);
  const s4 = getStageSpec(4);
  const s5 = getStageSpec(5);
  const s200 = getStageSpec(TOTAL_STAGES);

  assert.equal(s1.walkerHp, 45);
  assert.equal(s1.recAtk, 66);
  assert.ok(s2.recAtk / s1.recAtk < 1.20, `S2 recAtk jump smoothed (got ${(s2.recAtk / s1.recAtk).toFixed(3)})`);
  assert.ok(s5.walkerHp / s4.walkerHp < 1.25, `S5 walkerHp jump smoothed (got ${(s5.walkerHp / s4.walkerHp).toFixed(3)})`);
  assert.ok(s200.walkerHp / s200.recAtk < 25, `S200 HP/ATK ratio tamed (got ${(s200.walkerHp / s200.recAtk).toFixed(2)})`);
  assert.ok(s200.walkerHp > 250000 && s200.walkerHp < 400000);
});

test('v11 Boss hard-immunity walls converted to 75% Armored Resistance (zero 0x boss bricks)', () => {
  for (const kind of ['boss_harvester', 'boss_elem_breaker', 'boss_flame_overlord', 'boss_storm_vanguard']) {
    const resists = ENEMIES[kind].resists || {};
    for (const [el, mult] of Object.entries(resists)) {
      assert.ok(mult >= 0.25, `${kind}.${el} must have >= 0.25x floor, got ${mult}`);
    }
  }
});

test('v11 bugfixes: Elite Supply Roulette restores ~12% 5-roll jackpot & flat-DR capped at 65%', () => {
  const prof = createDefaultProfile();
  const counts = { 1: 0, 3: 0, 5: 0 };
  const N = 3000;
  for (let i = 0; i < N; i += 1) {
    const s = createRunState({ stageId: 'stage_10', seed: 10000 + i, profile: prof });
    s.learnedSkills = ['thermobaric', 'dry_ice'];
    const r = rollEliteRoulette(s);
    counts[r.roulette?.rolls || s.eliteRoulette?.rolls || 1] += 1;
  }
  const p5 = counts[5] / N;
  assert.ok(p5 > 0.095 && p5 < 0.145, `5-roll jackpot should be ~12% (got ${(p5 * 100).toFixed(2)}%)`);

  // Flat-DR order exploit cap check
  const rs = createRunState({ stageId: 'stage_50', seed: 77, profile: prof });
  rs.fence.hp = 10000;
  rs.fence.maxHp = 10000;
  rs.fence.pctDr = 0.50;
  rs.fence.flatDr = 500;
  applyWallDamage(rs, 200);
  // afterPct = 100, appliedFlatDr = min(500, 65) = 65 -> finalDmg = 35 (not 1!)
  assert.equal(rs.fence.hp, 9965);
});

test('v11 O(N) spatial-grid skills.js stays deterministic across repeated seeded runs with zero NaNs', () => {
  const runOnce = (seed) => {
    const prof = createDefaultProfile();
    const s = createRunState({ stageId: 'stage_30', seed, profile: prof });
    s.learnedSkills = ['thermobaric', 'dry_ice', 'electro_pierce', 'cyclone_cannon'];
    s.skillCooldowns = { thermobaric: 0, dry_ice: 0, electro_pierce: 0, cyclone_cannon: 0 };
    for (let i = 0; i < 250; i += 1) {
      spawnEnemy(s, 'walker', { x: 20 + ((i * 29) % 320), y: 25 + ((i * 41) % 380), hp: 8000, exactStats: true });
    }
    for (let t = 0; t < 45; t += 1) {
      updateMovement(s, 1 / 60);
      updateStatuses(s, 1 / 60);
      updateSkills(s, 1 / 60);
      updateCombat(s, 1 / 60);
      s.events.length = 0;
    }
    for (const e of s.enemies) {
      assert.ok(Number.isFinite(e.hp) && Number.isFinite(e.x) && Number.isFinite(e.y));
    }
    return `${s.enemies.length}:${Math.round(s.stats.damage)}:${Math.round(s.fence.hp)}`;
  };
  for (const seed of [101, 202, 303, 404, 505]) {
    assert.equal(runOnce(seed), runOnce(seed), `determinism failed for seed ${seed}`);
  }
});
