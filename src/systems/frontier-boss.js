/**
 * Chapter finales react to different events: position in the harbor,
 * damage-type order at the prism, or a hot valve on the furnace. Only
 * the score for the current boss is retained. The normal waves, elite
 * rewards, HP budgets and campaign RNG are not changed.
 */
import { DAMAGE_TYPES, WAVES_PER_STAGE } from '../shared.js';

const PILOT_LINE = 42;
const VALVE_LINE = 30;
const SIGNAL_TIME = 3.8;
const PRISM_WINDOW = 1.6;
const CORE_OPEN = 4;
const HIT_GAP = .16;
const SPECS = {
  220: { kind: 'siren', target: 3 },
  230: { kind: 'prism', target: 3 },
  250: { kind: 'valve', target: 4 },
};

function start(state, f, e, kind) {
  f.bossAction = {
    kind, id: e.id, started: state.time, next: 0, count: 0, result: 'active',
  };
  return f.bossAction;
}

export function openBossAction(f, kind) {
  const action = f.bossAction;
  return action?.result === 'active' && action.kind === kind ? action : null;
}

export function finishBossAction(state, action, success) {
  action.result = success ? 'countered' : 'missed';
  action.ended = state.time;
}

export function checkBossEntry(state, f, e) {
  const justInterrupted = f.notice === 'cancel' && f.noticeUntil > state.time;
  if (!f.bossAction && !f.tideAt && !justInterrupted) {
    if (state.stageNumber === 220 && e.y >= PILOT_LINE && state.time >= f.tideUntil) {
      start(state, f, e, 'siren');
      f.tideAt = state.time + SIGNAL_TIME;
    }
    if (state.stageNumber === 250 && e.y >= 0 && (f.heat >= 50 || e.y >= VALVE_LINE)) {
      start(state, f, e, 'valve');
    }
  }
  const action = f.bossAction;
  if (!action) return;
  if (action.kind === 'prism') {
    if (action.result === 'active' && state.time >= action.started + PRISM_WINDOW) finishBossAction(state, action, false);
  } else {
    e.frontierPriority = action.result === 'active';
  }
}

// A third distinct direct damage type during the first prism break
// temporarily lifts elemental mitigation. An already-unresisted hit gets
// no second reduction in resistance.
export function startPrism(state, f, e, a, b) {
  if (state.stageNumber !== 230 || !e.isBoss || f.bossAction) return;
  const action = start(state, f, e, 'prism');
  action.count = 2;
  action.pair = [a, b];
}

export function bossHit(state, f, e, amount, type, skillId, resistance) {
  const action = f.bossAction;
  if (!action || action.id !== e.id) return amount;
  if (action.kind === 'prism') {
    if (action.result === 'active' && state.time < action.started + PRISM_WINDOW
        && !action.pair.includes(type)) {
      action.count = 3;
      finishBossAction(state, action, true);
      action.openUntil = state.time + CORE_OPEN;
      e.frontierExposedUntil = action.openUntil;
    }
    if (action.openUntil > state.time && type !== 'physical' && resistance > 0 && resistance < .75) {
      return amount * Math.min(3, .75 / resistance);
    }
  } else if (action.result === 'active' && state.time >= action.next) {
    const qualifies = action.kind === 'siren'
      ? type === 'electric' || (skillId === 'gun' && state.manualAim?.active)
      : type === 'electric' || type === 'ice';
    if (qualifies) {
      const cap = action.kind === 'siren' ? 3 : 4;
      action.count = Math.min(cap, action.count + 1);
      action.next = state.time + HIT_GAP;
    }
  }
  return amount;
}

export function getBossCue(state, f, lang) {
  const a = f.bossAction;
  if (!a) return null;
  const zh = lang === 'zh';
  if (a.kind === 'prism' && a.openUntil > state.time) {
    return {
      label: zh ? '三系破镜' : 'Prism inverted',
      hint: zh ? '趁护甲削弱集火' : 'Elemental armor down',
      ratio: (a.openUntil - state.time) / CORE_OPEN, tone: 'success',
    };
  }
  if (a.result === 'countered' && a.kind !== 'prism' && a.ended + 1.2 > state.time) {
    const pilot = a.kind === 'siren';
    return {
      label: pilot ? (zh ? '号角中断' : 'Siren stopped') : (zh ? '热阀关闭' : 'Valve closed'),
      hint: pilot ? (zh ? '拦下追加涨潮' : 'Second tide blocked')
        : (zh ? '炉温恢复正常增速' : 'Normal heat rise'),
      ratio: 1, tone: 'success',
    };
  }
  if (a.result !== 'active') return null;
  if (a.kind === 'siren') {
    const seconds = Math.max(0, f.tideAt - state.time);
    return {
      label: (zh ? '引潮号角 ' : 'Siren ') + seconds.toFixed(1) + 's',
      hint: (zh ? '电击或手瞄 ' : 'Shock or aim ') + a.count + '/3',
      ratio: seconds / SIGNAL_TIME, tone: 'danger',
    };
  }
  if (a.kind === 'prism') {
    return {
      label: zh ? '棱镜 2/3' : 'Prism 2/3',
      hint: zh ? '再补异系击穿护甲' : 'Add one more type',
      ratio: Math.max(0, (a.started + PRISM_WINDOW - state.time) / PRISM_WINDOW),
      tone: 'success',
    };
  }
  if (f.tideAt || f.tideUntil > state.time) return null;
  return {
    label: (zh ? '炉温 ' : 'Heat ') + Math.floor(f.heat) + '%',
    hint: (zh ? '冰电关阀 ' : 'Ice or shock ') + a.count + '/4',
    ratio: f.heat / 100, tone: 'danger',
  };
}

export function validBossAction(f, stage, state) {
  const a = f.bossAction;
  if (a === undefined) return true;
  const spec = SPECS[stage];
  if (!a || typeof a !== 'object' || !spec || a.kind !== spec.kind || f.wave !== WAVES_PER_STAGE) return false;
  if (typeof a.id !== 'string' || !/^e[0-9]{1,16}$/.test(a.id)) return false;
  if (!Number.isInteger(a.count) || a.count < 0 || a.count > spec.target) return false;
  if (!['active', 'countered', 'missed'].includes(a.result)) return false;
  if (!Number.isFinite(a.started) || a.started < f.startedAt || a.started > (state?.time ?? 1e8)) return false;
  if (a.result === 'active' && a.ended !== undefined) return false;
  if (a.result !== 'active' && (!Number.isFinite(a.ended) || a.ended < a.started || a.ended > (state?.time ?? 1e8))) return false;
  if (!Number.isFinite(a.next) || a.next < 0 || a.next > (state?.time ?? 1e8) + HIT_GAP + 1e-6) return false;
  if (a.kind === 'siren' && a.result === 'active'
      && Math.abs(f.tideAt - a.started - SIGNAL_TIME) > 1e-6) return false;
  if (a.kind === 'prism') {
    if (!Array.isArray(a.pair) || a.pair.length !== 2 || a.pair[0] === a.pair[1]
        || !a.pair.every(v => DAMAGE_TYPES.includes(v))) return false;
    if (a.result === 'countered') {
      return a.count === 3 && a.ended < a.started + PRISM_WINDOW
        && Number.isFinite(a.openUntil) && a.openUntil === a.ended + CORE_OPEN;
    }
    return a.count === 2 && a.openUntil === undefined;
  }
  return a.pair === undefined && a.openUntil === undefined;
}

