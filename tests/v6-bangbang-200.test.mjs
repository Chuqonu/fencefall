import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ACTIVE_SKILL_IDS,
  ARENA,
  CONTRACT_VERSION,
  DAMAGE_TYPES,
  GEAR_SLOTS,
  MAX_ACTIVE_SKILLS,
  RARITIES,
  SKILL_IDS,
  STAGES_PER_CHAPTER,
  TOTAL_STAGES,
  WAVES_PER_STAGE,
} from '../src/shared.js';
import {
  CHAPTERS,
  STAGE_ORDER,
  getStagePhases,
  getStageSpec,
  stageId,
  stageNumber,
} from '../src/data/expeditions.js';
import {
  BOSS_KINDS,
  ENEMIES,
  ENEMY_KINDS,
  REGULAR_ENEMY_KINDS,
  resolveElementResist,
} from '../src/data/enemies.js';
import {
  DRAFT_CARDS,
  DRAFT_CARD_MAP,
  SKILLS,
  getEligibleCards,
  getSkillMetaPerks,
  isCardEligible,
} from '../src/data/skills.js';
import {
  BASTION_MAX_LEVEL,
  CHAPTER_CHEST_MILESTONES,
  COMMANDER_MAX_LEVEL,
  GEM_SOCKETS_PER_SLOT,
  GUN_MAX_META_LEVEL,
  MAX_SWEEPS_PER_DAY,
  SKILL_MAX_META_LEVEL,
  STAGE_KEY_MILESTONE_STEP,
  TOTAL_GEM_SOCKETS,
  WALL_SKILLS,
  WALL_SKILL_IDS,
  getUnlockedWallSkills,
} from '../src/data/meta-catalog.js';
import {
  chooseDraft,
  claimEliteRoulette,
  createProfile,
  createRun,
  exportRun,
  prepare,
  rerollDraft,
  rollEliteRoulette,
  simulate,
  step,
  takeEvents,
} from '../src/engine.js';
import { applyDraftCard, getGunStats } from '../src/systems/hero.js';
import { spawnEnemy, updateMovement } from '../src/systems/movement.js';
import {
  applyPercentDot,
  applyStatus,
  getHealMultiplier,
  isBurning,
  isFrozen,
  updateStatuses,
} from '../src/systems/status.js';
import {
  applyWallDamage,
  damageEnemy,
  isTargetableEnemy,
  killEnemy,
} from '../src/systems/combat.js';
import { updateSkills } from '../src/systems/skills.js';
import { generateDraft } from '../src/systems/drafts.js';
import {
  addCommanderExp,
  autoSynthesizeAllGems,
  claimChapterStarChest,
  claimIdlePatrol,
  claimStageKeyMilestone,
  claimStarterPack,
  computeMetaStats,
  createGearItem,
  createGemItem,
  equipGearItem,
  equipGem,
  forgeGearSlot,
  getPatrolPendingRewards,
  openSupplyCrate,
  performQuickSweep,
  reinforceGearSlot,
  salvageAllLowerGear,
  salvageGearItem,
  settleRun,
  synthesizeGems,
  toggleGearLock,
  toggleGemLock,
  unequipGem,
  upgradeBastion,
  upgradeSkill,
  washGem,
} from '../src/systems/progression.js';
import {
  exportSave,
  importSave,
  loadProfile,
  loadRun,
  migrateProfile,
  saveProfile,
  saveRun,
  validateProfile,
  validateRun,
} from '../src/storage.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

function richProfile(overrides = {}) {
  const p = createProfile();
  p.currencies.coins = 50_000_000;
  p.currencies.blueprints = 50_000;
  p.currencies.manuals = 50_000;
  p.currencies.forgingStones = 50_000;
  p.currencies.washSolvent = 500;
  p.currencies.wallMats = 50_000;
  p.currencies.keys = 500;
  p.currencies.diamonds = 500_000;
  p.currency = p.currencies.coins;
  Object.assign(p, overrides);
  return p;
}

// ============================================================================
// 1. 200-STAGE CAMPAIGN, MONOTONIC CURVE & 20-WAVE CADENCE
// ============================================================================

test('v6 campaign: 360 stages, 36 chapters, lazy generation, strictly monotonic HP/ATK/Power', () => {
  assert.equal(TOTAL_STAGES, 360);
  assert.equal(STAGES_PER_CHAPTER, 10);
  assert.equal(WAVES_PER_STAGE, 20);
  assert.equal(CHAPTERS.length, 36);
  assert.equal(STAGE_ORDER.length, TOTAL_STAGES);
  assert.equal(stageId(1), 'stage_1');
  assert.equal(stageId(200), 'stage_200');
  assert.equal(stageNumber('stage_200'), 200);

  let prevHp = 0;
  let prevDmg = 0;
  let prevAtk = 0;
  let prevPower = 0;
  for (let s = 1; s <= TOTAL_STAGES; s += 1) {
    const spec = getStageSpec(s);
    assert.equal(spec.stage, s);
    assert.equal(spec.wavesCount, 20);
    assert.ok(spec.walkerHp > prevHp, `S${s} walkerHp must strictly increase (${spec.walkerHp} > ${prevHp})`);
    assert.ok(spec.walkerDmg >= prevDmg && (s <= 2 || spec.walkerDmg > prevDmg || spec.walkerHp > prevHp));
    assert.ok(spec.recAtk > prevAtk, `S${s} recAtk must strictly increase (${spec.recAtk} > ${prevAtk})`);
    assert.ok(spec.recPower > prevPower, `S${s} recPower must strictly increase (${spec.recPower} > ${prevPower})`);
    prevHp = spec.walkerHp;
    prevDmg = spec.walkerDmg;
    prevAtk = spec.recAtk;
    prevPower = spec.recPower;
  }

  // Lazy phase generation returns identical cached reference for repeated reads
  const p1a = getStagePhases(1);
  const p1b = getStagePhases('stage_1');
  assert.strictEqual(p1a, p1b);
  assert.equal(p1a.length, 20);
});

test('v6 wave cadence: W5/10/15 Elites, Dual Elites S51+/S101+, and W20 Milestone Bosses', () => {
  const milestones = [
    [5, 'boss_corpse_ball'],
    [15, 'boss_glutton'],
    [20, 'boss_abyssal'],
    [35, 'boss_harvester'],
    [40, 'boss_elem_breaker'],
    [45, 'boss_flame_overlord'],
    [50, 'boss_storm_vanguard'],
    [100, 'boss_chaos_maker'],
    [150, 'boss_chaos_maker'],
    [200, 'boss_chaos_maker'],
  ];

  for (const [stage, expectedBoss] of milestones) {
    const spec = getStageSpec(stage);
    assert.equal(spec.boss, expectedBoss, `Stage ${stage} boss`);
    const phases = getStagePhases(stage);
    assert.equal(phases.length, 20);

    for (const eliteWave of [5, 10, 15]) {
      const ph = phases[eliteWave - 1];
      assert.equal(ph.isEliteWave, true, `S${stage} W${eliteWave} should be elite wave`);
      const eliteGroups = ph.groups.filter((g) => g.isElite);
      assert.ok(eliteGroups.length >= 1, `S${stage} W${eliteWave} has elite spawn`);
      const totalElites = eliteGroups.reduce((a, g) => a + (g.count || 1), 0);
      if (stage >= 51 && eliteWave === 10) {
        assert.ok(totalElites >= 2, `S${stage} W10 must have Dual Elites (got ${totalElites})`);
      }
      if (stage >= 101 && eliteWave === 15) {
        assert.ok(totalElites >= 2, `S${stage} W15 must have Dual Elites (got ${totalElites})`);
      }
    }

    const w20 = phases[19];
    assert.equal(w20.isBossWave, true, `S${stage} W20 should be boss wave`);
    assert.ok(
      w20.groups.some((g) => g.isBoss && g.kind === expectedBoss),
      `S${stage} W20 spawns ${expectedBoss}`
    );
  }
});

// ============================================================================
// 2. GUN TREE, 13 ACTIVE SKILLS, 4-SKILL CAP, PREREQS, REROLL & ROULETTE
// ============================================================================

test('v6 gun tree: burst, volley, split, pierce, ricochet, explosive & elemental bullet exclusivity', () => {
  const p = createProfile();
  p.commander.level = 10;
  p.skills.gun = 10; // below bypassPrereqAtMetaLevel=14 so prereqs matter
  const s = createRun({ stageId: 'stage_1', profile: p, seed: 101 });
  prepare(s);

  const base = getGunStats(s);
  assert.equal(base.burstCount, 1);
  assert.equal(base.volleyCount, 1);
  assert.equal(base.element, 'physical');

  applyDraftCard(s, 'gun_burst');
  applyDraftCard(s, 'gun_volley');
  applyDraftCard(s, 'gun_split_2');
  applyDraftCard(s, 'gun_pierce');
  applyDraftCard(s, 'gun_ricochet');
  applyDraftCard(s, 'gun_explosive');

  const upgraded = getGunStats(s);
  assert.ok(upgraded.burstCount > base.burstCount, 'burst increases sequential shots');
  assert.ok(upgraded.volleyCount > base.volleyCount, 'volley increases parallel projectiles');
  assert.ok(upgraded.splitCount >= 2, 'split_2 enables split bullets');
  assert.ok(upgraded.pierce > base.pierce, 'pierce increases projectile penetration');
  assert.ok(upgraded.wallBounces > 0, 'ricochet enables wall bounces');
  assert.ok(upgraded.explosive, 'explosive enables AoE blast rounds');

  // Elemental bullet exclusivity with gun_split_2 & mutual exclusivity between fire/electro/cryo
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_fire_bullet, s), false, 'gun_split_2 excludes elemental bullet');

  const sElem = createRun({ stageId: 'stage_1', profile: p, seed: 103 });
  prepare(sElem);
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_fire_bullet, sElem), false);
  applyDraftCard(sElem, 'learn_thermobaric');
  applyDraftCard(sElem, 'thermo_impact');
  applyDraftCard(sElem, 'learn_electro_pierce');
  applyDraftCard(sElem, 'elec_paralyze_amp');
  applyDraftCard(sElem, 'learn_ice_storm');
  applyDraftCard(sElem, 'ice_dmg');
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_fire_bullet, sElem), true);
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_electro_bullet, sElem), true);
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_cryo_bullet, sElem), true);

  applyDraftCard(sElem, 'gun_fire_bullet');
  assert.equal(sElem.gun.element, 'fire');
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_electro_bullet, sElem), false, 'electro bullet excluded after fire bullet');
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_cryo_bullet, sElem), false, 'cryo bullet excluded after fire bullet');

  // High Gun meta level (>=14) bypasses active-skill prerequisite for elemental bullets
  const pHigh = createProfile();
  pHigh.commander.level = 20;
  pHigh.skills.gun = 14;
  const sHigh = createRun({ stageId: 'stage_1', profile: pHigh, seed: 102 });
  prepare(sHigh);
  assert.equal(sHigh.learnedSkills.length, 0);
  assert.equal(isCardEligible(DRAFT_CARD_MAP.gun_fire_bullet, sHigh), true, 'Gun Lv.14 bypasses active skill prereq');
});

test('v6 active skills: all 13 active skills fire and deal tracked damage in live combat', () => {
  assert.equal(ACTIVE_SKILL_IDS.length, 13);
  assert.equal(SKILL_IDS.length, 14);

  for (const skillId of ACTIVE_SKILL_IDS) {
    const p = createProfile();
    p.commander.level = 20;
    p.skills[skillId] = 14;
    const s = createRun({ stageId: 'stage_1', profile: p, seed: 777 });
    prepare(s);
    s.director.done = true; // isolate spawned ground target
    applyDraftCard(s, `learn_${skillId}`);
    assert.ok(s.learnedSkills.includes(skillId), `${skillId} learned`);

    // Place resilient ground targets directly in mid-lane
    const e1 = spawnEnemy(s, 'walker', { x: ARENA.heroX, y: 260, hp: 50000, speed: 0 });
    const e2 = spawnEnemy(s, 'walker', { x: ARENA.heroX + 22, y: 290, hp: 50000, speed: 0 });
    assert.ok(e1 && e2);
    s.skillCooldowns[skillId] = 0;

    // Run 6 seconds of combat (gun disabled via long reload so skill damage is cleanly isolated)
    s.gun.reloadTimer = 99;
    simulate(s, 6.0);

    const dealt = s.skillDamage[skillId] || 0;
    assert.ok(dealt > 0, `Active skill ${skillId} must deal >0 damage (got ${dealt})`);
  }
});

test('v6 drafts: 4-active-skill cap, prerequisite & meta-level gates, rerollDraft, and Elite 1/3/5 Roulette', () => {
  const p = createProfile();
  p.commander.level = 10; // all 13 active skills unlocked
  p.skills.thermobaric = 1; // Lv.1 cannot see Lv.14 thermo_super_blast
  const s = createRun({ stageId: 'stage_5', profile: p, seed: 55 });
  prepare(s);

  // Meta level gate check
  applyDraftCard(s, 'learn_thermobaric');
  assert.equal(isCardEligible(DRAFT_CARD_MAP.thermo_super_blast, s), false, 'T3 evolution locked at meta Lv.1');

  // Fill all 4 active skill slots
  applyDraftCard(s, 'learn_dry_ice');
  applyDraftCard(s, 'learn_electro_pierce');
  applyDraftCard(s, 'learn_high_energy_ray');
  assert.equal(s.learnedSkills.length, MAX_ACTIVE_SKILLS);
  assert.equal(MAX_ACTIVE_SKILLS, 4);

  const eligibleAfterCap = getEligibleCards(s);
  assert.equal(
    eligibleAfterCap.some((c) => c.kind === 'learn'),
    false,
    'Zero learn cards may be eligible once 4 active skills are learned'
  );

  // Reroll behavior: 3 rerolls/run, rejects at 0
  s.xp = s.nextDraftXp;
  step(s);
  assert.equal(s.phase, 'draft');
  assert.equal(s.draft.options.length, 3);
  assert.equal(s.rerollsLeft, 3);
  assert.equal(rerollDraft(s).ok, true);
  assert.equal(s.rerollsLeft, 2);
  assert.equal(rerollDraft(s).ok, true);
  assert.equal(rerollDraft(s).ok, true);
  assert.equal(s.rerollsLeft, 0);
  assert.equal(rerollDraft(s).ok, false);
  assert.equal(chooseDraft(s, 0).ok, true);
  assert.equal(s.phase, 'playing');

  // Elite Roulette: killing an elite with dropsRoulette opens 1/3/5 modal, pauses stepping until claimed
  const elite = spawnEnemy(s, 'heavy', {
    x: 180, y: 200, hp: 50, isElite: true, dropsRoulette: true,
  });
  killEnemy(s, elite, { skillId: 'gun' });
  step(s); // triggers pending roulette dequeue if needed
  if (!s.eliteRoulette && s.pendingRoulettes?.length) {
    rollEliteRoulette(s, s.pendingRoulettes.shift());
  }
  assert.ok(s.eliteRoulette, 'Elite kill creates eliteRoulette modal');
  assert.ok([1, 3, 5].includes(s.eliteRoulette.rolls), `rolls must be 1|3|5, got ${s.eliteRoulette.rolls}`);
  assert.equal(s.eliteRoulette.awardedCards.length, s.eliteRoulette.rolls);
  assert.equal(s.eliteRoulette.resolved, false);

  // Combat pauses while roulette is unresolved
  const tickBefore = s.tick;
  step(s);
  assert.equal(s.tick, tickBefore, 'Simulation pauses while eliteRoulette is unresolved');

  const claimed = claimEliteRoulette(s);
  assert.equal(claimed.ok, true);
  assert.equal(s.eliteRoulette, null);
  step(s);
  assert.equal(s.tick, tickBefore + 1, 'Simulation resumes after claimEliteRoulette');

  // Across multiple rolls, roulette produces 1, 3, and 5 roll outcomes
  const seenRolls = new Set();
  for (let seed = 1; seed <= 80; seed += 1) {
    const rs = createRun({ stageId: 'stage_1', profile: p, seed });
    prepare(rs);
    const res = rollEliteRoulette(rs, { wave: 5 });
    if (res?.roulette) seenRolls.add(res.roulette.rolls);
    if (seenRolls.size === 3) break;
  }
  assert.deepEqual([...seenRolls].sort((a, b) => a - b), [1, 3, 5]);
});

// ============================================================================
// 3. ALL 18 ZOMBIE MECHANICS & 11 BOSS MECHANICS
// ============================================================================

test('v6 enemies: all 18 regular zombies + mini_rusher + 11 bosses cataloged & spawnable', () => {
  assert.equal(REGULAR_ENEMY_KINDS.length, 18);
  assert.equal(BOSS_KINDS.length, 11);
  assert.equal(ENEMY_KINDS.length, 30);

  const s = createRun({ stageId: 'stage_50', seed: 12 });
  prepare(s);
  for (const kind of ENEMY_KINDS) {
    assert.ok(ENEMIES[kind], `ENEMIES contains ${kind}`);
    const e = spawnEnemy(s, kind, { x: 180, y: 120 });
    assert.equal(e.kind, kind);
    assert.ok(e.maxHp > 0);
  }
});

test('v6 enemy mechanics: Air vs Ground immunity, Shield, Armored 6-hit, Bandage anti-heal, Frostbeast', () => {
  const p = createProfile();
  p.commander.level = 10;
  const s = createRun({ stageId: 'stage_10', profile: p, seed: 303 });
  prepare(s);
  s.director.done = true;

  // Air vs Ground immunity: crow (air) immune to armored_car & fuel_bomb
  const crow = spawnEnemy(s, 'crow', { x: 180, y: 260, hp: 1000, speed: 0 });
  assert.equal(crow.layer, 'air');
  applyDraftCard(s, 'learn_armored_car');
  applyDraftCard(s, 'learn_fuel_bomb');
  s.skillCooldowns.armored_car = 0;
  s.skillCooldowns.fuel_bomb = 0;
  s.gun.reloadTimer = 99;
  simulate(s, 3.0);
  const airEvents = takeEvents(s);
  assert.equal(crow.hp, 1000, 'Ground-only skills (armored_car & fuel_bomb) must not damage air crow');
  assert.ok(
    airEvents.some((ev) => ev.type === 'popup' && ev.tag === 'immune'),
    'Ground skill hitting air unit emits immune popup'
  );
  // Air-capable damage hits crow cleanly
  damageEnemy(s, crow, 100, { damageType: 'electric', skillId: 'electro_pierce', allowCrit: false, allowProcs: false });
  assert.ok(crow.hp < 1000, 'Electric skill hits air crow with 1.5x weakness');
  assert.equal(Math.round(1000 - crow.hp), 150);

  // Shield zombie: 0.5x ballistic, pierceBlock=1, burn & knockback immune
  const shieldDef = ENEMIES.shield;
  assert.equal(shieldDef.ballisticMult, 0.5);
  assert.equal(shieldDef.pierceBlock, 1);
  assert.equal(resolveElementResist(shieldDef, 'physical', true, false), 0.5);
  assert.equal(resolveElementResist(shieldDef, 'electric', false, false), 1.5);
  const sh = spawnEnemy(s, 'shield', { x: 180, y: 260, hp: 1000 });
  applyStatus(s, sh, { type: 'burn', duration: 3, dps: 50 });
  assert.equal(isBurning(sh), false, 'shield zombie is burn-immune');

  // Armored zombie: 6-hit immunity shield absorbs first 6 hits + debuffs, breaks on 6th hit
  const arm = spawnEnemy(s, 'armored', { x: 180, y: 260, hp: 1000 });
  assert.equal(arm.hitShield, 6);
  takeEvents(s);
  for (let hit = 1; hit <= 6; hit += 1) {
    applyStatus(s, arm, { type: 'freeze', duration: 2 });
    assert.equal(isFrozen(arm), false, 'debuff blocked while armored hitShield active');
    damageEnemy(s, arm, 100, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: false });
    assert.equal(arm.hp, 1000, `hit ${hit} absorbed by armored 6-hit shield`);
  }
  assert.equal(arm.hitShield, 0);
  const breakEvents = takeEvents(s);
  assert.ok(breakEvents.some((ev) => ev.type === 'popup' && ev.tag === 'shield_break'));
  damageEnemy(s, arm, 100, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: false });
  assert.equal(Math.round(1000 - arm.hp), 50, '7th hit deals 0.5x physical damage after shield breaks');

  // Bandage zombie: 3%/s heal + fire 2.0x + burn anti-heal (-75%)
  const band = spawnEnemy(s, 'bandage', { x: 180, y: 260, hp: 1000, speed: 0 });
  band.hp = 500;
  assert.equal(getHealMultiplier(band), 1);
  applyStatus(s, band, { type: 'burn', duration: 4, dps: 10 });
  assert.equal(isBurning(band), true);
  assert.ok(getHealMultiplier(band) <= 0.3, `burn suppresses bandage healing (got ${getHealMultiplier(band)})`);

  // Frostbeast: pierceBlock=99, fire 3.0x, immune freeze/burn/paralyze/kb
  const fb = spawnEnemy(s, 'frostbeast', { x: 180, y: 260, hp: 1000 });
  assert.equal(ENEMIES.frostbeast.pierceBlock, 99);
  assert.equal(resolveElementResist(ENEMIES.frostbeast, 'fire', false, false), 3.0);
  applyStatus(s, fb, { type: 'freeze', duration: 3 });
  applyStatus(s, fb, { type: 'burn', duration: 3, dps: 20 });
  applyStatus(s, fb, { type: 'paralyze', duration: 3 });
  assert.equal(isFrozen(fb), false);
  assert.equal(isBurning(fb), false);
});

test('v6 enemy mechanics: Berserker invuln/freeze cancel, Splitter 3x mini_rusher, Burrower 45% surfacing', () => {
  const s = createRun({ stageId: 'stage_25', seed: 404 });
  prepare(s);
  s.director.done = true;

  // Berserker: <30% HP triggers invuln + 2x enrage
  const b1 = spawnEnemy(s, 'berserker', { x: 120, y: 200, hp: 1000 });
  b1.hp = 250; // <30%
  updateMovement(s, 1 / 60);
  assert.equal(b1.enraged, true, 'berserker enrages below 30% HP');
  assert.ok(b1.invulnTimer > 2.0, 'berserker gains ~2.5s invulnerability');
  const hpBefore = b1.hp;
  damageEnemy(s, b1, 500, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: false });
  assert.equal(b1.hp, hpBefore, 'invulnerable berserker takes 0 damage');

  // Freeze cancels/prevents berserker invuln
  const b2 = spawnEnemy(s, 'berserker', { x: 240, y: 200, hp: 1000 });
  applyStatus(s, b2, { type: 'freeze', duration: 3 });
  b2.hp = 250;
  updateMovement(s, 1 / 60);
  assert.equal(b2.invulnTimer || 0, 0, 'frozen berserker cannot gain invuln');
  assert.equal(b2.enraged, false, 'freeze suppresses berserker enrage');

  // Splitter: spawns 3 mini_rusher on death
  const sp = spawnEnemy(s, 'splitter', { x: 180, y: 220, hp: 100 });
  const beforeMinis = s.enemies.filter((e) => e.kind === 'mini_rusher').length;
  killEnemy(s, sp, { skillId: 'gun' });
  const afterMinis = s.enemies.filter((e) => e.kind === 'mini_rusher').length;
  assert.equal(afterMinis - beforeMinis, 3, 'splitter spawns 3 mini_rusher on death');

  // Burrower: untargetable for first 45% lane, surfaces past 45%
  const bur = spawnEnemy(s, 'burrower', { x: 180, y: 50, hp: 500 });
  assert.equal(bur.burrowed, true);
  assert.equal(isTargetableEnemy(bur), false, 'burrower untargetable in first 45% lane');
  bur.y = ARENA.fenceY * 0.46;
  updateMovement(s, 1 / 60);
  assert.equal(bur.burrowed, false, 'burrower surfaces past 45% lane');
  assert.equal(isTargetableEnemy(bur), true, 'surfaced burrower becomes targetable');
});

test('v6 boss mechanics: Abyssal freeze-heal, Harvester phys-immune, Breaker elem-immune, Flame Overlord fire+ice-immune', () => {
  const s = createRun({ stageId: 'stage_45', seed: 505 });
  prepare(s);
  s.director.done = true;

  // Boss Abyssal: freeze heals +4% Max HP
  const ab = spawnEnemy(s, 'boss_abyssal', { x: 180, y: 180, hp: 10000, isBoss: true });
  ab.hp = 6000;
  applyStatus(s, ab, { type: 'freeze', duration: 2 });
  assert.equal(ab.hp, 6080, 'v11: boss_abyssal damped freeze heal +0.8% Max HP');

  // v11 Boss Harvester: 75% Physical Armored Resistance (0.25x floor), weak to Wind & Ice (1.5x)
  const harv = spawnEnemy(s, 'boss_harvester', { x: 180, y: 180, hp: 10000, isBoss: true });
  takeEvents(s);
  damageEnemy(s, harv, 1000, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: false });
  assert.equal(harv.hp, 9750, 'v11: boss_harvester takes 0.25x physical armored floor');
  damageEnemy(s, harv, 1000, { damageType: 'ice', skillId: 'dry_ice', allowCrit: false, allowProcs: false });
  assert.equal(harv.hp, 8250, 'boss_harvester takes 1.5x ice');

  // v11 Boss Element Breaker: 75% Armored Resistance to all 5 elements (0.25x), weak to Physical (1.5x)
  const brk = spawnEnemy(s, 'boss_elem_breaker', { x: 180, y: 180, hp: 10000, isBoss: true });
  let brkHp = 10000;
  for (const el of ['fire', 'ice', 'electric', 'wind', 'energy']) {
    damageEnemy(s, brk, 1000, { damageType: el, skillId: 'thermobaric', allowCrit: false, allowProcs: false });
    brkHp -= 250;
    assert.equal(brk.hp, brkHp, `v11: boss_elem_breaker takes 0.25x ${el}`);
  }
  damageEnemy(s, brk, 1000, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: false });
  assert.equal(brk.hp, brkHp - 1500, 'boss_elem_breaker takes 1.5x physical');

  // v11 Boss Flame Overlord: 75% Fire + Ice Armored Resistance (0.25x), takes 1.0x Electric
  const flm = spawnEnemy(s, 'boss_flame_overlord', { x: 180, y: 180, hp: 10000, isBoss: true });
  damageEnemy(s, flm, 1000, { damageType: 'fire', skillId: 'thermobaric', allowCrit: false, allowProcs: false });
  assert.equal(flm.hp, 9750, 'v11: boss_flame_overlord takes 0.25x fire armored floor');
  damageEnemy(s, flm, 1000, { damageType: 'ice', skillId: 'dry_ice', allowCrit: false, allowProcs: false });
  assert.equal(flm.hp, 9375, 'v11: boss_flame_overlord takes 0.25x ice (+0.5x combo reaction bonus) on armored floor');
  const hpBeforeElec = flm.hp;
  damageEnemy(s, flm, 1000, { damageType: 'electric', skillId: 'electro_pierce', allowCrit: false, allowProcs: false });
  assert.equal(flm.hp, hpBeforeElec - 1000, 'boss_flame_overlord takes normal 1.0x electric damage');

  // v11 Boss Storm Vanguard (75% armored resist 0.25x floor), Warden (0.35x ballistic), Chaos Maker (all CC immune)
  assert.equal(resolveElementResist(ENEMIES.boss_storm_vanguard, 'electric', false, false), 0.25);
  assert.equal(resolveElementResist(ENEMIES.boss_storm_vanguard, 'energy', false, false), 0.25);
  assert.equal(ENEMIES.boss_warden.ballisticMult, 0.35);
  assert.equal(ENEMIES.boss_wasp_queen.layer, 'air');
  const chaos = spawnEnemy(s, 'boss_chaos_maker', { x: 180, y: 180, hp: 10000, isBoss: true });
  applyStatus(s, chaos, { type: 'freeze', duration: 3 });
  assert.equal(isFrozen(chaos), false, 'boss_chaos_maker is immune to hard CC');
});

// ============================================================================
// 4. FULL META PROGRESSION & STORAGE (v3 -> v4)
// ============================================================================

test('v6 meta: Commander Lv.1-150, 6-slot Gear reinforce/equip/salvage/forge', () => {
  const p = richProfile();
  assert.equal(p.commander.level, 1);
  assert.equal(GEAR_SLOTS.length, 6);

  // Reinforce capped by Commander level
  assert.equal(reinforceGearSlot(p, 'helmet').ok, true);
  assert.equal(p.gear.slotLevels.helmet, 1);
  assert.equal(reinforceGearSlot(p, 'helmet').ok, false, 'slotLevel cannot exceed commander.level');

  // Level Commander to cap 150
  addCommanderExp(p, 1e12);
  assert.equal(p.commander.level, COMMANDER_MAX_LEVEL);
  assert.equal(COMMANDER_MAX_LEVEL, 150);

  // Create, equip, lock, salvage, salvageAllLowerGear, and forge Common -> Supreme
  const highHelmet = createGearItem(p, { slot: 'helmet', tier: 5, rarity: 'rare' });
  const lowHelmet = createGearItem(p, { slot: 'helmet', tier: 1, rarity: 'common' });
  assert.equal(equipGearItem(p, highHelmet.id).ok, true);
  assert.equal(p.gear.equipped.helmet, highHelmet.id);

  // Lock protects against salvage
  assert.equal(toggleGearLock(p, lowHelmet.id).ok, true);
  assert.equal(salvageGearItem(p, lowHelmet.id).ok, false, 'locked gear cannot be salvaged');
  assert.equal(toggleGearLock(p, lowHelmet.id).ok, true);
  assert.equal(salvageGearItem(p, lowHelmet.id).ok, true);

  // Salvage all lower keeps equipped & higher-score items
  createGearItem(p, { slot: 'helmet', tier: 1, rarity: 'common' });
  const salAll = salvageAllLowerGear(p);
  assert.equal(salAll.ok, true);
  assert.ok(salAll.count >= 1);

  // Forge helmet from rare -> epic -> legendary -> mythic -> supreme
  const startRarIdx = RARITIES.indexOf('rare');
  for (let r = startRarIdx; r < RARITIES.length - 1; r += 1) {
    assert.equal(forgeGearSlot(p, 'helmet').ok, true, `forge from ${RARITIES[r]}`);
  }
  const forged = p.gear.bag.find((g) => g.id === p.gear.equipped.helmet);
  assert.equal(forged.rarity, 'supreme');
  assert.equal(forgeGearSlot(p, 'helmet').ok, false, 'supreme cannot forge further');
});

test('v6 meta: 30 Gem sockets, anti-duplicate, 5-to-1 synth, lock, wash, and Supply Crates', () => {
  assert.equal(GEM_SOCKETS_PER_SLOT, 5);
  assert.equal(TOTAL_GEM_SOCKETS, 30);

  const p = richProfile();
  // Anti-duplicate affix per slot
  const g1 = createGemItem(p, { slot: 'helmet', rarity: 'rare', affixId: 'crit_rate' });
  const g2 = createGemItem(p, { slot: 'helmet', rarity: 'epic', affixId: 'crit_rate' });
  assert.equal(equipGem(p, 'helmet', 0, g1.id).ok, true);
  const dup = equipGem(p, 'helmet', 1, g2.id);
  assert.equal(dup.ok, false, 'duplicate affix in same gear slot rejected');

  // Lock & unequip
  assert.equal(toggleGemLock(p, g1.id).ok, true);
  assert.equal(unequipGem(p, 'helmet', 0).ok, true);
  assert.equal(p.gems.sockets.helmet[0], null);

  // Wash requires Epic+ and changes affix
  const lowGem = createGemItem(p, { slot: 'helmet', rarity: 'rare', affixId: 'crit_rate' });
  assert.equal(washGem(p, lowGem.id).ok, false, 'rare gem cannot be washed');
  const epicGem = createGemItem(p, { slot: 'helmet', rarity: 'epic', affixId: 'crit_rate' });
  const oldAffix = epicGem.affixId;
  const washed = washGem(p, epicGem.id);
  assert.equal(washed.ok, true, 'epic gem washes cleanly');
  assert.notEqual(epicGem.affixId, oldAffix, 'wash changes gem affix');

  // 5-to-1 cascading synthesis (locked gems are protected from synthesis!)
  const pSyn = richProfile();
  const lockedGem = createGemItem(pSyn, { slot: 'boots', rarity: 'common', affixId: 'crit_rate' });
  toggleGemLock(pSyn, lockedGem.id);
  for (let i = 0; i < 25; i += 1) {
    createGemItem(pSyn, { slot: 'boots', rarity: 'common', affixId: 'crit_rate' });
  }
  const synSingle = synthesizeGems(pSyn, { slot: 'boots', rarity: 'common', all: false });
  assert.equal(synSingle.ok, true);
  assert.equal(synSingle.count, 1);

  const synAll = autoSynthesizeAllGems(pSyn);
  assert.equal(synAll.ok, true);
  const rareBoots = pSyn.gems.bag.filter((g) => g.slot === 'boots' && g.rarity === 'rare');
  assert.equal(rareBoots.length, 1, '25 unlocked common gems cascade 25->5->1 rare');
  assert.ok(pSyn.gems.bag.some((g) => g.id === lockedGem.id && g.locked), 'locked gem protected from synthesis');

  // Supply Crates (ordinary & radiant with pity tracking)
  const ord10 = openSupplyCrate(p, 'ordinary', 10, { currency: 'keys' });
  assert.equal(ord10.ok, true);
  assert.equal(ord10.gems.length, 10);
  const rad10 = openSupplyCrate(p, 'radiant', 10, { currency: 'diamonds' });
  assert.equal(rad10.ok, true);
  assert.equal(rad10.gems.length, 10);
});

test('v6 combat gem procs: Volley+1, Instakill, Teleport, Wall Immunity, and %HP Shred', () => {
  const p = richProfile();
  p.commander.level = 50;

  // Volley +1 armor gem
  const volGem = createGemItem(p, { slot: 'armor', rarity: 'epic', affixId: 'gun_volley' });
  assert.equal(equipGem(p, 'armor', 0, volGem.id).ok, true);
  const wallGem = createGemItem(p, { slot: 'boots', rarity: 'legendary', affixId: 'wall_immunity' });
  assert.equal(equipGem(p, 'boots', 0, wallGem.id).ok, true);
  const meta = computeMetaStats(p);
  assert.equal(meta.gunVolleyBonus, 1);
  assert.equal(meta.wallImmunityHits, 5);

  const s = createRun({ stageId: 'stage_10', profile: p, seed: 808 });
  prepare(s);
  assert.equal(getGunStats(s).volleyCount, 2, 'gun_volley armor gem grants +1 parallel bullet');
  assert.equal(s.fence.immunityHits, 5);

  // Wall Immunity blocks first hit & counterattacks attacker
  const attacker = spawnEnemy(s, 'walker', { x: 180, y: ARENA.fenceY - 12, hp: 500 });
  const wallHp0 = s.fence.hp;
  takeEvents(s);
  applyWallDamage(s, 200, attacker);
  assert.equal(s.fence.hp, wallHp0, 'wall immunity negates damage');
  assert.equal(s.fence.immunityHits, 4);
  assert.ok(attacker.hp < 500, 'wall immunity counterattacks attacker');
  assert.ok(takeEvents(s).some((ev) => ev.type === 'wall_hit' && ev.blockedByImmunity === true));

  // Instakill & Teleport & %HP procs directly verified via deterministic metaStats
  s.metaStats.instakillChance = 1.0;
  s.metaStats.instakillCapMult = 5000;
  s.metaStats.teleportChance = 0;
  const grunt = spawnEnemy(s, 'walker', { x: 180, y: 260, hp: 50000 });
  const boss = spawnEnemy(s, 'boss_corpse_ball', { x: 180, y: 260, hp: 50000, isBoss: true });
  takeEvents(s);
  damageEnemy(s, grunt, 10, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: true });
  assert.ok(grunt.hp <= 0 || grunt.dead, 'instakill executes non-boss grunt');
  assert.ok(takeEvents(s).some((ev) => ev.type === 'popup' && ev.tag === 'instakill'));

  // Boss is immune to instakill
  damageEnemy(s, boss, 10, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: true });
  assert.ok(boss.hp > 40000, 'instakill never executes boss');

  // Teleport gem teleports non-boss back to spawn (y <= 60)
  s.metaStats.instakillChance = 0;
  s.metaStats.teleportChance = 1.0;
  const runner = spawnEnemy(s, 'hyena', { x: 180, y: 400, hp: 10000 });
  takeEvents(s);
  damageEnemy(s, runner, 10, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: true });
  assert.ok(runner.y < 100, `teleport moves non-boss back to spawn (y=${runner.y})`);
  assert.ok(takeEvents(s).some((ev) => ev.type === 'popup' && ev.tag === 'teleport'));

  // Capped %HP hit_max_hp + Uncapped True %HP DoT
  s.metaStats.teleportChance = 0;
  s.metaStats.hitMaxHpPct = 0.04;
  s.metaStats.hitMaxHpCapMult = 3.0;
  const tank = spawnEnemy(s, 'heavy', { x: 180, y: 250, hp: 100000 });
  damageEnemy(s, tank, 10, { damageType: 'physical', skillId: 'gun', allowCrit: false, allowProcs: true });
  assert.ok(100000 - tank.hp > 100, 'hitMaxHpPct adds capped %HP bonus damage');

  const dotTarget = spawnEnemy(s, 'heavy', { x: 180, y: 250, hp: 10_000_000 });
  applyPercentDot(s, dotTarget, { sourceKey: 'wind_pct', damageType: 'wind', pctPerSec: 0.04, duration: 2, skillId: 'cyclone' });
  updateStatuses(s, 1.0, damageEnemy);
  assert.ok(10_000_000 - dotTarget.hp >= 350_000, 'uncapped True %HP DoT shreds high-HP target');
});

test('v6 meta: Skill Lv.1-31 (+2% Crit DMG & milestones), Bastion Lv.1-120 + 10 Wall Skills', () => {
  const p = richProfile();
  const baseMeta = computeMetaStats(p);
  const baseCritDmg = baseMeta.critDamage;

  // Upgrading any active skill grants +2% global Crit DMG per level
  assert.equal(upgradeSkill(p, 'thermobaric').ok, true);
  assert.equal(p.skills.thermobaric, 2);
  const after1 = computeMetaStats(p);
  assert.ok(Math.abs((after1.critDamage - baseCritDmg) - 0.02) < 1e-6, '+2% global Crit DMG per skill level');

  // Upgrade thermobaric all the way to Lv.31 & gun to Lv.30
  while (p.skills.thermobaric < SKILL_MAX_META_LEVEL) {
    assert.equal(upgradeSkill(p, 'thermobaric').ok, true);
  }
  assert.equal(upgradeSkill(p, 'thermobaric').ok, false, 'active skill caps at Lv.31');
  const perks = getSkillMetaPerks('thermobaric', 31);
  assert.ok(perks.superBlastUnbound === true && perks.radiusBonusPct > 0, 'Lv.31 skill unlocks all milestones (2/6/10/14/18/22/26/31)');

  while (p.skills.gun < GUN_MAX_META_LEVEL) {
    assert.equal(upgradeSkill(p, 'gun').ok, true);
  }
  assert.equal(upgradeSkill(p, 'gun').ok, false, 'gun research caps at Lv.30');

  // Bastion Lv.1 -> 120 unlocks all 10 Defense Line skills
  assert.equal(WALL_SKILLS.length, 10);
  assert.equal(WALL_SKILL_IDS.length, 10);
  assert.deepEqual(getUnlockedWallSkills(1), ['shockwave']);
  while (p.bastion.level < BASTION_MAX_LEVEL) {
    assert.equal(upgradeBastion(p).ok, true);
  }
  assert.equal(p.bastion.level, 120);
  assert.equal(upgradeBastion(p).ok, false, 'bastion caps at Lv.120');
  const unlockedAll = getUnlockedWallSkills(120);
  assert.equal(unlockedAll.length, 10);
  const metaMax = computeMetaStats(p);
  assert.ok(metaMax.wallMaxHp > 50_000, 'Lv.120 bastion raises wallMaxHp far beyond 1000 (no artificial cap)');
  assert.equal(metaMax.wallSkills.length, 10);

  // Verify Wall Skills actually fire in combat when enemies attack wall
  const s = createRun({ stageId: 'stage_10', profile: p, seed: 909 });
  prepare(s);
  s.director.done = true;
  spawnEnemy(s, 'walker', { x: 180, y: ARENA.fenceY - 10, hp: 50000 });
  s.fence.hp = Math.round(s.fence.maxHp * 0.4); // below 50% to trigger emergency_shield
  s.gun.reloadTimer = 99;
  simulate(s, 3.0);
  const wEvents = takeEvents(s);
  assert.ok(wEvents.some((ev) => ev.type === 'wall_skill'), 'Bastion Defense Line skills fire in live combat');
});

test('v6 meta: 108 Chapter Star Chests, 72 Stage Key Milestones, Patrol/Sweep, Defeat Partial Rewards, v3->v4 Migration', () => {
  const p = richProfile();
  // Mark all 360 stages 3-star cleared (canonical stage_N keys)
  p.campaign.highestCleared = TOTAL_STAGES;
  for (let st = 1; st <= TOTAL_STAGES; st += 1) {
    p.campaign.stars[`stage_${st}`] = 3;
    p.campaign.firstCleared[`stage_${st}`] = true;
  }

  // 108 Chapter Star Chests (36 chapters 0..35 x 3 milestones: 10/20/30)
  let claimedChests = 0;
  for (let ch = 0; ch < CHAPTERS.length; ch += 1) {
    for (const ms of CHAPTER_CHEST_MILESTONES) {
      const r = claimChapterStarChest(p, ch, ms);
      assert.equal(r.ok, true, `claim Ch.${ch + 1} ${ms}* chest`);
      assert.equal(claimChapterStarChest(p, ch, ms).ok, false, 'chapter chest is idempotent');
      claimedChests += 1;
    }
  }
  assert.equal(claimedChests, 108);

  // 72 Stage Key Milestones (S5, S10, ..., S360)
  let claimedKeys = 0;
  for (let st = STAGE_KEY_MILESTONE_STEP; st <= TOTAL_STAGES; st += STAGE_KEY_MILESTONE_STEP) {
    const r = claimStageKeyMilestone(p, st);
    assert.equal(r.ok, true, `claim Stage ${st} key milestone`);
    assert.equal(claimStageKeyMilestone(p, st).ok, false, 'stage key milestone is idempotent');
    claimedKeys += 1;
  }
  assert.equal(claimedKeys, 72);

  // Idle Patrol & Quick Sweep
  const now0 = 1_700_000_000_000;
  p.patrol.lastClaimMs = now0;
  const pending = getPatrolPendingRewards(p, now0 + 4 * 3600 * 1000);
  assert.ok(pending.coins > 0 && pending.hours >= 4);
  const patRes = claimIdlePatrol(p, now0 + 4 * 3600 * 1000);
  assert.equal(patRes.ok, true);
  assert.ok(patRes.rewards.coins > 0);

  const sweepDay = now0 + 5 * 3600 * 1000;
  for (let i = 0; i < MAX_SWEEPS_PER_DAY; i += 1) {
    const sw = performQuickSweep(p, sweepDay);
    assert.equal(sw.ok, true, `sweep ${i + 1}/${MAX_SWEEPS_PER_DAY}`);
  }
  assert.equal(performQuickSweep(p, sweepDay).ok, false, 'enforces daily quick sweep cap');

  // Defeat fail-safe partial rewards & idempotency
  const pDef = createProfile();
  const coinsBefore = pDef.currencies.coins;
  const runDef = createRun({ stageId: 'stage_5', profile: pDef, seed: 314, runId: 'defeat-failsafe-1' });
  prepare(runDef);
  runDef.wave.current = 12;
  runDef.wave.cleared = 11;
  runDef.kills = 64;
  runDef.phase = 'defeat';
  const s1 = settleRun(pDef, runDef);
  assert.equal(s1.result, 'defeat');
  assert.ok(s1.coins > 0 && pDef.currencies.coins > coinsBefore, 'defeat grants partial coins');
  assert.ok(s1.exp > 0, 'defeat grants partial commander EXP');
  const coinsAfterFirst = pDef.currencies.coins;
  const s2 = settleRun(pDef, runDef);
  assert.equal(s2.runId, s1.runId, 'settleRun returns existing ledger entry on duplicate call');
  assert.equal(pDef.currencies.coins, coinsAfterFirst, 'settleRun is strictly idempotent');

  // Starter Pack claim is calibrated & one-time
  const pStart = createProfile();
  assert.equal(claimStarterPack(pStart).ok, true);
  assert.equal(claimStarterPack(pStart).ok, false);
  assert.equal(pStart.starterClaimed, true);

  // v3 -> v4 storage migration + full save/export/import + atomic rollback
  const legacyV3 = {
    version: 3,
    currency: 1250,
    language: 'zh',
    muted: true,
    speed: 2,
    hintDismissed: true,
    expeditions: {
      stage_1: { clears: 2, stars: 3 },
      stage_5: { clears: 1, stars: 2 },
      stage_12: { clears: 1, stars: 1 },
    },
    settledRuns: ['old-run-1'],
    settings: { language: 'zh', sound: false, reducedMotion: true, difficulty: 'normal', expedition: 'stage_12' },
  };
  const migrated = migrateProfile(legacyV3);
  assert.equal(migrated.version, CONTRACT_VERSION);
  assert.equal(CONTRACT_VERSION, 4);
  assert.equal(migrated.currencies.coins, 1250);
  assert.equal(migrated.campaign.highestCleared, 12);
  assert.equal(migrated.campaign.stars.stage_1, 3);
  assert.equal(migrated.campaign.stars.stage_5, 2);
  assert.equal(migrated.language, 'zh');
  assert.equal(migrated.muted, true);
  assert.equal(migrated.speed, 2);
  assert.equal(validateProfile(migrated).ok, true);

  const mem = createMemoryStorage();
  assert.equal(saveProfile(migrated, mem).ok, true);
  const liveRun = createRun({ stageId: 'stage_12', profile: migrated, seed: 42, runId: 'live-v4-rt' });
  prepare(liveRun);
  simulate(liveRun, 5.0);
  const exportedRun = exportRun(liveRun);
  assert.equal(validateRun(exportedRun).ok, true);
  assert.equal(saveRun(exportedRun, mem).ok, true);

  const blob = exportSave(migrated, exportedRun);
  const mem2 = createMemoryStorage();
  assert.equal(importSave(blob, mem2).ok, true);
  assert.equal(loadProfile(mem2).campaign.highestCleared, 12);
  assert.equal(loadRun(mem2).stageNumber, 12);

  // Corrupt import rolls back atomically leaving existing save untouched
  const bad = importSave('{"format":"fencefall-save","version":999,"profile":{}}', mem2);
  assert.equal(bad.ok, false);
  assert.equal(loadProfile(mem2).campaign.highestCleared, 12);
});
