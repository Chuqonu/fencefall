/**
 * Fencefall v2 Cyberpunk 2077 × Vice-Noir Web Audio Engine (SFX + Adaptive Dark-Synthwave BGM).
 *
 * createAudio(options?) -> {
 *   unlock(),
 *   setEnabled(boolean),
 *   setMuted(boolean),
 *   setVolume(masterOrLevels),
 *   setSfxVolume(number),
 *   setBgmVolume(number),
 *   getVolumes(),
 *   setMusicMode('silent' | 'menu' | 'battle' | 'boss' | 'draft'),
 *   updateBgm(mode),
 *   getMusicMode(),
 *   playEvents(events, hint?),
 *   consumeEvents(events, hint?),
 *   playUiClick(),
 *   playUpgrade(),
 *   playGemSynth(),
 *   playRouletteTick(),
 *   playRouletteJackpot(rolls?),
 *   playReloadStart(),
 *   playReloadDone(),
 *   playOverdriveReady(),
 *   playOverdriveStart(),
 *   playComboMilestone(count?),
 *   playEvolution(desc?),
 *   playFireTornado(),
 *   playReaction(reaction?),
 *   playTelegraph(kind?),
 *   playCrateOpen(rarity?),
 *   playMissionClaim(),
 *   playEquip(),
 *   destroy()
 * }
 *
 * Pure Web Audio API procedural synthesis — zero external audio files or CDN requests.
 * - Sound starts muted (`enabled = false`, `musicMode = 'silent'`) until explicitly
 *   enabled and unlocked inside a user gesture (pointer or key).
 * - Strict AudioNode graph order for deterministic mastering & test telemetry:
 *     gains[0] = master, gains[1] = sfxBus, gains[2] = bgmBus
 *     filters[0] = sfxTone, filters[1] = bgmFilter
 * - Dual-tap neon canyon delay reverb + optional soft-clipping analog warmth drive,
 *   all routed strictly into `master` so muting silences dry & wet buses simultaneously.
 * - Adaptive Cyberpunk 2077 × Vice-Noir procedural BGM across:
 *     Menu   (98 BPM atmospheric Vice-Noir neon night pulse & sweeping Juno pads)
 *     Battle (122 BPM driving dark-synthwave rolling 16th bass, gated snare & neon lead)
 *     Boss   (136 BPM industrial D-Phrygian Reese bass, aggressive lead arps & power stabs)
 *     Draft  (warm low-pass underwater club-lounge focus bed)
 */
import { collectFeedback } from './render/effects.js';


// ============================================================================
// v11 SAFE HAPTICS GUARD (iOS 26.5+ hidden <input switch> .click() mitigation)
// ============================================================================
const HAPTIC_PATTERNS = Object.freeze({
  light: 8,
  tick: 6,
  medium: 16,
  heavy: [22, 18, 28],
  upgrade: [12, 16, 20],
  error: [18, 24, 18],
});

/**
 * Returns true when running on iOS/iPadOS 26.5+ where WebKit patches/blocks
 * programmatic `.click()` calls on hidden `<input type="checkbox" switch>` haptics.
 */
export function detectIosSwitchHapticBlocked(uaInput, navInput) {
  const nav = navInput ?? (typeof navigator !== 'undefined' ? navigator : null);
  const ua = String(uaInput ?? nav?.userAgent ?? '');
  if (!ua) return false;
  const isIosUa = /iPhone|iPad|iPod/i.test(ua);
  const isIpadDesktop = /Macintosh/i.test(ua) && Number(nav?.maxTouchPoints || 0) > 1;
  if (!isIosUa && !isIpadDesktop) return false;

  // Match `OS 26_5`, `OS 26_5_1`, or Safari `Version/26.5`
  const osMatch = ua.match(/(?:CPU(?: iPhone)? OS|iPad; CPU OS)\s+(\d+)[_.](\d+)/i);
  const verMatch = ua.match(/Version\/(\d+)\.(\d+)/i);
  const pick = osMatch || verMatch;
  if (!pick) return false;
  const major = Number(pick[1]);
  const minor = Number(pick[2]);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return false;
  return major > 26 || (major === 26 && minor >= 5);
}

function isHiddenElement(node) {
  if (!node) return true;
  if (node.hidden === true) return true;
  const st = node.style;
  if (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0')) return true;
  if (node.getAttribute?.('aria-hidden') === 'true' && st?.pointerEvents === 'none') return true;
  return false;
}

/**
 * Cross-platform haptic trigger with strict iOS 26.5+ protection:
 * 1. Respects reducedMotion & enabled=false.
 * 2. Prefers standard navigator.vibrate().
 * 3. NEVER fires programmatic `.click()` on hidden `<input switch>` on iOS 26.5+,
 *    or outside a trusted/active user gesture.
 * 4. Degrades cleanly to optional Web Audio tactile micro-tick or silent no-op.
 */
export function triggerSafeHaptic(kindOrPattern = 'light', opts = {}) {
  if (opts?.enabled === false || opts?.reducedMotion === true) {
    return { ok: false, method: 'disabled' };
  }
  const nav = opts?.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
  const ua = opts?.userAgent ?? nav?.userAgent ?? '';
  const pattern = typeof kindOrPattern === 'string'
    ? (HAPTIC_PATTERNS[kindOrPattern] ?? HAPTIC_PATTERNS.light)
    : kindOrPattern;

  // Path A: Standard Vibration API (Android / supported browsers)
  if (nav && typeof nav.vibrate === 'function') {
    try {
      const ok = Boolean(nav.vibrate(pattern));
      if (ok) return { ok: true, method: 'vibrate' };
    } catch { /* fall through safely */ }
  }

  // Path B: Legacy pre-26.5 iOS Safari <input type="checkbox" switch> fallback
  // Strictly blocked on iOS 26.5+ and when element is hidden or outside user gesture!
  const iosSwitchBlocked = detectIosSwitchHapticBlocked(ua, nav);
  const switchEl = opts?.switchElement || null;
  const hasGesture = opts?.isTrusted === true || Boolean(nav?.userActivation?.isActive);
  if (
    !iosSwitchBlocked
    && switchEl
    && hasGesture
    && typeof switchEl.click === 'function'
    && !isHiddenElement(switchEl)
  ) {
    try {
      switchEl.click();
      return { ok: true, method: 'ios-switch' };
    } catch { /* fall through to audio micro-tick or noop */ }
  }

  // Path C: Optional subtle Web Audio micro-tick fallback when audio is unlocked & enabled
  if (typeof opts?.audioFallback === 'function') {
    try {
      const played = opts.audioFallback();
      if (played) return { ok: true, method: 'audio-fallback', iosSwitchBlocked };
    } catch { /* ignore */ }
  }

  return { ok: false, method: iosSwitchBlocked ? 'ios-26.5-guarded' : 'noop', iosSwitchBlocked };
}

const MASTER = 1;
const MAX_SFX_VOICES = 24;
const MAX_BGM_VOICES = 56;
const SHOT_BED = 1;
const SHOT_REPEAT_WINDOW = 1.35;
const SHOT_REPEAT_STEPS = Object.freeze([1, 0.7, 0.54]);
const REDUCED_GAIN = 0.52;
const REDUCED_TIME = 0.58;
const REDUCED_FLOOR = 0.016;
const MOTION_CAP = 2;

const BGM_MODES = new Set(['silent', 'menu', 'battle', 'boss', 'draft']);
const BGM_LOOKAHEAD_SEC = 0.22;
const BGM_TICK_MS = 65;

const AUDIO_LIMITS = Object.freeze({
  shot: 3,
  hit: 4,
  popup: 3,
  skill_cast: 3,
  kill: 3,
  elite_drop: 2,
  fence_hit: 2,
  wall_skill: 2,
  wave_start: 1,
  upgrade_tower: 2,
  draft: 1,
  victory: 1,
  defeat: 1,
  ui: 2,
  status: 2,
  boss: 1,
  fence_surge: 1,
  corpse_explode: 2,
  wave_horde: 1,
  draft_reroll: 1,
  targeting_change: 1,
  napalm_blast: 1,
  armored_car: 1,
  cryo_barrage: 1,
  orbital_beam: 1,
  em_strike: 2,
  wall_immune: 2,
  bullet_split: 2,
  cryo_shatter: 2,
});

// Wave-1 hype, tactile reload, overdrive, elemental reaction & meta dopamine cues
// Extracted directly from raw events so audio stays 100% lossless regardless of VFX feedback filters.
const HYPE_LIMITS = Object.freeze({
  reload_start: 1,
  reload_done: 1,
  overdrive_ready: 1,
  overdrive_start: 1,
  evolution: 1,
  fire_tornado: 1,
  combo_milestone: 1,
  reaction: 2,
  telegraph: 1,
  mission_claim: 1,
  crate_open: 1,
  equip: 1,
});

const HYPE_ALIAS = Object.freeze({
  reload_start: 'reload_start',
  gun_reload_start: 'reload_start',
  reload: 'reload_start',
  reload_done: 'reload_done',
  gun_reload_done: 'reload_done',
  reload_complete: 'reload_done',
  overdrive_ready: 'overdrive_ready',
  fever_ready: 'overdrive_ready',
  overdrive_start: 'overdrive_start',
  overdrive: 'overdrive_start',
  fever_start: 'overdrive_start',
  evolution: 'evolution',
  skill_evolution: 'evolution',
  awakening: 'evolution',
  combo_unlock: 'evolution',
  fire_tornado: 'fire_tornado',
  fire_vortex: 'fire_tornado',
  combo_milestone: 'combo_milestone',
  kill_streak: 'combo_milestone',
  multikill: 'combo_milestone',
  reaction: 'reaction',
  element_reaction: 'reaction',
  elemental_reaction: 'reaction',
  telegraph: 'telegraph',
  boss_telegraph: 'telegraph',
  attack_telegraph: 'telegraph',
  mission_claim: 'mission_claim',
  bounty_claim: 'mission_claim',
  op_claim: 'mission_claim',
  crate_open: 'crate_open',
  supply_crate: 'crate_open',
  chest_open: 'crate_open',
  open_supply_crate: 'crate_open',
  equip: 'equip',
  equip_gear: 'equip',
  auto_equip: 'equip',
  socket_gem: 'equip',
});

const PROMOTED_UI_CUES = new Set(['mission_claim', 'crate_open', 'equip']);

const RARITY_RANK = Object.freeze({
  common: 0,
  fine: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
  mythic: 5,
  supreme: 6,
});

const GAPS = Object.freeze({
  shot: 0.048,
  hit: 0.032,
  popup: 0.045,
  skill_cast: 0.08,
  kill: 0.055,
  elite_drop: 0.25,
  fence_hit: 0.075,
  wall_skill: 0.14,
  wave_start: 0.4,
  upgrade_tower: 0.16,
  draft: 0.2,
  victory: 0.35,
  defeat: 0.35,
  ui: 0.025,
  status: 0.08,
  boss: 0.25,
  fence_surge: 0.35,
  corpse_explode: 0.09,
  wave_horde: 0.6,
  draft_reroll: 0.12,
  targeting_change: 0.05,
  napalm_blast: 0.22,
  armored_car: 0.3,
  cryo_barrage: 0.22,
  orbital_beam: 0.28,
  em_strike: 0.18,
  wall_immune: 0.12,
  bullet_split: 0.06,
  cryo_shatter: 0.08,
  reload_start: 0.16,
  reload_done: 0.16,
  overdrive_ready: 0.45,
  overdrive_start: 0.45,
  evolution: 0.28,
  fire_tornado: 0.3,
  combo_milestone: 0.2,
  reaction: 0.085,
  telegraph: 0.22,
  mission_claim: 0.14,
  crate_open: 0.22,
  equip: 0.07,
});

const PRIORITY = Object.freeze({
  victory: 0,
  defeat: 1,
  overdrive_start: 1,
  evolution: 2,
  fire_tornado: 2,
  overdrive_ready: 2,
  crate_open: 2,
  elite_drop: 2,
  fence_surge: 2,
  orbital_beam: 2,
  combo_milestone: 3,
  reaction: 3,
  mission_claim: 3,
  skill_cast: 3,
  wall_skill: 3,
  napalm_blast: 3,
  armored_car: 3,
  upgrade_tower: 3,
  reload_done: 4,
  telegraph: 4,
  equip: 4,
  draft: 4,
  cryo_barrage: 4,
  em_strike: 4,
  wall_immune: 5,
  boss: 5,
  wave_start: 5,
  wave_horde: 5,
  popup: 5,
  reload_start: 6,
  fence_hit: 6,
  corpse_explode: 7,
  cryo_shatter: 7,
  kill: 7,
  draft_reroll: 7,
  hit: 8,
  bullet_split: 9,
  shot: 9,
  targeting_change: 9,
  ui: 10,
  status: 11,
});

const PITCH = Object.freeze({
  physical: 330,
  bolt: 620,
  fire: 175,
  ice: 880,
  frost: 880,
  electric: 1175,
  lightning: 1175,
  wind: 540,
  energy: 740,
  poison: 215,
  support: 587,
  hero: 330,
  brittle: 340,
  neutral: 392,
});

// Musical note table (Hz, A4 = 440) covering D-minor / D-Phrygian dark-synthwave palette
const N = Object.freeze({
  D1: 36.71, Eb1: 38.89, F1: 43.65, G1: 49.00, A1: 55.00, Bb1: 58.27, C2: 65.41, Cs2: 69.30,
  D2: 73.42, Eb2: 77.78, E2: 82.41, F2: 87.31, G2: 98.00, A2: 110.00, Bb2: 116.54, C3: 130.81, Cs3: 138.59,
  D3: 146.83, Eb3: 155.56, E3: 164.81, F3: 174.61, G3: 196.00, A3: 220.00, Bb3: 233.08, C4: 261.63, Cs4: 277.18,
  D4: 293.66, Eb4: 311.13, E4: 329.63, F4: 349.23, Fs4: 369.99, G4: 392.00, A4: 440.00, Bb4: 466.16, C5: 523.25, Cs5: 554.37,
  D5: 587.33, Eb5: 622.25, E5: 659.25, F5: 698.46, Fs5: 739.99, G5: 783.99, A5: 880.00, Bb5: 932.33, B5: 987.77, C6: 1046.50, Cs6: 1108.73,
  D6: 1174.66, Eb6: 1244.51, E6: 1318.51, F6: 1396.91, Fs6: 1479.98, G6: 1567.98, A6: 1760.00, Bb6: 1864.66, C7: 2093.00, D7: 2349.32,
});

// Cycling neon pentatonic XP sparkle cascade (harmonizes cleanly with D-minor soundtrack)
const KILL_SPARKLE = Object.freeze([N.D5, N.F5, N.G5, N.A5, N.C6, N.D6, N.C6, N.A5]);

// ---------------------------------------------------------------------------
// 8-Bar Adaptive Cyberpunk 2077 × Vice-Noir Musical Scores (128 16th steps)
// Progression: Dm | Bbmaj7 | C | A | Dm | Fmaj7 | Gm | A7
// ---------------------------------------------------------------------------

// Wide open-voiced Vice-Noir analog pad chords (spacious synthwave voicings)
const BAR_CHORDS = Object.freeze([
  [N.D3, N.A3, N.F4],       // Bar 0: Dm
  [N.Bb2, N.F3, N.D4],      // Bar 1: Bb
  [N.C3, N.G3, N.E4],       // Bar 2: C
  [N.A2, N.E3, N.Cs4],      // Bar 3: A
  [N.D3, N.A3, N.F4],       // Bar 4: Dm
  [N.F3, N.C4, N.A4],       // Bar 5: F
  [N.G3, N.D4, N.Bb4],      // Bar 6: Gm
  [N.A2, N.E3, N.Cs4],      // Bar 7: A7
]);

// Atmospheric Vice-Noir midnight bassline for Lobby (98 BPM neon night pulse)
const MENU_BASS = Object.freeze([
  // Bar 0: Dm
  N.D2, 0, 0, N.D2, 0, 0, N.A2, 0, N.D2, 0, 0, N.F2, 0, 0, N.C3, 0,
  // Bar 1: Bb
  N.Bb1, 0, 0, N.Bb2, 0, 0, N.F2, 0, N.Bb1, 0, 0, N.D2, 0, 0, N.F2, 0,
  // Bar 2: C
  N.C2, 0, 0, N.C3, 0, 0, N.G2, 0, N.C2, 0, 0, N.E2, 0, 0, N.G2, 0,
  // Bar 3: A
  N.A1, 0, 0, N.A2, 0, 0, N.E2, 0, N.A1, 0, 0, N.Cs2, 0, 0, N.E2, 0,
  // Bar 4: Dm
  N.D2, 0, 0, N.D3, 0, 0, N.A2, 0, N.D2, 0, 0, N.F2, 0, 0, N.A2, 0,
  // Bar 5: F
  N.F1, 0, 0, N.F2, 0, 0, N.C2, 0, N.F1, 0, 0, N.A1, 0, 0, N.C2, 0,
  // Bar 6: Gm
  N.G1, 0, 0, N.G2, 0, 0, N.D2, 0, N.G1, 0, 0, N.Bb1, 0, 0, N.D2, 0,
  // Bar 7: A7 turnaround
  N.A1, 0, 0, N.A2, 0, 0, N.E2, 0, N.A1, 0, N.G1, 0, N.F1, 0, N.E2, 0,
]);

// Hypnotic nocturnal neon arpeggio for Lobby (128 steps)
const MENU_ARP = Object.freeze([
  // Bar 0: Dm9 shimmer
  N.D4, 0, N.A4, 0, N.F5, 0, N.A4, 0, N.E5, 0, N.A4, 0, N.F5, 0, N.D5, 0,
  // Bar 1: Bbmaj7
  N.Bb3, 0, N.F4, 0, N.D5, 0, N.F4, 0, N.A4, 0, N.F4, 0, N.D5, 0, N.C5, 0,
  // Bar 2: Cadd9
  N.C4, 0, N.G4, 0, N.E5, 0, N.G4, 0, N.D5, 0, N.G4, 0, N.E5, 0, N.C5, 0,
  // Bar 3: A7sus -> A
  N.A3, 0, N.E4, 0, N.Cs5, 0, N.E4, 0, N.D5, 0, N.Cs5, 0, N.A4, 0, N.E4, 0,
  // Bar 4: Dm9
  N.D4, 0, N.A4, 0, N.F5, 0, N.E5, 0, N.D5, 0, N.A4, 0, N.F5, 0, N.A5, 0,
  // Bar 5: Fmaj7
  N.F4, 0, N.C5, 0, N.A5, 0, N.G5, 0, N.F5, 0, N.C5, 0, N.E5, 0, N.C5, 0,
  // Bar 6: Gm9
  N.G4, 0, N.D5, 0, N.Bb5, 0, N.A5, 0, N.G5, 0, N.D5, 0, N.F5, 0, N.D5, 0,
  // Bar 7: A7
  N.A4, 0, N.E5, 0, N.G5, 0, N.F5, 0, N.E5, 0, N.Cs5, 0, N.E5, 0, N.A4, 0,
]);

// Moody Vice-Noir midnight neon lead phrases for Lobby (128 steps; [freq, durSteps, vel])
const MENU_MELODY = Object.freeze([
  // Bar 0 (Dm)
  [N.A5, 4, 0.72], 0, 0, 0, 0, 0, [N.F5, 2, 0.68], 0,
  [N.E5, 3, 0.7], 0, 0, 0, [N.D5, 4, 0.66], 0, 0, 0,
  // Bar 1 (Bb)
  0, 0, [N.D5, 2, 0.68], 0, [N.F5, 4, 0.74], 0, 0, 0,
  0, 0, [N.A5, 3, 0.72], 0, 0, [N.G5, 3, 0.65], 0, 0,
  // Bar 2 (C)
  [N.E5, 4, 0.74], 0, 0, 0, 0, 0, [N.G5, 2, 0.72], 0,
  [N.C6, 4, 0.78], 0, 0, 0, [N.G5, 3, 0.68], 0, 0, 0,
  // Bar 3 (A)
  [N.A5, 4, 0.74], 0, 0, 0, [N.G5, 2, 0.66], 0, [N.E5, 4, 0.7], 0,
  0, 0, [N.Cs5, 4, 0.68], 0, 0, 0, 0, 0,
  // Bar 4 (Dm)
  [N.D6, 4, 0.78], 0, 0, 0, [N.C6, 2, 0.7], 0, [N.A5, 4, 0.76], 0,
  0, 0, [N.F5, 3, 0.72], 0, 0, [N.A5, 3, 0.74], 0, 0,
  // Bar 5 (F)
  [N.C6, 4, 0.8], 0, 0, 0, [N.A5, 2, 0.7], 0, [N.F5, 4, 0.72], 0,
  0, 0, [N.G5, 3, 0.68], 0, 0, [N.A5, 3, 0.72], 0, 0,
  // Bar 6 (Gm)
  [N.Bb5, 4, 0.78], 0, 0, 0, [N.A5, 2, 0.7], 0, [N.G5, 4, 0.74], 0,
  0, 0, [N.D5, 3, 0.68], 0, 0, [N.G5, 3, 0.72], 0, 0,
  // Bar 7 (A7)
  [N.A5, 4, 0.76], 0, 0, 0, [N.G5, 2, 0.68], 0, [N.E5, 3, 0.7], 0,
  0, [N.Cs5, 4, 0.68], 0, 0, 0, 0, 0, 0,
]);

// Driving Outrun / Dark-Synthwave rolling 16th-note saw/sub bassline (128 steps)
const BATTLE_BASS = Object.freeze([
  // Bar 0: Dm
  N.D2, N.D2, N.D3, N.D2, N.D2, N.D2, N.A2, N.D2, N.D2, N.D2, N.F2, N.D2, N.A2, N.D2, N.C3, N.A2,
  // Bar 1: Bb
  N.Bb1, N.Bb1, N.Bb2, N.Bb1, N.Bb1, N.Bb1, N.F2, N.Bb1, N.Bb1, N.Bb1, N.D2, N.Bb1, N.F2, N.Bb1, N.A2, N.F2,
  // Bar 2: C
  N.C2, N.C2, N.C3, N.C2, N.C2, N.C2, N.G2, N.C2, N.C2, N.C2, N.E2, N.C2, N.G2, N.C2, N.Bb2, N.G2,
  // Bar 3: A7
  N.A1, N.A1, N.A2, N.A1, N.A1, N.A1, N.E2, N.A1, N.A1, N.A1, N.Cs2, N.A1, N.E2, N.A1, N.C3, N.A2,
  // Bar 4: Dm
  N.D2, N.D2, N.D3, N.D2, N.D2, N.D2, N.A2, N.D2, N.D2, N.D2, N.F2, N.D2, N.A2, N.D2, N.D3, N.C3,
  // Bar 5: F
  N.F1, N.F1, N.F2, N.F1, N.F1, N.F1, N.C2, N.F1, N.F1, N.F1, N.A1, N.F1, N.C2, N.F1, N.A2, N.F2,
  // Bar 6: Gm
  N.G1, N.G1, N.G2, N.G1, N.G1, N.G1, N.D2, N.G1, N.G1, N.G1, N.Bb1, N.G1, N.D2, N.G1, N.Bb2, N.G2,
  // Bar 7: A7 turnaround
  N.A1, N.A1, N.A2, N.A1, N.A1, N.A1, N.E2, N.A1, N.A1, N.G1, N.F1, N.E2, N.A1, N.Cs2, N.E2, N.G2,
]);

// Shimmering 16th-note dark-synthwave arpeggio layer for Battle (128 steps)
const BATTLE_ARP = Object.freeze([
  // Bar 0: Dm
  N.D5, 0, N.F5, 0, N.A5, 0, N.F5, 0, N.D5, 0, N.A5, 0, N.C6, 0, N.A5, 0,
  // Bar 1: Bb
  N.Bb4, 0, N.D5, 0, N.F5, 0, N.D5, 0, N.Bb4, 0, N.F5, 0, N.A5, 0, N.F5, 0,
  // Bar 2: C
  N.C5, 0, N.E5, 0, N.G5, 0, N.E5, 0, N.C5, 0, N.G5, 0, N.Bb5, 0, N.G5, 0,
  // Bar 3: A7
  N.A4, 0, N.Cs5, 0, N.E5, 0, N.Cs5, 0, N.A4, 0, N.E5, 0, N.G5, 0, N.E5, 0,
  // Bar 4: Dm (B-section double-time energy!)
  N.D5, N.F5, N.A5, N.D6, N.A5, N.F5, N.D5, N.A5, N.D5, N.F5, N.A5, N.C6, N.A5, N.F5, N.E5, N.D5,
  // Bar 5: F
  N.F5, N.A5, N.C6, N.F6, N.C6, N.A5, N.F5, N.C6, N.F5, N.A5, N.C6, N.D6, N.C6, N.A5, N.G5, N.F5,
  // Bar 6: Gm
  N.G5, N.Bb5, N.D6, N.G6, N.D6, N.Bb5, N.G5, N.D6, N.G5, N.Bb5, N.D6, N.C6, N.Bb5, N.A5, N.G5, N.F5,
  // Bar 7: A7
  N.A5, N.E5, N.Cs5, N.A5, N.G5, N.E5, N.Cs5, N.G5, N.F5, N.E5, N.Cs5, N.E5, N.A5, N.G5, N.F5, N.E5,
]);

// Soaring Dark-Synthwave analog lead melody (128 steps; 8 + 8 per bar; [freq, durSteps, vel])
const BATTLE_MELODY = Object.freeze([
  // Bar 0 (Dm): brooding Cyberpunk street tension
  [N.D5, 3, 0.92], 0, 0, [N.F5, 1, 0.78], [N.A5, 4, 1.0], 0, 0, 0,
  [N.G5, 2, 0.86], 0, [N.F5, 2, 0.84], 0, [N.E5, 2, 0.82], 0, [N.D5, 2, 0.8], 0,
  // Bar 1 (Bb): neon twilight descent
  [N.Bb4, 3, 0.88], 0, 0, [N.D5, 1, 0.8], [N.F5, 4, 0.96], 0, 0, 0,
  [N.G5, 2, 0.88], 0, [N.F5, 2, 0.86], 0, [N.D5, 3, 0.82], 0, 0, 0,
  // Bar 2 (C): overdrive lift
  [N.E5, 3, 0.9], 0, 0, [N.G5, 1, 0.82], [N.C6, 4, 1.0], 0, 0, 0,
  [N.Bb5, 2, 0.9], 0, [N.A5, 2, 0.88], 0, [N.G5, 2, 0.84], 0, [N.E5, 2, 0.82], 0,
  // Bar 3 (A7): blade-runner tension cadence
  [N.A5, 4, 0.96], 0, 0, 0, [N.G5, 2, 0.86], 0, [N.F5, 2, 0.84], 0,
  [N.E5, 3, 0.88], 0, 0, [N.Cs5, 2, 0.84], 0, [N.E5, 3, 0.9], 0, 0,
  // Bar 4 (Dm - B section soaring synthwave anthem!)
  [N.D6, 4, 1.0], 0, 0, 0, [N.C6, 2, 0.88], 0, [N.A5, 2, 0.92], 0,
  [N.F5, 2, 0.86], 0, [N.G5, 2, 0.9], 0, [N.A5, 4, 0.96], 0, 0, 0,
  // Bar 5 (F - wide cinematic skyline chorus)
  [N.C6, 4, 1.0], 0, 0, 0, [N.A5, 2, 0.88], 0, [N.F5, 2, 0.86], 0,
  [N.A5, 2, 0.9], 0, [N.C6, 2, 0.96], 0, [N.D6, 4, 1.0], 0, 0, 0,
  // Bar 6 (Gm - dramatic minor swell)
  [N.Bb5, 4, 0.98], 0, 0, 0, [N.A5, 2, 0.88], 0, [N.G5, 2, 0.9], 0,
  [N.D5, 2, 0.84], 0, [N.F5, 2, 0.88], 0, [N.G5, 4, 0.94], 0, 0, 0,
  // Bar 7 (A7 - electric climax turnaround)
  [N.A5, 2, 0.98], 0, [N.G5, 2, 0.9], 0, [N.F5, 2, 0.88], 0, [N.E5, 2, 0.9], 0,
  [N.A5, 2, 0.96], 0, [N.G5, 2, 0.88], 0, [N.E5, 2, 0.88], 0, [N.Cs5, 2, 0.86], 0,
]);

// ---------------------------------------------------------------------------
// 4-Bar Heavy Industrial Cyberpunk Boss Theme (64 steps, D Phrygian: Dm | Eb | Gm | A7b9)
// ---------------------------------------------------------------------------

const BOSS_CHORDS = Object.freeze([
  [N.D3, N.A3, N.F4],       // Bar 0: Dm
  [N.Eb3, N.Bb3, N.G4],     // Bar 1: Eb (dark Phrygian menace!)
  [N.G3, N.D4, N.Bb4],      // Bar 2: Gm
  [N.A3, N.E4, N.Cs5],      // Bar 3: A7
]);

// Heavy industrial Cyberpunk Reese/acid bassline (64 steps)
const BOSS_BASS = Object.freeze([
  // Bar 0: Dm pounding 16ths with octave slam
  N.D2, N.D2, N.D3, N.D2, N.D2, N.F2, N.D2, N.D2, N.D2, N.D2, N.A2, N.D2, N.D3, N.C3, N.Bb2, N.A2,
  // Bar 1: Eb Phrygian industrial grind
  N.Eb2, N.Eb2, N.Eb3, N.Eb2, N.Eb2, N.G2, N.Eb2, N.Eb2, N.Eb2, N.Eb2, N.Bb2, N.Eb2, N.Eb3, N.D3, N.C3, N.Bb2,
  // Bar 2: Gm relentless drive
  N.G1, N.G1, N.G2, N.G1, N.G1, N.Bb1, N.G1, N.G1, N.G1, N.G1, N.D2, N.G1, N.G2, N.F2, N.Eb2, N.D2,
  // Bar 3: A7b9 Phrygian urgency
  N.A1, N.A1, N.A2, N.A1, N.Cs2, N.E2, N.A2, N.E2, N.A1, N.G1, N.F1, N.Eb2, N.D2, N.Cs2, N.E2, N.A1,
]);

// Urgent 16th-note Cyberpunk Boss lead arpeggio (64 steps)
const BOSS_ARP = Object.freeze([
  // Bar 0: Dm Phrygian razor arp
  N.D5, N.F5, N.A5, N.D6, N.Eb6, N.D6, N.A5, N.F5, N.D5, N.A5, N.Bb5, N.A5, N.G5, N.F5, N.Eb5, N.D5,
  // Bar 1: Eb Phrygian cyberpsycho arp
  N.Eb5, N.G5, N.Bb5, N.Eb6, N.D6, N.Bb5, N.G5, N.Eb5, N.Eb5, N.Bb5, N.D6, N.C6, N.Bb5, N.A5, N.G5, N.F5,
  // Bar 2: Gm climb
  N.G5, N.Bb5, N.D6, N.G6, N.F6, N.D6, N.Bb5, N.G5, N.G5, N.D6, N.Eb6, N.D6, N.C6, N.Bb5, N.A5, N.G5,
  // Bar 3: A7b9 frantic sprint
  N.A5, N.Cs6, N.E6, N.A5, N.Bb5, N.A5, N.G5, N.E5, N.A5, N.G5, N.F5, N.E5, N.Eb5, N.D5, N.Cs5, N.E5,
]);

// Aggressive Cyberpunk Boss brass/synth motif (64 steps; 8 + 8 per bar)
const BOSS_MELODY = Object.freeze([
  // Bar 0 (Dm)
  [N.D5, 2, 1.0], 0, [N.D5, 1, 0.85], 0, [N.Eb5, 2, 1.0], 0, [N.D5, 2, 0.94], 0,
  [N.A5, 3, 1.0], 0, 0, [N.G5, 1, 0.88], [N.F5, 2, 0.92], 0, [N.Eb5, 2, 0.9], 0,
  // Bar 1 (Eb)
  [N.Eb5, 3, 1.0], 0, 0, [N.G5, 1, 0.88], [N.Bb5, 3, 1.0], 0, 0, [N.A5, 1, 0.88],
  [N.G5, 2, 0.94], 0, [N.Bb5, 2, 0.96], 0, [N.D6, 3, 1.0], 0, 0, 0,
  // Bar 2 (Gm)
  [N.G5, 2, 0.96], 0, [N.Bb5, 2, 0.98], 0, [N.D6, 3, 1.0], 0, 0, [N.C6, 1, 0.88],
  [N.Bb5, 2, 0.96], 0, [N.G5, 2, 0.92], 0, [N.F5, 2, 0.9], 0, [N.G5, 2, 0.94], 0,
  // Bar 3 (A7b9)
  [N.A5, 2, 1.0], 0, [N.Bb5, 2, 0.96], 0, [N.A5, 2, 0.96], 0, [N.G5, 2, 0.92], 0,
  [N.F5, 2, 0.92], 0, [N.E5, 2, 0.92], 0, [N.Cs5, 2, 0.92], 0, [N.A5, 2, 1.0], 0,
]);

function mix(n) {
  let x = n >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function hashString(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pitchFor(desc) {
  if (desc.behavior === 'hybrid') {
    return 260 + (hashString(desc.element || 'hybrid') % 540);
  }
  return PITCH[desc.behavior] || PITCH.neutral;
}

function wobble(freq, time, amount = 0.068) {
  const n = mix((Math.round((time || 0) * 1000) ^ Math.round(freq) ^ 0x9e37) >>> 0) / 4294967296;
  return freq * (1 + (n - 0.5) * amount);
}

function clampFreq(value) {
  if (!Number.isFinite(value)) return 440;
  return Math.max(28, Math.min(4800, value));
}

function clamp01(value, fallback = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

function detuneFreq(freq, cents) {
  return clampFreq(freq * Math.pow(2, cents / 1200));
}

function reducedFlag(value, depth = 0) {
  if (value === true || value === false) return value;
  if (!value || typeof value !== 'object' || Array.isArray(value) || depth > 2) return null;
  if (typeof value.reducedMotion === 'boolean') return value.reducedMotion;
  const settings = value.settings;
  if (settings && typeof settings === 'object' && typeof settings.reducedMotion === 'boolean') return settings.reducedMotion;
  if (depth < 2 && value.profile && typeof value.profile === 'object') {
    const nested = reducedFlag(value.profile, depth + 1);
    if (nested != null) return nested;
  }
  if (depth < 2 && value.profileSnapshot && typeof value.profileSnapshot === 'object') {
    const nested = reducedFlag(value.profileSnapshot, depth + 1);
    if (nested != null) return nested;
  }
  return null;
}

function listSaysReduced(list) {
  if (Array.isArray(list)) {
    for (let i = 0; i < list.length; i++) {
      if (reducedFlag(list[i]) === true) return true;
    }
    return false;
  }
  return reducedFlag(list) === true;
}

function makeAnalogDriveCurve() {
  const samples = 256;
  const curve = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / (samples - 1) - 1;
    // Warm asymmetric tape/tube saturation
    curve[i] = Math.tanh(x * 2.1 + 0.08 * x * x);
  }
  return curve;
}

function makeNoiseBuffers(context) {
  const rate = context.sampleRate || 44100;
  const length = Math.max(1, Math.floor(rate * 0.42));

  const white = context.createBuffer(1, length, rate);
  const wData = white.getChannelData(0);
  let seed = 0x12345678;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    wData[i] = ((seed >>> 8) / 16777215) * 2 - 1;
  }

  // Paul Kellet pink noise (warm 1/f spectrum — smooth explosions, wind & mechanical snaps)
  const pink = context.createBuffer(1, length, rate);
  const pData = pink.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const w = wData[i];
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    pData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.14));
    b6 = w * 0.115926;
  }

  // Deep brown/red noise (1/f^2 sub-rumble for nuke shockwaves, orbital strikes & concrete blasts)
  const brown = context.createBuffer(1, length, rate);
  const brData = brown.getChannelData(0);
  let lastBr = 0;
  for (let i = 0; i < length; i++) {
    lastBr = (lastBr + 0.042 * wData[i]) / 1.042;
    brData[i] = Math.max(-1, Math.min(1, lastBr * 3.1));
  }

  // Sparse high-voltage crackle impulses for plasma arcs, embers, debris tails & ice shatter
  const crackle = context.createBuffer(1, length, rate);
  const cData = crackle.getChannelData(0);
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const r = (seed >>> 8) / 16777215;
    cData[i] = r > 0.935 ? ((r - 0.935) / 0.065) * (i % 2 === 0 ? 1 : -1) : wData[i] * 0.11;
  }

  // 80s Cyberpunk gated-reverb noise burst (dense room wash with sharp gate cutoff)
  const gateLen = Math.max(1, Math.floor(rate * 0.24));
  const gated = context.createBuffer(1, gateLen, rate);
  const gData = gated.getChannelData(0);
  const gateEdge = Math.floor(gateLen * 0.56);
  for (let i = 0; i < gateLen; i++) {
    const env = i < gateEdge
      ? 0.92 - 0.18 * (i / Math.max(1, gateEdge))
      : Math.pow(Math.max(0, 1 - (i - gateEdge) / Math.max(1, gateLen - gateEdge)), 3.2) * 0.74;
    gData[i] = (wData[i % length] * 0.58 + pData[i % length] * 0.52) * env;
  }

  return { white, pink, brown, crackle, gated };
}

export function createAudio(options) {
  let enabled = false;
  let alive = true;
  let context = null;
  let master = null;
  let sfxBus = null;
  let bgmBus = null;
  let bgmFilter = null;
  let reverbSend = null;
  let driveSend = null;
  let noiseBuffers = null;

  let masterVol = 1;
  let sfxVol = 1;
  let bgmVol = 1;

  const voices = [];
  const bgmVoices = [];
  const lastAt = new Map();
  let shotStamp = -1;
  let shotRun = 0;
  let killStamp = -1;
  let killNoteIdx = 0;
  let profileReduced = false;
  let soften = false;

  // Adaptive BGM state (starts 'silent' until explicitly set by boot.js)
  let musicMode = 'silent';
  let bgmTimer = null;
  let bgmStep = 0;
  let bgmNextTime = 0;
  let bgmHypeUntil = 0;
  let bgmHypeActive = false;

  const initialReduced = reducedFlag(options);
  if (initialReduced != null) profileReduced = initialReduced;

  if (options && typeof options === 'object') {
    const src = options.settings && typeof options.settings === 'object' ? options.settings : options;
    if (src.volume != null) masterVol = clamp01(src.volume, 1);
    if (src.masterVolume != null) masterVol = clamp01(src.masterVolume, 1);
    if (src.sfxVolume != null) sfxVol = clamp01(src.sfxVolume, 1);
    if (src.bgmVolume != null) bgmVol = clamp01(src.bgmVolume, 1);
  }

  function desiredGain() {
    return enabled && context && context.state === 'running' ? MASTER * masterVol : 0;
  }

  function rampParam(param, target, duration = 0.03) {
    if (!param || !context) return;
    try {
      const now = context.currentTime;
      if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now);
      if (typeof param.setValueAtTime === 'function' && typeof param.linearRampToValueAtTime === 'function') {
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(target, now + duration);
      } else {
        param.value = target;
      }
    } catch {
      try { param.value = target; } catch { /* ignore a closed context */ }
    }
  }

  function applyGain() {
    if (!master || !context) return;
    rampParam(master.gain, desiredGain(), 0.03);
    if (sfxBus && sfxBus.gain) {
      rampParam(sfxBus.gain, 0.96 * sfxVol, 0.04);
    }
    applyBgmMix();
  }

  function boostBgmHype(seconds) {
    if (!enabled || !context || context.state !== 'running') return;
    let now = 0;
    try { now = context.currentTime; } catch { return; }
    if (!Number.isFinite(now)) return;
    const until = now + Math.max(0.5, Math.min(8, seconds));
    if (until > bgmHypeUntil) bgmHypeUntil = until;
    if (musicMode === 'battle' || musicMode === 'boss') {
      bgmHypeActive = true;
      applyBgmMix();
    }
  }

  function applyBgmMix() {
    if (!bgmBus || !context) return;
    const active = enabled && context.state === 'running' && musicMode !== 'silent';
    const reduceMul = (profileReduced ? 0.72 : 1) * bgmVol;
    let now = 0;
    try { now = context.currentTime; } catch { now = 0; }
    const hype = active
      && (musicMode === 'battle' || musicMode === 'boss')
      && Number.isFinite(now)
      && now < bgmHypeUntil;
    bgmHypeActive = hype;
    let targetGain = 0;
    let targetCutoff = 5600;
    if (active) {
      if (musicMode === 'menu') {
        // Atmospheric Vice-Noir neon night pulse
        targetGain = 0.56 * reduceMul;
        targetCutoff = 4200;
      } else if (musicMode === 'battle') {
        // Driving dark-synthwave combat energy (open filter >= 4000 Hz)
        targetGain = (hype ? 0.66 : 0.62) * reduceMul;
        targetCutoff = hype ? 7800 : 5800;
      } else if (musicMode === 'boss') {
        // Heavy industrial Cyberpunk showdown (energy >= battle)
        targetGain = (hype ? 0.74 : 0.70) * reduceMul;
        targetCutoff = hype ? 8600 : 6800;
      } else if (musicMode === 'draft') {
        // Smooth underwater club-lounge focus duck (< 0.65× battle, < 1200 Hz)
        targetGain = 0.25 * reduceMul;
        targetCutoff = 780;
      }
    }
    rampParam(bgmBus.gain, targetGain, active ? 0.18 : 0.06);
    if (bgmFilter && bgmFilter.frequency) {
      rampParam(bgmFilter.frequency, targetCutoff, 0.22);
    }
  }

  function ensureGraph() {
    if (!alive) return null;
    if (context) return context;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof AudioCtx !== 'function') return null;
    try {
      try { context = new AudioCtx({ latencyHint: 'interactive' }); }
      catch { context = new AudioCtx(); }
    } catch {
      context = null;
      return null;
    }
    try {
      // CRITICAL NODE ORDER:
      // gains[0] = master, gains[1] = sfxBus, gains[2] = bgmBus
      // filters[0] = sfxTone, filters[1] = bgmFilter
      master = context.createGain();
      master.gain.value = 0;
      try {
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 14;
        compressor.ratio.value = 4.0;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.12;
        master.connect(compressor);
        compressor.connect(context.destination);
      } catch {
        master.connect(context.destination);
      }

      // SFX bus (gains[1]) with crisp upper-band sheen rolloff (filters[0])
      sfxBus = context.createGain();
      sfxBus.gain.value = 0.96 * sfxVol;
      try {
        const sfxTone = context.createBiquadFilter();
        sfxTone.type = 'lowpass';
        sfxTone.frequency.value = 11200;
        sfxTone.Q.value = 0.55;
        sfxBus.connect(sfxTone);
        sfxTone.connect(master);
      } catch {
        sfxBus.connect(master);
      }

      // BGM bus (gains[2]) with adaptive resonant synthwave lowpass filter (filters[1])
      bgmBus = context.createGain();
      bgmBus.gain.value = 0;
      try {
        bgmFilter = context.createBiquadFilter();
        bgmFilter.type = 'lowpass';
        bgmFilter.frequency.value = 5600;
        bgmFilter.Q.value = 0.9;
        bgmBus.connect(bgmFilter);
        bgmFilter.connect(master);
      } catch {
        bgmFilter = null;
        bgmBus.connect(master);
      }

      // Neon Cyberpunk multi-tap canyon delay & space reverb (>= 2 DelayNodes when supported)
      reverbSend = null;
      if (typeof context.createDelay === 'function') {
        try {
          const send = context.createGain();
          send.gain.value = 0.22;
          const d1 = context.createDelay(0.5);
          d1.delayTime.value = 0.086;
          const d2 = context.createDelay(0.5);
          d2.delayTime.value = 0.162;
          const d3 = context.createDelay(0.5);
          d3.delayTime.value = 0.236;
          const fb = context.createGain();
          fb.gain.value = 0.28;
          const hp = context.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.value = 210;
          const damp = context.createBiquadFilter();
          damp.type = 'lowpass';
          damp.frequency.value = 2850;
          const wetReturn = context.createGain();
          wetReturn.gain.value = 0.54;

          send.connect(hp);
          hp.connect(d1);
          d1.connect(damp);
          damp.connect(d2);
          d2.connect(d3);
          d3.connect(fb);
          fb.connect(d1);

          damp.connect(wetReturn);
          d2.connect(wetReturn);
          d3.connect(wetReturn);
          wetReturn.connect(master);
          reverbSend = send;
        } catch {
          reverbSend = null;
        }
      }

      // Optional warm analog saturation parallel send (feature-detected, routes strictly into master)
      driveSend = null;
      if (typeof context.createWaveShaper === 'function') {
        try {
          const send = context.createGain();
          send.gain.value = 0.42;
          const shaper = context.createWaveShaper();
          shaper.curve = makeAnalogDriveCurve();
          shaper.oversample = 'none';
          const warm = context.createBiquadFilter();
          warm.type = 'lowpass';
          warm.frequency.value = 1850;
          warm.Q.value = 0.7;
          const ret = context.createGain();
          ret.gain.value = 0.24;

          send.connect(shaper);
          shaper.connect(warm);
          warm.connect(ret);
          ret.connect(master);
          driveSend = send;
        } catch {
          driveSend = null;
        }
      }

      noiseBuffers = makeNoiseBuffers(context);
    } catch {
      try { context.close(); } catch { /* ignore */ }
      context = null;
      master = null;
      sfxBus = null;
      bgmBus = null;
      bgmFilter = null;
      reverbSend = null;
      driveSend = null;
      noiseBuffers = null;
      return null;
    }
    return context;
  }

  function primeSilence() {
    if (!context || context.state !== 'running' || !master) return;
    try {
      const buffer = context.createBuffer(1, 1, context.sampleRate || 44100);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(master);
      source.start();
      source.onended = () => { try { source.disconnect(); } catch { /* ignore */ } };
    } catch { /* gesture unlock still counts if the buffer blip fails */ }
  }

  function unlock() {
    if (!alive) return Promise.resolve(false);
    try {
      const ctx = ensureGraph();
      if (!ctx || ctx.state === 'closed') return Promise.resolve(false);
      if (ctx.state === 'running') {
        primeSilence();
        applyGain();
        syncBgmScheduler();
        return Promise.resolve(true);
      }
      let pending;
      try { pending = ctx.resume(); }
      catch { return Promise.resolve(false); }
      return Promise.resolve(pending).then(() => {
        if (!alive || !context) return false;
        primeSilence();
        applyGain();
        syncBgmScheduler();
        return context.state === 'running';
      }, () => false);
    } catch {
      return Promise.resolve(false);
    }
  }

  function setEnabled(value) {
    if (!alive) return;
    enabled = value === true;
    applyGain();
    syncBgmScheduler();
  }

  function setVolume(value) {
    if (!alive) return;
    if (value && typeof value === 'object') {
      if (value.master != null) masterVol = clamp01(value.master, masterVol);
      if (value.sfx != null) sfxVol = clamp01(value.sfx, sfxVol);
      if (value.bgm != null) bgmVol = clamp01(value.bgm, bgmVol);
    } else {
      masterVol = clamp01(value, masterVol);
    }
    applyGain();
  }

  function setSfxVolume(value) {
    if (!alive) return;
    sfxVol = clamp01(value, sfxVol);
    applyGain();
  }

  function setBgmVolume(value) {
    if (!alive) return;
    bgmVol = clamp01(value, bgmVol);
    applyBgmMix();
  }

  function getVolumes() {
    return { master: masterVol, sfx: sfxVol, bgm: bgmVol };
  }

  function setMusicMode(mode) {
    if (!alive) return;
    const next = BGM_MODES.has(mode) ? mode : 'silent';
    if (next === musicMode) return;
    const prev = musicMode;
    musicMode = next;
    // Reset musical phrase on fresh entrance from silence or into/out of Boss
    if (prev === 'silent' || next === 'boss' || prev === 'boss') {
      bgmStep = 0;
      bgmNextTime = 0;
    }
    applyBgmMix();
    syncBgmScheduler();
  }

  function getMusicMode() {
    return musicMode;
  }

  // -------------------------------------------------------------------------
  // Polyphony-Capped Voice Primitives (warm analog, zero harsh square waves)
  // -------------------------------------------------------------------------

  function reapList(list, now) {
    let write = 0;
    for (let i = 0; i < list.length; i++) {
      if (list[i] > now) list[write++] = list[i];
    }
    list.length = write;
  }

  function reap(now) {
    reapList(voices, now);
    reapList(bgmVoices, now);
  }

  function takeVoice(start, duration) {
    reapList(voices, context.currentTime);
    if (voices.length >= MAX_SFX_VOICES) return false;
    voices.push(start + duration + 0.04);
    return true;
  }

  function takeBgmVoice(start, duration, count = 1) {
    reapList(bgmVoices, context.currentTime);
    if (bgmVoices.length + count > MAX_BGM_VOICES) return false;
    const end = start + duration + 0.04;
    for (let i = 0; i < count; i++) bgmVoices.push(end);
    return true;
  }

  function release(nodes) {
    return () => {
      for (let i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch { /* already stopped */ }
      }
    };
  }

  function cueLength(dur, cap) {
    if (!soften) return Math.max(0.022, Math.min(cap, dur));
    return Math.max(REDUCED_FLOOR, Math.min(cap * REDUCED_TIME, dur * REDUCED_TIME));
  }

  function cueGain(gain) {
    return Math.max(0.0001, soften ? gain * REDUCED_GAIN : gain);
  }

  function connectOut(node, targetBus, wet = 0, cleanup, drive = 0) {
    node.connect(targetBus);
    if (wet > 0 && reverbSend && context) {
      try {
        const sendGain = context.createGain();
        sendGain.gain.value = Math.min(0.85, wet);
        node.connect(sendGain);
        sendGain.connect(reverbSend);
        cleanup.push(sendGain);
      } catch { /* ignore on minimal mock */ }
    }
    if (drive > 0 && driveSend && context) {
      try {
        const drvGain = context.createGain();
        drvGain.gain.value = Math.min(0.9, drive);
        node.connect(drvGain);
        drvGain.connect(driveSend);
        cleanup.push(drvGain);
      } catch { /* ignore on minimal mock */ }
    }
  }

  function tone({
    freq,
    dur,
    type = 'triangle',
    gain = 0.2,
    slide = 0,
    delay = 0,
    attack = 0.004,
    lpf = 0,
    lpfEnd = 0,
    q = 0.9,
    wet = 0,
    drive = 0,
  }) {
    if (!enabled || !context || !master) return false;
    const bus = sfxBus || master;
    const length = cueLength(dur, 0.8);
    const wait = Math.max(0, Math.min(0.65, delay));
    const start = context.currentTime + wait;
    const frequency = clampFreq(freq);
    if (!Number.isFinite(start) || !takeVoice(start, length)) return false;

    const osc = context.createOscillator();
    const amp = context.createGain();
    const cleanup = [osc, amp];

    // Never emit harsh square oscillators in SFX
    osc.type = type === 'square' ? 'sawtooth' : type;
    osc.frequency.setValueAtTime(frequency, start);
    const destination = clampFreq(frequency + slide);
    if (Math.abs(destination - frequency) > 1) {
      osc.frequency.exponentialRampToValueAtTime(destination, start + length);
    }

    const peak = cueGain(gain);
    const atk = Math.max(0.002, Math.min(attack, length * 0.35));
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(peak, start + atk);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + length);

    // CRITICAL: connect osc -> amp FIRST so mock audio probes always inspect amp.gain directly.
    osc.connect(amp);

    if (lpf > 0) {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = Math.max(0.4, q);
      const fStart = Math.max(110, Math.min(12000, lpf));
      filter.frequency.setValueAtTime(fStart, start);
      if (lpfEnd > 0 && Math.abs(lpfEnd - fStart) > 20) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(110, Math.min(12000, lpfEnd)), start + length);
      }
      amp.connect(filter);
      connectOut(filter, bus, wet, cleanup, drive);
      cleanup.push(filter);
    } else {
      connectOut(amp, bus, wet, cleanup, drive);
    }

    osc.start(start);
    osc.stop(start + length + 0.025);
    osc.onended = release(cleanup);
    return true;
  }

  function noise({
    dur,
    gain,
    delay = 0,
    band = 900,
    bandEnd = 0,
    q = 0.8,
    filterType = 'bandpass',
    kind = 'white',
    attack = 0.003,
    wet = 0,
    drive = 0,
  }) {
    if (!enabled || !context || !master || !noiseBuffers) return false;
    const bus = sfxBus || master;
    const length = cueLength(dur, 0.65);
    const wait = Math.max(0, Math.min(0.6, delay));
    const start = context.currentTime + wait;
    if (!Number.isFinite(start) || !takeVoice(start, length)) return false;

    const source = context.createBufferSource();
    source.buffer = noiseBuffers[kind] || noiseBuffers.white;
    source.loop = true;

    const filter = context.createBiquadFilter();
    filter.type = filterType;
    const fStart = Math.max(70, Math.min(8600, band));
    filter.frequency.setValueAtTime(fStart, start);
    if (bandEnd > 0 && Math.abs(bandEnd - fStart) > 20) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(70, Math.min(8600, bandEnd)), start + length);
    }
    filter.Q.value = Math.max(0.25, q);

    const amp = context.createGain();
    const peak = cueGain(gain);
    const atk = Math.max(0.0015, Math.min(attack, length * 0.3));
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(peak, start + atk);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + length);

    const cleanup = [source, filter, amp];
    source.connect(filter);
    filter.connect(amp);
    connectOut(amp, bus, wet, cleanup, drive);

    source.start(start);
    source.stop(start + length + 0.025);
    source.onended = release(cleanup);
    return true;
  }

  function safe(start) {
    try { return start(); }
    catch { return false; }
  }

  function layers(...results) {
    let played = false;
    for (let i = 0; i < results.length; i++) if (results[i]) played = true;
    return played;
  }

  function shotRepeatStep() {
    let now = 0;
    try {
      if (context && Number.isFinite(context.currentTime)) now = context.currentTime;
    } catch { now = 0; }
    const elapsed = shotStamp < 0 ? Infinity : now - shotStamp;
    if (!(elapsed >= 0) || elapsed > SHOT_REPEAT_WINDOW) shotRun = 0;
    else shotRun += 1;
    shotStamp = now;
    return SHOT_REPEAT_STEPS[Math.min(shotRun, SHOT_REPEAT_STEPS.length - 1)];
  }

  // -------------------------------------------------------------------------
  // Cyberpunk 2077 × Vice-Noir Punchy Cinematic SFX Palette
  // -------------------------------------------------------------------------

  function playShot(desc, delay) {
    const jitterT = (desc.time || 0) + shotRun * 0.037;
    const freq = wobble(pitchFor(desc), jitterT, 0.085);
    const behavior = desc.behavior;
    const bed = SHOT_BED * shotRepeatStep();
    const g = (gain) => gain * bed;
    return safe(() => {
      if (behavior === 'fire') {
        // Thermic railcarbine: sub-thump + fiery combustion roar + hot ember crackle
        return layers(
          tone({ freq: wobble(162, jitterT), dur: 0.075, type: 'sawtooth', gain: g(0.15), slide: -92, lpf: 880, lpfEnd: 260, q: 1.4, drive: 0.35, delay }),
          noise({ dur: 0.115, gain: g(0.21), band: 760, bandEnd: 210, filterType: 'lowpass', kind: 'pink', drive: 0.25, delay }),
          noise({ dur: 0.065, gain: g(0.11), band: 2800, bandEnd: 1300, q: 1.2, kind: 'crackle', delay: delay + 0.012 }),
        );
      }
      if (behavior === 'frost' || behavior === 'ice') {
        // Cryo railgun: punchy bolt + crystalline sub-zero chime + glacial mist snap
        return layers(
          tone({ freq: wobble(150, jitterT), dur: 0.044, type: 'sine', gain: g(0.17), slide: -95, attack: 0.002, delay }),
          tone({ freq: wobble(N.A5, jitterT, 0.04), dur: 0.085, type: 'sine', gain: g(0.17), slide: 295, wet: 0.28, delay }),
          tone({ freq: wobble(N.D6, jitterT, 0.04), dur: 0.06, type: 'triangle', gain: g(0.11), wet: 0.32, delay: delay + 0.014 }),
          noise({ dur: 0.045, gain: g(0.1), band: 3400, bandEnd: 1800, q: 1.3, kind: 'white', delay }),
        );
      }
      if (behavior === 'lightning' || behavior === 'electric') {
        // High-voltage rail snap: capacitor punch + crackling plasma whip + neon harmonic drop
        return layers(
          tone({ freq: wobble(148, jitterT), dur: 0.042, type: 'sine', gain: g(0.16), slide: -92, attack: 0.002, drive: 0.25, delay }),
          noise({ dur: 0.058, gain: g(0.2), band: 3100, bandEnd: 1150, q: 1.2, kind: 'crackle', delay }),
          tone({ freq: wobble(N.D6, jitterT, 0.06), dur: 0.056, type: 'triangle', gain: g(0.15), slide: -780, lpf: 3100, lpfEnd: 920, delay }),
        );
      }
      if (behavior === 'wind') {
        // Pressurized sonic blade shot
        return layers(
          noise({ dur: 0.085, gain: g(0.17), band: 860, bandEnd: 2500, q: 1.6, kind: 'pink', wet: 0.2, delay }),
          tone({ freq: wobble(N.G5, jitterT), dur: 0.058, type: 'sine', gain: g(0.12), slide: 210, wet: 0.24, delay }),
        );
      }
      if (behavior === 'energy') {
        // Sci-fi plasma pulse rifle
        return layers(
          tone({ freq: wobble(N.A5, jitterT), dur: 0.072, type: 'sawtooth', gain: g(0.14), slide: -280, lpf: 2600, lpfEnd: 640, q: 1.6, wet: 0.24, delay }),
          tone({ freq: wobble(N.D5, jitterT), dur: 0.052, type: 'sine', gain: g(0.13), slide: 150, delay }),
        );
      }
      if (behavior === 'poison') {
        // Bio-acid dart launcher
        return layers(
          tone({ freq: wobble(205, jitterT), dur: 0.09, type: 'sine', gain: g(0.18), slide: 110, delay }),
          noise({ dur: 0.078, gain: g(0.13), band: 460, bandEnd: 1100, q: 1.3, kind: 'pink', delay }),
        );
      }
      if (behavior === 'support') {
        return layers(
          tone({ freq: N.D5, dur: 0.06, type: 'sine', gain: g(0.17), slide: 115, wet: 0.24, delay }),
          tone({ freq: N.A5, dur: 0.068, type: 'triangle', gain: g(0.11), wet: 0.28, delay: delay + 0.016 }),
        );
      }
      if (behavior === 'hero' || behavior === 'physical') {
        // Cyberpunk tactical rail-carbine: chesty sub-thump + crisp mechanical breech transient + electromagnetic rail snap
        const volleyBoost = desc.isVolley ? 1.08 : 1;
        return layers(
          tone({ freq: wobble(176, jitterT, 0.08), dur: 0.05, type: 'sine', gain: g(0.24 * volleyBoost), slide: -124, attack: 0.0018, drive: 0.32, delay }),
          noise({ dur: 0.036, gain: g(0.17), band: 2150, bandEnd: 720, q: 1.1, kind: 'pink', attack: 0.0015, delay }),
          tone({ freq: clampFreq(freq * 1.18), dur: 0.042, type: 'triangle', gain: g(0.12), slide: -210, lpf: 2200, lpfEnd: 520, q: 1.2, attack: 0.002, wet: 0.14, delay }),
        );
      }
      return layers(
        tone({ freq, dur: 0.048, type: 'triangle', gain: g(0.18), slide: -145, lpf: 1650, lpfEnd: 520, delay }),
        noise({ dur: 0.034, gain: g(0.13), band: behavior === 'brittle' ? 820 : 1750, q: 1.2, kind: 'pink', delay }),
      );
    });
  }

  function playHit(desc, delay, armed) {
    const tint = Math.min(255, Math.max(110, pitchFor(desc) * 0.44));
    const body = wobble(tint, (desc.time || 0) + 0.17, 0.08);
    if (desc.reaction && !(armed && armed.has('reaction'))) {
      if (desc.reaction === 'steam' || desc.reaction === 'catalyst' || desc.reaction === 'shatter') {
        playReactionCue({ reaction: desc.reaction }, delay);
      }
    }
    if (desc.crit) {
      // Razor neon crystal double-chime + tight impact punch (zero square harshness)
      return safe(() => layers(
        tone({ freq: N.D6, dur: 0.095, type: 'triangle', gain: 0.23, attack: 0.002, wet: 0.36, delay }),
        tone({ freq: N.A6, dur: 0.12, type: 'sine', gain: 0.18, attack: 0.002, wet: 0.44, delay: delay + 0.014 }),
        (desc.isPercentHp || desc.execute)
          ? tone({ freq: 112, dur: 0.11, type: 'sine', gain: 0.24, slide: -64, attack: 0.002, drive: 0.3, delay })
          : false,
      ));
    }
    if (desc.isWeak) {
      return safe(() => layers(
        tone({ freq: body, dur: 0.04, type: 'sine', gain: 0.2, slide: -95, attack: 0.002, delay }),
        noise({ dur: 0.03, gain: 0.15, band: 1320, bandEnd: 520, filterType: 'lowpass', kind: 'pink', attack: 0.002, delay }),
        tone({ freq: N.A5, dur: 0.05, type: 'triangle', gain: 0.12, slide: 180, wet: 0.22, delay }),
      ));
    }
    return safe(() => layers(
      tone({ freq: body, dur: 0.038, type: 'sine', gain: 0.19, slide: -94, attack: 0.002, delay }),
      noise({ dur: 0.028, gain: 0.15, band: 1180, bandEnd: 460, filterType: 'lowpass', kind: 'pink', attack: 0.002, delay }),
    ));
  }

  function playKill(desc, delay) {
    let now = 0;
    try { if (context && Number.isFinite(context.currentTime)) now = context.currentTime; } catch { now = 0; }
    if (killStamp < 0 || now - killStamp > 1.6) killNoteIdx = 0;
    const streakStep = killNoteIdx;
    const sparkle = KILL_SPARKLE[streakStep % KILL_SPARKLE.length];
    killNoteIdx += 1;
    killStamp = now;

    if (desc.isBoss) {
      // Triumphant Cyberpunk Boss takedown: seismic sub-drop + debris roar + neon synth chord swell!
      return safe(() => layers(
        tone({ freq: 116, dur: 0.42, type: 'sine', gain: 0.34, slide: -82, attack: 0.002, drive: 0.45, delay }),
        noise({ dur: 0.36, gain: 0.26, band: 960, bandEnd: 140, filterType: 'lowpass', kind: 'brown', wet: 0.34, drive: 0.3, delay }),
        noise({ dur: 0.24, gain: 0.16, band: 2600, bandEnd: 900, q: 1.1, kind: 'crackle', delay: delay + 0.04 }),
        tone({ freq: N.D5, dur: 0.22, type: 'sawtooth', gain: 0.17, lpf: 2400, lpfEnd: 920, wet: 0.42, delay: delay + 0.05 }),
        tone({ freq: N.Fs5, dur: 0.24, type: 'triangle', gain: 0.18, wet: 0.44, delay: delay + 0.10 }),
        tone({ freq: N.A5, dur: 0.28, type: 'triangle', gain: 0.2, wet: 0.48, delay: delay + 0.15 }),
        tone({ freq: N.D6, dur: 0.42, type: 'sine', gain: 0.25, wet: 0.56, delay: delay + 0.20 }),
      ));
    }
    if (desc.isElite) {
      return safe(() => layers(
        tone({ freq: 152, dur: 0.18, type: 'sine', gain: 0.26, slide: -102, attack: 0.002, drive: 0.35, delay }),
        noise({ dur: 0.14, gain: 0.2, band: 1150, bandEnd: 280, filterType: 'lowpass', kind: 'pink', delay }),
        tone({ freq: N.A5, dur: 0.15, type: 'triangle', gain: 0.18, wet: 0.38, delay: delay + 0.03 }),
        tone({ freq: N.D6, dur: 0.2, type: 'sine', gain: 0.2, wet: 0.46, delay: delay + 0.07 }),
      ));
    }

    // Subtle elemental kill texture (crisp shatter for ice, ember for fire, arc for electric)
    const dt = desc.damageType || desc.behavior || '';
    const isIce = dt === 'ice' || dt === 'frost';
    const isElec = dt === 'electric' || dt === 'lightning';
    const isFire = dt === 'fire';
    const sparkleGain = Math.min(0.19, 0.13 + Math.min(streakStep, 6) * 0.01);

    // Crisp kinetic takedown pop + armor crunch + cycling neon XP sparkle (LAST osc for melodic telemetry!)
    return safe(() => layers(
      tone({ freq: wobble(258, desc.time), dur: 0.046, type: 'sine', gain: 0.2, slide: 300, attack: 0.002, delay }),
      noise({
        dur: isIce ? 0.078 : 0.068,
        gain: 0.17,
        band: isIce ? 2800 : (isElec ? 3000 : (isFire ? 780 : 960)),
        bandEnd: isIce ? 1400 : (isElec ? 1100 : (isFire ? 240 : 360)),
        q: isIce || isElec ? 1.15 : 0.75,
        kind: isIce || isElec ? 'crackle' : (isFire ? 'brown' : 'pink'),
        delay,
      }),
      tone({ freq: sparkle, dur: 0.115, type: 'sine', gain: sparkleGain, attack: 0.003, wet: 0.4, delay: delay + 0.02 }),
    ));
  }

  function playFence(desc, delay) {
    if (desc.blockedByImmunity || desc.blockedByShield) {
      return playWallImmune(delay);
    }
    if (desc.deflected) {
      return playDeflect(delay);
    }
    const extra = desc.damage != null && desc.damage > 0 ? Math.min(0.035, desc.damage / 480) : 0;
    const failing = desc.ratio != null && desc.ratio <= 0.3;
    // Visceral armored titanium/concrete bastion impact (sharper hull-breach tension when ratio <= 0.3)
    const freq = failing ? 118 : 76;
    return safe(() => layers(
      tone({ freq, dur: 0.14, type: 'sine', gain: 0.33 + extra, slide: failing ? -42 : -30, attack: 0.002, drive: 0.4, delay }),
      noise({ dur: 0.095, gain: 0.26, band: failing ? 520 : 310, bandEnd: 120, filterType: 'lowpass', kind: 'brown', drive: 0.3, delay }),
      tone({
        freq: failing ? N.Eb4 : 158,
        dur: 0.08,
        type: 'triangle',
        gain: failing ? 0.19 : 0.13,
        slide: failing ? -52 : -44,
        lpf: failing ? 1320 : 880,
        q: 1.5,
        wet: 0.22,
        delay,
      }),
    ));
  }

  function playMerge(desc, delay) {
    const rank = Math.max(1, Math.min(8, Number(desc.rank) || 1));
    return safe(() => layers(
      noise({ dur: 0.024, gain: 0.1, band: 2600, q: 1.5, kind: 'crackle', delay }),
      tone({ freq: N.D5, dur: 0.11, type: 'triangle', gain: 0.22, slide: 290, wet: 0.32, delay }),
      tone({ freq: clampFreq(N.A5 + rank * 36), dur: 0.16, type: 'sine', gain: 0.2, wet: 0.4, delay: delay + 0.065 }),
    ));
  }

  function playDraft(delay) {
    // Sleek Cyberpunk holographic level-up chord swell (Dm -> luminous D6 neon shimmer!)
    return safe(() => layers(
      tone({ freq: N.D3, dur: 0.34, type: 'sawtooth', gain: 0.13, lpf: 1200, lpfEnd: 2400, attack: 0.02, wet: 0.38, delay }),
      tone({ freq: N.D5, dur: 0.12, type: 'triangle', gain: 0.21, attack: 0.003, wet: 0.38, delay }),
      tone({ freq: N.F5, dur: 0.13, type: 'triangle', gain: 0.21, attack: 0.003, wet: 0.4, delay: delay + 0.05 }),
      tone({ freq: N.A5, dur: 0.15, type: 'triangle', gain: 0.22, attack: 0.003, wet: 0.42, delay: delay + 0.10 }),
      tone({ freq: N.D6, dur: 0.28, type: 'sine', gain: 0.24, attack: 0.003, wet: 0.54, delay: delay + 0.155 }),
    ));
  }

  function playVictory() {
    // Triumphant Cyberpunk neon synthwave fanfare & wide Dmaj9 chord swell
    return safe(() => layers(
      tone({ freq: N.D5, dur: 0.12, type: 'sawtooth', gain: 0.18, lpf: 2800, lpfEnd: 1400, wet: 0.36, delay: 0 }),
      tone({ freq: N.Fs5, dur: 0.12, type: 'sawtooth', gain: 0.19, lpf: 3000, lpfEnd: 1500, wet: 0.38, delay: 0.08 }),
      tone({ freq: N.A5, dur: 0.14, type: 'triangle', gain: 0.22, lpf: 3400, wet: 0.42, delay: 0.16 }),
      tone({ freq: N.D6, dur: 0.52, type: 'triangle', gain: 0.27, lpf: 3800, wet: 0.55, delay: 0.24 }),
      tone({ freq: N.D3, dur: 0.56, type: 'sawtooth', gain: 0.18, lpf: 1100, lpfEnd: 460, wet: 0.34, drive: 0.28, delay: 0.24 }),
      tone({ freq: N.A4, dur: 0.5, type: 'sine', gain: 0.16, wet: 0.44, delay: 0.24 }),
      tone({ freq: N.E5, dur: 0.48, type: 'sine', gain: 0.14, wet: 0.48, delay: 0.25 }),
      tone({ freq: N.Fs5, dur: 0.46, type: 'sine', gain: 0.15, wet: 0.5, delay: 0.26 }),
    ));
  }

  function playDefeat() {
    // Moody Vice-Noir analog power-down minor cadence (D4 -> C4 -> Bb3 -> A3 + sub drop)
    return safe(() => layers(
      tone({ freq: N.D4, dur: 0.22, type: 'sawtooth', gain: 0.18, lpf: 1250, lpfEnd: 480, wet: 0.4, delay: 0 }),
      tone({ freq: N.C4, dur: 0.22, type: 'sawtooth', gain: 0.17, lpf: 1080, lpfEnd: 420, wet: 0.4, delay: 0.15 }),
      tone({ freq: N.Bb3, dur: 0.24, type: 'triangle', gain: 0.2, lpf: 920, wet: 0.42, delay: 0.3 }),
      tone({ freq: N.A3, dur: 0.48, type: 'sine', gain: 0.25, slide: -32, wet: 0.48, delay: 0.45 }),
      tone({ freq: N.D3, dur: 0.44, type: 'sine', gain: 0.2, slide: -74, attack: 0.01, delay: 0.42 }),
    ));
  }

  function playUi(desc, delay) {
    const error = desc.cue === 'error';
    if (error) {
      // Muted cyber-terminal access-denied double thud
      return safe(() => layers(
        tone({ freq: 205, dur: 0.075, type: 'sawtooth', gain: 0.15, slide: -65, lpf: 620, delay }),
        tone({ freq: 145, dur: 0.09, type: 'sine', gain: 0.15, slide: -38, delay: delay + 0.055 }),
      ));
    }
    // Sleek Cyberpunk holographic tactile micro-click (crisp glass blip + micro-switch tick)
    return safe(() => layers(
      tone({ freq: N.D5, dur: 0.032, type: 'sine', gain: 0.14, slide: 280, attack: 0.0015, wet: 0.22, delay }),
      tone({ freq: N.A6, dur: 0.022, type: 'triangle', gain: 0.065, lpf: 4200, attack: 0.0015, wet: 0.24, delay }),
      noise({ dur: 0.016, gain: 0.065, band: 3400, q: 1.8, kind: 'crackle', attack: 0.001, delay }),
    ));
  }

  function playStatus(desc, delay) {
    const behavior = desc.behavior;
    return safe(() => {
      if (behavior === 'fire') return noise({ dur: 0.07, gain: 0.16, band: 680, bandEnd: 290, filterType: 'lowpass', kind: 'pink', delay });
      if (behavior === 'frost') return tone({ freq: N.D6, dur: 0.06, type: 'sine', gain: 0.15, wet: 0.34, delay });
      if (behavior === 'poison') return tone({ freq: 192, dur: 0.075, type: 'sine', gain: 0.15, slide: 68, delay });
      if (behavior === 'lightning') return noise({ dur: 0.048, gain: 0.17, band: 2600, q: 1.2, kind: 'crackle', delay });
      return tone({ freq: N.G5, dur: 0.05, type: 'sine', gain: 0.14, wet: 0.22, delay });
    });
  }

  function playBoss(desc, delay) {
    if (desc && desc.approach === true) {
      // EXACT boss-approach contract: zero noise, 2 short rising tones (220 Hz -> 330 Hz),
      // each peak in [0.2, 0.35], duration < 0.12s. Neon slapback tail added post-amp for atmosphere!
      return safe(() => layers(
        tone({ freq: 220, dur: 0.088, type: 'triangle', gain: 0.26, lpf: 1650, wet: 0.34, delay }),
        tone({ freq: 330, dur: 0.092, type: 'triangle', gain: 0.28, lpf: 2150, wet: 0.38, delay: delay + 0.095 }),
      ));
    }
    // Ominous Cyberpunk 2077 / Hans Zimmer Industrial Braam Horn!
    // Preserves >=1 noise, >=1 osc at 110 Hz (±1), and ZERO osc at 220 Hz (±1).
    return safe(() => layers(
      tone({ freq: 110, dur: 0.44, type: 'sawtooth', gain: 0.29, slide: -14, lpf: 1180, lpfEnd: 260, q: 1.8, wet: 0.42, drive: 0.52, delay }),
      tone({ freq: 110.65, dur: 0.42, type: 'sawtooth', gain: 0.21, slide: -14, lpf: 960, lpfEnd: 230, q: 1.4, wet: 0.38, drive: 0.42, delay }),
      tone({ freq: 55, dur: 0.48, type: 'sine', gain: 0.28, slide: -12, attack: 0.006, drive: 0.35, delay }),
      tone({ freq: N.E3, dur: 0.34, type: 'sawtooth', gain: 0.14, slide: -18, lpf: 1280, lpfEnd: 340, wet: 0.4, delay: delay + 0.045 }),
      noise({ dur: 0.34, gain: 0.25, band: 380, bandEnd: 85, filterType: 'lowpass', kind: 'brown', wet: 0.28, drive: 0.35, delay }),
    ));
  }

  function playFenceSurge(delay) {
    // Seismic bastion EMP shockwave + triumphant neon discharge sweep
    return safe(() => layers(
      tone({ freq: 124, dur: 0.32, type: 'sine', gain: 0.31, slide: -84, attack: 0.002, drive: 0.42, delay }),
      noise({ dur: 0.28, gain: 0.25, band: 1350, bandEnd: 210, filterType: 'lowpass', kind: 'brown', wet: 0.3, delay }),
      tone({ freq: N.D5, dur: 0.22, type: 'sawtooth', gain: 0.16, slide: 295, lpf: 2400, lpfEnd: 920, wet: 0.4, delay: delay + 0.025 }),
      tone({ freq: N.A5, dur: 0.26, type: 'sine', gain: 0.18, slide: 295, wet: 0.46, delay: delay + 0.065 }),
    ));
  }

  function playCorpseExplode(delay) {
    // Deep wet sub-pop + filtered explosion + crackling debris tail
    return safe(() => layers(
      tone({ freq: 142, dur: 0.16, type: 'sine', gain: 0.25, slide: -98, attack: 0.002, drive: 0.35, delay }),
      noise({ dur: 0.17, gain: 0.23, band: 820, bandEnd: 180, filterType: 'lowpass', kind: 'brown', delay }),
      noise({ dur: 0.11, gain: 0.12, band: 2400, bandEnd: 1000, q: 1.1, kind: 'crackle', delay: delay + 0.03 }),
    ));
  }

  function playWaveHorde(delay) {
    // Ominous Cyberpunk cyber-siren fifth + industrial war drum
    return safe(() => layers(
      tone({ freq: 94, dur: 0.2, type: 'sine', gain: 0.26, slide: -52, attack: 0.003, drive: 0.35, delay }),
      tone({ freq: N.D3, dur: 0.28, type: 'sawtooth', gain: 0.19, slide: 18, attack: 0.02, lpf: 920, lpfEnd: 380, q: 1.5, wet: 0.4, delay }),
      tone({ freq: N.A3, dur: 0.34, type: 'sawtooth', gain: 0.17, slide: -16, attack: 0.02, lpf: 1120, lpfEnd: 460, q: 1.4, wet: 0.44, delay: delay + 0.12 }),
    ));
  }

  function playDraftReroll(delay) {
    // Holographic card deck refresh whoosh + dual neon chime
    return safe(() => layers(
      noise({ dur: 0.075, gain: 0.13, band: 1200, bandEnd: 3100, q: 1.3, kind: 'pink', wet: 0.22, delay }),
      tone({ freq: N.G5, dur: 0.055, type: 'triangle', gain: 0.16, slide: 150, wet: 0.28, delay }),
      tone({ freq: N.C6, dur: 0.085, type: 'sine', gain: 0.17, wet: 0.36, delay: delay + 0.042 }),
    ));
  }

  function playTargetingChange(delay) {
    // Tactical reticle HUD lock-on chirp
    return safe(() => layers(
      tone({ freq: N.A5, dur: 0.03, type: 'sine', gain: 0.12, attack: 0.0015, delay }),
      tone({ freq: N.D6, dur: 0.042, type: 'triangle', gain: 0.13, attack: 0.0015, wet: 0.24, delay: delay + 0.026 }),
    ));
  }

  function playNapalmBlast(delay) {
    // Heavy incendiary explosion: resonant sub-drop + deep filtered boom + crackling fiery debris tail
    return safe(() => layers(
      tone({ freq: 122, dur: 0.34, type: 'sine', gain: 0.32, slide: -90, attack: 0.002, wet: 0.22, drive: 0.48, delay }),
      noise({ dur: 0.4, gain: 0.28, band: 1550, bandEnd: 150, filterType: 'lowpass', kind: 'brown', wet: 0.28, drive: 0.35, delay }),
      noise({ dur: 0.26, gain: 0.16, band: 2800, bandEnd: 1250, q: 1.15, kind: 'crackle', wet: 0.2, delay: delay + 0.055 }),
    ));
  }

  function playArmoredCar(delay) {
    // Armored Cyber-APC: snarling V8/turbine growl + heavy air-horn fifth + asphalt rumble
    return safe(() => layers(
      tone({ freq: 64, dur: 0.32, type: 'sawtooth', gain: 0.23, slide: 62, lpf: 360, lpfEnd: 1080, q: 1.6, drive: 0.48, delay }),
      tone({ freq: N.D4, dur: 0.22, type: 'sawtooth', gain: 0.14, lpf: 1450, lpfEnd: 820, attack: 0.012, wet: 0.28, delay: delay + 0.035 }),
      tone({ freq: N.F4, dur: 0.22, type: 'sawtooth', gain: 0.12, lpf: 1450, lpfEnd: 820, attack: 0.012, wet: 0.28, delay: delay + 0.035 }),
      noise({ dur: 0.26, gain: 0.18, band: 420, bandEnd: 160, filterType: 'lowpass', kind: 'brown', delay }),
    ));
  }

  function playCryoBarrage(delay) {
    // Sub-zero cryo volley: glacial wind rush + shimmering crystalline harmonic cascade
    return safe(() => layers(
      noise({ dur: 0.22, gain: 0.16, band: 1600, bandEnd: 3800, q: 1.4, kind: 'white', wet: 0.32, delay }),
      tone({ freq: N.A5, dur: 0.13, type: 'sine', gain: 0.19, attack: 0.0025, wet: 0.42, delay }),
      tone({ freq: N.D6, dur: 0.15, type: 'triangle', gain: 0.17, attack: 0.0025, wet: 0.46, delay: delay + 0.034 }),
      tone({ freq: N.F6, dur: 0.18, type: 'sine', gain: 0.16, attack: 0.0025, wet: 0.5, delay: delay + 0.068 }),
    ));
  }

  function playOrbitalBeam(delay) {
    // High-energy laser / orbital cannon: capacitor charge sweep + detuned plasma beam hum + sizzle
    return safe(() => layers(
      tone({ freq: N.A4, dur: 0.095, type: 'sine', gain: 0.16, slide: 920, wet: 0.32, delay }),
      tone({ freq: N.D3, dur: 0.4, type: 'sawtooth', gain: 0.23, slide: -64, lpf: 1650, lpfEnd: 310, q: 2.1, wet: 0.32, drive: 0.42, delay: delay + 0.03 }),
      tone({ freq: detuneFreq(N.D3, 12), dur: 0.36, type: 'sawtooth', gain: 0.15, slide: -64, lpf: 1400, lpfEnd: 290, q: 1.8, wet: 0.32, delay: delay + 0.032 }),
      tone({ freq: N.D5, dur: 0.28, type: 'triangle', gain: 0.15, slide: -320, lpf: 2400, wet: 0.36, delay: delay + 0.035 }),
      noise({ dur: 0.26, gain: 0.16, band: 2800, bandEnd: 980, q: 1.25, kind: 'white', delay: delay + 0.03 }),
    ));
  }

  function playEmStrike(delay) {
    // High-voltage rail/lightning strike: thunder sub-snap + crackling plasma arc + voltage sweep
    return safe(() => layers(
      tone({ freq: 188, dur: 0.14, type: 'sine', gain: 0.24, slide: -138, attack: 0.002, drive: 0.38, delay }),
      noise({ dur: 0.13, gain: 0.22, band: 3400, bandEnd: 1100, q: 1.1, kind: 'crackle', wet: 0.26, delay }),
      tone({ freq: 1620, dur: 0.1, type: 'triangle', gain: 0.16, slide: -1140, lpf: 3000, lpfEnd: 780, delay }),
    ));
  }

  function playWallImmune(delay) {
    // Cyberpunk hex-aegis plasma shield deflect chord
    return safe(() => layers(
      tone({ freq: N.D5, dur: 0.15, type: 'sine', gain: 0.2, wet: 0.38, delay }),
      tone({ freq: N.A5, dur: 0.17, type: 'triangle', gain: 0.17, wet: 0.44, delay: delay + 0.026 }),
      tone({ freq: N.D6, dur: 0.2, type: 'sine', gain: 0.15, wet: 0.48, delay: delay + 0.056 }),
    ));
  }

  function playBulletSplit(delay) {
    return safe(() => tone({ freq: N.C6, dur: 0.042, type: 'sine', gain: 0.11, slide: 440, attack: 0.002, wet: 0.26, delay }));
  }

  function playCryoShatter(delay) {
    return safe(() => layers(
      tone({ freq: N.F6, dur: 0.095, type: 'sine', gain: 0.16, attack: 0.002, wet: 0.42, delay }),
      tone({ freq: N.A6, dur: 0.085, type: 'triangle', gain: 0.13, attack: 0.002, wet: 0.46, delay: delay + 0.018 }),
      noise({ dur: 0.085, gain: 0.16, band: 3400, q: 1.2, filterType: 'highpass', kind: 'crackle', delay }),
    ));
  }

  function playLeap(delay) {
    return safe(() => tone({ freq: 440, dur: 0.048, type: 'triangle', gain: 0.15, slide: 240, lpf: 1650, delay }));
  }

  function playSplit(delay) {
    return safe(() => tone({ freq: 680, dur: 0.038, type: 'triangle', gain: 0.14, slide: -210, lpf: 1550, delay }));
  }

  function playMend(delay) {
    return safe(() => tone({ freq: N.G4, dur: 0.06, type: 'sine', gain: 0.14, slide: 165, wet: 0.24, delay }));
  }

  function playPhase(desc, delay) {
    return safe(() => {
      const faded = !!desc && desc.phased === true;
      return tone({
        freq: faded ? N.A5 : N.F5,
        dur: 0.04,
        type: 'sine',
        gain: 0.12,
        slide: faded ? -160 : 95,
        wet: 0.24,
        delay,
      });
    });
  }

  // -------------------------------------------------------------------------
  // Active Skills, Popups, Supply Drops, Wall Skills & Direct UI SFX
  // -------------------------------------------------------------------------

  function playDeflect(delay = 0) {
    // High-velocity titanium armor ricochet ping
    return safe(() => layers(
      tone({ freq: N.A5, dur: 0.095, type: 'triangle', gain: 0.2, slide: 920, attack: 0.002, wet: 0.36, delay }),
      tone({ freq: N.E6, dur: 0.08, type: 'sine', gain: 0.15, slide: 380, attack: 0.002, wet: 0.4, delay: delay + 0.014 }),
    ));
  }

  function playPopup(desc, delay = 0) {
    const tag = desc.tag || '';
    return safe(() => {
      if (tag === 'instakill') {
        // Seismic crimson sub-drop + monowire slash!
        return layers(
          tone({ freq: 106, dur: 0.36, type: 'sine', gain: 0.34, slide: -72, attack: 0.002, drive: 0.48, delay }),
          noise({ dur: 0.17, gain: 0.25, band: 3800, bandEnd: 880, q: 1.5, kind: 'crackle', wet: 0.34, delay }),
          tone({ freq: N.D6, dur: 0.17, type: 'triangle', gain: 0.21, slide: -580, wet: 0.42, delay: delay + 0.018 }),
        );
      }
      if (tag === 'teleport') {
        // Sci-fi dimensional phase-warp whoosh
        return layers(
          tone({ freq: 300, dur: 0.19, type: 'sine', gain: 0.2, slide: 820, wet: 0.42, delay }),
          tone({ freq: 920, dur: 0.17, type: 'triangle', gain: 0.16, slide: -520, wet: 0.46, delay: delay + 0.065 }),
          noise({ dur: 0.17, gain: 0.13, band: 1200, bandEnd: 3600, q: 1.6, kind: 'pink', wet: 0.34, delay }),
        );
      }
      if (tag === 'frozen') {
        return playCryoShatter(delay);
      }
      if (tag === 'paralyze') {
        return layers(
          noise({ dur: 0.085, gain: 0.19, band: 3100, bandEnd: 1150, q: 1.15, kind: 'crackle', delay }),
          tone({ freq: 1380, dur: 0.075, type: 'triangle', gain: 0.15, slide: -840, lpf: 2800, delay }),
        );
      }
      if (tag === 'shield_break') {
        return layers(
          noise({ dur: 0.13, gain: 0.23, band: 2800, q: 1.0, filterType: 'highpass', kind: 'crackle', wet: 0.32, delay }),
          tone({ freq: N.A5, dur: 0.12, type: 'triangle', gain: 0.2, slide: 440, wet: 0.38, delay }),
          tone({ freq: N.D6, dur: 0.14, type: 'sine', gain: 0.18, wet: 0.42, delay: delay + 0.028 }),
        );
      }
      if (tag === 'wall_immune') {
        return playWallImmune(delay);
      }
      if (tag === 'deflect') {
        return playDeflect(delay);
      }
      if (tag === 'throw_interrupted' || tag === 'vulnerable_hit') {
        return layers(
          tone({ freq: 620, dur: 0.06, type: 'sine', gain: 0.12, delay }),
          tone({ freq: 930, dur: 0.10, type: 'triangle', gain: 0.12, delay: delay + 0.06 }),
        );
      }
      if (tag === 'immune' || tag === 'resist' || tag === 'armor_resist') {
        // Metallic muted armor clink
        return layers(
          tone({ freq: 1320, dur: 0.045, type: 'triangle', gain: 0.12, slide: -400, lpf: 2100, attack: 0.002, delay }),
          tone({ freq: 520, dur: 0.04, type: 'sine', gain: 0.09, slide: -120, delay }),
        );
      }
      if (tag === 'enrage') {
        return layers(
          tone({ freq: 118, dur: 0.24, type: 'sawtooth', gain: 0.21, slide: -38, lpf: 720, lpfEnd: 240, wet: 0.3, drive: 0.35, delay }),
          noise({ dur: 0.19, gain: 0.19, band: 460, bandEnd: 130, filterType: 'lowpass', kind: 'brown', delay }),
        );
      }
      if (tag === 'heal') {
        return tone({ freq: N.G5, dur: 0.095, type: 'sine', gain: 0.14, slide: 220, wet: 0.32, delay });
      }
      return tone({ freq: N.E6, dur: 0.055, type: 'triangle', gain: 0.13, attack: 0.002, wet: 0.26, delay });
    });
  }

  function playSkillCast(desc, delay = 0) {
    const sk = desc.skillId || '';
    const evolved = desc.evolved === true;
    return safe(() => {
      switch (sk) {
        case 'thermobaric':
          // Thermobaric rocket launch + concussive fireball blast + ember crackle
          return layers(
            tone({ freq: 148, dur: 0.22, type: 'sine', gain: 0.26, slide: -96, attack: 0.002, drive: 0.42, delay }),
            noise({ dur: 0.24, gain: 0.24, band: 1150, bandEnd: 200, filterType: 'lowpass', kind: 'brown', wet: 0.26, delay }),
            noise({ dur: 0.14, gain: 0.13, band: 2800, bandEnd: 1200, q: 1.2, kind: 'crackle', delay: delay + 0.04 }),
          );
        case 'dry_ice':
          return playCryoBarrage(delay);
        case 'electro_pierce':
          return playEmStrike(delay);
        case 'armored_car':
          return playArmoredCar(delay);
        case 'high_energy_ray':
        case 'guided_laser':
          return playOrbitalBeam(delay);
        case 'fuel_bomb':
          return playNapalmBlast(delay);
        case 'cyclone':
          // Swirling resonant vortex wind filter + Doppler harmonic sweep
          return layers(
            noise({ dur: 0.38, gain: 0.23, band: 360, bandEnd: 2150, q: 2.3, kind: 'pink', wet: 0.38, delay }),
            tone({ freq: 230, dur: 0.32, type: 'sine', gain: 0.15, slide: 410, wet: 0.36, delay }),
            noise({ dur: 0.24, gain: 0.12, band: 1900, bandEnd: 680, q: 1.8, kind: 'white', delay: delay + 0.08 }),
          );
        case 'ice_storm':
          // Howling arctic blizzard sweep + sparkling ice crystal chimes
          return layers(
            noise({ dur: 0.36, gain: 0.21, band: 1250, bandEnd: 3800, q: 1.6, kind: 'white', wet: 0.38, delay }),
            tone({ freq: N.D6, dur: 0.17, type: 'sine', gain: 0.17, wet: 0.46, delay }),
            tone({ freq: N.A6, dur: 0.2, type: 'triangle', gain: 0.15, wet: 0.48, delay: delay + 0.045 }),
          );
        case 'arc_electron':
          // Bouncing high-voltage plasma arc cascade
          return layers(
            noise({ dur: 0.14, gain: 0.2, band: 3400, bandEnd: 1350, q: 1.2, kind: 'crackle', wet: 0.28, delay }),
            tone({ freq: N.A5, dur: 0.075, type: 'triangle', gain: 0.16, slide: 460, delay }),
            tone({ freq: N.E6, dur: 0.09, type: 'sine', gain: 0.14, slide: -420, wet: 0.3, delay: delay + 0.04 }),
          );
        case 'air_blade':
          // Razor-sharp pressurized wind crescent swoosh
          return layers(
            noise({ dur: 0.2, gain: 0.22, band: 2600, bandEnd: 620, q: 1.8, kind: 'white', wet: 0.3, delay }),
            tone({ freq: N.G5, dur: 0.15, type: 'triangle', gain: 0.16, slide: -380, lpf: 2600, wet: 0.28, delay }),
          );
        case 'airstrike':
          // Descending ordnance whistle + seismic nuke/carpet sub-drop + roaring debris tail!
          return layers(
            tone({ freq: 960, dur: 0.22, type: 'sine', gain: 0.16, slide: -620, wet: 0.34, delay }),
            tone({ freq: evolved ? 76 : 108, dur: evolved ? 0.5 : 0.36, type: 'sine', gain: evolved ? 0.36 : 0.3, slide: -62, attack: 0.002, drive: 0.54, delay: delay + 0.13 }),
            noise({ dur: evolved ? 0.48 : 0.36, gain: evolved ? 0.3 : 0.25, band: 1100, bandEnd: 130, filterType: 'lowpass', kind: 'brown', wet: 0.34, drive: 0.38, delay: delay + 0.13 }),
            noise({ dur: 0.28, gain: 0.16, band: 2600, bandEnd: 880, q: 1.1, kind: 'crackle', delay: delay + 0.2 }),
          );
        case 'drone':
          // Quad-rotor cyber-drone turbine hum + tactical target-lock dual chirp
          return layers(
            tone({ freq: 270, dur: 0.24, type: 'sawtooth', gain: 0.12, slide: 170, lpf: 1350, lpfEnd: 2100, q: 1.4, delay }),
            tone({ freq: N.D6, dur: 0.052, type: 'sine', gain: 0.14, attack: 0.002, wet: 0.28, delay: delay + 0.036 }),
            tone({ freq: N.A6, dur: 0.068, type: 'sine', gain: 0.13, attack: 0.002, wet: 0.32, delay: delay + 0.082 }),
          );
        default:
          return layers(
            tone({ freq: N.A5, dur: 0.1, type: 'triangle', gain: 0.16, slide: 180, wet: 0.28, delay }),
            noise({ dur: 0.06, gain: 0.11, band: 1800, bandEnd: 820, q: 1.2, kind: 'pink', delay }),
          );
      }
    });
  }

  function playEliteDrop(desc, delay = 0) {
    // Celebratory Cyberpunk Supply Drop Hologram Fanfare!
    const rolls = Number(desc?.rolls) || 1;
    return safe(() => layers(
      tone({ freq: N.D5, dur: 0.11, type: 'triangle', gain: 0.21, wet: 0.36, delay }),
      tone({ freq: N.Fs5, dur: 0.11, type: 'triangle', gain: 0.22, wet: 0.38, delay: delay + 0.055 }),
      tone({ freq: N.A5, dur: 0.14, type: 'triangle', gain: 0.23, wet: 0.42, delay: delay + 0.11 }),
      tone({ freq: N.D6, dur: rolls >= 3 ? 0.28 : 0.22, type: 'sine', gain: 0.25, wet: 0.5, delay: delay + 0.165 }),
      rolls >= 5 ? tone({ freq: N.Fs6, dur: 0.32, type: 'sine', gain: 0.21, wet: 0.54, delay: delay + 0.225 }) : false,
    ));
  }

  function playWallSkill(desc, delay = 0) {
    const id = desc.wallSkillId || '';
    if (id === 'shockwave') return playFenceSurge(delay);
    if (id === 'fire_moat') return playNapalmBlast(delay);
    if (id === 'electric_fence') return playEmStrike(delay);
    if (id === 'warp_counter') return playPopup({ tag: 'teleport' }, delay);
    if (id === 'deflect_ranged') return playDeflect(delay);
    if (id === 'frag_mines') {
      return safe(() => layers(
        noise({ dur: 0.03, gain: 0.12, band: 3200, q: 1.5, kind: 'crackle', delay }),
        tone({ freq: 132, dur: 0.22, type: 'sine', gain: 0.26, slide: -88, attack: 0.002, drive: 0.38, delay: delay + 0.025 }),
        noise({ dur: 0.2, gain: 0.22, band: 1200, bandEnd: 240, filterType: 'lowpass', kind: 'pink', delay: delay + 0.025 }),
      ));
    }
    if (id === 'interceptor_missile') {
      return safe(() => layers(
        tone({ freq: N.D6, dur: 0.045, type: 'sine', gain: 0.13, slide: 260, wet: 0.24, delay }),
        noise({ dur: 0.18, gain: 0.19, band: 1800, bandEnd: 520, q: 1.1, kind: 'pink', wet: 0.24, delay: delay + 0.02 }),
        tone({ freq: 190, dur: 0.15, type: 'sawtooth', gain: 0.14, slide: 140, lpf: 1200, delay: delay + 0.02 }),
      ));
    }
    if (id === 'repair_drone') {
      return safe(() => layers(
        tone({ freq: N.D5, dur: 0.13, type: 'sine', gain: 0.17, slide: 190, wet: 0.36, delay }),
        tone({ freq: N.A5, dur: 0.18, type: 'triangle', gain: 0.16, wet: 0.4, delay: delay + 0.055 }),
      ));
    }
    return playWallImmune(delay);
  }

  function playWaveStart(desc, delay = 0) {
    if (desc.isBossWave) return playBoss({ approach: true }, delay);
    if (desc.isEliteWave) return playWaveHorde(delay);
    return safe(() => layers(
      tone({ freq: N.D4, dur: 0.12, type: 'triangle', gain: 0.12, slide: 75, lpf: 1600, wet: 0.28, delay }),
      tone({ freq: N.A4, dur: 0.11, type: 'sine', gain: 0.11, slide: 110, wet: 0.3, delay: delay + 0.03 }),
    ));
  }

  // -------------------------------------------------------------------------
  // Wave-1 Hyper-Addictive Tactile Reload, Overdrive, Streak, Reaction & Meta SFX
  // (100% non-square warm analog synthesis, polyphony-capped & reduced-motion safe)
  // -------------------------------------------------------------------------

  function rarityRankOf(input) {
    let raw = input;
    if (raw && typeof raw === 'object') {
      raw = raw.rarity ?? raw.bestRarity ?? raw.itemRarity ?? raw.quality ?? raw.tier;
    }
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(0, Math.min(6, Math.round(raw)));
    }
    if (typeof raw === 'string') {
      const key = raw.trim().toLowerCase();
      if (Object.prototype.hasOwnProperty.call(RARITY_RANK, key)) return RARITY_RANK[key];
    }
    return RARITY_RANK.rare;
  }

  function playReloadStartCue(desc, delay = 0) {
    // Tactile cyber-carbine mag release: crisp metallic catch click + subtle downward mechanical slide
    return safe(() => layers(
      noise({ dur: 0.022, gain: 0.14, band: 3400, bandEnd: 1800, q: 2.2, kind: 'crackle', attack: 0.001, delay }),
      tone({ freq: 540, dur: 0.068, type: 'triangle', gain: 0.13, slide: -290, lpf: 1900, lpfEnd: 620, q: 1.4, attack: 0.002, delay: delay + 0.012 }),
      tone({ freq: 210, dur: 0.052, type: 'sine', gain: 0.11, slide: -85, attack: 0.002, wet: 0.14, delay: delay + 0.022 }),
    ));
  }

  function playReloadDoneCue(desc, delay = 0) {
    // Snappy bolt-rack double-clack + bright ready harmonic ping (zero square waves!)
    return safe(() => layers(
      noise({ dur: 0.024, gain: 0.16, band: 2600, bandEnd: 1100, q: 1.8, kind: 'crackle', attack: 0.001, delay }),
      tone({ freq: 290, dur: 0.036, type: 'triangle', gain: 0.15, slide: -135, lpf: 1450, attack: 0.0015, delay }),
      noise({ dur: 0.028, gain: 0.19, band: 3100, bandEnd: 1350, q: 2.0, kind: 'crackle', attack: 0.001, drive: 0.22, delay: delay + 0.052 }),
      tone({ freq: 195, dur: 0.042, type: 'sine', gain: 0.18, slide: -95, attack: 0.0015, drive: 0.25, delay: delay + 0.052 }),
      tone({ freq: N.A5, dur: 0.11, type: 'sine', gain: 0.16, slide: 295, attack: 0.002, wet: 0.36, delay: delay + 0.078 }),
    ));
  }

  function playOverdriveReadyCue(desc, delay = 0) {
    // Shimmering high-tech capacitor-charged chime signaling Overdrive is primed
    return safe(() => layers(
      tone({ freq: N.D5, dur: 0.14, type: 'sine', gain: 0.14, slide: 587, attack: 0.015, wet: 0.34, delay }),
      noise({ dur: 0.07, gain: 0.1, band: 2600, bandEnd: 5200, q: 1.8, kind: 'white', wet: 0.28, delay: delay + 0.04 }),
      tone({ freq: N.A5, dur: 0.16, type: 'triangle', gain: 0.19, attack: 0.002, wet: 0.44, delay: delay + 0.075 }),
      tone({ freq: N.D6, dur: 0.26, type: 'sine', gain: 0.22, attack: 0.002, wet: 0.54, delay: delay + 0.125 }),
    ));
  }

  function playOverdriveStartCue(desc, delay = 0) {
    // Jaw-dropping Cyberpunk sub-bass drop + rising detuned hypersaw swell + shockwave whoosh!
    boostBgmHype(5.0);
    return safe(() => layers(
      tone({ freq: 118, dur: 0.46, type: 'sine', gain: 0.36, slide: -84, attack: 0.002, drive: 0.58, delay }),
      noise({ dur: 0.38, gain: 0.28, band: 1650, bandEnd: 160, filterType: 'lowpass', kind: 'brown', wet: 0.36, drive: 0.38, delay }),
      noise({ dur: 0.3, gain: 0.16, band: 900, bandEnd: 4200, q: 1.5, kind: 'pink', wet: 0.34, delay: delay + 0.02 }),
      tone({ freq: detuneFreq(N.D3, -11), dur: 0.42, type: 'sawtooth', gain: 0.17, slide: N.D3, lpf: 620, lpfEnd: 3800, q: 2.2, attack: 0.025, wet: 0.4, drive: 0.36, delay: delay + 0.02 }),
      tone({ freq: detuneFreq(N.D3, 11), dur: 0.42, type: 'sawtooth', gain: 0.17, slide: N.D3, lpf: 620, lpfEnd: 3800, q: 2.2, attack: 0.025, wet: 0.4, drive: 0.36, delay: delay + 0.022 }),
      tone({ freq: N.A4, dur: 0.32, type: 'triangle', gain: 0.18, slide: N.A4, lpf: 3200, attack: 0.015, wet: 0.46, delay: delay + 0.06 }),
      tone({ freq: N.D6, dur: 0.36, type: 'sine', gain: 0.22, attack: 0.004, wet: 0.56, delay: delay + 0.145 }),
    ));
  }

  function playComboMilestoneCue(desc, delay = 0) {
    // Escalating neon synth harmonic chord ascending in pitch across 10x -> 25x -> 50x -> 100x -> 150x+!
    const rawCount = Number(desc?.count ?? desc?.combo ?? desc?.milestone ?? desc?.streak ?? 10);
    const count = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 10;
    const tier = count >= 150 ? 4 : (count >= 100 ? 3 : (count >= 50 ? 2 : (count >= 25 ? 1 : 0)));
    if (tier >= 1) boostBgmHype(tier >= 3 ? 3.5 : 2.4);

    const chords = [
      [N.D5, N.F5, N.A5],                // 10x: crisp Dm lift
      [N.F5, N.A5, N.C6],                // 25x: soaring Fmaj shimmer
      [N.G5, N.B5, N.D6, N.G6],          // 50x: electric G-major rampage
      [N.A5, N.Cs6, N.E6, N.A6],         // 100x: godlike A-major climax
      [N.D6, N.Fs6, N.A6, N.D7],         // 150x+: transcendent D-major apex
    ];
    const beds = [0, N.F3, N.G3, N.A3, N.D4];
    const notes = chords[tier];
    const bed = beds[tier];

    return safe(() => {
      const results = [];
      if (tier >= 3) {
        results.push(tone({ freq: tier >= 4 ? 98 : 114, dur: 0.24, type: 'sine', gain: 0.25, slide: -64, attack: 0.002, drive: 0.4, delay }));
      }
      if (bed > 0) {
        results.push(tone({
          freq: bed,
          dur: 0.28 + tier * 0.04,
          type: 'sawtooth',
          gain: 0.13 + tier * 0.012,
          lpf: 1400 + tier * 360,
          lpfEnd: 680 + tier * 140,
          q: 1.4,
          wet: 0.36,
          drive: tier >= 2 ? 0.28 : 0.14,
          delay,
        }));
      }
      if (tier >= 2) {
        results.push(noise({ dur: 0.13, gain: 0.11, band: 2200, bandEnd: 4600, q: 1.5, kind: 'white', wet: 0.32, delay }));
      }
      for (let i = 0; i < notes.length; i++) {
        const isLast = i === notes.length - 1;
        results.push(tone({
          freq: notes[i],
          dur: isLast ? 0.24 + tier * 0.04 : 0.12 + tier * 0.015,
          type: isLast ? 'sine' : 'triangle',
          gain: (isLast ? 0.22 : 0.18) + tier * 0.01,
          attack: 0.0025,
          wet: 0.36 + i * 0.05,
          delay: delay + i * 0.044,
        }));
      }
      return layers(...results);
    });
  }

  function playEvolutionCue(desc, delay = 0) {
    // Heroic triumphant Cyberpunk power-chord fanfare for Tier-3 Evolutions & Combo Awakenings
    return safe(() => layers(
      tone({ freq: 112, dur: 0.28, type: 'sine', gain: 0.28, slide: -64, attack: 0.002, drive: 0.44, delay }),
      noise({ dur: 0.19, gain: 0.15, band: 1600, bandEnd: 4600, q: 1.5, kind: 'white', wet: 0.36, delay }),
      tone({ freq: detuneFreq(N.D4, -8), dur: 0.44, type: 'sawtooth', gain: 0.16, lpf: 2200, lpfEnd: 980, q: 1.6, attack: 0.006, wet: 0.42, drive: 0.34, delay: delay + 0.02 }),
      tone({ freq: detuneFreq(N.A4, 8), dur: 0.44, type: 'sawtooth', gain: 0.15, lpf: 2600, lpfEnd: 1150, q: 1.5, attack: 0.008, wet: 0.44, drive: 0.3, delay: delay + 0.025 }),
      tone({ freq: N.Fs5, dur: 0.24, type: 'triangle', gain: 0.21, attack: 0.003, wet: 0.48, delay: delay + 0.065 }),
      tone({ freq: N.D6, dur: 0.42, type: 'sine', gain: 0.26, attack: 0.003, wet: 0.58, delay: delay + 0.125 }),
    ));
  }

  function playFireTornadoCue(desc, delay = 0) {
    // Triumphant Cyberpunk power-chord fanfare fused with swirling vortex flame ignition roar
    return safe(() => layers(
      noise({ dur: 0.44, gain: 0.26, band: 340, bandEnd: 2400, q: 2.2, kind: 'pink', wet: 0.38, drive: 0.36, delay }),
      noise({ dur: 0.28, gain: 0.16, band: 2600, bandEnd: 1100, q: 1.2, kind: 'crackle', wet: 0.28, delay: delay + 0.045 }),
      tone({ freq: 128, dur: 0.34, type: 'sine', gain: 0.29, slide: -84, attack: 0.002, drive: 0.48, delay }),
      tone({ freq: N.D4, dur: 0.4, type: 'sawtooth', gain: 0.17, lpf: 920, lpfEnd: 3100, q: 2.0, attack: 0.01, wet: 0.42, drive: 0.36, delay: delay + 0.03 }),
      tone({ freq: N.A4, dur: 0.32, type: 'sawtooth', gain: 0.15, lpf: 2400, lpfEnd: 1100, attack: 0.006, wet: 0.44, delay: delay + 0.065 }),
      tone({ freq: N.D6, dur: 0.34, type: 'triangle', gain: 0.21, attack: 0.004, wet: 0.54, delay: delay + 0.115 }),
    ));
  }

  function playReactionCue(desc, delay = 0) {
    const kind = typeof desc?.reaction === 'string' ? desc.reaction.trim().toLowerCase() : '';
    return safe(() => {
      if (kind === 'steam') {
        // Thermal Shock (Fire + Frost): pressurized steam boiler thump + violent steam hiss + thermal sweep
        return layers(
          tone({ freq: 148, dur: 0.14, type: 'sine', gain: 0.25, slide: -92, attack: 0.002, drive: 0.36, delay }),
          noise({ dur: 0.22, gain: 0.24, band: 3400, bandEnd: 1250, q: 1.4, kind: 'white', wet: 0.32, delay }),
          tone({ freq: N.A5, dur: 0.11, type: 'sine', gain: 0.16, slide: 340, attack: 0.003, wet: 0.38, delay: delay + 0.015 }),
        );
      }
      if (kind === 'catalyst') {
        // Overload (Electric + Burn): sub-boom + crackling high-voltage arc zap + plasma whip
        return layers(
          tone({ freq: 136, dur: 0.19, type: 'sine', gain: 0.28, slide: -94, attack: 0.002, drive: 0.48, delay }),
          noise({ dur: 0.14, gain: 0.24, band: 3200, bandEnd: 1100, q: 1.15, kind: 'crackle', wet: 0.28, drive: 0.3, delay }),
          tone({ freq: N.E6, dur: 0.1, type: 'sawtooth', gain: 0.16, slide: -920, lpf: 3400, lpfEnd: 820, q: 1.6, wet: 0.3, delay }),
          tone({ freq: N.A5, dur: 0.09, type: 'triangle', gain: 0.15, slide: 460, wet: 0.36, delay: delay + 0.032 }),
        );
      }
      if (kind === 'shatter') {
        // Cryo Shatter (Heavy/Explosive + Frozen): ice-fracture thud + shard burst + crystalline cascade
        return layers(
          tone({ freq: 162, dur: 0.11, type: 'sine', gain: 0.23, slide: -108, attack: 0.002, drive: 0.32, delay }),
          noise({ dur: 0.16, gain: 0.22, band: 3800, bandEnd: 1900, q: 1.3, filterType: 'highpass', kind: 'crackle', wet: 0.34, delay }),
          tone({ freq: N.D6, dur: 0.11, type: 'sine', gain: 0.18, attack: 0.002, wet: 0.44, delay }),
          tone({ freq: N.Fs6, dur: 0.11, type: 'triangle', gain: 0.16, attack: 0.002, wet: 0.48, delay: delay + 0.024 }),
          tone({ freq: N.A6, dur: 0.14, type: 'sine', gain: 0.15, attack: 0.002, wet: 0.52, delay: delay + 0.05 }),
        );
      }
      return layers(
        tone({ freq: 150, dur: 0.13, type: 'sine', gain: 0.22, slide: -85, attack: 0.002, drive: 0.32, delay }),
        noise({ dur: 0.12, gain: 0.18, band: 2200, bandEnd: 900, q: 1.2, kind: 'pink', wet: 0.26, delay }),
        tone({ freq: N.D6, dur: 0.1, type: 'triangle', gain: 0.16, slide: 220, wet: 0.36, delay: delay + 0.018 }),
      );
    });
  }

  function playTelegraphCue(desc, delay = 0) {
    // Tense brief cyber-radar warning chirp before Boss charges, barrages, or burrower surfacing
    const kind = typeof desc?.kind === 'string'
      ? desc.kind.trim().toLowerCase()
      : (typeof desc?.fieldKind === 'string' ? desc.fieldKind.trim().toLowerCase() : 'charge');
    const isSurface = kind === 'surface';
    const isBarrage = kind === 'barrage';
    return safe(() => layers(
      tone({
        freq: isSurface ? 155 : (isBarrage ? N.A5 : N.G5),
        dur: 0.055,
        type: 'triangle',
        gain: 0.16,
        slide: isSurface ? 95 : 140,
        lpf: 2800,
        attack: 0.002,
        wet: 0.3,
        delay,
      }),
      tone({
        freq: isSurface ? N.F5 : (isBarrage ? N.Eb6 : N.Bb5),
        dur: 0.072,
        type: 'sine',
        gain: 0.18,
        slide: isSurface ? -90 : 120,
        attack: 0.002,
        wet: 0.38,
        delay: delay + 0.068,
      }),
      noise({
        dur: 0.042,
        gain: 0.095,
        band: isSurface ? 520 : (isBarrage ? 3100 : 2800),
        bandEnd: isSurface ? 180 : (isBarrage ? 4600 : 4200),
        q: 2.0,
        kind: isSurface ? 'brown' : 'white',
        delay,
      }),
    ));
  }

  function playCrateOpenCue(desc, delay = 0) {
    // Escalating suspense riser + sparkling rarity payoff chord scaling across common..supreme!
    const rank = rarityRankOf(desc);
    const riserFreq = 260 + rank * 58;
    const riserSlide = 240 + rank * 125;
    const riserDur = 0.14 + rank * 0.022;
    const payoffAt = delay + riserDur - 0.015;

    const payoffChords = [
      [N.D5, N.A5],                              // 0 common
      [N.D5, N.F5, N.A5],                        // 1 fine
      [N.D5, N.G5, N.Bb5],                       // 2 rare
      [N.F5, N.A5, N.C6, N.E6],                  // 3 epic
      [N.D5, N.Fs5, N.A5, N.Fs6],                // 4 legendary
      [N.A5, N.D6, N.Fs6, N.A6],                 // 5 mythic
      [N.A5, N.Cs6, N.E6, N.A6, N.D7],           // 6 supreme
    ];
    const chord = payoffChords[rank] || payoffChords[2];

    return safe(() => {
      const results = [
        // Suspense riser
        tone({
          freq: riserFreq,
          dur: riserDur,
          type: rank >= 4 ? 'sawtooth' : 'triangle',
          gain: 0.13 + rank * 0.012,
          slide: riserSlide,
          lpf: 900 + rank * 220,
          lpfEnd: 2600 + rank * 480,
          q: 1.5,
          attack: 0.015,
          wet: 0.34,
          delay,
        }),
      ];
      if (rank >= 2) {
        results.push(noise({
          dur: riserDur,
          gain: 0.08 + rank * 0.012,
          band: 1100 + rank * 220,
          bandEnd: 3400 + rank * 500,
          q: 1.4,
          kind: rank >= 5 ? 'white' : 'pink',
          wet: 0.3,
          delay,
        }));
      }
      if (rank >= 4) {
        results.push(tone({
          freq: rank >= 6 ? 96 : (rank === 5 ? 104 : 112),
          dur: 0.28 + (rank - 4) * 0.06,
          type: 'sine',
          gain: 0.24 + (rank - 4) * 0.03,
          slide: -62,
          attack: 0.002,
          drive: 0.42,
          delay: payoffAt,
        }));
      }
      if (rank >= 5) {
        results.push(tone({
          freq: detuneFreq(N.D4, rank >= 6 ? -8 : 0),
          dur: 0.38,
          type: 'sawtooth',
          gain: 0.15,
          lpf: 2400,
          lpfEnd: 960,
          q: 1.5,
          wet: 0.42,
          drive: 0.3,
          delay: payoffAt,
        }));
      }
      if (rank >= 6) {
        results.push(noise({
          dur: 0.18,
          gain: 0.13,
          band: 4200,
          bandEnd: 2600,
          q: 1.3,
          filterType: 'highpass',
          kind: 'crackle',
          wet: 0.44,
          delay: payoffAt + 0.02,
        }));
      }
      for (let i = 0; i < chord.length; i++) {
        const isLast = i === chord.length - 1;
        results.push(tone({
          freq: chord[i],
          dur: isLast ? 0.26 + rank * 0.035 : 0.14 + rank * 0.015,
          type: isLast ? 'sine' : 'triangle',
          gain: (isLast ? 0.22 : 0.18) + rank * 0.008,
          attack: 0.0025,
          wet: 0.38 + Math.min(0.2, i * 0.045),
          delay: payoffAt + i * 0.042,
        }));
      }
      return layers(...results);
    });
  }

  function playMissionClaimCue(desc, delay = 0) {
    // Crisp rewarding 3-note neon synth arpeggio + micro confirmation spark
    return safe(() => layers(
      noise({ dur: 0.02, gain: 0.09, band: 3400, q: 1.8, kind: 'crackle', attack: 0.001, delay }),
      tone({ freq: N.D5, dur: 0.1, type: 'triangle', gain: 0.2, attack: 0.002, wet: 0.34, delay }),
      tone({ freq: N.A5, dur: 0.12, type: 'triangle', gain: 0.22, attack: 0.002, wet: 0.4, delay: delay + 0.058 }),
      tone({ freq: N.D6, dur: 0.24, type: 'sine', gain: 0.25, attack: 0.002, wet: 0.52, delay: delay + 0.118 }),
    ));
  }

  function playEquipCue(desc, delay = 0) {
    // Weighty metallic cyberware lock-in click + titanium seating thud + neural confirm ping
    return safe(() => layers(
      tone({ freq: 145, dur: 0.075, type: 'sine', gain: 0.25, slide: -87, attack: 0.0015, drive: 0.38, delay }),
      noise({ dur: 0.028, gain: 0.18, band: 2800, bandEnd: 950, q: 1.9, kind: 'crackle', attack: 0.001, delay }),
      tone({ freq: 420, dur: 0.042, type: 'triangle', gain: 0.17, slide: -210, lpf: 1950, attack: 0.0015, delay: delay + 0.036 }),
      tone({ freq: N.A5, dur: 0.095, type: 'sine', gain: 0.15, slide: 180, attack: 0.002, wet: 0.32, delay: delay + 0.056 }),
    ));
  }

  // Direct UI SFX Helper Methods (safe when muted or before unlock)
  function canDirectSfx() {
    return alive && enabled === true && context && context.state === 'running' && master;
  }

  function playUiClick() {
    if (!canDirectSfx()) return false;
    return playUi({ cue: 'ui' }, 0);
  }

  function playUpgrade() {
    if (!canDirectSfx()) return false;
    // Metallic cyberware equip clank + uplifting neon triad
    return safe(() => layers(
      noise({ dur: 0.028, gain: 0.13, band: 2900, bandEnd: 1100, q: 1.6, kind: 'crackle', attack: 0.001, delay: 0 }),
      tone({ freq: 165, dur: 0.055, type: 'sine', gain: 0.18, slide: -75, attack: 0.0015, delay: 0 }),
      tone({ freq: N.D5, dur: 0.095, type: 'triangle', gain: 0.2, attack: 0.002, wet: 0.34, delay: 0.015 }),
      tone({ freq: N.A5, dur: 0.12, type: 'triangle', gain: 0.21, attack: 0.002, wet: 0.38, delay: 0.068 }),
      tone({ freq: N.D6, dur: 0.2, type: 'sine', gain: 0.23, attack: 0.002, wet: 0.48, delay: 0.12 }),
    ));
  }

  function playGemSynth() {
    if (!canDirectSfx()) return false;
    // Shimmering crystalline 5-to-1 cyber-core gem fusion arpeggio
    return safe(() => layers(
      tone({ freq: N.F5, dur: 0.11, type: 'sine', gain: 0.18, wet: 0.42, delay: 0 }),
      tone({ freq: N.A5, dur: 0.12, type: 'sine', gain: 0.19, wet: 0.44, delay: 0.048 }),
      tone({ freq: N.C6, dur: 0.13, type: 'triangle', gain: 0.2, wet: 0.46, delay: 0.096 }),
      tone({ freq: N.F6, dur: 0.26, type: 'sine', gain: 0.23, wet: 0.54, delay: 0.145 }),
      tone({ freq: N.A6, dur: 0.24, type: 'sine', gain: 0.17, wet: 0.56, delay: 0.195 }),
    ));
  }

  function playRouletteTick() {
    if (!canDirectSfx()) return false;
    return safe(() => layers(
      tone({ freq: N.A5, dur: 0.026, type: 'triangle', gain: 0.14, slide: 160, attack: 0.0015, delay: 0 }),
      noise({ dur: 0.016, gain: 0.095, band: 3100, q: 1.6, kind: 'crackle', delay: 0 }),
    ));
  }

  function playRouletteJackpot(rolls = 5) {
    if (!canDirectSfx()) return false;
    return safe(() => layers(
      tone({ freq: N.D5, dur: 0.11, type: 'sawtooth', gain: 0.17, lpf: 2600, wet: 0.36, delay: 0 }),
      tone({ freq: N.Fs5, dur: 0.11, type: 'triangle', gain: 0.22, wet: 0.38, delay: 0.06 }),
      tone({ freq: N.A5, dur: 0.12, type: 'triangle', gain: 0.24, wet: 0.42, delay: 0.12 }),
      tone({ freq: N.D6, dur: 0.34, type: 'sine', gain: 0.27, wet: 0.52, delay: 0.185 }),
      rolls >= 3 ? tone({ freq: N.A6, dur: 0.36, type: 'sine', gain: 0.2, wet: 0.56, delay: 0.245 }) : false,
      rolls >= 5 ? tone({ freq: N.D3, dur: 0.4, type: 'sawtooth', gain: 0.17, lpf: 980, wet: 0.36, delay: 0.185 }) : false,
    ));
  }

  function playReloadStart() {
    if (!canDirectSfx()) return false;
    return playReloadStartCue({}, 0);
  }

  function playReloadDone() {
    if (!canDirectSfx()) return false;
    return playReloadDoneCue({}, 0);
  }

  function playOverdriveReady() {
    if (!canDirectSfx()) return false;
    return playOverdriveReadyCue({}, 0);
  }

  function playOverdriveStart() {
    if (!canDirectSfx()) return false;
    return playOverdriveStartCue({}, 0);
  }

  function playComboMilestone(count = 10) {
    if (!canDirectSfx()) return false;
    const desc = typeof count === 'object' && count !== null ? count : { count };
    return playComboMilestoneCue(desc, 0);
  }

  function playEvolution(desc) {
    if (!canDirectSfx()) return false;
    return playEvolutionCue(desc && typeof desc === 'object' ? desc : {}, 0);
  }

  function playFireTornado() {
    if (!canDirectSfx()) return false;
    return playFireTornadoCue({}, 0);
  }

  function playReaction(reaction = 'steam') {
    if (!canDirectSfx()) return false;
    const desc = typeof reaction === 'object' && reaction !== null ? reaction : { reaction };
    return playReactionCue(desc, 0);
  }

  function playTelegraph(kind = 'charge') {
    if (!canDirectSfx()) return false;
    const desc = typeof kind === 'object' && kind !== null ? kind : { kind };
    return playTelegraphCue(desc, 0);
  }

  function playCrateOpen(rarity = 'rare') {
    if (!canDirectSfx()) return false;
    const desc = typeof rarity === 'object' && rarity !== null ? rarity : { rarity };
    return playCrateOpenCue(desc, 0);
  }

  function playMissionClaim() {
    if (!canDirectSfx()) return false;
    return playMissionClaimCue({}, 0);
  }

  function playEquip() {
    if (!canDirectSfx()) return false;
    return playEquipCue({}, 0);
  }

  // -------------------------------------------------------------------------
  // Adaptive Dark-Synthwave / Cyberpunk 2077 Procedural BGM Synthesizer
  // -------------------------------------------------------------------------

  // Detuned analog sawtooth/sub synthwave bass (Moog / Prophet punch)
  function bgmSynthBass(freq, when, dur, vel = 0.85, punchy = true, cutoffPeak = 920) {
    if (!context || !bgmBus || !takeBgmVoice(when, dur, 2)) return;
    const sub = context.createOscillator();
    const saw = context.createOscillator();
    const sawGain = context.createGain();
    const amp = context.createGain();
    const filt = context.createBiquadFilter();

    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, when);
    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(detuneFreq(freq, punchy ? 6 : 3), when);

    filt.type = 'lowpass';
    filt.Q.value = punchy ? 2.1 : 1.0;
    filt.frequency.setValueAtTime(punchy ? cutoffPeak : 420, when);
    filt.frequency.exponentialRampToValueAtTime(punchy ? 165 : 140, when + dur);

    const peak = Math.max(0.001, (punchy ? 0.28 : 0.24) * vel);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.005);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    sawGain.gain.value = punchy ? 0.48 : 0.26;

    const cleanup = [sub, saw, sawGain, amp, filt];
    sub.connect(amp);
    saw.connect(sawGain);
    sawGain.connect(amp);
    amp.connect(filt);
    connectOut(filt, bgmBus, 0, cleanup, punchy ? 0.28 : 0.08);

    sub.start(when);
    saw.start(when);
    sub.stop(when + dur + 0.025);
    saw.stop(when + dur + 0.025);
    sub.onended = release(cleanup);
  }

  // Heavy detuned Cyberpunk 2077 industrial Reese / acid bassline for Boss fights
  function bgmIndustrialBass(freq, when, dur, vel = 0.92, filterPeak = 1650) {
    if (!context || !bgmBus || !takeBgmVoice(when, dur, 3)) return;
    const sub = context.createOscillator();
    const sawA = context.createOscillator();
    const sawB = context.createOscillator();
    const sawMix = context.createGain();
    const amp = context.createGain();
    const filt = context.createBiquadFilter();

    sub.type = 'sine';
    sub.frequency.setValueAtTime(freq, when);
    sawA.type = 'sawtooth';
    sawA.frequency.setValueAtTime(detuneFreq(freq, -11), when);
    sawB.type = 'sawtooth';
    sawB.frequency.setValueAtTime(detuneFreq(freq, 11), when);

    filt.type = 'lowpass';
    filt.Q.value = 3.2;
    filt.frequency.setValueAtTime(filterPeak, when);
    filt.frequency.exponentialRampToValueAtTime(200, when + dur);

    sawMix.gain.value = 0.42;
    const peak = Math.max(0.001, 0.29 * vel);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    const cleanup = [sub, sawA, sawB, sawMix, amp, filt];
    sub.connect(amp);
    sawA.connect(sawMix);
    sawB.connect(sawMix);
    sawMix.connect(amp);
    amp.connect(filt);
    connectOut(filt, bgmBus, 0.06, cleanup, 0.48);

    sub.start(when);
    sawA.start(when);
    sawB.start(when);
    sub.stop(when + dur + 0.025);
    sawA.stop(when + dur + 0.025);
    sawB.stop(when + dur + 0.025);
    sub.onended = release(cleanup);
  }

  // Sparkling neon synthwave arpeggio pluck (Prophet / Juno glass-saw pluck)
  function bgmNeonArp(freq, when, dur, vel = 0.72, bright = 1) {
    if (!context || !bgmBus || !takeBgmVoice(when, dur, 1)) return;
    const osc = context.createOscillator();
    const amp = context.createGain();
    const filt = context.createBiquadFilter();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, when);

    filt.type = 'lowpass';
    filt.Q.value = 1.9;
    filt.frequency.setValueAtTime(Math.min(4600, freq * (3.1 * bright)), when);
    filt.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.15), when + dur);

    const peak = Math.max(0.001, 0.125 * vel);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.005);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    const cleanup = [osc, amp, filt];
    osc.connect(amp);
    amp.connect(filt);
    connectOut(filt, bgmBus, 0.36, cleanup);

    osc.start(when);
    osc.stop(when + dur + 0.025);
    osc.onended = release(cleanup);
  }

  // Detuned dual-sawtooth Cyberpunk lead synth (soaring Outrun / Rebel Path voice)
  function bgmCyberLead(freq, when, dur, vel = 0.85, grit = 1) {
    if (!context || !bgmBus || !takeBgmVoice(when, dur, 2)) return;
    const oscA = context.createOscillator();
    const oscB = context.createOscillator();
    const amp = context.createGain();
    const filt = context.createBiquadFilter();

    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(detuneFreq(freq, -7), when);
    oscB.type = grit > 1 ? 'sawtooth' : 'triangle';
    oscB.frequency.setValueAtTime(detuneFreq(freq, 7), when);

    filt.type = 'lowpass';
    filt.Q.value = grit > 1 ? 2.2 : 1.3;
    filt.frequency.setValueAtTime(Math.min(4200, freq * (2.6 * grit)), when);
    filt.frequency.exponentialRampToValueAtTime(Math.max(520, freq * 1.35), when + dur);

    const peak = Math.max(0.001, 0.135 * vel);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    const cleanup = [oscA, oscB, amp, filt];
    oscA.connect(amp);
    oscB.connect(amp);
    amp.connect(filt);
    connectOut(filt, bgmBus, 0.32, cleanup, grit > 1 ? 0.24 : 0.08);

    oscA.start(when);
    oscB.start(when);
    oscA.stop(when + dur + 0.03);
    oscB.stop(when + dur + 0.03);
    oscA.onended = release(cleanup);
  }

  // Moody Vice-Noir analog synth pad chord with slow lowpass filter sweep
  function bgmNeonPad(notes, when, dur, vel = 0.65, sweepStart = 420, sweepPeak = 1480) {
    if (!context || !bgmBus || !notes || !takeBgmVoice(when, dur, notes.length)) return;
    const filt = context.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = 1.6;
    const mid = when + dur * 0.45;
    filt.frequency.setValueAtTime(sweepStart, when);
    filt.frequency.exponentialRampToValueAtTime(sweepPeak, mid);
    filt.frequency.exponentialRampToValueAtTime(Math.max(320, sweepStart * 0.9), when + dur);

    const amp = context.createGain();
    const peak = Math.max(0.001, 0.056 * vel);
    const atk = Math.min(0.24, dur * 0.28);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + atk);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    const cleanup = [amp, filt];
    let lastOsc = null;
    for (let i = 0; i < notes.length; i++) {
      const osc = context.createOscillator();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(detuneFreq(notes[i], (i - 1) * 5.5), when);
      osc.connect(amp);
      osc.start(when);
      osc.stop(when + dur + 0.04);
      cleanup.push(osc);
      lastOsc = osc;
    }
    amp.connect(filt);
    connectOut(filt, bgmBus, 0.46, cleanup);
    if (lastOsc) lastOsc.onended = release(cleanup);
  }

  // Punchy synth-brass chord stab (Vice-Noir offbeats & Boss industrial hits)
  function bgmPowerStab(notes, when, dur, vel = 0.6, aggressive = false) {
    if (!context || !bgmBus || !notes || !takeBgmVoice(when, dur, notes.length)) return;
    const filt = context.createBiquadFilter();
    filt.type = 'lowpass';
    filt.Q.value = aggressive ? 2.4 : 1.2;
    filt.frequency.setValueAtTime(aggressive ? 2400 : 1650, when);
    filt.frequency.exponentialRampToValueAtTime(aggressive ? 520 : 620, when + dur);

    const amp = context.createGain();
    const peak = Math.max(0.001, (aggressive ? 0.088 : 0.078) * vel);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    const cleanup = [amp, filt];
    let lastOsc = null;
    for (let i = 0; i < notes.length; i++) {
      const osc = context.createOscillator();
      osc.type = aggressive ? 'sawtooth' : (i === 0 ? 'sawtooth' : 'triangle');
      osc.frequency.setValueAtTime(detuneFreq(notes[i], (i - 1) * 6), when);
      osc.connect(amp);
      osc.start(when);
      osc.stop(when + dur + 0.03);
      cleanup.push(osc);
      lastOsc = osc;
    }
    amp.connect(filt);
    connectOut(filt, bgmBus, 0.34, cleanup, aggressive ? 0.25 : 0);
    if (lastOsc) lastOsc.onended = release(cleanup);
  }

  // Punchy Cyberpunk synthwave kick drum (deep sub-drop + transient click)
  function bgmCyberKick(when, vel = 0.88, heavy = false) {
    if (!context || !bgmBus || !takeBgmVoice(when, 0.17, 1)) return;
    const osc = context.createOscillator();
    const amp = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(heavy ? 158 : 138, when);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 40 : 45, when + 0.095);

    const peak = Math.max(0.001, (heavy ? 0.37 : 0.32) * vel);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(peak, when + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.155);

    const cleanup = [osc, amp];
    osc.connect(amp);
    connectOut(amp, bgmBus, 0, cleanup, heavy ? 0.35 : 0.15);
    osc.start(when);
    osc.stop(when + 0.175);
    osc.onended = release(cleanup);
  }

  // Iconic 80s Synthwave / Cyberpunk gated-reverb snare
  function bgmGatedSnare(when, vel = 0.78, noirRim = false, heavy = false) {
    if (!context || !bgmBus || !noiseBuffers || !takeBgmVoice(when, 0.2, noirRim ? 1 : 2)) return;
    if (noirRim) {
      // Sleek Vice-Noir nocturnal rimshot + subtle gated room ghost
      const osc = context.createOscillator();
      const amp = context.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(690, when);
      osc.frequency.exponentialRampToValueAtTime(320, when + 0.024);
      amp.gain.setValueAtTime(0.0001, when);
      amp.gain.exponentialRampToValueAtTime(0.11 * vel, when + 0.002);
      amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);
      const cleanup = [osc, amp];
      osc.connect(amp);
      connectOut(amp, bgmBus, 0.36, cleanup);
      osc.start(when);
      osc.stop(when + 0.055);
      osc.onended = release(cleanup);
      return;
    }

    // Gated-reverb snare burst (pre-shaped 80s gated buffer + resonant bandpass)
    const src = context.createBufferSource();
    src.buffer = noiseBuffers.gated || noiseBuffers.white;
    src.loop = false;
    const filt = context.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(heavy ? 1850 : 2100, when);
    filt.Q.value = 0.75;
    const nAmp = context.createGain();
    nAmp.gain.setValueAtTime(0.0001, when);
    nAmp.gain.exponentialRampToValueAtTime((heavy ? 0.25 : 0.2) * vel, when + 0.003);
    nAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.195);
    const nCleanup = [src, filt, nAmp];
    src.connect(filt);
    filt.connect(nAmp);
    connectOut(nAmp, bgmBus, 0.32, nCleanup, heavy ? 0.24 : 0.1);
    src.start(when);
    src.stop(when + 0.22);
    src.onended = release(nCleanup);

    // Punchy tuned snare drum body
    const body = context.createOscillator();
    const bAmp = context.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(heavy ? 215 : 198, when);
    body.frequency.exponentialRampToValueAtTime(104, when + 0.06);
    bAmp.gain.setValueAtTime(0.0001, when);
    bAmp.gain.exponentialRampToValueAtTime((heavy ? 0.19 : 0.16) * vel, when + 0.003);
    bAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.085);
    const bCleanup = [body, bAmp];
    body.connect(bAmp);
    connectOut(bAmp, bgmBus, 0.12, bCleanup);
    body.start(when);
    body.stop(when + 0.1);
    body.onended = release(bCleanup);
  }

  function bgmHat(when, vel = 0.5, open = false) {
    if (!context || !bgmBus || !noiseBuffers || !takeBgmVoice(when, open ? 0.1 : 0.032, 1)) return;
    const src = context.createBufferSource();
    src.buffer = noiseBuffers.white;
    src.loop = true;
    const filt = context.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.setValueAtTime(open ? 6200 : 7200, when);
    const amp = context.createGain();
    const dur = open ? 0.1 : 0.026;
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(0.082 * vel, when + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filt);
    filt.connect(amp);
    amp.connect(bgmBus);
    src.start(when);
    src.stop(when + dur + 0.02);
    src.onended = release([src, filt, amp]);
  }

  function bgmTempoFor(mode) {
    if (mode === 'menu') return 98;    // Atmospheric Vice-Noir neon night pulse
    if (mode === 'boss') return 136;   // Heavy industrial Cyberpunk showdown
    return 122;                        // Driving dark-synthwave combat & draft
  }

  function scheduleBgmStep(stepIndex, when, stepDur) {
    if (!enabled || !context || !bgmBus || musicMode === 'silent') return;
    const reduced = profileReduced;
    const mode = musicMode;
    const inBar = stepIndex % 16;

    // -----------------------------------------------------------------------
    // TIER 3: BOSS FIGHT — Heavy Industrial Cyberpunk 2077 Showdown (136 BPM)
    // -----------------------------------------------------------------------
    if (mode === 'boss') {
      const idx = stepIndex % 64;
      const bar = Math.floor(idx / 16);
      const chord = BOSS_CHORDS[bar];
      const phraseWave = 0.88 + 0.24 * Math.sin((bar / 4) * Math.PI * 2);

      const bass = BOSS_BASS[idx];
      if (bass) {
        const accent = inBar % 4 === 0 || inBar === 12;
        bgmIndustrialBass(bass, when, stepDur * (accent ? 1.35 : 0.95), accent ? 0.96 : 0.78, (accent ? 1900 : 1250) * phraseWave);
      }

      const arp = BOSS_ARP[idx];
      if (arp && (!reduced || inBar % 2 === 0)) {
        bgmNeonArp(arp, when, stepDur * 1.15, inBar % 4 === 0 ? 0.72 : 0.56, 1.25 * phraseWave);
      }

      const mel = BOSS_MELODY[idx];
      if (mel) {
        const [f, len, v] = mel;
        bgmCyberLead(f, when, stepDur * len * 0.94, v * 0.94, 1.35);
      }

      if (inBar === 0) {
        bgmNeonPad(chord, when, stepDur * 15, 0.72, 460, 1750 * phraseWave);
      }
      if (inBar === 0 || inBar === 6 || inBar === 12) {
        bgmPowerStab(chord, when, stepDur * 2.1, 0.8, true);
      }

      if (!reduced) {
        if (inBar === 0 || inBar === 4 || inBar === 8 || inBar === 10 || inBar === 12 || (bar === 3 && inBar === 14)) {
          bgmCyberKick(when, inBar % 4 === 0 ? 0.96 : 0.72, true);
        }
        if (inBar === 4 || inBar === 12 || (bar === 3 && inBar === 15)) {
          bgmGatedSnare(when, 0.9, false, true);
        }
        if (inBar % 2 === 0) bgmHat(when, inBar % 4 === 2 ? 0.66 : 0.38, inBar === 14);
        else if (bar >= 2 && (inBar === 7 || inBar === 15)) bgmHat(when, 0.32, false);
      } else if (inBar === 0 || inBar === 8) {
        bgmCyberKick(when, 0.58, false);
      }
      return;
    }

    // -----------------------------------------------------------------------
    // 8-Bar (128-step) Form for Vice-Noir Menu, Battle & Draft
    // -----------------------------------------------------------------------
    const idx = stepIndex % 128;
    const bar = Math.floor(idx / 16);
    const chord = BAR_CHORDS[bar];
    const sweepWave = 0.84 + 0.28 * Math.sin((bar / 8) * Math.PI * 2);

    // -----------------------------------------------------------------------
    // TIER 1: LOBBY ('menu') — Atmospheric Vice-Noir Neon Night Pulse (98 BPM)
    // -----------------------------------------------------------------------
    if (mode === 'menu') {
      const bass = MENU_BASS[idx];
      if (bass) {
        bgmSynthBass(bass, when, stepDur * 2.5, inBar === 0 || inBar === 8 ? 0.82 : 0.66, false, 480 * sweepWave);
      }

      const arp = MENU_ARP[idx];
      if (arp) {
        bgmNeonArp(arp, when, stepDur * 2.1, 0.54, 0.88 * sweepWave);
      }

      const mel = MENU_MELODY[idx];
      if (mel) {
        const [f, len, v] = mel;
        bgmCyberLead(f, when, stepDur * (len + 0.5), v * 0.72, 0.82);
      }

      if (inBar === 0) {
        bgmNeonPad(chord, when, stepDur * 15.5, 0.92, 340, 1420 * sweepWave);
      } else if (inBar === 8) {
        bgmPowerStab(chord, when, stepDur * 4.5, 0.5, false);
      }

      if (!reduced) {
        if (inBar === 0 || inBar === 10) bgmCyberKick(when, 0.64, false);
        if (inBar === 4 || inBar === 12) bgmGatedSnare(when, 0.72, true, false);
        if (inBar % 4 === 2) bgmHat(when, 0.34, false);
      }
      return;
    }

    // -----------------------------------------------------------------------
    // TIER 2: BATTLE & DRAFT — Driving Dark-Synthwave Tension (122 BPM)
    // (Draft automatically applies warm <1200 Hz lowpass + ducked bus gain)
    // -----------------------------------------------------------------------
    const bass = BATTLE_BASS[idx];
    if (bass) {
      const strong = inBar % 4 === 0 || inBar === 2 || inBar === 6 || inBar === 10 || inBar === 14;
      bgmSynthBass(bass, when, stepDur * (strong ? 1.25 : 0.92), strong ? 0.92 : 0.74, true, (strong ? 1180 : 760) * sweepWave);
    }

    const arp = BATTLE_ARP[idx];
    if (arp && (!reduced || inBar % 4 === 0)) {
      bgmNeonArp(arp, when, stepDur * (bar >= 4 ? 1.1 : 1.75), bar >= 4 ? 0.62 : 0.48, (bar >= 4 ? 1.15 : 0.95) * sweepWave);
    }

    const mel = BATTLE_MELODY[idx];
    if (mel) {
      const [f, len, v] = mel;
      bgmCyberLead(f, when, stepDur * (len + 0.25), v * 0.9, bar >= 4 ? 1.18 : 0.98);
    }

    if (inBar === 0) {
      bgmNeonPad(chord, when, stepDur * 14.5, 0.76, 420, 1620 * sweepWave);
    }
    if (inBar === 2 || inBar === 6 || inBar === 10 || inBar === 14) {
      bgmPowerStab(chord, when, stepDur * 1.7, inBar === 2 || inBar === 10 ? 0.72 : 0.56, false);
    }

    if (!reduced) {
      if (inBar === 0 || inBar === 4 || inBar === 8 || inBar === 12 || (bar % 2 === 1 && inBar === 14)) {
        bgmCyberKick(when, inBar % 4 === 0 ? 0.9 : 0.66, bar >= 4);
      }
      if (inBar === 4 || inBar === 12) bgmGatedSnare(when, 0.82, false, bar >= 4);
      if (inBar % 2 === 0) bgmHat(when, inBar % 4 === 2 ? 0.58 : 0.34, inBar === 14 && bar % 2 === 1);
      else if (inBar === 7 || inBar === 15) bgmHat(when, 0.24, false);
    } else if (inBar === 0 || inBar === 8) {
      bgmCyberKick(when, 0.52, false);
    }
  }

  function pumpBgm() {
    if (!alive || !enabled || !context || context.state !== 'running' || musicMode === 'silent') {
      stopBgmTimer();
      return;
    }
    let now;
    try { now = context.currentTime; }
    catch { return; }
    if (!Number.isFinite(now)) return;
    if (bgmHypeActive && now >= bgmHypeUntil) {
      bgmHypeActive = false;
      applyBgmMix();
    }

    const bpm = bgmTempoFor(musicMode);
    const stepDur = 60 / bpm / 4; // 16th-note duration
    if (bgmNextTime < now - 0.12 || bgmNextTime === 0) {
      bgmNextTime = now + 0.03;
    }
    let guard = 0;
    while (bgmNextTime < now + BGM_LOOKAHEAD_SEC && guard < 10) {
      try { scheduleBgmStep(bgmStep, bgmNextTime, stepDur); } catch { /* stay resilient */ }
      bgmNextTime += stepDur;
      bgmStep = (bgmStep + 1) % 128;
      guard += 1;
    }
  }

  function stopBgmTimer() {
    if (bgmTimer != null) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  function syncBgmScheduler() {
    const shouldRun = alive && enabled && context && context.state === 'running' && musicMode !== 'silent';
    if (!shouldRun) {
      stopBgmTimer();
      return;
    }
    pumpBgm();
    if (bgmTimer == null) {
      bgmTimer = setInterval(pumpBgm, BGM_TICK_MS);
    }
  }

  // -------------------------------------------------------------------------
  // Event Dispatch & Lifecycle
  // -------------------------------------------------------------------------

  function normAudioName(value) {
    if (typeof value !== 'string') return '';
    return value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  }

  function readEventRarity(ev) {
    const direct = ev.rarity ?? ev.bestRarity ?? ev.itemRarity ?? ev.quality;
    if (direct != null) return direct;
    const list = Array.isArray(ev.items) ? ev.items : (Array.isArray(ev.rewards) ? ev.rewards : null);
    if (list && list.length) {
      let bestRank = -1;
      let bestVal = null;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (!entry || typeof entry !== 'object') continue;
        const r = entry.rarity ?? entry.quality;
        if (r == null) continue;
        const rk = rarityRankOf(r);
        if (rk > bestRank) {
          bestRank = rk;
          bestVal = r;
        }
      }
      if (bestVal != null) return bestVal;
    }
    return ev.tier;
  }

  function collectHypeEvents(list) {
    const source = Array.isArray(list)
      ? list
      : (list && typeof list === 'object' ? [list] : null);
    if (!source || !source.length) return { items: [], dropPlainUi: false };

    const start = Math.max(0, source.length - 400);
    const groups = new Map();
    let promotedUi = 0;
    let plainUi = 0;

    for (let i = start; i < source.length; i++) {
      let ev;
      try { ev = source[i]; } catch { continue; }
      if (!ev || typeof ev !== 'object' || Array.isArray(ev)) continue;

      let rawType = '';
      try {
        if (typeof ev.type === 'string') rawType = ev.type;
        else if (typeof ev.eventType === 'string') rawType = ev.eventType;
        else if (typeof ev.event === 'string') rawType = ev.event;
      } catch {
        continue;
      }
      const norm = normAudioName(rawType);
      if (!norm) continue;

      let mapped = HYPE_ALIAS[norm] || '';
      if (!mapped && (norm === 'ui' || norm === 'click' || norm === 'button')) {
        let cueRaw = '';
        try { cueRaw = ev.cue || ev.name || ev.tone || ''; } catch { cueRaw = ''; }
        const cueNorm = normAudioName(cueRaw);
        const promoted = HYPE_ALIAS[cueNorm] || '';
        if (promoted && PROMOTED_UI_CUES.has(promoted)) {
          mapped = promoted;
          promotedUi += 1;
        } else {
          plainUi += 1;
        }
      }
      if (!mapped || !Object.prototype.hasOwnProperty.call(HYPE_LIMITS, mapped)) continue;

      let desc;
      try {
        const rawCount = ev.count ?? ev.combo ?? ev.milestone ?? ev.streak;
        const parsedCount = Number(rawCount);
        desc = {
          type: mapped,
          crit: false,
          time: Number.isFinite(ev.time) ? ev.time : 0,
          count: Number.isFinite(parsedCount) ? parsedCount : 0,
          reaction: typeof ev.reaction === 'string' ? normAudioName(ev.reaction) : '',
          kind: typeof ev.kind === 'string' ? normAudioName(ev.kind) : '',
          rarity: mapped === 'crate_open' ? readEventRarity(ev) : undefined,
          skillId: typeof ev.skillId === 'string' ? normAudioName(ev.skillId) : '',
          cardId: typeof ev.cardId === 'string' ? normAudioName(ev.cardId) : '',
        };
      } catch {
        continue;
      }

      let bucket = groups.get(mapped);
      if (!bucket) {
        bucket = [];
        groups.set(mapped, bucket);
      }
      bucket.push(desc);
    }

    const items = [];
    for (const [type, bucket] of groups) {
      const cap = HYPE_LIMITS[type] || 1;
      if (type === 'combo_milestone' && bucket.length > 1) {
        bucket.sort((a, b) => (b.count || 0) - (a.count || 0));
      } else if (type === 'crate_open' && bucket.length > 1) {
        bucket.sort((a, b) => rarityRankOf(b) - rarityRankOf(a));
      }
      const limit = Math.min(bucket.length, cap);
      for (let i = 0; i < limit; i++) items.push(bucket[i]);
    }

    return { items, dropPlainUi: promotedUi > 0 && plainUi === 0 };
  }

  function motionKind(event) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return '';
    let raw = '';
    try {
      if (typeof event.type === 'string') raw = event.type;
      else if (typeof event.eventType === 'string') raw = event.eventType;
      else if (typeof event.event === 'string') raw = event.event;
    } catch {
      return '';
    }
    if (!raw) return '';
    const name = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (name === 'leap' || name === 'split' || name === 'mend' || name === 'phase') return name;
    return '';
  }

  function playMotion(list) {
    const source = Array.isArray(list) ? list : (motionKind(list) ? [list] : null);
    if (!source) return;
    const heard = { leap: 0, split: 0, mend: 0, phase: 0 };
    for (let i = 0; i < source.length; i++) {
      let kind = '';
      let event = null;
      try {
        event = source[i];
        kind = motionKind(event);
      } catch {
        continue;
      }
      if (!kind || heard[kind] >= MOTION_CAP) continue;
      const delay = heard[kind] * 0.03;
      heard[kind] += 1;
      try {
        if (kind === 'leap') playLeap(delay);
        else if (kind === 'split') playSplit(delay);
        else if (kind === 'mend') playMend(delay);
        else playPhase(event, delay);
      } catch { /* a bad payload stays silent */ }
    }
  }

  function dispatch(desc, delay, armed) {
    switch (desc.type) {
      case 'shot': return playShot(desc, delay);
      case 'hit': return playHit(desc, delay, armed);
      case 'popup': return playPopup(desc, delay);
      case 'skill_cast': return playSkillCast(desc, delay);
      case 'kill': return playKill(desc, delay);
      case 'elite_drop': return playEliteDrop(desc, delay);
      case 'fence_hit': return playFence(desc, delay);
      case 'wall_skill': return playWallSkill(desc, delay);
      case 'wave_start': return playWaveStart(desc, delay);
      case 'upgrade_tower': return playMerge(desc, delay);
      case 'draft': return playDraft(delay);
      case 'victory': return playVictory();
      case 'defeat': return playDefeat();
      case 'ui': return playUi(desc, delay);
      case 'status': return playStatus(desc, delay);
      case 'boss': return playBoss(desc, delay);
      case 'fence_surge': return playFenceSurge(delay);
      case 'corpse_explode': return playCorpseExplode(delay);
      case 'wave_horde': return playWaveHorde(delay);
      case 'draft_reroll': return playDraftReroll(delay);
      case 'targeting_change': return playTargetingChange(delay);
      case 'napalm_blast': return playNapalmBlast(delay);
      case 'armored_car': return playArmoredCar(delay);
      case 'cryo_barrage': return playCryoBarrage(delay);
      case 'orbital_beam': return playOrbitalBeam(delay);
      case 'em_strike': return playEmStrike(delay);
      case 'wall_immune': return playWallImmune(delay);
      case 'bullet_split': return playBulletSplit(delay);
      case 'cryo_shatter': return playCryoShatter(delay);
      case 'reload_start': return playReloadStartCue(desc, delay);
      case 'reload_done': return playReloadDoneCue(desc, delay);
      case 'overdrive_ready': return playOverdriveReadyCue(desc, delay);
      case 'overdrive_start': return playOverdriveStartCue(desc, delay);
      case 'evolution': return playEvolutionCue(desc, delay);
      case 'fire_tornado': return playFireTornadoCue(desc, delay);
      case 'combo_milestone': return playComboMilestoneCue(desc, delay);
      case 'reaction': return playReactionCue(desc, delay);
      case 'telegraph': return playTelegraphCue(desc, delay);
      case 'mission_claim': return playMissionClaimCue(desc, delay);
      case 'crate_open': return playCrateOpenCue(desc, delay);
      case 'equip': return playEquipCue(desc, delay);
      default: return false;
    }
  }

  function playbackList(events) {
    if (!events || typeof events !== 'object' || Array.isArray(events)) return events;
    if (typeof events.type === 'string' || typeof events.event === 'string' || typeof events.eventType === 'string') return events;
    if (!Array.isArray(events.events)) return events;
    const direct = typeof events.reducedMotion === 'boolean'
      || (events.settings && typeof events.settings === 'object' && typeof events.settings.reducedMotion === 'boolean')
      || (events.profile && typeof events.profile === 'object');
    if (!direct) return events;
    const wrapped = reducedFlag(events);
    if (wrapped != null) profileReduced = wrapped;
    return events.events;
  }

  function playEvents(events, hint) {
    const fromHint = reducedFlag(hint);
    if (fromHint != null) {
      profileReduced = fromHint;
      applyBgmMix();
    }
    const list = playbackList(events);
    soften = profileReduced || listSaysReduced(list);
    if (!alive || enabled !== true) return;
    if (!context || context.state !== 'running' || !master) return;
    let now;
    try { now = context.currentTime; }
    catch { return; }
    if (!Number.isFinite(now)) return;
    reap(now);
    const feedbackBatch = collectFeedback(list, AUDIO_LIMITS);
    const hype = collectHypeEvents(list);
    const batch = hype.dropPlainUi
      ? feedbackBatch.filter((item) => item.type !== 'ui')
      : feedbackBatch;
    for (let i = 0; i < hype.items.length; i++) batch.push(hype.items[i]);
    batch.sort((a, b) => (PRIORITY[a.type] ?? 50) - (PRIORITY[b.type] ?? 50) || Number(b.crit) - Number(a.crit));
    const counts = new Map();
    const armed = new Set();
    let shatterReactionPlayed = false;
    for (let i = 0; i < batch.length; i++) {
      const desc = batch[i];
      if (desc.type === 'cryo_shatter' && shatterReactionPlayed) continue;
      const count = counts.get(desc.type) || 0;
      const bypass = desc.type === 'hit' && desc.crit;
      if (!bypass && !armed.has(desc.type)) {
        const previous = lastAt.get(desc.type);
        const gap = GAPS[desc.type] ?? 0.04;
        if (previous != null && now - previous < gap) continue;
      }
      const delay = (desc.type === 'shot' || desc.type === 'hit' || desc.type === 'kill' || desc.type === 'reaction') ? count * 0.008 : 0;
      counts.set(desc.type, count + 1);
      let played = false;
      try { played = dispatch(desc, delay, armed); }
      catch { played = false; }
      if (played) {
        armed.add(desc.type);
        if (desc.type === 'reaction' && desc.reaction === 'shatter') shatterReactionPlayed = true;
      }
    }
    for (const type of armed) lastAt.set(type, now);
    playMotion(list);
  }

  function setMuted(muted) {
    setEnabled(muted !== true);
  }

  function destroy() {
    if (!alive) return;
    alive = false;
    enabled = false;
    musicMode = 'silent';
    stopBgmTimer();
    voices.length = 0;
    bgmVoices.length = 0;
    lastAt.clear();
    shotStamp = -1;
    shotRun = 0;
    killStamp = -1;
    killNoteIdx = 0;
    bgmHypeUntil = 0;
    bgmHypeActive = false;
    const ctx = context;
    context = null;
    master = null;
    sfxBus = null;
    bgmBus = null;
    bgmFilter = null;
    reverbSend = null;
    driveSend = null;
    noiseBuffers = null;
    if (ctx && typeof ctx.close === 'function') {
      try {
        const closed = ctx.close();
        if (closed && typeof closed.catch === 'function') closed.catch(() => {});
      } catch { /* ignore */ }
    }
  }

  return {
    unlock,
    setEnabled,
    setMuted,
    setVolume,
    setSfxVolume,
    setBgmVolume,
    getVolumes,
    setMusicMode,
    updateBgm: setMusicMode,
    getMusicMode,
    playEvents,
    consumeEvents: playEvents,
    playUiClick,
    playUpgrade,
    playGemSynth,
    playRouletteTick,
    playRouletteJackpot,
    playReloadStart,
    playReloadDone,
    playOverdriveReady,
    playOverdriveStart,
    playComboMilestone,
    playEvolution,
    playFireTornado,
    playReaction,
    playTelegraph,
    playCrateOpen,
    playMissionClaim,
    playEquip,
    supportsIosSwitchHaptic(ua, nav) {
      return !detectIosSwitchHapticBlocked(ua, nav);
    },
    playHaptic(kind = 'light', hOpts = {}) {
      return triggerSafeHaptic(kind, {
        ...hOpts,
        audioFallback: hOpts?.allowAudioFallback === true && enabled && context && !muted
          ? () => Boolean(safe(() => tone({
              freq: kind === 'heavy' ? 110 : 165,
              dur: 0.018,
              type: 'triangle',
              gain: 0.045,
              attack: 0.001,
              lpf: 360,
            })))
          : undefined,
      });
    },
    destroy,
  };
}

export class AudioEngine {
  constructor(options) {
    Object.assign(this, createAudio(options));
  }
}
