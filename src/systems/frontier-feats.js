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
    case 270: return [
      [copy('瞬断', 'Snap Cut'), copy('一端倒下后 1.2 秒内断索 5 次并获胜',
        'Cut 5 links within 1.2s of the first kill and win'), f.fastLinks, 5],
      [copy('断锚', 'Cast Off'), copy('用手瞄或超载命中并断索 3 次，反击至多 1 次并获胜',
        'Hit and cut 3 links with manual aim or Overdrive. Win with at most 1 link salvo'),
        f.guidedLinks, 3, [limit('volleys', '锚索反击', 'Link salvos', f.volleys, 1)]],
    ];
    case 280: return [
      [copy('盲区', 'Blind Spot'), copy('灯灭时手瞄或超载期间显形 3 次并获胜', 'Reveal 3 targets with aim or Overdrive during blackouts and win'), f.darkGuided, 3],
      [copy('照夜', 'Night Watch'), copy('手瞄显形 3 次，雾中齐射零发并获胜', 'Manually reveal 3 targets and win with no fog salvos'),
        f.manualLights, 3, [limit('volleys', '雾中齐射', 'Fog salvos', f.volleys, 0)]],
    ];
    case 290: return [
      [copy('封轨', 'Closed Track'), copy('首炮前拦截 9 辆运车并获胜', 'Stop 9 carriers before their first shot and win'),
        f.review?.cartStop?.count, 9],
      [copy('急停', 'Emergency Stop'), copy('冰电断炮 4 次，超载至多 4 次，轨炮至多 1 轮并获胜',
        'Jam 4 charges with ice or electric hits. Win with at most 4 Overdrives and 1 rail salvo'),
        f.brakes, 4, [od(4), limit('volleys', '轨炮', 'Rail salvos', f.volleys, 1)]],
    ];
    case 300: {
      const legacy = run?.systems?.frontier && f.coreFocused === undefined;
      const last = f.review?.coreStop?.wave === WAVES_PER_STAGE;
      const goal = legacy
        ? copy('打断主核 3 次，含末波，全场反击零发并获胜',
          'Interrupt the core 3 times, including the last wave. Win without a counter-volley')
        : copy('断核 3 次，末波用手瞄或超载，零反击获胜',
          'Stop 3 charges. Aim or use Overdrive on the final core. Win without counterfire.');
      const finished = legacy
        ? limit('last', '末波断核', 'Final interrupt', Number(last), 1, 'min')
        : limit('last', '末波主动', 'Final focus', Number(last && f.coreFocused), 1, 'min');
      return [
        [copy('拆解', 'Dismantle'), copy('前三段拆除全部 3 个模组并获胜', 'Strip all 3 modules in their opening sectors and win'),
          [1, 2, 4].filter(bit => f.blockMask & bit).length, 3],
        [copy('守至黎明', 'Until Dawn'), goal, f.review?.coreStop?.count, 3, [
          finished, limit('volleys', '反击炮', 'Salvos', f.volleys, 0),
        ]],
      ];
    }
    case 210: return [
      [copy('消镜', 'Discharge'), copy('解除 2 次满格反射预警并获胜', 'Defuse 2 charged reflections and win'), f.review?.discharged?.count, 2],
      [copy('无返火', 'Clear Skies'), copy('拆除 9 组护板，反击炮零发并获胜', 'Break 9 plate sets and win without a counter-volley'),
        f.breaks, 9, [limit('volleys', '反击炮', 'Counter-volleys', f.volleys, 0)]],
    ];
    case 220: return [
      [copy('截潮', 'Breakwater'), copy('截断 5 次涨潮并获胜，首领号角计入', 'Stop 5 tides and win. The siren counts.'), f.interrupts, 5],
      [copy('擒王', 'Pilot Hunter'), copy('击杀引潮者截潮 2 次，超载至多 4 次并获胜', 'Stop 2 tides by killing pilots and win with at most 4 Overdrives'),
        f.pilotKills, 2, [od(4)]],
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
