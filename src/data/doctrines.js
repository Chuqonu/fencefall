// Branch order and IDs are part of the v4 profile format. Append rather than reorder.
import { freezeDeep } from '../shared.js';

const text = (zh, en) => ({ zh, en });
const choice = (zh, en, zhDesc, enDesc) => ({
  name: text(zh, en),
  description: text(zhDesc, enDesc),
});

export const FRONTIER_START = 201;
export const DOCTRINE_GATES = freezeDeep([
  { required: 1, unlockStage: 5 },
  { required: 4, unlockStage: 25 },
  { required: 10, unlockStage: 80 },
  { required: 3, unlockStage: 240, frontierOnly: true },
]);

// The first card on the initial draw is biased, never auto-picked. A reroll is a clean break.
export const DOCTRINES = freezeDeep({
  breach: {
    id: 'breach',
    icon: 'gun',
    name: text('破阵', 'Breach'),
    description: text('主炮多穿透 1 个目标，每发破 2 层护盾。主动技能直伤 −10%。',
      'Gun pierces one more foe and strips 2 shields per hit. Direct skill damage −10%.'),
    goal: text('主炮命中 60 轮并通关（0.2 秒计 1 轮）', 'Clear with 60 gun hits (one per 0.2s)'),
    target: 60,
    skills: ['gun', 'armored_car', 'high_energy_ray'],
    firstCards: ['gun_volley', 'gun_burst', 'gun_dmg_amp'],
    gearStats: ['gunDmgPct', 'critChance', 'critDamage', 'elem_physical'],
    affixes: ['gun_pierce', 'gun_volley', 'crit_rate', 'elite_boss_dmg', 'crit_dmg'],
    nodes: [
      [
        choice('回收弹带', 'Ammo loop', '主炮每命中 6 轮，返还 1 发。', 'Refund 1 round every 6 gun hits.'),
        choice('重锤弹', 'Hammer', '主炮每第 6 轮将目标推后 24。', 'Every 6th gun hit knocks the target back 24.'),
      ],
      [
        choice('测距镜', 'Rangefinder', '前半程的敌人受主炮直伤 +30%。', 'Gun hits deal +30% in the far half.'),
        choice('壕沟弹', 'Trench shot', '最后 1/3 路程主炮直伤 +45%。', 'Gun hits deal +45% in the near third.'),
      ],
      [
        choice('校射', 'Spotter', '手瞄命中使目标易伤 18%，持续 2 秒。', 'Manual hits expose a foe for +18% damage for 2s.'),
        choice('高射炮', 'Flak', '启动超载时震晕飞行和远程敌人 1.6 秒。', 'Overdrive stuns flying and ranged foes for 1.6s.'),
      ],
      [
        choice('逐猎', 'Pursuit', '超载中，主炮直击精英或首领使其减速 30%，持续 2 秒。', 'Gun hits during Overdrive slow elites and bosses by 30% for 2s.'),
        choice('扇面齐射', 'Crossfire', '齐射 +1 发，但换为穿透 +0，仍可破 2 层盾。', 'Trade the extra pierce for +1 volley shot. Still strips 2 shields.'),
      ],
    ],
  },
  arc: {
    id: 'arc',
    icon: 'electro_pierce',
    name: text('连锁', 'Cascade'),
    description: text('4 秒内交替命中两种元素，后击直伤 +40%。物理不计，主炮直伤 −12%。',
      'Switch elements within 4s for +40% direct damage on the new hit. Physical hits do not count. Gun hits −12%.'),
    goal: text('连锁 6 次并通关（间隔 0.5 秒）', 'Clear with 6 switches (0.5s cooldown)'),
    target: 6,
    skills: ['thermobaric', 'electro_pierce', 'dry_ice', 'cyclone'],
    firstCards: ['learn_thermobaric', 'learn_electro_pierce', 'learn_dry_ice', 'learn_cyclone'],
    gearStats: ['elem_fire', 'elem_ice', 'elem_electric', 'elem_wind', 'elem_energy'],
    affixes: ['skill_cdr', 'elem_elec_dmg', 'elem_fire_dmg', 'elem_ice_dmg', 'debuff_dmg'],
    nodes: [
      [
        choice('霜棱', 'Frost lens', '连锁令目标减速 30%，持续 2 秒。', 'Switches slow the target by 30% for 2s.'),
        choice('引燃', 'Ignition', '连锁点燃目标 2 秒，每秒 35% 攻击，抑制治疗。', 'Switches burn for 35% ATK/s for 2s and suppress healing.'),
      ],
      [
        choice('回流', 'Feedback', '连锁补充 4% 超载，间隔 0.5 秒。', 'Switches restore 4% charge, once per 0.5s.'),
        choice('脉冲', 'Pulse', '连锁令最长冷却缩短 0.7 秒，间隔 0.5 秒。', 'Switches cut the longest cooldown by 0.7s, once per 0.5s.'),
      ],
      [
        choice('导流场', 'Conduit', '启动超载使全场敌人易伤 18%，持续 3 秒。', 'Overdrive exposes all foes for +18% damage for 3s.'),
        choice('并联', 'Parallel', '启动超载立即重置全部主动技能冷却。', 'Overdrive resets all active skill cooldowns.'),
      ],
      [
        choice('记忆晶体', 'Memory', '连锁窗口延长至 8 秒，首选温压弹。', 'Extend the switch window to 8s. Favor Thermobaric.'),
        choice('闪击', 'Flash', '窗口缩至 2 秒，连锁改为 +85% 直伤，首选电磁穿刺。', '2s window, +85% switch damage. Favor Electro Pierce.'),
      ],
    ],
  },
  guard: {
    id: 'guard',
    icon: 'armored_car',
    name: text('固守', 'Bulwark'),
    description: text('每次超载期间可挡 2 次墙伤。远半场的主炮直伤 −10%。',
      'Block 2 wall hits during each Overdrive. Gun hits in the far half deal −10%.'),
    goal: text('启动 2 次超载并通关', 'Clear after 2 Overdrives'),
    target: 2,
    skills: ['armored_car', 'dry_ice', 'ice_storm', 'drone'],
    firstCards: ['learn_armored_car', 'learn_dry_ice', 'learn_ice_storm', 'learn_drone'],
    gearStats: ['wallMaxHp', 'baseAtk', 'eliteBossDmgPct'],
    affixes: ['wall_immunity', 'wave_heal', 'elite_kill_heal', 'kill_heal', 'skill_cdr'],
    nodes: [
      [
        choice('野战修复', 'Repairs', '启动超载回复 6% 墙体耐久。', 'Overdrive heals 6% wall HP.'),
        choice('排障', 'Clearance', '启动超载额外推开近半场敌人 52，含飞行。', 'Overdrive knocks back near-half foes an extra 52, including fliers.'),
      ],
      [
        choice('阻滞线', 'Tripwire', '每 5 轮炮击减速 35%，持续 2 秒。每 0.2 秒计 1 轮。', 'Every 5th hit slows by 35% for 2s. Count 1 hit per 0.2s.'),
        choice('破围', 'Breakout', '每 5 轮炮击缩短最短冷却 0.5 秒。每 0.2 秒计 1 轮。', 'Every 5th hit cuts the shortest cooldown by 0.5s. Count 1 hit per 0.2s.'),
      ],
      [
        choice('蓄能', 'Reserve', '未用完的拦截可保留至下次超载，不叠加。', 'Keep unused blocks after Overdrive. They do not stack.'),
        choice('前沿', 'Outpost', '超载期间可拦截 4 次，结束清空。', 'Block 4 hits per Overdrive. Blocks expire when it ends.'),
      ],
      [
        choice('诱敌', 'Decoy', '末段 1/3 内主炮命中使目标易伤 20%，持续 2 秒。墙体低于半血时全场有效。', 'Gun hits expose foes in the near third for +20% damage for 2s. Below half wall HP, this works at any range.'),
        choice('补给站', 'Depot', '每次拦截、每 5 波首次用主炮命中该波精英或首领时，补半匣并结束换弹。', 'Each block and the first gun hit on an elite or boss every 5th wave refill half a magazine and end the reload.'),
      ],
    ],
  },
});

export const DOCTRINE_IDS = Object.freeze(Object.keys(DOCTRINES));

function objective(key, target, shortZh, shortEn, zh, en) {
  return { key, target, shortGoal: text(shortZh, shortEn), goal: text(zh, en) };
}

// Veterans can clear an early pack with one skill before the gun fires.
// Tune the early impact requirements to surviving targets, not player ATK.
export const EARLY_BREACH_GOALS = freezeDeep([18, 24, 32].map((n) =>
  objective('hits', n, '炮击轮次', 'Gun hits',
    '主炮命中 ' + n + ' 轮并通关（0.2 秒计 1 轮）', 'Win with ' + n + ' gun hits (one per 0.2s)')));

// The first two chapters teach one mechanic at a time. Later medals ask for
// a deliberate draft or a timed Overdrive, never a particular rare card.
export const DOCTRINE_GOALS = freezeDeep({
  breach: [
    { ...objective('hits', 60, '炮击轮次', 'Gun hits'), goal: DOCTRINES.breach.goal },
    objective('mods', 3, '主炮改装', 'Gun mods', '取得 3 种不同主炮改装并通关', 'Clear with 3 distinct gun upgrades'),
    objective('burstHits', 20, '超载炮击', 'Boost hits', '超载时主炮命中 20 轮并通关（0.2 秒计 1 轮）', 'Clear with 20 gun hits during Overdrive (one per 0.2s)'),
    objective('focusHits', 12, '高危或手瞄', 'Focus hits', '手瞄或切换「高危」索敌，主炮命中 12 轮并通关', 'Win with 12 gun hits using manual aim or Specials targeting'),
    objective('mods', 6, '主炮改装', 'Gun mods', '取得 6 种不同主炮改装并通关', 'Clear with 6 distinct gun upgrades'),
    objective('burstWaves', 4, '精英波炮击', 'Elite shots', '在第 5、10、15、20 波各以超载主炮命中并通关', 'Land a gun hit in Overdrive in waves 5, 10, 15 and 20, then win'),
  ],
  arc: [
    { ...objective('switches', 6, '元素连锁', 'Switches'), goal: DOCTRINES.arc.goal },
    objective('elements', 3, '元素种类', 'Elements', '以 3 种不同非物理元素直击并通关', 'Hit with 3 different non-physical elements and win'),
    objective('burstSwitches', 4, '超载连锁', 'Boost chains', '超载时触发 4 次连锁并通关（间隔 0.5 秒）', 'Clear with 4 switches during Overdrive (0.5s cooldown)'),
    objective('burstElements', 3, '单次超载', 'One boost', '同一次超载期间命中 3 种非物理元素并通关', 'Hit with 3 different elements in a single Overdrive, then win'),
    objective('elements', 4, '元素种类', 'Elements', '以 4 种不同非物理元素直击并通关', 'Hit with 4 different non-physical elements and win'),
    objective('chainWaves', 4, '精英波连锁', 'Elite chains', '在第 5、10、15、20 波各触发超载连锁并通关', 'Chain in Overdrive in waves 5, 10, 15 and 20, then win'),
  ],
  guard: [
    { ...objective('uses', 2, '超载', 'Overdrives'), goal: DOCTRINES.guard.goal },
    objective('eliteWaves', 2, '精英波超载', 'Elite boosts', '第 5、10、15、20 波中任选两波启动超载并通关', 'Use Overdrive in 2 different waves among 5, 10, 15 and 20, then win'),
    objective('lateUses', 2, '末段超载', 'Late boosts', '从第 15 波起启动 2 次超载并通关', 'Clear with 2 Overdrives from wave 15 onward'),
    objective('earlyWaves', 2, '开波超载', 'Early boosts', '第 5、10、15、20 波中任选两波，开波 3 秒内超载并通关', 'Start Overdrive within 3s of the wave start in 2 waves among 5, 10, 15 and 20, then win'),
    objective('defenders', 2, '防守技能', 'Defenders', '带装甲车、干冰、冰暴、无人机中的两种通关', 'Win with any 2 of Armored Car, Dry Ice, Ice Storm and Drone'),
    objective('eliteWaves', 4, '精英波超载', 'Elite boosts', '在第 5、10、15、20 波各启动一次超载并通关', 'Activate Overdrive in waves 5, 10, 15 and 20, then win'),
  ],
});

// Every existing gem affix has one workshop recipe. The frontier set changes
// attack or control mechanics and asks for actual play with that route.
export const TARGET_WASH_ROUTES = freezeDeep({
  breach: {
    material: 'blueprints', missing: 'insufficientBlueprints',
    regular: ['gun_pierce', 'gun_volley', 'crit_rate', 'crit_dmg', 'elite_boss_dmg', 'high_hp_dmg',
      'early_5_dmg', 'flat_atk', 'elem_phys_dmg', 'all_pierce'],
    frontier: ['crit_max_hp', 'hit_max_hp', 'instakill', 'ignore_resist'],
  },
  arc: {
    material: 'manuals', missing: 'insufficientManuals',
    regular: ['elem_fire_dmg', 'elem_ice_dmg', 'elem_elec_dmg', 'elem_wind_dmg', 'elem_energy_dmg',
      'skill_cdr', 'debuff_dmg', 'per_skill_dmg', 'thermo_burn_zone', 'arc_path_paralyze'],
    frontier: ['thermo_pct_burn', 'elec_pct_burn', 'laser_pct_burn', 'wind_pct_burn'],
  },
  guard: {
    material: 'wallMats', missing: 'insufficientWallMats',
    regular: ['wall_immunity', 'kill_heal', 'elite_kill_heal', 'wave_heal', 'debuff_duration'],
    frontier: ['opening_draft', 'teleport', 'freeze_burn_stacks'],
  },
});
