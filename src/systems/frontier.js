/**
 * Frontier state is serialized with the run, has no separate RNG and never
 * schedules real-time timers. A reset/reload therefore preserves the exact
 * telegraph, overdrive window, progress and targets of the ongoing encounter.
 */
import { ARENA, STAGES_PER_CHAPTER, TOTAL_STAGES, WAVES_PER_STAGE, clamp, emit } from '../shared.js';
import { FRONTIER_CHAPTERS, FRONTIER_RULES, ruleAtWave } from '../data/frontier.js';
import { bindDawnEnemy, dawnDamage, enterDawnRule, updateDawn } from './frontier-dawn.js';
import { beginEscort, escortCue, escortDamage, finishEscort, updateEscort } from './frontier-rescue.js';
import { beginFortress, finishFortress, fortressCue, trainDamage, updateFortress } from './frontier-fortress.js';
import { validFortress } from './frontier-fortress-save.js';
import { beginSalvage, salvageHit, salvageCue, updateSalvage } from './frontier-salvage.js';
import { validSalvage } from './frontier-salvage-save.js';
import { beginAirlift, strikeCarrier, airliftCue, updateAirlift } from './frontier-airlift.js';
import { validAirlift } from './frontier-airlift-save.js';
import { beginSluice, finishSluice, pumpBank, sluiceCue, updateSluice } from './frontier-sluice.js';
import { validSluice } from './frontier-sluice-save.js';
import { beginRefraction, captureLight, refractionCue, updateRefraction } from './frontier-refraction.js';
import { validRefraction } from './frontier-refraction-save.js';
import { validEscortState } from './frontier-rescue-save.js';
import { TRACKS } from '../data/frontier-signals.js';
import { validDawnState } from './frontier-dawn-save.js';
import { getDawnCue } from './frontier-dawn-cues.js';
import { endlessCue, updateEndlessSignal } from './frontier-endless.js';
import { validEncounterSnapshot } from './frontier-save.js';
import {
  bossHit, checkBossEntry, finishBossAction, getBossCue, openBossAction, startPrism, validBossAction,
} from './frontier-boss.js';
import { recordResponse, validReview } from './frontier-review.js';
import { markPlate, newObjectiveCue, recordPlate, recordPrismPair, validObjectiveCounters } from './frontier-objectives.js';
export { getFrontierObjective } from './frontier-objectives.js';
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
const holdsRule = (f, e) => e.frontierRule === f.rule && ((f.id !== 'eclipse' && f.id !== 'citadel')
  || Math.ceil(e.waveNum / 5) === Math.ceil(f.wave / 5));

function enterRule(state, f, rule) {
  f.rule = rule;
  if (state.stageNumber > 260 && state.stageNumber <= 300) enterDawnRule(state, f);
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
    // Opt in only at encounter creation. Resumed trials from the
    // earlier build keep the original timing and achievement rules.
    ...(state.stageNumber === 300 && state.trial ? { coreFocused: false } : {}),
  };
  if (phase.frontierRule !== f.rule) enterRule(state, f, phase.frontierRule);
  f.wave = phase.wave;
  f.startedAt = state.time;
  if (f.id === 'fortress') beginFortress(state, f);
  if (f.id === 'salvage') beginSalvage(f);
  if (f.id === 'airlift') beginAirlift(f);
  if (f.id === 'sluice') beginSluice(f);
  if (f.id === 'refraction') beginRefraction(f);
  if (f.id === 'rescue') beginEscort(state, f);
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
  if (enemy.frontierAimed) enemy.frontierAimed = false;
}

export function bindFrontierEnemy(state, enemy, spec) {
  if (!spec.frontier || state.endless || !isLeader(enemy)) return;
  const rule = ruleAtWave(spec.frontier, enemy.waveNum);
  enemy.frontier = spec.frontier.id;
  enemy.frontierRule = rule;
  enemy.frontierStacks = 0;
  if (rule === 'convoy') plate(enemy);
  if (state.stageNumber > 260 && state.stageNumber <= 300) bindDawnEnemy(state, enemy);
  const f = active(state);
  if (f && pilotTide(state, f) && !f.pilotId && f.tideAt && f.wave === enemy.waveNum) {
    f.pilotId = enemy.id;
    enemy.frontierPriority = true;
  }
}

/** Tide accelerates mobile ground groups. Already-slowed units keep their slow. */
export function tideBoost(state, enemy, speedFactor) {
  const f = active(state);
  // A carrier gathers speed on a straight run to the first rail. Slows
  // remove the traction bonus and give more time for a preemptive kill.
  if (f?.rule === 'rail' && enemy.frontierCarrier && speedFactor >= 1 && enemy.y >= 0 && enemy.y < TRACKS[0]) {
    const t = clamp(Math.min(enemy.y, TRACKS[0] - enemy.y) / 35, 0, 1);
    return 1 + .85 * t * t * (3 - 2 * t);
  }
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
  if (enemy.frontierRule === 'convoy') recordPlate(state, f, enemy);
  recordResponse(f, enemy.frontierRule === 'relay' ? 'prism' : 'armor');
  if (lastSecond) recordResponse(f, 'lastSecond');
  if (state.trial && f.rule === 'relay' && enemy.frontierRule === 'relay') vent(f, 25);
  if (enemy.frontierRule === f.rule) markBlock(f);
  notice(state, f, 'break', duration);
  emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'shield_break' });
}

function plateDamage(state, f, enemy, amount, type, skillId, isDot, reactionType) {
  if (enemy.frontierStacks > 0) {
    if (!isDot) markPlate(state, enemy, skillId);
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
      recordPrismPair(state, f, enemy.frontierAffinity, type);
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
  if (f.id === 'fortress') return Math.max(1, trainDamage(state, f, enemy, damage, damageType, skillId, isDot));
  if (f.id === 'salvage') {
    salvageHit(state, f, enemy, Math.max(1, damage), damageType, isDot);
    return Math.max(1, damage);
  }
  if (f.id === 'airlift') {
    strikeCarrier(state, f, enemy, damageType, skillId, isDot);
    return Math.max(1, damage);
  }
  if (f.id === 'sluice') {
    pumpBank(state, f, enemy, damageType, isDot);
    return Math.max(1, damage);
  }
  if (f.id === 'refraction') {
    captureLight(state, f, enemy, damage, damageType, skillId, isDot);
    return Math.max(1, damage);
  }
  if (f.id === 'rescue') return Math.max(1, escortDamage(state, f, enemy, damage, damageType, skillId, isDot));
  if (state.stageNumber > 260) {
    return holdsRule(f, enemy)
      ? dawnDamage(state, f, enemy, Math.max(1, damage), damageType, skillId, isDot)
      : Math.max(1, damage);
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

export function updateFrontier(state, dt, applyWallDamage, addProjectile, damageEnemy) {
  if (!(dt > 0) || state.paused || state.hiddenPaused || state.phase !== 'playing') return;
  if (state.endless) return updateEndlessSignal(state, dt, addProjectile);
  if (state.stageNumber <= 200) {
    if (state.wave?.bossSpawned) updateArmorDrill(state, addProjectile);
    return;
  }
  const f = active(state);
  if (!f) return;
  const uses = state.overdrive?.uses || 0;
  const overdrive = uses > f.lastOverdrive;
  f.lastOverdrive = uses;
  if (f.id === 'fortress') return updateFortress(state, f, dt, overdrive, addProjectile);
  if (f.id === 'salvage') return updateSalvage(state, f, dt, overdrive, damageEnemy);
  if (f.id === 'airlift') return updateAirlift(state, f, dt, overdrive, damageEnemy);
  if (f.id === 'sluice') return updateSluice(state, f, dt, overdrive, addProjectile, damageEnemy);
  if (f.id === 'refraction') return updateRefraction(state, f, overdrive, addProjectile, damageEnemy);
  if (f.id === 'rescue') return updateEscort(state, f, dt, overdrive, addProjectile);
  if (state.stageNumber > 260) return updateDawn(state, f, overdrive, addProjectile);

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
      markPlate(state, e);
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
  if (f.rule === 'eclipse' || (f.id !== 'eclipse' && f.id !== 'citadel' && f.rule !== f.id)) return false;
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
  if (!snapshot && !validDawnState(f, stage)) return false;
  if (!validFortress(f, stage, snapshot)) return false;
  if (!validSalvage(f, stage, snapshot)) return false;
  if (!validAirlift(f, stage, snapshot)) return false;
  if (!validSluice(f, stage, snapshot)) return false;
  if (!validEscortState(f, stage, snapshot) || !validRefraction(f, stage, snapshot)) return false;
  if (!validObjectiveCounters(f, stage, snapshot?.time)) return false;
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

// An empty road is safe. Do not keep players waiting while a surviving
// final escort covers the last few metres after the battle is decided.
export function finishFrontierEncounter(state) {
  if (!state || state.endless || state.phase !== 'playing' || !(state.fence?.hp > 0)
      || !state.director?.done || state.director.queue?.length || state.wave.current !== WAVES_PER_STAGE) return;
  const f = state.systems?.frontier;
  if (!f || state.enemies.some(living)) return;
  if (f.id === 'rescue') finishEscort(state, f);
  if (f.id === 'sluice') finishSluice(state, f);
  if (f.id === 'fortress') finishFortress(state, f);
}

export function getFrontierCue(state, lang = 'en') {
  if (!state) return null;
  if (state.endless) return endlessCue(state, lang);
  if (state.stageNumber <= 200) return getArmorDrillCue(state, lang);
  const f = active(state);
  if (!f || !Object.hasOwn(FRONTIER_RULES, f.rule)) return null;
  const zh = lang === 'zh';
  if (f.id === 'fortress') return fortressCue(state, f, zh);
  if (f.id === 'salvage') return salvageCue(state, f, zh);
  if (f.id === 'airlift') return airliftCue(state, f, zh);
  if (f.id === 'sluice') return sluiceCue(state, f, zh);
  if (f.id === 'refraction') return refractionCue(state, f, zh);
  if (f.id === 'rescue') return escortCue(state, f, zh);
  if (state.stageNumber > 260) return getDawnCue(state, f, zh);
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
        ? (state.trial ? (zh ? '混伤或超载破板' : 'Switch type or Overdrive') : (state.stageNumber >= 204 && f.id === 'convoy'
          ? (zh ? '手瞄或超载命中护板' : 'Aim or Overdrive to strip')
          : (zh ? '连射拆板，阻止反击' : 'Gun hits strip plates')))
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
  if (f.notice === 'break') {
    const achievement = newObjectiveCue(state, f, zh);
    if (achievement) return achievement;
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
    if (f.id === 'convoy' && state.stageNumber >= 204) {
      return cue(zh ? '精准破甲' : 'Precision', zh ? '手瞄或超载命中护板' : 'Aim or Overdrive to strip', 1);
    }
    if (f.id === 'relay' && state.stageNumber >= 224) {
      return cue(zh ? '棱镜光谱' : 'Spectrum', zh ? '用不同配对碎镜' : 'Use different pairs', 1);
    }
    return cue(rule.name[zh ? 'zh' : 'en'], rule.hint[zh ? 'zh' : 'en'], 1);
  }
  return null;
}
