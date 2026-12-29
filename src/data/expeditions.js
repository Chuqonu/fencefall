/**
 * Campaign including ten Frontier chapters (10 stages/chapter, 20 waves/stage).
 *
 * - Continuous campaign scaling formulas (recAtk, recPower, walkerHp, walkerDmg, gearTier, stageEnemyCount)
 * - Handcrafted stages 1–20, landmark encounters through stage 200, and sixteen Frontier sectors
 * - Lazy-cached getStageSpec() & getStagePhases(): zero eager campaign wave expansion on module import!
 */
import {
  ARENA,
  STAGES_PER_CHAPTER,
  TOTAL_STAGES,
  WAVES_PER_STAGE,
  clamp,
  createSeededRng,
  freezeDeep,
  hashSeed,
} from '../shared.js';
import { ELITE_MODIFIER_IDS, ENEMIES } from './enemies.js';
import { getStageAdvice } from './frontier-advice.js';
import { FRONTIER_CHAPTERS, arrangeFrontierWave, buildFrontierSpec } from './frontier.js';

export { TOTAL_STAGES, STAGES_PER_CHAPTER, WAVES_PER_STAGE };

const RAW_CHAPTERS = [
  // Era 1 (Stages 1-20)
  { id: 1, era: 1, biome: 'wasteland', en: 'Wasteland Outpost', zh: '废土前哨', palette: { sky: '#18242e', ground: '#302b24', accent: '#d89b52' } },
  { id: 2, era: 1, biome: 'harbor', en: 'Harbor Horde', zh: '港口尸潮', palette: { sky: '#132635', ground: '#27313a', accent: '#62b2d8' } },
  // Era 2 (Stages 21-50)
  { id: 3, era: 2, biome: 'tundra', en: 'Frozen Frontline', zh: '冰原防线', palette: { sky: '#16293d', ground: '#2e3f4e', accent: '#8de2ff' } },
  { id: 4, era: 2, biome: 'industrial', en: 'Industrial Ruins', zh: '工业废墟', palette: { sky: '#241e1c', ground: '#352e2b', accent: '#e08b46' } },
  { id: 5, era: 2, biome: 'canyon', en: 'Rift Fortress', zh: '裂谷堡垒', palette: { sky: '#2b1b18', ground: '#402922', accent: '#ef6e48' } },
  // Era 3 (Stages 51-100)
  { id: 6, era: 3, biome: 'shadow_factory', en: 'Shadow Factory', zh: '暗影工厂', palette: { sky: '#171522', ground: '#262433', accent: '#a87dff' } },
  { id: 7, era: 3, biome: 'scorched', en: 'Scorched Purgatory', zh: '焦土炼狱', palette: { sky: '#2e1410', ground: '#3e2018', accent: '#ff5d2e' } },
  { id: 8, era: 3, biome: 'storm_tower', en: 'Storm Spire', zh: '雷暴高塔', palette: { sky: '#111e33', ground: '#222b3d', accent: '#ffe14f' } },
  { id: 9, era: 3, biome: 'frost_citadel', en: 'Frost Citadel', zh: '霜雪要塞', palette: { sky: '#102236', ground: '#25394c', accent: '#63d8ff' } },
  { id: 10, era: 3, biome: 'chaos_front', en: 'Chaos Frontline', zh: '混沌前线', palette: { sky: '#24122b', ground: '#331e38', accent: '#e05cff' } },
  // Era 4 (Stages 101-150)
  { id: 11, era: 4, biome: 'polar_zone', en: 'Polar Deadzone', zh: '极地禁区', palette: { sky: '#0e1d30', ground: '#213345', accent: '#75e8ff' } },
  { id: 12, era: 4, biome: 'magma_abyss', en: 'Magma Abyss', zh: '熔岩深渊', palette: { sky: '#33110c', ground: '#451c14', accent: '#ff6e26' } },
  { id: 13, era: 4, biome: 'mech_graveyard', en: 'Mech Graveyard', zh: '机械坟场', palette: { sky: '#1a2026', ground: '#2c3138', accent: '#b9c8d6' } },
  { id: 14, era: 4, biome: 'plague_city', en: 'Plague Metropolis', zh: '瘟疫都市', palette: { sky: '#132418', ground: '#233326', accent: '#7ee058' } },
  { id: 15, era: 4, biome: 'void_rift', en: 'Void Rift', zh: '虚空裂隙', palette: { sky: '#180d29', ground: '#27173b', accent: '#c06bff' } },
  // Era 5 (Stages 151-200)
  { id: 16, era: 5, biome: 'dark_abbey', en: 'Dark Abbey', zh: '暗黑修道院', palette: { sky: '#1b1420', ground: '#2d2332', accent: '#d8769c' } },
  { id: 17, era: 5, biome: 'sky_cliff', en: 'Skyward Cliff', zh: '苍穹断崖', palette: { sky: '#13263d', ground: '#27384d', accent: '#72d4ff' } },
  { id: 18, era: 5, biome: 'iron_throne', en: 'Iron Throne', zh: '钢铁王座', palette: { sky: '#1d1c22', ground: '#302e36', accent: '#f2b857' } },
  { id: 19, era: 5, biome: 'doomsday', en: 'Doomsday Inferno', zh: '末日炼狱', palette: { sky: '#360d0d', ground: '#471818', accent: '#ff4838' } },
  { id: 20, era: 5, biome: 'ruined_temple', en: 'Ruined Temple', zh: '破败神庙', palette: { sky: '#1d1226', ground: '#2f203a', accent: '#ffcf54' } },
  ...FRONTIER_CHAPTERS,
];

export const CHAPTERS = freezeDeep(
  RAW_CHAPTERS.map((ch, idx) => {
    const stageStart = idx * STAGES_PER_CHAPTER + 1;
    const stageEnd = stageStart + STAGES_PER_CHAPTER - 1;
    return {
      id: ch.id,
      index: idx,
      era: ch.era,
      biome: ch.biome,
      nameKey: `chapter.${ch.id}.name`,
      name: {
        en: `Ch.${ch.id} · ${ch.en}`,
        zh: `第 ${ch.id} 章 · ${ch.zh}`,
      },
      shortName: { en: ch.en, zh: ch.zh },
      stageStart,
      stageEnd,
      range: [stageStart, stageEnd],
      starMilestones: [10, 20, 30],
      palette: ch.palette,
    };
  })
);

export const STAGE_ORDER = Object.freeze(
  Array.from({ length: TOTAL_STAGES }, (_, i) => `stage_${i + 1}`)
);
export const EXPEDITION_ORDER = STAGE_ORDER;

// ===========================================================================
// CONTINUOUS STAGE 1–200 SCALING FORMULAS (v8 STEEPER CURVE & MASSIVE HORDES)
// ===========================================================================
export function eraOfStage(s) {
  const n = clamp(Math.floor(Number(s) || 1), 1, TOTAL_STAGES);
  if (n <= 20) return 1;
  if (n <= 50) return 2;
  if (n <= 100) return 3;
  if (n <= 150) return 4;
  return n <= 200 ? 5 : 6;
}

const ERA_HP_MULTS = [1.0, 1.0, 1.15, 1.35, 1.80, 2.05, 2.05];

export function eraHpMult(s) {
  return ERA_HP_MULTS[eraOfStage(s)];
}

// Precomputed strictly-monotonic Stage 1–200 progression tables:
// - Stage 1 stays effortlessly winnable for a fresh 0-meta commander (walkerHp = 45, walkerDmg = 12).
// - Stages 2–10 teach the first boss pattern and add attack pressure at S5/S10.
//   eliminating early-chapter HP flattening where one gear upgrade steamrolled 5 stages.
// - Stages 11–20 ramp briskly with S15/S20 Boss milestones, transitioning smoothly across
//   Stages 21–200 while maintaining strict monotonicity for all 200 stages.
const WALKER_HP_TABLE = [0, 45];
const WALKER_DMG_TABLE = [0, 12];
const REC_ATK_TABLE = [0, 66];
const REC_POWER_TABLE = [0, 120];

{
  // v11 Rebalanced Piecewise Curve (Sprint 11 Monte Carlo verified):
  // - Eliminates S2 (1.53x -> 1.15x) & S5 (1.35x -> 1.19x) early difficulty cliffs
  // - Tames S200 walkerHp/recAtk from 1,275.14x -> ~20.52x (strictly monotonic S1..S200)
  // - Aligns cleanly with uncapped 3-pillar scaling (Gear + Universal Runes + Skills)
  let rawHp = 45;
  let rawDmg = 12;
  let rawAtk = 66;
  for (let s = 2; s <= TOTAL_STAGES; s += 1) {
    const isBoss5 = s % 5 === 0;
    let hpStep;
    if (s <= 10) {
      hpStep = 1.175 - (s - 2) * 0.004 + (isBoss5 ? 0.030 : 0);
    } else if (s <= 20) {
      hpStep = 1.118 - (s - 11) * 0.002 + (isBoss5 ? 0.024 : 0);
    } else if (s <= 50) {
      hpStep = 1.068 + (isBoss5 ? 0.015 : 0);
    } else if (s <= 100) {
      hpStep = 1.036 + (isBoss5 ? 0.012 : 0);
    } else if (s <= 150) {
      hpStep = 1.028 + (isBoss5 ? 0.010 : 0);
    } else if (s <= 200) {
      hpStep = 1.019 + (isBoss5 ? 0.008 : 0);
    } else {
      // Commander and slots are already capped. Most pressure comes from
      // the formation, exposed windows and objectives, not stat checks.
      hpStep = 1.00125;
    }
    rawHp *= hpStep;
    WALKER_HP_TABLE[s] = Math.max(WALKER_HP_TABLE[s - 1] + 1, Math.round(rawHp));

    let dmgStep;
    if (s <= 10) {
      dmgStep = 1.145 - (s - 2) * 0.004 + (isBoss5 ? 0.025 : 0);
    } else if (s <= 20) {
      dmgStep = 1.085 - (s - 11) * 0.002 + (isBoss5 ? 0.020 : 0);
    } else if (s <= 50) {
      dmgStep = 1.044 + (isBoss5 ? 0.010 : 0);
    } else if (s <= 100) {
      dmgStep = 1.0285 + (isBoss5 ? 0.008 : 0);
    } else if (s <= 150) {
      dmgStep = 1.0185 + (isBoss5 ? 0.005 : 0);
    } else if (s <= 200) {
      dmgStep = 1.0125 + (isBoss5 ? 0.004 : 0);
    } else {
      dmgStep = 1.0018;
    }
    rawDmg *= dmgStep;
    WALKER_DMG_TABLE[s] = Math.max(WALKER_DMG_TABLE[s - 1] + 1, Math.round(rawDmg));

    let atkStep;
    if (s <= 10) {
      atkStep = 1.155 - (s - 2) * 0.0035 + (isBoss5 ? 0.016 : 0);
    } else if (s <= 20) {
      atkStep = 1.106 - (s - 11) * 0.0025 + (isBoss5 ? 0.014 : 0);
    } else if (s <= 50) {
      atkStep = 1.0335 + (isBoss5 ? 0.006 : 0);
    } else if (s <= 100) {
      atkStep = 1.0195 + (isBoss5 ? 0.004 : 0);
    } else if (s <= 150) {
      atkStep = 1.0140 + (isBoss5 ? 0.003 : 0);
    } else {
      atkStep = s <= 200 ? 1.0085 : 1.0011;
    }
    rawAtk *= atkStep;
    REC_ATK_TABLE[s] = Math.max(REC_ATK_TABLE[s - 1] + 1, Math.round(rawAtk));
    REC_POWER_TABLE[s] = Math.max(
      REC_POWER_TABLE[s - 1] + 1,
      // Display only. Match the starter loadout, skill growth through
      // stage 100 and late gear procs measured in two synthetic careers.
      Math.round(REC_ATK_TABLE[s] * (1.8 + Math.min(10, s - 1) * .12
        + Math.min(100, s - 1) * .03 + Math.max(0, s - 101) * .05))
    );
  }
}

export function recAtk(s) {
  const n = clamp(Math.floor(Number(s) || 1), 1, TOTAL_STAGES);
  return REC_ATK_TABLE[n];
}

export function recPower(s) {
  const n = clamp(Math.floor(Number(s) || 1), 1, TOTAL_STAGES);
  return REC_POWER_TABLE[n];
}

export function walkerHp(s) {
  const n = clamp(Math.floor(Number(s) || 1), 1, TOTAL_STAGES);
  return WALKER_HP_TABLE[n];
}

export function walkerDmg(s) {
  const n = clamp(Math.floor(Number(s) || 1), 1, TOTAL_STAGES);
  return WALKER_DMG_TABLE[n];
}

export function gearTier(s) {
  const n = clamp(Math.floor(Number(s) || 1), 1, TOTAL_STAGES);
  return Math.min(20, Math.max(1, Math.ceil(n / STAGES_PER_CHAPTER)));
}

export function stageEnemyCount(s) {
  const n = clamp(Math.floor(Number(s) || 1), 1, TOTAL_STAGES);
  return Math.min(900, Math.round(212 + 21 * Math.pow(n - 1, 0.65)));
}

export function waveHpMult(wave) {
  const w = clamp(Math.floor(Number(wave) || 1), 1, WAVES_PER_STAGE);
  return Math.round((1 + 0.04 * (w - 1)) * 1000) / 1000;
}

// ===========================================================================
// HANDCRAFTED STAGES 1–20 & ICONIC BOSS MILESTONES (21–200)
// ===========================================================================
const HANDCRAFTED_STAGES = Object.freeze({
  1: {
    en: 'Outpost Perimeter', zh: '前哨外围',
    focusEn: 'Tutorial · Gun + Thermo + Electro', focusZh: '开荒入门 · 枪械/温压/电磁',
    summaryEn: 'The gun fires automatically. Defeat the first scout, then choose one of three upgrades.',
    summaryZh: '主炮会自动开火。击倒第一名前锋，从三张牌中选一张强化。',
    enemies: ['walker', 'twohead'],
    boss: null,
  },
  2: {
    en: 'Highway Rush', zh: '公路突袭',
    focusEn: 'Fast Swift Hyenas', focusZh: '极速鬣狗冲锋',
    summaryEn: 'Hyenas move quickly. Cover several lanes with Volley or pick them off with Burst and fire.',
    summaryZh: '鬣狗跑得快。用齐射覆盖多路，或用连发和火系逐个截住。',
    enemies: ['walker', 'hyena'],
    boss: null,
  },
  3: {
    en: 'Crossroad Swarm', zh: '路口尸群',
    focusEn: 'First Density Test', focusZh: '首次尸潮密度检验',
    summaryEn: 'Use split bullets or an area attack on the crowd. Watch for hyenas slipping past.',
    summaryZh: '用分裂子弹或范围技能清理密集步兵，别让鬣狗钻过来。',
    enemies: ['walker', 'hyena', 'twohead'],
    boss: null,
  },
  4: {
    en: 'Streetball Court', zh: '球场远袭',
    focusEn: 'First Ranged Mob (Basketball)', focusZh: '首个远程怪 · 篮球僵尸',
    summaryEn: 'Hold and drag to aim. Take out the ranged throwers when they stop.',
    summaryZh: '按住战场拖动瞄准，先清掉停步投球的远程敌人。',
    enemies: ['walker', 'hyena', 'basketball'],
    boss: null,
  },
  5: {
    en: 'First Breach', zh: '初次决战',
    focusEn: 'Boss: Corpse Ball + Heavy', focusZh: '首领：尸球首领 + 沉重僵尸',
    summaryEn: 'Heavies resist knockback. Slow them with Dry Ice and save fire attacks for the rolling boss.',
    summaryZh: '沉重僵尸挡在前方，无法击退。用干冰拖慢重兵，留温压弹对付尸球。',
    enemies: ['walker', 'hyena', 'heavy'],
    boss: 'boss_corpse_ball',
  },
  6: {
    en: 'Crow Overpass', zh: '鸦群高架',
    focusEn: 'First Flying Mob (Ground Immune)', focusZh: '首个空中单位 · 食腐鸟',
    summaryEn: 'Use the gun, Electro Pierce or wind against crows. Cars and fuel bombs miss them.',
    summaryZh: '用主炮、电磁穿刺或风系拦截食腐鸟。装甲车和燃油弹无法对空。',
    enemies: ['walker', 'crow', 'heavy'],
    boss: null,
  },
  7: {
    en: 'Sky & Court', zh: '空地交火',
    focusEn: 'Flying + Ranged Crossfire', focusZh: '空中与远程双重压制',
    summaryEn: 'Aim at ranged throwers first. Electro Pierce can cover the crows overhead.',
    summaryZh: '食腐鸟和投球手同时进攻。主炮先点杀远程，电磁穿刺对空。',
    enemies: ['walker', 'crow', 'basketball'],
    boss: null,
  },
  8: {
    en: 'Riot Barricade', zh: '盾墙街区',
    focusEn: 'First Shield Zombie (-50% Ballistic)', focusZh: '持盾僵尸 · 弹道减伤',
    summaryEn: 'Shields halve ballistic damage and cost 1 extra pierce. Electric hits deal +50% damage.',
    summaryZh: '持盾兵让弹道伤害减半，多消耗 1 点穿透。电磁穿刺和跃迁电子能打出 +50% 电伤。',
    enemies: ['walker', 'shield', 'hyena'],
    boss: null,
  },
  9: {
    en: 'Field Hospital', zh: '战地医院',
    focusEn: 'First Healer (Bandage Medic)', focusZh: '医疗僵尸 · 火伤翻倍，灼烧减疗',
    summaryEn: 'Focus the medics. Fire hits them twice as hard, and burn reduces healing.',
    summaryZh: '先打绷带兵。温压弹能打出双倍火伤，灼烧还会削弱回血。',
    enemies: ['crow', 'twohead', 'bandage'],
    boss: null,
  },
  10: {
    en: 'Wasteland Capstone', zh: '荒原终战',
    focusEn: 'Ch.1 Capstone Boss: Frenzied Corpse Ball', focusZh: '第一章终战：尸球首领·狂暴',
    summaryEn: 'Pick off the throwers first. The boss speeds up at half health. Save fire attacks for its rush.',
    summaryZh: '先清投球手。尸球半血后会加速，留火系技能压住冲锋。',
    enemies: ['walker', 'basketball', 'heavy'],
    boss: 'boss_corpse_ball',
    bossTitle: { en: 'Frenzied Corpse Ball', zh: '尸球首领·狂暴' },
    bossHpBonus: 1.15,
  },
  11: {
    en: 'Dockyard Sparks', zh: '码头电弧',
    focusEn: 'Electric-Resist Thunder Lizards', focusZh: '电抗雷蜥高速多段啃墙',
    summaryEn: 'Thunder Lizards resist Electric and shred Wall Immunity with rapid bites. Bring Ice or Fire!',
    summaryZh: '闪电蜥蜴电抗 50% 且高频啃墙破免疫，用冰/火（+50%）迅速阻截！',
    enemies: ['walker', 'heavy', 'lizard'],
    boss: null,
  },
  12: {
    en: 'Burning Pier', zh: '烈焰栈桥',
    focusEn: 'Fire-Resist Flame Zombies + Crows', focusZh: '火抗烈焰僵尸 + 空中鸦群',
    summaryEn: 'Flame Zombies resist Fire and burn your wall while Crows sweep overhead. Counter with Ice!',
    summaryZh: '火焰僵尸火抗 50% 且免疫灼烧，搭配空中食腐鸟，切冰系轻松克制。',
    enemies: ['crow', 'twohead', 'flame'],
    boss: null,
  },
  13: {
    en: 'Feral Cargo Bay', zh: '狂袭货仓',
    focusEn: 'High-Speed Multi-Hit Rush', focusZh: '双高速单位狂冲防线',
    summaryEn: 'Swift Hyenas and Thunder Lizards rush the wall relentlessly. Stack Wall Immunity & CC!',
    summaryZh: '鬣狗与雷蜥双高速冲锋，城墙压力陡增，急冻减速与防线免疫宝石立功！',
    enemies: ['walker', 'hyena', 'lizard'],
    boss: null,
  },
  14: {
    en: 'Harbor Tennis Club', zh: '海港球馆',
    focusEn: 'Anti-Gun Wall: Tennis Zombies', focusZh: '抗弹壁垒 · 网球僵尸',
    summaryEn: 'Tennis Zombies halve Gun/Ballistic DMG while pelting your wall! Use Electric skills (+50%)!',
    summaryZh: '网球僵尸弹道减伤 50% 且高频远程发球，靠电磁穿刺与跃迁电子破局！',
    enemies: ['walker', 'tennis', 'twohead'],
    boss: null,
  },
  15: {
    en: 'Glutton Wharf', zh: '暴食码头',
    focusEn: 'Boss: The Glutton (-70% Wind, +50% Energy)', focusZh: '首领：暴食者（弱能量+50%）',
    summaryEn: 'The Glutton halves debuff durations and shrugs off Wind (-70%). Melt it with High-Energy Ray & Guided Laser!',
    summaryZh: '首个机制克制首领！暴食者风抗 70% 且控时减半，高能射线与制导激光伤害 +50%！',
    enemies: ['crow', 'shield', 'heavy'],
    boss: 'boss_glutton',
  },
  16: {
    en: 'Armored Container', zh: '重甲集装箱',
    focusEn: 'Armored Zombies (6-Hit Shield)', focusZh: '护甲僵尸 · 6次免伤护盾',
    summaryEn: 'Armored Zombies spawn with 6-hit immunity shields and -50% Physical DMG. Rapid hits + Energy (+50%) break them!',
    summaryZh: '护甲僵尸自带 6 次受击护盾且物抗 50%，高频连射破盾并用能量系（+50%）收割！',
    enemies: ['hyena', 'crow', 'armored'],
    boss: null,
  },
  17: {
    en: 'Signal Beacon', zh: '信号灯塔',
    focusEn: 'Antenna + Healer + Shield Phalanx', focusZh: '远程电击 + 治疗 + 重盾方阵',
    summaryEn: 'Burn the medics first. Aim physical bullets at the zappers behind the shields.',
    summaryZh: '天线兵藏在重盾后方。火系先压制医疗兵，物理弹点杀天线兵。',
    enemies: ['antenna', 'bandage', 'shield'],
    boss: null,
  },
  18: {
    en: 'Static Quayside', zh: '静电堤岸',
    focusEn: 'Anti-Gun & Anti-Electric Trio', focusZh: '抗弹+抗电复合防线',
    summaryEn: 'Thunder Lizards, Shields, and Tennis Zombies punish pure Gun or pure Electric builds. Bring Fire, Ice & Energy!',
    summaryZh: '雷蜥、持盾与网球僵尸封锁纯枪械与纯电，切换火/冰/能量混伤破局！',
    enemies: ['lizard', 'shield', 'tennis'],
    boss: null,
  },
  19: {
    en: 'Quarantine Pier', zh: '隔离长堤',
    focusEn: 'Bandage Elite Summoner Rush', focusZh: '医疗精英召唤尸潮',
    summaryEn: 'Elite medics call in rushers. Use fire on the swarm and burn to suppress healing.',
    summaryZh: '精英绷带兵能召来幼体。用火系清理小怪，灼烧还能削弱回血。',
    enemies: ['walker', 'bandage', 'twohead'],
    boss: null,
  },
  20: {
    en: 'Abyssal Harbor', zh: '深海终港',
    focusEn: 'Freeze heals this boss. Use Electric', focusZh: '冰冻会治疗首领，优先电系',
    summaryEn: 'The Leviathan fires in threes, ignores burn and recovers 0.8% HP on freeze. Electric deals +50%.',
    summaryZh: '深海巨兽远程三连击，免疫灼烧，受冰冻时回复 0.8% 生命。电系伤害 +50%。',
    enemies: ['walker', 'basketball', 'heavy'],
    boss: 'boss_abyssal',
  },
});

// Handcrafted iconic milestones across Stages 21–200 (from #7 & #9)
const MILESTONE_OVERRIDES = Object.freeze({
  25: { boss: 'boss_glutton', enemies: ['wasp', 'shield', 'heavy'], en: 'Frozen Gorge', zh: '冰谷暴食' },
  28: { boss: 'boss_wasp_queen', enemies: ['wasp', 'crow', 'frostbeast'], en: 'Hive Above Ice', zh: '极寒蜂巢' },
  30: { boss: 'boss_troll', enemies: ['frostbeast', 'bandage', 'berserker'], en: 'Troll Glacier', zh: '巨魔冰原' },
  35: {
    boss: 'boss_harvester',
    enemies: ['armored', 'frostbeast', 'wasp'],
    en: 'Harvester Foundry', zh: '开垦者铸厂',
    focusEn: '75% physical armor · interrupt with elements', focusZh: '物理减伤 75%，用元素打断蓄力炮',
  },
  40: {
    boss: 'boss_elem_breaker',
    enemies: ['shield', 'berserker', 'antenna'],
    en: 'Nullifier Core', zh: '破元核心',
    focusEn: '75% elemental armor · use physical hits', focusZh: '元素减伤 75%，用物理打断蓄力炮',
  },
  44: { boss: 'boss_wasp_queen', enemies: ['wasp', 'crow', 'tennis'], en: 'Sky Swarm Rift', zh: '裂谷蜂潮' },
  45: {
    boss: 'boss_flame_overlord',
    enemies: ['flame', 'berserker', 'heavy'],
    en: 'Overlord Caldera', zh: '火爹熔炉',
    focusEn: '75% fire and ice armor · try Electric', focusZh: '冰火减伤 75%，电系可断蓄力炮',
  },
  46: {
    boss: null,
    enemies: ['basketball', 'tennis', 'wasp'],
    en: 'Triple Ranged Ambush', zh: '三远程狙击阵',
    focusEn: 'Signature Triple-Ranged Stage!', focusZh: '经典三远程地狱关！',
  },
  50: {
    boss: 'boss_storm_vanguard',
    enemies: ['lizard', 'antenna', 'wasp'],
    en: 'Storm Bastion', zh: '风暴要塞',
    bossHpBonus: 1.35,
    focusEn: '75% electric and energy armor · try Ice', focusZh: '电与能量减伤 75%，冰系可断炮',
  },
  52: { boss: 'boss_abyssal', enemies: ['burrower', 'basketball', 'shield'] },
  53: { boss: 'boss_troll', enemies: ['splitter', 'bandage', 'frostbeast'] },
  54: {
    boss: 'boss_warden',
    enemies: ['armored', 'shield', 'tennis'],
    en: 'Iron Fortress Gate', zh: '看守者铁壁',
    focusEn: '65% ballistic armor · try Ice Storm', focusZh: '看守者弹道减伤 65%，试试冰暴',
  },
  55: { boss: 'boss_harvester', enemies: ['splitter', 'frostbeast', 'wasp'] },
  57: { boss: 'boss_elem_breaker', enemies: ['burrower', 'armored', 'berserker'] },
  59: { boss: 'boss_storm_vanguard', enemies: ['lizard', 'crow', 'splitter'] },
  60: { boss: 'boss_flame_overlord', enemies: ['flame', 'splitter', 'heavy'] },
  62: { boss: 'boss_warden', enemies: ['shield', 'tennis', 'bandage'] },
  63: { boss: 'boss_harvester', enemies: ['frostbeast', 'burrower', 'wasp'] },
  66: { boss: 'boss_elem_breaker', enemies: ['berserker', 'armored', 'antenna'] },
  68: { boss: 'boss_wasp_queen', enemies: ['wasp', 'crow', 'burrower'] },
  69: { boss: 'boss_flame_overlord', enemies: ['flame', 'frostbeast', 'splitter'] },
  73: { boss: 'boss_harvester', enemies: ['armored', 'wasp', 'burrower'] },
  74: { boss: 'boss_elem_breaker', enemies: ['shield', 'berserker', 'splitter'] },
  81: { boss: 'boss_elem_breaker', enemies: ['frostbeast', 'armored', 'antenna'] },
  83: { boss: 'boss_harvester', enemies: ['burrower', 'wasp', 'berserker'] },
  86: { boss: 'boss_flame_overlord', enemies: ['flame', 'bandage', 'frostbeast'] },
  91: { boss: 'boss_flame_overlord', enemies: ['flame', 'berserker', 'wasp'] },
  99: { boss: 'boss_flame_overlord', enemies: ['flame', 'frostbeast', 'burrower'] },
  100: {
    boss: 'boss_chaos_maker',
    enemies: ['frostbeast', 'wasp', 'bandage'],
    en: 'Chaos Nexus', zh: '混沌中枢',
    bossTitle: { en: 'Chaos Maker', zh: '混沌制造者' },
    focusEn: 'Stage 100 S+ Boss: Summons on hit, Immune ALL CC!',
    focusZh: '第 100 关 S+ 终极首领：全免控且受击召唤！',
  },
  115: { boss: 'boss_wasp_queen', enemies: ['wasp', 'crow', 'frostbeast'] },
  150: {
    boss: 'boss_chaos_maker',
    enemies: ['frostbeast', 'bandage', 'burrower'],
    en: 'Void Sovereign Rift', zh: '虚空混沌二阶',
    bossTitle: { en: 'Chaos Maker II', zh: '混沌制造者·二阶' },
    bossHpBonus: 1.2,
    focusEn: 'Use physical hits to clear the Chaos Maker’s summons',
    focusZh: '混沌制造者免控，物理弹穿透召唤群',
  },
  165: { boss: 'boss_wasp_queen', enemies: ['wasp', 'tennis', 'frostbeast'] },
  174: {
    boss: 'boss_flame_overlord',
    enemies: ['flame', 'frostbeast', 'wasp'],
    en: 'Inferno Despair Wall', zh: '174关·火爹绝望壁垒',
    bossTitle: { en: 'Infernal Flame Overlord', zh: '烈焰掌控者·绝望之壁' },
    bossHpBonus: 1.25,
    focusEn: 'Fire and ice deal 75% less to the Overlord',
    focusZh: '烈焰掌控者抵挡 75% 冰火伤害',
  },
  200: {
    boss: 'boss_chaos_maker',
    enemies: ['frostbeast', 'wasp', 'berserker'],
    en: 'Temple of Final Chaos', zh: '破败神庙·终焉之战',
    bossTitle: { en: 'Final Chaos Maker', zh: '终焉混沌制造者' },
    bossHpBonus: 1.5,
    focusEn: 'Defeat the Chaos Maker to open Iron Customs',
    focusZh: '击破混沌制造者，开启铁潮海关',
  },
});

const ERA_POOLS = Object.freeze({
  2: {
    core: ['walker', 'twohead', 'hyena', 'heavy', 'flame', 'lizard'],
    tactical: ['wasp', 'crow', 'basketball', 'tennis', 'antenna', 'shield', 'armored'],
    specialist: ['frostbeast', 'berserker', 'bandage', 'armored', 'shield', 'wasp'],
  },
  3: {
    core: ['twohead', 'heavy', 'flame', 'lizard', 'splitter', 'burrower'],
    tactical: ['wasp', 'crow', 'tennis', 'antenna', 'shield', 'armored'],
    specialist: ['frostbeast', 'berserker', 'bandage', 'splitter', 'burrower'],
  },
  4: {
    core: ['heavy', 'flame', 'lizard', 'splitter', 'burrower', 'armored'],
    tactical: ['wasp', 'tennis', 'antenna', 'shield', 'crow'],
    specialist: ['frostbeast', 'berserker', 'bandage', 'burrower', 'splitter'],
  },
  5: {
    core: ['armored', 'flame', 'lizard', 'splitter', 'burrower', 'heavy'],
    tactical: ['wasp', 'tennis', 'antenna', 'shield'],
    specialist: ['frostbeast', 'berserker', 'bandage', 'burrower', 'splitter'],
  },
});

const ERA_BOSS_ROTATION = Object.freeze({
  3: ['boss_glutton', 'boss_abyssal', 'boss_troll', 'boss_warden', 'boss_harvester', 'boss_elem_breaker', 'boss_storm_vanguard', 'boss_flame_overlord', 'boss_wasp_queen'],
  4: ['boss_harvester', 'boss_elem_breaker', 'boss_flame_overlord', 'boss_warden', 'boss_abyssal', 'boss_storm_vanguard', 'boss_wasp_queen', 'boss_troll'],
  5: ['boss_flame_overlord', 'boss_harvester', 'boss_elem_breaker', 'boss_warden', 'boss_abyssal', 'boss_storm_vanguard', 'boss_wasp_queen', 'boss_chaos_maker'],
});

const STAGE_SUFFIX_EN = [
  'Vanguard', 'Breach', 'Crossfire', 'Siege', 'Deadlock',
  'Onslaught', 'Peril', 'Storm', 'Gauntlet', 'Reckoning',
];
const STAGE_SUFFIX_ZH = [
  '前沿', '突围', '交火', '围城', '死守',
  '狂袭', '险境', '风暴', '试炼', '决战',
];

const specCache = new Map();
const phasesCache = new Map();
const expeditionCache = new Map();

export function stageId(num) {
  const n = clamp(Math.floor(Number(num) || 1), 1, TOTAL_STAGES);
  return `stage_${n}`;
}
export const stageIdFor = stageId;

export function stageNumber(idOrNum) {
  if (typeof idOrNum === 'number' && Number.isFinite(idOrNum)) {
    const n = Math.floor(idOrNum);
    return n >= 1 && n <= TOTAL_STAGES ? n : 0;
  }
  if (typeof idOrNum !== 'string') return 0;
  const m = /^stage_(\d+)$/.exec(idOrNum);
  if (!m) return 0;
  const n = Number(m[1]);
  return n >= 1 && n <= TOTAL_STAGES ? n : 0;
}

export function isExpedition(id) {
  return stageNumber(id) > 0;
}

export function nextStageId(idOrNum) {
  const n = stageNumber(idOrNum);
  if (n <= 0 || n >= TOTAL_STAGES) return null;
  return `stage_${n + 1}`;
}

export function getChapterForStage(idOrNum) {
  const n = clamp(stageNumber(idOrNum) || 1, 1, TOTAL_STAGES);
  const idx = Math.floor((n - 1) / STAGES_PER_CHAPTER);
  return CHAPTERS[idx];
}

function pickUnique(pool, rng, excludeSet) {
  const filtered = pool.filter((k) => !excludeSet.has(k));
  const list = filtered.length > 0 ? filtered : pool;
  const chosen = list[Math.floor(rng() * list.length)];
  excludeSet.add(chosen);
  return chosen;
}

function resolveStageBoss(n, era, rng) {
  if (Object.prototype.hasOwnProperty.call(MILESTONE_OVERRIDES, n)) {
    return MILESTONE_OVERRIDES[n].boss ?? null;
  }
  if (era === 2) return null; // All Era 2 bosses (25, 28, 30, 35, 40, 44, 45, 50) are explicitly pinned
  if (era === 3) {
    // Boss every 3-4 stages in Era 3
    if (n % 4 === 0 || n === 77 || n === 89 || n === 95) {
      const rot = ERA_BOSS_ROTATION[3];
      return rot[(n + Math.floor(rng() * rot.length)) % rot.length];
    }
    return null;
  }
  if (era === 4) {
    // Boss every 2-3 stages in Era 4
    if (n % 3 === 0 || n % 5 === 0) {
      const rot = ERA_BOSS_ROTATION[4];
      return rot[(n * 3 + Math.floor(rng() * 3)) % rot.length];
    }
    return null;
  }
  // Era 5 (151-200): Boss every 2 stages
  if (n % 2 === 0) {
    const rot = ERA_BOSS_ROTATION[5];
    return rot[(Math.floor(n / 2) + Math.floor(rng() * 2)) % rot.length];
  }
  return null;
}

function buildStageSpec(n) {
  const chapter = getChapterForStage(n);
  const era = eraOfStage(n);
  const rng = createSeededRng(hashSeed(`stage_spec_${n}`));

  const hc = era === 6 ? buildFrontierSpec(n, chapter) : HANDCRAFTED_STAGES[n] || null;
  const mo = MILESTONE_OVERRIDES[n] || null;

  let enemies;
  let boss = null;
  let bossTitle = null;
  let bossHpBonus = 1.0;
  let shortEn;
  let shortZh;
  let focusEn;
  let focusZh;
  let summaryEn;
  let summaryZh;
  let advice;

  if (hc) {
    enemies = hc.enemies.slice();
    boss = hc.boss;
    bossTitle = hc.bossTitle || (boss ? ENEMIES[boss].name : null);
    bossHpBonus = hc.bossHpBonus ?? 1.0;
    shortEn = hc.en;
    shortZh = hc.zh;
    focusEn = hc.focusEn;
    focusZh = hc.focusZh;
    summaryEn = hc.summaryEn;
    summaryZh = hc.summaryZh;
    advice = hc.frontier || getStageAdvice(n, enemies, boss);
  } else {
    boss = resolveStageBoss(n, era, rng);
    bossTitle = mo?.bossTitle || (boss ? ENEMIES[boss].name : null);
    bossHpBonus = mo?.bossHpBonus ?? (n >= 151 ? 1.15 : n >= 101 ? 1.08 : 1.0);

    if (mo?.enemies) {
      enemies = mo.enemies.slice();
    } else {
      const pool = ERA_POOLS[era];
      const used = new Set();
      const a = pickUnique(pool.core, rng, used);
      const b = pickUnique(pool.tactical, rng, used);
      const c = pickUnique(pool.specialist, rng, used);
      enemies = [a, b, c];
    }

    const slotInChap = (n - 1) % STAGES_PER_CHAPTER;
    shortEn = mo?.en || `${chapter.shortName.en} ${STAGE_SUFFIX_EN[slotInChap]}`;
    shortZh = mo?.zh || `${chapter.shortName.zh}·${STAGE_SUFFIX_ZH[slotInChap]}`;

    advice = getStageAdvice(n, enemies, boss);
    focusEn = mo?.focusEn || advice.hint.en;
    focusZh = mo?.focusZh || advice.hint.zh;
    summaryEn = (boss ? bossTitle.en : chapter.shortName.en) + ' · ' + advice.hint.en + '.';
    summaryZh = (boss ? bossTitle.zh : chapter.shortName.zh) + ' · ' + advice.hint.zh + '。';
    if (n === 57) {
      summaryEn = 'Keep physical bullets for the boss. Freeze burrowers as they surface or stop a charging berserker with Dry Ice.';
      summaryZh = '保留物理弹打首领。掘地虫出土时可用冰冻拦截，电锯狂暴时干冰能打断冲锋。';
    } else if (n === 66) {
      summaryEn = 'Freeze berserkers, strip shields with Burst, then keep physical bullets for +50% against the boss.';
      summaryZh = '用干冰阻止电锯冲锋，主炮连发快速拆盾。保留物理弹对付元素破解者，伤害提高 50%。';
    } else if (n === 200) {
      summaryEn = 'Use fire on the frost beasts and wasps. Freeze charging berserkers, then aim through the summoned pack at the Chaos Maker.';
      summaryZh = '霜兽和毒蜂都怕火，干冰拦住电锯冲锋。混沌制造者会召唤尸群，保留穿透弹瞄准首领。';
    } else if (n === 35 || n === 40 || n === 45 || n === 50) {
      summaryEn = focusEn + '. Stop the charge with three unresisted hits or Overdrive. Deal +25% damage for 3s.';
      summaryZh = focusZh + '。蓄力时用不受抗性减伤的攻击直击首领三次，或启动超载。打断后首领在 3 秒内受到的伤害提高 25%。';
    }
  }
  const wHp = walkerHp(n);
  const wDmg = walkerDmg(n);
  const rAtk = recAtk(n);
  const rPow = recPower(n);
  const gTier = gearTier(n);
  const totalCount = stageEnemyCount(n);

  const spec = {
    id: `stage_${n}`,
    stage: n,
    chapter: chapter.id,
    chapterIndex: chapter.index,
    era,
    biome: chapter.biome,
    palette: chapter.palette,
    wavesCount: WAVES_PER_STAGE,
    ...(hc?.frontier ? { frontier: hc.frontier } : {}),
    advice,
    minutes: 4,
    xpPace: Math.round((1.0 + n * 0.008) * 100) / 100,
    boss,
    hasBoss: Boolean(boss),
    bossTitle,
    bossHpBonus,
    enemies,
    allEnemyKinds: boss ? [...enemies, boss] : enemies.slice(),
    recAtk: rAtk,
    recPower: rPow,
    walkerHp: wHp,
    walkerDmg: wDmg,
    gearTier: gTier,
    totalEnemyCount: totalCount,
    dualEliteWave10: n >= 51,
    dualEliteWave15: n >= 101,
    firstClearBonus: Math.round(80 + n * 35 + n * n * 0.6),
    shortName: { en: shortEn, zh: shortZh },
    name: { en: `Stage ${n} · ${shortEn}`, zh: `第 ${n} 关 · ${shortZh}` },
    focus: { en: focusEn, zh: focusZh },
    summary: { en: summaryEn, zh: summaryZh },
  };

  return freezeDeep(spec);
}

/**
 * Lazily builds and caches the lightweight Stage Spec for a single stage.
 * Never builds 20-wave spawn schedules until getStagePhases() is called.
 */
export function getStageSpec(idOrNum) {
  const n = stageNumber(idOrNum);
  if (n <= 0) return null;
  let cached = specCache.get(n);
  if (!cached) {
    cached = buildStageSpec(n);
    specCache.set(n, cached);
  }
  return cached;
}

// 20-wave relative density weights (breathable W1-7 warm-up, massive W8-20 horde tsunami with W10/W15/W18 surges!)
const WAVE_WEIGHTS = Object.freeze([
  0.26, 0.30, 0.36, 0.42, 0.48, // W1-W5 (brisk early build formation, W5 Elite)
  0.56, 0.68, 1.15, 1.30, 1.46, // W6-W10 (W8 horde ramp explodes, W10 Surge + Elite!)
  1.44, 1.62, 1.80, 1.98, 2.04, // W11-W15 (escalating swarms, W15 Major Surge + Elite!)
  2.22, 2.44, 2.86, 2.60, 2.12, // W16-W20 (W18 Mega Horde Surge, W19-20 Climax + Boss!)
]);
const WAVE_WEIGHT_SUM = WAVE_WEIGHTS.reduce((a, b) => a + b, 0);

function pickEliteModifiers(stageNum, waveNum, rng, count) {
  if (count <= 0) return [];
  const mods = [];
  const used = new Set();
  for (let i = 0; i < count; i += 1) {
    const idx = Math.floor(rng() * ELITE_MODIFIER_IDS.length);
    const pick = ELITE_MODIFIER_IDS[idx];
    if (!used.has(pick)) {
      used.add(pick);
      mods.push(pick);
    }
  }
  return mods;
}

function makeGroup(kind, count, interval, delay, stageNum, waveNum, opts = {}) {
  const def = ENEMIES[kind];
  const wMult = waveHpMult(waveNum);
  const wHp = walkerHp(stageNum);
  const wDmg = walkerDmg(stageNum);
  const hp = opts.hp ?? Math.max(1, Math.round(wHp * def.hpMult * wMult * (opts.hpMultOverride ?? 1)));
  const damage = opts.damage ?? Math.max(1, Math.round(wDmg * def.damageMult * (opts.dmgMultOverride ?? 1)));
  const speedScale = Math.round((opts.speedScale ?? (1 + Math.min(0.28, (stageNum - 1) * 0.0014))) * 1000) / 1000;
  return {
    kind,
    count: Math.max(1, Math.round(count)),
    interval: Math.round(Math.max(0, interval) * 100) / 100,
    delay: Math.round(Math.max(0, delay) * 100) / 100,
    hp,
    damage,
    healthScale: Math.round((hp / Math.max(1, def.hp)) * 1000) / 1000,
    speedScale,
    isElite: Boolean(opts.isElite),
    isBoss: Boolean(opts.isBoss),
    eliteModifiers: opts.eliteModifiers || [],
    dropsRoulette: Boolean(opts.dropsRoulette),
    exact: Boolean(opts.exact || opts.isElite || opts.isBoss),
  };
}

// Match the opening draft to the roster's XP scale, including its
// projected elites. The player earns this XP only on a real kill.
function firstPickXp(spec) {
  const avgXp = spec.enemies.reduce((sum, id) => sum + ENEMIES[id].xp, 0) / spec.enemies.length;
  return Math.ceil((spec.totalEnemyCount + 85) * avgXp / 410);
}

// Dense late-stage rosters can otherwise spend 20+ seconds firing into
// shielded tanks with no first draft. Trade a few existing spawns for
// wounded scouts. They must be intercepted to earn their extra experience.
function leadWithScouts(spec, wave, groups) {
  const count = wave === 1 ? 1 : 2;
  const scoutKind = spec.enemies
    .filter((id) => id !== 'burrower' && id !== 'berserker')
    .sort((a, b) => ENEMIES[b].speed - ENEMIES[a].speed)[0];
  if (!scoutKind || groups[0].count <= count) return;
  const scout = makeGroup(scoutKind, count, count === 1 ? 0 : 0.35, 0, spec.stage, wave, {
    hp: Math.round(spec.recAtk * 1.3) * (count === 1 ? 1 : 3),
    speedScale: 1.48,
    exact: true,
  });
  scout.scoutXp = firstPickXp(spec);
  scout.laneX = ARENA.heroX + (wave === 1 ? 0 : wave === 2 ? -34 : 34);
  groups[0].count -= count;
  for (const g of groups) g.delay += 0.75;
  groups.unshift(scout);
}

function buildStagePhases(n) {
  const spec = getStageSpec(n);
  const rng = createSeededRng(hashSeed(`stage_waves_${n}`));
  const primary = spec.enemies[0] || 'walker';
  const secondary = spec.enemies[1] || primary;
  const tertiary = spec.enemies[2] || secondary;
  const totalRegular = spec.totalEnemyCount;
  const wHp = spec.walkerHp;
  const wDmg = spec.walkerDmg;

  const phases = [];
  let cursor = 0.5;
  // Era 1 (S1-20) stays snappy while Era 2-5 (500-870 dense zombies) add modest max-hold breathing room for AOE CDs
  const lateEraPad = n <= 20 ? 0 : n <= 50 ? 0.9 : 1.5;

  for (let w = 1; w <= WAVES_PER_STAGE; w += 1) {
    const isEliteWave = w === 5 || w === 10 || w === 15;
    const isSurgeWave = w === 10 || w === 15 || w === 18;
    const isDualElite = (w === 10 && n >= 51) || (w === 15 && n >= 101);
    const isBossWave = w === 20 && Boolean(spec.boss);
    const isFinalWave = w === 20;

    const baseDuration = isBossWave
      ? 10.5
      : isFinalWave
        ? 8.0
        : w === 1
          ? 5.5
          : w === 2
            ? 8.0
            : w === 3 || w === 4
              ? 4.8
              : w === 19
                ? 5.5
                : isEliteWave
                  ? 6.4
                  : w === 18
                    ? 6.5
                    : w <= 7
                      ? 4.8
                      : 5.2;
    const duration = Math.round((baseDuration + (w >= 5 ? lateEraPad : lateEraPad * 0.35)) * 10) / 10;
    const from = Math.round(cursor * 10) / 10;
    const until = Math.round((cursor + duration) * 10) / 10;
    cursor = until;

    const waveTotal = Math.max(4, Math.round((totalRegular * WAVE_WEIGHTS[w - 1]) / WAVE_WEIGHT_SUM));
    const groups = [];
    const span = (n === 1 && w === 1)
      ? 3.2
      : w === 2
        ? 3.8
        : w <= 4
          ? 2.3
          : isFinalWave
            ? 3.4
            : isSurgeWave
              ? 3.0
              : 2.5;

    if (w <= 4) {
      // Waves 1-4: Warm-up & early build formation
      const c1 = Math.max(2, Math.round(waveTotal * 0.65));
      const c2 = Math.max(1, waveTotal - c1);
      const opener = n <= 2 && w === 1;
      if (opener) {
        // The first target takes several readable shots. It gives normal
        // walker XP and replaces a regular spawn, even after a restart.
        const runner = makeGroup(primary, 1, 0, 0, n, w, {
          hp: n === 1 ? 16 : 20, speedScale: 1.6, exact: true,
        });
        runner.laneX = ARENA.heroX;
        groups.push(runner);
        // Let even a gun-only first pick get a second upgrade in sight
        // of the same lane before the tougher two-headed unit gets close.
        const followers = makeGroup(primary, c1 - 1, span / c1, n === 1 ? 1.85 : 1.2, n, w,
          n === 1 ? { hp: 29, speedScale: 1.16 } : {});
        if (n === 1) followers.laneX = ARENA.heroX;
        groups.push(followers);
      } else {
        groups.push(makeGroup(primary, c1, span / Math.max(1, c1), 0, n, w));
      }
      if (w >= 2 || secondary !== primary) {
        const delay = opener ? (n === 1 ? 2.5 : 1.7) : 1.1;
        groups.push(makeGroup(secondary, c2, span / Math.max(1, c2), delay, n, w));
      }
      if (w === 4 && tertiary !== secondary) {
        groups.push(makeGroup(tertiary, Math.max(1, Math.round(waveTotal * 0.25)), 1.2, 2.0, n, w));
      }
    } else if (isEliteWave) {
      // Waves 5, 10, 15: Elite Spawn (+ Supply Roulette drop!) + dense escort swarm
      const eliteWalkMult = w === 5 ? 14 : w === 10 ? 18 : 22;
      // Hang a drop pod from a real flyer. Keep the original elite HP
      // budget, roulette and wave size, including a possible ground escort.
      const eliteKind = spec.frontier?.id === 'airlift' && n >= 334
        ? spec.enemies[0] : w === 5 ? secondary : w === 10 ? tertiary : (spec.enemies[2] || primary);
      const eliteCount = isDualElite ? 2 : 1;
      const modCount = n >= 151 ? 2 : n >= 51 ? 1 : 0;

      for (let eIdx = 0; eIdx < eliteCount; eIdx += 1) {
        const kindForElite = eIdx === 0 ? eliteKind : (secondary === eliteKind ? primary : secondary);
        const mods = pickEliteModifiers(n, w + eIdx * 7, rng, modCount);
        const perEliteScale = isDualElite ? 0.82 : 1.0;
        const eliteHp = Math.round(wHp * eliteWalkMult * waveHpMult(w) * perEliteScale);
        const eliteDmg = Math.round(wDmg * ENEMIES[kindForElite].damageMult * 1.9);
        groups.push(
          makeGroup(kindForElite, 1, 0, eIdx * 1.2, n, w, {
            hp: eliteHp,
            damage: eliteDmg,
            isElite: true,
            eliteModifiers: mods,
            dropsRoulette: eIdx === 0,
            exact: true,
          })
        );
      }

      // Escort swarm (split across all 3 archetypes on W10/W15 horde surges!)
      if (w >= 10) {
        const c1 = Math.max(4, Math.round(waveTotal * 0.42));
        const c2 = Math.max(3, Math.round(waveTotal * 0.34));
        const c3 = Math.max(2, waveTotal - c1 - c2);
        groups.push(makeGroup(primary, c1, span / c1, 0.3, n, w));
        groups.push(makeGroup(secondary, c2, span / c2, 0.7, n, w));
        groups.push(makeGroup(tertiary, c3, span / c3, 1.1, n, w));
      } else {
        const c1 = Math.max(3, Math.round(waveTotal * 0.55));
        const c2 = Math.max(2, waveTotal - c1);
        groups.push(makeGroup(primary, c1, span / c1, 0.5, n, w));
        groups.push(makeGroup(secondary, c2, span / c2, 1.2, n, w));
      }
    } else if (isFinalWave) {
      // Wave 20: Final Boss (on Boss stages) OR Mega-Elite Pack (non-Boss stages) + Climax Swarm
      if (isBossWave) {
        const bossDef = ENEMIES[spec.boss];
        const bossHp = Math.round(wHp * bossDef.hpMult * (spec.bossHpBonus || 1) * waveHpMult(20));
        const bossDmg = Math.round(wDmg * bossDef.damageMult);
        groups.push(
          makeGroup(spec.boss, 1, 0, 0.5, n, 20, {
            hp: bossHp,
            damage: bossDmg,
            isBoss: true,
            exact: true,
          })
        );
      } else {
        // Non-Boss Stage Finale: Dual Mega-Elites (24× Walker HP)
        const modCount = n >= 101 ? 2 : n >= 21 ? 1 : 0;
        for (let eIdx = 0; eIdx < 2; eIdx += 1) {
          const megaKind = eIdx === 0 ? tertiary : secondary;
          const mods = pickEliteModifiers(n, 20 + eIdx * 11, rng, modCount);
          const megaHp = Math.round(wHp * 24 * waveHpMult(20));
          const megaDmg = Math.round(wDmg * ENEMIES[megaKind].damageMult * 2.2);
          groups.push(
            makeGroup(megaKind, 1, 0, 0.4 + eIdx * 1.2, n, 20, {
              hp: megaHp,
              damage: megaDmg,
              isElite: true,
              eliteModifiers: mods,
              dropsRoulette: false,
              exact: true,
            })
          );
        }
      }
      const c1 = Math.max(4, Math.round(waveTotal * 0.45));
      const c2 = Math.max(3, Math.round(waveTotal * 0.30));
      const c3 = Math.max(2, waveTotal - c1 - c2);
      groups.push(makeGroup(primary, c1, span / c1, 0.6, n, 20));
      groups.push(makeGroup(secondary, c2, span / c2, 1.2, n, 20));
      groups.push(makeGroup(tertiary, c3, span / c3, 1.8, n, 20));
    } else {
      // Standard ramp & climax swarm waves (W6-9, W11-14, W16-19)
      const ratioPrimary = w <= 9 ? 0.46 : w <= 14 ? 0.40 : 0.35;
      const ratioSecondary = w <= 9 ? 0.32 : 0.33;
      const c1 = Math.max(2, Math.round(waveTotal * ratioPrimary));
      const c2 = Math.max(2, Math.round(waveTotal * ratioSecondary));
      const c3 = Math.max(1, waveTotal - c1 - c2);
      const stagger = w >= 8 ? 0.45 : 0.75;
      groups.push(makeGroup(primary, c1, span / c1, 0, n, w));
      groups.push(makeGroup(secondary, c2, span / c2, stagger, n, w));
      groups.push(makeGroup(tertiary, c3, span / c3, stagger * 2, n, w));
    }

    const frontierRule = spec.frontier
      ? arrangeFrontierWave(spec, w, groups, makeGroup, waveHpMult) : null;
    if (n >= 101 && n <= 200 && w <= 4) {
      // Approach down the center, then left and right. The gun can pierce
      // the first two lines while the player builds area damage.
      for (const g of groups) g.laneX = w <= 2 ? ARENA.heroX : w === 3 ? 108 : 252;
    }
    if (n === 200 && w >= 5 && w <= 8) {
      // The wasps expose a lane before the pierce-blocking herd arrives.
      // Alternate sides without changing HP, XP or the enemy budget.
      const lane = w % 2 === 0 ? 150 : 210;
      for (const group of groups) {
        if (group.isElite) continue;
        group.laneX = lane + (group.kind === 'wasp' ? 12 : -8);
        if (group.kind === 'frostbeast') group.delay += .8;
      }
    }
    if ((n >= 51 && w === 1) || (n >= 151 && (w === 2 || w === 4))) {
      leadWithScouts(spec, w, groups);
    }
    const waveName = isBossWave
      ? { en: `Wave 20 · Boss: ${spec.bossTitle.en}`, zh: `第 20 波 · 首领：${spec.bossTitle.zh}` }
      : isFinalWave
        ? { en: 'Wave 20 · Final Assault', zh: '第 20 波 · 终局总攻' }
        : isDualElite
          ? { en: `Wave ${w} · Dual Elite Surge`, zh: `第 ${w} 波 · 双精英尸潮` }
          : isEliteWave
            ? { en: `Wave ${w} · Elite Supply Drop`, zh: `第 ${w} 波 · 精英空投` }
            : isSurgeWave
              ? { en: `Wave ${w} · HORDE SURGE`, zh: `第 ${w} 波 · 尸潮暴走` }
              : { en: `Wave ${w} / 20`, zh: `第 ${w} / 20 波` };

    phases.push({
      id: `s${n}-w${w}`,
      wave: w,
      from,
      until,
      every: duration,
      isEliteWave,
      isSurgeWave,
      isDualElite,
      isBossWave,
      isFinalWave,
      horde: isSurgeWave || isEliteWave || w >= 16,
      name: waveName,
      groups,
      ...(w === 1 && n >= 10 && n <= 50
        ? { openingScout: { xp: firstPickXp(spec), maxHp: Math.round(spec.recAtk * 2.2) } } : {}),
      ...(frontierRule ? { frontierRule } : {}),
    });
  }

  return freezeDeep(phases);
}

/**
 * Lazily builds and caches the 20-wave phase array for a single stage.
 */
export function getStagePhases(idOrNum) {
  const n = stageNumber(idOrNum);
  if (n <= 0) return null;
  let cached = phasesCache.get(n);
  if (!cached) {
    cached = buildStagePhases(n);
    phasesCache.set(n, cached);
  }
  return cached;
}

/**
 * Compatibility helper returning a stage object whose `.phases` property
 * is lazily evaluated via getStagePhases() on first access.
 */
export function getExpedition(idOrNum) {
  const n = stageNumber(idOrNum);
  if (n <= 0) return null;
  let entry = expeditionCache.get(n);
  if (!entry) {
    const spec = getStageSpec(n);
    entry = Object.create(spec, {
      phases: {
        enumerable: true,
        configurable: false,
        get() {
          return getStagePhases(n);
        },
      },
    });
    Object.freeze(entry);
    expeditionCache.set(n, entry);
  }
  return entry;
}

const lazyStageProxyHandler = {
  get(target, prop, receiver) {
    if (typeof prop === 'string' && isExpedition(prop)) {
      return getExpedition(prop);
    }
    return Reflect.get(target, prop, receiver);
  },
  has(_target, prop) {
    return typeof prop === 'string' && isExpedition(prop);
  },
  ownKeys() {
    return STAGE_ORDER.slice();
  },
  getOwnPropertyDescriptor(_target, prop) {
    if (typeof prop === 'string' && isExpedition(prop)) {
      return {
        enumerable: true,
        configurable: true,
        get() {
          return getExpedition(prop);
        },
      };
    }
    return undefined;
  },
};

export const EXPEDITIONS = new Proxy({}, lazyStageProxyHandler);
export const STAGES = EXPEDITIONS;

// ===========================================================================
// CAMPAIGN PROGRESS HELPERS (Profile v4 + Legacy v3 compatibility)
// ===========================================================================
const earnedStars = value => Number.isInteger(value) && value >= 1 && value <= 3 ? value : 0;

/** Count one real result per stage. Old and canonical keys can coexist
 * after migration. A progress high-water mark is never proof of a star. */
export function getRecordedStars(profile, stage) {
  const n = typeof stage === 'string' ? stageNumber(stage) : stage;
  if (!Number.isInteger(n) || n < 1 || n > TOTAL_STAGES) return 0;
  const id = STAGE_ORDER[n - 1];
  if (profile?.campaign && typeof profile.campaign === 'object') {
    const map = profile.campaign.stars;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return 0;
    return Math.max(
      Object.hasOwn(map, id) ? earnedStars(map[id]) : 0,
      Object.hasOwn(map, n) ? earnedStars(map[n]) : 0,
    );
  }
  const records = profile?.expeditions;
  if (!records || typeof records !== 'object' || Array.isArray(records)) return 0;
  return Math.max(
    Object.hasOwn(records, id) ? earnedStars(records[id]?.stars) : 0,
    Object.hasOwn(records, n) ? earnedStars(records[n]?.stars) : 0,
  );
}

export function stageClearRecord(profile, idOrNum) {
  const n = stageNumber(idOrNum);
  if (n <= 0) return { clears: 0, stars: 0, bestTime: null };
  const id = STAGE_ORDER[n - 1];
  const stars = getRecordedStars(profile, n);
  const campaign = profile?.campaign;
  if (campaign && typeof campaign === 'object') {
    const first = campaign.firstCleared;
    const cleared = first?.[id] === true || first?.[n] === true || stars > 0
      || (Number.isInteger(campaign.highestCleared) && n <= campaign.highestCleared);
    return { clears: Number(cleared), stars, bestTime: null };
  }
  const rec = profile?.expeditions?.[id] ?? profile?.expeditions?.[n];
  const clears = Number.isFinite(rec?.clears) ? Math.max(0, Math.floor(rec.clears)) : 0;
  const bestTime = Number.isFinite(rec?.bestTime) ? rec.bestTime : null;
  return { clears: Math.max(clears, Number(stars > 0)), stars, bestTime };
}

export function highestClearedStage(profile) {
  if (profile?.campaign && Number.isFinite(profile.campaign.highestCleared)) {
    return clamp(Math.floor(profile.campaign.highestCleared), 0, TOTAL_STAGES);
  }
  let highest = 0;
  for (let n = 1; n <= TOTAL_STAGES; n += 1) {
    if (stageClearRecord(profile, n).clears > 0) highest = n;
  }
  return highest;
}

export function highestUnlockedStage(profile) {
  return Math.min(TOTAL_STAGES, highestClearedStage(profile) + 1);
}

export function highestUnlockedStageId(profile) {
  return `stage_${highestUnlockedStage(profile)}`;
}

export function isStageUnlocked(profile, idOrNum) {
  const n = stageNumber(idOrNum);
  if (n <= 0) return false;
  return n <= highestUnlockedStage(profile);
}

export function totalStarsEarned(profile) {
  let sum = 0;
  for (let n = 1; n <= TOTAL_STAGES; n++) sum += getRecordedStars(profile, n);
  return sum;
}

export function chapterStarsEarned(profile, chapterIdOrIndex) {
  const ch = CHAPTERS.find((c) => c.id === chapterIdOrIndex || c.index === chapterIdOrIndex);
  if (!ch) return 0;
  let sum = 0;
  for (let n = ch.stageStart; n <= ch.stageEnd; n += 1) {
    sum += getRecordedStars(profile, n);
  }
  return sum;
}
