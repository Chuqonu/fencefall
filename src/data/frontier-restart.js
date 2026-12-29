/** Authored placements, counters and trial briefs for the city recovery campaign. */
const copy = (zh, en) => ({ zh, en });
const stage = (zh, en, enemies, formation, boss = null) => [copy(zh, en), enemies, formation, boss];

export const RECOVERY_REGIONS = [
  [31, 'rescue', '渡河工地', 'River Works', '#213f53', '#405552', '#72ebd2'],
  [32, 'refraction', '折光矿井', 'Prism Mine', '#23283f', '#393655', '#9ee5ff'],
  [33, 'sluice', '分洪闸', 'Spillway', '#173e4a', '#314952', '#65edfb'],
  [34, 'airlift', '空投塔台', 'Drop Tower', '#202849', '#403c4b', '#ffd069'],
  [35, 'salvage', '磁吊废场', 'Magnet Yard', '#42312d', '#4d4035', '#ffe599'],
  [36, 'fortress', '终点车站', 'Last Terminus', '#302632', '#493335', '#ffad85'],
];

export const RECOVERY_RULES = {
  fortress: {
    name: copy('攻城列车', 'Siege Train'),
    hint: copy('按住车钩，截停武装车厢', 'Hold a coupling to disarm a car'),
    counter: copy('每五波一列。按住车钩或集火车厢拆掉冲角和火炮。超载可拆当前武器。联结时抗击退，双钩断开后集火车头。',
      'A train arrives every 5 waves. Hold a coupling or focus a car. Overdrive stops the active weapon. Linked cars resist knockback. Focus the engine after both cuts.'),
    doctrine: 'breach', skills: ['gun', 'dry_ice', 'electro_pierce'],
  },
  salvage: {
    name: copy('废铁连爆', 'Scrap Chain'),
    hint: copy('等废铁聚拢，按住一块引爆', 'Aim at scrap after it gathers'),
    counter: copy('敌人阵亡会留下废铁。等磁吊把它们拉近，再按住一块连爆。电击磁吊附近敌人或超载也可引爆。超时敌军拿废铁加盾。',
      'Downed enemies leave scrap. Hold a piece after the magnet pulls it into a chain. Shock nearby enemies or boost to detonate. Unspent scrap becomes enemy armor.'),
    doctrine: 'arc', skills: ['electro_pierce', 'arc_electron', 'thermobaric'],
  },
  airlift: {
    name: copy('反制空投', 'Cargo Raid'),
    hint: copy('打下空投舱，瞄准敌群投弹', 'Shoot down a pod. Aim at a crowd'),
    counter: copy('连击运载机或开超载，把护盾舱变成炸弹。降落时按住敌群引导落点。敌方补给会给附近敌人加盾。',
      'Hit the carrier repeatedly or boost to turn the shield pod into a bomb. Aim at a group as it falls. Enemy drops give nearby foes extra shields.'),
    doctrine: 'breach', skills: ['gun', 'electro_pierce', 'thermobaric'],
  },
  sluice: {
    name: copy('分洪闸', 'Spillway'),
    hint: copy('按住亮网一侧，导雷入网', 'Hold on the lit side to steer mines'),
    counter: copy('按住亮网一侧控制横流。直击同侧敌人也能引水。超载可锁定方向。浮雷入网电击敌群，漏网会轰墙。',
      'Hold on the lit side to steer the current. Direct hits there also help. Overdrive locks the course. A caught mine shocks enemies. A miss bombards the wall.'),
    doctrine: 'guard', skills: ['electro_pierce', 'gun', 'dry_ice'],
  },
  refraction: {
    name: copy('折光井', 'Prism Mine'),
    hint: copy('击中晶体，折射到侧翼', 'Aim at crystals to hit the flank'),
    counter: copy('击中携晶者，晶体会把部分伤害折射到侧翼。手瞄或超载可加强光束。能量和电系照射更宽。',
      'Hit a crystal carrier to reflect damage across the flank. Aim or use Overdrive for stronger rays. Energy and electric hits widen them.'),
    doctrine: 'arc', skills: ['electro_pierce', 'high_energy_ray', 'gun'],
  },
  rescue: {
    name: copy('护送抢修车', 'Repair Escort'),
    hint: copy('清路护车，超载解钩', 'Clear the road. Boost to unhook'),
    counter: copy('手瞄车前标记可拦撞，集火解钩。超载还能修车。每送达一辆，城墙免伤 1 次，火力提高 20% 持续 6 秒。',
      'Aim to intercept. Focus hooks. Overdrive also repairs. Each delivery blocks 1 wall hit and grants +20% damage for 6s.'),
    doctrine: 'guard', skills: ['dry_ice', 'gun', 'electro_pierce'],
  },
};

export const RECOVERY_STAGES = {
  fortress: [
    stage('车头灯', 'Headlights', 'heavy shield walker', 'column'),
    stage('联钩站', 'Coupling Yard', 'armored twohead basketball', 'pincer'),
    stage('燃料车', 'Fuel Tanker', 'flame heavy shield', 'cross', 'boss_glutton'),
    stage('轨枕断桥', 'Broken Trestle', 'armored hyena antenna', 'screen'),
    stage('分轨信号', 'Switch Signal', 'shield splitter heavy', 'sweep', 'boss_storm_vanguard'),
    stage('高架交汇', 'Flyover Junction', 'tennis armored lizard', 'cross', 'boss_warden'),
    stage('钢铁走廊', 'Steel Corridor', 'heavy shield armored', 'column'),
    stage('暗火隧道', 'Ember Tunnel', 'berserker armored basketball', 'sweep', 'boss_corpse_ball'),
    stage('逆向双轨', 'Counterflow', 'twohead shield hyena', 'pincer', 'boss_elem_breaker'),
    stage('长夜终点', 'End of the Long Night', 'armored heavy antenna', 'screen', 'boss_harvester'),
  ],
  salvage: [
    stage('第一批废铁', 'First Load', 'walker heavy armored', 'column'),
    stage('拆车坪', 'Breaker Yard', 'heavy hyena basketball', 'sweep'),
    stage('失控吊臂', 'Swinging Boom', 'shield bandage tennis', 'cross', 'boss_glutton'),
    stage('钢轨堆场', 'Rail Pile', 'armored splitter antenna', 'screen'),
    stage('双排集装箱', 'Container Rows', 'berserker twohead heavy', 'pincer', 'boss_troll'),
    stage('红热冲床', 'Red-Hot Press', 'flame lizard frostbeast', 'column', 'boss_corpse_ball'),
    stage('断电车间', 'Dead Workshop', 'antenna crow shield', 'sweep'),
    stage('熔断炉', 'Blown Fuse', 'armored wasp bandage', 'cross', 'boss_storm_vanguard'),
    stage('反磁线圈', 'Reversing Coils', 'berserker hyena twohead', 'pincer', 'boss_elem_breaker'),
    stage('废场之王', 'King of Scrap', 'shield armored lizard', 'screen', 'boss_warden'),
  ],
  airlift: [
    stage('开伞信号', 'Chute Signal', 'crow walker heavy', 'column'),
    stage('航标站', 'Marker Station', 'wasp hyena lizard', 'pincer'),
    stage('侧风跑道', 'Crosswind Strip', 'crow shield tennis', 'cross', 'boss_glutton'),
    stage('起落架', 'Landing Gear', 'wasp armored splitter', 'screen'),
    stage('失速盘旋', 'Holding Pattern', 'crow bandage basketball', 'sweep', 'boss_storm_vanguard'),
    stage('冰火机库', 'Frost Hangar', 'wasp flame frostbeast', 'cross', 'boss_corpse_ball'),
    stage('截击走廊', 'Intercept Corridor', 'crow berserker heavy', 'column'),
    stage('垂直起降', 'Vertical Lift', 'wasp twohead shield', 'pincer', 'boss_warden'),
    stage('双层云', 'Twin Clouds', 'crow wasp antenna', 'sweep', 'boss_harvester'),
    stage('巢母降临', 'The Broodship', 'wasp crow armored', 'screen', 'boss_wasp_queen'),
  ],
  sluice: [
    stage('试开东闸', 'Opening the East Gate', 'walker hyena heavy', 'pincer'),
    stage('分水墩', 'River Split', 'shield lizard armored', 'column'),
    stage('湿滑栈道', 'Slick Walkway', 'lizard twohead antenna', 'cross', 'boss_storm_vanguard'),
    stage('浅滩伏击', 'Shoal Ambush', 'burrower bandage crow', 'sweep'),
    stage('浮筒坝', 'Pontoon Dam', 'heavy splitter tennis', 'screen', 'boss_glutton'),
    stage('暗礁口', 'Hidden Reefs', 'armored basketball frostbeast', 'cross', 'boss_corpse_ball'),
    stage('双层水道', 'Two Channels', 'wasp shield burrower', 'pincer'),
    stage('拦污栅', 'Trash Rack', 'berserker bandage lizard', 'sweep', 'boss_harvester'),
    stage('回旋急流', 'Whitewater', 'twohead hyena tennis', 'column', 'boss_warden'),
    stage('巨鲵出闸', 'Out of the Floodgate', 'heavy antenna splitter', 'cross', 'boss_abyssal'),
  ],
  refraction: [
    stage('第一束光', 'First Ray', 'walker heavy twohead', 'pincer'),
    stage('弧光矿道', 'Arc Tunnel', 'shield hyena crow', 'cross'),
    stage('断层采面', 'Fault Face', 'armored antenna lizard', 'sweep', 'boss_corpse_ball'),
    stage('冰晶库', 'Crystal Vault', 'twohead frostbeast flame', 'pincer'),
    stage('逆光走廊', 'Backlit Passage', 'lizard wasp tennis', 'screen', 'boss_warden'),
    stage('岩壁回声', 'Echo Chamber', 'bandage shield splitter', 'cross', 'boss_troll'),
    stage('天井鸟群', 'Shaft Flock', 'wasp crow antenna', 'sweep'),
    stage('深层导线', 'Deep Conduit', 'armored hyena shield', 'column', 'boss_abyssal'),
    stage('破碎晶脊', 'Shattered Ridge', 'berserker splitter armored', 'screen', 'boss_harvester'),
    stage('镜翼迎光', 'Wings of Glass', 'wasp crow heavy', 'cross', 'boss_wasp_queen'),
  ],
  rescue: [
    stage('第一辆抢修车', 'First Truck', 'walker heavy hyena', 'column'),
    stage('斜拉匝道', 'Cable Ramp', 'lizard shield hyena', 'pincer'),
    stage('桥头道闸', 'Toll Barrier', 'heavy bandage antenna', 'screen', 'boss_storm_vanguard'),
    stage('贴水低飞', 'Skimming Flight', 'crow wasp twohead', 'sweep'),
    stage('封闭坡道', 'Closed Lane', 'armored lizard tennis', 'cross', 'boss_warden'),
    stage('逆向车流', 'Against Traffic', 'berserker shield wasp', 'pincer', 'boss_harvester'),
    stage('泄压隧洞', 'Relief Tunnel', 'burrower hyena bandage', 'column'),
    stage('吊桥升起', 'Raising the Bridge', 'wasp armored crow', 'sweep', 'boss_wasp_queen'),
    stage('桥墩震颤', 'Shaking Piers', 'frostbeast berserker twohead', 'sweep', 'boss_chaos_maker'),
    stage('抢通对岸', 'Clear the Far Bank', 'shield antenna berserker', 'cross', 'boss_glutton'),
  ],
};

export const RECOVERY_FINALES = {
  rescue: copy('钳臂巨蟹', 'Gantry Crab'),
  refraction: copy('镜翼蜂后', 'Mirrorwing Queen'),
  sluice: copy('泄洪巨鲵', 'Flood Salamander'),
  airlift: copy('载机巢母', 'Broodship'),
  salvage: copy('磁吊守卫', 'Magnet Warden'),
  fortress: copy('赤轨堡垒', 'Redline Fortress'),
};

export const RECOVERY_MODIFIERS = {
  rescue: ['frenzied', 'armored_shell'],
  refraction: ['armored_shell', 'frenzied'],
  sluice: ['vanguard_aura', 'armored_shell'],
  airlift: ['frenzied', 'vanguard_aura'],
  salvage: ['armored_shell', 'volatile'],
  fortress: ['vanguard_aura', 'frenzied'],
};

export function briefRecovery(stage, frontier) {
  if (frontier.id === 'fortress') {
    if (stage >= 354) {
      frontier.hint = copy('提前一波按住道岔预拆', 'Hold a switch one wave early');
      frontier.counter = copy('每五波来车。提前一波按住道岔预拆一厢。转向时可按住联钩，或超载拆掉蓄力中的武器。',
        'A train arrives every 5 waves. Hold a switch one wave early. Hold a coupling during turns or boost to disable the charging weapon.');
    }
    if (stage === 353) frontier.skills = ['gun', 'high_energy_ray', 'dry_ice'];
    if (stage === 355 || stage === 358) frontier.skills = ['gun', 'dry_ice', 'thermobaric'];
    if (stage === 356) {
      frontier.doctrine = 'guard';
      frontier.skills = ['ice_storm', 'dry_ice', 'electro_pierce'];
    }
    if (stage === 357) frontier.skills = ['gun', 'electro_pierce', 'high_energy_ray'];
    if (stage === 359) {
      frontier.skills = ['gun', 'thermobaric', 'dry_ice'];
      frontier.counter = copy('提前一波按住道岔预拆，转向时按住车钩。车头抵抗元素，保留物理弹。',
        'Hold a switch one wave early, then a coupling as the cars turn. Keep physical rounds to defeat elemental armor.');
    }
    if (stage === 360) {
      frontier.skills = ['gun', 'dry_ice', 'cyclone'];
      frontier.counter = copy('提前一波按住道岔预拆，车到再按联钩或超载。双钩断开后车头短暂暴露。用冰或风绕过物理装甲。',
        'Hold a switch one wave early, then a coupling or boost. Both cuts expose the engine. Ice and wind bypass its armor.');
    }
  }
  if (frontier.id === 'salvage') {
    if (stage >= 344) frontier.hint = copy('聚拢后手瞄或超载连爆', 'Wait for a group. Aim or boost');
    if (stage === 342 || stage === 344 || stage === 347) frontier.skills = ['gun', 'electro_pierce', 'thermobaric'];
    if (stage === 343) frontier.skills = ['high_energy_ray', 'electro_pierce', 'thermobaric'];
    if (stage === 345 || stage === 346 || stage === 348) frontier.skills = ['thermobaric', 'electro_pierce', 'dry_ice'];
    if (stage === 349) {
      frontier.doctrine = 'breach';
      frontier.skills = ['gun', 'dry_ice', 'thermobaric'];
      frontier.counter = copy('按住废铁连爆。用干冰拦截电锯，首领抗元素，保留物理弹。',
        'Aim at scrap to trigger a chain. Stop berserkers with Dry Ice. Keep physical rounds for the elemental armor.');
    }
    if (stage === 350) {
      frontier.skills = ['ice_storm', 'electro_pierce', 'thermobaric'];
      frontier.counter = copy('按住废铁连爆。守卫会短暂反转磁极，趁聚拢时引爆。它有弹道护甲，冰暴克制。',
        'Aim at scrap for a chain. The Warden briefly reverses polarity. Detonate before the pieces scatter. Use Ice Storm against its ballistic armor.');
    }
  }
  if (frontier.id === 'airlift') {
    if (stage === 332 || stage === 334) frontier.skills = ['gun', 'dry_ice', 'thermobaric'];
    if (stage === 333) frontier.skills = ['gun', 'high_energy_ray', 'electro_pierce'];
    if (stage === 336 || stage === 338) {
      frontier.doctrine = 'arc';
      frontier.skills = ['thermobaric', 'dry_ice', 'electro_pierce'];
    }
    if (stage === 337) frontier.skills = ['gun', 'dry_ice', 'electro_pierce'];
    if (stage === 339) frontier.skills = ['electro_pierce', 'dry_ice', 'thermobaric'];
    if (stage === 340) {
      frontier.skills = ['gun', 'dry_ice', 'thermobaric'];
      frontier.counter = copy('手瞄主炮或超载抢舱，瞄准敌群引导落点。巢母会连续投舱，留冰火对空。',
        'Aim at the carrier or boost to claim a pod, then guide it into a crowd. The Broodship can launch twice. Keep ice and fire for fliers.');
    }
  }
  if (frontier.id === 'sluice') {
    if (stage === 322 || stage === 329) frontier.doctrine = 'breach';
    if (stage === 324 || stage === 327) {
      frontier.hint = copy('导雷入网，冲出地穴', 'Catch mines to flush tunnels');
      frontier.counter = copy('按住亮网一侧或开超载导雷。浅滩掘地虫在前 1/4 出土。入网后放水 4 秒，逼它们提前现身。',
        'Hold the lit side or boost to steer. Shallow tunnels end a quarter down the lane. Each catch floods them for 4s, forcing burrowers out early.');
    }
    if (stage === 325) frontier.skills = ['high_energy_ray', 'dry_ice', 'drone'];
    if (stage === 329) frontier.skills = ['ice_storm', 'gun', 'electro_pierce'];
    if (stage === 326) frontier.skills = ['thermobaric', 'gun', 'electro_pierce'];
    if (stage === 327) frontier.skills = ['dry_ice', 'thermobaric', 'electro_pierce'];
    if (stage === 328) frontier.skills = ['dry_ice', 'thermobaric', 'ice_storm'];
    if (stage === 330) {
      frontier.skills = ['electro_pierce', 'gun', 'arc_electron'];
      frontier.counter = copy('按住亮网一侧导雷。巨鲵会掀起逆流，持续手瞄或超载稳住方向。用电系克制巨鲵，冰冻会使它回血。',
        'Hold toward the lit net to steer. Keep aiming or boost through the last backwash. Electricity beats the salamander. Freeze heals it.');
    }
  }
  if (frontier.id === 'refraction') {
    if (stage === 314 || stage === 316) frontier.skills = ['thermobaric', 'electro_pierce', 'gun'];
    if (stage === 315 || stage === 319) frontier.skills = ['ice_storm', 'electro_pierce', 'high_energy_ray'];
    if (stage === 318) frontier.skills = ['electro_pierce', 'gun', 'arc_electron'];
    if (stage === 320) {
      frontier.skills = ['dry_ice', 'thermobaric', 'electro_pierce'];
      frontier.counter = copy('击中携晶者折射侧翼。末波翼晶能从侧翼回射蜂后。用冰火对空，手瞄或超载加强折射。',
        'Shoot the crystal. The last ray can bounce back to the queen. Use fire or ice and aim or boost for stronger rays.');
    }
  }
  if (frontier.id !== 'rescue') return;
  if (stage === 301) frontier.skills = ['dry_ice', 'drone', 'gun'];
  if (stage === 307) frontier.skills = ['dry_ice', 'thermobaric', 'armored_car'];
  if (stage === 303) frontier.skills = ['dry_ice', 'gun', 'thermobaric'];
  if (stage === 304 || stage === 308) {
    frontier.skills = ['electro_pierce', 'dry_ice', 'thermobaric'];
    frontier.doctrine = 'arc';
    frontier.counter = copy('飞行单位不会撞车，领队仍会钩住抢修车。电磁和干冰能对空解钩，超载也能解围并修车。',
      'Fliers cannot ram the truck. Watch for airborne hooks. Use Electro, Dry Ice or Overdrive to cut them.');
  }
  if (stage === 305) frontier.skills = ['ice_storm', 'guided_laser', 'electro_pierce'];
  if (stage === 309) {
    frontier.doctrine = 'arc';
    frontier.skills = ['thermobaric', 'dry_ice', 'gun'];
    frontier.hint = copy('用火清寒霜兽，冰冻拦电锯', 'Burn frost beasts. Freeze berserkers');
    frontier.counter = copy('寒霜兽挡弹，用火系扫清主路。电锯冲锋用干冰打断。留一轮超载护车，手瞄标记拦撞。',
      'Burn the shot-blocking frost beasts. Stop berserkers with Dry Ice. Save a boost for the truck and aim at marked threats.');
  }
  if (stage === 310) {
    frontier.skills = ['high_energy_ray', 'dry_ice', 'drone'];
    frontier.counter = copy('清路护车。冰电和主炮能加快解钩。最后一辆将遭巨钳拦截，留超载解围。能量伤害对巨蟹提高 50%。',
      'Clear the road. Ice, electric hits and the gun cut hooks faster. Save Overdrive for the final claw. Energy deals +50% to the crab.');
  }
}

export const RECOVERY_TRIALS = {
  360: {
    id: 'fortress', name: copy('末班车', 'Last Train'),
    hint: copy('道岔预拆，进站再拆另一厢', 'Use a switch, then cut the other car'),
    counter: copy('列车提早转向。第 4、9、14、19 波按住道岔预拆一厢。进站后按住联钩、手瞄车厢或开超载。',
      'Trains turn earlier. Hold a switch on waves 4, 9, 14 and 19. At the station, hold a coupling, aim at a car or boost.'),
    doctrine: 'breach', skills: ['gun', 'dry_ice', 'cyclone'],
  },
  350: {
    id: 'salvage', name: copy('反转磁场', 'Reverse Polarity'),
    hint: copy('连爆抢在磁极反转前', 'Chain before polarity flips'),
    counter: copy('磁吊回收更快，精英和首领会反转磁极。等三块废铁靠近，按住一块连爆。超载可直接引爆最大一组。',
      'Elite magnets reverse polarity and collect scrap faster. Hold a piece when three draw close. Overdrive detonates the largest chain.'),
    doctrine: 'arc', skills: ['ice_storm', 'electro_pierce', 'thermobaric'],
  },
  340: {
    id: 'airlift', name: copy('抢占空域', 'Seize the Sky'),
    hint: copy('抢舱后手瞄落点', 'Claim a pod, then aim the drop'),
    counter: copy('补给舱有重锁。手瞄主炮命中或超载可夺舱。按住下落的红舱 0.4 秒也可夺舱。引导蓝舱落入敌群，命中才计数。',
      'Aim a gun hit at a flier or boost to steal the pod. Holding a falling red pod for 0.4s also works. Guide the blue bombs into groups. Only hits count.'),
    doctrine: 'breach', skills: ['gun', 'dry_ice', 'thermobaric'],
  },
  330: {
    id: 'sluice', name: copy('逆流引航', 'Against the Current'),
    hint: copy('顶住逆流，导雷入网', 'Steer through the backwash'),
    counter: copy('每隔一枚浮雷就有逆流。按住亮网一侧导雷，必要时超载锁定方向。最后一枚留意巨鲵掀起的浪。',
      'Every other mine faces a backwash. Hold on the lit side or lock the course with Overdrive. Watch the last surge from the salamander.'),
    doctrine: 'guard', skills: ['electro_pierce', 'gun', 'arc_electron'],
  },
  320: {
    id: 'refraction', name: copy('分光阵列', 'Split Spectrum'),
    hint: copy('狭窄光束，手瞄分光', 'Narrow rays. Aim to split.'),
    counter: copy('晶体蓄光时手瞄晶体或侧翼，或开超载增强折射。末波未增强的回光会轰击城墙。',
      'Aim at the crystal or flank as it charges, or use Overdrive. The last echo will strike your wall unless boosted.'),
    doctrine: 'arc', skills: ['electro_pierce', 'thermobaric', 'dry_ice'],
  },
  310: {
    id: 'rescue', name: copy('最后车队', 'Last Convoy'),
    hint: copy('薄甲车，巨钳重锁', 'Light trucks. Heavy claws.'),
    counter: copy('每车 2 格耐久。手瞄标记可拦撞，超载也能修车。末波巨钳拉车时，用手瞄或超载解围。',
      'Two hull points per truck. Aim at marked threats or boost to repair. Save a shot or Overdrive for the final claw.'),
    doctrine: 'guard', skills: ['high_energy_ray', 'dry_ice', 'drone'],
  },
};
