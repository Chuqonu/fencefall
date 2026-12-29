import test from 'node:test';
import assert from 'node:assert/strict';
import {CHAPTERS, TOTAL_STAGES, WAVES_PER_STAGE, getStagePhases, getStageSpec} from '../src/data/expeditions.js';

test('all 36 chapters, 360 stages, and 20-wave milestone schedules have clean bilingual names and zero 篱', () => {
  assert.equal(CHAPTERS.length, 36);
  for (const ch of CHAPTERS) {
    assert.ok(ch.name.en.length > 0 && ch.name.zh.length > 0, `chapter ${ch.id}`);
    assert.equal(ch.name.zh.includes('篱'), false, ch.name.zh);
  }

  for (let s = 1; s <= TOTAL_STAGES; s += 1) {
    const spec = getStageSpec(s);
    assert.ok(spec.name.en.includes(`Stage ${s}`), `stage ${s} en`);
    assert.ok(spec.name.zh.includes(`第 ${s} 关`), `stage ${s} zh`);
    assert.equal(spec.name.zh.includes('篱'), false, spec.name.zh);
    assert.equal(spec.summary.zh.includes('篱'), false, `stage ${s} summary`);
  }

  // Verify wave naming conventions across iconic milestone stages (incl. Dual Elites and Bosses)
  for (const s of [1, 5, 10, 20, 35, 45, 51, 100, 101, 174, 200, 201, 260, 261, 270, 280, 290, 300, 301, 310, 320, 330, 340, 350, 360]) {
    const phases = getStagePhases(s);
    assert.equal(phases.length, WAVES_PER_STAGE, `stage ${s} wave count`);
    assert.match(phases[4].name.zh, /精英/);
    if (s >= 51) assert.match(phases[9].name.zh, /双精英/);
    if (s >= 101) assert.match(phases[14].name.zh, /双精英/);
    const spec = getStageSpec(s);
    if (spec.boss) {
      assert.match(phases[19].name.zh, /首领/);
    } else {
      assert.match(phases[19].name.zh, /终局总攻/);
    }
    for (const wave of phases) {
      assert.ok(wave.name.en.length > 0 && wave.name.zh.length > 0, wave.id);
      assert.equal(wave.name.zh.includes('篱'), false, wave.id);
    }
  }
});
