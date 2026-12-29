import test from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_STAGES, STAGES_PER_CHAPTER, ARENA } from '../src/shared.js';
import { createProfile, startRun, triggerOverdrive, exportRun, prepare, step } from '../src/engine.js';
import { configureDoctrine, getDoctrineDraftHint, getDoctrineGoal, getDoctrineProgress, getDoctrineView, DOCTRINE_IDS, DOCTRINES } from '../src/systems/doctrines.js';
import { applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { getGunStats } from '../src/systems/hero.js';
import { getCard } from '../src/data/skills.js';
import { generateDraft, rerollDraft } from '../src/systems/drafts.js';
import { validateRun } from '../src/storage.js';

function ready(id, picks = [0, 0, 0, 0], highestCleared = 240) {
  const profile = createProfile('zh');
  profile.campaign.highestCleared = highestCleared;
  const config = configureDoctrine(profile, { id, picks });
  assert.equal(config.ok, true, config.reason);
  return startRun({ seed: 11, stage: 1, profile });
}

function makeEnemy(s, overrides = {}) {
  return spawnEnemy(s, 'walker', { x: 180, y: 180, hp: 1e7, exactStats: true, ...overrides });
}

function hit(s, enemy, skillId = 'gun', damageType = 'physical') {
  return damageEnemy(s, enemy, 2, { usePipeline: true, damageType, skillId, noCrit: true, noReactions: true });
}

function overdrive(s) {
  s.overdrive.charge = 100;
  const out = triggerOverdrive(s);
  assert.equal(out.ok, true, out.reason);
}

test('fresh profile has no hidden power, first debrief enables free switching and preserves each page and choice', () => {
  const p = createProfile('zh');
  const fresh = structuredClone(p);
  assert.equal(getDoctrineView(p, 1).unlocked, false);
  assert.equal(configureDoctrine(p, { id: 'guard' }).ok, false);
  assert.deepEqual(p, fresh);
  p.campaign.highestCleared = 25;
  const picks = [1, 1, 0, 0];
  assert.equal(configureDoctrine(p, { id: 'breach', picks, page: 1 }).ok, true);
  picks[0] = 0;
  const run = startRun({ profile: p, stage: 25 });
  assert.equal(p.gems.activePageIndex, 1);
  assert.deepEqual(run.metaStats.doctrine.picks, [1, 1, -1, -1]);
  const prev = structuredClone(p);
  for (const bad of [
    { id: 'guard', picks: [0, 1, 1, 0] }, { id: 'arc', picks: [0, 0, 0] },
    { id: 'guard', page: 3 }, { id: 'toString' }, { id: null, picks: [] },
    { id: 'breach', page: '0' }, { id: 'arc', picks: [NaN, 0, 0, 0] },
  ]) {
    assert.equal(configureDoctrine(p, bad).ok, false);
    assert.deepEqual(p, prev);
  }
  assert.ok(configureDoctrine(p, { id: 'guard', page: 2 }).ok);
  assert.equal(p.gems.activePageIndex, 2);
  assert.equal(run.metaStats.doctrine.id, 'breach');
  assert.ok(configureDoctrine(p, { id: 'breach' }).ok);
  assert.equal(p.gems.activePageIndex, 1);
  assert.deepEqual(p.doctrines.routes.breach.picks, [1, 1, 0, 0]);
  assert.ok(configureDoctrine(p, { id: null }).ok);
  assert.equal(startRun({ profile: p }).metaStats.doctrine, null);
  assert.deepEqual(p.currencies, fresh.currencies);
});

test('each tactic offers an eligible first card, with three different choices and an unconstrained reroll', () => {
  for (const id of DOCTRINE_IDS) {
    const s = ready(id);
    const options = generateDraft(s);
    assert.ok(DOCTRINES[id].firstCards.includes(options[0].id));
    assert.equal(new Set(options.map((o) => o.id)).size, 3);
    s.phase = 'draft';
    s.draft = { options, queuedPicks: 0 };
    assert.ok(rerollDraft(s).ok);
    assert.notDeepEqual(s.draft.options.map((o) => o.id).sort(), options.map((o) => o.id).sort());
  }
});

test('Breach changes piercing, shield damage, ammo, crowd control, far/near damage and manual aim', () => {
  const s = ready('breach');
  const b = ready('breach', [1, 1, 1, 1]);
  const m = ready('breach', [0, 0, 0, 0], 1);
  assert.equal(getGunStats(s).pierce, getGunStats(b).pierce + 1);
  assert.equal(getGunStats(b).volleyCount, getGunStats(s).volleyCount + 1);
  const e = makeEnemy(s, { hitShield: 3 });
  assert.equal(hit(s, e), 0);
  assert.equal(e.hitShield, 1);
  assert.equal(hit(s, e), 0);
  assert.equal(e.hitShield, 0);
  const f = makeEnemy(b);
  const baseline = makeEnemy(m);
  const far = hit(m, baseline);
  s.gun.mag = 5;
  for (let j = 0; j < 150; ++j) assert.ok(Math.abs(hit(s, e) - far * 1.3) < 1e-6);
  assert.equal(getDoctrineProgress(s).current, 1);
  assert.equal(s.gun.mag, 5);
  for (let j = 0; j < 6; ++j) {
    s.time = b.time = j * 0.2;
    hit(s, e);
    hit(b, f);
  }
  assert.equal(f.y, 156);
  assert.equal(s.gun.mag, 6);
  f.y = baseline.y = 450;
  assert.ok(Math.abs(hit(b, f) - hit(m, baseline) * 1.45) < 1e-6);
  s.manualAim.active = true;
  hit(s, e);
  assert.equal(e.statuses.vulnerable.power, 0.18);
  e.isElite = true;
  overdrive(s);
  hit(s, e);
  assert.equal(e.statuses.slow.power, 0.7);
  f.layer = 'air';
  overdrive(b);
  assert.ok(f.statuses.stun.remaining > 1);
});

test('Cascade only triggers on elemental alternation, rate limits multi-hits and respects both window choices', () => {
  const a = ready('arc');
  const b = ready('arc', [1, 1, 1, 1]);
  const e = makeEnemy(a), f = makeEnemy(b);
  for (const [s, target] of [[a, e], [b, f]]) {
    s.learnedSkills = ['dry_ice', 'electro_pierce'];
    s.skillCooldowns = { dry_ice: 2, electro_pierce: 5 };
    hit(s, target, 'dry_ice', 'ice');
    hit(s, target);
    hit(s, target, 'dry_ice', 'ice');
    assert.equal(getDoctrineProgress(s).current, 0);
    hit(s, target, 'electro_pierce', 'electric');
    hit(s, target, 'dry_ice', 'ice');
    assert.equal(getDoctrineProgress(s).current, 1);
    s.time += 4;
    hit(s, target, 'electro_pierce', 'electric');
  }
  assert.equal(getDoctrineProgress(a).current, 2);
  assert.equal(getDoctrineProgress(b).current, 1);
  assert.equal(a.overdrive.charge, 8);
  assert.equal(b.overdrive.charge, 0);
  assert.equal(e.statuses.slow.power, 0.7);
  assert.ok(f.statuses.burn.dps > 0);
  assert.equal(b.skillCooldowns.electro_pierce, 4.3);
  assert.equal(b.skillCooldowns.dry_ice, 2);
  overdrive(a);
  overdrive(b);
  assert.equal(e.statuses.vulnerable.power, 0.18);
  assert.deepEqual(b.skillCooldowns, { dry_ice: 0, electro_pierce: 0 });
});

test('Bulwark blocks real wall hits, preserves or expires reserves and never bypasses unblockable damage', () => {
  const a = ready('guard');
  const b = ready('guard', [1, 1, 1, 1]);
  const e = makeEnemy(a, { y: 280 });
  const f = makeEnemy(b, { y: 280 });
  a.fence.hp = b.fence.hp = 100;
  overdrive(a);
  overdrive(b);
  assert.equal(a.fence.hp, 100 + Math.round(a.fence.maxHp * 0.06));
  assert.equal(f.y, 228);
  assert.equal(getDoctrineProgress(a).shield, 2);
  assert.equal(getDoctrineProgress(b).shield, 4);
  assert.ok(applyWallDamage(a, 50, e, { ignoreShield: true, ignoreImmunity: true }) > 0);
  assert.equal(getDoctrineProgress(a).shield, 2);
  b.gun.mag = 0;
  b.gun.reloadTimer = 0.6;
  assert.equal(applyWallDamage(b, 50, f), 0);
  assert.equal(b.gun.mag, Math.ceil(b.gun.maxMag / 2));
  assert.equal(b.gun.reloadTimer, 0);
  a.overdrive.activeTimer = b.overdrive.activeTimer = 0;
  assert.equal(getDoctrineProgress(b).shield, 0);
  assert.equal(applyWallDamage(a, 20, e), 0);
  assert.equal(applyWallDamage(a, 20, e), 0);
  assert.ok(applyWallDamage(a, 20, e) > 0);
  b.learnedSkills = ['dry_ice', 'electro_pierce'];
  b.skillCooldowns = { dry_ice: 2, electro_pierce: 5 };
  for (let j = 0; j < 5; ++j) {
    a.time = b.time = j * 0.2;
    hit(a, e);
    hit(b, f);
  }
  assert.equal(e.statuses.vulnerable.power, 0.2);
  assert.equal(e.statuses.slow.power, 0.65);
  assert.equal(b.skillCooldowns.dry_ice, 1.5);
  assert.equal(b.skillCooldowns.electro_pierce, 5);
});

test('saving an active doctrine preserves progress, cooldowns and shield charges without modifying the live run', () => {
  for (const id of DOCTRINE_IDS) {
    const s = ready(id);
    const e = makeEnemy(s);
    overdrive(s);
    hit(s, e, 'dry_ice', 'ice');
    hit(s, e, 'electro_pierce', 'electric');
    hit(s, e);
    const copy = exportRun(s);
    const out = validateRun(copy);
    assert.ok(out.ok, out.reason);
    const loaded = prepare(out.value);
    assert.equal(loaded.paused, true);
    assert.deepEqual(loaded.metaStats.doctrine, s.metaStats.doctrine);
    assert.deepEqual(getDoctrineProgress(loaded), getDoctrineProgress(s));
    assert.deepEqual(loaded.systems.doctrine, s.systems.doctrine);
    assert.equal(s.paused, false);
    loaded.paused = false;
    step(s); step(loaded);
    assert.deepEqual(loaded.systems.doctrine, s.systems.doctrine);
    copy.metaStats.doctrine.picks[0] = 99;
    assert.equal(validateRun(copy).ok, false);
    const invalid = exportRun(s);
    invalid.systems.doctrine.shield = 1e9;
    assert.equal(validateRun(invalid).ok, false);
  }
});

test('advanced goals count distinct upgrades, real elemental damage and separate elite waves, not duplicate taps', () => {
  const [breach, arc, guard] = DOCTRINE_IDS.map((id) => ready(id));
  for (const s of [breach, arc, guard]) s.stageNumber = 21;
  breach.upgrades = { gun_burst: 3, gun_volley: 2, learn_thermobaric: 1 };
  assert.equal(getDoctrineProgress(breach).current, 2);
  breach.upgrades.gun_pierce = 1;
  assert.ok(getDoctrineProgress(breach).met);
  const e = makeEnemy(arc);
  hit(arc, e);
  hit(arc, e, 'thermobaric', 'fire');
  hit(arc, e, 'thermobaric', 'fire');
  hit(arc, e, 'dry_ice', 'ice');
  assert.equal(getDoctrineProgress(arc).current, 2);
  hit(arc, e, 'electro_pierce', 'electric');
  assert.ok(getDoctrineProgress(arc).met);
  for (const wave of [1, 5, 5]) {
    guard.wave.current = wave;
    guard.overdrive.activeTimer = 0;
    overdrive(guard);
  }
  assert.equal(getDoctrineProgress(guard).current, 1);
  guard.wave.current = 10;
  guard.overdrive.activeTimer = 0;
  overdrive(guard);
  assert.ok(getDoctrineProgress(guard).met);
});

test('Overdrive objectives ignore ordinary shots, early activations and inactive switches', () => {
  const [breach, arc, guard] = DOCTRINE_IDS.map((id) => ready(id));
  for (const s of [breach, arc, guard]) s.stageNumber = 51;
  const e = makeEnemy(arc), f = makeEnemy(breach);
  hit(arc, e, 'thermobaric', 'fire');
  hit(arc, e, 'dry_ice', 'ice');
  hit(breach, f);
  overdrive(guard);
  for (const s of [breach, arc, guard]) assert.equal(getDoctrineProgress(s).current, 0);
  overdrive(breach);
  overdrive(arc);
  for (let i = 1; i <= 20; i++) {
    breach.time = i * 0.2;
    hit(breach, f);
    if (i <= 4) {
      arc.time = i * 0.6;
      hit(arc, e, i % 2 ? 'thermobaric' : 'dry_ice', i % 2 ? 'fire' : 'ice');
    }
  }
  for (const wave of [15, 19]) {
    guard.wave.current = wave;
    guard.overdrive.activeTimer = 0;
    overdrive(guard);
  }
  for (const s of [breach, arc, guard]) {
    const goal = getDoctrineProgress(s);
    assert.ok(goal.met);
    assert.ok(goal.shortGoal.en.length <= 12 && goal.shortGoal.zh.length <= 5);
  }
});

test('all route objectives have readable short labels and every new chapter mixes control, loadout and timing', () => {
  for (const id of DOCTRINE_IDS) {
    const chapters = Array.from({ length: (TOTAL_STAGES - 200) / STAGES_PER_CHAPTER }, () => new Set());
    for (let stage = 1; stage <= TOTAL_STAGES; ++stage) {
      const goal = getDoctrineGoal(id, stage);
      assert.ok(goal.target > 0 && Number.isInteger(goal.target));
      assert.ok(goal.shortGoal.en.length <= 12 && goal.shortGoal.zh.length <= 5);
      assert.ok(goal.goal.zh.length && goal.goal.en.length);
      if (stage > 200) chapters[Math.floor((stage - 201) / 10)].add(goal.key);
    }
    assert.ok(chapters.every((c) => c.size === 3));
  }
});

test('a focus medal works by manual aim or the accessible Specials switch, counting one volley per window', () => {
  const s = ready('breach');
  const e = makeEnemy(s);
  s.stageNumber = 201;
  hit(s, e);
  assert.equal(getDoctrineProgress(s).current, 0);
  for (let i = 1; i <= 12; ++i) {
    s.time = i * 0.2;
    s.manualAim.active = i <= 6;
    s.hero.targeting = i <= 6 ? 'foremost' : 'priority';
    hit(s, e);
    hit(s, e);
    assert.equal(getDoctrineProgress(s).current, i);
  }
  assert.equal(getDoctrineDraftHint(s), null);
  s.systems.doctrine.focusHits = 1e11;
  assert.equal(validateRun(exportRun(s)).ok, false);
});

test('single-Overdrive element medals keep best progress across activations, including reload', () => {
  const s = ready('arc');
  s.stageNumber = 201;
  s.stageId = s.expedition = 'stage_201';
  s.stageNum = 201;
  const e = makeEnemy(s);
  overdrive(s);
  hit(s, e, 'thermobaric', 'fire');
  hit(s, e, 'electro_pierce', 'electric');
  assert.equal(getDoctrineProgress(s).current, 2);
  s.overdrive.activeTimer = 0;
  overdrive(s);
  hit(s, e, 'dry_ice', 'ice');
  assert.equal(getDoctrineProgress(s).current, 2);
  const checkpoint = validateRun(exportRun(s));
  assert.ok(checkpoint.ok, checkpoint.reason);
  const copy = prepare(checkpoint.value);
  hit(copy, copy.enemies[0], 'electro_pierce', 'electric');
  hit(copy, copy.enemies[0], 'thermobaric', 'fire');
  assert.ok(getDoctrineProgress(copy).met);
  assert.equal(getDoctrineProgress(s).current, 2);
});

test('advanced draft hints suggest only distinct new gun upgrades, missing elemental sources and defense skills', () => {
  const [gun, arc, wall] = DOCTRINE_IDS.map((id) => ready(id));
  for (const s of [gun, arc, wall]) s.stageNumber = 202;
  gun.upgrades = { gun_volley: 1 };
  assert.equal(getDoctrineDraftHint(gun).remaining, 5);
  assert.equal(getDoctrineDraftHint(gun, getCard('gun_volley')).relevant, false);
  assert.equal(getDoctrineDraftHint(gun, getCard('gun_dmg_amp')).tag.zh, '新主炮改装');
  arc.learnedSkills = ['thermobaric', 'armored_car'];
  assert.equal(getDoctrineDraftHint(arc, getCard('learn_fuel_bomb')).relevant, false);
  assert.equal(getDoctrineDraftHint(arc, getCard('gun_cryo_bullet')).tag.zh, '补冰系');
  arc.upgrades = { gun_cryo_bullet: 1 };
  assert.equal(getDoctrineDraftHint(arc, getCard('learn_dry_ice')).relevant, false);
  assert.equal(getDoctrineDraftHint(arc, getCard('learn_drone')).relevant, false);
  assert.equal(getDoctrineDraftHint(wall, getCard('learn_armored_car')).tag.en, 'Defender');
  wall.learnedSkills = ['armored_car', 'thermobaric'];
  assert.equal(getDoctrineDraftHint(wall).remaining, 1);
  wall.learnedSkills.push('drone');
  assert.equal(getDoctrineDraftHint(wall), null);
  arc.endless = true;
  assert.equal(getDoctrineDraftHint(arc), null);
  gun.profileSnapshot.doctrines.routes.breach.stages.push(202);
  assert.equal(getDoctrineDraftHint(gun), null);
});

test('elite-wave milestones ignore duplicate activations, late arrivals and non-boosted impacts', () => {
  const [gun, arc, wall] = DOCTRINE_IDS.map((id) => ready(id));
  const e = makeEnemy(gun), f = makeEnemy(arc);
  for (const s of [gun, arc, wall]) s.stageNumber = 203;
  for (const wave of [4, 5, 5, 10, 15, 20]) {
    for (const s of [gun, arc, wall]) {
      s.wave.current = wave;
      s.time += 2;
      s.overdrive.activeTimer = 0;
    }
    hit(gun, e);
    hit(arc, f, 'thermobaric', 'fire');
    for (const s of [gun, arc, wall]) overdrive(s);
    gun.time += 0.3;
    arc.time += 0.6;
    hit(gun, e);
    hit(arc, f, 'electro_pierce', 'electric');
    for (const s of [gun, arc, wall]) assert.equal(getDoctrineProgress(s).current, Math.floor(wave / 5));
  }
  wall.stageNumber = 201;
  assert.ok(getDoctrineProgress(wall).met);
  const guard = ready('guard');
  guard.stageNumber = 201;
  for (const [wave, time] of [[5, 3.01], [10, 3], [10, 2], [14, 0]]) {
    guard.wave.current = wave;
    guard.wave.time = time;
    guard.overdrive.activeTimer = 0;
    overdrive(guard);
  }
  assert.equal(getDoctrineProgress(guard).current, 1);
});

test('early gun goals account for veteran one-shot clears and mark the extra shots that help', () => {
  const s = ready('breach');
  for (const [stage, target] of [[1, 18], [10, 18], [11, 24], [20, 24], [22, 32], [50, 32], [52, 60]]) {
    s.stageNumber = stage;
    const hint = getDoctrineDraftHint(s, getCard('gun_burst'));
    assert.equal(hint.target, target);
    assert.equal(hint.relevant, true);
    assert.ok(hint.goal.zh.includes(String(target)) && hint.goal.en.includes(String(target)));
  }
  assert.equal(getDoctrineGoal('breach', 21).key, 'mods');
});

test('Decoy helps inside the near third at full HP and remains useful at long range when the wall is critical', () => {
  const s = ready('guard');
  const near = makeEnemy(s, { y: ARENA.fenceY * 2 / 3 + 1 });
  const far = makeEnemy(s, { y: 120 });
  hit(s, near);
  hit(s, far);
  assert.equal(near.statuses.vulnerable.power, 0.2);
  assert.ok(!far.statuses.vulnerable);
  s.fence.hp = Math.floor(s.fence.maxHp / 3);
  hit(s, far);
  assert.equal(far.statuses.vulnerable.power, 0.2);
  const locked = ready('guard', [0, 0, 0, 0], 200);
  const early = makeEnemy(locked, { y: ARENA.fenceY - 40 });
  hit(locked, early);
  assert.ok(!early.statuses.vulnerable);
});

test('Depot supplies just once per elite wave, including after reload, and never from a straggler or a skill hit', () => {
  const s = ready('guard', [0, 0, 0, 1]);
  s.wave.current = 5;
  const e = makeEnemy(s);
  e.waveNum = 5;
  s.gun.mag = 0;
  s.gun.reloadTimer = 1;
  hit(s, e);
  assert.equal(s.gun.mag, 0);
  e.isElite = true;
  hit(s, e, 'dry_ice', 'ice');
  assert.equal(s.gun.mag, 0);
  hit(s, e);
  assert.equal(s.gun.mag, Math.ceil(s.gun.maxMag / 2));
  assert.equal(s.gun.reloadTimer, 0);
  s.gun.mag = 0;
  for (let i = 0; i < 20; i++) hit(s, e);
  assert.equal(s.gun.mag, 0);
  const raw = exportRun(s);
  const checked = validateRun(raw);
  assert.ok(checked.ok, checked.reason);
  const resumed = checked.value;
  const retained = resumed.enemies.find((enemy) => enemy.id === e.id);
  hit(resumed, retained);
  assert.equal(resumed.gun.mag, 0);
  resumed.wave.current = 10;
  hit(resumed, retained);
  assert.equal(resumed.gun.mag, 0);
  retained.waveNum = 10;
  hit(resumed, retained);
  assert.equal(resumed.gun.mag, Math.ceil(resumed.gun.maxMag / 2));
  resumed.wave.current = 25;
  retained.waveNum = 25;
  resumed.gun.mag = resumed.gun.maxMag - 1;
  hit(resumed, retained);
  assert.equal(resumed.gun.mag, resumed.gun.maxMag);
  for (const wave of [0, 1, -1, 4, 10, 1.5, 1e10, true]) {
    raw.systems.doctrine.supplyWave = wave;
    assert.ok(!validateRun(raw).ok);
  }
});
