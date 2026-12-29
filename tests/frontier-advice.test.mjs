import test from 'node:test';
import assert from 'node:assert/strict';
import { DOCTRINES } from '../src/data/doctrines.js';
import { getStagePhases, getStageSpec, recAtk, recPower, TOTAL_STAGES, walkerHp } from '../src/data/expeditions.js';
import { SKILLS } from '../src/data/skills.js';

test('all post-tutorial stages offer legal, localized loadout suggestions on demand', () => {
  assert.equal(getStageSpec(1).advice, null);
  for (let n = 2; n <= TOTAL_STAGES; ++n) {
    const s = getStageSpec(n);
    const a = s.advice;
    assert.ok(a && Object.isFrozen(a), 'S' + n);
    assert.ok(DOCTRINES[a.doctrine]);
    assert.equal(new Set(a.skills).size, 3);
    assert.ok(a.skills.every(key => SKILLS[key]));
    if (n <= 20) assert.ok(a.skills.every(key => SKILLS[key].unlockCommanderLv === 1));
    if (n > 200) assert.equal(a, s.frontier);
    for (const key of ['zh', 'en']) {
      assert.ok(a.hint[key].length > 0 && a.hint[key].length < 50);
      assert.ok(s.focus[key].length && s.summary[key].length);
    }
  }
});

test('briefings distinguish troop mechanics from boss counters even in a different chapter', () => {
  const breaker = getStageSpec(66);
  assert.equal(breaker.advice.doctrine, 'breach');
  assert.ok(breaker.advice.skills.includes('gun') && breaker.advice.skills.includes('dry_ice'));
  assert.match(breaker.summary.zh, /干冰.*物理/);
  for (const n of [57, 74]) {
    const stage = getStageSpec(n);
    assert.ok(stage.enemies.includes('berserker'));
    assert.ok(stage.advice.skills.includes('dry_ice'));
    assert.match(stage.advice.hint.zh, /物理/);
  }
  const cliff = getStageSpec(237);
  assert.match(cliff.summary.en, /spotter/);
  assert.doesNotMatch(cliff.summary.en, /surge|tide/);
  assert.match(getStageSpec(230).summary.en, /physical/);
  assert.match(getStageSpec(250).summary.zh, /电磁/);
});

test('display power follows late gear and skill progression without changing attack baselines', () => {
  assert.equal(recPower(1), 120);
  assert.equal(recAtk(1), 66);
  assert.equal(walkerHp(1), 45);
  assert.equal(recAtk(200), 13508);
  for (let n = 2; n <= TOTAL_STAGES; ++n) {
    assert.ok(recPower(n) > recPower(n - 1));
    assert.equal(recPower(n), getStageSpec(n).recPower);
  }
  assert.ok(recPower(66) >= 10000 && recPower(66) <= 14000);
  assert.ok(recPower(200) >= 140000 && recPower(200) <= 170000);
  assert.ok(recPower(260) >= 190000 && recPower(260) <= 225000);
  assert.ok(recPower(300) > recPower(260) && recPower(300) < 260000);
});


test('the old finale signals a clear lane before the frost beasts block piercing fire', () => {
  const spec = getStageSpec(200);
  assert.equal(spec.advice.doctrine, 'arc');
  assert.ok(spec.advice.skills.includes('thermobaric'));
  const phases = getStagePhases(200);
  assert.equal(phases.at(-1).groups[0].kind, 'boss_chaos_maker');
  for (let i = 4; i <= 7; i++) {
    const groups = phases[i].groups.filter(g => !g.isElite);
    const flock = groups.find(g => g.kind === 'wasp');
    const herd = groups.find(g => g.kind === 'frostbeast');
    assert.ok(flock.delay < herd.delay && Math.abs(herd.laneX - flock.laneX) < 30);
    assert.ok(flock.count > 0 && herd.count > 0);
  }
});
