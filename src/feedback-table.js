/**
 * Fencefall v9 — Single Data-Driven Event -> Feedback Table.
 *
 * Shared by BOTH WebGL 2 PBR and Classic Canvas 2D renderers + DOM HUD so
 * hit feel, camera choreography, banners, slow-mo, and haptics stay in 100% parity.
 */

function freezeEntry(entry) {
  const out = {...entry};
  if (Array.isArray(out.slowmo)) out.slowmo = Object.freeze([...out.slowmo]);
  if (Array.isArray(out.haptic)) out.haptic = Object.freeze([...out.haptic]);
  return Object.freeze(out);
}

export const FEEDBACK_TABLE = Object.freeze({
  hit: freezeEntry({flash: 1, knockbackPx: 2.5, squash: 0.14}),
  crit: freezeEntry({flash: 1, knockbackPx: 3.8, squash: 0.22, shake: 0.08, haptic: 8}),
  point_blank: freezeEntry({flash: 1, knockbackPx: 4.5, squash: 0.25, shake: 0.14, haptic: 12}),
  kill: freezeEntry({xpOrb: true, shake: 0.05}),
  boss_kill: freezeEntry({
    hitstop: 300,
    shake: 0.65,
    slowmo: [0.25, 950],
    banner: 'bossDown',
    sfx: 'boom',
    haptic: [20, 40, 60],
    zoom: 0.06,
  }),
  boss_warning: freezeEntry({
    introMs: 1500,
    zoom: 0.07,
    shake: 0.22,
    banner: 'bossIncoming',
    sfx: 'alarm',
    haptic: [30, 50, 30],
  }),
  boss_enrage: freezeEntry({
    shake: 0.32,
    banner: 'bossEnraged',
    haptic: [20, 30, 40],
  }),
  wave_start: freezeEntry({segmentPulse: true}),
  wave_clear: freezeEntry({banner: 'waveCleared', shake: 0.10}),
  wave_surge: freezeEntry({
    banner: 'hordeSurge',
    edgePulse: '#ff3366',
    shake: 0.20,
    haptic: [15, 25, 15],
  }),
  fence_hit: freezeEntry({ghostDelayMs: 300, shake: 0.24, haptic: 30}),
  fence_low: freezeEntry({edgeVignette: '#ff2244', heartbeat: true, haptic: 30}),
  level_up: freezeEntry({
    flash: 'xp',
    banner: 'levelUp',
    slowmo: [0.1, 240],
    sfx: 'levelup',
    haptic: 15,
  }),
  draft_pick: freezeEntry({
    flyDurationMs: 350,
    recoverMs: 300,
    slotPop: true,
    haptic: 10,
  }),
  overdrive_ready: freezeEntry({heroGlow: true, btnFlash: true, haptic: [12, 20, 18]}),
  overdrive_activate: freezeEntry({
    slowmo: [0.35, 300],
    zoom: 0.05,
    shake: 0.28,
    gradeShift: true,
    haptic: [20, 30, 45],
  }),
  victory: freezeEntry({
    hitstop: 300,
    slowmo: [0.25, 1000],
    banner: 'victoryBanner',
    haptic: [20, 40, 20, 60],
  }),
  defeat: freezeEntry({
    hitstop: 300,
    slowmo: [0.25, 900],
    banner: 'defeatBanner',
    haptic: [50, 40, 80],
  }),
});

const REDUCED_FEEDBACK_TABLE = Object.freeze(
  Object.fromEntries(
    Object.entries(FEEDBACK_TABLE).map(([eventType, entry]) => {
      const reduced = {...entry};
      if (Object.hasOwn(reduced, 'shake')) reduced.shake = 0;
      if (Object.hasOwn(reduced, 'slowmo')) reduced.slowmo = null;
      if (Object.hasOwn(reduced, 'zoom')) reduced.zoom = 0;
      if (Object.hasOwn(reduced, 'haptic')) reduced.haptic = 0;
      return [eventType, Object.freeze(reduced)];
    }),
  ),
);

/**
 * Returns the frozen feedback descriptor for `eventType`, or `null` if unknown.
 * When `reduced === true`, `shake`, `slowmo`, `zoom`, and `haptic` are zeroed out.
 */
export function getFeedback(eventType, reduced = false) {
  if (typeof eventType !== 'string' || !Object.hasOwn(FEEDBACK_TABLE, eventType)) {
    return null;
  }
  return reduced === true ? REDUCED_FEEDBACK_TABLE[eventType] : FEEDBACK_TABLE[eventType];
}
