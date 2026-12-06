/**
 * Fencefall v9 — Unified Motion Tokens, Choreography & Palette Utilities.
 *
 * Shared across DOM HUD, WebGL 2 PBR renderer, and Canvas 2D renderer.
 * Zero-dependency ESM; safe in headless Node tests and stub DOM environments.
 */

function clamp01(t) {
  const n = Number.isFinite(t) ? t : 0;
  return n <= 0 ? 0 : n >= 1 ? 1 : n;
}

function outExpo(t) {
  const x = clamp01(t);
  return x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function backOut(t) {
  const x = clamp01(t);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = x - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

function anticipate(t) {
  const x = clamp01(t);
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return c3 * x * x * x - c1 * x * x;
}

function outCubic(t) {
  const x = clamp01(t);
  const u = 1 - x;
  return 1 - u * u * u;
}

function inOutQuad(t) {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * Unified duration (ms) & pure JS easing curve tokens synced with styles.css.
 */
export const MOTION = Object.freeze({
  dur: Object.freeze({
    instant: 120,
    fast: 200,
    mid: 320,
    slow: 500,
  }),
  ease: Object.freeze({
    outExpo,
    backOut,
    anticipate,
    outCubic,
    inOutQuad,
  }),
});

function nowMs() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

/**
 * Lightweight requestAnimationFrame numeric tween.
 * Completes synchronously when `reduced === true`, `duration <= 0`, or headless.
 */
export function tween({
  from = 0,
  to = 1,
  duration = MOTION.dur.mid,
  ease = MOTION.ease.outCubic,
  onUpdate,
  onComplete,
  reduced = false,
} = {}) {
  const startVal = Number.isFinite(from) ? from : 0;
  const endVal = Number.isFinite(to) ? to : 1;
  const dur = Number.isFinite(duration) ? duration : MOTION.dur.mid;
  const easeFn = typeof ease === 'function'
    ? ease
    : (typeof ease === 'string' && typeof MOTION.ease[ease] === 'function'
      ? MOTION.ease[ease]
      : MOTION.ease.outCubic);
  const raf = globalThis.requestAnimationFrame;
  const caf = globalThis.cancelAnimationFrame;

  if (reduced === true || dur <= 0 || typeof raf !== 'function') {
    if (typeof onUpdate === 'function') onUpdate(endVal, 1);
    if (typeof onComplete === 'function') onComplete();
    return {cancel() {}};
  }

  let cancelled = false;
  let rafId = 0;
  let startTime = null;

  function step(ts) {
    if (cancelled) return;
    const tNow = Number.isFinite(ts) ? ts : nowMs();
    if (startTime === null) startTime = tNow;
    const elapsed = Math.max(0, tNow - startTime);
    const p = clamp01(elapsed / dur);
    const k = p >= 1 ? 1 : easeFn(p);
    const val = p >= 1 ? endVal : startVal + (endVal - startVal) * k;
    if (typeof onUpdate === 'function') onUpdate(val, p);
    if (cancelled) return;
    if (p >= 1) {
      rafId = 0;
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    rafId = raf(step);
  }

  rafId = raf(step);

  return {
    cancel() {
      if (cancelled) return;
      cancelled = true;
      if (rafId && typeof caf === 'function') {
        try { caf(rafId); } catch { /* ignore */ }
      }
      rafId = 0;
    },
  };
}

function resolveRect(elOrRect) {
  if (!elOrRect || typeof elOrRect !== 'object') return null;
  let raw = elOrRect;
  if (typeof elOrRect.getBoundingClientRect === 'function') {
    try {
      raw = elOrRect.getBoundingClientRect();
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== 'object') return null;
  const left = Number(raw.left ?? raw.x);
  const top = Number(raw.top ?? raw.y);
  const width = Number(raw.width ?? 0);
  const height = Number(raw.height ?? 0);
  if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  return {left, top, width: Math.max(0, width), height: Math.max(0, height)};
}

function isDegenerateRect(rect) {
  return !rect || (rect.width <= 0 && rect.height <= 0 && rect.left === 0 && rect.top === 0);
}

function sanitizeColor(color, fallback = '#38f2ff') {
  if (typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (!trimmed || /[;{}]/.test(trimmed)) return fallback;
  return trimmed;
}

function removeNode(node) {
  if (!node) return;
  try {
    if (typeof node.remove === 'function') {
      node.remove();
    } else if (node.parentNode && typeof node.parentNode.removeChild === 'function') {
      node.parentNode.removeChild(node);
    }
  } catch { /* ignore */ }
}

/**
 * Launches a lightweight GPU-composited (`translate3d` + `scale`) glowing badge
 * along a curved arc from a picked draft card to its target skill slot.
 * Fires `onLand()` immediately without DOM mutation when `reduced` or on stub DOM.
 */
export function flyIconToTarget(
  doc,
  sourceElOrRect,
  targetElOrRect,
  {
    iconNode,
    color = '#38f2ff',
    duration = 350,
    reduced = false,
    onLand,
  } = {},
) {
  const targetDoc = doc || sourceElOrRect?.ownerDocument || targetElOrRect?.ownerDocument || globalThis.document || null;
  const srcRect = resolveRect(sourceElOrRect);
  const dstRect = resolveRect(targetElOrRect);
  const raf = globalThis.requestAnimationFrame;
  const canAnimate = reduced !== true
    && Number.isFinite(duration)
    && duration > 0
    && typeof raf === 'function'
    && targetDoc != null
    && typeof targetDoc.createElement === 'function'
    && targetDoc.body != null
    && typeof targetDoc.body.appendChild === 'function'
    && !isDegenerateRect(srcRect)
    && !isDegenerateRect(dstRect);

  if (!canAnimate) {
    if (typeof onLand === 'function') onLand();
    return {cancel() {}};
  }

  const safeColor = sanitizeColor(color, '#38f2ff');
  const sx = srcRect.left + srcRect.width * 0.5;
  const sy = srcRect.top + srcRect.height * 0.5;
  const tx = dstRect.left + dstRect.width * 0.5;
  const ty = dstRect.top + dstRect.height * 0.5;
  const mx = (sx + tx) * 0.5;
  const dist = Math.hypot(tx - sx, ty - sy);
  const arcLift = Math.min(110, Math.max(32, dist * 0.28));
  const sideBend = (sx > tx ? -1 : 1) * Math.min(54, dist * 0.14);
  const cx = mx + sideBend;
  const cy = Math.min(sy, ty) - arcLift;

  function arcPoint(u) {
    const t = clamp01(u);
    const inv = 1 - t;
    return {
      x: inv * inv * sx + 2 * inv * t * cx + t * t * tx,
      y: inv * inv * sy + 2 * inv * t * cy + t * t * ty,
    };
  }

  const nodes = [];
  const trailDots = [];
  const TRAIL_COUNT = 3;

  for (let i = 0; i < TRAIL_COUNT; i += 1) {
    const dot = targetDoc.createElement('div');
    dot.className = 'ff-fly-trail';
    dot.setAttribute?.('aria-hidden', 'true');
    const st = dot.style || {};
    st.position = 'fixed';
    st.left = '0';
    st.top = '0';
    st.width = '14px';
    st.height = '14px';
    st.marginLeft = '-7px';
    st.marginTop = '-7px';
    st.borderRadius = '999px';
    st.pointerEvents = 'none';
    st.zIndex = '119';
    st.willChange = 'transform, opacity';
    st.background = safeColor;
    st.boxShadow = `0 0 12px ${safeColor}`;
    st.opacity = '0';
    st.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) scale(0.5)`;
    trailDots.push(dot);
    nodes.push(dot);
  }

  const badge = targetDoc.createElement('div');
  badge.className = 'ff-fly-badge';
  badge.setAttribute?.('aria-hidden', 'true');
  const bs = badge.style || {};
  bs.position = 'fixed';
  bs.left = '0';
  bs.top = '0';
  bs.width = '44px';
  bs.height = '44px';
  bs.marginLeft = '-22px';
  bs.marginTop = '-22px';
  bs.display = 'flex';
  bs.alignItems = 'center';
  bs.justifyContent = 'center';
  bs.borderRadius = '12px';
  bs.pointerEvents = 'none';
  bs.zIndex = '120';
  bs.willChange = 'transform, opacity';
  bs.background = 'radial-gradient(circle at 50% 42%, rgba(16, 26, 48, 0.96), rgba(6, 11, 22, 0.92))';
  bs.border = `2px solid ${safeColor}`;
  bs.boxShadow = `0 0 18px ${safeColor}, inset 0 0 8px ${safeColor}`;
  bs.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) scale(1.16)`;
  bs.opacity = '1';

  if (iconNode && typeof iconNode.cloneNode === 'function') {
    try {
      badge.appendChild(iconNode.cloneNode(true));
    } catch { /* ignore */ }
  } else if (typeof iconNode === 'string' && iconNode) {
    const label = targetDoc.createElement('span');
    label.textContent = iconNode;
    badge.appendChild(label);
  } else {
    const core = targetDoc.createElement('span');
    const cs = core.style || {};
    cs.width = '14px';
    cs.height = '14px';
    cs.borderRadius = '999px';
    cs.background = safeColor;
    cs.boxShadow = `0 0 10px ${safeColor}`;
    badge.appendChild(core);
  }
  nodes.push(badge);

  for (const node of nodes) {
    targetDoc.body.appendChild(node);
  }

  let cleaned = false;
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    for (const node of nodes) removeNode(node);
  }

  const handle = tween({
    from: 0,
    to: 1,
    duration,
    ease: (p) => p,
    reduced: false,
    onUpdate(_val, p) {
      const e = MOTION.ease.outCubic(p);
      const pt = arcPoint(e);
      const scale = 1.16 - 0.48 * e + Math.sin(p * Math.PI) * 0.14;
      const alpha = p > 0.86 ? clamp01((1 - p) / 0.14) : 1;
      if (badge.style) {
        badge.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
        badge.style.opacity = alpha.toFixed(3);
      }
      for (let i = 0; i < TRAIL_COUNT; i += 1) {
        const dot = trailDots[i];
        const tp = Math.max(0, p - (i + 1) * 0.065);
        const te = MOTION.ease.outCubic(tp);
        const tpt = arcPoint(te);
        const tScale = (0.78 - i * 0.18) * (1 - 0.35 * te);
        const tAlpha = tp <= 0 ? 0 : (0.62 - i * 0.18) * alpha;
        if (dot.style) {
          dot.style.transform = `translate3d(${tpt.x.toFixed(1)}px, ${tpt.y.toFixed(1)}px, 0) scale(${tScale.toFixed(3)})`;
          dot.style.opacity = tAlpha.toFixed(3);
        }
      }
    },
    onComplete() {
      cleanup();
      if (typeof onLand === 'function') onLand();
    },
  });

  return {
    cancel() {
      handle.cancel();
      cleanup();
    },
  };
}

/**
 * Smoothly rolls a numeric label (e.g. settlement coins/EXP/kills) from `fromVal` to `toVal`.
 * Cancels any in-flight roll on the same element so rapid updates never collide.
 */
export function animateNumberRoll(
  el,
  fromVal,
  toVal,
  {
    duration = 450,
    format,
    reduced = false,
    onComplete,
  } = {},
) {
  const start = Number.isFinite(Number(fromVal)) ? Number(fromVal) : 0;
  const end = Number.isFinite(Number(toVal)) ? Number(toVal) : 0;
  const fmt = typeof format === 'function' ? format : (v) => String(Math.round(v));

  if (!el || typeof el !== 'object') {
    if (typeof onComplete === 'function') onComplete();
    return {cancel() {}};
  }

  if (typeof el.__ffNumberRollCancel === 'function') {
    try { el.__ffNumberRollCancel(); } catch { /* ignore */ }
  }

  let lastText = el.textContent;
  const writeValue = (v) => {
    const next = String(fmt(v));
    if (next !== lastText) {
      lastText = next;
      el.textContent = next;
    }
  };

  let handle = null;
  const cancelRoll = () => {
    if (el.__ffNumberRollCancel === cancelRoll) {
      el.__ffNumberRollCancel = null;
    }
    handle?.cancel();
  };
  el.__ffNumberRollCancel = cancelRoll;

  handle = tween({
    from: start,
    to: end,
    duration,
    ease: MOTION.ease.outExpo,
    reduced: reduced === true || start === end,
    onUpdate(val, p) {
      writeValue(p >= 1 ? end : val);
    },
    onComplete() {
      writeValue(end);
      if (el.__ffNumberRollCancel === cancelRoll) {
        el.__ffNumberRollCancel = null;
      }
      if (typeof onComplete === 'function') onComplete();
    },
  });

  return {cancel: cancelRoll};
}

/**
 * Safely triggers device haptics via Vibration API when enabled & supported.
 */
export function triggerHaptic(pattern, reduced = false) {
  if (reduced === true || pattern == null || pattern === false || pattern === 0) {
    return false;
  }
  const validNumber = typeof pattern === 'number' && Number.isFinite(pattern) && pattern > 0;
  const validArray = Array.isArray(pattern)
    && pattern.length > 0
    && pattern.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)
    && pattern.some((n) => n > 0);
  if (!validNumber && !validArray) return false;

  const nav = globalThis.navigator;
  if (!nav || typeof nav.vibrate !== 'function') return false;
  try {
    return Boolean(nav.vibrate(pattern));
  } catch {
    return false;
  }
}

const PALETTE_FALLBACKS = Object.freeze({
  cyan: '#38f2ff',
  cyanDeep: '#008eb0',
  gold: '#ffb347',
  goldHi: '#ffe6a0',
  danger: '#ff3366',
  magenta: '#ff2e88',
  emerald: '#2ef296',
  ok: '#2ef296',
  violet: '#c46bff',
  xp: '#38f2ff',
  ink: '#f4f8ff',
  muted: '#93accb',
  surface0: '#040710',
  surface1: '#0a1020',
  surface2: '#111a2f',
  surface3: '#1a2744',
  elements: Object.freeze({
    physical: '#f5cd78',
    fire: '#ff6b35',
    ice: '#38f2ff',
    electric: '#ffe84d',
    wind: '#2ef296',
    energy: '#cf6eff',
  }),
  rarities: Object.freeze({
    common: '#cbd5e1',
    fine: '#2ef296',
    rare: '#38f2ff',
    epic: '#c46bff',
    legendary: '#ffb347',
    mythic: '#ff3366',
    supreme: '#ffe055',
  }),
});

const paletteCache = new WeakMap();

function pickCssVar(style, names, fallback) {
  if (!style || typeof style.getPropertyValue !== 'function') return fallback;
  for (const name of names) {
    const raw = style.getPropertyValue(name);
    const val = typeof raw === 'string' ? raw.trim() : '';
    if (val) return val;
  }
  return fallback;
}

/**
 * Reads CSS custom properties from `:root` once per document (cached) with safe
 * hex fallbacks so WebGL2, Canvas2D, and HUD share a single palette source.
 */
export function readCssPalette(doc, {force = false} = {}) {
  const targetDoc = doc || globalThis.document || null;
  if (!targetDoc || typeof targetDoc !== 'object') {
    return PALETTE_FALLBACKS;
  }
  if (!force && paletteCache.has(targetDoc)) {
    return paletteCache.get(targetDoc);
  }

  const rootEl = targetDoc.documentElement || null;
  const view = targetDoc.defaultView || globalThis.window || globalThis;
  let style = null;
  if (rootEl && typeof view?.getComputedStyle === 'function') {
    try {
      style = view.getComputedStyle(rootEl);
    } catch {
      style = null;
    }
  }

  if (!style) {
    paletteCache.set(targetDoc, PALETTE_FALLBACKS);
    return PALETTE_FALLBACKS;
  }

  const emerald = pickCssVar(style, ['--emerald', '--ok'], PALETTE_FALLBACKS.emerald);
  const ok = pickCssVar(style, ['--ok', '--emerald'], emerald);
  const cyan = pickCssVar(style, ['--cyan'], PALETTE_FALLBACKS.cyan);

  const palette = Object.freeze({
    cyan,
    cyanDeep: pickCssVar(style, ['--cyan-deep'], PALETTE_FALLBACKS.cyanDeep),
    gold: pickCssVar(style, ['--gold'], PALETTE_FALLBACKS.gold),
    goldHi: pickCssVar(style, ['--gold-hi'], PALETTE_FALLBACKS.goldHi),
    danger: pickCssVar(style, ['--danger'], PALETTE_FALLBACKS.danger),
    magenta: pickCssVar(style, ['--magenta'], PALETTE_FALLBACKS.magenta),
    emerald,
    ok,
    violet: pickCssVar(style, ['--violet', '--r-epic', '--el-energy'], PALETTE_FALLBACKS.violet),
    xp: pickCssVar(style, ['--xp', '--cyan'], cyan),
    ink: pickCssVar(style, ['--ink'], PALETTE_FALLBACKS.ink),
    muted: pickCssVar(style, ['--muted'], PALETTE_FALLBACKS.muted),
    surface0: pickCssVar(style, ['--surface-0'], PALETTE_FALLBACKS.surface0),
    surface1: pickCssVar(style, ['--surface-1'], PALETTE_FALLBACKS.surface1),
    surface2: pickCssVar(style, ['--surface-2'], PALETTE_FALLBACKS.surface2),
    surface3: pickCssVar(style, ['--surface-3'], PALETTE_FALLBACKS.surface3),
    elements: Object.freeze({
      physical: pickCssVar(style, ['--el-physical'], PALETTE_FALLBACKS.elements.physical),
      fire: pickCssVar(style, ['--el-fire'], PALETTE_FALLBACKS.elements.fire),
      ice: pickCssVar(style, ['--el-ice'], PALETTE_FALLBACKS.elements.ice),
      electric: pickCssVar(style, ['--el-electric'], PALETTE_FALLBACKS.elements.electric),
      wind: pickCssVar(style, ['--el-wind'], PALETTE_FALLBACKS.elements.wind),
      energy: pickCssVar(style, ['--el-energy'], PALETTE_FALLBACKS.elements.energy),
    }),
    rarities: Object.freeze({
      common: pickCssVar(style, ['--r-common'], PALETTE_FALLBACKS.rarities.common),
      fine: pickCssVar(style, ['--r-fine'], PALETTE_FALLBACKS.rarities.fine),
      rare: pickCssVar(style, ['--r-rare'], PALETTE_FALLBACKS.rarities.rare),
      epic: pickCssVar(style, ['--r-epic'], PALETTE_FALLBACKS.rarities.epic),
      legendary: pickCssVar(style, ['--r-legendary'], PALETTE_FALLBACKS.rarities.legendary),
      mythic: pickCssVar(style, ['--r-mythic'], PALETTE_FALLBACKS.rarities.mythic),
      supreme: pickCssVar(style, ['--r-supreme'], PALETTE_FALLBACKS.rarities.supreme),
    }),
  });

  paletteCache.set(targetDoc, palette);
  return palette;
}
