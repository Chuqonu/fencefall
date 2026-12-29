/** World coordinates shared by the siege director, save checks and both renderers. */
export const TRACKS = Object.freeze([180, 330]);
export const BEAM_RADIUS = 46;

export function isCoreRelayWave(stage, wave) {
  return stage === 300 && (wave === 16 || wave === 18);
}

export function railArmsOnEntry(stage, wave, boss, trial) {
  return stage === 290 && (boss || trial)
    || stage >= 284 && stage <= 290 && wave % 5 === 3;
}

/** One shared world-space contract for mouse/keyboard aim and both renderers. */
export const ENDLESS_LANE_WIDTH = 120;
export const ENDLESS_HOLD_SECONDS = .8;

export function readEndlessLane(state) {
  const signal = state?.endless && state.systems?.waves?.endlessSignal;
  if (!signal || signal.result || signal.wave !== state.wave.current) return null;
  const lane = signal.step ? signal.second : signal.first;
  return {
    x: (lane + .5) * ENDLESS_LANE_WIDTH,
    halfWidth: ENDLESS_LANE_WIDTH / 2,
    progress: Math.min(1, Math.max(0, signal.held / ENDLESS_HOLD_SECONDS)),
    step: signal.step + 1,
    count: signal.second === null ? 1 : 2,
    remaining: Math.max(0, signal.duration - signal.elapsed),
  };
}
