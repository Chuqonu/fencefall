/** Trial achievements are independent. Upper bounds describe a budget, not
 * a promise that the objective will still be met at the end of the fight. */
import { STAGES_PER_CHAPTER, WAVES_PER_STAGE } from '../shared.js';
import { closedTrialWindow } from './frontier-trial-window.js';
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
    case 360: return [
      [copy('双断', 'Both Ends'), copy('让 4 列攻城车的两项武器都未发动并获胜',
        'Stop both weapons on 4 trains and win'), f.doubleBreaks, 4],
      [copy('终点守望', 'Last Watch'), copy('手动拆 3 列车，含炮车和冲角。道岔预拆也算，列车炮零发射获胜',
        'Manually disarm 3 trains, including both car types. Switches count. Win with no salvos'),
        f.aimedTrains, 3, [limit('roles', '武器种类', 'Types', Number(!!(f.manualRoles & 1)) + Number(!!(f.manualRoles & 2)), 2, 'min'),
          limit('volleys', '列车炮', 'Salvos', f.volleys, 0)]],
    ];
    case 350: return [
      [copy('拆场', 'Breakdown'), copy('引爆 15 块废铁并获胜', 'Detonate 15 pieces and win'), f.interrupts, 15],
      [copy('爆破行家', 'Chain Expert'), copy('手瞄连爆 3 次，每次至少 3 块，敌军回收至多 3 块并获胜',
        'Manually chain 3 or more pieces on 3 occasions. Win with at most 3 pieces reclaimed'),
        f.manualTriples, 3, [limit('volleys', '回收', 'Reclaimed', f.volleys, 3)]],
    ];
    case 340: return [
      [copy('集中爆破', 'Crowd Control'), copy('3 次空投各命中至少 3 个敌人并获胜',
        'Hit 3 enemies with one bomb on 3 occasions and win'), f.podClusters, 3],
      [copy('精确投放', 'Precision Drop'), copy('手瞄引导 4 枚空投炸弹命中，敌方空投至多 1 次并获胜',
        'Land 4 manually guided bombs. Win with at most 1 enemy supply drop'),
        f.podGuided, 4, [limit('volleys', '敌方空投', 'Enemy supplies', f.volleys, 1)]],
    ];
    case 330: return [
      [copy('逐浪', 'Ride the Surge'), copy('接住 3 枚逆流浮雷并获胜',
        'Catch all 3 backwash mines and win'), f.backwashes, 3],
      [copy('掌舵', 'Helmsman'), copy('接住全部 6 枚浮雷，含 4 次手瞄亮网一侧至少 1.5 秒，超载至多 2 次并获胜',
        'Catch all 6 mines. Steer for at least 1.5s on 4 catches and win with at most 2 boosts'),
        f.steered, 4, [od(2), limit('caught', '入网', 'Caught', f.interrupts, 6, 'min')]],
    ];
    case 320: return [
      [copy('穿阵', 'Pierce the Line'), copy('3 次折射各命中至少 3 个敌人并获胜',
        'Hit at least 3 enemies per beam on 3 occasions and win'), f.multiBursts, 3],
      [copy('集光', 'Light Focus'), copy('手瞄或超载增强 4 次折射，零反击获胜',
        'Boost 4 beams with aim or Overdrive and win without counterfire'),
        f.boostedBursts, 4, [limit('volleys', '反击', 'Salvos', f.volleys, 0)]],
    ];
    case 310: return [
      [copy('全员抵达', 'Safe Passage'), copy('送达全部 4 辆抢修车并获胜', 'Deliver all 4 trucks and win'), f.delivered, 4],
      [copy('钳下救援', 'Claw Rescue'), copy('手瞄或超载护车 2 次，含解开巨钳并获胜',
        'Stop 2 collisions or hooks with aim or Overdrive, including the final claw, and win'),
        (f.activeCuts || 0) + (f.braces || 0), 2,
        [limit('last', '解巨钳', 'Final claw', Number(!!f.crabCut), 1, 'min')]],
    ];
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
    if (valid && (run.phase === 'playing' || run.phase === 'draft')) {
      const blocked = closedTrialWindow(stage, f, feat);
      if (blocked) feat.blocked = blocked;
    }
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
