/**
 * 1:1 《向僵尸开炮》 Skill Catalog, Meta Milestones & Roguelike Draft Card Tree.
 *
 * - Slot 0: Primary Firearm ('gun', Gun Research Lv.1-30)
 * - 13 Active Skills (4 active slots max per run, Skill Lv.1-31)
 * - ~110 Draft Cards across Gun Upgrade Tree, Learn cards, Tier-2 branches,
 *   Tier-3 Signature Evolutions, and Cross-Skill Combos.
 */
import {
  ACTIVE_SKILL_IDS,
  DAMAGE_TYPES,
  MAX_ACTIVE_SKILLS,
  SKILL_IDS,
  clamp,
  freezeDeep,
} from '../shared.js';

export { SKILL_IDS, ACTIVE_SKILL_IDS, MAX_ACTIVE_SKILLS };

function ms(level, perkKey, enName, zhName, enDesc, zhDesc, extra = {}) {
  return {
    level,
    perkKey,
    name: { en: enName, zh: zhName },
    desc: { en: enDesc, zh: zhDesc },
    dmgBonus: extra.dmgBonus ?? 0,
    unlocksCards: extra.unlocksCards ?? [],
    removesPrereqFor: extra.removesPrereqFor ?? [],
    passive: extra.passive ?? null,
  };
}

export const SKILLS = {
  gun: {
    id: 'gun',
    slot: 0,
    isGun: true,
    damageType: 'physical',
    hitsAir: true,
    isBallistic: true,
    baseCooldown: 0.28,
    baseCoeff: 0.28,
    unlockCommanderLv: 1,
    maxMetaLevel: 30,
    color: '#f2d56a',
    icon: 'gun',
    name: { en: 'Primary Firearm', zh: '枪械' },
    shortName: { en: 'Gun', zh: '枪械' },
    description: {
      en: 'Always locked in Slot 0. Fires physical ballistic rounds with 30-round magazine, auto-refill when idle, and manual aim override.',
      zh: '永久锁定 0 号位。发射物理实弹，30 发弹匣，停火 1.5 秒自动换弹，支持手动拖屏控枪点杀高危目标。',
    },
    nameKey: 'skill.gun.name',
    descKey: 'skill.gun.desc',
    baseParams: {
      magSize: 30,
      reloadTime: 1.5,
      idleRefillTime: 1.5,
      projectileSpeed: 560,
      bulletRadius: 3.5,
      pierce: 0,
    },
    milestones: [
      ms(3, 'unlock_rapid_fire', 'Rapid Fire Blueprint', '极速研发', 'Unlocks Rapid Fire draft card; Gun DMG +10%.', '解锁局内「极速射击」词条；枪械伤害 +10%。', { dmgBonus: 0.10, unlocksCards: ['gun_rapid_fire'] }),
      ms(6, 'no_burst_penalty', 'Stabilized Burst', '连发稳压', 'Removes the -15% damage penalty from Burst+.', '移除「连发+」带来的 -15% 伤害惩罚。', { passive: { noBurstPenalty: true } }),
      ms(10, 'no_volley_penalty', 'Parallel Muzzle', '齐射校准', 'Removes the -15% damage penalty from Volley+; Gun Crit DMG +10%.', '移除「齐射+」带来的 -15% 伤害惩罚；枪械暴伤 +10%。', { dmgBonus: 0.15, passive: { noVolleyPenalty: true, critDmgAdd: 0.10 } }),
      ms(14, 'elem_bullet_free', 'Elemental Chamber', '元素弹膛', 'Fire, Electro, and Cryo Bullets no longer require active skill prerequisites.', '「火焰/电磁/急冻子弹」不再需要前置技能即可刷新。', { removesPrereqFor: ['gun_fire_bullet', 'gun_electro_bullet', 'gun_cryo_bullet'] }),
      ms(18, 'explosive_free', 'Warhead Munitions', '爆破弹头', 'Explosive Rounds no longer requires Thermobaric Bomb.', '「子弹爆炸」不再需要前置温压弹。', { removesPrereqFor: ['gun_explosive'] }),
      ms(22, 'precision_rifling', 'Precision Rifling', '精密膛线', 'Gun DMG +25% and base Crit Rate +3%.', '枪械伤害 +25%，基础暴击率 +3%。', { dmgBonus: 0.25, passive: { critRateAdd: 0.03 } }),
      ms(26, 'extended_mag', 'Tactical Drum', '战术弹鼓', 'Magazine +10, Reload -20%; Pierce Bounce requires no prerequisites.', '弹匣容量 +10，换弹速度 +20%；「穿透弹射」无前置解锁。', { removesPrereqFor: ['gun_pierce_bounce'], passive: { magAdd: 10, reloadMult: 0.8 } }),
      ms(30, 'apex_gunsmith', 'Apex Gunsmith', '枪械宗师', 'Gun DMG +35% and Global Gun Crit DMG +25%.', '枪械伤害 +35%，枪械暴击伤害额外 +25%。', { dmgBonus: 0.35, passive: { critDmgAdd: 0.25 } }),
    ],
  },

  thermobaric: {
    id: 'thermobaric',
    slot: null,
    isGun: false,
    damageType: 'fire',
    hitsAir: true,
    isBallistic: true,
    baseCooldown: 4.5,
    baseCoeff: 1.4,
    unlockCommanderLv: 1,
    maxMetaLevel: 31,
    color: '#ff6a2b',
    icon: 'thermobaric',
    name: { en: 'Thermobaric Bomb', zh: '温压弹' },
    shortName: { en: 'Thermo', zh: '温压弹' },
    description: {
      en: 'Ballistic fire shell that penetrates 1 foe and detonates in a knockback blast. Unlocks Explosive & Fire Bullets.',
      zh: '发射穿透 1 次的火焰实弹，命中后引发范围爆破与击退。是「子弹爆炸」「火焰子弹」核心前置。',
    },
    nameKey: 'skill.thermobaric.name',
    descKey: 'skill.thermobaric.desc',
    baseParams: { blastRadius: 54, pierce: 1, knockback: 22, projectileSpeed: 390 },
    milestones: [
      ms(2, 'thermo_lv2', 'Rapid Shelling', '连发装填', 'Thermobaric DMG +15%; unlocks Thermo Burst+.', '温压弹伤害 +15%，解锁「温压弹连发+」。', { dmgBonus: 0.15, unlocksCards: ['thermo_burst'] }),
      ms(6, 'thermo_lv6', 'Concussive Wave', '热浪冲击', 'Thermobaric DMG +25%; unlocks Thermo Impact.', '温压弹伤害 +25%，解锁「温压冲击」。', { dmgBonus: 0.25, unlocksCards: ['thermo_impact'] }),
      ms(10, 'thermo_lv10', 'Napalm Core', '高热核心', 'Thermobaric DMG +35%; unlocks Incinerate.', '温压弹伤害 +35%，解锁「热能焚身」。', { dmgBonus: 0.35, unlocksCards: ['thermo_incinerate'] }),
      ms(14, 'thermo_lv14', 'Super Blast Unlock', '超爆解锁', 'Thermobaric DMG +20%; unlocks Tier-3 Super Blast.', '温压弹伤害 +20%，解锁三阶进化「超爆弹」。', { dmgBonus: 0.20, unlocksCards: ['thermo_super_blast'] }),
      ms(18, 'thermo_lv18', 'Shockwave Stun', '震荡眩晕', 'Thermobaric blast has 20% chance to stun for 1.0s.', '温压弹爆炸有 20% 概率附加 1 秒眩晕。', { dmgBonus: 0.15, passive: { stunChance: 0.2, stunDuration: 1.0 } }),
      ms(22, 'thermo_lv22', 'Lingering Ignition', '余焰灼烧', 'Thermobaric explosion ignites targets for 2.0s.', '温压弹爆炸默认点燃敌人 2 秒。', { dmgBonus: 0.20, passive: { igniteSec: 2.0 } }),
      ms(26, 'thermo_lv26', 'Unbound Super Blast', '超爆解放', 'Super Blast has no prerequisites and no longer conflicts with Thermo Burst+!', '「超爆弹」无前置刷新，且不再与「温压弹连发+」互斥！', { dmgBonus: 0.25, removesPrereqFor: ['thermo_super_blast'], passive: { superBlastUnbound: true } }),
      ms(31, 'thermo_lv31', 'Thermobaric Cataclysm', '终末温压', 'Blast radius +30% and Thermobaric DMG +40%.', '爆炸范围 +30%，温压弹伤害 +40%。', { dmgBonus: 0.40, passive: { radiusBonusPct: 0.30 } }),
    ],
  },

  dry_ice: {
    id: 'dry_ice',
    slot: null,
    isGun: false,
    damageType: 'ice',
    hitsAir: true,
    isBallistic: true,
    baseCooldown: 3.8,
    baseCoeff: 1.1,
    unlockCommanderLv: 1,
    maxMetaLevel: 31,
    color: '#7ee6ff',
    icon: 'dry_ice',
    name: { en: 'Dry Ice Bomb', zh: '干冰弹' },
    shortName: { en: 'Dry Ice', zh: '干冰弹' },
    description: {
      en: 'Fast piercing icicle that splits into 3 freezing mini-shards on hit. Unlocks Gun Pierce.',
      zh: '高速穿透冰锥，命中后分裂 3 枚附带 0.5 秒冰冻的小冰片。解锁枪械「子弹穿透」。',
    },
    nameKey: 'skill.dry_ice.name',
    descKey: 'skill.dry_ice.desc',
    baseParams: { pierce: 1, shardCount: 3, shardCoeff: 0.45, freezeDuration: 0.5, projectileSpeed: 490 },
    milestones: [
      ms(2, 'dry_ice_lv2', 'Cryo Magazine', '连发冰仓', 'Dry Ice DMG +15%; unlocks Dry Ice Burst+.', '干冰弹伤害 +15%，解锁「干冰弹连发+」。', { dmgBonus: 0.15, unlocksCards: ['dry_ice_burst'] }),
      ms(6, 'dry_ice_lv6', 'Deep Chill', '深寒结晶', 'Dry Ice DMG +25%; unlocks Flash Freeze.', '干冰弹伤害 +25%，解锁「急冻寒冰」。', { dmgBonus: 0.25, unlocksCards: ['dry_ice_freeze'] }),
      ms(10, 'dry_ice_lv10', 'Glacier Core', '冰川核心', 'Dry Ice DMG +35%; unlocks Cryo Pierce & Giant Glacier.', '干冰弹伤害 +35%，解锁「低温贯穿」与「极寒大冰弹」。', { dmgBonus: 0.35, unlocksCards: ['dry_ice_pierce', 'dry_ice_glacier'] }),
      ms(14, 'dry_ice_lv14', 'Frost Volley', '霜雹齐射', 'Dry Ice DMG +20%; unlocks Dry Ice Volley.', '干冰弹伤害 +20%，解锁「干冰弹齐射」。', { dmgBonus: 0.20, unlocksCards: ['dry_ice_volley'] }),
      ms(18, 'dry_ice_lv18', 'Permafrost', '永冻延伸', 'Freeze duration +0.5s on Dry Ice hits.', '干冰弹冰冻时长额外 +0.5 秒。', { dmgBonus: 0.15, passive: { freezeDurationAdd: 0.5 } }),
      ms(22, 'dry_ice_lv22', 'Razor Shards', '碎冰增威', 'Dry Ice mini-shard damage +50%.', '干冰弹分裂冰片伤害 +50%。', { dmgBonus: 0.20, passive: { shardDmgBonus: 0.50 } }),
      ms(26, 'dry_ice_lv26', 'Unbound Glacier', '大冰解放', 'Giant Glacier requires no in-run prerequisites.', '「极寒大冰弹」无需前置词条即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['dry_ice_glacier'] }),
      ms(31, 'dry_ice_lv31', 'Infinite Frostbite', '无限冻伤', 'Dry Ice applies infinitely stacking Frostbite (+3% DMG taken per stack).', '干冰弹施加无限叠加冻伤（每层易伤 +3%）。', { dmgBonus: 0.40, passive: { infiniteFrostbite: true } }),
    ],
  },

  electro_pierce: {
    id: 'electro_pierce',
    slot: null,
    isGun: false,
    damageType: 'electric',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 3.5,
    baseCoeff: 1.5,
    unlockCommanderLv: 1,
    maxMetaLevel: 31,
    color: '#ffe347',
    icon: 'electro_pierce',
    name: { en: 'Electro Pierce', zh: '电磁穿刺' },
    shortName: { en: 'Electro', zh: '电磁穿刺' },
    description: {
      en: 'Instant unblockable sky-bolt striking target with 1.0s Paralyze. Counters Shield & Tennis zombies; unlocks Electro Bullet.',
      zh: '瞬间降下无法格挡的雷霆穿刺并附带 1 秒麻痹，克制持盾与网球僵尸；解锁「电磁子弹」。',
    },
    nameKey: 'skill.electro_pierce.name',
    descKey: 'skill.electro_pierce.desc',
    baseParams: { paralyzeDuration: 1.0, bolts: 1, splashRadius: 26 },
    milestones: [
      ms(2, 'elec_lv2', 'Split Current', '分流线圈', 'Electro Pierce DMG +15%; unlocks Electro Split.', '电磁穿刺伤害 +15%，解锁「电磁分流」。', { dmgBonus: 0.15, unlocksCards: ['elec_split'] }),
      ms(6, 'elec_lv6', 'Paralytic Surge', '麻痹高压', 'Electro Pierce DMG +25%; unlocks Paralyze Amp.', '电磁穿刺伤害 +25%，解锁「麻痹增伤」。', { dmgBonus: 0.25, unlocksCards: ['elec_paralyze_amp'] }),
      ms(10, 'elec_lv10', 'Kill Pursuit', '猎杀追击', 'Electro Pierce DMG +35%; unlocks Electro Pursuit.', '电磁穿刺伤害 +35%，解锁「电磁追捕」。', { dmgBonus: 0.35, unlocksCards: ['elec_pursuit'] }),
      ms(14, 'elec_lv14', 'Nuclear Fission', '核能裂变', 'Unlocks Tier-3 Electro Fission & Nuclear Electro.', '解锁三阶进化「电磁裂变」与「核能电磁」。', { dmgBonus: 0.20, unlocksCards: ['elec_fission', 'elec_nuclear'] }),
      ms(18, 'elec_lv18', 'Stasis Shock', '神经麻痹', 'Paralyze duration +0.6s.', '麻痹控制时长 +0.6 秒。', { dmgBonus: 0.15, passive: { paralyzeAdd: 0.6 } }),
      ms(22, 'elec_lv22', 'Circuit Sync', '电系共振', 'Electro Pierce cooldown -15%.', '电磁穿刺基础冷却 -15%。', { dmgBonus: 0.20, passive: { cdrBonus: 0.15 } }),
      ms(26, 'elec_lv26', 'Unbound Reactor', '核电解放', 'Nuclear Electro & Electro Fission require no prerequisites.', '「核能电磁」「电磁裂变」无需前置即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['elec_nuclear', 'elec_fission'] }),
      ms(31, 'elec_lv31', 'Storm Sovereign', '雷霆主宰', 'Every sky-bolt triggers a bonus arcing shock; DMG +40%.', '每次落雷额外触发一次连锁雷击，伤害 +40%。', { dmgBonus: 0.40, passive: { bonusChainStrike: true } }),
    ],
  },

  armored_car: {
    id: 'armored_car',
    slot: null,
    isGun: false,
    damageType: 'physical',
    hitsAir: false,
    isBallistic: false,
    baseCooldown: 8.0,
    baseCoeff: 1.8,
    unlockCommanderLv: 1,
    maxMetaLevel: 31,
    color: '#c9a66b',
    icon: 'armored_car',
    name: { en: 'Armored Car', zh: '装甲车' },
    shortName: { en: 'Car', zh: '装甲车' },
    description: {
      en: 'GROUND ONLY. Charges up the lane crushing, knocking back, and stunning ground zombies. Cannot hit flying units.',
      zh: '【仅对地】重装装甲车碾压防线前方僵尸，造成物理重击、击退与眩晕，无法命中空中单位。',
    },
    nameKey: 'skill.armored_car.name',
    descKey: 'skill.armored_car.desc',
    baseParams: { width: 46, speed: 245, knockback: 38, stunDuration: 0.6 },
    milestones: [
      ms(2, 'car_lv2', 'Convoy Dispatch', '车队出击', 'Armored Car DMG +15%; unlocks Consecutive Charge+.', '装甲车伤害 +15%，解锁「连续出击+」。', { dmgBonus: 0.15, unlocksCards: ['car_repeat'] }),
      ms(6, 'car_lv6', 'Tread Snare', '履带减速', 'Armored Car DMG +25%; unlocks Crush Slow.', '装甲车伤害 +25%，解锁「碾压减速」。', { dmgBonus: 0.25, unlocksCards: ['car_slow'] }),
      ms(10, 'car_lv10', 'Heavy Plating', '重甲武装', 'Armored Car DMG +35%; unlocks Armament Upgrade.', '装甲车伤害 +35%，解锁「军备强化」。', { dmgBonus: 0.35, unlocksCards: ['car_armament'] }),
      ms(14, 'car_lv14', 'Tank Division', '重坦列装', 'Unlocks Heavy Tank, Scorched Earth, and Steel Deluge.', '解锁三阶「重型坦克」「焦土策略」「钢铁洪流」。', { dmgBonus: 0.20, unlocksCards: ['car_heavy_tank', 'combo_scorched_earth', 'combo_steel_deluge'] }),
      ms(18, 'car_lv18', 'Wide Chassis', '加宽车体', 'Armored Car lane width +25%.', '装甲车碾压宽度 +25%。', { dmgBonus: 0.15, passive: { widthBonusPct: 0.25 } }),
      ms(22, 'car_lv22', 'Turbo Engine', '涡轮引擎', 'Armored Car cooldown -15%.', '装甲车冷却缩减 -15%。', { dmgBonus: 0.20, passive: { cdrBonus: 0.15 } }),
      ms(26, 'car_lv26', 'Shatter Ram', '碎冰冲撞', 'Deals +200% DMG vs Frozen targets; Heavy Tank requires no prerequisites.', '对冻结目标伤害 +200%；「重型坦克」无前置刷新。', { dmgBonus: 0.25, removesPrereqFor: ['car_heavy_tank'], passive: { frozenDmgMult: 3.0 } }),
      ms(31, 'car_lv31', 'Juggernaut Line', '无畏洪流', 'Armored Car DMG +40% and leaves a concussive shockwave.', '装甲车伤害 +40%，碾压终点爆发震荡冲击波。', { dmgBonus: 0.40, passive: { endShockwave: true } }),
    ],
  },

  high_energy_ray: {
    id: 'high_energy_ray',
    slot: null,
    isGun: false,
    damageType: 'energy',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 7.5,
    baseCoeff: 2.2,
    unlockCommanderLv: 1,
    maxMetaLevel: 31,
    color: '#52f0c8',
    icon: 'high_energy_ray',
    name: { en: 'High-Energy Ray', zh: '高能射线' },
    shortName: { en: 'Ray', zh: '高能射线' },
    description: {
      en: 'Piercing vertical energy beam sweeping forward across air and ground lanes. Melts Armored zombies and Glutton.',
      zh: '纵向穿透高能光束横扫海空防线，克制护甲僵尸与暴食者首领。',
    },
    nameKey: 'skill.high_energy_ray.name',
    descKey: 'skill.high_energy_ray.desc',
    baseParams: { width: 24, duration: 1.0, ticks: 5 },
    milestones: [
      ms(2, 'ray_lv2', 'Beam Diffusion', '光束扩散', 'Ray DMG +15%; unlocks Ray Diffusion.', '射线伤害 +15%，解锁「射线扩散」。', { dmgBonus: 0.15, unlocksCards: ['ray_widen'] }),
      ms(6, 'ray_lv6', 'Crippling Beam', '致残折射', 'Ray DMG +25%; unlocks Crippling Ray.', '射线伤害 +25%，解锁「射线致残」。', { dmgBonus: 0.25, unlocksCards: ['ray_cripple'] }),
      ms(10, 'ray_lv10', 'Core Overcharge', '高能超载', 'Ray DMG +35%; unlocks High-Energy Overload.', '射线伤害 +35%，解锁「高能过载」。', { dmgBonus: 0.35, unlocksCards: ['ray_overload'] }),
      ms(14, 'ray_lv14', 'Prism Wave', '光波解放', 'Unlocks High-Energy Light Wave & Sweeping Ray.', '解锁三阶进化「高能光波」与「扫荡射线」。', { dmgBonus: 0.20, unlocksCards: ['ray_light_wave', 'ray_sweep'] }),
      ms(18, 'ray_lv18', 'Pulse Density', '高频脉冲', 'Ray deals +2 additional hits per cast.', '每次释放额外增加 2 段伤害判定。', { dmgBonus: 0.15, passive: { extraTicks: 2 } }),
      ms(22, 'ray_lv22', 'Coolant Loop', '冷却循环', 'Removes the +50% cooldown penalty on High-Energy Overload.', '移除「高能过载」的 +50% 冷却惩罚。', { dmgBonus: 0.20, passive: { noOverloadCdPenalty: true } }),
      ms(26, 'ray_lv26', 'Unbound Light Wave', '光波无拘', 'High-Energy Light Wave requires no prerequisites.', '「高能光波」无需前置词条即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['ray_light_wave'] }),
      ms(31, 'ray_lv31', 'Apex Annihilation', '湮灭射线', 'Ray deals +100% DMG to Elites/Bosses; DMG +40%.', '对精英/首领伤害额外 +100%，射线伤害 +40%。', { dmgBonus: 0.40, passive: { bossDmgBonus: 1.0 } }),
    ],
  },

  fuel_bomb: {
    id: 'fuel_bomb',
    slot: null,
    isGun: false,
    damageType: 'fire',
    hitsAir: false,
    isBallistic: false,
    baseCooldown: 4.0,
    baseCoeff: 2.6,
    unlockCommanderLv: 1,
    maxMetaLevel: 31,
    color: '#ff491c',
    icon: 'fuel_bomb',
    name: { en: 'Fuel Bomb', zh: '燃油弹' },
    shortName: { en: 'Fuel', zh: '燃油弹' },
    description: {
      en: 'GROUND ONLY. Short-mid range lob creating a huge persistent blazing zone. Lv.26 unlocks iconic 1% Max-HP/s true burn!',
      zh: '【仅对地】近中程投掷燃油弹制造大片持续火海。26 级解锁神技：每秒 1% 最大生命值真伤灼烧！',
    },
    nameKey: 'skill.fuel_bomb.name',
    descKey: 'skill.fuel_bomb.desc',
    baseParams: { radius: 66, duration: 4.5, dotCoeff: 0.48, tickInterval: 0.5, maxRangeRatio: 0.68 },
    milestones: [
      ms(2, 'fuel_lv2', 'Double Canister', '双罐投掷', 'Fuel Bomb DMG +15%; unlocks Fuel Burst+.', '燃油弹伤害 +15%，解锁「燃油弹连发+」。', { dmgBonus: 0.15, unlocksCards: ['fuel_repeat'] }),
      ms(6, 'fuel_lv6', 'Spreading Napalm', '火海蔓延', 'Fuel Bomb DMG +25%; unlocks Blaze Expansion.', '燃油弹伤害 +25%，解锁「燃烧扩张」。', { dmgBonus: 0.25, unlocksCards: ['fuel_expand'] }),
      ms(10, 'fuel_lv10', 'Dense Oil', '重油助燃', 'Fuel Bomb DMG +35%; unlocks Sustained Burn.', '燃油弹伤害 +35%，解锁「持续燃烧」。', { dmgBonus: 0.35, unlocksCards: ['fuel_duration'] }),
      ms(14, 'fuel_lv14', 'Sulfur Formula', '硫化配方', 'Unlocks Sulfur Flame & Death Blast combo.', '解锁三阶「硫化火焰」与「死亡爆炸」。', { dmgBonus: 0.20, unlocksCards: ['fuel_sulfur', 'combo_fuel_death_blast'] }),
      ms(18, 'fuel_lv18', 'Cauterize', '灼烧禁疗', 'Fuel Bomb burn cuts enemy healing by 75%.', '燃油弹灼烧使敌人治疗效果降低 75%。', { dmgBonus: 0.15, passive: { antiHealPct: 0.75 } }),
      ms(22, 'fuel_lv22', 'Sea of Fire', '焦土火海', 'Blazing zone radius +25%.', '燃油火海半径额外 +25%。', { dmgBonus: 0.20, passive: { radiusBonusPct: 0.25 } }),
      ms(26, 'fuel_lv26', 'True %HP Inferno', '百分比神火', 'ICONIC: Fuel Bomb burn deals 1% Max-HP/s true fire damage! Sulfur Flame requires no prereq.', '核心质变：燃油弹灼烧附带每秒 1% 最大生命值真实火伤！「硫化火焰」无前置。', { dmgBonus: 0.25, removesPrereqFor: ['fuel_sulfur'], passive: { truePctHpPerSec: 0.01 } }),
      ms(31, 'fuel_lv31', 'Hellfire Pillar', '炼狱火柱', 'Fuel Bomb DMG +40% and thermal updraft scorches low-air targets.', '燃油弹伤害 +40%，烈焰热浪可灼伤低空单位。', { dmgBonus: 0.40, passive: { scorchLowAir: true } }),
    ],
  },

  guided_laser: {
    id: 'guided_laser',
    slot: null,
    isGun: false,
    damageType: 'energy',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 6.0,
    baseCoeff: 2.0,
    unlockCommanderLv: 2,
    maxMetaLevel: 31,
    color: '#d26bff',
    icon: 'guided_laser',
    name: { en: 'Guided Laser', zh: '制导激光' },
    shortName: { en: 'Laser', zh: '制导激光' },
    description: {
      en: 'Instant orbital lock-on continuous beam melting the highest-priority target across air and ground.',
      zh: '轨道瞬间锁定高危或首领目标持续灼射，无视距离直击地面与空中威胁。',
    },
    nameKey: 'skill.guided_laser.name',
    descKey: 'skill.guided_laser.desc',
    baseParams: { duration: 2.0, ticks: 8, radius: 18 },
    milestones: [
      ms(2, 'laser_lv2', 'Capacitor Bank', '蓄能电容', 'Laser DMG +15%; unlocks Sustained Beam.', '制导激光伤害 +15%，解锁「持续照射」。', { dmgBonus: 0.15, unlocksCards: ['laser_duration'] }),
      ms(6, 'laser_lv6', 'Focal Lens', '聚能透镜', 'Laser DMG +25%; unlocks Focus.', '制导激光伤害 +25%，解锁「聚焦」。', { dmgBonus: 0.25, unlocksCards: ['laser_focus'] }),
      ms(10, 'laser_lv10', 'Prism Splitter', '棱镜折射', 'Laser DMG +35%; unlocks Tracking Refraction.', '制导激光伤害 +35%，解锁「追踪折射」。', { dmgBonus: 0.35, unlocksCards: ['laser_refract'] }),
      ms(14, 'laser_lv14', 'Orbital Detonation', '焦点爆破', 'Unlocks Focus Detonation & Guided Electro.', '解锁三阶「焦点引爆」与「制导电磁」。', { dmgBonus: 0.20, unlocksCards: ['laser_focus_blast', 'combo_guided_electro'] }),
      ms(18, 'laser_lv18', 'Extended Lock', '长效锁定', 'Beam duration +1.0s.', '制导激光持续时间 +1 秒。', { dmgBonus: 0.15, passive: { durationAdd: 1.0 } }),
      ms(22, 'laser_lv22', 'Twin Prism', '双棱分光', 'Refraction gains +1 additional sub-beam.', '追踪折射额外增加 1 道折射子光束。', { dmgBonus: 0.20, passive: { extraSubBeams: 1 } }),
      ms(26, 'laser_lv26', 'Unbound Focus', '聚焦解放', 'Focus Detonation requires no prerequisites and adds 0.5% Max-HP focus burn.', '「焦点引爆」无前置解锁，聚焦期间附加 0.5% 最大生命灼烧。', { dmgBonus: 0.25, removesPrereqFor: ['laser_focus_blast'], passive: { focusPctHpPerSec: 0.005 } }),
      ms(31, 'laser_lv31', 'Kill Retarget', '瞬切追焦', 'Instant retarget on kill with remaining duration; DMG +40%.', '击杀后立即保留剩余时长切换新目标，伤害 +40%。', { dmgBonus: 0.40, passive: { retargetOnKill: true } }),
    ],
  },

  cyclone: {
    id: 'cyclone',
    slot: null,
    isGun: false,
    damageType: 'wind',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 9.0,
    baseCoeff: 0.55,
    unlockCommanderLv: 3,
    maxMetaLevel: 31,
    color: '#63e2a0',
    icon: 'cyclone',
    name: { en: 'Cyclone Cannon', zh: '旋风加农' },
    shortName: { en: 'Cyclone', zh: '旋风加农' },
    description: {
      en: 'Roaming tornado that pulls zombies inward with rapid multi-tick Wind hits. Evolves into Fire/Frost/Thunder Vortex!',
      zh: '召唤游走龙卷风强力聚怪并高频切割。可与火/冰/电连携进化为火龙卷、冰霜加农与闪电加农！',
    },
    nameKey: 'skill.cyclone.name',
    descKey: 'skill.cyclone.desc',
    baseParams: { radius: 52, duration: 4.0, tickInterval: 0.35, pullStrength: 68, moveSpeed: 44 },
    milestones: [
      ms(2, 'cyclone_lv2', 'Wide Vortex', '气旋扩径', 'Cyclone DMG +15%; unlocks Vortex Expansion.', '旋风伤害 +15%，解锁「气旋扩张」。', { dmgBonus: 0.15, unlocksCards: ['cyclone_expand'] }),
      ms(6, 'cyclone_lv6', 'Jet Stream', '气流延展', 'Cyclone DMG +25%; unlocks Extended Current.', '旋风伤害 +25%，解锁「延长气流」。', { dmgBonus: 0.25, unlocksCards: ['cyclone_extend'] }),
      ms(10, 'cyclone_lv10', 'Gale Force', '强袭风眼', 'Cyclone DMG +35%; unlocks Assault Cyclone.', '旋风伤害 +35%，解锁「强袭旋风」。', { dmgBonus: 0.35, unlocksCards: ['cyclone_assault'] }),
      ms(14, 'cyclone_lv14', 'Elemental Vortex', '元素龙卷', 'Unlocks Twin Cyclone, Fire Tornado, Frost Cyclone & Thunder Cyclone.', '解锁「双重旋风」「火龙卷」「冰霜加农」「闪电加农」。', { dmgBonus: 0.20, unlocksCards: ['cyclone_twin', 'combo_fire_tornado', 'combo_frost_cyclone', 'combo_thunder_cyclone'] }),
      ms(18, 'cyclone_lv18', 'Gravity Pull', '引力涡流', 'Vortex pull strength +40%.', '旋风聚怪牵引力 +40%。', { dmgBonus: 0.15, passive: { pullBonusPct: 0.40 } }),
      ms(22, 'cyclone_lv22', 'Stable Twin', '双风稳态', 'Removes the duration penalty on Twin Cyclone.', '移除「双重旋风」的持续时间惩罚。', { dmgBonus: 0.20, passive: { noTwinDurationPenalty: true } }),
      ms(26, 'cyclone_lv26', 'Unbound Twin', '双风解放', 'Twin Cyclone requires no prerequisites.', '「双重旋风」无需前置词条即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['cyclone_twin'] }),
      ms(31, 'cyclone_lv31', 'Cataclysm Vortex', '末日飓风', 'Pulled foes take 1% Max-HP shred every 2s; DMG +40%.', '被卷入敌人每 2 秒额外承受 1% 最大生命风蚀，伤害 +40%。', { dmgBonus: 0.40, passive: { vortexPctHpEvery2s: 0.01 } }),
    ],
  },

  ice_storm: {
    id: 'ice_storm',
    slot: null,
    isGun: false,
    damageType: 'ice',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 9.5,
    baseCoeff: 0.8,
    unlockCommanderLv: 4,
    maxMetaLevel: 31,
    color: '#4eb8ff',
    icon: 'ice_storm',
    name: { en: 'Ice Storm Generator', zh: '冰暴发生器' },
    shortName: { en: 'Ice Storm', zh: '冰暴发生器' },
    description: {
      en: 'Drops a freezing blizzard on the densest cluster with multi-tick Ice DMG & Freeze. Unlocks Cryo Bullet.',
      zh: '在敌群最密集区域降下极寒暴风雪，持续冰伤并深度冻结；解锁「急冻子弹」。',
    },
    nameKey: 'skill.ice_storm.name',
    descKey: 'skill.ice_storm.desc',
    baseParams: { radius: 64, duration: 3.0, tickInterval: 0.5, freezeDuration: 1.2 },
    milestones: [
      ms(2, 'ice_lv2', 'Blizzard Radius', '暴雪扩张', 'Ice Storm DMG +15%; unlocks Blizzard Expansion.', '冰暴伤害 +15%，解锁「冰暴扩张」。', { dmgBonus: 0.15, unlocksCards: ['ice_expand'] }),
      ms(6, 'ice_lv6', 'Lingering Frost', '寒潮延续', 'Ice Storm DMG +25%; unlocks Extended Blizzard.', '冰暴伤害 +25%，解锁「冰暴延续」。', { dmgBonus: 0.25, unlocksCards: ['ice_extend'] }),
      ms(10, 'ice_lv10', 'Zero Core', '绝对零度', 'Ice Storm DMG +35%; unlocks Blizzard Zone.', '冰暴伤害 +35%，解锁「冰暴地带」。', { dmgBonus: 0.35, unlocksCards: ['ice_zone'] }),
      ms(14, 'ice_lv14', 'Eye of Blizzard', '冰暴之眼', 'Unlocks Eye of the Storm & Ice Cyclone.', '解锁三阶「冰暴之眼」与「冰暴加农」。', { dmgBonus: 0.20, unlocksCards: ['ice_eye', 'combo_ice_cyclone'] }),
      ms(18, 'ice_lv18', 'Arctic Chill', '极地缓速', 'Blizzard slow intensity +50%.', '冰暴减速效果额外 +50%。', { dmgBonus: 0.15, passive: { slowBonusPct: 0.50 } }),
      ms(22, 'ice_lv22', 'Cryo Harmony', '冰系协同', 'Ice Storm cooldown -15%.', '冰暴发生器基础冷却 -15%。', { dmgBonus: 0.20, passive: { cdrBonus: 0.15 } }),
      ms(26, 'ice_lv26', 'Unbound Blizzard', '冰暴解放', 'Eye of the Storm & Ice Cyclone require no prerequisites.', '「冰暴之眼」「冰暴加农」无需前置即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['ice_eye', 'combo_ice_cyclone'] }),
      ms(31, 'ice_lv31', 'Glacial Shatter', '寒冰碎裂', 'Frozen targets shatter for 2% Max-HP ice burst; DMG +40%.', '冻结结束时爆发 2% 最大生命值碎冰伤害，冰暴伤害 +40%。', { dmgBonus: 0.40, passive: { shatterPctHp: 0.02 } }),
    ],
  },

  arc_electron: {
    id: 'arc_electron',
    slot: null,
    isGun: false,
    damageType: 'electric',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 4.2,
    baseCoeff: 1.0,
    unlockCommanderLv: 5,
    maxMetaLevel: 31,
    color: '#9e8cff',
    icon: 'arc_electron',
    name: { en: 'Arc Electron', zh: '跃迁电子' },
    shortName: { en: 'Electron', zh: '跃迁电子' },
    description: {
      en: 'Chain lightning bouncing across 4 targets with 0.6s Paralyze. Pairs with Electro Pierce & Path Paralyze gem.',
      zh: '发射在 4 个目标间高频弹射的闪电链并附带 0.6 秒麻痹，搭配路径麻痹宝石控制拉满。',
    },
    nameKey: 'skill.arc_electron.name',
    descKey: 'skill.arc_electron.desc',
    baseParams: { bounces: 4, bounceRange: 120, paralyzeDuration: 0.6, initialTargets: 1 },
    milestones: [
      ms(2, 'arc_lv2', 'Dual Emitter', '复合发射', 'Arc Electron DMG +15%; unlocks Compound Electron.', '跃迁电子伤害 +15%，解锁「复合电子」。', { dmgBonus: 0.15, unlocksCards: ['arc_compound'] }),
      ms(6, 'arc_lv6', 'High Voltage', '高压电弧', 'Arc Electron DMG +25%; unlocks High-Volt Electron.', '跃迁电子伤害 +25%，解锁「高压电子」。', { dmgBonus: 0.25, unlocksCards: ['arc_high_volt'] }),
      ms(10, 'arc_lv10', 'Ion Burst', '电离爆破', 'Arc Electron DMG +35%; unlocks Ion Explosion.', '跃迁电子伤害 +35%，解锁「电离爆炸」。', { dmgBonus: 0.35, unlocksCards: ['arc_ion_blast'] }),
      ms(14, 'arc_lv14', 'Perpetual Arc', '永动电链', 'Unlocks Perpetual Electron & Spontaneous Electron.', '解锁三阶「永动电子」与「自发电子」。', { dmgBonus: 0.20, unlocksCards: ['arc_perpetual', 'arc_spontaneous'] }),
      ms(18, 'arc_lv18', 'Relay Boost', '弹射增幅', 'Base bounces +2.', '基础弹射次数 +2。', { dmgBonus: 0.15, passive: { bouncesAdd: 2 } }),
      ms(22, 'arc_lv22', 'Static Lock', '静电锁止', 'Paralyze duration +0.5s.', '麻痹时长 +0.5 秒。', { dmgBonus: 0.20, passive: { paralyzeAdd: 0.5 } }),
      ms(26, 'arc_lv26', 'Unbound Perpetual', '永动解放', 'Perpetual Electron requires no prerequisites.', '「永动电子」无需前置即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['arc_perpetual'] }),
      ms(31, 'arc_lv31', 'Escalating Charge', '跃迁叠伤', 'Each bounce ramps +10% damage; base DMG +40%.', '每次弹射伤害递增 +10%，基础伤害 +40%。', { dmgBonus: 0.40, passive: { bounceRampPct: 0.10 } }),
    ],
  },

  air_blade: {
    id: 'air_blade',
    slot: null,
    isGun: false,
    damageType: 'wind',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 4.8,
    baseCoeff: 1.35,
    unlockCommanderLv: 6,
    maxMetaLevel: 31,
    color: '#9cf2d6',
    icon: 'air_blade',
    name: { en: 'Compressed Air Blade', zh: '压缩气刃' },
    shortName: { en: 'Air Blade', zh: '压缩气刃' },
    description: {
      en: 'Sweeping wide crescent wind slash with infinite pierce and knockback across air and ground.',
      zh: '挥出无限穿透的宽幅月牙风刃，同时横扫空中与地面尸群并附带击退。',
    },
    nameKey: 'skill.air_blade.name',
    descKey: 'skill.air_blade.desc',
    baseParams: { width: 74, speed: 350, pierce: 999, knockback: 26 },
    milestones: [
      ms(2, 'blade_lv2', 'Twin Slash', '气刃连发', 'Air Blade DMG +15%; unlocks Multi-Slash.', '气刃伤害 +15%，解锁「气刃连斩」。', { dmgBonus: 0.15, unlocksCards: ['blade_multi'] }),
      ms(6, 'blade_lv6', 'Gale Crescent', '风波扩散', 'Air Blade DMG +25%; unlocks Blade Wave.', '气刃伤害 +25%，解锁「气刃风波」。', { dmgBonus: 0.25, unlocksCards: ['blade_wave'] }),
      ms(10, 'blade_lv10', 'Drag Wind', '滞风减速', 'Air Blade DMG +35%; unlocks Blade Slow.', '气刃伤害 +35%，解锁「风刃减速」。', { dmgBonus: 0.35, unlocksCards: ['blade_slow'] }),
      ms(14, 'blade_lv14', 'Tempest Arts', '风刃奥义', 'Unlocks Blade Storm, Cryo Wave & Cyclone Blade.', '解锁三阶「气刃风暴」「低温风波」「旋风气刃」。', { dmgBonus: 0.20, unlocksCards: ['blade_storm', 'blade_cryo_wave', 'combo_cyclone_blade'] }),
      ms(18, 'blade_lv18', 'Expanded Arc', '宽刃强化', 'Slash width +30%.', '气刃宽度 +30%。', { dmgBonus: 0.15, passive: { widthBonusPct: 0.30 } }),
      ms(22, 'blade_lv22', 'Swift Draw', '疾风拔刀', 'Air Blade cooldown -15%.', '压缩气刃冷却 -15%。', { dmgBonus: 0.20, passive: { cdrBonus: 0.15 } }),
      ms(26, 'blade_lv26', 'Unbound Storm', '风暴解放', 'Blade Storm requires no prerequisites.', '「气刃风暴」无需前置即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['blade_storm'] }),
      ms(31, 'blade_lv31', 'Unbound Cyclone Blade', '旋风无拘', 'Cyclone Blade requires no prerequisites and spawns twin mini-cyclones; DMG +40%.', '「旋风气刃」无前置解锁并生成双小旋风，伤害 +40%。', { dmgBonus: 0.40, removesPrereqFor: ['combo_cyclone_blade'], passive: { twinMiniCyclone: true } }),
    ],
  },

  airstrike: {
    id: 'airstrike',
    slot: null,
    isGun: false,
    damageType: 'physical',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 12.0,
    baseCoeff: 3.2,
    unlockCommanderLv: 7,
    maxMetaLevel: 31,
    color: '#ff9c42',
    icon: 'airstrike',
    name: { en: 'Carpet Airstrike', zh: '空投轰炸' },
    shortName: { en: 'Airstrike', zh: '空投轰炸' },
    description: {
      en: 'Delayed carpet bombing run dealing massive physical blast damage and 1.5s stun across the lane.',
      zh: '呼叫战略轰炸机延迟地毯式轰炸，造成超高额物理范围爆破与 1.5 秒强力眩晕。',
    },
    nameKey: 'skill.airstrike.name',
    descKey: 'skill.airstrike.desc',
    baseParams: { delay: 0.85, radius: 68, bombs: 4, stunDuration: 1.5 },
    milestones: [
      ms(2, 'airstrike_lv2', 'Second Squadron', '双编队轰炸', 'Airstrike DMG +15%; unlocks Repeated Bombing.', '轰炸伤害 +15%，解锁「连续轰炸」。', { dmgBonus: 0.15, unlocksCards: ['airstrike_repeat'] }),
      ms(6, 'airstrike_lv6', 'Concussion Shells', '震撼弹药', 'Airstrike DMG +25%; unlocks Concussion Bombs.', '轰炸伤害 +25%，解锁「震撼弹」。', { dmgBonus: 0.25, unlocksCards: ['airstrike_stun'] }),
      ms(10, 'airstrike_lv10', 'Laser Designator', '精准制导', 'Airstrike DMG +35%; unlocks Precision Strike.', '轰炸伤害 +35%，解锁「精准打击」。', { dmgBonus: 0.35, unlocksCards: ['airstrike_precision'] }),
      ms(14, 'airstrike_lv14', 'Tactical Nuke', '核弹授权', 'Unlocks Tactical Nuke combo.', '解锁三阶连携「战术核弹」。', { dmgBonus: 0.20, unlocksCards: ['combo_tactical_nuke'] }),
      ms(18, 'airstrike_lv18', 'Heavy Payload', '重载弹舱', 'Adds +2 bombs per bombing pass.', '每次轰炸额外多投 2 枚重磅炸弹。', { dmgBonus: 0.15, passive: { bombsAdd: 2 } }),
      ms(22, 'airstrike_lv22', 'Air Superiority', '制空协同', 'Airstrike cooldown -18%.', '空投轰炸冷却 -18%。', { dmgBonus: 0.20, passive: { cdrBonus: 0.18 } }),
      ms(26, 'airstrike_lv26', 'Unbound Nuke', '核弹解禁', 'Tactical Nuke requires no prerequisites.', '「战术核弹」无需前置即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['combo_tactical_nuke'] }),
      ms(31, 'airstrike_lv31', 'Nuclear Fallout', '核爆余烬', 'Fallout deals 1% Max-HP/s burn for 4s; DMG +40%.', '核爆辐射区每秒附加 1% 最大生命灼烧（4 秒），伤害 +40%。', { dmgBonus: 0.40, passive: { falloutPctHpPerSec: 0.01 } }),
    ],
  },

  drone: {
    id: 'drone',
    slot: null,
    isGun: false,
    damageType: 'physical',
    hitsAir: true,
    isBallistic: false,
    baseCooldown: 10.0,
    baseCoeff: 0.9,
    unlockCommanderLv: 8,
    maxMetaLevel: 31,
    color: '#6ec4ff',
    icon: 'drone',
    name: { en: 'Drone Strike', zh: '无人机冲击' },
    shortName: { en: 'Drone', zh: '无人机' },
    description: {
      en: 'Launches patrolling combat drones sweeping air & ground, inflicting +30% Vulnerability. Unlocks Gun Wall Ricochet.',
      zh: '派出巡航战斗无人机反复冲击海空敌群并施加 +30% 易伤；解锁枪械「子弹弹射」。',
    },
    nameKey: 'skill.drone.name',
    descKey: 'skill.drone.desc',
    baseParams: { count: 2, duration: 5.0, hitInterval: 0.45, speed: 155, vulnBonus: 0.30, vulnDuration: 3.0 },
    milestones: [
      ms(2, 'drone_lv2', 'Swarm Bay', '扩编机库', 'Drone DMG +15%; unlocks Drone Count +1.', '无人机伤害 +15%，解锁「无人机数量+1」。', { dmgBonus: 0.15, unlocksCards: ['drone_count'] }),
      ms(6, 'drone_lv6', 'Fuel Cell', '长航电池', 'Drone DMG +25%; unlocks Endurance Upgrade.', '无人机伤害 +25%，解锁「续航升级」。', { dmgBonus: 0.25, unlocksCards: ['drone_duration'] }),
      ms(10, 'drone_lv10', 'Impact Dampener', '减速冲撞', 'Drone DMG +35%; unlocks Impact Slow.', '无人机伤害 +35%，解锁「撞击减速」。', { dmgBonus: 0.35, unlocksCards: ['drone_slow'] }),
      ms(14, 'drone_lv14', 'Tactical Armament', '战术挂载', 'Unlocks Flame Drone & Drone Air Blade combos.', '解锁三阶连携「烈焰无人机」与「无人机气刃」。', { dmgBonus: 0.20, unlocksCards: ['combo_flame_drone', 'combo_drone_blade'] }),
      ms(18, 'drone_lv18', 'Target Painter', '弱点标定', 'Drone Vulnerability debuff +15% (+45% total).', '无人机施加的易伤效果额外 +15%（总计 +45%）。', { dmgBonus: 0.15, passive: { vulnBonusAdd: 0.15 } }),
      ms(22, 'drone_lv22', 'Overclock Rotor', '旋翼超频', 'Drone speed +30% and +1 base drone.', '无人机巡航速度 +30%，基础数量 +1。', { dmgBonus: 0.20, passive: { speedBonusPct: 0.30, countAdd: 1 } }),
      ms(26, 'drone_lv26', 'Unbound Flame Drone', '烈焰解禁', 'Flame Drone requires no prerequisites.', '「烈焰无人机」无需前置即可刷新。', { dmgBonus: 0.25, removesPrereqFor: ['combo_flame_drone'] }),
      ms(31, 'drone_lv31', 'Hunter-Killer Swarm', '猎杀蜂群', 'Drones fire micro-salvos at Bosses; DMG +40%.', '无人机持续向首领倾泻微型导弹齐射，伤害 +40%。', { dmgBonus: 0.40, passive: { bossMicroSalvo: true } }),
    ],
  },
};

function makeCard(cfg) {
  const {
    id,
    skillId,
    tier = 2,
    kind = 'upgrade',
    maxRank = 1,
    minMetaLevel = 1,
    requiresCards = [],
    requiresAnyCards = [],
    requiresCardRanks = null,
    requiresSkills = [],
    requiresAnySkills = [],
    excludesCards = [],
    bypassPrereqAtMetaLevel = null,
    bypassExcludesAtMetaLevel = null,
    weight,
    effects = {},
    en,
    zh,
    descEn,
    descZh,
  } = cfg;
  const resolvedWeight = weight ?? (kind === 'learn' ? 1.0 : tier === 3 ? 1.8 : 1.3);
  return {
    id,
    skillId,
    tier,
    kind,
    maxRank,
    minMetaLevel,
    requiresCards,
    requiresAnyCards,
    requiresCardRanks,
    requiresSkills,
    requiresAnySkills,
    excludesCards,
    bypassPrereqAtMetaLevel,
    bypassExcludesAtMetaLevel,
    weight: resolvedWeight,
    effects,
    name: { en, zh },
    description: { en: descEn, zh: descZh },
    nameKey: `card.${id}.name`,
    descKey: `card.${id}.desc`,
  };
}

function learnCard(skillId) {
  const sk = SKILLS[skillId];
  return makeCard({
    id: `learn_${skillId}`,
    skillId,
    tier: 1,
    kind: 'learn',
    maxRank: 1,
    minMetaLevel: 1,
    weight: 1.0,
    effects: { learnSkill: skillId },
    en: `Learn: ${sk.name.en}`,
    zh: `学习：${sk.name.zh}`,
    descEn: sk.description.en,
    descZh: sk.description.zh,
  });
}

export const DRAFT_CARDS = [
  // =========================================================================
  // 0. PRIMARY FIREARM ('gun') — Full 17-Card Upgrade & Evolution Tree
  // =========================================================================
  makeCard({
    id: 'gun_dmg_amp', skillId: 'gun', tier: 1, kind: 'upgrade', maxRank: 3,
    effects: { gunDmgPct: 0.60, bulletSizePct: 0.15 },
    en: 'Damage Amp', zh: '伤害增幅',
    descEn: 'Gun DMG +60% and bullet size +15%. Unlocks Split Bullets.',
    descZh: '枪械伤害 +60%，子弹体积 +15%。前置解锁「分裂子弹」。',
  }),
  makeCard({
    id: 'gun_burst', skillId: 'gun', tier: 1, kind: 'upgrade', maxRank: 2,
    effects: { burstAdd: 1, dmgPenalty: -0.15 },
    en: 'Burst Fire +1', zh: '连发+',
    descEn: '+1 sequential burst row (-15% DMG until Gun Research Lv.6).',
    descZh: '每次射击连发 +1 排（枪械研发 6 级前伤害 -15%）。',
  }),
  makeCard({
    id: 'gun_volley', skillId: 'gun', tier: 1, kind: 'upgrade', maxRank: 2,
    effects: { volleyAdd: 1, dmgPenalty: -0.15 },
    en: 'Volley +1', zh: '齐射+',
    descEn: '+1 parallel bullet per row (-15% DMG until Gun Research Lv.10).',
    descZh: '每排弹道并行子弹 +1（枪械研发 10 级前伤害 -15%）。',
  }),
  makeCard({
    id: 'gun_rapid_fire', skillId: 'gun', tier: 1, kind: 'upgrade', maxRank: 3, minMetaLevel: 3,
    effects: { fireRatePct: 0.10 },
    en: 'Rapid Fire', zh: '极速射击',
    descEn: 'Gun fire rate +10% (additive attack speed).',
    descZh: '枪械射速 +10%（加算攻速）。',
  }),
  makeCard({
    id: 'gun_split_2', skillId: 'gun', tier: 2, kind: 'upgrade', maxRank: 1,
    requiresCards: ['gun_dmg_amp'],
    excludesCards: ['gun_fire_bullet', 'gun_electro_bullet', 'gun_cryo_bullet'],
    effects: { splitCount: 2, splitDmgRatio: 0.50 },
    en: 'Split Bullets', zh: '分裂子弹',
    descEn: 'Hits spawn 2 secondary bullets (50% DMG). Exclusive with Elemental Bullets.',
    descZh: '子弹命中分裂出 2 枚 50% 伤害的次级子弹（与元素子弹互斥）。',
  }),
  makeCard({
    id: 'gun_split_4', skillId: 'gun', tier: 3, kind: 'evolution', maxRank: 1,
    requiresCards: ['gun_split_2'],
    excludesCards: ['gun_fire_bullet', 'gun_electro_bullet', 'gun_cryo_bullet'],
    effects: { splitCount: 4 },
    en: '4-Way Split', zh: '分裂子弹四射',
    descEn: 'Upgrades Split Bullets to fire 4 secondary bullets in 4 directions!',
    descZh: '分裂子弹升级为向四方散射 4 枚次级子弹，清屏割草核心！',
  }),
  makeCard({
    id: 'gun_sub_amp', skillId: 'gun', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresCards: ['gun_split_2'],
    effects: { splitDmgBonus: 0.60 },
    en: 'Secondary Amp', zh: '次级子弹增伤',
    descEn: 'Secondary split bullet damage +60%.',
    descZh: '分裂产生的次级子弹伤害 +60%。',
  }),
  makeCard({
    id: 'gun_explosive', skillId: 'gun', tier: 2, kind: 'upgrade', maxRank: 1,
    requiresSkills: ['thermobaric'], bypassPrereqAtMetaLevel: 18,
    effects: { explosiveDmgRatio: 0.60, explosiveRadius: 38 },
    en: 'Explosive Rounds', zh: '子弹爆炸',
    descEn: 'Bullet hits trigger a Physical AoE blast (60% bullet DMG). Stacks with Split & Elemental Bullets!',
    descZh: '子弹命中触发 60% 伤害的物理范围爆炸，可与分裂及元素子弹完美叠加！',
  }),
  makeCard({
    id: 'gun_explosive_amp', skillId: 'gun', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresCards: ['gun_explosive'],
    effects: { explosiveDmgBonus: 0.60, explosiveRadiusBonus: 12 },
    en: 'Blast Warhead', zh: '爆炸增幅',
    descEn: 'Explosive Rounds blast damage +60% and blast radius +12px.',
    descZh: '子弹爆炸伤害 +60%，爆炸半径 +12。',
  }),
  makeCard({
    id: 'gun_split_blast', skillId: 'gun', tier: 3, kind: 'combo', maxRank: 1,
    requiresCards: ['gun_split_2', 'gun_explosive'],
    effects: { splitExplosive: true },
    en: 'Split Blast', zh: '分裂子弹爆炸',
    descEn: 'Secondary split bullets also trigger AoE explosions on hit — ultimate screen-clear!',
    descZh: '次级分裂子弹命中同样触发范围爆炸，清潮融化首领神级连携！',
  }),
  makeCard({
    id: 'gun_pierce', skillId: 'gun', tier: 2, kind: 'upgrade', maxRank: 1,
    requiresSkills: ['dry_ice'],
    effects: { gunDmgPct: 0.30, pierceAdd: 1 },
    en: 'Bullet Pierce', zh: '子弹穿透',
    descEn: 'Gun DMG +30% and bullet pierce +1.',
    descZh: '枪械伤害 +30%，子弹穿透 +1。',
  }),
  makeCard({
    id: 'gun_ricochet', skillId: 'gun', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['drone'],
    effects: { wallBounceAdd: 1 },
    en: 'Wall Ricochet', zh: '子弹弹射',
    descEn: 'Bullets bounce off arena borders +1 time to re-hit enemies.',
    descZh: '子弹触碰屏幕边缘反弹 +1 次，精准补伤首领。',
  }),
  makeCard({
    id: 'gun_pierce_bounce', skillId: 'gun', tier: 3, kind: 'evolution', maxRank: 1,
    requiresCards: ['gun_pierce', 'gun_ricochet'], bypassPrereqAtMetaLevel: 26,
    effects: { wallBounceAdd: 1, pierceAdd: 1 },
    en: 'Pierce Ricochet', zh: '穿透弹射',
    descEn: 'Bullet wall bounce +1 and pierce +1!',
    descZh: '子弹弹射次数 +1，同时穿透次数 +1！',
  }),
  makeCard({
    id: 'gun_fire_bullet', skillId: 'gun', tier: 2, kind: 'evolution', maxRank: 1,
    requiresSkills: ['thermobaric'], requiresCards: ['thermo_impact'], bypassPrereqAtMetaLevel: 14,
    excludesCards: ['gun_split_2', 'gun_electro_bullet', 'gun_cryo_bullet'],
    effects: { convertElement: 'fire', gunDmgPct: 0.30, burnDuration: 2.5, burnCoeff: 0.35 },
    en: 'Fire Bullets', zh: '火焰子弹',
    descEn: 'Converts Gun to Fire (+30% DMG) and applies Burn. Counters Frost Beasts & Healers.',
    descZh: '枪械转化为火焰属性（伤害 +30%）并附加灼烧，专克寒霜兽与治疗僵尸。',
  }),
  makeCard({
    id: 'gun_electro_bullet', skillId: 'gun', tier: 2, kind: 'evolution', maxRank: 1,
    requiresSkills: ['electro_pierce'], requiresCards: ['elec_paralyze_amp'], bypassPrereqAtMetaLevel: 14,
    excludesCards: ['gun_split_2', 'gun_fire_bullet', 'gun_cryo_bullet'],
    effects: { convertElement: 'electric', gunDmgPct: 0.30, paralyzeDuration: 0.5 },
    en: 'Electro Bullets', zh: '电磁子弹',
    descEn: 'Converts Gun to Electric (+30% DMG) and applies 0.5s Paralyze. Counters Abyssal Boss.',
    descZh: '枪械转化为电系属性（伤害 +30%）并附加 0.5 秒麻痹，克制深海巨兽。',
  }),
  makeCard({
    id: 'gun_cryo_bullet', skillId: 'gun', tier: 2, kind: 'evolution', maxRank: 1,
    requiresSkills: ['ice_storm'], requiresCards: ['ice_dmg'], bypassPrereqAtMetaLevel: 14,
    excludesCards: ['gun_split_2', 'gun_fire_bullet', 'gun_electro_bullet'],
    effects: { convertElement: 'ice', gunDmgPct: 0.30, freezeDuration: 0.5 },
    en: 'Cryo Bullets', zh: '急冻子弹',
    descEn: 'Converts Gun to Ice (+30% DMG) and applies 0.5s Freeze. Unlocks Cryo Shards.',
    descZh: '枪械转化为冰系属性（伤害 +30%）并附加 0.5 秒冰冻，解锁「分裂冰片」。',
  }),
  makeCard({
    id: 'gun_cryo_shards', skillId: 'gun', tier: 3, kind: 'evolution', maxRank: 1,
    requiresCards: ['gun_cryo_bullet'],
    effects: { cryoShardCount: 4, cryoShardDmgRatio: 0.55, cryoShardFreeze: 0.6 },
    en: 'Cryo Shards', zh: '分裂冰片',
    descEn: 'Hitting frozen foes erupts 4 freezing ice shards around the target!',
    descZh: '急冻子弹命中冻结目标时爆裂出 4 枚附带冰冻的极寒冰片！',
  }),

  // =========================================================================
  // 1. THERMOBARIC BOMB ('thermobaric')
  // =========================================================================
  learnCard('thermobaric'),
  makeCard({
    id: 'thermo_burst', skillId: 'thermobaric', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 1,
    requiresSkills: ['thermobaric'],
    effects: { shotsAdd: 1 },
    en: 'Thermo Burst +1', zh: '温压弹连发+',
    descEn: 'Fires +1 consecutive Thermobaric shell per cast.',
    descZh: '温压弹连发次数 +1。',
  }),
  makeCard({
    id: 'thermo_blast_dmg', skillId: 'thermobaric', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['thermobaric'],
    effects: { dmgPct: 0.80 },
    en: 'Thermal Detonation', zh: '热能爆炸',
    descEn: 'Thermobaric explosion damage +80%.',
    descZh: '温压弹爆炸伤害 +80%。',
  }),
  makeCard({
    id: 'thermo_blast_rad', skillId: 'thermobaric', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['thermobaric'],
    effects: { radiusPct: 0.80 },
    en: 'Thermal Expansion', zh: '热能爆发',
    descEn: 'Thermobaric explosion radius +80%.',
    descZh: '温压弹爆炸范围 +80%。',
  }),
  makeCard({
    id: 'thermo_impact', skillId: 'thermobaric', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['thermobaric'],
    effects: { dmgPct: 0.40, knockbackPct: 0.50 },
    en: 'Thermo Impact', zh: '温压冲击',
    descEn: 'Thermobaric DMG +40% and knockback +50%.',
    descZh: '温压弹伤害 +40%，击退距离 +50%。',
  }),
  makeCard({
    id: 'thermo_incinerate', skillId: 'thermobaric', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 10,
    requiresSkills: ['thermobaric'],
    effects: { burnDuration: 2.0, burnCoeff: 0.45 },
    en: 'Thermal Incineration', zh: '热能焚身',
    descEn: 'Thermobaric hits ignite targets for 2.0s of intense Fire burn.',
    descZh: '温压弹爆炸令敌人陷入 2 秒高额火焰灼烧。',
  }),
  makeCard({
    id: 'thermo_super_blast', skillId: 'thermobaric', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['thermobaric'],
    requiresCards: ['thermo_blast_dmg', 'thermo_blast_rad'],
    excludesCards: ['thermo_burst'],
    bypassPrereqAtMetaLevel: 26,
    bypassExcludesAtMetaLevel: 26,
    effects: { superBlast: true, dmgPct: 1.20, radiusPct: 0.60, pierceAdd: 2 },
    en: 'Super Blast', zh: '超爆弹',
    descEn: 'Upgrades Thermobaric into a colossal penetrating Super Blast (+120% DMG, +60% radius, +2 pierce)!',
    descZh: '进化为巨型「超爆弹」：伤害 +120%、范围 +60%、穿透 +2！',
  }),

  // =========================================================================
  // 2. DRY ICE BOMB ('dry_ice')
  // =========================================================================
  learnCard('dry_ice'),
  makeCard({
    id: 'dry_ice_burst', skillId: 'dry_ice', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 1,
    requiresSkills: ['dry_ice'],
    effects: { shotsAdd: 1 },
    en: 'Dry Ice Burst +1', zh: '干冰弹连发+',
    descEn: 'Fires +1 consecutive Dry Ice icicle per cast.',
    descZh: '干冰弹连发次数 +1。',
  }),
  makeCard({
    id: 'dry_ice_dmg', skillId: 'dry_ice', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['dry_ice'],
    effects: { dmgPct: 0.60 },
    en: 'Dry Ice Amp', zh: '干冰弹增伤',
    descEn: 'Dry Ice direct and shard damage +60%.',
    descZh: '干冰弹与分裂冰片伤害 +60%。',
  }),
  makeCard({
    id: 'dry_ice_freeze', skillId: 'dry_ice', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['dry_ice'],
    effects: { dmgPct: 0.30, freezeDuration: 1.5 },
    en: 'Flash Freeze', zh: '急冻寒冰',
    descEn: 'Dry Ice DMG +30% and Freeze duration +1.5s.',
    descZh: '干冰弹伤害 +30%，冻结时间 +1.5 秒。',
  }),
  makeCard({
    id: 'dry_ice_pierce', skillId: 'dry_ice', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 10,
    requiresSkills: ['dry_ice'],
    effects: { dmgPct: 0.30, pierceAdd: 2 },
    en: 'Cryo Penetration', zh: '低温贯穿',
    descEn: 'Dry Ice DMG +30% and pierce +2.',
    descZh: '干冰弹伤害 +30%，穿透 +2。',
  }),
  makeCard({
    id: 'dry_ice_volley', skillId: 'dry_ice', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 14,
    requiresSkills: ['dry_ice'],
    effects: { volleyAdd: 1 },
    en: 'Dry Ice Volley', zh: '干冰弹齐射',
    descEn: 'Launches +1 parallel Dry Ice icicle per shot.',
    descZh: '干冰弹齐射冰锥数量 +1。',
  }),
  makeCard({
    id: 'dry_ice_glacier', skillId: 'dry_ice', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['dry_ice'],
    requiresCards: ['dry_ice_dmg', 'dry_ice_freeze', 'dry_ice_pierce'],
    bypassPrereqAtMetaLevel: 26,
    effects: { giantGlacier: true, dmgPct: 1.30, pierceAdd: 4, radiusPct: 0.80 },
    en: 'Giant Glacier', zh: '极寒大冰弹',
    descEn: 'Launches a massive piercing glacier crushing entire columns (+130% DMG, +4 pierce)!',
    descZh: '发射巨型极寒冰弹贯穿整条防线（伤害 +130%、穿透 +4）！',
  }),
  makeCard({
    id: 'combo_ice_cdr', skillId: 'dry_ice', tier: 3, kind: 'combo', maxRank: 1,
    requiresSkills: ['dry_ice', 'ice_storm'],
    effects: { iceCdrPct: 0.20, iceDmgPct: 0.20 },
    en: 'Cryo Resonance', zh: '冰系缩减',
    descEn: 'Dry Ice + Ice Storm Combo: All Ice skills gain -20% cooldown and +20% DMG!',
    descZh: '【连携】干冰弹+冰暴发生器：全冰系技能冷却 -20%，伤害 +20%！',
  }),

  // =========================================================================
  // 3. ELECTRO PIERCE ('electro_pierce')
  // =========================================================================
  learnCard('electro_pierce'),
  makeCard({
    id: 'elec_dmg', skillId: 'electro_pierce', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['electro_pierce'],
    effects: { dmgPct: 0.80 },
    en: 'Electro Amp', zh: '电磁增伤',
    descEn: 'Electro Pierce sky-bolt damage +80%.',
    descZh: '电磁穿刺伤害 +80%。',
  }),
  makeCard({
    id: 'elec_split', skillId: 'electro_pierce', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 1,
    requiresSkills: ['electro_pierce'],
    effects: { boltsAdd: 1 },
    en: 'Electro Split', zh: '电磁分流',
    descEn: 'Strikes +1 additional target simultaneously.',
    descZh: '电磁穿刺同时落雷目标 +1。',
  }),
  makeCard({
    id: 'elec_paralyze_amp', skillId: 'electro_pierce', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['electro_pierce'],
    effects: { dmgPct: 0.30, paralyzeDuration: 1.5 },
    en: 'Paralyze Surge', zh: '麻痹增伤',
    descEn: 'Electro Pierce DMG +30% and Paralyze duration +1.5s.',
    descZh: '电磁穿刺伤害 +30%，麻痹时间 +1.5 秒。',
  }),
  makeCard({
    id: 'elec_pursuit', skillId: 'electro_pierce', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['electro_pierce'],
    effects: { dmgPct: 1.50, recastOnKill: true },
    en: 'Electro Pursuit', zh: '电磁追捕',
    descEn: 'Electro Pierce DMG +150%; killing a foe immediately triggers a bonus strike!',
    descZh: '电磁穿刺伤害 +150%，击杀目标立即追加一次落雷！',
  }),
  makeCard({
    id: 'elec_fission', skillId: 'electro_pierce', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['electro_pierce'],
    requiresCards: ['elec_split'],
    bypassPrereqAtMetaLevel: 26,
    effects: { fissionOrbs: 4, fissionCoeff: 0.55 },
    en: 'Electro Fission', zh: '电磁裂变',
    descEn: 'Sky-bolt splits into 4 arcing electro orbs sweeping surrounding zombies!',
    descZh: '落雷命中后分裂出 4 枚高速电球横扫四周尸群！',
  }),
  makeCard({
    id: 'elec_nuclear', skillId: 'electro_pierce', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['electro_pierce'],
    requiresCards: ['elec_dmg', 'elec_pursuit'],
    bypassPrereqAtMetaLevel: 26,
    effects: { nuclearField: true, fieldDuration: 4.0, fieldTickCoeff: 0.70 },
    en: 'Nuclear Electro', zh: '核能电磁',
    descEn: 'Leaves a lingering 4.0s radioactive shock field frying all enemies inside!',
    descZh: '落雷处生成持续 4 秒的核能电磁力场，高频电击范围内敌人！',
  }),
  makeCard({
    id: 'combo_elec_cdr', skillId: 'electro_pierce', tier: 3, kind: 'combo', maxRank: 1,
    requiresSkills: ['electro_pierce', 'arc_electron'],
    effects: { electricCdrPct: 0.20, electricDmgPct: 0.20 },
    en: 'Electric Resonance', zh: '电系缩减',
    descEn: 'Electro Pierce + Arc Electron Combo: All Electric skills gain -20% CD and +20% DMG!',
    descZh: '【连携】电磁穿刺+跃迁电子：全电系技能冷却 -20%，伤害 +20%！',
  }),

  // =========================================================================
  // 4. ARMORED CAR ('armored_car')
  // =========================================================================
  learnCard('armored_car'),
  makeCard({
    id: 'car_repeat', skillId: 'armored_car', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 1,
    requiresSkills: ['armored_car'],
    effects: { carsAdd: 1 },
    en: 'Consecutive Charge +1', zh: '连续出击+',
    descEn: 'Dispatches +1 additional Armored Car per wave.',
    descZh: '每次触发额外多派 1 辆装甲车冲锋。',
  }),
  makeCard({
    id: 'car_dmg', skillId: 'armored_car', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['armored_car'],
    effects: { dmgPct: 0.60 },
    en: 'Ramming Engine', zh: '增伤装置',
    descEn: 'Armored Car collision damage +60%.',
    descZh: '装甲车碾压伤害 +60%。',
  }),
  makeCard({
    id: 'car_slow', skillId: 'armored_car', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['armored_car'],
    effects: { slowFactor: 0.50, slowDuration: 3.0 },
    en: 'Crush Slow', zh: '碾压减速',
    descEn: 'Enemies struck by Armored Car are slowed by 50% for 3.0s.',
    descZh: '被装甲车碾压的敌人减速 50%，持续 3 秒。',
  }),
  makeCard({
    id: 'car_armament', skillId: 'armored_car', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 10,
    requiresSkills: ['armored_car'],
    effects: { widthPct: 0.40, stunDuration: 0.8, knockbackPct: 0.40 },
    en: 'Armament Upgrade', zh: '军备强化',
    descEn: 'Armored Car width +40%, knockback +40%, and stun +0.8s.',
    descZh: '装甲车宽度 +40%、击退 +40%，附加 0.8 秒重眩晕。',
  }),
  makeCard({
    id: 'car_heavy_tank', skillId: 'armored_car', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['armored_car'],
    requiresCards: ['car_dmg', 'car_armament'],
    bypassPrereqAtMetaLevel: 26,
    effects: { heavyTank: true, dmgPct: 1.40, knockbackPct: 0.80 },
    en: 'Heavy Tank', zh: '重型坦克',
    descEn: 'Transforms Armored Car into an unstoppable Heavy Tank (+140% DMG, massive knockback)!',
    descZh: '进化为「重型坦克」：伤害 +140%，强力震退碾碎一切地面尸潮！',
  }),
  makeCard({
    id: 'combo_scorched_earth', skillId: 'armored_car', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['armored_car', 'thermobaric'],
    effects: { fireTrail: true, trailDuration: 4.5, trailPctHpPerSec: 0.006, trailCoeff: 0.50 },
    en: 'Scorched Earth', zh: '焦土策略',
    descEn: 'Armored Car + Thermobaric Combo: Fiery war train leaves a %HP burning trail across the lane!',
    descZh: '【连携】装甲车+温压弹：化作烈焰战车，驶过路径留下百分比灼烧焦土！',
  }),
  makeCard({
    id: 'combo_steel_deluge', skillId: 'armored_car', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['armored_car', 'airstrike'],
    effects: { carsAdd: 2, dmgPct: 0.50, airstrikeBonusCar: true },
    en: 'Steel Deluge', zh: '钢铁洪流',
    descEn: 'Armored Car + Airstrike Combo: Launches a 3-wide tank wave (+50% DMG) alongside bombing runs!',
    descZh: '【连携】装甲车+空投轰炸：装甲车数量 +2、伤害 +50%，打造钢铁洪流！',
  }),

  // =========================================================================
  // 5. HIGH-ENERGY RAY ('high_energy_ray')
  // =========================================================================
  learnCard('high_energy_ray'),
  makeCard({
    id: 'ray_dmg', skillId: 'high_energy_ray', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['high_energy_ray'],
    effects: { dmgPct: 0.60 },
    en: 'Ray Amp', zh: '射线增伤',
    descEn: 'High-Energy Ray damage +60%.',
    descZh: '高能射线伤害 +60%。',
  }),
  makeCard({
    id: 'ray_widen', skillId: 'high_energy_ray', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 1,
    requiresSkills: ['high_energy_ray'],
    effects: { widthPct: 1.50 },
    en: 'Ray Diffusion', zh: '射线扩散',
    descEn: 'High-Energy Ray beam width +150%.',
    descZh: '高能射线光束宽度 +150%。',
  }),
  makeCard({
    id: 'ray_cripple', skillId: 'high_energy_ray', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 6,
    requiresSkills: ['high_energy_ray'],
    effects: { slowFactor: 0.20, slowDuration: 1.0 },
    en: 'Crippling Ray', zh: '射线致残',
    descEn: 'Ray hits reduce zombie move speed by 80% for 1.0s.',
    descZh: '射线命中令敌人移速骤降 80%，持续 1 秒。',
  }),
  makeCard({
    id: 'ray_overload', skillId: 'high_energy_ray', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['high_energy_ray'],
    effects: { hitsMult: 2.0, cdPenaltyPct: 0.50 },
    en: 'High-Energy Overload', zh: '高能过载',
    descEn: 'Doubles Ray hit count (CD +50% until Ray Lv.22).',
    descZh: '射线伤害段数翻倍（22 级前冷却 +50%）。',
  }),
  makeCard({
    id: 'ray_light_wave', skillId: 'high_energy_ray', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['high_energy_ray'],
    requiresAnyCards: [['ray_overload'], ['ray_dmg', 'ray_widen']],
    bypassPrereqAtMetaLevel: 26,
    effects: { fullScreenWave: true, dmgPct: 1.00 },
    en: 'High-Energy Light Wave', zh: '高能光波',
    descEn: 'Unleashes a full-screen sweeping energy wave obliterating air & ground (+100% DMG)!',
    descZh: '进化为全屏横扫的「高能光波」，伤害 +100% 涤荡战场！',
  }),
  makeCard({
    id: 'ray_sweep', skillId: 'high_energy_ray', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['high_energy_ray'],
    requiresCards: ['ray_cripple', 'ray_widen'],
    bypassPrereqAtMetaLevel: 26,
    effects: { sweepArc: true, dmgPct: 0.75 },
    en: 'Sweeping Ray', zh: '扫荡射线',
    descEn: 'Beam sweeps across the entire lane arc crippling every enemy in its path (+75% DMG)!',
    descZh: '射线化作扇形扫荡光幕横扫全场并大幅致残（伤害 +75%）！',
  }),
  makeCard({
    id: 'combo_energy_amp', skillId: 'high_energy_ray', tier: 3, kind: 'combo', maxRank: 1,
    requiresSkills: ['high_energy_ray', 'guided_laser'],
    effects: { energyDmgPct: 0.40, energyCdrPct: 0.10 },
    en: 'Energy Synergy', zh: '能量强化',
    descEn: 'Ray + Guided Laser Combo: All Energy skills gain +40% DMG and -10% cooldown!',
    descZh: '【连携】高能射线+制导激光：全能量系技能伤害 +40%、冷却 -10%！',
  }),

  // =========================================================================
  // 6. GUIDED LASER ('guided_laser')
  // =========================================================================
  learnCard('guided_laser'),
  makeCard({
    id: 'laser_dmg', skillId: 'guided_laser', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['guided_laser'],
    effects: { dmgPct: 0.60 },
    en: 'Laser Amp', zh: '激光增伤',
    descEn: 'Guided Laser beam damage +60%.',
    descZh: '制导激光伤害 +60%。',
  }),
  makeCard({
    id: 'laser_duration', skillId: 'guided_laser', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 2,
    requiresSkills: ['guided_laser'],
    effects: { durationAdd: 1.5 },
    en: 'Sustained Irradiation', zh: '持续照射',
    descEn: 'Guided Laser beam duration +1.5s.',
    descZh: '制导激光持续照射时间 +1.5 秒。',
  }),
  makeCard({
    id: 'laser_focus', skillId: 'guided_laser', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 6,
    requiresSkills: ['guided_laser'],
    effects: { mainTargetDmgPct: 2.00 },
    en: 'Focused Beam', zh: '聚焦',
    descEn: 'Main locked target takes +200% laser damage — Boss melter!',
    descZh: '对主锁定目标伤害额外 +200%，首领点杀神技！',
  }),
  makeCard({
    id: 'laser_refract', skillId: 'guided_laser', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 10,
    requiresSkills: ['guided_laser'],
    effects: { subBeamsAdd: 2, subBeamRatio: 0.55 },
    en: 'Tracking Refraction', zh: '追踪折射',
    descEn: 'Refracts +2 sub-beams onto nearby enemies (55% DMG).',
    descZh: '锁定目标向外折射 +2 道子激光追踪周边僵尸。',
  }),
  makeCard({
    id: 'laser_focus_blast', skillId: 'guided_laser', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['guided_laser'],
    requiresCards: ['laser_focus'],
    bypassPrereqAtMetaLevel: 26,
    effects: { focusExplode: true, explodeCoeff: 2.2, explodeRadius: 56 },
    en: 'Focus Detonation', zh: '焦点引爆',
    descEn: 'Finishing focus triggers a massive orbital energy explosion around the target!',
    descZh: '聚焦照射引爆目标周围造成巨额能量范围爆炸！',
  }),
  makeCard({
    id: 'combo_guided_electro', skillId: 'guided_laser', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['guided_laser', 'electro_pierce'],
    effects: { tickElectroChance: 0.35, tickElectroCoeff: 0.65 },
    en: 'Guided Electro', zh: '制导电磁',
    descEn: 'Guided Laser + Electro Pierce Combo: Laser ticks have 35% chance to call down sky-bolts!',
    descZh: '【连携】制导激光+电磁穿刺：激光每次跳伤有 35% 概率引动电磁穿刺！',
  }),

  // =========================================================================
  // 7. CYCLONE CANNON ('cyclone')
  // =========================================================================
  learnCard('cyclone'),
  makeCard({
    id: 'cyclone_dmg', skillId: 'cyclone', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['cyclone'],
    effects: { dmgPct: 0.60 },
    en: 'Wind Power', zh: '风力加强',
    descEn: 'Cyclone Wind tick damage +60%.',
    descZh: '旋风加农伤害 +60%。',
  }),
  makeCard({
    id: 'cyclone_expand', skillId: 'cyclone', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 2,
    requiresSkills: ['cyclone'],
    effects: { radiusPct: 0.60, dmgPenalty: -0.20 },
    en: 'Vortex Expansion', zh: '气旋扩张',
    descEn: 'Cyclone pull radius +60% (-20% DMG).',
    descZh: '旋风范围与吸附半径 +60%（伤害 -20%）。',
  }),
  makeCard({
    id: 'cyclone_extend', skillId: 'cyclone', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['cyclone'],
    effects: { durationPct: 1.00 },
    en: 'Extended Current', zh: '延长气流',
    descEn: 'Cyclone duration +100%.',
    descZh: '旋风持续时间 +100%。',
  }),
  makeCard({
    id: 'cyclone_assault', skillId: 'cyclone', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 10,
    requiresSkills: ['cyclone'],
    effects: { speedPct: 0.40, durationPct: 0.30 },
    en: 'Assault Cyclone', zh: '强袭旋风',
    descEn: 'Cyclone roaming speed +40% and duration +30%.',
    descZh: '旋风移速 +40%，持续时间 +30%。',
  }),
  makeCard({
    id: 'cyclone_twin', skillId: 'cyclone', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['cyclone'],
    requiresAnyCards: [['cyclone_extend'], ['cyclone_dmg', 'cyclone_expand']],
    bypassPrereqAtMetaLevel: 26,
    effects: { countAdd: 1, durationPenalty: -0.20 },
    en: 'Twin Cyclone', zh: '双重旋风',
    descEn: 'Spawns 2 simultaneous cyclones controlling the whole field!',
    descZh: '同时释放 2 道巨型龙卷风席卷全场！',
  }),
  makeCard({
    id: 'trial_fire_tornado', skillId: 'cyclone', tier: 2, kind: 'combo',
    requiresSkills: ['cyclone'], requiresAnySkills: ['thermobaric', 'fuel_bomb'],
    effects: { fireVortex: true, radiusPct: 0.25, dmgPct: 0.35 },
    en: 'Fire Tornado · Field Trial', zh: '火龙卷 · 战地试用',
    descEn: 'This run only. Cyclones touching burning or fire-struck foes ignite (+25% radius, +35% damage).',
    descZh: '仅本局。旋风接触燃烧或刚被火焰命中的敌人后点燃，范围 +25%，伤害 +35%。',
  }),
  makeCard({
    id: 'combo_fire_tornado', skillId: 'cyclone', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['cyclone'],
    requiresAnySkills: ['thermobaric', 'fuel_bomb'],
    effects: { fireVortex: true, radiusPct: 0.50, dmgPct: 0.80, burnDuration: 3.0 },
    en: 'Fire Tornado', zh: '火龙卷',
    descEn: 'Cyclone + Fire Combo: Touching burning foes expands into an infernal Fire Tornado (+80% DMG)!',
    descZh: '【连携】风火燎原：旋风接触燃烧目标进化为巨型「火龙卷」，范围 +50%、伤害 +80%！',
  }),
  makeCard({
    id: 'combo_frost_cyclone', skillId: 'cyclone', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['cyclone', 'ice_storm'],
    effects: { frostVortex: true, freezeChance: 0.25, dmgPct: 0.60 },
    en: 'Frost Cyclone', zh: '冰霜加农',
    descEn: 'Cyclone + Ice Storm Combo: Tornado chills and freezes pulled foes (+60% DMG)!',
    descZh: '【连携】旋风+冰暴：龙卷风附加极寒冻结效果，伤害 +60%！',
  }),
  makeCard({
    id: 'combo_thunder_cyclone', skillId: 'cyclone', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['cyclone', 'arc_electron'],
    effects: { thunderVortex: true, arcChance: 0.30, dmgPct: 0.60 },
    en: 'Thunder Cyclone', zh: '闪电加农',
    descEn: 'Cyclone + Arc Electron Combo: Tornado crackles with paralyzing chain lightning (+60% DMG)!',
    descZh: '【连携】旋风+跃迁电子：旋风持续向外释放麻痹闪电链，伤害 +60%！',
  }),

  // =========================================================================
  // 8. FUEL BOMB ('fuel_bomb')
  // =========================================================================
  learnCard('fuel_bomb'),
  makeCard({
    id: 'fuel_repeat', skillId: 'fuel_bomb', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 1,
    requiresSkills: ['fuel_bomb'],
    effects: { castsAdd: 1 },
    en: 'Fuel Burst +1', zh: '燃油弹连发+',
    descEn: 'Lobs +1 additional Fuel Bomb per cast.',
    descZh: '燃油弹连发投掷 +1 次。',
  }),
  makeCard({
    id: 'fuel_dmg', skillId: 'fuel_bomb', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['fuel_bomb'],
    effects: { dmgPct: 0.60, dotPct: 0.60 },
    en: 'Flame Invasion', zh: '火焰侵袭',
    descEn: 'Fuel Bomb impact and blazing zone burn damage +60%.',
    descZh: '燃油弹爆炸与火海灼烧伤害 +60%。',
  }),
  makeCard({
    id: 'fuel_expand', skillId: 'fuel_bomb', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['fuel_bomb'],
    effects: { radiusPct: 0.60 },
    en: 'Blaze Expansion', zh: '燃烧扩张',
    descEn: 'Fuel Bomb blazing zone radius +60%.',
    descZh: '燃油火海燃烧范围 +60%。',
  }),
  makeCard({
    id: 'fuel_duration', skillId: 'fuel_bomb', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 10,
    requiresSkills: ['fuel_bomb'],
    effects: { durationAdd: 3.0 },
    en: 'Sustained Burn', zh: '持续燃烧',
    descEn: 'Fuel Bomb blazing zone lasts +3.0s longer.',
    descZh: '燃油火海持续时间 +3 秒。',
  }),
  makeCard({
    id: 'fuel_sulfur', skillId: 'fuel_bomb', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['fuel_bomb'],
    requiresCards: ['fuel_dmg'],
    bypassPrereqAtMetaLevel: 26,
    effects: { sulfurBurn: true, dmgPct: 0.80, antiHealPct: 0.80 },
    en: 'Sulfur Flame', zh: '硫化火焰',
    descEn: 'Ignites blue-hot sulfur fire (+80% DMG) suppressing enemy healing by 80%!',
    descZh: '进化为「硫化火焰」：灼烧伤害 +80% 并强力压制敌人 80% 回血！',
  }),
  makeCard({
    id: 'combo_fuel_death_blast', skillId: 'fuel_bomb', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['fuel_bomb', 'thermobaric'],
    effects: { burnDeathBlast: true, blastCoeff: 1.8, blastRadius: 52 },
    en: 'Burning Death Blast', zh: '死亡爆炸',
    descEn: 'Fuel Bomb + Thermobaric Combo: Enemies dying while burning explode in fiery AoE!',
    descZh: '【连携】燃油弹+温压弹：处于燃烧状态的敌人阵亡时引发剧烈连锁火爆！',
  }),

  // =========================================================================
  // 9. ICE STORM GENERATOR ('ice_storm')
  // =========================================================================
  learnCard('ice_storm'),
  makeCard({
    id: 'ice_dmg', skillId: 'ice_storm', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['ice_storm'],
    effects: { dmgPct: 0.60 },
    en: 'Ice Storm Amp', zh: '冰暴增伤',
    descEn: 'Ice Storm blizzard damage +60%.',
    descZh: '冰暴发生器伤害 +60%。',
  }),
  makeCard({
    id: 'ice_expand', skillId: 'ice_storm', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 2,
    requiresSkills: ['ice_storm'],
    effects: { radiusPct: 0.50 },
    en: 'Blizzard Expansion', zh: '冰暴扩张',
    descEn: 'Ice Storm blizzard radius +50%.',
    descZh: '冰暴范围 +50%。',
  }),
  makeCard({
    id: 'ice_extend', skillId: 'ice_storm', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['ice_storm'],
    effects: { durationAdd: 2.0, dmgPenalty: -0.50 },
    en: 'Extended Blizzard', zh: '冰暴延续',
    descEn: 'Ice Storm lasts +2.0s longer (-50% tick DMG).',
    descZh: '冰暴持续时间 +2 秒（单次跳伤 -50%）。',
  }),
  makeCard({
    id: 'ice_zone', skillId: 'ice_storm', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['ice_storm'],
    effects: { centerDmgPct: 1.00 },
    en: 'Blizzard Core Zone', zh: '冰暴地带',
    descEn: 'Enemies near the blizzard center take +100% damage.',
    descZh: '冰暴中心区域的敌人承受额外 +100% 伤害。',
  }),
  makeCard({
    id: 'ice_chain', skillId: 'ice_storm', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['ice_storm'],
    effects: { castsAdd: 1 },
    en: 'Chain Blizzard', zh: '连环冰暴',
    descEn: 'Drops +1 additional Ice Storm per cast.',
    descZh: '每次触发额外连环释放 +1 次冰暴。',
  }),
  makeCard({
    id: 'ice_eye', skillId: 'ice_storm', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['ice_storm'],
    requiresCards: ['ice_extend', 'ice_zone'],
    bypassPrereqAtMetaLevel: 26,
    effects: { eyeOfStorm: true, centerFreezeDuration: 2.5, burstCoeff: 2.6 },
    en: 'Eye of the Storm', zh: '冰暴之眼',
    descEn: 'Deeply freezes the blizzard eye for 2.5s and triggers a colossal ice shatter burst!',
    descZh: '形成绝对零度「冰暴之眼」，深度冻结 2.5 秒并引爆巨额极寒爆裂！',
  }),
  makeCard({
    id: 'combo_ice_cyclone', skillId: 'ice_storm', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['ice_storm', 'cyclone'],
    bypassPrereqAtMetaLevel: 26,
    effects: { pullIntoBlizzard: true, dmgPct: 0.70 },
    en: 'Ice Storm Cannon', zh: '冰暴加农',
    descEn: 'Ice Storm + Cyclone Combo: Vortexes nearby mobs straight into the freezing center (+70% DMG)!',
    descZh: '【连携】冰暴+旋风：在冰暴中心生成强力漩涡吸怪聚冻，伤害 +70%！',
  }),

  // =========================================================================
  // 10. ARC ELECTRON ('arc_electron')
  // =========================================================================
  learnCard('arc_electron'),
  makeCard({
    id: 'arc_compound', skillId: 'arc_electron', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 2,
    requiresSkills: ['arc_electron'],
    effects: { initialTargetsAdd: 1, dmgPenalty: -0.20 },
    en: 'Compound Electron', zh: '复合电子',
    descEn: 'Initial lightning targets +1 (-20% DMG).',
    descZh: '初始跃迁目标 +1（伤害 -20%）。',
  }),
  makeCard({
    id: 'arc_high_volt', skillId: 'arc_electron', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['arc_electron'],
    effects: { dmgPct: 0.30, paralyzeDuration: 1.0 },
    en: 'High-Volt Electron', zh: '高压电子',
    descEn: 'Arc Electron DMG +30% and Paralyze +1.0s.',
    descZh: '跃迁电子伤害 +30%，麻痹时间 +1 秒。',
  }),
  makeCard({
    id: 'arc_ion_blast', skillId: 'arc_electron', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['arc_electron'],
    effects: { bounceBlastRadius: 38, bounceBlastRatio: 0.55 },
    en: 'Ion Explosion', zh: '电离爆炸',
    descEn: 'Every lightning bounce triggers a 55% DMG electric shockwave.',
    descZh: '每次跃迁弹射都触发小范围电离爆炸。',
  }),
  makeCard({
    id: 'arc_bounce_plus', skillId: 'arc_electron', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['arc_electron'],
    effects: { bouncesAdd: 2 },
    en: 'Bounces +2', zh: '弹射次数+2',
    descEn: 'Arc Electron chain bounces +2.',
    descZh: '跃迁电子弹射次数 +2。',
  }),
  makeCard({
    id: 'arc_perpetual', skillId: 'arc_electron', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['arc_electron'],
    requiresCards: ['arc_compound'],
    bypassPrereqAtMetaLevel: 26,
    effects: { perpetualArc: true, bouncesAdd: 8, dmgPct: 0.50 },
    en: 'Perpetual Electron', zh: '永动电子',
    descEn: 'Supercharges Arc Electron with +8 bounces and +50% DMG — endless lightning storm!',
    descZh: '进化为「永动电子」：弹射次数 +8、伤害 +50%，闪电连绵不绝！',
  }),
  makeCard({
    id: 'arc_spontaneous', skillId: 'arc_electron', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['arc_electron'],
    requiresCards: ['arc_high_volt', 'arc_ion_blast'],
    bypassPrereqAtMetaLevel: 26,
    effects: { chainExplosions: true, dmgPct: 0.90 },
    en: 'Spontaneous Electron', zh: '自发电子',
    descEn: 'Ion explosions trigger secondary lightning arcs across clustered mobs (+90% DMG)!',
    descZh: '进化为「自发电子」：电离爆炸自发引燃二次电链轰击，伤害 +90%！',
  }),

  // =========================================================================
  // 11. COMPRESSED AIR BLADE ('air_blade')
  // =========================================================================
  learnCard('air_blade'),
  makeCard({
    id: 'blade_multi', skillId: 'air_blade', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 2,
    requiresSkills: ['air_blade'],
    effects: { slashesAdd: 1 },
    en: 'Multi-Slash +1', zh: '气刃连斩',
    descEn: 'Fires +1 consecutive compressed Air Blade.',
    descZh: '压缩气刃连斩次数 +1。',
  }),
  makeCard({
    id: 'blade_dmg', skillId: 'air_blade', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['air_blade'],
    effects: { dmgPct: 0.60 },
    en: 'Air Blade Amp', zh: '气刃增伤',
    descEn: 'Compressed Air Blade damage +60%.',
    descZh: '压缩气刃伤害 +60%。',
  }),
  makeCard({
    id: 'blade_wave', skillId: 'air_blade', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['air_blade'],
    effects: { widthPct: 0.50, knockbackPct: 0.50 },
    en: 'Blade Wind Wave', zh: '气刃风波',
    descEn: 'Air Blade width +50% and knockback +50%.',
    descZh: '气刃宽度 +50%，击退力度 +50%。',
  }),
  makeCard({
    id: 'blade_slow', skillId: 'air_blade', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['air_blade'],
    effects: { slowFactor: 0.55, slowDuration: 2.5 },
    en: 'Gale Slow', zh: '风刃减速',
    descEn: 'Air Blade slashes slow enemies by 45% for 2.5s.',
    descZh: '气刃命中令目标减速 45%，持续 2.5 秒。',
  }),
  makeCard({
    id: 'blade_storm', skillId: 'air_blade', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['air_blade'],
    requiresCards: ['blade_multi'],
    requiresCardRanks: { blade_multi: 2 },
    bypassPrereqAtMetaLevel: 26,
    effects: { rapidBarrage: true, slashesAdd: 3, dmgPct: 0.60 },
    en: 'Blade Storm', zh: '气刃风暴',
    descEn: 'Unleashes a rapid multi-slash windstorm (+3 slashes, +60% DMG)!',
    descZh: '进化为狂暴「气刃风暴」：瞬间倾泻额外 3 道强力风刃，伤害 +60%！',
  }),
  makeCard({
    id: 'blade_cryo_wave', skillId: 'air_blade', tier: 3, kind: 'evolution', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['air_blade'],
    requiresCards: ['blade_wave'],
    bypassPrereqAtMetaLevel: 26,
    effects: { dmgPct: 0.50, freezeDuration: 1.0 },
    en: 'Subzero Blade Wave', zh: '低温风波',
    descEn: 'Freezing crescent slash deals +50% DMG and freezes struck foes for 1.0s!',
    descZh: '进化为「低温风波」：伤害 +50%，穿透敌群并附加 1 秒冰冻！',
  }),
  makeCard({
    id: 'combo_cyclone_blade', skillId: 'air_blade', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['air_blade', 'cyclone'],
    bypassPrereqAtMetaLevel: 31,
    effects: { spawnMiniCyclone: true, miniCycloneDuration: 2.0 },
    en: 'Cyclone Air Blade', zh: '旋风气刃',
    descEn: 'Air Blade + Cyclone Combo: Blade impacts spawn roaming mini-cyclones!',
    descZh: '【连携】气刃+旋风：气刃命中目标时额外生成小型龙卷风持续卷怪！',
  }),

  // =========================================================================
  // 12. CARPET AIRSTRIKE ('airstrike')
  // =========================================================================
  learnCard('airstrike'),
  makeCard({
    id: 'airstrike_dmg', skillId: 'airstrike', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['airstrike'],
    effects: { dmgPct: 0.60 },
    en: 'Bombardment Amp', zh: '轰炸增伤',
    descEn: 'Carpet Airstrike blast damage +60%.',
    descZh: '空投轰炸伤害 +60%。',
  }),
  makeCard({
    id: 'airstrike_repeat', skillId: 'airstrike', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 2,
    requiresSkills: ['airstrike'],
    effects: { passesAdd: 1 },
    en: 'Repeated Bombing', zh: '连续轰炸',
    descEn: 'Calls +1 additional bombing pass per activation.',
    descZh: '空投轰炸连续空袭波次 +1。',
  }),
  makeCard({
    id: 'airstrike_stun', skillId: 'airstrike', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['airstrike'],
    effects: { stunDuration: 1.0, radiusPct: 0.25 },
    en: 'Concussion Bombs', zh: '震撼弹',
    descEn: 'Airstrike stun +1.0s and blast radius +25%.',
    descZh: '轰炸眩晕时长 +1 秒，爆炸范围 +25%。',
  }),
  makeCard({
    id: 'airstrike_precision', skillId: 'airstrike', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['airstrike'],
    effects: { centerDmgPct: 1.50 },
    en: 'Precision Strike', zh: '精准打击',
    descEn: 'Direct center impact deals +150% damage.',
    descZh: '轰炸核心落点伤害额外 +150%。',
  }),
  makeCard({
    id: 'combo_tactical_nuke', skillId: 'airstrike', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['airstrike', 'thermobaric'],
    requiresCards: ['airstrike_dmg', 'airstrike_precision'],
    bypassPrereqAtMetaLevel: 26,
    effects: { tacticalNuke: true, dmgPct: 1.80, radiusPct: 0.75, falloutDuration: 5.0 },
    en: 'Tactical Nuke', zh: '战术核弹',
    descEn: 'Airstrike + Thermobaric Combo: Drops a colossal Tactical Nuke (+180% DMG, burning fallout)!',
    descZh: '【连携】空投轰炸+温压弹：投下毁天灭地的「战术核弹」，伤害 +180% 并留下辐射火海！',
  }),

  // =========================================================================
  // 13. DRONE STRIKE ('drone')
  // =========================================================================
  learnCard('drone'),
  makeCard({
    id: 'drone_count', skillId: 'drone', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 2,
    requiresSkills: ['drone'],
    effects: { countAdd: 1 },
    en: 'Drone Count +1', zh: '无人机数量+1',
    descEn: 'Deploys +1 additional combat drone per wave.',
    descZh: '巡航战斗无人机数量 +1。',
  }),
  makeCard({
    id: 'drone_dmg', skillId: 'drone', tier: 2, kind: 'upgrade', maxRank: 2,
    requiresSkills: ['drone'],
    effects: { dmgPct: 0.60 },
    en: 'Drone Amp', zh: '无人机增伤',
    descEn: 'Drone impact damage +60%.',
    descZh: '无人机冲击伤害 +60%。',
  }),
  makeCard({
    id: 'drone_duration', skillId: 'drone', tier: 2, kind: 'upgrade', maxRank: 2, minMetaLevel: 6,
    requiresSkills: ['drone'],
    effects: { durationAdd: 2.5 },
    en: 'Endurance Battery', zh: '续航升级',
    descEn: 'Drone patrol duration +2.5s.',
    descZh: '无人机续航时间 +2.5 秒。',
  }),
  makeCard({
    id: 'drone_slow', skillId: 'drone', tier: 2, kind: 'upgrade', maxRank: 1, minMetaLevel: 10,
    requiresSkills: ['drone'],
    effects: { slowFactor: 0.60, slowDuration: 2.0 },
    en: 'Impact Slow', zh: '撞击减速',
    descEn: 'Drone impacts slow struck enemies by 40% for 2.0s.',
    descZh: '无人机撞击目标附加 40% 减速（2 秒）。',
  }),
  makeCard({
    id: 'combo_flame_drone', skillId: 'drone', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['drone', 'thermobaric'],
    bypassPrereqAtMetaLevel: 26,
    effects: { igniteOnHit: true, burnDuration: 3.0, dmgPct: 0.50 },
    en: 'Flame Drones', zh: '烈焰无人机',
    descEn: 'Drone + Thermobaric Combo: Sweeping drones ignite every foe they touch (+50% DMG)!',
    descZh: '【连携】无人机+温压弹：无人机全身燃火，撞击即点燃沿途敌群并增伤 +50%！',
  }),
  makeCard({
    id: 'combo_drone_blade', skillId: 'drone', tier: 3, kind: 'combo', maxRank: 1, minMetaLevel: 14,
    requiresSkills: ['drone', 'air_blade'],
    effects: { fireAirBlades: true, bladeInterval: 1.2, dmgPct: 0.40 },
    en: 'Blade Drones', zh: '无人机气刃',
    descEn: 'Drone + Air Blade Combo: Patrolling drones periodically fire sweeping Air Blades (+40% DMG)!',
    descZh: '【连携】无人机+压缩气刃：无人机巡航期间周期发射横扫风刃（伤害 +40%）！',
  }),
];

export const DRAFT_CARD_MAP = Object.create(null);
for (const card of DRAFT_CARDS) {
  if (DRAFT_CARD_MAP[card.id]) {
    throw new Error(`Duplicate draft card id: ${card.id}`);
  }
  DRAFT_CARD_MAP[card.id] = card;
}

// Strict referential validation at module load
for (const skillId of SKILL_IDS) {
  const sk = SKILLS[skillId];
  if (!sk) throw new Error(`Missing SKILLS entry for ${skillId}`);
  if (!DAMAGE_TYPES.includes(sk.damageType)) {
    throw new Error(`Invalid damageType "${sk.damageType}" on skill ${skillId}`);
  }
}
for (const card of DRAFT_CARDS) {
  if (!SKILLS[card.skillId]) throw new Error(`Card ${card.id} references unknown skill ${card.skillId}`);
  for (const sk of card.requiresSkills) {
    if (!SKILLS[sk]) throw new Error(`Card ${card.id} requires unknown skill ${sk}`);
  }
  for (const sk of card.requiresAnySkills) {
    if (!SKILLS[sk]) throw new Error(`Card ${card.id} requiresAny unknown skill ${sk}`);
  }
  for (const reqId of card.requiresCards) {
    if (!DRAFT_CARD_MAP[reqId]) throw new Error(`Card ${card.id} requires unknown card ${reqId}`);
  }
  for (const group of card.requiresAnyCards) {
    for (const reqId of group) {
      if (!DRAFT_CARD_MAP[reqId]) throw new Error(`Card ${card.id} requiresAny unknown card ${reqId}`);
    }
  }
  for (const exId of card.excludesCards) {
    if (!DRAFT_CARD_MAP[exId]) throw new Error(`Card ${card.id} excludes unknown card ${exId}`);
  }
  if (card.requiresCardRanks) {
    for (const reqId of Object.keys(card.requiresCardRanks)) {
      if (!DRAFT_CARD_MAP[reqId]) throw new Error(`Card ${card.id} requiresCardRanks unknown card ${reqId}`);
    }
  }
}

export function getSkill(id) {
  return typeof id === 'string' ? SKILLS[id] || null : null;
}

export function getCard(id) {
  return typeof id === 'string' ? DRAFT_CARD_MAP[id] || null : null;
}

export function getSkillMilestones(skillId) {
  const sk = getSkill(skillId);
  return sk ? sk.milestones : [];
}

/**
 * Computes the multiplicative damage scaling from a skill's out-of-run meta level.
 * Strictly monotonic across Lv.1..30 (Gun) and Lv.1..31 (Active Skills).
 */
export function getSkillMetaMultiplier(skillId, metaLv = 1) {
  const sk = getSkill(skillId);
  if (!sk) return 1;
  const lv = clamp(Math.floor(Number(metaLv) || 1), 1, sk.maxMetaLevel);
  const linearBase = 1 + (lv - 1) * 0.08;
  let milestoneBonus = 0;
  for (const m of sk.milestones) {
    if (lv >= m.level && m.dmgBonus) milestoneBonus += m.dmgBonus;
  }
  const result = sk.isGun ? linearBase * (1 + milestoneBonus) : linearBase + milestoneBonus;
  return Math.round(result * 1000) / 1000;
}

/**
 * Aggregates passive perks unlocked by a skill's out-of-run meta level.
 */
export function getSkillMetaPerks(skillId, metaLv = 1) {
  const sk = getSkill(skillId);
  const perks = {};
  if (!sk) return perks;
  const lv = clamp(Math.floor(Number(metaLv) || 1), 1, sk.maxMetaLevel);
  for (const m of sk.milestones) {
    if (lv >= m.level && m.passive) {
      for (const [k, v] of Object.entries(m.passive)) {
        if (typeof v === 'number' && typeof perks[k] === 'number') {
          perks[k] += v;
        } else {
          perks[k] = v;
        }
      }
    }
  }
  return perks;
}

/**
 * In-run XP required to level up from `lv` to `lv + 1` (Run Lv.1 -> Lv.20 across 20 waves).
 */
export function xpRequiredForRunLevel(lv) {
  const level = Math.max(1, Math.floor(Number(lv) || 1));
  return Math.round(18 + 12 * level + 2.2 * level * level);
}

/**
 * Checks whether a Draft Card is eligible to appear in the current run's draft pool.
 * Enforces:
 * - 4-Active-Skill slot cap for 'learn' cards (+ Commander unlock gate if provided)
 * - Max stack rank per card
 * - Skill meta-level gates (minMetaLevel)
 * - Prerequisite skills & prerequisite cards (AND / OR-of-ANDs / min card rank)
 * - Mutual exclusions (excludesCards)
 * - Meta-level prerequisite/exclusion bypasses (e.g. Gun Lv.14/18/26, Skill Lv.26/31)
 */
export function isFireTrialStage(state) {
  return state?.stageNumber === 1 && state.fireTrialStage === true;
}

export function isCardEligible(cardOrId, runState, metaSkillLevels = null) {
  const card = typeof cardOrId === 'string' ? DRAFT_CARD_MAP[cardOrId] : cardOrId;
  if (!card || !SKILLS[card.skillId]) return false;
  if (card.id === 'trial_fire_tornado' && !isFireTrialStage(runState)) return false;

  const upgrades = runState?.upgrades && typeof runState.upgrades === 'object' ? runState.upgrades : {};
  const learned = Array.isArray(runState?.learnedSkills) ? runState.learnedSkills : [];
  const learnedSet = new Set(learned);
  const levels = metaSkillLevels || runState?.metaStats?.skillLevels || {};
  const skillMetaLv = Math.max(1, Math.floor(Number(levels[card.skillId]) || 1));

  // 1. Max rank check
  const currentRank = Math.max(0, Math.floor(Number(upgrades[card.id]) || 0));
  if (currentRank >= card.maxRank) return false;

  // 2. Learn card rules
  if (card.kind === 'learn') {
    if (card.skillId === 'gun') return false;
    if (learnedSet.has(card.skillId)) return false;
    if (learned.length >= MAX_ACTIVE_SKILLS) return false;
    const unlocked = runState?.metaStats?.unlockedSkills;
    if (unlocked) {
      const hasUnlock = Array.isArray(unlocked)
        ? unlocked.includes(card.skillId)
        : unlocked instanceof Set
          ? unlocked.has(card.skillId)
          : Boolean(unlocked[card.skillId]);
      if (!hasUnlock && !(card.skillId === 'cyclone' && isFireTrialStage(runState))) return false;
    }
    return true;
  }

  // 3. Primary skill must be owned (Gun is always owned in Slot 0)
  if (card.skillId !== 'gun' && !learnedSet.has(card.skillId)) return false;

  // 4. Out-of-run skill meta-level gate
  if (card.minMetaLevel > 1 && skillMetaLv < card.minMetaLevel) return false;

  // 5. Mutual exclusions (unless bypassed by high meta level, e.g. Thermo Lv.26)
  const bypassExcludes = Boolean(
    card.bypassExcludesAtMetaLevel && skillMetaLv >= card.bypassExcludesAtMetaLevel
  );
  if (!bypassExcludes && card.excludesCards.length > 0) {
    for (const exId of card.excludesCards) {
      if ((upgrades[exId] || 0) > 0) return false;
    }
  }

  // 6. Prerequisites (can be bypassed at bypassPrereqAtMetaLevel)
  const bypassPrereq = Boolean(
    card.bypassPrereqAtMetaLevel && skillMetaLv >= card.bypassPrereqAtMetaLevel
  );
  if (!bypassPrereq) {
    for (const reqSkill of card.requiresSkills) {
      if (reqSkill !== 'gun' && !learnedSet.has(reqSkill)) return false;
    }
    if (card.requiresAnySkills.length > 0) {
      const hasAnySkill = card.requiresAnySkills.some(
        (reqSkill) => reqSkill === 'gun' || learnedSet.has(reqSkill)
      );
      if (!hasAnySkill) return false;
    }
    for (const reqCardId of card.requiresCards) {
      const neededRank = card.requiresCardRanks?.[reqCardId] ?? 1;
      if ((upgrades[reqCardId] || 0) < neededRank) return false;
    }
    if (card.requiresAnyCards.length > 0) {
      const hasAnyGroup = card.requiresAnyCards.some((group) =>
        group.every((reqCardId) => (upgrades[reqCardId] || 0) >= 1)
      );
      if (!hasAnyGroup) return false;
    }
  }

  return true;
}

export function getEligibleCards(runState, metaSkillLevels = null) {
  return DRAFT_CARDS.filter((card) => isCardEligible(card, runState, metaSkillLevels));
}

freezeDeep(SKILLS);
freezeDeep(DRAFT_CARDS);
freezeDeep(DRAFT_CARD_MAP);
