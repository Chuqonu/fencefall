/**
 * The original first 40 Endless waves retain their roster and timing.
 * Thereafter a rotating flank replaces one in five existing slots. The
 * warning is a separate off-field gun, never an unkillable enemy or aura.
 */
import { ARENA, clamp, emit } from '../shared.js';
import { ENDLESS_HOLD_SECONDS, ENDLESS_LANE_WIDTH, readEndlessLane } from '../data/frontier-signals.js';
import { launchBarrage } from './frontier-barrage.js';

const FIRST_FLANK = 61;
const CYCLE = [
  { pair: ['hyena', 'lizard'], mod: 'vanguard_aura',
    text: ['奔袭侧翼', 'Fast flank', '减速拦截两翼', 'Slow the flankers'] },
  { pair: ['crow', 'wasp'], mod: 'frenzied',
    text: ['空中掠袭', 'Air raid', '主炮和电击对空', 'Use gunfire or volts'] },
  { pair: ['shield', 'armored'], mod: 'volatile',
    text: ['铁盾护卫', 'Shield guard', '连击破盾，范围清队', 'Burst through shields'] },
  { pair: ['antenna', 'tennis'], mod: 'vanguard_aura',
    text: ['远射齐发', 'Ranged flank', '点杀后排投手', 'Aim past the front'] },
];
const LANES = [['左侧', 'left'], ['中路', 'center'], ['右侧', 'right']];

export function endlessFlank(wave) {
  return wave < FIRST_FLANK ? null : CYCLE[Math.floor((wave - FIRST_FLANK) / 5) % CYCLE.length];
}

// The first three warnings are single. Subsequent pairs leave more time,
// and a partial interception removes its own salvo even on timeout.
function targetForWave(wave) {
  if (wave < 65 || (wave <= 100 ? wave % 5 !== 0 : (wave - 100) % 3 !== 0)) return null;
  const n = wave <= 100 ? (wave - 65) / 5 : 7 + (wave - 100) / 3;
  const first = [0, 2, 1, 0, 1, 2][n % 6];
  const second = n >= 3 && n % 2 === 1 ? (first === 1 ? 0 : 2 - first) : null;
  return { first, second, duration: second === null ? 6.4 : 8.4 };
}

function warn(state, lane) {
  const x = (lane + .5) * ENDLESS_LANE_WIDTH;
  emit(state, 'telegraph', {
    kind: 'barrage', x, y: 24, targetX: x, targetY: ARENA.fenceY,
    duration: 1.35, radius: ENDLESS_LANE_WIDTH / 2,
  });
}

export function beginEndlessSignal(state, sys, wave) {
  const target = targetForWave(wave);
  if (!target) {
    delete sys.endlessSignal;
    return;
  }
  sys.endlessSignal = {
    ...target, wave, step: 0, elapsed: 0, held: 0, uses: state.overdrive?.uses ?? 0, result: null,
  };
  warn(state, target.first);
}

export function updateEndlessSignal(state, dt, addProjectile) {
  const s = state.systems?.waves?.endlessSignal;
  if (!s || s.result || s.wave !== state.wave.current
      || (state.eliteRoulette && !state.eliteRoulette.resolved)) return;
  const lane = s.step ? s.second : s.first;
  const aim = state.manualAim;
  const count = s.second === null ? 1 : 2;
  if ((state.overdrive?.uses ?? 0) > s.uses) {
    s.result = 'overdrive';
  } else if (aim?.active === true && Number.isFinite(aim.x) && aim.x >= 0 && aim.x <= ARENA.width
      && clamp(Math.floor(aim.x / ENDLESS_LANE_WIDTH), 0, 2) === lane) {
    s.held = Math.min(ENDLESS_HOLD_SECONDS, s.held + dt);
    if (s.held + 1e-7 >= ENDLESS_HOLD_SECONDS) {
      if (s.step + 1 === count) s.result = 'held';
      else {
        s.step++;
        s.held = 0;
        warn(state, s.second);
      }
    }
  }
  // Count only real combat ticks. Drafts, pauses and restored snapshots
  // cannot age the fuse or erase time already spent aiming at that side.
  s.elapsed = Math.min(s.duration, s.elapsed + dt);
  if (!s.result && s.elapsed + 1e-7 >= s.duration) {
    s.result = 'fired';
    for (let i = s.step; i < count; ++i) {
      const x = ((i ? s.second : s.first) + .5) * ENDLESS_LANE_WIDTH;
      launchBarrage(state, addProjectile, { x, y: 24 }, count === 1 ? 6 : 4, count === 1 ? .42 : .24);
    }
  }
  if (s.result) s.ended = state.time;
}

export function endlessCue(state, lang) {
  const wave = state.wave?.current;
  if (!(wave >= FIRST_FLANK)) return null;
  const zh = lang === 'zh';
  const lane = readEndlessLane(state);
  if (lane) {
    const name = LANES[Math.floor(lane.x / ENDLESS_LANE_WIDTH)][zh ? 0 : 1];
    const count = lane.count === 1 ? '' : ' ' + lane.step + '/' + lane.count;
    const aiming = Math.floor(100 * lane.progress) + '%';
    return {
      label: (zh ? '侧炮' : 'Salvo') + count + ' · ' + lane.remaining.toFixed(1) + 's',
      hint: lane.progress > 0
        ? (zh ? '按住' + name + ' ' + aiming : 'Hold ' + name + ' ' + aiming)
        : (zh ? '按住' + name + '或超载' : 'Hold ' + name + ' or Overdrive'),
      ratio: lane.progress, tone: 'danger',
    };
  }
  const signal = state.systems?.waves?.endlessSignal;
  if (signal?.result && signal.ended + 1.5 > state.time) {
    if (signal.result !== 'fired') return {
      label: zh ? '成功拦截' : 'Intercepted', hint: zh ? '继续清敌' : 'Clear the wave',
      ratio: 1, tone: 'success',
    };
    return {
      label: zh ? '侧炮来袭' : 'Incoming fire', hint: zh ? '护盾可抵消' : 'Shields can block hits',
      ratio: 1, tone: 'danger',
    };
  }
  if (state.wave.time >= 7) {
    const next = targetForWave(wave + 1);
    if (next) return {
      label: zh ? '下波远炮' : 'Next wave salvo',
      hint: zh ? '按住' + LANES[next.first][0] + '或留超载' : 'Hold ' + LANES[next.first][1] + ' or Overdrive',
      ratio: 1, tone: 'info',
    };
  }
  if ((wave - FIRST_FLANK) % 5 || state.wave.time > 3.5) return null;
  const copy = endlessFlank(wave).text;
  return { label: copy[zh ? 0 : 1], hint: copy[zh ? 2 : 3], ratio: 1, tone: 'info' };
}

export function validEndlessSignal(state) {
  const signal = state.systems?.waves?.endlessSignal;
  if (signal === undefined) return true;
  if (!state.endless || !signal || typeof signal !== 'object' || Array.isArray(signal)) return false;
  if (signal.wave !== state.wave?.current || !Number.isInteger(signal.wave)) return false;
  const target = targetForWave(signal.wave);
  if (!target || signal.first !== target.first || signal.second !== target.second || signal.duration !== target.duration) return false;
  if (signal.step !== 0 && !(signal.step === 1 && target.second !== null)) return false;
  if (!Number.isFinite(signal.elapsed) || signal.elapsed < 0 || signal.elapsed > target.duration) return false;
  if (!Number.isFinite(signal.held) || signal.held < 0 || signal.held > ENDLESS_HOLD_SECONDS) return false;
  if (!Number.isInteger(signal.uses) || signal.uses < 0 || signal.uses > (state.overdrive?.uses ?? 0)) return false;
  if (signal.held + signal.step * ENDLESS_HOLD_SECONDS > signal.elapsed + 1e-5) return false;
  if (signal.result === null) return signal.ended === undefined && signal.elapsed < target.duration && signal.held < ENDLESS_HOLD_SECONDS;
  if (!Number.isFinite(signal.ended) || signal.ended < 0 || signal.ended > state.time) return false;
  if (signal.result === 'overdrive') return signal.uses < (state.overdrive?.uses ?? 0);
  if (signal.result === 'held') return signal.held + 1e-5 >= ENDLESS_HOLD_SECONDS && signal.step === Number(target.second !== null);
  return signal.result === 'fired' && signal.elapsed + 1e-5 >= target.duration;
}
