import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAPTERS, TOTAL_STAGES, chapterStarsEarned, getRecordedStars, stageClearRecord, totalStarsEarned,
} from '../src/data/expeditions.js';

test('a progress high-water mark preserves clears but never creates unearned stars', () => {
  const p = { campaign: { highestCleared: 200, firstCleared: { stage_2: true }, stars: {} } };
  assert.deepEqual(stageClearRecord(p, 1), { clears: 1, stars: 0, bestTime: null });
  assert.equal(stageClearRecord(p, 2).stars, 0);
  assert.equal(getRecordedStars(p, 200), 0);
  assert.equal(totalStarsEarned(p), 0);
  assert.equal(chapterStarsEarned(p, 1), 0);
});

test('canonical and legacy star aliases use the best legitimate score exactly once at all boundaries', () => {
  const stars = Object.create({ stage_5: 3 });
  const p = { campaign: { highestCleared: TOTAL_STAGES, stars } };
  Object.assign(stars, { stage_1: 1, 1: 3, stage_2: 2, 2: 1, stage_3: 0, 3: 1, invalid: 3,
    ['stage_' + (TOTAL_STAGES + 1)]: 3, stage_0: 3, 0: 2 });
  assert.equal(getRecordedStars(p, 1), 3);
  assert.equal(stageClearRecord(p, 'stage_2').stars, 2);
  assert.equal(getRecordedStars(p, 'stage_3'), 1);
  assert.equal(totalStarsEarned(p), 6);
  assert.equal(chapterStarsEarned(p, 1), 6);
  assert.equal(chapterStarsEarned(p, -3), 0);
  for (let n = 1; n <= TOTAL_STAGES; ++n) {
    stars[n] = n % 2 ? 3 : 1;
    stars['stage_' + n] = n % 2 ? 0 : 3;
  }
  assert.equal(totalStarsEarned(p), TOTAL_STAGES * 3);
  for (const chapter of CHAPTERS) assert.equal(chapterStarsEarned(p, chapter.id), 30);
});

test('legacy expeditions preserve real scores and malformed values neither clamp up nor override good scores', () => {
  const p = { expeditions: { stage_1: { clears: 4, bestTime: 32 }, stage_2: { clears: 2, stars: 3 } } };
  assert.deepEqual(stageClearRecord(p, 1), { clears: 4, stars: 0, bestTime: 32 });
  assert.equal(totalStarsEarned(p), 3);
  for (const invalid of ['2', 'stage_-1', 2.4, null, true, {}, [], NaN, TOTAL_STAGES + 1]) {
    assert.equal(getRecordedStars(p, invalid), 0);
  }
  for (const value of [0, -1, 1.5, 4, 1e8, NaN, Infinity, '3', true, {}, []]) {
    const profile = { campaign: { stars: { 1: value, stage_1: value, stage_2: 2, 2: value } } };
    assert.equal(getRecordedStars(profile, 1), 0);
    assert.equal(totalStarsEarned(profile), 2);
    assert.equal(getRecordedStars(profile, 2), 2);
  }
});
