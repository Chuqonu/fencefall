// The results sentence says what happened and what was paid.
// It never prints a raw outcome or reason code.
import test from 'node:test';
import assert from 'node:assert/strict';
import {resultLabel, resultStory, defeatAdvice} from '../src/i18n.js';

const CODES = ['abandon', 'victory', 'defeat', 'invalid_json', 'heroProtected', 'bad-phase'];

test('victory and defeat describe the outcome and amount in both languages', () => {
  const zhWin = resultStory('zh', 'victory', 1280);
  const enWin = resultStory('en', 'victory', 1280);
  const zhLoss = resultStory('zh', 'defeat', 40);
  const enLoss = resultStory('en', 'defeat', 40);

  assert.match(zhWin, /20 波尸潮已全部歼灭/);
  assert.match(zhWin, /获得/);
  assert.match(zhWin, /1,280|1280/);
  assert.match(enWin, /All 20 waves cleared/i);
  assert.match(enWin, /Earned/);
  assert.match(enWin, /1,280|1280/);

  assert.match(zhLoss, /金币|材料|强化/);
  assert.match(zhLoss, /获得/);
  assert.match(zhLoss, /40/);
  assert.match(enLoss, /Every wave survived/i);
  assert.match(enLoss, /Earned/);
  assert.match(enLoss, /40/);

  assert.equal(resultLabel('zh', 'victory'), '防线守卫成功！');
  assert.equal(resultLabel('en', 'victory'), 'Victory!');
  assert.match(resultLabel('zh', 'defeat'), /防线失守/);
  assert.match(resultLabel('en', 'defeat'), /Wall Breached/i);

  for (const story of [zhWin, enWin, zhLoss, enLoss]) {
    for (const code of CODES) assert.equal(story.includes(code), false, story);
  }
});

test('an abandon says the player retreated and what was paid, including an instant retreat', () => {
  const zh = resultStory('zh', 'abandon', 0);
  const en = resultStory('en', 'abandon', 0);
  const paid = resultStory('en', 'abandon', 36);

  assert.match(zh, /撤离|撤退/);
  assert.match(zh, /无奖励/);
  assert.match(zh, /获得/);
  assert.match(en, /ended early/i);
  assert.match(en, /Instant retreat grants no loot/i);
  assert.match(en, /Earned/);
  assert.match(paid, /Earned/);
  assert.match(paid, /36/);
  assert.equal(paid.includes('Instant retreat grants no loot'), false);

  assert.match(resultLabel('zh', 'abandon'), /撤离/);
  assert.match(resultLabel('en', 'abandon'), /Retreated/i);
  for (const story of [zh, en, paid]) {
    for (const code of CODES) assert.equal(story.includes(code), false, story);
  }
});

test('an unknown outcome stays a sentence and does not echo the code', () => {
  const zh = resultStory('zh', 'invalid_json', null);
  const en = resultStory('en', 'not_a_result', 3);
  assert.match(zh, /战报已生成|结算/);
  assert.equal(zh.includes('invalid_json'), false);
  assert.match(en, /Report Ready|Earned/i);
  assert.equal(en.includes('not_a_result'), false);
  assert.equal(resultLabel('en', 'heroProtected').includes('heroProtected'), false);
  assert.equal(resultLabel('zh', 'bad-phase').includes('bad-phase'), false);
});

test('a loss names a clear upgrade next step in both languages', () => {
  const normal = defeatAdvice('en', 'normal');
  const chinese = defeatAdvice('zh', 'hard');
  const easy = defeatAdvice('en', 'easy');
  const easyZh = defeatAdvice('zh', 'easy');
  assert.match(normal, /Gear|Gems|Skills/);
  assert.match(chinese, /装备|宝石|技能/);
  assert.match(easy, /Armory|Gear|Skills/);
  assert.match(easyZh, /装备|技能/);
});
