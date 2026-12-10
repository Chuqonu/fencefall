/**
 * Fencefall v11 — Okabe-Ito CVD-Safe Element & Rarity Palette Module.
 * Zero-dependency pure ESM.
 *
 * Provides verified WCAG 2.2 AA/AAA palettes on Fencefall's dark-industrial
 * bastion surfaces (`#0d0f12` obsidian slate & `#0b1426` midnight command deck),
 * tuned for protanopia, deuteranopia, and tritanopia separability without
 * altering default visuals when colorblind mode is disabled (`false`).
 */

import { DAMAGE_TYPES, RARITIES } from '../../shared.js';

export const SURFACE_BACKGROUNDS = Object.freeze({
  obsidian: '#0d0f12',
  bastion: '#0b1426',
});

/**
 * Default (non-CVD) 6-element HUD & VFX hex palette (non-breaking baseline).
 */
export const DEFAULT_ELEMENT_PALETTE = Object.freeze({
  physical: '#f8fafc',
  fire: '#ff7e36',
  ice: '#7ef2ff',
  electric: '#ffe85c',
  wind: '#6effbe',
  energy: '#e27cff',
});

/**
 * Verified Okabe-Ito CVD-safe 6-element palette (WCAG 2.2 AA/AAA on #0d0f12 & #0b1426).
 *   physical: #E2E8F0 (15.57:1 / 14.91:1 AAA) — cool silver-slate
 *   fire:     #D95B00 ( 4.98:1 /  4.77:1 AA ) — Okabe-Ito vermilion (lifted for AA)
 *   ice:      #66CCFF (10.64:1 / 10.20:1 AAA) — Okabe-Ito sky-cyan
 *   electric: #F0E442 (14.51:1 / 13.90:1 AAA) — Okabe-Ito yellow
 *   wind:     #009E73 ( 5.61:1 /  5.37:1 AA ) — Okabe-Ito bluish-green
 *   energy:   #D474B4 ( 6.36:1 /  6.09:1 AA ) — Okabe-Ito reddish-purple (lifted for AA)
 */
export const OKABE_ITO_ELEMENT_PALETTE = Object.freeze({
  physical: '#E2E8F0',
  fire: '#D95B00',
  ice: '#66CCFF',
  electric: '#F0E442',
  wind: '#009E73',
  energy: '#D474B4',
});

/**
 * Default (non-CVD) 7-rarity hex palette matching `src/data/meta-catalog.js`.
 */
export const DEFAULT_RARITY_PALETTE = Object.freeze({
  common: '#cbd5e1',
  fine: '#4ade80',
  rare: '#38bdf8',
  epic: '#c084fc',
  legendary: '#fb923c',
  mythic: '#f43f5e',
  supreme: '#fbbf24',
});

/**
 * Verified Okabe-Ito CVD-safe 7-rarity palette (WCAG 2.2 AA/AAA on #0d0f12 & #0b1426),
 * ordered with distinct chromaticity AND luminance separation under protanopia,
 * deuteranopia, and tritanopia.
 *   common:    #CBD5E1 (12.93:1 / 12.38:1 AAA)
 *   fine:      #009E73 ( 5.61:1 /  5.37:1 AA )
 *   rare:      #56B4E9 ( 8.32:1 /  7.97:1 AAA)
 *   epic:      #D474B4 ( 6.36:1 /  6.09:1 AA )
 *   legendary: #E69F00 ( 8.52:1 /  8.16:1 AAA)
 *   mythic:    #D95B00 ( 4.98:1 /  4.77:1 AA )
 *   supreme:   #F0E442 (14.51:1 / 13.90:1 AAA)
 */
export const OKABE_ITO_RARITY_PALETTE = Object.freeze({
  common: '#CBD5E1',
  fine: '#009E73',
  rare: '#56B4E9',
  epic: '#D474B4',
  legendary: '#E69F00',
  mythic: '#D95B00',
  supreme: '#F0E442',
});

/**
 * Redundant non-color geometric markers (WCAG 1.4.1 Use of Color).
 */
export const ELEMENT_MARKERS = Object.freeze({
  physical: Object.freeze({ symbol: '▪', code: 'PHY' }),
  fire: Object.freeze({ symbol: '▲', code: 'FIR' }),
  ice: Object.freeze({ symbol: '◆', code: 'ICE' }),
  electric: Object.freeze({ symbol: '⚡', code: 'ELC' }),
  wind: Object.freeze({ symbol: '◈', code: 'WND' }),
  energy: Object.freeze({ symbol: '✦', code: 'ENG' }),
});

export const RARITY_MARKERS = Object.freeze({
  common: Object.freeze({ symbol: '•', tier: 'I' }),
  fine: Object.freeze({ symbol: '◆', tier: 'II' }),
  rare: Object.freeze({ symbol: '▲', tier: 'III' }),
  epic: Object.freeze({ symbol: '■', tier: 'IV' }),
  legendary: Object.freeze({ symbol: '★', tier: 'V' }),
  mythic: Object.freeze({ symbol: '❖', tier: 'VI' }),
  supreme: Object.freeze({ symbol: '♛', tier: 'VII' }),
});

const ELEMENT_KEY_ALIAS = Object.freeze({
  physical: 'physical',
  bolt: 'physical',
  kinetic: 'physical',
  arrow: 'physical',
  fire: 'fire',
  burn: 'fire',
  flame: 'fire',
  thermobaric: 'fire',
  napalm: 'fire',
  fuel: 'fire',
  ice: 'ice',
  frost: 'ice',
  cold: 'ice',
  cryo: 'ice',
  dry_ice: 'ice',
  glacier: 'ice',
  electric: 'electric',
  lightning: 'electric',
  shock: 'electric',
  spark: 'electric',
  arc: 'electric',
  volt: 'electric',
  wind: 'wind',
  air_blade: 'wind',
  cyclone: 'wind',
  poison: 'wind',
  acid: 'wind',
  energy: 'energy',
  laser: 'energy',
  ray: 'energy',
  void: 'energy',
  chaos: 'energy',
});

/**
 * Parses a `#RGB` or `#RRGGBB` hex string into normalized sRGB `[r, g, b]` in `[0, 1]`.
 */
export function parseHexRgb(hex, fallback = [1, 1, 1]) {
  if (typeof hex !== 'string') return fallback;
  const s = hex.trim().replace(/^#/, '');
  if (s.length === 3) {
    const r = parseInt(s[0] + s[0], 16);
    const g = parseInt(s[1] + s[1], 16);
    const b = parseInt(s[2] + s[2], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r / 255, g / 255, b / 255];
    }
  } else if (s.length >= 6) {
    const r = parseInt(s.slice(0, 2), 16);
    const g = parseInt(s.slice(2, 4), 16);
    const b = parseInt(s.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r / 255, g / 255, b / 255];
    }
  }
  return fallback;
}

/**
 * Exact WCAG 2.2 sRGB EOTF linearization for a single normalized channel `[0, 1]`.
 */
export function srgbChannelToLinear(c) {
  const x = Math.min(1, Math.max(0, Number(c) || 0));
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

/**
 * Converts a hex color into frozen linear RGB `[r, g, b]` suitable for WebGL2 HDR shaders.
 */
export function hexToLinearRgb(hex, gain = 1.0) {
  const [r, g, b] = parseHexRgb(hex);
  return Object.freeze([
    srgbChannelToLinear(r) * gain,
    srgbChannelToLinear(g) * gain,
    srgbChannelToLinear(b) * gain,
  ]);
}

/**
 * Computes WCAG 2.2 relative luminance `L ∈ [0, 1]` from a hex string.
 */
export function relativeLuminance(hex) {
  const [r, g, b] = parseHexRgb(hex);
  return (
    0.2126 * srgbChannelToLinear(r)
    + 0.7152 * srgbChannelToLinear(g)
    + 0.0722 * srgbChannelToLinear(b)
  );
}

/**
 * Computes WCAG 2.2 contrast ratio `(L1 + 0.05) / (L2 + 0.05)` in `[1, 21]`.
 */
export function contrastRatio(hexA, hexB) {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = la >= lb ? la : lb;
  const darker = la >= lb ? lb : la;
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Returns WCAG 2.2 text contrast conformance tier (`'AAA' | 'AA' | 'AA-large' | 'FAIL'`).
 */
export function wcagRating(ratio) {
  if (ratio >= 7.0) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3.0) return 'AA-large';
  return 'FAIL';
}

function buildLinearElementMap(hexMap, gain = 1.0) {
  const out = {};
  for (const key of DAMAGE_TYPES) {
    out[key] = hexToLinearRgb(hexMap[key], gain);
  }
  return Object.freeze(out);
}

/**
 * Precomputed zero-GC linear RGB element tables for WebGL2 shaders/VFX.
 * CVD values carry a gentle 1.18× linear headroom gain so AgX highlights stay vivid.
 */
export const DEFAULT_ELEMENT_LINEAR = buildLinearElementMap(DEFAULT_ELEMENT_PALETTE, 1.0);
export const OKABE_ITO_ELEMENT_LINEAR = buildLinearElementMap(OKABE_ITO_ELEMENT_PALETTE, 1.18);

/**
 * Expanded lookup including common HUD/VFX aliases (`bolt`, `frost`, `lightning`, `burn`, `poison`).
 */
const CVD_ELEMENT_HUD_MAP = Object.freeze({
  physical: OKABE_ITO_ELEMENT_PALETTE.physical,
  bolt: OKABE_ITO_ELEMENT_PALETTE.physical,
  fire: OKABE_ITO_ELEMENT_PALETTE.fire,
  burn: OKABE_ITO_ELEMENT_PALETTE.fire,
  ice: OKABE_ITO_ELEMENT_PALETTE.ice,
  frost: OKABE_ITO_ELEMENT_PALETTE.ice,
  electric: OKABE_ITO_ELEMENT_PALETTE.electric,
  lightning: OKABE_ITO_ELEMENT_PALETTE.electric,
  wind: OKABE_ITO_ELEMENT_PALETTE.wind,
  poison: OKABE_ITO_ELEMENT_PALETTE.wind,
  energy: OKABE_ITO_ELEMENT_PALETTE.energy,
});

const DEFAULT_ELEMENT_HUD_MAP = Object.freeze({
  physical: '#f8fafc',
  bolt: '#ffe88a',
  fire: '#ff7e36',
  burn: '#ff7e36',
  ice: '#7ef2ff',
  frost: '#7ef2ff',
  electric: '#ffe85c',
  lightning: '#ffe85c',
  wind: '#6effbe',
  poison: '#8eff58',
  energy: '#e27cff',
});

let colorblindEnabled = false;
const listeners = new Set();

function syncDocumentDataset(enabled) {
  try {
    const root = globalThis?.document?.documentElement;
    if (!root || !root.dataset) return;
    if (enabled) {
      root.dataset.colorblind = 'okabe-ito';
      for (const [key, color] of Object.entries(OKABE_ITO_ELEMENT_PALETTE)) root.style?.setProperty?.(`--cvd-el-${key}`, color);
      for (const [key, color] of Object.entries(OKABE_ITO_RARITY_PALETTE)) root.style?.setProperty?.(`--cvd-r-${key}`, color);
    } else {
      delete root.dataset.colorblind;
      for (const key of Object.keys(OKABE_ITO_ELEMENT_PALETTE)) root.style?.removeProperty?.(`--cvd-el-${key}`);
      for (const key of Object.keys(OKABE_ITO_RARITY_PALETTE)) root.style?.removeProperty?.(`--cvd-r-${key}`);
    }
  } catch { /* headless / restricted DOM */ }
}

/**
 * Enables or disables the Okabe-Ito CVD-safe palette globally at runtime.
 * Default is `false` (non-breaking). Returns the active boolean state.
 */
export function setColorblindMode(enabled) {
  const next = Boolean(enabled);
  const changed = next !== colorblindEnabled;
  colorblindEnabled = next;
  syncDocumentDataset(next);
  if (changed) {
    for (const fn of listeners) {
      try { fn(next); } catch { /* ignore subscriber error */ }
    }
  }
  return colorblindEnabled;
}

/**
 * Returns whether the Okabe-Ito CVD-safe palette is currently active.
 */
export function isColorblindMode() {
  return colorblindEnabled;
}

/**
 * Subscribes a callback `(enabled: boolean) => void` to runtime mode changes.
 * Returns an unsubscribe function.
 */
export function onColorblindModeChange(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/**
 * Normalizes any element or status alias into one of the 6 canonical `DAMAGE_TYPES`.
 */
export function normalizeElementKey(name) {
  if (!name) return 'physical';
  const k = String(name).toLowerCase();
  if (ELEMENT_KEY_ALIAS[k]) return ELEMENT_KEY_ALIAS[k];
  if (k.includes('fire') || k.includes('burn') || k.includes('thermo') || k.includes('napalm')) return 'fire';
  if (k.includes('ice') || k.includes('frost') || k.includes('cryo') || k.includes('glacier')) return 'ice';
  if (k.includes('elec') || k.includes('light') || k.includes('spark') || k.includes('volt') || k.includes('arc')) return 'electric';
  if (k.includes('wind') || k.includes('blade') || k.includes('cyclone') || k.includes('poison') || k.includes('acid')) return 'wind';
  if (k.includes('energy') || k.includes('laser') || k.includes('ray') || k.includes('void') || k.includes('chaos')) return 'energy';
  return 'physical';
}

export function getElementColor(element, forceCvd = undefined) {
  const useCvd = forceCvd === undefined ? colorblindEnabled : Boolean(forceCvd);
  const key = normalizeElementKey(element);
  return useCvd ? OKABE_ITO_ELEMENT_PALETTE[key] : DEFAULT_ELEMENT_PALETTE[key];
}

export function getElementLinearRgb(element, forceCvd = undefined) {
  const useCvd = forceCvd === undefined ? colorblindEnabled : Boolean(forceCvd);
  const key = normalizeElementKey(element);
  return useCvd ? OKABE_ITO_ELEMENT_LINEAR[key] : DEFAULT_ELEMENT_LINEAR[key];
}

export function getElementHudMap(forceCvd = undefined) {
  const useCvd = forceCvd === undefined ? colorblindEnabled : Boolean(forceCvd);
  return useCvd ? CVD_ELEMENT_HUD_MAP : DEFAULT_ELEMENT_HUD_MAP;
}

export function getRarityColor(rarity, forceCvd = undefined) {
  const useCvd = forceCvd === undefined ? colorblindEnabled : Boolean(forceCvd);
  const k = typeof rarity === 'string' ? rarity.toLowerCase() : 'common';
  const table = useCvd ? OKABE_ITO_RARITY_PALETTE : DEFAULT_RARITY_PALETTE;
  return table[k] || table.common;
}

export function getActivePalette(forceCvd = undefined) {
  const useCvd = forceCvd === undefined ? colorblindEnabled : Boolean(forceCvd);
  return {
    colorblind: useCvd,
    elements: useCvd ? OKABE_ITO_ELEMENT_PALETTE : DEFAULT_ELEMENT_PALETTE,
    elementsLinear: useCvd ? OKABE_ITO_ELEMENT_LINEAR : DEFAULT_ELEMENT_LINEAR,
    rarities: useCvd ? OKABE_ITO_RARITY_PALETTE : DEFAULT_RARITY_PALETTE,
    elementMarkers: ELEMENT_MARKERS,
    rarityMarkers: RARITY_MARKERS,
    elementKeys: DAMAGE_TYPES,
    rarityKeys: RARITIES,
  };
}
