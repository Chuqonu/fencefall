import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfile, startRun, triggerOverdrive, exportRun, prepare, step } from '../src/engine.js';
import { configureDoctrine, getDoctrineProgress, getDoctrineView, DOCTRINE_IDS, DOCTRINES } from '../src/systems/doctrines.js';
import { applyWallDamage, damageEnemy } from '../src/systems/combat.js';
import { spawnEnemy } from '../src/systems/movement.js';
import { getGunStats } from '../src/systems/hero.js';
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
