import { DAMAGE_TYPES, STAGES_PER_CHAPTER, TOTAL_STAGES, clamp } from '../shared.js';
import { FRONTIER_CHAPTERS } from '../data/frontier.js';

const advancedConvoy = stage => stage >= 204 && stage <= 210;
const advancedRelay = stage => stage >= 224 && stage <= 230;

// One mark per set. A direct hit must land while aiming or using Overdrive.
// Trial Overdrive can also strip a set without a projectile.
export function markPlate(state, enemy, skillId) {
  if (advancedConvoy(state.stageNumber) && (state.overdrive?.activeTimer > 0
      || (skillId === 'gun' && state.manualAim?.active))) enemy.frontierAimed = true;
}

export function recordPlate(state, f, enemy) {
  if (!enemy.frontierAimed || !advancedConvoy(state.stageNumber)) return;
  enemy.frontierAimed = false;
  f.precisionBreaks = (f.precisionBreaks || 0) + 1;
  f.lastPrecisionAt = state.time;
}

// Each undirected pair is represented by a single small integer. At most
// 15 labels with six types, never a growing per-hit record in a save.
const TYPES = DAMAGE_TYPES.length;
const NAMES = {
  physical: ['物理', 'Phys'], fire: ['火', 'Fire'], ice: ['冰', 'Ice'],
  electric: ['电', 'Volt'], wind: ['风', 'Wind'], energy: ['能量', 'Ray'],
};

export function recordPrismPair(state, f, first, second) {
  if (!advancedRelay(state.stageNumber)) return;
  const a = DAMAGE_TYPES.indexOf(first);
  const b = DAMAGE_TYPES.indexOf(second);
  if (a < 0 || b < 0 || a === b) return;
  const code = Math.min(a, b) * TYPES + Math.max(a, b);
  const list = f.prismPairs ??= [];
  if (list.includes(code)) return;
  list.push(code);
  f.lastPairAt = state.time;
}

export function validObjectiveCounters(f, stage, time) {
  const validTime = t => Number.isFinite(t) && t >= 0 && t <= (time ?? 1e8);
  if (f.precisionBreaks !== undefined || f.lastPrecisionAt !== undefined) {
    if (!advancedConvoy(stage) || !Number.isInteger(f.precisionBreaks)
        || f.precisionBreaks < 1 || f.precisionBreaks > f.breaks || !validTime(f.lastPrecisionAt)) return false;
  }
  if (f.prismPairs !== undefined || f.lastPairAt !== undefined) {
    const codes = f.prismPairs;
    if (!advancedRelay(stage) || !validTime(f.lastPairAt) || !Array.isArray(codes)
        || !codes.length || codes.length > Math.min(TYPES * (TYPES - 1) / 2, f.breaks)) return false;
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (!Number.isInteger(code) || code < 0 || code >= TYPES * TYPES || codes.indexOf(code) !== i
          || Math.floor(code / TYPES) >= code % TYPES) return false;
    }
  }
  return true;
}

export function newObjectiveCue(state, f, zh) {
  let label;
  if (f.lastPairAt + 1.6 > state.time) {
    const code = f.prismPairs.at(-1);
    const type = id => NAMES[DAMAGE_TYPES[id]][zh ? 0 : 1];
    const a = type(Math.floor(code / TYPES));
    const b = type(code % TYPES);
    label = (zh ? '新组合 ' : 'New pair ') + a + '+' + b;
  } else if (f.lastPrecisionAt + 1.6 > state.time) {
    label = zh ? '精准拆板' : 'Precision break';
  } else {
    return null;
  }
  const { count, target } = getFrontierObjective(state);
  const score = count + '/' + target;
  const next = count >= target
    ? (zh ? '守住城墙即可达标' : 'Hold the wall to win')
    : f.id === 'convoy' ? (zh ? '手瞄或超载拆板' : 'Aim or Overdrive') : (zh ? '试试别的配对' : 'Try another pair');
  return { label, hint: score + ' · ' + next, tone: 'success', ratio: count / target };
}

export function objectiveReview(state, f) {
  if (state.trial || state.phase !== 'victory') return null;
  const stage = state.stageNumber;
  const advanced = (stage - 201) % STAGES_PER_CHAPTER >= 3 && ADVANCED[f.id];
  if (!advanced) return null;
  const objective = getFrontierObjective(state);
  if (objective.achieved) return null;
  const armor = advancedConvoy(stage);
  const score = objective.count + '/' + objective.target;
  const min = objective.target;
  if (!advancedConvoy(stage) && !advancedRelay(stage)) {
    const hints = {
      fortress: {
        zh: '提前一波按住道岔预拆。来车后瞄准联钩或手瞄主炮命中车厢。',
        en: 'Hold a switch one wave early. Hold a coupling or hit the car with aimed shots on arrival.',
      },
      salvage: {
        zh: '看到连爆 ×2 以上时，按住任一相连废铁或开超载。',
        en: 'When Chain shows ×2 or higher, hold a linked piece or boost.',
      },
      airlift: {
        zh: '夺舱后按住敌群引导落点，等炸弹命中再松手。',
        en: 'Guide a captured bomb into a crowd. Keep aiming until impact.',
      },
      refraction: {
        zh: '晶体蓄光时，手瞄晶体或侧翼目标。超载也能增强折射。',
        en: 'Aim at the crystal or its flank target while it charges, or boost the beam with Overdrive.',
      },
      tether: {
        zh: '先手瞄任一端或超载命中，再击杀一端、追击另一端。',
        en: 'Aim at either end or hit it during Overdrive. Kill one, then hit its partner.',
      },
      beacon: {
        zh: '潜伏标记出现时手瞄主炮，或在显形前开启超载。',
        en: 'Aim at a hidden leader or activate Overdrive before the reveal.',
      },
      rail: {
        zh: '前锋装填时开超载，或用 3 次冰电直击打断。',
        en: 'Overdrive during a charge, or land 3 ice or electric hits before it finishes.',
      },
    };
    return {
      key: f.id, wave: f.wave, count: objective.count, tone: 'info',
      label: { zh: objective.name.zh + ' ' + score, en: objective.name.en + ' ' + score },
      hint: hints[f.id] || objective.goal,
    };
  }
  return {
    key: armor ? 'precision' : 'pairs', wave: f.wave, count: objective.count, tone: 'info',
    label: {
      zh: (armor ? '精准拆板 ' : '碎镜组合 ') + score,
      en: (armor ? 'Precision breaks ' : 'Prism pairs ') + score,
    },
    hint: armor ? {
      zh: '领队还有护板时手瞄命中或开启超载，随后拆光护板。',
      en: 'Hit a plated leader while aiming or in Overdrive, then finish stripping the set.',
    } : {
      zh: '带至少 ' + min + ' 系伤害。物理也算，火电与电火只算一种。',
      en: 'Bring at least ' + min + ' damage types, including physical. Fire + Volt counts once in either order.',
    },
  };
}

const PRECISION = {
  zh: '精准破甲', en: 'Precision', thresholds: [0, 3, 5],
  description: n => ({
    zh: '用手瞄或超载命中并拆除 ' + n + ' 组护板，再通关',
    en: 'Hit ' + n + ' plate sets with manual aim or Overdrive, strip them and win',
  }),
  progress: f => f.precisionBreaks || 0,
};
const SPECTRUM = {
  zh: '棱镜光谱', en: 'Spectrum', thresholds: [0, 3, 4],
  description: n => ({
    zh: '用 ' + n + ' 种不同伤害配对碎镜并通关，顺序不限',
    en: 'Win using ' + n + ' different damage pairs to break prisms. Order does not matter.',
  }),
  progress: f => f.prismPairs?.length || 0,
};

const ADVANCED = {
  fortress: {
    zh: '拆车手', en: 'Coupling Cutter', thresholds: [0, 2, 3],
    description: n => ({ zh: '手瞄拆掉 ' + n + ' 节车厢并通关，道岔预拆也算', en: 'Manually cut ' + n + ' cars and win. Switches count' }),
    progress: f => f.manualStops || 0,
  },
  salvage: {
    zh: '拆解师', en: 'Dismantler', thresholds: [0, 2, 3],
    description: n => ({ zh: '手瞄或超载连爆两块以上废铁，完成 ' + n + ' 次并通关', en: 'Aim or boost to chain at least 2 pieces on ' + n + ' occasions and win' }),
    progress: f => f.activeLinks || 0,
  },
  airlift: {
    zh: '领航员', en: 'Bombardier', thresholds: [0, 2, 3],
    description: n => ({ zh: '手瞄引导空投炸弹命中 ' + n + ' 次并通关', en: 'Land ' + n + ' manually guided bombs and win' }),
    progress: f => f.podGuided || 0,
  },
  refraction: {
    zh: '引光者', en: 'Prism Pilot', thresholds: [0, 4, 7],
    description: n => ({ zh: '手瞄或超载增强折射，命中 ' + n + ' 次并通关', en: 'Boost ' + n + ' successful rays with aim or Overdrive and win' }),
    progress: f => f.boostedBursts || 0,
  },
  convoy: PRECISION, relay: SPECTRUM,
  tether: {
    zh: '引索手', en: 'Line Cutter', thresholds: [0, 2, 3],
    description: n => ({
      zh: '手瞄或超载命中索端并断索 ' + n + ' 次，再通关',
      en: 'Hit either end with manual aim or Overdrive, cut ' + n + ' links and win',
    }),
    progress: f => f.guidedLinks || 0,
  },
  beacon: {
    zh: '破雾者', en: 'Fogbreaker', thresholds: [0, 2, 3],
    description: n => ({
      zh: '手瞄主炮命中或在超载期间令目标显形 ' + n + ' 次并通关',
      en: 'Reveal ' + n + ' targets with aimed gunfire or during Overdrive and win',
    }),
    progress: f => f.guidedLights || 0,
  },
  rail: {
    zh: '轨道制动', en: 'Brakeman', thresholds: [0, 1, 2],
    description: n => ({
      zh: '用冰电直击或超载打断 ' + n + ' 次装填并通关',
      en: 'Interrupt ' + n + ' charges with ice, electric hits or Overdrive and win',
    }),
    progress: f => f.jammedRails || 0,
  },
};

const OBJECTIVES = {
  fortress: {
    zh: '扳闸员', en: 'Rail Guard', thresholds: [3, 4, 6],
    description: n => ({ zh: '拆掉 ' + n + ' 节武装车厢并通关', en: 'Disable ' + n + ' car weapons and win' }),
    progress: f => f.interrupts || 0,
  },
  salvage: {
    zh: '引爆员', en: 'Demolitionist', thresholds: [4, 6, 8],
    description: n => ({ zh: '引爆 ' + n + ' 块废铁并通关', en: 'Detonate ' + n + ' scrap pieces and win' }),
    progress: f => f.interrupts || 0,
  },
  airlift: {
    zh: '截空员', en: 'Interceptor', thresholds: [2, 3, 5],
    description: n => ({ zh: '截获 ' + n + ' 个空投舱并通关', en: 'Claim ' + n + ' cargo pods and win' }),
    progress: f => f.interrupts || 0,
  },
  sluice: {
    zh: '净水员', en: 'Mine Sweeper', thresholds: [2, 4, 5],
    description: n => ({ zh: '导入亮网 ' + n + ' 枚浮雷并通关', en: 'Steer ' + n + ' mines into the lit net and win' }),
    progress: f => f.interrupts || 0,
  },
  refraction: {
    zh: '接光员', en: 'Beam Guide', thresholds: [2, 4, 5],
    description: n => ({ zh: '折射命中侧翼 ' + n + ' 次并通关', en: 'Hit the flank with ' + n + ' beams and win' }),
    progress: f => f.interrupts || 0,
  },
  rescue: {
    zh: '护桥人', en: 'Bridge Keeper', thresholds: [2, 3, 4],
    description: n => ({ zh: '送达 ' + n + ' 辆抢修车并通关', en: 'Deliver ' + n + ' repair trucks and win' }),
    progress: f => f.delivered || 0,
  },
  tether: {
    zh: '解索员', en: 'Unbound', thresholds: [2, 4, 5],
    description: n => ({ zh: '击杀一端后追击另一端，断索 ' + n + ' 次并通关', en: 'Kill one end and hit the survivor. Cut ' + n + ' links and win' }),
    progress: f => f.review?.linkCut?.count ?? 0,
  },
  beacon: {
    zh: '掌灯人', en: 'Lightkeeper', thresholds: [3, 5, 6],
    description: n => ({ zh: '用灯光、手瞄或连击显形 ' + n + ' 次并通关', en: 'Reveal ' + n + ' targets with light, aim or rapid fire and win' }),
    progress: f => f.review?.beaconLit?.count ?? 0,
  },
  rail: {
    zh: '扳道员', en: 'Switchman', thresholds: [3, 5, 7],
    description: n => ({ zh: '首炮前击杀或打断 ' + n + ' 辆运车并通关', en: 'Stop ' + n + ' carriers before their first shot and win' }),
    progress: f => f.review?.cartStop?.count ?? 0,
  },
  citadel: {
    zh: '黎明守卫', en: 'Dawn Watch', thresholds: [2, 3, 4],
    description: (n, trial, stage) => {
      const quota = stage >= 298 ? 2 : 1;
      return {
        zh: '应变 ' + quota + ' 次拆模组或在末段断主核，完成 ' + n + ' 段并通关',
        en: 'Counter ' + quota + ' per sector or interrupt the core in the last. Complete ' + n + ' sectors and win',
      };
    },
    progress: f => [1, 2, 4, 8].filter(bit => f.blockMask & bit).length,
  },
  convoy: {
    zh: '破甲手', en: 'Armor Breaker', thresholds: [6, 8, 9],
    description: n => ({ zh: '破除 ' + n + ' 组护板后通关', en: 'Shatter ' + n + ' sets of plates and win' }),
    progress: f => f.breaks,
  },
  tide: {
    zh: '分潮者', en: 'Breakwater', thresholds: [2, 3, 4],
    description: (n, trial) => trial
      ? { zh: '击杀引潮者或超载截流 ' + n + ' 次并通关', en: 'Stop ' + n + ' tides by killing pilots or using Overdrive and win' }
      : { zh: '涨潮预警时超载截流 ' + n + ' 次并通关', en: 'Cancel ' + n + ' tides with Overdrive and win' },
    progress: f => f.interrupts,
  },
  relay: {
    zh: '破镜者', en: 'Prism Breaker', thresholds: [5, 7, 9],
    description: n => ({ zh: '切换伤害击碎 ' + n + ' 次棱镜并通关', en: 'Break ' + n + ' prisms with mixed damage and win' }),
    progress: f => f.breaks,
  },
  siege: {
    zh: '反炮手', en: 'Counterfire', thresholds: [4, 6, 7],
    description: n => ({ zh: '首炮前击杀或打断 ' + n + ' 名引导者并通关', en: 'Stop ' + n + ' spotters before their first salvo and win' }),
    progress: f => f.stopped,
  },
  molten: {
    zh: '冷却师', en: 'Heat Sink', thresholds: [3, 4, 5],
    description: n => ({ zh: '用冰电或超载累计排热 ' + n + ' 管并通关', en: 'Vent ' + n + ' full meters with ice, electric or Overdrive and win' }),
    progress: f => Math.floor(f.vented / 100),
  },
  eclipse: {
    zh: '破晓先锋', en: 'Daybreak', thresholds: [2, 3, 3],
    description: n => ({
      zh: '每五波破板、截潮、碎镜、断炮或排热半管，完成 ' + n + ' 段并通关',
      en: 'Break armor or prisms, stop tides or salvos, or vent 50 heat in ' + n + ' sectors and win',
    }),
    progress: f => [1, 2, 4, 8].filter(bit => f.blockMask & bit).length,
  },
};

/** Accept a stage number for preflight or the actual run for debrief. */
export function getFrontierObjective(runOrStage) {
  const run = typeof runOrStage === 'object' ? runOrStage : null;
  const stage = run?.stageNumber ?? runOrStage;
  if (!Number.isInteger(stage) || stage <= 200 || stage > TOTAL_STAGES || run?.endless) return null;
  const index = Math.floor((stage - 201) / STAGES_PER_CHAPTER);
  const id = FRONTIER_CHAPTERS[index]?.biome;
  const sector = (stage - 201) % STAGES_PER_CHAPTER;
  const advanced = sector >= 3 && ADVANCED[id];
  const obj = advanced || OBJECTIVES[id];
  if (!obj) return null;
  const end = advanced ? 7 : 8;
  const target = obj.thresholds[sector < 3 ? 0 : sector < end ? 1 : 2];
  const f = run?.systems?.frontier;
  const count = f?.id === id ? clamp(Math.floor(obj.progress(f)) || 0, 0, target) : 0;
  return {
    id, name: { zh: obj.zh, en: obj.en },
    goal: stage === 220
      ? {
        zh: '截断涨潮 ' + target + ' 次并通关，含首领号角',
        en: 'Stop ' + target + ' tides and win. Stopping ' + (run?.trial ? 'pilots or the siren' : 'the siren') + ' counts.',
      }
      : obj.description(target, run?.trial, stage),
    count, target,
    achieved: run?.phase === 'victory' && count >= target,
  };
}
