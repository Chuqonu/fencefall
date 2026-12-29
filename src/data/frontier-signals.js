/** World coordinates shared by the siege director, save checks and both renderers. */
export const TRACKS = Object.freeze([180, 330]);
export const BEAM_RADIUS = 46;

export function railArmsOnEntry(stage, wave, boss, trial) {
  return stage === 290 && (boss || trial)
    || stage >= 284 && stage <= 290 && wave % 5 === 3;
}
