/** A single small HUD slot. A live threat takes priority over scores. */
import { clamp } from '../shared.js';
import { FRONTIER_RULES } from '../data/frontier.js';
import { getFrontierObjective } from './frontier-objectives.js';
import { living } from './frontier-artillery.js';

const PULSE_HINT = [
  ['连击或超载', 'Hits or Overdrive'],
  ['主炮或手瞄命中', 'Gun or aimed shots'],
  ['电、能量或手瞄命中', 'Volt, ray or aim'],
  null, ['冰电或手瞄命中', 'Ice, volt or aim'],
];
const PULSE_TITLE = [
  ['主核', 'Core'], ['锚炮', 'Anchor'], ['灯炮', 'Beacon'], null, ['轨炮', 'Railgun'],
];

export function getDawnCue(state, f, zh) {
  const key = zh ? 'zh' : 'en';
  const at = zh ? 0 : 1;
  const txt = (chinese, english) => zh ? chinese : english;
  const cue = (label, hint, ratio = 1, tone = 'info') => ({ label, hint, ratio: clamp(ratio, 0, 1), tone });
  const warning = (label, hint, until, duration) => {
    const remaining = Math.max(0, until - state.time);
    return cue(label + ' · ' + remaining.toFixed(1) + 's', hint, remaining / duration, 'danger');
  };
  if (f.link) {
    const link = f.link;
    const later = !!link.remainingId;
    const label = later ? txt('追击', 'Pursue') : txt('锚索', 'Link');
    const hint = later
      ? state.trial && f.id === 'tether'
        ? txt('手瞄或再打 ' + (3 - link.hits) + ' 次', 'Aim or hit ' + (3 - link.hits) + ' more')
        : txt('命中另一端断索', 'Hit the survivor')
      : txt('击杀任意一端', 'Kill either end');
    return warning(label, hint, link.until, link.until - (link.pursuitAt ?? link.at));
  }
  if (f.pulse) {
    const pulse = f.pulse;
    const focus = !pulse.bit && !pulse.relay && f.coreFocused === false && !pulse.focus;
    const hint = focus ? txt('手瞄或开超载', 'Aim or Overdrive')
      : pulse.bit === 0 && state.trial
        ? txt('交替伤害或手瞄', 'Mix damage or aim') : PULSE_HINT[pulse.bit][at];
    const title = !pulse.bit && pulse.relay ? txt('中继核', 'Relay') : PULSE_TITLE[pulse.bit][at];
    return warning(title + ' ×' + (4 - pulse.hits), hint, pulse.until, pulse.until - pulse.at);
  }
  if (f.rule === 'rail' || f.rule === 'beacon') {
    let first;
    for (const e of state.enemies) {
      if (e.frontierRule !== f.rule || !living(e) || !e.frontierDue) continue;
      if (!first || e.frontierDue < first.frontierDue) first = e;
    }
    if (first) {
      const rail = f.rule === 'rail';
      const dark = f.beamX == null;
      const title = rail ? txt('轨炮', 'Rail') : dark ? txt('灯灭', 'Dark') : txt('潜伏', 'Fog');
      const hint = rail
        ? txt('冰电直击或超载', 'Ice, volt or Overdrive')
        : txt('手瞄或连击显形', 'Aim or hit repeatedly');
      return warning(title + ' ×' + first.frontierStacks, hint, first.frontierDue, first.frontierWindow);
    }
  }
  if (state.time < f.noticeUntil && f.notice === 'shell') {
    return cue(txt('炮弹来袭', 'Salvo fired'), FRONTIER_RULES[f.rule].hint[key], 1, 'danger');
  }
  if (f.id === 'citadel' && f.rule !== 'citadel') {
    const goal = f.quota;
    const progress = Math.min(goal, f.sectorScore);
    const label = FRONTIER_RULES[f.rule].name[key] + ' ' + progress + '/' + goal;
    return cue(label, progress >= goal ? txt('模组已拆除', 'Weapon disabled') : FRONTIER_RULES[f.rule].hint[key],
      progress / goal, progress >= goal ? 'success' : 'info');
  }
  if (state.time < f.noticeUntil && f.notice === 'cancel') {
    if (f.rule === 'citadel' && f.coreFocused !== undefined && f.review?.coreStop) {
      const count = Math.min(3, f.review.coreStop.count);
      const hint = f.volleys ? txt('已遭反击，守住城墙', 'Salvo fired. Hold')
        : f.coreFocused ? txt('末波主动断核成功', 'Final focus met') : txt('末波手瞄或超载', 'Aim on wave 20');
      return cue(txt('已断核 ', 'Core stops ') + count + '/3', hint, count / 3, 'success');
    }
    const done = { tether: ['已断索', 'Link cut'], beacon: ['已显形', 'Revealed'], rail: ['已拦车', 'Stopped'], citadel: ['已断炮', 'Interrupted'] };
    const objective = getFrontierObjective(state);
    const score = objective.count + '/' + objective.target;
    const hint = score + ' · ' + (objective.count >= objective.target
      ? txt('守住城墙即可达标', 'Hold the wall to win') : objective.name[key]);
    return cue(done[f.rule][at], hint, objective.count / objective.target, 'success');
  }
  if (f.rule === 'citadel') {
    if (f.coreFocused === false && !f.modules && f.wave >= 19) {
      return cue(txt('末波主核', 'Final core'), txt('留超载或手瞄', 'Save boost or aim'));
    }
    const modules = Number(!!(f.modules & 1)) + Number(!!(f.modules & 2)) + Number(!!(f.modules & 4));
    return cue(txt('剩余模组 ', 'Modules left ') + modules, txt('超载可抵两击', 'Overdrive adds 2 hits'), (3 - modules) / 3);
  }
  if (state.time - f.startedAt < 2.4 && f.wave % 5 === 1) {
    const rule = FRONTIER_RULES[f.rule];
    return cue(rule.name[key], rule.hint[key]);
  }
  return null;
}
