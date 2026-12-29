/** Trial achievements are independent. Upper bounds describe a budget, not
 * a promise that the objective will still be met at the end of the fight. */
import { STAGES_PER_CHAPTER, WAVES_PER_STAGE } from '../shared.js';
import { FRONTIER_CHAPTERS, getFrontierTrial, isFrontierTrialUnlocked } from '../data/frontier.js';

const copy = (zh, en) => ({ zh, en });
const limit = (id, zh, en, count, target, requirement = 'max') =>
  ({ id, name: copy(zh, en), count: count ?? 0, target, requirement });

function goals(n, f, run) {
  const od = max => limit('overdrive', '超载', 'Overdrives', run?.overdrive?.uses, max);
  const heat = max => limit('meltdowns', '炉爆', 'Meltdowns', f.meltdowns, max);
  const jam = f.review?.jam;
  const action = f.bossAction;
  const tubes = Math.floor((f.vented || 0) / 100);
  const blocks = [1, 2, 4, 8].filter(bit => f.blockMask & bit).length;
  switch (n) {
    case 210: return [
      [copy('消镜', 'Discharge'), copy('解除 2 次满格反射预警并获胜', 'Defuse 2 charged reflections and win'), f.review?.discharged?.count, 2],
      [copy('无返火', 'Clear Skies'), copy('拆除 9 组护板，反击炮零发并获胜', 'Break 9 plate sets and win without a counter-volley'),
        f.breaks, 9, [limit('volleys', '反击炮', 'Counter-volleys', f.volleys, 0)]],
    ];
    case 220: return [
      [copy('截潮', 'Breakwater'), copy('截断 5 次涨潮并获胜，首领号角计入', 'Stop 5 tides and win. The siren counts.'), f.interrupts, 5],
      [copy('擒王', 'Pilot Hunter'), copy('击杀引潮者截潮 3 次，超载至多 4 次并获胜', 'Stop 3 tides by killing pilots and win with at most 4 Overdrives'),
        f.pilotKills, 3, [od(4)]],
    ];
    case 230: return [
      [copy('三色破镜', 'Triple Spectrum'), copy('首领首次破镜时凑齐 3 系伤害并获胜', 'Hit the boss with 3 types on the first prism break and win'),
        action?.kind === 'prism' ? action.count : 0, 3],
      [copy('低温折射', 'Cool Refraction'), copy('反击炮和炉爆各至多 1 次并获胜', 'Win with at most 1 prism volley and 1 meltdown'),
        f.volleys, 1, [heat(1)], 'max'],
    ];
    case 240: return [
      [copy('静默炮台', 'Silent Battery'), copy('打断 4 次副炮并获胜', 'Jam 4 backup salvos and win'), jam?.count, 4],
      [copy('狙击手', 'Sharpshooter'), copy('手瞄打断 2 次副炮，超载至多 3 次并获胜', 'Manually jam 2 backups and win with at most 3 Overdrives'),
        f.manualJams, 2, [od(3)]],
    ];
    case 250: return [
      [copy('封炉', 'Valve Lock'), copy('截潮 4 次，阻止首领热阀喷发并获胜', 'Stop 4 tides, prevent the boss valve from erupting and win'),
        f.review?.tideStop?.count, 4, [limit('valve', '封阀', 'Valve stopped',
          Number(action?.result === 'countered' || (!action && run?.bossKills > 0)), 1, 'min')]],
      [copy('稳压', 'Pressure Control'), copy('排热满 12 管，炉爆至多 1 次并获胜', 'Vent 12 full gauges and win with at most 1 meltdown'),
        tubes, 12, [heat(1)]],
    ];
    case 260: return [
      [copy('四线巡防', 'All Fronts'), copy('四段均成功应变并获胜', 'Counter a threat in all 4 sectors and win'), blocks, 4],
      [copy('终局断炮', 'Final Silence'), copy('打断 2 次副炮，含末波，超载至多 6 次并获胜', 'Jam 2 backups including the final wave and win with at most 6 Overdrives'),
        jam?.count, 2, [limit('last', '末波断炮', 'Final jam', Number(jam?.wave === WAVES_PER_STAGE), 1, 'min'), od(6)]],
    ];
  }
}

const fits = ({ count, target, requirement }) => requirement === 'max' ? count <= target : count >= target;

export function getTrialFeats(stageOrRun) {
  const run = typeof stageOrRun === 'number' ? null : stageOrRun;
  const stage = run?.stageNumber ?? stageOrRun;
  if (!getFrontierTrial(stage) || (run && (run.trial !== true || run.endless
      || !isFrontierTrialUnlocked(run.profileSnapshot, stage)))) return null;
  const id = FRONTIER_CHAPTERS[Math.floor((stage - 201) / STAGES_PER_CHAPTER)]?.biome;
  const f = run?.systems?.frontier;
  const valid = !!f && f.id === id;
  const victory = run?.phase === 'victory';
  const clear = {
    id: 'clear', bit: 0, name: copy('试炼首胜', 'Trial Clear'), goal: copy('完成本关战区试炼', 'Win this trial'),
    count: Number(victory), target: 1, limits: [], requirement: 'win', met: victory, achieved: victory,
  };
  return [clear, ...goals(stage, valid ? f : {}, run).map(([name, goal, count = 0, target, limits = [], requirement = 'min'], i) => {
    const feat = { id: i ? 'mastery' : 'counter', bit: i + 1, name, goal, count, target, requirement, limits };
    feat.met = valid && fits(feat) && limits.every(fits);
    feat.achieved = victory && feat.met && f.wave === WAVES_PER_STAGE;
    return feat;
  })];
}

export function getTrialRecord(profile, stage) {
  const goals = getTrialFeats(stage);
  if (!goals) return null;
  const c = profile?.campaign;
  const cleared = isFrontierTrialUnlocked(profile, stage) && Array.isArray(c?.frontierTrials) && c.frontierTrials.includes(stage);
  const bits = c?.frontierFeats?.[stage] ?? 0;
  return goals.map(feat => ({
    ...feat, earned: cleared && (feat.bit === 0 || (Number.isInteger(bits) && bits >= 0 && bits <= 3 && !!(bits & feat.bit))),
  }));
}
