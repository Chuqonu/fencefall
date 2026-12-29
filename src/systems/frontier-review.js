/**
 * Keep one count and the last wave per event type. No per-hit history,
 * player identifiers or inferred damage attribution. A fired barrage may
 * have been blocked by a successful wall defense.
 */
import { TOTAL_STAGES, WAVES_PER_STAGE } from '../shared.js';
import { getStageSpec } from '../data/expeditions.js';
import { objectiveReview } from './frontier-objectives.js';
import { FRONTIER_RULES, ruleAtWave } from '../data/frontier.js';

const text = (zh, en) => ({ zh, en });
const event = (meter, zh, en, nextZh, nextEn) => ({
  meter, label: text(zh, en), hint: text(nextZh, nextEn),
  threat: meter === 'hookMisses' || meter === 'volleys' || meter === 'surges' || meter === 'meltdowns',
});

const VALID_KEYS = {
  fortress: ['gunCut', 'ramCut', 'railFire', 'ramRush'],
  salvage: ['scrapBoom', 'recycled'],
  airlift: ['podRecovery', 'armorDrop'],
  sluice: ['net', 'breach'],
  refraction: ['reflectedBeam', 'mirrorFire'],
  rescue: ['truckSafe', 'truckLost', 'hookCut', 'hookStrike', 'roadBlock'],
  convoy: ['armor', 'lastSecond', 'armorFire', 'reflected', 'discharged'],
  tide: ['surges', 'tideStop'],
  relay: ['prism', 'prismFire', 'eruption', 'vent'],
  siege: ['artillery', 'backup', 'jam', 'spotter'],
  molten: ['eruption', 'vent', 'surges', 'tideStop'],
  tether: ['linkCut', 'snap'],
  beacon: ['beaconLit', 'fog'],
  rail: ['cartStop', 'railShell'],
  citadel: ['linkCut', 'snap', 'beaconLit', 'fog', 'cartStop', 'railShell', 'moduleStop', 'coreStop', 'corePulse'],
};

const EVENTS = {
  gunCut: event('gunStops', '拦截列车炮', 'Cannons stopped',
    '压制两侧武器后，集火暴露的车头。', 'After both cuts, focus the exposed engine.'),
  ramCut: event('ramStops', '截停冲角', 'Rams stopped',
    '转向时按住联钩，让炮车也脱离编组。', 'Hold the cannon coupling through the turn to disarm the other car.'),
  railFire: event('volleys', '列车炮开火', 'Cannon salvos',
    '按住车钩或开超载，赶在火炮蓄满前拆掉它。', 'Hold the lit coupling or boost while the cannon is charging.'),
  ramRush: event('surges', '冲角突进', 'Ram charges',
    '倒数时拆掉冲角。它已突进时，可以用减速或冰冻。', 'Cut the ram during the warning. If it rushes, use a slow or freeze.'),
  scrapBoom: event('interrupts', '废铁引爆', 'Scrap detonated',
    '等磁吊把废铁拉到一起再引爆，连片越大伤害越高。', 'Wait for the magnet to group pieces. Larger chains hit harder.'),
  recycled: event('volleys', '废铁回收', 'Scrap reclaimed',
    '超载直接引爆最大一组。手瞄单块也能拦下回收。', 'Boost to detonate the largest group or hold a single piece to deny armor.'),
  podRecovery: event('interrupts', '截获空投', 'Pods claimed',
    '炸弹下落时按住敌群。落点锁定前，把敌人引到圆圈里。', 'Aim at a group before the landing circle locks in.'),
  armorDrop: event('volleys', '敌方空投', 'Enemy supplies',
    '先打运载机。没夺下的护盾舱可以按住 0.4 秒或超载接管。', 'Focus the carrier. Hold a falling shield pod for 0.4s or boost to claim it.'),
  net: event('interrupts', '浮雷入网', 'Mines caught',
    '成功入网时会电击同侧敌人。按住目标一侧可把地面敌人冲入电网。',
    'A catch shocks enemies on that bank. Hold the lit side to sweep ground targets into the current.'),
  breach: event('volleys', '浮雷漏网', 'Mines escaped',
    '看亮网方向，及早按住对应半边。超载能稳住逆流。', 'Hold toward the lit net early. Use Overdrive to resist a backwash.'),
  reflectedBeam: event('interrupts', '折射', 'Refractions',
    '蓄光时瞄准侧翼或开超载。电系和能量命中能加宽光束。', 'Aim across the flank or boost while charging. Electric and energy hits widen rays.'),
  mirrorFire: event('volleys', '晶体反击', 'Crystal salvos',
    '击中携晶者即可截住反击。持续伤害无法给晶体充能。', 'Hit the carrier directly to stop the attack. Damage over time cannot charge it.'),
  roadBlock: event('braces', '拦下冲撞', 'Collisions stopped',
    '手瞄车前威胁，超载能拦截并修补车体。', 'Aim at the blocker. Overdrive protects and repairs the truck.'),
  truckSafe: event('delivered', '抢修车抵达', 'Trucks delivered',
    '利用到站后 6 秒的增伤清理下一批敌人。', 'Use the 6s damage boost to clear the next pack.'),
  truckLost: event('volleys', '抢修车损坏', 'Trucks lost',
    '先打车道前方的近战敌人，手瞄拉钩者或开超载。', 'Clear the truck lane, then aim at the hook or use Overdrive.'),
  hookCut: event('interrupts', '解钩', 'Hooks cut',
    '提前瞄准拉钩者。主炮、冰电和超载都能解围。', 'Focus hooks with gunfire, ice or electric hits. Overdrive frees the truck.'),
  hookStrike: event('hookMisses', '拖钩命中', 'Hook strikes',
    '拉钩时集火标记，来不及就开超载。', 'Focus the marked attacker. Use Overdrive before the hook tightens.'),
  linkCut: event('interrupts', '断开锚索', 'Links cut',
    '一端倒下后追击另一端。穿透可同时命中两端。', 'Hit the survivor after the first end falls. Pierce can reach both.'),
  snap: event('volleys', '锚索反击', 'Link salvos',
    '先击杀脆弱的护卫，再手瞄领队断索。', 'Kill the weaker escort first, then aim at the leader.'),
  beaconLit: event('interrupts', '令目标显形', 'Reveals',
    '连击和灯带都能令潜伏目标显形。手瞄主炮一击就够。', 'Reveal targets with rapid fire or light. One aimed shot also works.'),
  fog: event('volleys', '雾中齐射', 'Fog salvos',
    '灯带未扫到领队时，手瞄主炮命中或直击 6 次。', 'Outside the beam, use an aimed shot or 6 direct hits.'),
  cartStop: event('interrupts', '拦截运车', 'Carriers stopped',
    '尽量在第一条轨线前击杀。过线后留超载断炮。', 'Stop carriers before the first rail. Save Overdrive for crossings.'),
  railShell: event('volleys', '轨炮开火', 'Railgun shots',
    '装填时用冰电直击 3 次，或超载打断。', 'Interrupt a charge with 3 ice or electric hits, or Overdrive.'),
  moduleStop: event('interrupts', '阻断模组', 'Modules stopped',
    '前三段应变成功能提前拆掉这些模组。', 'Good counters in earlier sectors can remove these modules in advance.'),
  coreStop: event('interrupts', '打断主核', 'Core interrupts',
    '交替命中主核，手瞄主炮或超载可抵两击。', 'Alternate hits. Aimed gunfire and Overdrive count twice.'),
  corePulse: event('volleys', '中枢齐射', 'Citadel salvos',
    '先拆模组，再连续命中标记。手瞄主炮和超载能加快打断。', 'Disable modules, then focus the mark. An aimed shot or Overdrive counts twice.'),
  armor: event('breaks', '拆除护板', 'Plate breaks',
    '连发拆板后继续瞄准领队，抓住 3 秒破甲期。', 'Focus the leader for three seconds after breaking its plates.'),
  lastSecond: event('breaks', '最后 1 秒破板', 'Last-second breaks',
    '下次把主炮对准有标记的领队，提早拆板。', 'Line up the marked leader with your gun before the countdown.'),
  armorFire: event('volleys', '护板反击', 'Armor salvos',
    '优先主炮连发或元素反应，倒数结束前拆完护板。', 'Use Burst or reactions on the marked leader before the timer runs out.'),
  reflected: event('volleys', '镜面反击', 'Mirror salvos',
    '换伤害类型削弱反射。留超载给 4 格满后的倒数。', 'Mix damage types to drain charge. Save Overdrive for the four-bar warning.'),
  discharged: event('interrupts', '化解反射', 'Mirror cancels',
    '交替使用主炮和异系技能，减少同系连击蓄能。', 'Pair your gun with a different element to limit mirror charge.'),
  surges: event('surges', '涨潮冲击', 'Surges through',
    '等涨潮倒数再开超载。没充满时用减速拦地面敌人。', 'Wait for the tide warning to use Overdrive. Slow ground units while charging.'),
  tideStop: event('interrupts', '截断涨潮', 'Tides stopped',
    '预警时超载可以同时挡住冲击和突进。', 'Overdrive during a warning stops both the impact and the rush.'),
  prism: event('breaks', '击碎棱镜', 'Prisms broken',
    '保留物理弹搭配元素技能，碎镜后集中输出。', 'Pair physical bullets with an elemental skill, then focus the exposed prism.'),
  prismFire: event('volleys', '棱镜反击', 'Prism salvos',
    '同系直击会叠层。让主炮和技能打出不同伤害。', 'Equip a skill that deals a different damage type from your gun.'),
  artillery: event('volleys', '主炮齐射', 'Main salvos',
    '炮击倒数时手动瞄准引导者，主炮会造成额外伤害。', 'Aim at the marked spotter during the countdown for bonus gun damage.'),
  backup: event('volleys', '副炮齐射', 'Backup salvos',
    '手瞄命中任一标记可断副炮。标记消失后仍可超载。', 'Hit either marker manually. Overdrive still works after the spotter falls.'),
  jam: event('interrupts', '中断副炮', 'Backups jammed',
    '先手瞄命中标记断副炮，超载就能留给主炮。', 'Jam the backup with a manual hit to save Overdrive for the main shot.'),
  spotter: event('stopped', '首炮前压制', 'Spotters stopped',
    '引导者出现时优先集火，超载可打断紧急炮击。', 'Focus the spotter early and save Overdrive for a late interrupt.'),
  eruption: event('meltdowns', '炉心喷发', 'Heat blasts',
    '用冰电直击持续降温。炉温过半后超载排热。', 'Cool with ice or electric hits. Vent with Overdrive above half heat.'),
  vent: event('vented', '累计排热整管', 'Full meters vented',
    '保留一项高频冰电攻击，避免过热。', 'Keep a fast ice or electric attack to prevent overheating.'),
};

export function recordResponse(f, key, wave = f.wave) {
  const review = f.review ??= {};
  const entry = review[key] ??= { count: 0, wave };
  entry.count++;
  entry.wave = wave;
}

/** Old and partially completed battles can have no report yet. */
export function validReview(f) {
  if (f.review === undefined) return true;
  if (!f.review || typeof f.review !== 'object' || Array.isArray(f.review)) return false;
  for (const [key, entry] of Object.entries(f.review)) {
    if (f.id !== 'eclipse' && !VALID_KEYS[f.id]?.includes(key)) return false;
    if (!Object.hasOwn(EVENTS, key) || !entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const meter = EVENTS[key].meter;
    const limit = meter === 'vented' ? Math.floor(f.vented / 100) : f[meter];
    if (!Number.isInteger(entry.wave) || entry.wave < 1 || entry.wave > f.wave) return false;
    if (!Number.isFinite(limit) || !Number.isInteger(entry.count) || entry.count < 1 || entry.count > limit) return false;
  }
  return true;
}

function describe(state, key, entry) {
  const data = EVENTS[key];
  const { count, wave } = entry;
  const f = state.systems.frontier;
  const rule = f.id === 'eclipse' ? ruleAtWave(getStageSpec(state.stageNumber).frontier, wave) : f.id;
  let hint = data.hint;
  if (key === 'truckSafe' && wave === 20) {
    hint = f.delivered === 4
      ? text('车队全部抵达。更早抵达可把增伤留给末波。', 'All trucks delivered. An earlier arrival lets you use the boost against the last wave.')
      : text('手瞄撞击标记或开超载，争取护送全部四辆车。', 'Aim at blockers or boost to bring all four trucks through.');
  }
  if ((key === 'eruption' || key === 'vent') && rule === 'relay') {
    hint = text('切换伤害类型击碎棱镜，每次排热 25 点。', 'Alternate types. Each shattered prism vents 25 heat.');
  }
  if (state.trial && (key === 'tideStop' || key === 'surges') && rule === 'tide') {
    hint = text('优先集火标记的引潮者，倒数快结束再开超载。', 'Focus the marked pilot. Use Overdrive if the warning is about to end.');
  }
  return {
    key, count, wave, tone: data.threat ? 'warning' : 'success', hint,
    label: text(data.label.zh + ' ×' + count + ' · 最近第 ' + wave + ' 波',
      data.label.en + ' ×' + count + ' · Last W' + wave),
  };
}

function specialReview(action, victory) {
  if (!action || action.result === 'active') return null;
  const ok = action.result === 'countered';
  if (!victory && ok) return null;
  let label, hint;
  if (action.kind === 'siren') {
    label = ok ? text('中断进港号角', 'Siren stopped') : text('错过进港号角', 'Siren sounded');
    hint = text('用电击或手瞄命中首领 3 轮，超载也可拦截。', 'Hit the pilot three times with electric shots or manual gunfire, or use Overdrive.');
  } else if (action.kind === 'prism') {
    label = ok ? text('三系破镜 3/3', 'Prism inverted 3/3') : text('首轮破镜 2/3', 'First prism 2/3');
    hint = text('保留物理弹，配温压和电磁凑齐三种伤害。', 'Keep physical bullets. Add Thermo and Electro for three damage types.');
  } else if (action.kind === 'valve') {
    label = ok ? text('关闭热阀', 'Valve closed') : text('热阀未关', 'Valve left open');
    hint = text('冰电直击首领 4 轮或超载可关阀，电系还能绕开护甲。', 'Four ice or electric hits on the boss close the valve. Overdrive also works.');
  } else return null;
  return {
    key: action.kind, count: action.count, wave: WAVES_PER_STAGE,
    tone: ok ? 'success' : 'warning', hint,
    label: text('第 20 波 · ' + label.zh, 'W20 · ' + label.en),
  };
}

/** Report observed successes or threats. Never turn incoming fire into a
 * claim that the wall took damage, or a missed goal into a cause of loss. */
export function getFrontierReview(state) {
  if (!state || state.endless || !['victory', 'defeat'].includes(state.phase)) return null;
  const stage = state.stageNumber;
  if (!Number.isInteger(stage) || stage <= 200 || stage > TOTAL_STAGES) return null;
  const f = state.systems?.frontier;
  if (!f || !Object.hasOwn(FRONTIER_RULES, f.rule) || !validReview(f)) return null;
  const victory = state.phase === 'victory';
  const wave = f.wave;
  const objective = objectiveReview(state, f);
  if (objective) return objective;
  const boss = specialReview(f.bossAction, victory);
  if (boss) return boss;
  const log = f.review || {};
  let risk, success;
  for (const key of Object.keys(log)) {
    const entry = log[key];
    if (EVENTS[key].threat) {
      if (!risk || entry.wave >= log[risk].wave) risk = key;
    } else if (!success || entry.wave >= log[success].wave) {
      success = key;
    }
  }
  const latestWasRisk = risk && (!success || log[risk].wave >= log[success].wave);
  if (risk && (victory ? latestWasRisk : wave - log[risk].wave <= 3)) {
    return describe(state, risk, log[risk]);
  }

  const rule = FRONTIER_RULES[f.rule];
  if (victory && f.id === 'citadel') {
    const cycle = getStageSpec(stage).frontier.cycle;
    for (let i = 0; i < 4; ++i) {
      if (f.blockMask & (1 << i)) continue;
      const id = cycle[i];
      const kind = { tether: 'linkCut', beacon: 'beaconLit', rail: 'cartStop', citadel: 'coreStop' }[id];
      const count = log[kind]?.count || 0;
      const need = i === 3 ? 1 : f.quota;
      const span = (i * 5 + 1) + '–' + (i * 5 + 5);
      const score = count + '/' + need;
      const name = EVENTS[kind].label;
      return {
        key: 'sector', tone: 'info', count, wave: i * 5 + 1,
        label: text('第 ' + span + ' 波 · ' + name.zh + ' ' + score, 'W' + span + ' · ' + name.en + ' ' + score),
        hint: EVENTS[kind].hint,
      };
    }
  }
  if (victory && f.id === 'eclipse') {
    const spec = getStageSpec(stage).frontier;
    const blocks = WAVES_PER_STAGE / 5;
    const count = [1, 2, 4, 8].filter(bit => f.blockMask & bit).length;
    const firstMiss = [0, 1, 2, 3].find(n => !(f.blockMask & (1 << n)));
    if (firstMiss !== undefined) {
      const begin = firstMiss * 5 + 1;
      return {
        key: 'sector', tone: 'info', count, wave: begin,
        label: text('应对 ' + count + '/' + blocks + ' · 第 ' + begin + '–' + (begin + 4) + ' 波未达标',
          count + '/' + blocks + ' sectors · Missed W' + begin + '–' + (begin + 4)),
        hint: FRONTIER_RULES[ruleAtWave(spec, begin)].hint,
      };
    }
  }
  if (victory && success) {
    const key = log.lastSecond ? 'lastSecond' : success;
    return describe(state, key, log[key]);
  }

  // A defeat before the first leader, or an older snapshot without the log,
  // still has a real wave and a relevant action for that stretch of the run.
  const count = Number.isInteger(state.kills) ? state.kills : 0;
  return {
    key: 'wave', count, wave, tone: 'info',
    label: text('第 ' + wave + ' 波' + (victory ? '守住' : '失守') + ' · 击杀 ' + count,
      (victory ? 'Held W' : 'Lost W') + wave + ' · ' + count + ' kills'),
    hint: wave < 3
      ? text('先补主炮连发或范围技能，再准备第 3 波领队。', 'Start with Burst or area damage for the wave 3 leader.')
      : rule.hint,
  };
}

