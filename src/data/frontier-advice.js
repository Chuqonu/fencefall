/**
 * Short, actionable loadout hints. A suggestion never changes the equipped
 * doctrine, available cards or combat. The first sector only suggests core
 * skills, so an early clear does not depend on commander upgrades.
 */
const plan = (doctrine, skills, zh, en) => ({
  doctrine, skills: skills.split(' '), hint: { zh, en },
});

const BOSSES = {
  boss_corpse_ball: plan('arc', 'thermobaric gun dry_ice', '温压弹打首领，干冰拦重兵', 'Thermo for boss, ice for heavies'),
  boss_glutton: plan('arc', 'high_energy_ray electro_pierce gun', '暴食者抗风，射线打弱点', 'Energy cuts through the Glutton'),
  boss_abyssal: plan('arc', 'electro_pierce gun high_energy_ray', '改用电磁，冰冻使首领回血', 'Use electric. Freeze heals the boss'),
  boss_troll: plan('arc', 'thermobaric fuel_bomb gun', '用火系攻击，灼烧压制再生', 'Burn to suppress regeneration'),
  boss_harvester: plan('arc', 'dry_ice cyclone electro_pierce', '冰风破甲，主炮改用元素弹', 'Ice and wind beat physical armor'),
  boss_elem_breaker: plan('breach', 'gun armored_car thermobaric', '主炮连发分裂，保留物理弹', 'Burst and split physical bullets'),
  boss_flame_overlord: plan('arc', 'electro_pierce arc_electron gun', '首领抗冰火，改用电磁连击', 'Use electric against fire armor'),
  boss_storm_vanguard: plan('guard', 'dry_ice thermobaric gun', '留冰弹拦冲锋，避开电与射线', 'Use ice to stop the charge'),
  boss_warden: plan('arc', 'ice_storm guided_laser fuel_bomb', '用冰暴、激光绕开弹道护甲', 'Ice Storm and lasers bypass armor'),
  boss_chaos_maker: plan('breach', 'gun thermobaric drone', '主炮打首领，温压清召唤物', 'Gun for boss, Thermo for adds'),
  boss_wasp_queen: plan('arc', 'dry_ice thermobaric gun', '冰火对空，地面攻击无效', 'Fire and ice hit flying targets'),
};

// Prefer the mechanic with the narrowest counter when several are present.
const THREATS = {
  bandage: plan('arc', 'thermobaric fuel_bomb gun', '先烧绷带兵，压低群体治疗', 'Burn the medic to reduce healing'),
  berserker: plan('guard', 'dry_ice ice_storm gun', '冰冻能阻止电锯狂暴冲锋', 'Freeze the enraged berserkers'),
  frostbeast: plan('arc', 'thermobaric fuel_bomb gun', '霜兽挡穿透，火伤打三倍', 'Fire hits frost beasts for 3×'),
  armored: plan('breach', 'gun high_energy_ray dry_ice', '主炮连射拆盾，射线打重甲', 'Burst strips shields. Finish by ray'),
  burrower: plan('guard', 'dry_ice armored_car gun', '敌人出土时用干冰拦截', 'Freeze burrowers as they surface'),
  wasp: plan('arc', 'dry_ice thermobaric gun', '先打空中毒蜂，冰火都有效', 'Ice and fire down airborne wasps'),
  shield: plan('arc', 'electro_pierce high_energy_ray dry_ice', '持盾兵挡子弹，改用电磁穿刺', 'Shock riot shields with Electro'),
  tennis: plan('arc', 'electro_pierce dry_ice high_energy_ray', '用电磁穿刺压制网球手', 'Shock the ranged tennis squad'),
  splitter: plan('arc', 'thermobaric fuel_bomb gun', '预留范围火力清理分裂幼体', 'Blast the swarm after it splits'),
  antenna: plan('breach', 'gun thermobaric dry_ice', '用物理或火系对付天线兵', 'Physical and fire beat zappers'),
  crow: plan('arc', 'electro_pierce gun thermobaric', '电磁穿刺对空，地面技能落空', 'Use Electro against the crows'),
  basketball: plan('breach', 'gun thermobaric dry_ice', '瞄准停步投篮的远程敌人', 'Aim at the ranged throwers'),
  lizard: plan('guard', 'dry_ice thermobaric gun', '冰火拦雷蜥，保留城墙护盾', 'Stop lizards with ice and fire'),
  flame: plan('guard', 'dry_ice gun electro_pierce', '冰冻火焰兵，防止城墙起火', 'Freeze fire units before contact'),
  heavy: plan('guard', 'dry_ice gun thermobaric', '干冰减速重兵，主炮集火', 'Slow heavies, then focus fire'),
  hyena: plan('guard', 'thermobaric dry_ice gun', '温压击退冲锋，干冰拦快犬', 'Blast rushers, slow with ice'),
  walker: plan('breach', 'gun thermobaric dry_ice', '用连发和温压清理密集步兵', 'Burst and Thermo clear walkers'),
  twohead: plan('arc', 'electro_pierce thermobaric gun', '用电火打断双头兵的攻势', 'Fire and shock stop twin heads'),
};

const EXCEPTIONS = {
  3: plan('breach', 'gun thermobaric electro_pierce', '主炮连发配温压，密集时引爆', 'Burst and Thermo clear tight packs'),
  7: plan('arc', 'electro_pierce thermobaric gun', '电磁击落乌鸦，温压清后排', 'Electro for crows, Thermo behind'),
  17: plan('arc', 'thermobaric electro_pierce gun', '火烧医疗兵，电磁穿盾', 'Burn medics, shock shields'),
  46: plan('arc', 'thermobaric dry_ice electro_pierce', '先清远射手，留冰火打毒蜂', 'Stop shooters, save ice for wasps'),
  57: plan('breach', 'gun dry_ice high_energy_ray', '物理弹打首领，冰冻拦电锯', 'Physical for boss, freeze berserkers'),
  74: plan('breach', 'gun dry_ice thermobaric', '冰冻拦电锯，物理弹打首领', 'Freeze berserkers, keep physical rounds'),
  200: plan('arc', 'thermobaric dry_ice gun', '用火清霜兽与蜂群，冰拦电锯', 'Burn beasts, freeze berserkers'),
  66: plan('breach', 'gun dry_ice high_energy_ray', '连发拆盾，分裂物理弹打首领', 'Burst strips armor. Split for boss'),
};

const THREAT_ORDER = Object.keys(THREATS);

export function getStageAdvice(stage, enemies, boss) {
  if (stage === 1) return null;
  if (EXCEPTIONS[stage]) return EXCEPTIONS[stage];
  if (BOSSES[boss]) return BOSSES[boss];
  for (const kind of THREAT_ORDER) if (enemies.includes(kind)) return THREATS[kind];
  return THREATS.walker;
}

