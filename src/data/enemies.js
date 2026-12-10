/**
 * 1:1 《向僵尸开炮》 Enemy & Boss Catalog (Stages 1–200).
 *
 * - 18 Iconic Regular Zombie Archetypes (+ mini_rusher split spawn)
 * - 11 Iconic Bosses with authentic elemental immunities, weaknesses & mechanics
 * - Elite Modifiers for Wave 5/10/15 Elites and Era 3+ Dual Elites
 * - resolveElementResist() unified damage-type & ballistic multiplier resolver
 */
import { DAMAGE_TYPES, freezeDeep } from '../shared.js';

const BASE_S1_WALKER_HP = 45;
const BASE_S1_WALKER_DMG = 12;

function enemy(cfg) {
  const {
    id,
    en,
    zh,
    roleEn,
    roleZh,
    descEn,
    descZh,
    layer = 'ground',
    isBoss = false,
    bossTier = null,
    firstStage = 1,
    hpMult = 1.0,
    speed = 30,
    damageMult = 1.0,
    range = 0,
    attackCooldown = 1.2,
    radius = 12,
    xp = 2,
    threat = 1,
    priority = false,
    resists = {},
    ballisticMult = 1.0,
    pierceBlock = 0,
    hitShield = 0,
    healOnFreeze = 0,
    statusImmune = [],
    statusResist = {},
    special = null,
  } = cfg;

  return {
    id,
    name: { en, zh },
    role: { en: roleEn, zh: roleZh },
    description: { en: descEn, zh: descZh },
    layer,
    isBoss,
    bossTier,
    firstStage,
    hpMult,
    speed,
    damageMult,
    range,
    attackCooldown,
    radius,
    xp,
    threat,
    priority,
    resists,
    ballisticMult,
    pierceBlock,
    hitShield,
    healOnFreeze,
    statusImmune,
    statusResist,
    special,
    // Baseline Stage-1 compatibility aliases for legacy readers/renderers
    hp: Math.max(1, Math.round(BASE_S1_WALKER_HP * hpMult)),
    damage: Math.max(1, Math.round(BASE_S1_WALKER_DMG * damageMult)),
    attackInterval: attackCooldown,
    attackRange: range,
    armor: 0,
  };
}

export const ENEMIES = {
  // =========================================================================
  // 18 ICONIC REGULAR ZOMBIE ARCHETYPES
  // =========================================================================
  walker: enemy({
    id: 'walker',
    en: 'Walker Zombie', zh: '普通僵尸',
    roleEn: 'Grunt', roleZh: '步兵',
    descEn: 'Baseline frontline zombie marching steadily toward the defense wall.',
    descZh: '最基础的普通尸潮单位，稳步逼近城墙并啃咬防线。',
    firstStage: 1, hpMult: 1.0, speed: 30, damageMult: 1.0, attackCooldown: 1.2, radius: 12, xp: 2, threat: 1,
  }),
  hyena: enemy({
    id: 'hyena',
    en: 'Swift Hyena', zh: '迅捷鬣狗',
    roleEn: 'Rusher', roleZh: '突进',
    descEn: 'High-speed early rusher that threatens 100% HP 3-star clears. Weak to Fire (+50%).',
    descZh: '移速极快的突袭猎犬，极易抢先啃墙破坏三星满血！弱点：火焰伤害 +50%。',
    firstStage: 2, hpMult: 0.65, speed: 50, damageMult: 0.8, attackCooldown: 0.95, radius: 10, xp: 2, threat: 2,
    resists: { fire: 1.5 },
  }),
  heavy: enemy({
    id: 'heavy',
    en: 'Heavy Zombie', zh: '沉重僵尸',
    roleEn: 'Bruiser', roleZh: '重型',
    descEn: 'High-HP wall breaker immune to Stun and Knockback. Weak to Ice (+50%).',
    descZh: '高血量攻城重型僵尸，免疫眩晕与击退。弱点：冰系伤害 +50%。',
    firstStage: 5, hpMult: 2.6, speed: 20, damageMult: 1.8, attackCooldown: 1.5, radius: 17, xp: 5, threat: 4,
    resists: { ice: 1.5 },
    statusImmune: ['stun', 'knockback'],
  }),
  twohead: enemy({
    id: 'twohead',
    en: 'Twin-Head Zombie', zh: '双头僵尸',
    roleEn: 'Mauler', roleZh: '狂咬',
    descEn: 'Ferocious two-headed zombie with rapid melee wall DPS. Weak to Fire & Electric (+50%).',
    descZh: '近战啃墙频率极高的双头变异体。弱点：火系与电系伤害 +50%。',
    firstStage: 1, hpMult: 1.8, speed: 27, damageMult: 1.4, attackCooldown: 0.9, radius: 14, xp: 3, threat: 3,
    resists: { fire: 1.5, electric: 1.5 },
  }),
  crow: enemy({
    id: 'crow',
    en: 'Carrion Crow', zh: '食腐鸟',
    roleEn: 'Flying', roleZh: '空中',
    descEn: 'AIRBORNE: 100% immune to ground-only skills (Armored Car, Fuel Bomb). Weak to Wind & Electric (+50%).',
    descZh: '【空中单位】完全免疫地面技能（装甲车、燃油弹火海、地雷）！弱点：风系与电系 +50%。',
    layer: 'air', firstStage: 6, hpMult: 0.85, speed: 41, damageMult: 0.9, attackCooldown: 1.0, radius: 11, xp: 3, threat: 3,
    resists: { wind: 1.5, electric: 1.5 },
    special: { flying: true, groundImmune: true },
  }),
  wasp: enemy({
    id: 'wasp',
    en: 'Mutant Wasp', zh: '异化毒蜂',
    roleEn: 'Air Ranged', roleZh: '空射',
    descEn: 'AIRBORNE + RANGED: Immune to ground skills; hovers near the wall firing venom stingers. Weak to Fire & Ice (+50%).',
    descZh: '【空中远程】免疫地面技能，逼近防线悬停齐射毒刺。弱点：火系与冰系 +50%。',
    layer: 'air', firstStage: 21, hpMult: 1.1, speed: 36, damageMult: 1.1, range: 105, attackCooldown: 1.6, radius: 11, xp: 4, threat: 4,
    priority: true,
    resists: { fire: 1.5, ice: 1.5 },
    special: { flying: true, groundImmune: true, ranged: true, projectileSpeed: 210, projectileKind: 'stinger' },
  }),
  basketball: enemy({
    id: 'basketball',
    en: 'Basketball Zombie', zh: '篮球僵尸',
    roleEn: 'Ranged', roleZh: '远程',
    descEn: 'Stops at mid-close range to lob basketballs at the wall. Weak to Fire & Ice (+50%).',
    descZh: '逼近防线中近距离停步投掷篮球，三星满血头号隐患。弱点：火系与冰系 +50%。',
    firstStage: 4, hpMult: 1.25, speed: 29, damageMult: 1.2, range: 95, attackCooldown: 1.7, radius: 13, xp: 3, threat: 3,
    priority: true,
    resists: { fire: 1.5, ice: 1.5 },
    special: { ranged: true, projectileSpeed: 195, projectileKind: 'basketball' },
  }),
  tennis: enemy({
    id: 'tennis',
    en: 'Tennis Zombie', zh: '网球僵尸',
    roleEn: 'Anti-Gun', roleZh: '抗弹远程',
    descEn: 'Ranged rapid server taking -50% Gun/Ballistic damage! Counter with Electric (+50%).',
    descZh: '高频发球远程僵尸，承受枪械/弹道伤害 -50%！弱点：电系伤害 +50%。',
    firstStage: 14, hpMult: 1.35, speed: 32, damageMult: 1.1, range: 100, attackCooldown: 1.2, radius: 12, xp: 4, threat: 4,
    priority: true,
    ballisticMult: 0.5,
    resists: { electric: 1.5 },
    special: { ranged: true, projectileSpeed: 245, projectileKind: 'tennis' },
  }),
  antenna: enemy({
    id: 'antenna',
    en: 'Antenna Zombie', zh: '天线僵尸',
    roleEn: 'Shock Ranged', roleZh: '电击远程',
    descEn: 'Mid-range electric zapper resisting -50% Electric DMG. Weak to Fire & Physical (+50%).',
    descZh: '中距离发射电击攻击防线，电系减伤 50%。弱点：火系与物理伤害 +50%。',
    firstStage: 17, hpMult: 1.3, speed: 27, damageMult: 1.3, range: 120, attackCooldown: 1.8, radius: 13, xp: 4, threat: 4,
    priority: true,
    resists: { electric: 0.5, fire: 1.5, physical: 1.5 },
    special: { ranged: true, projectileSpeed: 280, projectileKind: 'zap' },
  }),
  shield: enemy({
    id: 'shield',
    en: 'Riot Shield Zombie', zh: '持盾僵尸',
    roleEn: 'Bulwark', roleZh: '重盾',
    descEn: 'Takes -50% Ballistic DMG, reduces projectile pierce by 1, immune to Burn & Knockback. Weak to Electric (+50%).',
    descZh: '前排防暴盾挡弹，弹道减伤 50% 且削减 1 点穿透，免疫灼烧与击退。弱点：电系 +50%。',
    firstStage: 8, hpMult: 2.2, speed: 23, damageMult: 1.2, attackCooldown: 1.3, radius: 15, xp: 4, threat: 4,
    ballisticMult: 0.5,
    pierceBlock: 1,
    resists: { electric: 1.5 },
    statusImmune: ['burn', 'knockback'],
    special: { shieldBearer: true },
  }),
  armored: enemy({
    id: 'armored',
    en: 'Armored Zombie', zh: '护甲僵尸',
    roleEn: 'Vanguard', roleZh: '重甲',
    descEn: 'Spawns with a 6-hit damage & debuff immunity shield and -50% Physical DMG. Weak to Energy (+50%).',
    descZh: '入场自带 6 次免疫伤害与控制的护甲盾，物理减伤 50%。弱点：能量伤害 +50%。',
    firstStage: 16, hpMult: 1.9, speed: 26, damageMult: 1.3, attackCooldown: 1.3, radius: 14, xp: 4, threat: 4,
    hitShield: 6,
    resists: { physical: 0.5, energy: 1.5 },
    special: { hitShieldDebuffImmune: true },
  }),
  bandage: enemy({
    id: 'bandage',
    en: 'Bandage Medic', zh: '绷带僵尸',
    roleEn: 'Healer', roleZh: '医疗',
    descEn: 'Regenerates 3% HP/s & heals nearby allies. Takes +100% Fire & 2× Burn (Burn cuts healing by 75%)!',
    descZh: '每秒自回 3% 生命并治疗友军（精英会召唤幼体）。火伤 +100%、双倍灼烧且灼烧禁疗 75%！',
    firstStage: 9, hpMult: 1.6, speed: 26, damageMult: 1.0, attackCooldown: 1.3, radius: 13, xp: 4, threat: 4,
    priority: true,
    resists: { fire: 2.0 },
    special: {
      healer: true,
      selfRegenPct: 0.03,
      auraHealPct: 0.025,
      auraRange: 96,
      burnMult: 2.0,
      burnAntiHeal: 0.75,
      eliteSummonKind: 'mini_rusher',
      eliteSummonCount: 3,
      eliteSummonInterval: 8.0,
    },
  }),
  flame: enemy({
    id: 'flame',
    en: 'Flame Zombie', zh: '火焰僵尸',
    roleEn: 'Pyro', roleZh: '烈焰',
    descEn: 'Resists -50% Fire DMG, immune to Burn, and ignites the wall on melee hit. Weak to Ice (+50%).',
    descZh: '火系减伤 50% 且免疫灼烧，攻击城墙附加持续灼烧。弱点：冰系伤害 +50%。',
    firstStage: 12, hpMult: 1.7, speed: 29, damageMult: 1.3, attackCooldown: 1.2, radius: 14, xp: 4, threat: 3,
    resists: { fire: 0.5, ice: 1.5 },
    statusImmune: ['burn'],
    special: { wallIgniteDpsMult: 0.35, wallIgniteDuration: 3.0 },
  }),
  lizard: enemy({
    id: 'lizard',
    en: 'Thunder Lizard', zh: '闪电蜥蜴',
    roleEn: 'Striker', roleZh: '雷蜥',
    descEn: 'Rapid multi-hit melee shreds Wall Immunity stacks! Resists -50% Electric & Paralyze; weak to Ice & Fire (+50%).',
    descZh: '高频多段近战疯狂消耗防线免疫次数！电系与麻痹抗性 50%、免疫击退。弱点：冰火 +50%。',
    firstStage: 11, hpMult: 1.4, speed: 41, damageMult: 1.2, attackCooldown: 0.55, radius: 12, xp: 4, threat: 4,
    resists: { electric: 0.5, ice: 1.5, fire: 1.5 },
    statusImmune: ['knockback'],
    statusResist: { paralyze: 0.5 },
    special: { multiHit: 2 },
  }),
  frostbeast: enemy({
    id: 'frostbeast',
    en: 'Frost Beast', zh: '寒霜兽',
    roleEn: 'Glacier Wall', roleZh: '冰龟',
    descEn: 'Iconic living wall that blocks projectile pierce and resists Freeze/Burn/Paralyze/KB. Takes +200% Fire DMG!',
    descZh: '经典拦截肉盾「冰龟」：阻挡子弹穿透，免疫冻结/灼烧/麻痹/击退。弱点：火系伤害 +200%！',
    firstStage: 22, hpMult: 3.4, speed: 18, damageMult: 1.6, attackCooldown: 1.5, radius: 18, xp: 6, threat: 5,
    pierceBlock: 99,
    resists: { fire: 3.0 },
    statusImmune: ['freeze', 'burn', 'paralyze', 'knockback'],
    special: { blocksProjectiles: true },
  }),
  berserker: enemy({
    id: 'berserker',
    en: 'Chainsaw Berserker', zh: '蛮力电锯',
    roleEn: 'Berserker', roleZh: '狂暴',
    descEn: 'Below 30% HP gains 2.5s Invulnerability + 2× Speed burst — ONLY Freeze stops it! Weak to Ice (+50%).',
    descZh: '血量低于 30% 触发 2.5 秒无敌+双倍速狂暴冲锋，唯有冰冻可阻断！弱点：冰系 +50%。',
    firstStage: 26, hpMult: 2.4, speed: 30, damageMult: 2.0, attackCooldown: 1.0, radius: 15, xp: 5, threat: 5,
    resists: { ice: 1.5 },
    statusImmune: ['stun', 'paralyze', 'knockback'],
    special: {
      enrageThreshold: 0.30,
      enrageDuration: 2.5,
      enrageInvuln: true,
      enrageSpeedMult: 2.0,
      stoppedByFreeze: true,
    },
  }),
  splitter: enemy({
    id: 'splitter',
    en: 'Parasite Splitter', zh: '寄生分裂者',
    roleEn: 'Brood', roleZh: '分裂',
    descEn: 'Splits into 3 fast Parasite Rushers (30% HP each) upon death. Weak to Fire (+50%).',
    descZh: '阵亡时分裂出 3 只高速寄生幼体猛扑城墙。弱点：火系与范围爆破 +50%。',
    firstStage: 51, hpMult: 1.5, speed: 29, damageMult: 1.0, attackCooldown: 1.2, radius: 14, xp: 4, threat: 4,
    resists: { fire: 1.5 },
    special: { splitKind: 'mini_rusher', splitCount: 3, splitHpMult: 0.30 },
  }),
  burrower: enemy({
    id: 'burrower',
    en: 'Tunnel Burrower', zh: '掘地虫',
    roleEn: 'Burrower', roleZh: '潜地',
    descEn: 'Burrows untargetable for the first 45% of the lane before surfacing near your wall! Weak to Physical & Ice (+50%).',
    descZh: '前半程 45% 距离潜地免疫锁定与攻击，临近防线破土突袭！弱点：物理与冰系 +50%。',
    firstStage: 52, hpMult: 1.4, speed: 38, damageMult: 1.4, attackCooldown: 1.1, radius: 12, xp: 4, threat: 4,
    resists: { physical: 1.5, ice: 1.5 },
    special: { burrowUntilRatio: 0.45 },
  }),

  // Split / Summon Minion
  mini_rusher: enemy({
    id: 'mini_rusher',
    en: 'Parasite Rusher', zh: '寄生幼体',
    roleEn: 'Swarm', roleZh: '幼体',
    descEn: 'Tiny fast rusher spawned by Parasite Splitters and Elite Bandage Medics.',
    descZh: '由寄生分裂者或精英绷带僵尸衍生出的高速幼体。',
    firstStage: 9, hpMult: 0.30, speed: 46, damageMult: 0.5, attackCooldown: 0.95, radius: 8, xp: 1, threat: 1,
    resists: { fire: 1.5 },
    special: { spawnedBySplit: true },
  }),

  // =========================================================================
  // 11 ICONIC BOSSES
  // =========================================================================
  boss_corpse_ball: enemy({
    id: 'boss_corpse_ball',
    en: 'Corpse Ball Overlord', zh: '尸球首领',
    roleEn: 'Boss · C', roleZh: '首领 · C',
    descEn: 'Rolling mountain of corpses that slams the defense wall. Tutorial progression boss; weak to Fire (+50%).',
    descZh: '滚滚压境的巨型尸球首领，半血狂暴加速重砸防线。弱点：火系伤害 +50%。',
    isBoss: true, bossTier: 'C', firstStage: 5,
    hpMult: 45, speed: 18, damageMult: 3.8, attackCooldown: 1.4, radius: 26, xp: 35, threat: 7,
    priority: true,
    resists: { fire: 1.5 },
    statusResist: { slow: 0.4, stun: 0.6 },
    special: { rollSmash: true, enrageThreshold: 0.5, enrageSpeedMult: 1.25 },
  }),
  boss_glutton: enemy({
    id: 'boss_glutton',
    en: 'The Glutton', zh: '暴食者',
    roleEn: 'Boss · B', roleZh: '首领 · B',
    descEn: 'Halves all debuff durations (-50%), resists -70% Wind, immune to Knockback. Counter with Energy (+50%)!',
    descZh: '负面状态时长减半，风系减伤 70% 且免疫击退！推荐能量射线与制导激光（能量 +50%）。',
    isBoss: true, bossTier: 'B', firstStage: 15,
    hpMult: 60, speed: 17, damageMult: 4.2, attackCooldown: 1.35, radius: 28, xp: 45, threat: 8,
    priority: true,
    resists: { wind: 0.3, energy: 1.5 },
    statusImmune: ['knockback'],
    statusResist: { allDebuffDuration: 0.5 },
    special: { debuffDurationMult: 0.5 },
  }),
  boss_abyssal: enemy({
    id: 'boss_abyssal',
    en: 'Abyssal Leviathan', zh: '深海巨兽',
    roleEn: 'Boss · A', roleZh: '首领 · A',
    descEn: 'Ranged 3-hit tentacle burst! Immune to Burn and recovers 0.8% HP when Frozen! Counter with Electric (+50%)!',
    descZh: '远程 3 段触手连击！免疫灼烧，且【被冰冻时反回 0.8% 血量】！推荐切电系（+50%）猛攻！',
    isBoss: true, bossTier: 'A', firstStage: 20,
    hpMult: 70, speed: 16, damageMult: 3.6, range: 105, attackCooldown: 2.2, radius: 29, xp: 55, threat: 9,
    priority: true,
    resists: { electric: 1.5 },
    healOnFreeze: 0.008,
    statusImmune: ['burn', 'knockback'],
    special: { ranged: true, multiHit: 3, projectileSpeed: 215, projectileKind: 'tentacle', electricArcBonus: true },
  }),
  boss_troll: enemy({
    id: 'boss_troll',
    en: 'Regenerating Troll', zh: '巨魔僵尸',
    roleEn: 'Boss · B', roleZh: '首领 · B',
    descEn: 'Regenerates 2.5% Max HP over 5s after taking damage; immune to Paralyze/Stun/KB. Counter with Fire/Burn (+50%)!',
    descZh: '受击后 5 秒内持续恢复 2.5% 最大生命，免疫麻痹/眩晕/击退。用火系灼烧压制回血（+50%）！',
    isBoss: true, bossTier: 'B', firstStage: 30,
    hpMult: 75, speed: 18, damageMult: 4.2, attackCooldown: 1.3, radius: 28, xp: 55, threat: 8,
    priority: true,
    resists: { fire: 1.5 },
    statusImmune: ['paralyze', 'stun', 'knockback'],
    special: { onHitRegenPct: 0.025, onHitRegenDuration: 5.0, burnAntiHeal: 0.75 },
  }),
  boss_harvester: enemy({
    id: 'boss_harvester',
    en: 'Harvester Drill', zh: '机械开垦者',
    roleEn: 'Boss · S', roleZh: '首领 · S',
    descEn: '75% PHYSICAL ARMOR (0.25x floor — no hard brick). Shred with Elemental Bullets + Wind/Ice (+50%)!',
    descZh: '【75% 物理重甲减伤】保留 25% 伤害保底，推荐元素子弹与风/冰（+50%）破甲击杀！',
    isBoss: true, bossTier: 'S', firstStage: 35,
    hpMult: 85, speed: 17, damageMult: 4.8, attackCooldown: 1.25, radius: 29, xp: 65, threat: 10,
    priority: true,
    resists: { physical: 0.25, wind: 1.5, ice: 1.5 },
    statusImmune: ['stun', 'burn', 'knockback'],
    special: { armoredDrill: true, armoredResist: 'physical' },
  }),
  boss_elem_breaker: enemy({
    id: 'boss_elem_breaker',
    en: 'Element Breaker', zh: '元素破解者',
    roleEn: 'Boss · S', roleZh: '首领 · S',
    descEn: '75% ELEMENTAL ARMOR (0.25x floor) & CC immune! Counter with Physical Split+Explosive Gun, Armored Car & Drone (+50% Phys)!',
    descZh: '【75% 全元素重甲减伤】且免疫控制！推荐物理分裂爆炸枪、装甲车与无人机（+50%）击破！',
    isBoss: true, bossTier: 'S', firstStage: 40,
    hpMult: 85, speed: 18, damageMult: 4.6, attackCooldown: 1.25, radius: 28, xp: 65, threat: 10,
    priority: true,
    resists: { fire: 0.25, ice: 0.25, electric: 0.25, wind: 0.25, energy: 0.25, physical: 1.5 },
    statusImmune: ['burn', 'freeze', 'paralyze', 'stun', 'slow', 'knockback'],
    special: { armoredResist: 'elemental' },
  }),
  boss_flame_overlord: enemy({
    id: 'boss_flame_overlord',
    en: 'Flame Overlord', zh: '烈焰掌控者',
    roleEn: 'Boss · S', roleZh: '首领 · S',
    descEn: 'Iconic progression boss ("火爹"): 75% Fire & Ice ARMOR (0.25x floor) with devastating wall-crushing flame slams!',
    descZh: '经典重甲首领「火爹」：75% 火/冰重甲减伤（保留 25% 保底），重击城墙造成烈焰爆发！',
    isBoss: true, bossTier: 'S', firstStage: 45,
    hpMult: 100, speed: 19, damageMult: 5.5, attackCooldown: 1.2, radius: 30, xp: 75, threat: 10,
    priority: true,
    resists: { fire: 0.25, ice: 0.25 },
    statusImmune: ['burn', 'freeze', 'knockback'],
    special: { flameSlam: true, wallIgniteDpsMult: 0.5 },
  }),
  boss_storm_vanguard: enemy({
    id: 'boss_storm_vanguard',
    en: 'Storm Vanguard', zh: '风暴先锋',
    roleEn: 'Boss · B', roleZh: '首领 · B',
    descEn: '75% Electric & Energy ARMOR (0.25x floor); periodically unleashes high-speed gust charges toward the wall!',
    descZh: '75% 电系与能量重甲减伤（保留 25% 保底），周期性发动疾风突进！推荐火/冰/物理击杀。',
    isBoss: true, bossTier: 'B', firstStage: 50,
    hpMult: 80, speed: 24, damageMult: 4.5, attackCooldown: 1.15, radius: 27, xp: 60, threat: 9,
    priority: true,
    resists: { electric: 0.25, energy: 0.25 },
    statusImmune: ['paralyze', 'knockback'],
    special: { gustChargeInterval: 6.0, gustChargeSpeedMult: 2.0, gustChargeDuration: 1.5 },
  }),
  boss_warden: enemy({
    id: 'boss_warden',
    en: 'Iron Warden', zh: '看守者',
    roleEn: 'Boss · B', roleZh: '首领 · B',
    descEn: 'Heavy fortress taking -65% Ballistic/Projectile DMG! Use non-ballistic Ice Storm (+50%), Fuel Bomb, and Lasers.',
    descZh: '重甲铁壁【弹道/子弹伤害减免 65%】！免疫控制，推荐非弹道技能：冰暴（+50%）、燃油弹与激光。',
    isBoss: true, bossTier: 'B', firstStage: 54,
    hpMult: 90, speed: 15, damageMult: 4.8, attackCooldown: 1.4, radius: 30, xp: 65, threat: 9,
    priority: true,
    ballisticMult: 0.35,
    resists: { ice: 1.5 },
    statusImmune: ['stun', 'paralyze', 'knockback'],
    special: { ironFortress: true },
  }),
  boss_chaos_maker: enemy({
    id: 'boss_chaos_maker',
    en: 'Chaos Maker', zh: '混沌制造者',
    roleEn: 'Boss · S+', roleZh: '终极首领 · S+',
    descEn: 'Apex S+ Boss (S100/150/200): Immune to ALL CC, -30% Elemental DMG, summons minions on hit & fires chaos bolts!',
    descZh: '终极 S+ 首领（100/150/200 关）：免疫全部控制，五系元素减伤 30%，受击召唤尸群并齐射混沌魔弹！',
    isBoss: true, bossTier: 'S+', firstStage: 100,
    hpMult: 135, speed: 17, damageMult: 5.8, range: 95, attackCooldown: 1.9, radius: 32, xp: 100, threat: 12,
    priority: true,
    resists: { fire: 0.7, ice: 0.7, electric: 0.7, wind: 0.7, energy: 0.7 },
    statusImmune: ['burn', 'freeze', 'paralyze', 'stun', 'slow', 'knockback'],
    special: {
      ranged: true,
      projectileSpeed: 230,
      projectileKind: 'chaos_bolt',
      summonOnHitCooldown: 4.5,
      summonKind: 'hyena',
      summonCount: 2,
      maxSummons: 10,
    },
  }),
  boss_wasp_queen: enemy({
    id: 'boss_wasp_queen',
    en: 'Mutant Wasp Queen', zh: '异化毒蜂王',
    roleEn: 'Air Boss · A', roleZh: '空中首领 · A',
    descEn: 'AIRBORNE + RANGED Boss! 100% immune to ground skills, fires twin stinger volleys & summons Mutant Wasps. Weak to Fire & Ice (+50%).',
    descZh: '【空中远程首领】完全免疫地面技能，双发毒刺齐射并召唤毒蜂群！弱点：火系与冰系 +50%。',
    layer: 'air', isBoss: true, bossTier: 'A', firstStage: 28,
    hpMult: 75, speed: 22, damageMult: 4.0, range: 110, attackCooldown: 1.8, radius: 27, xp: 60, threat: 9,
    priority: true,
    resists: { wind: 0.7, fire: 1.5, ice: 1.5 },
    statusImmune: ['knockback'],
    special: {
      flying: true,
      groundImmune: true,
      ranged: true,
      multiHit: 2,
      projectileSpeed: 225,
      projectileKind: 'queen_stinger',
      summonInterval: 10.0,
      summonKind: 'wasp',
      summonCount: 2,
      maxSummons: 6,
    },
  }),
};

export const REGULAR_ENEMY_KINDS = Object.freeze([
  'walker',
  'hyena',
  'heavy',
  'twohead',
  'crow',
  'wasp',
  'basketball',
  'tennis',
  'antenna',
  'shield',
  'armored',
  'bandage',
  'flame',
  'lizard',
  'frostbeast',
  'berserker',
  'splitter',
  'burrower',
]);

export const SUMMON_ENEMY_KINDS = Object.freeze(['mini_rusher']);

export const BOSS_KINDS = Object.freeze([
  'boss_corpse_ball',
  'boss_glutton',
  'boss_abyssal',
  'boss_troll',
  'boss_harvester',
  'boss_elem_breaker',
  'boss_flame_overlord',
  'boss_storm_vanguard',
  'boss_warden',
  'boss_chaos_maker',
  'boss_wasp_queen',
]);

export const ENEMY_KINDS = Object.freeze([
  ...REGULAR_ENEMY_KINDS,
  ...SUMMON_ENEMY_KINDS,
  ...BOSS_KINDS,
]);

export const ELITE_MODIFIERS = Object.freeze({
  frenzied: {
    id: 'frenzied',
    name: { en: 'Frenzied', zh: '狂暴' },
    desc: { en: '+25% speed and +20% wall damage.', zh: '移速 +25%，城墙伤害 +20%。' },
    speedMult: 1.25,
    damageMult: 1.2,
    hpMult: 1.0,
  },
  armored_shell: {
    id: 'armored_shell',
    name: { en: 'Fortified', zh: '重甲护壳' },
    desc: { en: '+25% HP and +4 hit-immunity shields.', zh: '生命 +25%，额外获得 4 次受击护盾。' },
    hpMult: 1.25,
    hitShieldAdd: 4,
  },
  regenerating: {
    id: 'regenerating',
    name: { en: 'Regenerating', zh: '嗜血再生' },
    desc: { en: 'Regenerates 1.5% Max HP/s unless burning.', zh: '每秒恢复 1.5% 最大生命（灼烧可压制）。' },
    regenPctPerSec: 0.015,
  },
  unstoppable: {
    id: 'unstoppable',
    name: { en: 'Unstoppable', zh: '霸体免控' },
    desc: { en: 'Immune to Stun, Knockback, and Slow.', zh: '免疫眩晕、击退与减速。' },
    statusImmuneAdd: ['stun', 'knockback', 'slow'],
  },
  vanguard_aura: {
    id: 'vanguard_aura',
    name: { en: 'Vanguard Aura', zh: '先驱疾行' },
    desc: { en: 'Nearby zombies move +25% faster.', zh: '周围尸群移速 +25%。' },
    hasteAuraRange: 100,
    hasteAuraBonus: 0.25,
  },
  volatile: {
    id: 'volatile',
    name: { en: 'Volatile', zh: '剧烈爆裂' },
    desc: { en: 'Deals heavy wall shockwave if it reaches the barricade.', zh: '贴墙阵亡时释放剧烈震荡冲击波。' },
    deathBlastWallDmgMult: 1.5,
  },
});

export const ELITE_MODIFIER_IDS = Object.freeze(Object.keys(ELITE_MODIFIERS));

export function canHitLayer(enemy, hitsAir = true) {
  return enemy?.layer !== 'air' || hitsAir;
}

export function getEnemyDef(kind) {
  return typeof kind === 'string' ? ENEMIES[kind] || null : null;
}

/**
 * Resolves the combined elemental & ballistic damage multiplier for an enemy.
 * - Weaknesses (> 1.0) are always preserved (e.g. Frost Beast +200% Fire -> 3.0).
 * - Resistances (< 1.0) and Immunities (0) are respected unless `ignoreResist` procs
 *   (Red/Supreme Bracer gem), which lifts sub-1.0 elemental/ballistic multipliers to 1.0.
 *   Note: Airborne ground-skill immunity is checked separately via `enemy.layer === 'air' && !skill.hitsAir`.
 */
export function resolveElementResist(
  enemyDef,
  damageType = 'physical',
  isBallistic = false,
  ignoreResist = false
) {
  const def = typeof enemyDef === 'string' ? ENEMIES[enemyDef] : enemyDef;
  if (!def) return 1;
  const type = DAMAGE_TYPES.includes(damageType) ? damageType : 'physical';

  let elemMult = Object.prototype.hasOwnProperty.call(def.resists || {}, type)
    ? def.resists[type]
    : 1;
  if (elemMult < 1 && ignoreResist) {
    elemMult = 1;
  }

  let ballMult = isBallistic ? (def.ballisticMult ?? 1) : 1;
  if (ballMult < 1 && ignoreResist) {
    ballMult = 1;
  }

  return Math.round(elemMult * ballMult * 1000) / 1000;
}

/**
 * Returns structured weakness tags for Pre-Stage Intel Panel (关卡情报).
 */
export function getEnemyWeaknesses(enemyDef) {
  const def = typeof enemyDef === 'string' ? ENEMIES[enemyDef] : enemyDef;
  if (!def || !def.resists) return [];
  const out = [];
  for (const type of DAMAGE_TYPES) {
    const mult = def.resists[type];
    if (typeof mult === 'number' && mult > 1) {
      out.push({ type, mult, bonusPct: Math.round((mult - 1) * 100) });
    }
  }
  return out;
}

/**
 * Returns structured resistance / immunity tags for Pre-Stage Intel Panel (关卡情报).
 */
export function getEnemyResists(enemyDef) {
  const def = typeof enemyDef === 'string' ? ENEMIES[enemyDef] : enemyDef;
  if (!def) return [];
  const out = [];
  if (def.layer === 'air') {
    out.push({ kind: 'ground_immune', label: { en: 'Flying (Ground Immune)', zh: '空中(免地)' } });
  }
  if ((def.ballisticMult ?? 1) < 1) {
    out.push({
      kind: 'ballistic',
      mult: def.ballisticMult,
      reducePct: Math.round((1 - def.ballisticMult) * 100),
      label: {
        en: `-${Math.round((1 - def.ballisticMult) * 100)}% Ballistic`,
        zh: `弹道-${Math.round((1 - def.ballisticMult) * 100)}%`,
      },
    });
  }
  if (def.healOnFreeze > 0) {
    out.push({ kind: 'heal_on_freeze', value: def.healOnFreeze, label: { en: 'Heals on Freeze!', zh: '冰冻回血!' } });
  }
  for (const type of DAMAGE_TYPES) {
    const mult = def.resists?.[type];
    if (typeof mult === 'number' && mult < 1) {
      out.push({
        kind: mult === 0 ? 'immune' : 'resist',
        type,
        mult,
        reducePct: Math.round((1 - mult) * 100),
      });
    }
  }
  return out;
}

// Sanity validation at module load
for (const kind of ENEMY_KINDS) {
  const row = ENEMIES[kind];
  if (!row) throw new Error(`Missing ENEMIES.${kind}`);
  if (row.layer !== 'ground' && row.layer !== 'air') {
    throw new Error(`ENEMIES.${kind}.layer must be ground or air`);
  }
  for (const key of ['hpMult', 'speed', 'damageMult', 'range', 'attackCooldown', 'radius', 'xp', 'ballisticMult']) {
    if (!Number.isFinite(row[key])) throw new Error(`ENEMIES.${kind}.${key} is not finite`);
  }
  if (!row.name?.en || !row.name?.zh || !row.description?.en || !row.description?.zh) {
    throw new Error(`ENEMIES.${kind} missing bilingual copy`);
  }
  for (const [k, v] of Object.entries(row.resists)) {
    if (!DAMAGE_TYPES.includes(k)) throw new Error(`ENEMIES.${kind}.resists has unknown type ${k}`);
    if (!Number.isFinite(v) || v < 0) throw new Error(`ENEMIES.${kind}.resists.${k} invalid`);
  }
}

freezeDeep(ENEMIES);
freezeDeep(ELITE_MODIFIERS);
