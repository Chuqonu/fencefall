/**
 * Frontier state is serialized with the run, has no separate RNG and never
 * schedules real-time timers. A reset/reload therefore preserves the exact
 * telegraph, overdrive window, progress and targets of the ongoing encounter.
 */
import { ARENA, STAGES_PER_CHAPTER, TOTAL_STAGES, WAVES_PER_STAGE, clamp, emit } from '../shared.js';
import { FRONTIER_CHAPTERS, FRONTIER_RULES, ruleAtWave } from '../data/frontier.js';
import { armorDrillDamage, getArmorDrillCue, launchBarrage, updateArmorDrill } from './frontier-barrage.js';

const TIDE_WARNING = 2.6;
const TIDE_DURATION = 3.2;
const active = (state) => !state.endless && state.stageNumber > 200 && state.systems?.frontier;
const living = (e) => e && !e.dead && e.hp > 0;
const isLeader = (e) => e.isBoss || e.isElite;

function notice(state, f, id, duration = 1.3) {
  f.notice = id;
  f.noticeUntil = state.time + duration;
}

function enterRule(state, f, rule) {
  f.rule = rule;
  f.notice = null;
  f.tideAt = 0;
  f.tideUntil = 0;
  f.heat = 0;
  f.blockVent = 0;
  f.lastCool = -1;
  f.salvo = null;
  f.platedX = null;
  f.nextSalvoAt = 0;
  for (const e of state.enemies) {
    if (e.frontierPriority) e.frontierPriority = false;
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
  if (f.rule === 'tide' && phase.wave >= 5 && (phase.wave % 5 === 3 || phase.wave % 5 === 0)) {
    f.tideAt = state.time + TIDE_WARNING;
  }
}

function plate(enemy) {
  enemy.frontierStacks = enemy.isBoss ? 12 : 8;
  enemy.frontierPriority = true;
  enemy.frontierExposedUntil = 0;
  enemy.frontierStripAt = 0;
}

export function bindFrontierEnemy(state, enemy, spec) {
  if (!spec.frontier || state.endless || !isLeader(enemy)) return;
  const rule = ruleAtWave(spec.frontier, enemy.waveNum);
  enemy.frontier = spec.frontier.id;
  enemy.frontierRule = rule;
  enemy.frontierStacks = 0;
  if (rule === 'convoy') plate(enemy);
}

/** Tide accelerates mobile ground groups. Already-slowed units keep their slow. */
export function tideBoost(state, enemy, speedFactor) {
  const f = active(state);
  if (f?.rule !== 'tide' || state.time >= f.tideUntil || speedFactor < 1
      || enemy.layer === 'air' || enemy.burrowed || enemy.y < 0) return 1;
  const remaining = f.tideUntil - state.time;
  const ramp = clamp(Math.min(remaining, TIDE_DURATION - remaining) / 0.3, 0, 1);
  return 1 + 0.85 * ramp * ramp * (3 - 2 * ramp);
}

// The rotating sector records one successful response per five-wave block.
// Achievements are derived from run counters and paid only by settlement.
function markBlock(f) {
  f.blockMask |= 1 << Math.floor((f.wave - 1) / 5);
}

function vent(f, amount) {
  const removed = Math.min(f.heat, amount);
  f.heat -= removed;
  f.vented = (f.vented || 0) + removed;
  f.blockVent = (f.blockVent || 0) + removed;
  if (f.blockVent >= 50) markBlock(f);
}

function stopSpotter(f, enemy) {
  if (enemy.frontierStopped || enemy.frontierFired) return;
  enemy.frontierStopped = true;
  f.stopped = (f.stopped || 0) + 1;
  markBlock(f);
}

function shatter(state, f, enemy, duration) {
  enemy.frontierExposedUntil = state.time + duration;
  enemy.frontierStacks = 0;
  enemy.frontierPriority = false;
  f.breaks++;
  if (enemy.frontierRule === f.rule) markBlock(f);
  notice(state, f, 'break', duration);
  emit(state, 'popup', { x: enemy.x, y: enemy.y - enemy.radius, tag: 'shield_break' });
}

function plateDamage(state, f, enemy, amount, skillId, isDot, reactionType) {
  if (enemy.frontierStacks > 0) {
    // A single explosive projectile may generate several effects in one tick.
    // Break per volley, not per secondary damage callback.
    if (!isDot && state.time >= enemy.frontierStripAt) {
      const strip = reactionType ? 4 : skillId === 'gun' ? (state.metaStats?.doctrine?.id === 'breach' ? 3 : 2) : 1;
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
      enemy.frontierAffinity = null;
      shatter(state, f, enemy, 1.6);
      return amount * 1.4;
    }
    enemy.frontierAffinity = type;
    enemy.frontierStacks = Math.min(4, enemy.frontierStacks + 1);
  }
  return type === enemy.frontierAffinity ? amount * (1 - enemy.frontierStacks * 0.17) : amount;
}

/** Final damage pass. No damage type is an absolute key to a Frontier stage. */
export function frontierDamage(state, enemy, damage, damageType, skillId, isDot, reactionType) {
  const f = active(state);
  if (!f) {
    return !state.endless && enemy.isBoss && enemy.counterStart
      ? armorDrillDamage(state, enemy, damage, damageType, skillId, isDot) : damage;
  }
  let amount = damage;
  if (f.rule === 'molten' && !isDot && (damageType === 'ice' || damageType === 'electric')
      && state.time - f.lastCool >= 0.16) {
    f.lastCool = state.time;
    vent(f, 3.8);
    f.cooled++;
  }
  if (f.rule === 'convoy' && !isLeader(enemy) && f.platedX != null && Math.abs(enemy.x - f.platedX) <= 56) {
    amount *= 0.68;
  }

  if (enemy.frontierRule === 'convoy') {
    amount = plateDamage(state, f, enemy, amount, skillId, isDot, reactionType);
  } else if (enemy.frontierRule === 'relay') {
    amount = prismDamage(state, f, enemy, amount, damageType, isDot);
    // Ensure the finale has a readable second phase even against a large crit.
    if (enemy.isBoss && state.stageNumber === 260 && !enemy.frontierFinal) {
      amount = Math.min(amount, Math.max(1, enemy.hp - enemy.maxHp / 2));
    }
  } else if (enemy.frontierRule === 'siege') {
    if (enemy.frontierPriority && state.manualAim?.active && skillId === 'gun') amount *= 1.65;
    if (state.time < enemy.frontierExposedUntil) amount *= 1.35;
    if (f.rule === 'siege' && amount >= enemy.hp) stopSpotter(f, enemy);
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

function updateTide(state, f, overdrive) {
  if (!f.tideAt) return;
  if (overdrive) {
    f.tideAt = 0;
    markBlock(f);
    f.interrupts++;
    notice(state, f, 'cancel');
  } else if (state.time >= f.tideAt) {
    f.tideAt = 0;
    f.tideUntil = state.time + TIDE_DURATION;
    f.surges++;
  }
}

function updateHeat(state, f, dt, overdrive, applyWallDamage) {
  f.heat = clamp((Number(f.heat) || 0) + (8 + f.wave * 0.28) * dt, 0, 100);
  if (overdrive) {
    vent(f, 50);
    f.interrupts++;
    notice(state, f, 'vent');
  }
  if (f.heat >= 100) {
    f.meltdowns++;
    f.heat = 12;
    notice(state, f, 'blast');
    volley(state, applyWallDamage, null, 4, 0.24);
  }
}

function startSalvo(state, f, target) {
  const duration = target.frontierFinal ? 3.6 : target.isBoss ? 5 : 4.4;
  f.salvo = { id: target.id, at: state.time, until: state.time + duration };
  target.frontierPriority = true;
  target.frontierStacks = 1;
  target.frontierArmed = true;
  emit(state, 'telegraph', {
    kind: 'barrage', x: target.x, y: target.y,
    targetX: target.x, targetY: ARENA.fenceY, duration, radius: 32,
  });
}

function updateSalvo(state, f, target, overdrive, addProjectile) {
  if (f.salvo) {
    if (target && !overdrive && state.time < f.salvo.until) {
      const ratio = (state.time - f.salvo.at) / (f.salvo.until - f.salvo.at);
      target.frontierStacks = clamp(Math.ceil(ratio * 12), 1, 12);
      return;
    }
    if (target) {
      target.frontierPriority = false;
      target.frontierStacks = 0;
    }
    if (!target || overdrive) {
      f.interrupts++;
      if (target) {
        stopSpotter(f, target);
        target.frontierExposedUntil = state.time + 3;
      }
      notice(state, f, 'cancel');
    } else {
      f.volleys++;
      target.frontierFired = true;
      notice(state, f, 'shell');
      launchBarrage(state, addProjectile, target, target.isBoss ? 6 : 4, target.isBoss ? 0.42 : 0.26);
    }
    f.salvo = null;
    f.nextSalvoAt = state.time + 1.5;
  } else if (target && state.time >= f.nextSalvoAt) {
    startSalvo(state, f, target);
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

  if (f.rule === 'tide') updateTide(state, f, overdrive);
  if (f.rule === 'molten') updateHeat(state, f, dt, overdrive, applyWallDamage);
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
    if (e.frontierRule !== f.rule) continue;
    if (f.rule === 'convoy' && e.frontierStacks > 0 && (f.platedX == null || e.isBoss)) f.platedX = e.x;
    if (f.rule === 'tide') e.frontierStacks = state.time < f.tideUntil ? 1 : 0;
    if (f.rule === 'molten') e.frontierStacks = Math.floor(f.heat * 0.12);
    if (f.rule === 'siege') {
      if (f.salvo) {
        if (f.salvo.id === e.id) target = e;
      } else if (!e.burrowed && e.y >= 24 && (e.isBoss || (!target && !e.frontierArmed))) {
        target = e;
      }
    }
  }
  if (f.rule === 'siege') updateSalvo(state, f, target, overdrive, addProjectile);
}

const NOTICES = {
  break: ['护甲破裂', 'Armor broken', '趁现在集火', 'Concentrate fire'],
  cancel: ['已中断', 'Interrupted', '抢攻反击', 'Counterattack now'],
  vent: ['排热成功', 'Vented', '炉温 −50', 'Heat −50'],
  blast: ['炉心喷发', 'Heat blast', '冰电直击可降温', 'Ice or electric hits cool'],
  shell: ['炮弹来袭', 'Salvo fired', '下次超载可打断', 'Overdrive cancels salvos'],
};

const inRange = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
const timestamp = (n) => inRange(n, 0, 1e8 + 60);

/** Older saves and unstarted Frontier runs do not carry a directive. */
export function validateFrontierState(f, stage) {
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
  if (f.salvo !== null) {
    const salvo = f.salvo;
    if (f.rule !== 'siege' || !salvo || typeof salvo !== 'object') return false;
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
  const cue = (label, hint, ratio, tone = 'info') => ({ label, hint, ratio: clamp(ratio, 0, 1), tone });
  const remaining = until => Math.max(0, until - state.time).toFixed(1) + 's';
  if (f.rule === 'tide' && f.tideAt > 0) {
    return cue((zh ? '涨潮 ' : 'High tide ') + remaining(f.tideAt), zh ? '超载可截流' : 'Overdrive to cancel', (f.tideAt - state.time) / TIDE_WARNING, 'danger');
  }
  if (f.rule === 'tide' && f.tideUntil > state.time) {
    return cue(zh ? '潮汐突进' : 'Storm surge', zh ? '减速拦截地面敌人' : 'Slow ground units', (f.tideUntil - state.time) / TIDE_DURATION, 'danger');
  }
  if (f.rule === 'siege' && f.salvo) {
    const s = f.salvo;
    return cue((zh ? '炮击 ' : 'Salvo ') + remaining(s.until), zh ? '击杀标记目标或超载' : 'Kill spotter or Overdrive', (s.until - state.time) / (s.until - s.at), 'danger');
  }
  if (f.noticeUntil > state.time && Object.hasOwn(NOTICES, f.notice)) {
    const texts = NOTICES[f.notice];
    return cue(texts[zh ? 0 : 1], texts[zh ? 2 : 3], 1, ['blast', 'shell'].includes(f.notice) ? 'danger' : 'success');
  }
  if (f.rule === 'molten') {
    return cue((zh ? '炉温 ' : 'Heat ') + Math.floor(f.heat) + '%', zh ? '冰电直击或超载降温' : 'Ice, electric or Overdrive', f.heat / 100, f.heat >= 70 ? 'danger' : 'info');
  }
  if (f.rule === 'convoy' || f.rule === 'relay') {
    const leader = state.enemies.find(e => living(e) && e.frontierRule === f.rule && e.frontierStacks > 0);
    if (leader) {
      const max = f.rule === 'relay' ? 4 : leader.isBoss ? 12 : 8;
      return cue(rule.name[zh ? 'zh' : 'en'] + ' ×' + leader.frontierStacks, rule.hint[zh ? 'zh' : 'en'], leader.frontierStacks / max);
    }
  }
  if (state.time - f.startedAt < 2.4 && f.wave % 5 === 1) {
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
    description: n => ({ zh: '涨潮预警时超载截流 ' + n + ' 次并通关', en: 'Cancel ' + n + ' tides with Overdrive and win' }),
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
    description: n => ({ zh: '每五波一段，完成 ' + n + ' 段应对并通关', en: 'Counter ' + n + ' five-wave sectors and win' }),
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
    id, name: { zh: obj.zh, en: obj.en }, goal: obj.description(target), count, target,
    achieved: run?.phase === 'victory' && count >= target,
  };
}
