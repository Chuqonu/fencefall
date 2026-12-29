/**
 * Frontier state is serialized with the run, has no separate RNG and never
 * schedules real-time timers. A reset/reload therefore preserves the exact
 * telegraph, overdrive window, progress and targets of the ongoing encounter.
 */
import { ARENA, STAGES_PER_CHAPTER, TOTAL_STAGES, WAVES_PER_STAGE, clamp, emit } from '../shared.js';
import { FRONTIER_CHAPTERS, FRONTIER_RULES, ruleAtWave } from '../data/frontier.js';
import { validEncounterSnapshot } from './frontier-save.js';
import {
  bossHit, checkBossEntry, finishBossAction, getBossCue, openBossAction, startPrism, validBossAction,
} from './frontier-boss.js';
import { recordResponse, validReview } from './frontier-review.js';
export { getFrontierReview } from './frontier-review.js';
export { getTrialFeats, getTrialRecord } from './frontier-feats.js';
import {
  MIRROR_LIMIT, MIRROR_WARNING, isLeader, living, markBlock, mirrorHit, notice,
  stopSpotter, updateMirror, updateRetaliation, updateSalvos,
} from './frontier-artillery.js';
import { armorDrillDamage, getArmorDrillCue, launchBarrage, updateArmorDrill } from './frontier-barrage.js';

const TIDE_WARNING = 2.6;
const TIDE_DURATION = 3.2;
const PILOT_WARNING = 4.6;
// Trials combine existing behaviors instead of changing the health budget.
// The Eclipse trial rotates through the same combinations in one battle.
const hasTide = (state, f) => f.rule === 'tide' || (state.trial && f.rule === 'molten');
const hasHeat = (state, f) => f.rule === 'molten' || (state.trial && f.rule === 'relay');
const pilotTide = (state, f) => state.trial && f.rule === 'tide';
const active = (state) => !state.endless && state.stageNumber > 200 && state.systems?.frontier;
// Eclipse can revisit a rule after five waves. Surviving leaders from an
// earlier sector cannot earn a second response or continue its old attack.
const holdsRule = (f, e) => e.frontierRule === f.rule && (f.id !== 'eclipse'
  || Math.ceil(e.waveNum / 5) === Math.ceil(f.wave / 5));

function enterRule(state, f, rule) {
  f.rule = rule;
  f.notice = null;
  f.tideAt = 0;
  f.tideUntil = 0;
  f.heat = 0;
  f.blockVent = 0;
  f.lastCool = -1;
  f.lastFeed = -1;
  f.pilotId = null;
  f.salvo = null;
  f.flank = null;
  f.platedX = null;
  f.nextSalvoAt = 0;
  for (const e of state.enemies) {
    if (!e.frontier) continue;
    e.frontierPriority = false;
    e.frontierStacks = 0;
    e.frontierDue = 0;
    e.frontierExposedUntil = 0;
    e.frontierAffinity = null;
  }
}

/** Called once on wave entry. Overlapping waves do not reset active timers. */
export function beginFrontierWave(state, spec, phase) {
  if (!spec.frontier || state.endless) return;
  const f = state.systems.frontier ??= {
    id: spec.frontier.id, rule: null, wave: 0, lastOverdrive: state.overdrive?.uses || 0,
    breaks: 0, surges: 0, interrupts: 0, volleys: 0, cooled: 0, meltdowns: 0,
    stopped: 0, blockMask: 0, vented: 0,
  };
  if (phase.frontierRule !== f.rule) enterRule(state, f, phase.frontierRule);
  f.wave = phase.wave;
  f.startedAt = state.time;
  if (hasTide(state, f) && !f.tideAt && phase.wave >= 5 && (phase.wave % 5 === 3 || phase.wave % 5 === 0)) {
    f.tideAt = state.time + (pilotTide(state, f) ? PILOT_WARNING : TIDE_WARNING);
    f.pilotId = null;
  }
}

function plate(enemy) {
  enemy.frontierStacks = enemy.isBoss ? 12 : 8;
  enemy.frontierPriority = true;
  enemy.frontierExposedUntil = 0;
  enemy.frontierStripAt = 0;
  enemy.frontierDue = 0;
  enemy.frontierAffinity = null;
  enemy.frontierNextChip = 0;
}

export function bindFrontierEnemy(state, enemy, spec) {
  if (!spec.frontier || state.endless || !isLeader(enemy)) return;
  const rule = ruleAtWave(spec.frontier, enemy.waveNum);
  enemy.frontier = spec.frontier.id;
  enemy.frontierRule = rule;
  enemy.frontierStacks = 0;
  if (rule === 'convoy') plate(enemy);
  const f = active(state);
  if (f && pilotTide(state, f) && !f.pilotId && f.tideAt && f.wave === enemy.waveNum) {
    f.pilotId = enemy.id;
    enemy.frontierPriority = true;
  }
}

/** Tide accelerates mobile ground groups. Already-slowed units keep their slow. */
export function tideBoost(state, enemy, speedFactor) {
  const f = active(state);
  if (!f || !hasTide(state, f) || state.time >= f.tideUntil || speedFactor < 1
      || enemy.layer === 'air' || enemy.burrowed || enemy.y < 0) return 1;
  const remaining = f.tideUntil - state.time;
  const ramp = clamp(Math.min(remaining, TIDE_DURATION - remaining) / 0.3, 0, 1);
  return 1 + 0.85 * ramp * ramp * (3 - 2 * ramp);
}

function vent(f, amount) {
  const removed = Math.min(f.heat, amount);
  f.heat -= removed;
  const meters = Math.floor(f.vented / 100);
  f.vented = (f.vented || 0) + removed;
  if (Math.floor(f.vented / 100) > meters) recordResponse(f, 'vent');
  f.blockVent = (f.blockVent || 0) + removed;
  if (f.blockVent >= 50) markBlock(f);
}

function shatter(state, f, enemy, duration) {
  const lastSecond = enemy.frontierRule === 'convoy' && enemy.frontierDue > state.time
    && enemy.frontierDue - state.time <= 1;
  enemy.frontierExposedUntil = state.time + duration;
  enemy.frontierDue = 0;
  enemy.frontierStacks = 0;
  enemy.frontierPriority = false;
  f.breaks++;
  recordResponse(f, enemy.frontierRule === 'relay' ? 'prism' : 'armor');
  if (lastSecond) recordResponse(f, 'lastSecond');
  if (state.trial && f.rule === 'relay' && enemy.frontierRule === 'relay') vent(f, 25);
  if (enemy.frontierRule === f.rule) markBlock(f);
  notice(state, f, 'break', duration);
  emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'shield_break' });
}

function plateDamage(state, f, enemy, amount, type, skillId, isDot, reactionType) {
  if (enemy.frontierStacks > 0) {
    // A single explosive projectile may generate several effects in one tick.
    // Break per volley, not per secondary damage callback.
    if (!isDot && state.time >= enemy.frontierStripAt) {
      let strip = reactionType ? 4 : skillId === 'gun' ? (state.metaStats?.doctrine?.id === 'breach' ? 3 : 2) : 1;
      if (state.trial) {
        if (enemy.frontierAffinity) mirrorHit(state, f, enemy.frontierAffinity === type);
        // A mono-element build can still chip off one plate per second.
        if (enemy.frontierAffinity && enemy.frontierAffinity !== type) strip = 4;
        else strip = state.time >= enemy.frontierNextChip ? 1 : 0;
        if (strip) enemy.frontierNextChip = state.time + 1;
        enemy.frontierAffinity = type;
      }
      enemy.frontierStripAt = state.time + 0.15;
      enemy.frontierStacks = Math.max(0, enemy.frontierStacks - strip);
      if (!enemy.frontierStacks) shatter(state, f, enemy, 3);
    }
    if (enemy.frontierStacks > 0) return amount * 0.36;
  }
  return state.time < enemy.frontierExposedUntil ? amount * 1.4 : amount;
}

function prismDamage(state, f, enemy, amount, type, isDot) {
  if (state.time < enemy.frontierExposedUntil) return amount * 1.4;
  if (!isDot) {
    if (enemy.frontierAffinity && enemy.frontierAffinity !== type) {
      startPrism(state, f, enemy, enemy.frontierAffinity, type);
      enemy.frontierAffinity = null;
      shatter(state, f, enemy, 1.6);
      return amount * 1.4;
    }
    if (state.trial && enemy.frontierAffinity === type && state.time - f.lastFeed >= 0.2) {
      f.lastFeed = state.time;
      f.heat = Math.min(100, f.heat + 6);
    }
    enemy.frontierAffinity = type;
    enemy.frontierStacks = Math.min(4, enemy.frontierStacks + 1);
  }
  return type === enemy.frontierAffinity ? amount * (1 - enemy.frontierStacks * 0.17) : amount;
}

/** Final damage pass. No damage type is an absolute key to a Frontier stage. */
export function frontierDamage(state, enemy, damage, damageType, skillId, isDot, reactionType, resistance = 1) {
  const f = active(state);
  if (!f) {
    return Math.max(1, !state.endless && enemy.isBoss && enemy.counterStart
      ? armorDrillDamage(state, enemy, damage, damageType, skillId, isDot) : damage);
  }
  let amount = enemy.isBoss && !isDot && f.bossAction
    ? bossHit(state, f, enemy, damage, damageType, skillId, resistance) : damage;
  if (f.rule === 'molten' && !isDot && (damageType === 'ice' || damageType === 'electric')
      && state.time - f.lastCool >= 0.16) {
    f.lastCool = state.time;
    vent(f, 3.8);
    f.cooled++;
  }
  if (f.rule === 'convoy' && !isLeader(enemy) && f.platedX != null && Math.abs(enemy.x - f.platedX) <= 56) {
    amount *= 0.68;
  }

  if (!holdsRule(f, enemy)) return Math.max(1, amount);
  if (enemy.frontierRule === 'convoy') {
    amount = plateDamage(state, f, enemy, amount, damageType, skillId, isDot, reactionType);
  } else if (enemy.frontierRule === 'relay') {
    amount = prismDamage(state, f, enemy, amount, damageType, isDot);
    // Ensure the finale has a readable second phase even against a large crit.
    if (enemy.isBoss && state.stageNumber === 260 && !enemy.frontierFinal) {
      amount = Math.min(amount, Math.max(1, enemy.hp - enemy.maxHp / 2));
    }
  } else if (enemy.frontierRule === 'siege') {
    if (enemy.frontierPriority && state.manualAim?.active && skillId === 'gun' && !isDot) {
      if (f.flank && (f.flank.id === enemy.id || f.salvo?.id === enemy.id)) f.flank.jammed = true;
      amount *= 1.65;
    }
    if (state.time < enemy.frontierExposedUntil) amount *= 1.35;
    if (f.rule === 'siege' && amount >= enemy.hp) stopSpotter(f, enemy);
  }
  // A lethal shot can end the run before the next fixed update. Resolve
  // an active warning on this tick, including its genuine response credit.
  if (Math.max(1, amount) >= enemy.hp) {
    const siren = openBossAction(f, 'siren');
    if (f.tideAt && (enemy.id === f.pilotId || enemy.id === siren?.id)) {
      stopTide(state, f, enemy, true);
    }
    const valve = openBossAction(f, 'valve');
    if (enemy.id === valve?.id) finishBossAction(state, valve, true);
  }
  return Math.max(1, amount);
}

// Environmental damage uses the same wall rules as combat. A player who
// invests in immunity, mitigation, reflect or the Guard route gets full value.
function volley(state, applyWallDamage, enemy, hits, fraction) {
  const amount = Math.max(1, Math.round(state.fence.maxHp * fraction / hits));
  for (let i = 0; i < hits && state.fence.hp > 0; i++) {
    applyWallDamage(state, amount, enemy, { isRanged: !!enemy, hitX: enemy?.x ?? ARENA.heroX });
  }
}

function stopTide(state, f, pilot, killed) {
  const siren = openBossAction(f, 'siren');
  if (siren) finishBossAction(state, siren, true);
  else if (f.pilotId && killed) f.pilotKills = (f.pilotKills || 0) + 1;
  if (pilot) pilot.frontierPriority = false;
  f.pilotId = null;
  f.tideAt = 0;
  markBlock(f);
  f.interrupts++;
  recordResponse(f, 'tideStop');
  notice(state, f, 'cancel');
}

function updateTide(state, f, overdrive, addProjectile) {
  if (!f.tideAt) return;
  const siren = openBossAction(f, 'siren');
  const marker = siren?.id || f.pilotId;
  const pilot = marker && state.enemies.find(e => e.id === marker && living(e));
  if (overdrive || (marker && !pilot) || siren?.count === 3) {
    stopTide(state, f, pilot, !pilot);
  } else if (state.time >= f.tideAt) {
    f.tideAt = 0;
    f.tideUntil = state.time + TIDE_DURATION;
    f.surges++;
    recordResponse(f, 'surges');
    if (siren) {
      finishBossAction(state, siren, false);
      if (pilot) pilot.frontierPriority = false;
    } else if (pilot) {
      pilot.frontierPriority = false;
      launchBarrage(state, addProjectile, pilot, 4, .2);
      f.volleys++;
    }
    f.pilotId = null;
    // The pressure wave arrives as a visible fan. It spends ordinary
    // immunity charges and can be deflected like other ranged attacks.
    launchBarrage(state, addProjectile, { x: ARENA.heroX, y: 24 }, f.wave >= 10 ? 8 : 6, .22, 'tentacle');
  }
}

function updateHeat(state, f, dt, overdrive, applyWallDamage) {
  const rise = f.rule === 'relay' ? 6 : 8 + f.wave * 0.28;
  const valve = openBossAction(f, 'valve');
  if (valve && (overdrive || valve.count === 4)) {
    finishBossAction(state, valve, true);
    if (!overdrive) vent(f, 25);
  }
  // In Steam Tide the two heaters never multiply one another.
  const pressure = f.tideUntil > state.time ? 2.5 : valve?.result === 'active' ? 1.85 : 1;
  f.heat = clamp((Number(f.heat) || 0) + rise * pressure * dt, 0, 100);
  if (overdrive) {
    vent(f, 50);
    f.interrupts++;
    notice(state, f, 'vent');
  }
  if (f.heat >= 100) {
    if (valve?.result === 'active') finishBossAction(state, valve, false);
    f.meltdowns++;
    recordResponse(f, 'eruption');
    f.heat = 12;
    notice(state, f, 'blast');
    volley(state, applyWallDamage, null, 4, 0.24);
  }
}

export function updateFrontier(state, dt, applyWallDamage, addProjectile) {
  if (!(dt > 0) || state.paused || state.hiddenPaused || state.phase !== 'playing' || state.endless) return;
  if (state.stageNumber <= 200) {
    if (state.wave?.bossSpawned) updateArmorDrill(state, addProjectile);
    return;
  }
  const f = active(state);
  if (!f) return;
  const uses = state.overdrive?.uses || 0;
  const overdrive = uses > f.lastOverdrive;
  f.lastOverdrive = uses;

  if (state.trial && f.rule === 'convoy') updateMirror(state, f, overdrive, addProjectile);
  if (hasTide(state, f)) updateTide(state, f, overdrive, addProjectile);
  if (hasHeat(state, f)) updateHeat(state, f, dt, overdrive, applyWallDamage);
  f.platedX = null;
  let target = null;
  for (const e of state.enemies) {
    if (!living(e) || !e.frontier) continue;
    if (e.isBoss && e.hp <= e.maxHp / 2 && !e.frontierFinal) {
      e.frontierFinal = true;
      if (e.frontierRule === 'convoy') plate(e);
      if (state.stageNumber === 260) {
        enterRule(state, f, 'siege');
        e.frontierRule = 'siege';
        e.frontierStacks = 0;
        e.frontierExposedUntil = 0;
      }
    }
    if (!holdsRule(f, e)) continue;
    if (e.isBoss) checkBossEntry(state, f, e);
    if (state.trial && f.rule === 'convoy' && overdrive && e.frontierStacks > 0) {
      e.frontierStacks = Math.max(0, e.frontierStacks - 8);
      if (!e.frontierStacks) shatter(state, f, e, 3);
    }
    if ((f.rule === 'convoy' && !state.trial) || f.rule === 'relay') updateRetaliation(state, f, e, addProjectile);
    if (f.rule === 'convoy' && e.frontierStacks > 0 && (f.platedX == null || e.isBoss)) f.platedX = e.x;
    if (f.rule === 'tide') {
      const siren = e.isBoss && openBossAction(f, 'siren');
      e.frontierStacks = siren ? 3 - siren.count : state.time < f.tideUntil ? 1 : 0;
    }
    if (f.rule === 'molten') e.frontierStacks = Math.floor(f.heat * 0.12);
    if (f.rule === 'siege' && !e.burrowed && e.y >= 12 && (e.isBoss || (!target && !e.frontierArmed))) {
      target = e;
    }
  }
  if (f.rule === 'siege') updateSalvos(state, f, target, overdrive, addProjectile);
}

const NOTICES = {
  break: ['护甲破裂', 'Armor broken', '趁现在集火', 'Concentrate fire'],
  cancel: ['已中断', 'Interrupted', '抢攻反击', 'Counterattack now'],
  vent: ['排热成功', 'Vented', '炉温下降', 'Heat reduced'],
  blast: ['炉心喷发', 'Heat blast', '冰电直击可降温', 'Ice or electric hits cool'],
  shell: ['炮弹来袭', 'Salvo fired', '下次超载可打断', 'Overdrive cancels salvos'],
};

const inRange = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const timestamp = (n) => inRange(n, 0, 1e8 + 60);

/** Older saves and unstarted Frontier runs do not carry a directive. */
export function validateFrontierState(f, stage, snapshot = null) {
  if (snapshot && !validEncounterSnapshot(snapshot, stage, f)) return false;
  if (f === undefined) return true;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return false;
  if (!Number.isInteger(stage) || stage <= 200 || stage > TOTAL_STAGES) return false;
  const region = FRONTIER_CHAPTERS[Math.floor((stage - 201) / STAGES_PER_CHAPTER)];
  if (f.id !== region?.biome || typeof f.rule !== 'string' || !Object.hasOwn(FRONTIER_RULES, f.rule)) return false;
  if (f.rule === 'eclipse' || (f.id !== 'eclipse' && f.rule !== f.id)) return false;
  if (!Number.isInteger(f.wave) || !inRange(f.wave, 1, WAVES_PER_STAGE)) return false;
  if (!inRange(f.heat, 0, 100) || !inRange(f.lastCool, -1, 1e8)) return false;
  if (f.platedX !== null && !inRange(f.platedX, 0, ARENA.width)) return false;
  if (f.notice !== null && (typeof f.notice !== 'string' || !Object.hasOwn(NOTICES, f.notice))) return false;
  for (const time of [f.tideAt, f.tideUntil, f.startedAt, f.nextSalvoAt, f.noticeUntil ?? 0]) {
    if (!timestamp(time)) return false;
  }
  for (const n of [f.breaks, f.surges, f.interrupts, f.volleys, f.cooled, f.meltdowns, f.lastOverdrive]) {
    if (!Number.isInteger(n) || !inRange(n, 0, 1e9)) return false;
  }
  if (!Number.isInteger(f.blockMask) || !inRange(f.blockMask, 0, 15)) return false;
  if (!Number.isInteger(f.stopped) || !inRange(f.stopped, 0, 100)) return false;
  if (!inRange(f.vented, 0, 1e10) || !inRange(f.blockVent, 0, 1e10)) return false;
  if (f.pilotId != null && (f.rule !== 'tide' || typeof f.pilotId !== 'string' || !/^e[0-9]{1,16}$/.test(f.pilotId))) return false;
  if (!inRange(f.lastFeed ?? -1, -1, 1e8)) return false;
  if (f.pilotKills !== undefined && (!Number.isInteger(f.pilotKills)
      || !inRange(f.pilotKills, 0, Math.min(7, f.interrupts)) || !['tide', 'eclipse'].includes(f.id))) return false;
  if (f.manualJams !== undefined && (!Number.isInteger(f.manualJams)
      || !inRange(f.manualJams, 0, f.review?.jam?.count ?? 0) || !['siege', 'eclipse'].includes(f.id))) return false;
  if (snapshot && !snapshot.trial && (f.pilotKills !== undefined || f.manualJams !== undefined)) return false;
  if (!validReview(f) || !validBossAction(f, stage, snapshot)) return false;
  if (f.echo !== undefined || f.echoAt !== undefined) {
    if (f.rule !== 'convoy' || !Number.isInteger(f.echo) || !inRange(f.echo, 0, MIRROR_LIMIT)) return false;
    if (!timestamp(f.echoAt ?? 0) || (f.echoAt && !f.echo) || (f.echo === MIRROR_LIMIT && !f.echoAt)) return false;
  }
  for (const salvo of [f.salvo, f.flank ?? null]) {
    if (salvo === null) continue;
    if (f.rule !== 'siege' || !salvo || typeof salvo !== 'object') return false;
    if (salvo.signalX !== undefined || salvo.jammed !== undefined) {
      if (salvo !== f.flank || !inRange(salvo.signalX, ARENA.enemyMinX, ARENA.enemyMaxX)) return false;
      if (typeof salvo.jammed !== 'boolean') return false;
    }
    if (typeof salvo.id !== 'string' || !/^e[0-9]{1,16}$/.test(salvo.id)) return false;
    if (!timestamp(salvo.at) || !timestamp(salvo.until) || !inRange(salvo.until - salvo.at, 0.01, 6)) return false;
  }
  return true;
}

export function getFrontierCue(state, lang = 'en') {
  if (!state || state.endless) return null;
  if (state.stageNumber <= 200) return getArmorDrillCue(state, lang);
  const f = active(state);
  if (!f || !Object.hasOwn(FRONTIER_RULES, f.rule)) return null;
  const zh = lang === 'zh';
  const rule = FRONTIER_RULES[f.rule];
  const od = state.overdrive;
  const ready = od && od.charge >= od.maxCharge && !(od.activeTimer > 0);
  const cue = (label, hint, ratio, tone = 'info') => ({ label, hint, ratio: clamp(ratio, 0, 1), tone });
  const remaining = until => Math.max(0, until - state.time).toFixed(1) + 's';
  const heat = (zh ? '炉温 ' : 'Heat ') + Math.floor(f.heat) + '%';
  if (f.bossAction && !(f.rule === 'relay' && state.trial && f.heat >= 70)) {
    const bossCue = getBossCue(state, f, lang);
    if (bossCue) return bossCue;
  }
  if (hasTide(state, f) && f.tideAt > 0) {
    const pilot = pilotTide(state, f);
    let hint;
    if (f.rule === 'molten') {
      hint = heat + (ready ? (zh ? ' · 超载截流' : ' · Overdrive') : (zh ? ' · 冰电降温' : ' · Ice or electric'));
    } else if (pilot && f.pilotId) {
      hint = ready ? (zh ? '点杀引潮者或超载' : 'Kill pilot or Overdrive')
        : (zh ? '集火标记的引潮者' : 'Focus the pilot');
    } else {
      hint = ready ? (zh ? '现在超载可截流' : 'Overdrive to cancel')
        : (zh ? '减速拦敌，超载截流' : 'Slow or Overdrive');
    }
    return cue((zh ? '涨潮 ' : 'High tide ') + remaining(f.tideAt), hint,
      (f.tideAt - state.time) / (pilot ? PILOT_WARNING : TIDE_WARNING), 'danger');
  }
  if (hasTide(state, f) && f.tideUntil > state.time) {
    const hint = f.rule === 'molten' ? heat + (zh ? ' · 冰电降温' : ' · Ice or electric') : zh ? '减速拦截地面敌人' : 'Slow ground units';
    return cue(zh ? '潮汐突进' : 'Storm surge', hint, (f.tideUntil - state.time) / TIDE_DURATION, 'danger');
  }
  if (state.trial && f.rule === 'convoy' && f.echoAt) {
    const hint = ready ? (zh ? '超载清空反射' : 'Overdrive to discharge')
      : (zh ? '交替伤害削弱反射' : 'Mix damage to weaken');
    return cue((zh ? '反射炮 ' : 'Mirror ') + remaining(f.echoAt),
      hint, (f.echoAt - state.time) / MIRROR_WARNING, 'danger');
  }
  if (f.rule === 'siege' && (f.salvo || f.flank)) {
    const s = f.salvo || f.flank;
    const twin = f.salvo && f.flank;
    const lock = f.flank?.signalX != null;
    const title = twin ? (zh ? '双炮 ' : 'Twin ')
      : lock ? (zh ? '副炮 ' : 'Backup ') : (zh ? '炮击 ' : 'Salvo ');
    let hint;
    if (lock) {
      const canAim = twin || state.enemies.some(e => e.id === f.flank.id && living(e));
      if (ready) hint = zh ? '超载优先断副炮' : 'Overdrive jams backup';
      else if (canAim) hint = zh ? '手瞄命中标记断副炮' : 'Aim and hit to jam';
      else hint = zh ? '已锁定，护盾可抵消' : 'Locked. Shields help';
    } else {
      hint = ready ? (zh ? '击杀标记或超载断炮' : 'Kill spotter or Overdrive')
        : (zh ? '手动瞄准标记目标' : 'Aim at the spotter');
    }
    return cue(title + remaining(s.until), hint, (s.until - state.time) / (s.until - s.at), 'danger');
  }
  if (f.rule === 'convoy' || f.rule === 'relay') {
    let urgent = null;
    for (const e of state.enemies) {
      if (living(e) && holdsRule(f, e) && e.frontierDue > state.time
          && (!urgent || urgent.frontierDue > e.frontierDue)) urgent = e;
    }
    if (urgent) {
      const name = f.rule === 'convoy' ? (zh ? '护板' : 'Plates') : (zh ? '棱镜' : 'Prism');
      const hint = f.rule === 'convoy'
        ? (state.trial ? (zh ? '混伤或超载破板' : 'Switch type or Overdrive') : (zh ? '连射拆板，阻止反击' : 'Gun hits strip plates'))
        : (state.trial ? heat + (zh ? ' · 换系' : ' · Switch type') : (zh ? '切换伤害类型打断' : 'Switch damage type'));
      return cue(name + ' ×' + urgent.frontierStacks + ' · ' + remaining(urgent.frontierDue),
        hint, (urgent.frontierDue - state.time) / urgent.frontierWindow, 'danger');
    }
  }
  if (state.trial && f.rule === 'relay' && f.heat >= 70) {
    return cue(heat, zh ? '碎镜或超载降温' : 'Shatter or Overdrive', f.heat / 100, 'danger');
  }
  if (f.rule === 'molten' && f.heat >= 70) {
    return cue(heat, zh ? '冰电直击或超载降温' : 'Ice, electric or Overdrive', f.heat / 100, 'danger');
  }
  if (f.noticeUntil > state.time && Object.hasOwn(NOTICES, f.notice)
      && (f.notice !== 'break' || state.enemies.some(e => living(e) && e.frontierExposedUntil > state.time))) {
    const texts = NOTICES[f.notice];
    return cue(texts[zh ? 0 : 1], texts[zh ? 2 : 3], 1, ['blast', 'shell'].includes(f.notice) ? 'danger' : 'success');
  }
  if (f.rule === 'molten') {
    return cue(heat, zh ? '冰电直击或超载降温' : 'Ice, electric or Overdrive', f.heat / 100);
  }
  if (state.trial && f.rule === 'relay') {
    return cue(heat, zh ? '碎镜或超载降温' : 'Shatter or Overdrive', f.heat / 100);
  }
  if (f.rule === 'convoy' || f.rule === 'relay') {
    const leader = state.enemies.find(e => living(e) && holdsRule(f, e) && e.frontierStacks > 0);
    if (leader) {
      if (state.trial && f.rule === 'convoy') {
        const value = f.echo || 0;
        return cue((zh ? '反射 ' : 'Mirror ') + value + '/' + MIRROR_LIMIT,
          zh ? '混伤降反射，拆护板' : 'Alternate to discharge', value / MIRROR_LIMIT);
      }
      const max = f.rule === 'relay' ? 4 : leader.isBoss ? 12 : 8;
      return cue(rule.name[zh ? 'zh' : 'en'] + ' ×' + leader.frontierStacks, rule.hint[zh ? 'zh' : 'en'], leader.frontierStacks / max);
    }
  }
  if (state.time - f.startedAt < 2.4 && f.wave % 5 === 1) {
    if (state.trial && f.rule === 'convoy') {
      return cue(zh ? '镜面装甲' : 'Mirror armor', zh ? '同系连击会充能' : 'Repeat hits add charge', 0);
    }
    return cue(rule.name[zh ? 'zh' : 'en'], rule.hint[zh ? 'zh' : 'en'], 1);
  }
  return null;
}


const OBJECTIVES = {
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
  const obj = OBJECTIVES[id];
  if (!obj) return null;
  const sector = (stage - 201) % STAGES_PER_CHAPTER;
  const target = obj.thresholds[sector < 3 ? 0 : sector < 8 ? 1 : 2];
  const f = run?.systems?.frontier;
  const count = f?.id === id ? clamp(Math.floor(obj.progress(f)) || 0, 0, target) : 0;
  return {
    id, name: { zh: obj.zh, en: obj.en },
    goal: stage === 220
      ? {
        zh: '截断涨潮 ' + target + ' 次并通关，含首领号角',
        en: 'Stop ' + target + ' tides and win. Stopping ' + (run?.trial ? 'pilots or the siren' : 'the siren') + ' counts.',
      }
      : obj.description(target, run?.trial),
    count, target,
    achieved: run?.phase === 'victory' && count >= target,
  };
}
