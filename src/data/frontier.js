/**
 * Compact campaign score. A row describes an encounter, never its expanded
 * wave queue. Only the selected stage is turned into groups and directives.
 */
import { freezeDeep, STAGES_PER_CHAPTER } from '../shared.js';
import {
  RECOVERY_FINALES, RECOVERY_MODIFIERS, RECOVERY_REGIONS, RECOVERY_RULES, RECOVERY_STAGES,
  RECOVERY_TRIALS, briefRecovery,
} from './frontier-restart.js';

const copy = (zh, en) => ({ zh, en });

function region(id, biome, zh, en, sky, ground, accent) {
  return { id, biome, era: 6, zh, en, palette: { sky, ground, accent } };
}

export const FRONTIER_CHAPTERS = freezeDeep([
  region(21, 'convoy', '铁潮海关', 'Iron Customs', '#122938', '#263d45', '#ffc960'),
  region(22, 'tide', '逆潮港', 'Undertow Harbor', '#0b3041', '#154657', '#67f4d5'),
  region(23, 'relay', '相位电站', 'Phase Relay', '#201648', '#2b305c', '#d78fff'),
  region(24, 'siege', '悬崖炮阵', 'Cliff Batteries', '#202f29', '#374337', '#ffa36b'),
  region(25, 'molten', '熔盐炉心', 'Salt Furnaces', '#35161c', '#482c28', '#ffd057'),
  region(26, 'eclipse', '日蚀核心', 'Eclipse Core', '#17152e', '#2d2344', '#dce5ff'),
  region(27, 'tether', '断索大桥', 'Severed Span', '#321e23', '#45333b', '#ffb273'),
  region(28, 'beacon', '雾灯内港', 'Foglight Quay', '#153136', '#2b4848', '#93ffe1'),
  region(29, 'rail', '沉轨运场', 'Sunken Rail', '#332521', '#493738', '#ff905e'),
  region(30, 'citadel', '黎明中枢', 'Dawn Citadel', '#1e3c47', '#40535a', '#ffe599'),
  ...RECOVERY_REGIONS.map(row => region(...row)),
]);

export const FRONTIER_RULES = freezeDeep({
  ...RECOVERY_RULES,
  convoy: {
    name: copy('护板纵队', 'Armored Convoy'),
    hint: copy('连射拆板，趁破甲集火', 'Strip plates, then burst'),
    counter: copy('领队的护板保护同路敌人。用主炮连击或元素反应抢在倒数前拆板，阻止反击炮。', 'Plates shield an entire lane. Strip them with gun hits or reactions before the leader fires.'),
    doctrine: 'breach', skills: ['gun', 'electro_pierce', 'high_energy_ray'],
  },
  tide: {
    name: copy('潮汐突进', 'Storm Surge'),
    hint: copy('涨潮前超载，减速截流', 'Slow or Overdrive at high tide'),
    counter: copy('涨潮冲击城墙并使地面敌人突进。减速可拦敌，预警时超载可截断整次涨潮。', 'Tides strike the wall and rush ground units forward. Slow negates the boost. Trigger Overdrive during a warning to stop both.'),
    doctrine: 'guard', skills: ['dry_ice', 'ice_storm', 'cyclone'],
  },
  relay: {
    name: copy('自适应棱镜', 'Adaptive Prism'),
    hint: copy('切换伤害类型，击碎棱镜', 'Alternate damage types'),
    counter: copy('棱镜吸收同系攻击后会反击。交替命中两种伤害即可击碎，物理也算。', 'Prisms retaliate after absorbing repeated hits of one type. Swap damage types to shatter them. Physical counts too.'),
    doctrine: 'arc', skills: ['thermobaric', 'electro_pierce', 'dry_ice'],
  },
  siege: {
    name: copy('引导炮击', 'Spotter Salvo'),
    hint: copy('瞄准引导者，超载可断炮', 'Focus the spotter or Overdrive'),
    counter: copy('标记敌人正在引导炮击。手动瞄准可加快击杀，击杀目标或启动超载都能中断。', 'Marked enemies call fire on the wall. Aim manually for extra damage. Kill the spotter or trigger Overdrive to interrupt.'),
    doctrine: 'breach', skills: ['gun', 'guided_laser', 'airstrike'],
  },
  molten: {
    name: copy('熔炉过热', 'Reactor Heat'),
    hint: copy('冰电降温，超载排热', 'Vent with ice or electricity'),
    counter: copy('炉温满时冲击城墙。用冰、电直击敌人冷却，启动超载可立即排出一半热量。', 'A full heat meter scorches the wall. Direct ice and electric hits cool the reactor. Overdrive vents half a meter.'),
    doctrine: 'arc', skills: ['dry_ice', 'electro_pierce', 'arc_electron'],
  },
  eclipse: {
    name: copy('日蚀轮转', 'Eclipse Cycle'),
    hint: copy('每五波切换战场规则', 'Rules change every five waves'),
    counter: copy('每五波切换一次规则。兼顾破甲与冰电，保留超载应对炮击或涨潮。', 'Conditions rotate in five-wave blocks. Mix gunfire with ice and electricity. Keep Overdrive for salvo or tide warnings.'),
    doctrine: 'guard', skills: ['gun', 'dry_ice', 'electro_pierce'],
  },
  tether: {
    name: copy('锚索牵引', 'Anchor Links'),
    hint: copy('击杀一端，追击另一端', 'Kill one end, hit the other'),
    counter: copy('领队把锚索连到护卫身上。先击杀一端，再在倒数结束前命中另一端。穿透和连锁能同时打到两端。',
      'A leader tethers an escort. Kill one end and hit the survivor before time runs out. Piercing and chain attacks can reach both.'),
    doctrine: 'breach', skills: ['gun', 'electro_pierce', 'arc_electron'],
  },
  beacon: {
    name: copy('雾灯追踪', 'Beacon Sweep'),
    hint: copy('灯光、手瞄或连击显形', 'Reveal with light, aim or hits'),
    counter: copy('潜伏领队会借雾开炮。灯带扫过、手瞄主炮命中或连续直击 6 次都能令其显形并拆掉炮击。',
      'Hidden leaders charge salvos. Reveal one with the light beam, an aimed gun hit or 6 direct hits to disarm it.'),
    doctrine: 'arc', skills: ['gun', 'electro_pierce', 'guided_laser'],
  },
  rail: {
    name: copy('轨道重炮', 'Railguns'),
    hint: copy('线前截车，过线冰电断炮', 'Stop carts. Ice or volt jams'),
    counter: copy('运车过线会装填重炮。提前击杀可拦车，装填时冰电直击 3 次或启动超载也能断炮。',
      'Carriers arm guns when they cross a rail. Destroy one early, or stop a charge with 3 ice or electric hits or Overdrive.'),
    doctrine: 'guard', skills: ['dry_ice', 'electro_pierce', 'ice_storm'],
  },
  citadel: {
    name: copy('主核联防', 'Core Defense'),
    hint: copy('前三段拆模组，末段破核', 'Disable modules, then the core'),
    counter: copy('前三段的战果决定主核保留哪些武器。末段命中标记打断蓄能，超载能帮助打断。',
      'Each early sector controls one weapon on the core. Hit the marked target to interrupt charges in the final sector. Overdrive helps.'),
    doctrine: 'arc', skills: ['gun', 'dry_ice', 'electro_pierce'],
  },
});

// Explicit lineups and formations allow a later stage to test an earlier
// mechanic with a different answer, including an anti-air or melee opener.
// Each row is [title, three enemies in entrance order, formation, boss, cycle].
function mission(zh, en, lineup, formation, boss = null, cycle = null) {
  return [copy(zh, en), lineup, formation, boss, cycle];
}

const MISSIONS = {
  ...RECOVERY_STAGES,
  convoy: [
    mission('废轨哨卡', 'Rail Checkpoint', 'twohead heavy armored', 'column'),
    mission('双向闸门', 'Twin Gates', 'hyena armored shield', 'pincer'),
    mission('钢索桥', 'Cable Bridge', 'shield twohead bandage', 'screen', 'boss_corpse_ball'),
    mission('空货厢', 'Empty Freight', 'walker crow splitter', 'cross'),
    mission('分拣大厅', 'Sorting Hall', 'armored wasp heavy', 'column', 'boss_harvester'),
    mission('折返车道', 'Switchback', 'hyena shield berserker', 'sweep'),
    mission('隧道岔口', 'Tunnel Fork', 'burrower twohead armored', 'pincer', 'boss_glutton'),
    mission('灰色货单', 'Grey Manifest', 'flame bandage shield', 'screen'),
    mission('断链车队', 'Runaway Convoy', 'lizard heavy armored', 'cross', 'boss_storm_vanguard'),
    mission('封关令', 'Lockdown', 'armored wasp bandage', 'column', 'boss_warden'),
  ],
  tide: [
    mission('第一道潮痕', 'High Water Mark', 'hyena heavy twohead', 'sweep'),
    mission('下沉泊位', 'Sunken Berth', 'crow walker burrower', 'cross', 'boss_wasp_queen'),
    mission('滩涂浅沟', 'Mudflats', 'lizard burrower shield', 'pincer'),
    mission('断堤', 'Broken Levee', 'berserker bandage heavy', 'column', 'boss_troll'),
    mission('引航灯塔', 'Pilot Light', 'twohead tennis antenna', 'screen', 'boss_abyssal'),
    mission('空巢码头', 'Empty Wharf', 'wasp splitter crow', 'cross'),
    mission('反向水闸', 'Backflow', 'flame lizard frostbeast', 'sweep', 'boss_flame_overlord'),
    mission('海底隧道', 'Undersea Tunnel', 'burrower hyena berserker', 'column'),
    mission('涨潮钟', 'Flood Bell', 'heavy shield antenna', 'screen', 'boss_warden'),
    mission('风眼锚地', 'Eye of the Storm', 'lizard wasp burrower', 'pincer', 'boss_abyssal'),
  ],
  relay: [
    mission('黑启动', 'Black Start', 'twohead antenna flame', 'cross'),
    mission('负载试验', 'Load Test', 'frostbeast heavy lizard', 'column', 'boss_glutton'),
    mission('镜像廊道', 'Mirror Hall', 'shield armored bandage', 'pincer'),
    mission('弧光线圈', 'Arc Coil', 'lizard tennis berserker', 'sweep', 'boss_storm_vanguard'),
    mission('偏振片', 'Polarizer', 'wasp frostbeast antenna', 'screen', 'boss_elem_breaker'),
    mission('谐振井', 'Resonance Well', 'burrower flame splitter', 'column'),
    mission('电容阵列', 'Capacitor Bank', 'tennis armored bandage', 'cross', 'boss_harvester'),
    mission('电网孤岛', 'Grid Island', 'crow basketball twohead', 'pincer'),
    mission('重燃火花', 'Restrike', 'flame wasp berserker', 'screen', 'boss_flame_overlord'),
    mission('失相中枢', 'Phase Collapse', 'lizard shield frostbeast', 'sweep', 'boss_elem_breaker'),
  ],
  siege: [
    mission('测距点', 'Range Finder', 'walker basketball antenna', 'screen'),
    mission('瞭望塔', 'Watchtower', 'tennis heavy shield', 'pincer', 'boss_warden'),
    mission('斜射沟', 'Enfilade', 'crow wasp basketball', 'sweep'),
    mission('暗哨', 'Hidden Lookout', 'burrower antenna berserker', 'cross', 'boss_troll'),
    mission('跨谷齐射', 'Valley Salvo', 'armored tennis heavy', 'column', 'boss_harvester'),
    mission('风切崖', 'Wind Shear', 'wasp lizard antenna', 'pincer'),
    mission('反坡阵地', 'Reverse Slope', 'bandage shield basketball', 'screen', 'boss_abyssal'),
    mission('校射气球', 'Range Balloon', 'splitter wasp burrower', 'sweep'),
    mission('制高点', 'High Ground', 'heavy tennis berserker', 'column', 'boss_wasp_queen'),
    mission('最后的坐标', 'Last Coordinates', 'shield antenna armored', 'cross', 'boss_harvester'),
  ],
  molten: [
    mission('进料口', 'Intake', 'twohead flame heavy', 'column'),
    mission('焦油池', 'Tar Pits', 'splitter armored wasp', 'sweep', 'boss_corpse_ball'),
    mission('冷凝槽', 'Condenser', 'frostbeast lizard antenna', 'cross'),
    mission('盐雾', 'Salt Fog', 'burrower flame tennis', 'pincer', 'boss_flame_overlord'),
    mission('热交换', 'Heat Exchange', 'heavy shield berserker', 'screen', 'boss_storm_vanguard'),
    mission('冷却回路', 'Cooling Loop', 'lizard wasp bandage', 'column'),
    mission('红线', 'Redline', 'hyena splitter armored', 'cross', 'boss_glutton'),
    mission('阀井', 'Valve Chamber', 'antenna bandage frostbeast', 'screen'),
    mission('排气管廊', 'Vent Run', 'berserker armored crow', 'pincer', 'boss_warden'),
    mission('沸腾的炉心', 'Boiling Point', 'flame wasp frostbeast', 'sweep', 'boss_flame_overlord'),
  ],
  eclipse: [
    mission('半影入口', 'Penumbra', 'armored lizard heavy', 'column', null, 'CTCT'),
    mission('双星回廊', 'Binary Stars', 'twohead bandage wasp', 'pincer', 'boss_abyssal', 'TRTR'),
    mission('日晕', 'Corona', 'crow basketball flame', 'sweep', 'boss_wasp_queen', 'SRMS'),
    mission('断讯区', 'Signal Loss', 'splitter antenna shield', 'screen', null, 'CSRC'),
    mission('黑曜棱镜', 'Obsidian Prism', 'shield frostbeast lizard', 'cross', 'boss_elem_breaker', 'MTCR'),
    mission('余辉', 'Afterglow', 'flame wasp berserker', 'sweep', 'boss_flame_overlord', 'TRSM'),
    mission('奇点', 'Singularity', 'heavy tennis burrower', 'pincer', 'boss_storm_vanguard', 'RSMT'),
    mission('全食带', 'Totality', 'burrower armored bandage', 'column', 'boss_warden', 'SMTC'),
    mission('最后一束光', 'Last Ray', 'antenna lizard frostbeast', 'screen', 'boss_harvester', 'MCTS'),
    mission('破晓', 'Daybreak', 'shield wasp berserker', 'cross', 'boss_chaos_maker', 'TSMR'),
  ],
  tether: [
    mission('桥头绞盘', 'Winch House', 'armored heavy hyena', 'column'),
    mission('断开的铆钉', 'Loose Rivets', 'lizard shield twohead', 'cross'),
    mission('逆风悬索', 'Crosswind', 'crow flame armored', 'sweep', 'boss_wasp_queen'),
    mission('临时栈桥', 'Temporary Pier', 'heavy tennis bandage', 'pincer'),
    mission('双锚渡口', 'Twin Moorings', 'shield wasp berserker', 'screen', 'boss_warden'),
    mission('深沟护栏', 'Guard Rail', 'splitter armored antenna', 'column', 'boss_corpse_ball'),
    mission('桥下回声', 'Under the Span', 'lizard heavy crow', 'pincer'),
    mission('漂移桥墩', 'Shifting Pier', 'bandage frostbeast flame', 'cross', 'boss_harvester'),
    mission('钢缆剧振', 'Cable Whip', 'berserker wasp armored', 'sweep', 'boss_troll'),
    mission('守桥的风暴', 'Storm on the Span', 'shield tennis lizard', 'column', 'boss_storm_vanguard'),
  ],
  beacon: [
    mission('引航之光', 'Guide Light', 'crow twohead basketball', 'sweep'),
    mission('浓雾航标', 'Fog Buoys', 'tennis armored lizard', 'screen'),
    mission('修船坞', 'Drydock', 'shield flame wasp', 'pincer', 'boss_glutton'),
    mission('灯塔盲区', 'Blind Sector', 'antenna hyena heavy', 'cross'),
    mission('弧光哨塔', 'Arc Beacon', 'lizard shield berserker', 'column', 'boss_abyssal'),
    mission('潮间地', 'Tidal Flats', 'wasp basketball frostbeast', 'cross', 'boss_harvester'),
    mission('离岸沙洲', 'Sandbar', 'crow tennis bandage', 'sweep'),
    mission('巡灯船队', 'Lightship Convoy', 'splitter wasp antenna', 'pincer', 'boss_storm_vanguard'),
    mission('消失的船坞', 'Vanishing Dock', 'bandage shield flame', 'screen', 'boss_warden'),
    mission('最后一盏雾灯', 'Last Beacon', 'wasp crow antenna', 'sweep', 'boss_wasp_queen'),
  ],
  rail: [
    mission('货场入口', 'Freight Gate', 'hyena heavy twohead', 'column'),
    mission('首道闸', 'First Crossing', 'lizard berserker shield', 'pincer'),
    mission('积水道岔', 'Flooded Switch', 'armored flame tennis', 'cross', 'boss_troll'),
    mission('空车回送', 'Empty Return', 'splitter heavy hyena', 'sweep'),
    mission('轨道暗沟', 'Track Trench', 'flame lizard armored', 'column', 'boss_glutton'),
    mission('交会站', 'Passing Loop', 'berserker crow heavy', 'screen', 'boss_storm_vanguard'),
    mission('倒塌货栈', 'Fallen Depot', 'bandage twohead antenna', 'pincer'),
    mission('信号未明', 'Signal Failure', 'hyena armored splitter', 'cross', 'boss_harvester'),
    mission('急行货列', 'Express Freight', 'lizard wasp flame', 'sweep', 'boss_flame_overlord'),
    mission('最后一班重车', 'Last Heavy Train', 'berserker shield hyena', 'column', 'boss_corpse_ball'),
  ],
  citadel: [
    mission('晨光之门', 'Morning Gate', 'armored wasp hyena', 'column', null, 'LBGD'),
    mission('折返廊', 'Return Gallery', 'lizard shield tennis', 'pincer', 'boss_glutton', 'BGLD'),
    mission('输送环', 'Supply Ring', 'flame twohead heavy', 'cross', 'boss_corpse_ball', 'GLBD'),
    mission('冷光平台', 'Cold Light', 'frostbeast wasp antenna', 'sweep', 'boss_wasp_queen', 'BLGD'),
    mission('光缆井', 'Optical Shaft', 'berserker tennis shield', 'screen', 'boss_storm_vanguard', 'LGBD'),
    mission('运转层', 'Turbine Hall', 'hyena heavy basketball', 'column', 'boss_harvester', 'GBLD'),
    mission('静寂外环', 'Outer Silence', 'bandage lizard crow', 'pincer', 'boss_troll', 'LBGD'),
    mission('熄灭的信号', 'Dark Signal', 'splitter wasp armored', 'screen', 'boss_warden', 'BGLD'),
    mission('高塔之巅', 'Tower Crown', 'antenna frostbeast flame', 'sweep', 'boss_flame_overlord', 'GBLD'),
    mission('日出之前', 'Before Sunrise', 'shield wasp berserker', 'cross', 'boss_chaos_maker', 'LBGD'),
  ],
};

const FINALES = {
  ...RECOVERY_FINALES,
  convoy: copy('重闸守卫', 'Gatekeeper'),
  tide: copy('深渊领航员', 'Abyss Pilot'),
  relay: copy('反相使者', 'Inverter'),
  siege: copy('断崖炮长', 'Cliff Gunner'),
  molten: copy('熔盐巨像', 'Furnace Colossus'),
  eclipse: copy('食日者', 'Sun Eater'),
  tether: copy('断桥锚卫', 'Anchor Warden'),
  beacon: copy('雾灯蜂后', 'Beacon Queen'),
  rail: copy('破轨重车', 'Railbreaker'),
  citadel: copy('晨星主宰', 'Morning Star'),
};
const SHORT_RULES = {
  convoy: copy('护板', 'Armor'), tide: copy('涨潮', 'Tide'), relay: copy('棱镜', 'Prism'),
  siege: copy('炮击', 'Salvo'), molten: copy('熔炉', 'Heat'),
  tether: copy('断索', 'Links'), beacon: copy('显形', 'Light'), rail: copy('拦车', 'Rail'), citadel: copy('主核', 'Core'),
};
const FORMATION_HINTS = {
  column: copy('纵队沿斜线压近，穿透打整列', 'Column · Pierce down the file'),
  pincer: copy('两翼向中路合拢，预留范围攻击', 'Pincer · Blast where the wings meet'),
  cross: copy('两路交叉，瞄准中线交会点', 'Crossing · Aim for the intersection'),
  screen: copy('前排向外分开，瞄准中路后援', 'Screen · Hit reinforcements in the gap'),
  sweep: copy('敌群横扫，朝行进方向提前开火', 'Sweep · Lead the moving flank'),
};
const CYCLE = { C: 'convoy', T: 'tide', R: 'relay', S: 'siege', M: 'molten', L: 'tether', B: 'beacon', G: 'rail', D: 'citadel' };

export function buildFrontierSpec(stage, chapter) {
  const id = chapter.biome;
  const ordinal = stage - chapter.stageStart;
  const [title, lineup, formation, boss, pattern] = MISSIONS[id][ordinal];
  const cycle = pattern ? [...pattern].map(letter => CYCLE[letter]) : [id];
  const finale = ordinal === STAGES_PER_CHAPTER - 1;
  const rule = FRONTIER_RULES[id];
  const frontier = {
    ...rule, id, cycle, formation, finale,
    formationHint: FORMATION_HINTS[formation],
    accent: chapter.palette.accent,
  };
  if (stage > 300) briefRecovery(stage, frontier);
  if (boss === 'boss_abyssal' && stage <= 260) {
    frontier.counter = id === 'siege'
      ? copy('击杀标记敌人或开启超载断炮。首领受冰冻会回血，改用电磁穿刺。', 'Kill marked spotters or use Overdrive. Freeze heals the boss. Use Electro Pierce.')
      : copy('涨潮时超载截流，减速拦截地面敌人。首领受冰冻会回血，改用电磁穿刺。', 'Overdrive during the tide warning or slow ground units. Freeze heals the boss. Use Electro Pierce.');
    frontier.skills = ['electro_pierce', 'cyclone', 'arc_electron'];
  }
  if (boss === 'boss_warden' && id === 'convoy') {
    frontier.counter = copy('主炮连射拆板能解除整路防护。首领抵挡 65% 弹道伤害，破板后用冰暴和激光集火。', 'Strip plates to expose the lane. The boss blocks 65% of projectile damage. Use Ice Storm and lasers.');
    frontier.skills = ['gun', 'ice_storm', 'guided_laser'];
  }
  if (boss === 'boss_elem_breaker' && id === 'relay') {
    frontier.counter = copy('两种伤害交替命中即可碎镜。保留物理弹，首领抵挡 75% 元素伤害，受到的物理伤害提高 50%。', 'Alternate damage types to shatter prisms. Keep physical bullets. The boss resists 75% elemental damage but takes 50% extra physical.');
    frontier.skills = ['gun', 'armored_car', 'electro_pierce'];
  }
  if (boss === 'boss_flame_overlord' && id === 'molten') {
    frontier.counter = copy('冰电直击降温，超载排半管热。首领抵挡 75% 冰火伤害，用电磁穿刺兼顾输出与冷却。', 'Ice and electric hits cool the reactor. Overdrive vents half a meter. The boss resists ice and fire. Favor electric.');
    frontier.skills = ['electro_pierce', 'arc_electron', 'gun'];
  }
  if (stage >= 204 && stage <= 210) {
    frontier.hint = copy('手瞄或超载命中，再拆板', 'Aim or Overdrive, then strip');
    if (boss !== 'boss_warden') frontier.counter = copy(
      '护板保护同路敌人。倒数前拆板可停炮，手瞄主炮或超载命中过护板才计精准破甲。',
      'Strip plates before the counter-volley to expose the lane. For Precision, land an aimed gun hit or a hit during Overdrive before the set breaks.');
  }
  if (stage >= 224 && stage <= 230) {
    frontier.hint = copy('收集碎镜组合，物理也算', 'Mix pairs. Physical counts');
    if (stage === 225) frontier.skills = ['gun', 'cyclone', 'electro_pierce'];
    if (boss !== 'boss_elem_breaker') frontier.counter = copy(
      '交替命中两种伤害即可碎镜。试试物理配火、物理配电、火配电。顺序颠倒只算一次。',
      'Swap types to break prisms. Try physical + fire, physical + electric and fire + electric. Each pair counts once in either order.');
    if (stage === 229) {
      frontier.skills = ['electro_pierce', 'thermobaric', 'dry_ice'];
      frontier.counter = copy('温压和干冰压制敌群，搭配物理或电击碎镜。首领抗冰火，优先强化电磁穿刺。',
        'Use fire and ice against groups. Mix in physical or electric hits to shatter prisms. Upgrade Electro Pierce for the fire- and ice-resistant boss.');
    }
  }
  if (stage === 220) {
    frontier.counter = copy('涨潮前开超载。冰冻会治疗首领。领航员进港会再吹号角，电击或手瞄直击 3 轮也可截流。',
      'Overdrive to stop tides. Freeze heals the boss. As the pilot enters, three electric or manually aimed gun hits can stop the siren.');
  }
  if (stage === 230) {
    frontier.counter = copy('保留物理子弹。两系交替碎镜，首领首次破镜时再补第三种伤害，可将元素减伤从 75% 降到 25%，持续 4 秒。',
      'Keep physical bullets. Mix two types to shatter a prism. Add a third type on the first boss break to drop elemental armor from 75% to 25% for 4s.');
    frontier.skills = ['gun', 'thermobaric', 'electro_pierce'];
  }
  if (stage === 250) {
    frontier.counter = copy('用电磁穿刺抵消升温。首领入场会打开热阀，冰电命中首领 4 轮或超载可关阀。首领抗冰火，优先电系。',
      'Electric hits cool the furnace and bypass the boss’s fire and ice armor. Close its heat valve with four ice or electric hits, or Overdrive.');
  }
  if (stage >= 264 && stage <= 270) {
    frontier.hint = copy('手瞄或超载协助断索', 'Aim or Overdrive to cut links');
  }
  if (stage >= 274 && stage <= 280) {
    frontier.hint = copy('手瞄或超载期间显形', 'Reveal with aim or Overdrive');
  }
  if (stage >= 284 && stage <= 290) {
    frontier.hint = copy('前锋进场和过线都会装炮', 'Vanguards arm on entry too');
    frontier.counter = copy('第 3、8、13、18 波前锋进场就会装炮。过轨时也会装填。冰电直击 3 次或超载可打断。',
      'Vanguards arm on entry in waves 3, 8, 13 and 18. Every crossing also arms a gun. Use 3 ice or electric hits or Overdrive.');
  }
  if (stage === 270) {
    frontier.counter = copy('击杀一端再命中另一端即可断索。锚卫会再次拉索，留穿透火力清护卫。',
      'Kill one end and hit the survivor. The Anchor Warden can attach a second escort. Keep piercing fire ready.');
  }
  if (stage === 275) {
    frontier.counter = copy('用手瞄或 6 次直击令潜伏领队显形。冰冻会治疗首领，优先电系和激光。',
      'An aimed shot or 6 direct hits reveal a leader. Freeze heals the boss. Favor electricity and lasers.');
  }
  if (stage === 280) {
    frontier.counter = copy('蜂后能再次潜伏。借灯光、手瞄或连续 6 次直击令其显形。飞行护卫不受地面技能影响。',
      'The Queen can hide again. Use light, an aimed gun hit or 6 direct hits to reveal her. Bring anti-air skills.');
  }
  if (stage === 289) {
    frontier.skills = ['electro_pierce', 'arc_electron', 'gun'];
    frontier.counter = copy('前锋进场和过线都会装炮。冰电直击 3 次或超载可打断。首领抗冰火，带电磁穿刺截车。',
      'Vanguards arm on entry and at crossings. Jam with 3 ice or electric hits or Overdrive. Favor electric against the fire- and ice-resistant boss.');
  }
  if (stage === 290) {
    frontier.counter = copy('破轨重车和前锋进场时就装炮，之后每次过线再装填。冰电直击 3 次或超载可打断。',
      'Railbreaker and the vanguards arm on entry and again at each line. Interrupt with 3 ice or electric hits or Overdrive.');
  }
  if (pattern) {
    const zh = cycle.map(r => SHORT_RULES[r].zh).join(' → ');
    const en = cycle.map(r => SHORT_RULES[r].en).join(' → ');
    frontier.hint = copy(zh, en);
    frontier.counter = copy('每五波一段，按提示破板、截潮、碎镜、断炮或排热半管。', 'Per five waves, break armor or prism, stop a surge or salvo, or vent 50 heat.');
    if (id === 'citadel') {
      const need = stage >= 298 ? 2 : 1;
      frontier.counter = copy(
        '前三段各成功应变 ' + need + ' 次，拆除对应模组。剩余模组会在末段开炮。标记蓄能时连击断炮，超载可抵两击。',
        'Counter ' + need + ' threat' + (need > 1 ? 's' : '') + ' per sector to strip weapons. Surviving modules fire in the last sector. Hit the charging target. Overdrive counts twice.');
      if (stage === 300) {
        frontier.counter = copy('前三段各应变 2 次拆模组。第 16、18 波有中继，第 20 波迎战主核。蓄能时连击，手瞄或超载抵两击。',
          'Counter 2 threats in each opening sector. Hit relays on waves 16 and 18, then the core on 20. Aim or use Overdrive for 2 hits.');
      }
    } else if (finale) {
      frontier.counter = copy('每五波更换规则。食日者半血时转入炮击，保留超载中断。', 'Rules change every five waves. Save Overdrive to stop the Sun Eater’s salvo at half HP.');
    }
  }
  return {
    en: title.en, zh: title.zh,
    enemies: lineup.split(' '),
    boss, bossTitle: finale ? FINALES[id] : null,
    bossHpBonus: finale ? (['eclipse', 'citadel'].includes(id) ? 1.55 : 1.28) : 1.06,
    focusZh: frontier.hint.zh, focusEn: frontier.hint.en,
    summaryZh: frontier.counter.zh, summaryEn: frontier.counter.en,
    frontier,
  };
}

export function ruleAtWave(frontier, wave) {
  return frontier.cycle[Math.floor((wave - 1) / 5) % frontier.cycle.length];
}

// Facing the wall, the left, center and right lanes lie at x=74,180,286.
// The director adds spacing within a group, keeping openings deliberate.
const LANES = [74, 180, 286];
const VANGUARD_PAIRS = {
  ...RECOVERY_MODIFIERS,
  convoy: ['vanguard_aura', 'armored_shell'],
  tide: ['frenzied', 'vanguard_aura'],
  relay: ['regenerating', 'armored_shell'],
  siege: ['unstoppable', 'vanguard_aura'],
  molten: ['volatile', 'regenerating'],
  tether: ['vanguard_aura', 'frenzied'],
  beacon: ['armored_shell', 'regenerating'],
  rail: ['frenzied', 'volatile'],
  citadel: ['armored_shell', 'vanguard_aura'],
};

/** Vary launch lanes, pack timing, escorts and elite pairs before freezing a phase. */
export function arrangeFrontierWave(spec, wave, groups, makeGroup, waveHpMult) {
  const f = spec.frontier;
  const rule = ruleAtWave(f, wave);
  const leftFirst = (wave + spec.stage) % 2 === 0;
  const wing = leftFirst ? 0 : 2;
  const lane = (Math.floor((wave - 1) / 2) + spec.stage) % 3;
  const escorts = groups.filter(g => !g.isElite && !g.isBoss);

  // The third wave in a block previews the upcoming elite's mechanic
  // without consuming a roulette, an extra supply or a full elite's budget.
  if (wave % 5 === 3) {
    const candidate = rule === 'airlift' ? spec.enemies[0] : rule === 'siege'
      ? spec.enemies.find(k => ['basketball', 'wasp', 'tennis', 'antenna'].includes(k))
      : spec.enemies[Math.floor(wave / 5) % 3];
    const captain = makeGroup(candidate || spec.enemies[1], 1, 0, 0, spec.stage, wave, {
      hp: Math.round(spec.walkerHp * waveHpMult(wave) * (wave === 3 ? 5 : 8)),
      isElite: true,
      eliteModifiers: [],
      exact: true,
    });
    groups.unshift(captain);
  }

  // Late Citadel stages ask for two cuts in a five-wave sector. One more
  // escort takes the captain role so losing a tie at the boundary is recoverable.
  if (f.id === 'citadel' && spec.stage >= 298 && rule === 'tether' && wave % 5 === 4) {
    const squad = escorts.find(g => g.count > 3);
    if (squad) {
      squad.count--;
      groups.push(makeGroup(squad.kind, 1, 0, .3, spec.stage, wave, {
        hp: Math.round(spec.walkerHp * waveHpMult(wave) * 4),
        isElite: true, eliteModifiers: [], exact: true,
      }));
    }
  }

  let leader = 0;
  for (const group of groups) {
    if (!group.isElite) continue;
    const mods = VANGUARD_PAIRS[rule];
    if (group.eliteModifiers.length) {
      group.eliteModifiers = [mods[leader % 2]];
      if (wave >= 15 && leader === 0) group.eliteModifiers.push(mods[1]);
    }
    group.laneX = LANES[leader === 0 ? lane : (lane + 1) % 3];
    leader++;
  }

  for (let i = 0; i < escorts.length; i++) {
    const g = escorts[i];
    switch (f.formation) {
      case 'column': // Follow the leader. A long piercing shot catches the train.
        g.laneX = LANES[lane];
        g.delay += i * 0.32;
        break;
      case 'pincer': // Opposite wings, then a central cleanup squad.
        g.laneX = LANES[i === 2 ? 1 : i ? 2 - wing : wing];
        g.delay = i < 2 ? 0.2 : 1.55;
        break;
      case 'screen': // Meat shield in front, delayed back line.
        g.laneX = LANES[i === 0 ? 1 : i === 1 ? wing : 2 - wing];
        g.delay = [0.05, 1.65, 2.15][i];
        break;
      case 'cross': // Withhold the center until both flanks commit.
        g.laneX = LANES[(lane + i) % 3];
        g.delay = i * 0.66;
        g.interval = Math.max(0.02, g.interval * 0.76);
        break;
      case 'sweep': // Alternating side-to-side pressure across three lanes.
        g.laneX = LANES[leftFirst ? i : 2 - i];
        g.delay = i * 0.95;
        break;
    }
  }
  if (spec.stage === 309) {
    for (const g of escorts) {
      if (g.kind === 'frostbeast') {
        g.delay += 1.3;
        g.laneX = LANES[wing];
      } else if (g.kind === 'twohead') {
        g.delay = .15;
        g.laneX = LANES[2 - wing];
      }
    }
  }
  return rule;
}

// Optional rematches. A visible stage or a high selected index alone is
// insufficient: require the original clear/stars record for that finale.
const TRIALS = freezeDeep({
  ...RECOVERY_TRIALS,
  210: {
    id: 'convoy',
    name: copy('镜面装甲', 'Mirror Plating'),
    hint: copy('混伤拆板，超载清反射', 'Mix damage. Vent by Overdrive'),
    counter: copy('同系连击护板会为反射炮充能，满 4 格开始倒数。交替伤害破板并减少反射，超载清空充能。', 'Repeated hits of one type charge the mirror gun. Four bars start a countdown. Mix damage to strip plates and drain charge, or use Overdrive to clear it.'),
    doctrine: 'arc', skills: ['gun', 'electro_pierce', 'dry_ice'],
  },
  220: {
    id: 'tide',
    name: copy('风暴引航', 'Storm Pilots'),
    hint: copy('点杀引潮者或超载', 'Stop the pilot or Overdrive'),
    counter: copy('击杀引潮者或超载可同时打断涨潮和炮击。首领进港后的号角还能用电击或手瞄直击 3 轮打断。',
      'Kill the pilot or use Overdrive to cancel both attacks. Three electric or manually aimed gun hits can stop the boss’s second call.'),
    doctrine: 'breach', skills: ['gun', 'electro_pierce', 'cyclone'],
  },
  230: {
    id: 'relay',
    name: copy('棱镜过载', 'Prism Overload'),
    hint: copy('交替伤害碎镜降温', 'Break prisms to vent heat'),
    counter: copy('同系连击升温，混伤碎镜排热，超载可急冷。首领首次破镜时再补第三种伤害，可削弱护甲 4 秒。',
      'Repeated hits of one type build heat. Mix types or Overdrive to cool. Add a third type at the first boss break to weaken its armor for 4s.'),
    doctrine: 'arc', skills: ['gun', 'thermobaric', 'electro_pierce'],
  },
  240: {
    id: 'siege',
    name: copy('交叉火网', 'Crossfire'),
    hint: copy('点杀主炮，手瞄断副炮', 'Kill the spotter. Jam the backup'),
    counter: copy('击杀引导者可断主炮。副炮已锁定，手动瞄准命中任一标记或开启超载才能打断。超载优先断副炮。', 'Kill the spotter to stop the main gun. The backup is locked on. Hit either marker while aiming manually, or use Overdrive. Overdrive stops the backup first.'),
    doctrine: 'breach', skills: ['gun', 'guided_laser', 'airstrike'],
  },
  250: {
    id: 'molten',
    name: copy('蒸汽潮汐', 'Steam Tide'),
    hint: copy('冰电降温，超载截潮', 'Vent heat and stop surges'),
    counter: copy('涨潮时升温更快，预警时超载可截流排热。冰电命中首领 4 轮或超载可关热阀。',
      'Surges heat the furnace faster. Overdrive stops tides and vents heat. Close the boss valve with four ice or electric hits, or Overdrive.'),
    doctrine: 'guard', skills: ['dry_ice', 'electro_pierce', 'ice_storm'],
  },
  260: {
    id: 'eclipse',
    name: copy('白昼重启', 'Second Sunrise'),
    hint: copy('双重规则，半血双炮', 'Paired threats, twin salvos'),
    counter: copy('每五波转入下一组威胁。食日者半血时引导双炮，手动瞄准命中标记或超载可断副炮。', 'Threats rotate every five waves. At half HP the Sun Eater charges twin salvos. Manually hit a marker or use Overdrive to jam the backup.'),
    doctrine: 'arc', skills: ['gun', 'dry_ice', 'electro_pierce'],
  },
  270: {
    id: 'tether', name: copy('三重绞索', 'Triple Knot'),
    hint: copy('先断一端，另一端三连击', 'Kill one, hit the other thrice'),
    counter: copy('击杀一端后，追击另一端 3 次。手瞄主炮命中或直接击杀也能断索。锚卫会再次连线。',
      'Kill one end, then hit the survivor 3 times. A manually aimed gun hit or a kill also cuts the link. The Warden can link again.'),
    doctrine: 'breach', skills: ['gun', 'electro_pierce', 'arc_electron'],
  },
  280: {
    id: 'beacon', name: copy('断电之夜', 'Blackout'),
    hint: copy('灯灭后优先手瞄潜伏者', 'Aim during blackouts'),
    counter: copy('领队入场时灯塔暂时熄灭。手瞄主炮命中或直击 6 次令其显形，超载期间每次算两击。蜂后还会再次潜伏。',
      'The beacon dims as leaders arrive. Reveal with one aimed shot or 6 hits. Overdrive hits count twice. The Queen hides again.'),
    doctrine: 'arc', skills: ['gun', 'electro_pierce', 'guided_laser'],
  },
  290: {
    id: 'rail', name: copy('全线鸣笛', 'All Tracks Live'),
    hint: copy('每辆车进场时多一次装填', 'All carriers arm on entry'),
    counter: copy('每辆运车入场就会装炮，过线还会继续装填。冰电直击 3 次或超载可打断，击杀也能停炮。',
      'Every carrier arms on entry and at each crossing. Interrupt with 3 ice or electric hits, Overdrive or a kill.'),
    doctrine: 'guard', skills: ['electro_pierce', 'dry_ice', 'ice_storm'],
  },
  300: {
    id: 'citadel', name: copy('极昼反转', 'Polar Reversal'),
    hint: copy('拆模组，交替命中破核', 'Strip modules, mix hits'),
    counter: copy('前三段各应变 2 次拆模组。第 16、18 波中继和末波主核需交替伤害。末波每 1.1 秒一格，手瞄或开超载抵两击。',
      'Counter 2 threats per sector. Mix hits on relays at waves 16 and 18. The core opens a bar every 1.1s. Aim or activate Overdrive for 2 hits.'),
    doctrine: 'arc', skills: ['gun', 'electro_pierce', 'dry_ice'],
  },
});

export function getFrontierTrial(stageNumber) {
  return Number.isInteger(stageNumber) && Object.hasOwn(TRIALS, stageNumber)
    ? TRIALS[stageNumber] : null;
}

export function isFrontierTrialUnlocked(profile, stageNumber) {
  const c = profile?.campaign;
  if (!getFrontierTrial(stageNumber) || !c || !Number.isInteger(c.highestCleared)
      || c.highestCleared < stageNumber) return false;
  const key = 'stage_' + stageNumber;
  // A retained zero on one key must not hide an earned star on the
  // other storage convention. Neither shape relaxes the progression gate.
  const cleared = v => Number.isInteger(v) && v >= 1 && v <= 3;
  return c.firstCleared?.[key] === true || c.firstCleared?.[stageNumber] === true
    || cleared(c.stars?.[key]) || cleared(c.stars?.[stageNumber]);
}
