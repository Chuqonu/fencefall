// Comprehensive Fencefall v9 test suite covering:
// 1. Motion Tokens, Feedback Table & Bilingual v9 i18n (src/motion.js, src/feedback-table.js, src/i18n.js)
// 2. Pacing Stretch, Multi-Level Merge Queue & v9 Events / Recoil (src/state.js, src/systems/{drafts,waves,combat}.js)
// 3. WebGL 2 100x GTA 6 PBR Tactical Hardware & 4-Tier Dynamic Quality (src/render/gl/*)
// 4. Canvas 2D Parity & Headless !isRichCtx Smoke Tests (src/render/{renderer,effects,world}.js)
// 5. UI / HUD / Bottom Draft Drawer / Pause Modal / Lobby Host / GPU-Only CSS Perf (src/ui/*, src/styles.css)
// 6. Boot Choreography: View Transitions, In-Place Gunner Inspector, Reduced Motion & Terminal Cleanup (src/boot.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARENA,
  MAX_ACTIVE_SKILLS,
  STEP,
  WAVES_PER_STAGE,
} from '../src/shared.js';
import {
  MOTION,
  animateNumberRoll,
  flyIconToTarget,
  readCssPalette,
  triggerHaptic,
  tween,
} from '../src/motion.js';
import {
  FEEDBACK_TABLE,
  getFeedback,
} from '../src/feedback-table.js';
import {
  t as translate,
} from '../src/i18n.js';
import {
  createProfile,
  createRun,
  runXpRequired,
} from '../src/state.js';
import {
  advance,
  prepare,
} from '../src/engine.js';
import {
  chooseDraft,
  draftXpCost,
  queuePendingDraftsIfOpen,
  updateDrafts,
  xpRequiredForRunLevel,
} from '../src/systems/drafts.js';
import {
  updateWaves,
} from '../src/systems/waves.js';
import {
  damageEnemy,
  updateCombat,
} from '../src/systems/combat.js';
import {
  spawnEnemy,
} from '../src/systems/movement.js';
import {
  QUALITY_TIERS,
  getDynamicQuality,
  recordFrameTime,
  resetAdaptiveDPR,
  resizeCanvasAdaptive,
  setQualityTier,
} from '../src/render/gl/context.js';
import {
  ActorAtlasCache,
  createActorAtlasCache,
  createBiomePBRCache,
  generateFacadeAtlas,
  generateRampartPBR,
  generateRoadPBR,
} from '../src/render/gl/textures-pbr.js';
import {
  PBR_PROJECTILE_KINDS,
} from '../src/render/gl/actors3d.js';
import {
  createWebGL2BattleRenderer,
} from '../src/render/gl/index.js';
import {
  createRenderer,
} from '../src/render/renderer.js';
import {
  drawHazardsGround,
  drawHazardsOverhead,
} from '../src/render/effects.js';
import {
  drawRampartForeground,
  drawWorld,
} from '../src/render/world.js';
import {
  mountShell,
} from '../src/ui/shell.js';
import {
  renderBuildPanel,
} from '../src/ui/build-panel.js';
import {
  renderMetaPanel,
} from '../src/ui/meta-panel.js';
import {
  navIcon,
} from '../src/ui/icons.js';
import {
  computeUiMark,
  createController,
  createTerminalChoreography,
  patchGunnerInspectorLive,
  resolveViewTransitionDirection,
  runViewTransition,
} from '../src/boot.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

// ============================================================================
// LIGHTWEIGHT DOM & CANVAS STUBS (zero external dependencies)
// ============================================================================

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/u;

function createDomStub() {
  function matchesSimple(node, sel) {
    if (!node || !sel) return false;
    const trimmed = sel.trim();
    const attrMatch = /^([a-z]*)?\[([^\]=]+)(?:="([^"]*)")?\]$/i.exec(trimmed);
    if (attrMatch) {
      const [, tag, attr, val] = attrMatch;
      if (tag && node.tagName !== tag.toUpperCase()) return false;
      const actual = node.getAttribute?.(attr);
      if (val !== undefined) return actual === val;
      return actual !== null && actual !== undefined;
    }
    if (trimmed.startsWith('.')) {
      return node.classList?.contains(trimmed.slice(1)) === true;
    }
    return node.tagName === trimmed.toUpperCase();
  }

  function matchesSelector(node, selector) {
    return String(selector || '')
      .split(',')
      .some((part) => matchesSimple(node, part));
  }

  function walkFind(root, pred, out = []) {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const child of root.children || []) walkFind(child, pred, out);
    return out;
  }

  const doc = {
    title: '',
    activeElement: null,
    createElement(tag) {
      return makeNode(tag);
    },
    createElementNS(_ns, tag) {
      return makeNode(tag);
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: String(text), parent: null, parentNode: null };
    },
    querySelector(selector) {
      return walkFind(doc.body, (n) => matchesSelector(n, selector))[0] || null;
    },
    addEventListener(type, fn) {
      doc.documentElement.addEventListener(type, fn);
    },
    removeEventListener(type, fn) {
      doc.documentElement.removeEventListener(type, fn);
    },
  };

  function makeNode(tag) {
    const classSet = new Set();
    const listeners = new Map();
    const attrs = new Map();
    const node = {
      nodeType: 1,
      tagName: String(tag || '').toUpperCase(),
      ownerDocument: doc,
      children: [],
      parent: null,
      get parentNode() { return node.parent; },
      get firstElementChild() {
        return node.children.find((c) => c && c.nodeType === 1) || null;
      },
      attributes: attrs,
      dataset: {},
      style: {
        width: '',
        transform: '',
        background: '',
        setProperty(name, value) { this[name] = String(value); },
        removeProperty(name) { delete this[name]; },
      },
      get className() {
        return [...classSet].join(' ');
      },
      set className(val) {
        classSet.clear();
        for (const tok of String(val || '').split(/\s+/)) {
          if (tok) classSet.add(tok);
        }
      },
      classList: {
        add(...tokens) { for (const tok of tokens) if (tok) classSet.add(tok); },
        remove(...tokens) { for (const tok of tokens) classSet.delete(tok); },
        toggle(tok, force) {
          const on = force === undefined ? !classSet.has(tok) : Boolean(force);
          if (on) classSet.add(tok);
          else classSet.delete(tok);
          return on;
        },
        contains(tok) { return classSet.has(tok); },
      },
      _text: '',
      get textContent() {
        if (node.children.length === 0) return node._text;
        return node._text + node.children.map((c) => c?.textContent || '').join('');
      },
      set textContent(v) {
        node._text = v == null ? '' : String(v);
        for (const c of node.children) {
          if (c) { c.parent = null; }
        }
        node.children = [];
      },
      hidden: false,
      disabled: false,
      inert: false,
      scrollTop: 0,
      offsetHeight: 0,
      offsetWidth: 0,
      width: 0,
      height: 0,
      value: '',
      setAttribute(k, v) {
        const str = String(v);
        attrs.set(k, str);
        if (k === 'class') node.className = str;
        if (k.startsWith('data-')) {
          const prop = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          node.dataset[prop] = str;
        }
      },
      getAttribute(k) {
        if (k === 'class') return node.className;
        return attrs.has(k) ? attrs.get(k) : null;
      },
      removeAttribute(k) {
        attrs.delete(k);
        if (k.startsWith('data-')) {
          const prop = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          delete node.dataset[prop];
        }
      },
      append(...items) {
        for (const item of items) {
          if (item == null || item === false) continue;
          if (item.parent && item.parent !== node) {
            item.parent.children = item.parent.children.filter((c) => c !== item);
          }
          item.parent = node;
          node.children.push(item);
        }
      },
      appendChild(item) { node.append(item); return item; },
      replaceChildren(...items) {
        node._text = '';
        for (const c of node.children) { if (c) c.parent = null; }
        node.children = [];
        node.append(...items);
      },
      remove() {
        if (!node.parent) return;
        node.parent.children = node.parent.children.filter((c) => c !== node);
        node.parent = null;
      },
      addEventListener(type, fn) {
        const list = listeners.get(type) || [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type) || [];
        listeners.set(type, list.filter((item) => item !== fn));
      },
      emit(type, event = {}) {
        const payload = { target: node, stopPropagation() {}, preventDefault() {}, ...event };
        for (const fn of [...(listeners.get(type) || [])]) fn(payload);
      },
      click() {
        node.emit('click', { target: node });
        let cur = node.parent;
        while (cur) {
          cur.emit('click', { target: node });
          cur = cur.parent;
        }
      },
      querySelector(sel) {
        return walkFind(node, (n) => n !== node && matchesSelector(n, sel))[0] || null;
      },
      querySelectorAll(sel) {
        return walkFind(node, (n) => n !== node && matchesSelector(n, sel));
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (matchesSelector(cur, sel)) return cur;
          cur = cur.parent;
        }
        return null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parent;
        }
        return false;
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, width: 390, height: 48, right: 390, bottom: 48 };
      },
      setPointerCapture() {},
      releasePointerCapture() {},
      focus() { doc.activeElement = node; },
    };
    return node;
  }

  doc.documentElement = makeNode('html');
  doc.body = makeNode('body');
  doc.documentElement.append(doc.body);
  return doc;
}

function findByTestId(node, id) {
  if (!node) return null;
  if (node.getAttribute?.('data-testid') === id) return node;
  for (const child of node.children || []) {
    const found = findByTestId(child, id);
    if (found) return found;
  }
  return null;
}

function findAllNodes(node, pred, out = []) {
  if (!node) return out;
  if (pred(node)) out.push(node);
  for (const child of node.children || []) findAllNodes(child, pred, out);
  return out;
}

function makeRichCanvasMock(width = ARENA.width, height = ARENA.height) {
  const noopGrad = { addColorStop() {} };
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'medium',
    save() {},
    restore() {},
    setTransform() {},
    resetTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    transform() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    arcTo() {},
    ellipse() {},
    rect() {},
    roundRect() {},
    clip() {},
    fill() {},
    stroke() {},
    clearRect() {},
    strokeRect() {},
    setLineDash() {},
    getLineDash() { return []; },
    drawImage() {},
    createLinearGradient() { return noopGrad; },
    createRadialGradient() { return noopGrad; },
    createConicGradient() { return noopGrad; },
    createPattern() { return {}; },
    measureText(text) { return { width: String(text || '').length * 5 }; },
    fillRect() {},
    fillText() {},
    strokeText() {},
  };
  return {
    canvas: {
      width,
      height,
      style: {},
      getContext(kind) { return kind === '2d' ? ctx : null; },
      getBoundingClientRect() { return { left: 0, top: 0, width, height, right: width, bottom: height }; },
    },
    ctx,
  };
}

function makeMinimalCanvasMock(width = ARENA.width, height = ARENA.height) {
  // Deliberately omits beginPath/arc/createLinearGradient/createRadialGradient -> !isRichCtx(ctx)
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    clearRect() {},
    strokeRect() {},
    fillRect() {},
    fillText() {},
    strokeText() {},
  };
  return {
    canvas: {
      width,
      height,
      style: {},
      getContext(kind) { return kind === '2d' ? ctx : null; },
      getBoundingClientRect() { return { left: 0, top: 0, width, height, right: width, bottom: height }; },
    },
    ctx,
  };
}

function freshBattleState({ stage = 1, seed = 909, runId = 'v9-test', profile = null } = {}) {
  const state = prepare(createRun({
    seed,
    difficulty: 'normal',
    stage,
    runId,
    profile: profile || createProfile('en'),
  }));
  state.gun.fireTimer = 999;
  state.events = [];
  return state;
}

// ============================================================================
// 1. MOTION TOKENS, FEEDBACK TABLE & BILINGUAL v9 I18N
// ============================================================================

test('v9 motion & feedback-table: MOTION tokens, reducedMotion zeroing, banner i18n & headless helpers', () => {
  // MOTION duration tokens exist, are positive, and increase monotonically
  for (const key of ['instant', 'fast', 'mid', 'slow']) {
    assert.equal(typeof MOTION.dur[key], 'number', `MOTION.dur.${key} must be a number`);
    assert.ok(MOTION.dur[key] > 0, `MOTION.dur.${key} must be positive`);
  }
  assert.ok(MOTION.dur.instant < MOTION.dur.fast);
  assert.ok(MOTION.dur.fast < MOTION.dur.mid);
  assert.ok(MOTION.dur.mid < MOTION.dur.slow);

  // MOTION easing curves evaluate cleanly at endpoints and mid-range
  for (const easeName of ['outExpo', 'backOut', 'anticipate', 'outCubic', 'inOutQuad']) {
    const fn = MOTION.ease[easeName];
    assert.equal(typeof fn, 'function', `MOTION.ease.${easeName} must be a function`);
    assert.equal(fn(0), 0, `${easeName}(0) === 0`);
    assert.equal(fn(1), 1, `${easeName}(1) === 1`);
    assert.equal(Number.isFinite(fn(0.5)), true, `${easeName}(0.5) is finite`);
  }

  // FEEDBACK_TABLE & getFeedback(type, false) vs getFeedback(type, true)
  const expectedTypes = [
    'hit', 'crit', 'point_blank', 'kill', 'boss_kill', 'boss_warning',
    'boss_enrage', 'wave_start', 'wave_clear', 'wave_surge',
    'fence_hit', 'fence_low', 'level_up', 'draft_pick',
    'overdrive_ready', 'overdrive_activate', 'victory', 'defeat',
  ];
  assert.equal(getFeedback('nonexistent_event_xyz', false), null);
  assert.equal(getFeedback(null, true), null);

  for (const type of expectedTypes) {
    const full = getFeedback(type, false);
    const reduced = getFeedback(type, true);
    assert.ok(full && typeof full === 'object', `getFeedback('${type}', false) exists`);
    assert.ok(reduced && typeof reduced === 'object', `getFeedback('${type}', true) exists`);

    if (Object.hasOwn(full, 'shake')) assert.equal(reduced.shake, 0, `${type}: reduced shake === 0`);
    if (Object.hasOwn(full, 'zoom')) assert.equal(reduced.zoom, 0, `${type}: reduced zoom === 0`);
    if (Object.hasOwn(full, 'haptic')) assert.equal(reduced.haptic, 0, `${type}: reduced haptic === 0`);
    if (Object.hasOwn(full, 'slowmo')) assert.equal(reduced.slowmo, null, `${type}: reduced slowmo === null`);

    if (typeof full.banner === 'string') {
      const enVal = translate('en', full.banner);
      const zhVal = translate('zh', full.banner);
      assert.ok(enVal && enVal !== full.banner, `banner '${full.banner}' resolves in en`);
      assert.ok(zhVal && zhVal !== full.banner, `banner '${full.banner}' resolves in zh`);
    }
  }

  // Verify juicy intensity on key events when reduced === false
  assert.ok(getFeedback('boss_kill', false).shake > 0.4);
  assert.ok(getFeedback('boss_kill', false).zoom > 0);
  assert.ok(Array.isArray(getFeedback('boss_kill', false).slowmo));
  assert.ok(Array.isArray(getFeedback('boss_kill', false).haptic));
  assert.ok(getFeedback('boss_warning', false).introMs >= 1000);
  assert.ok(getFeedback('overdrive_activate', false).zoom > 0);
  assert.ok(getFeedback('victory', false).hitstop >= 200);
  assert.ok(getFeedback('defeat', false).hitstop >= 200);

  // Verify all new v9 i18n keys resolve cleanly in both en & zh
  const v9Keys = [
    ['draftQueueBadge', { n: 2 }],
    ['draftPickBtn', {}],
    ['draftDetailsBtn', {}],
    ['pauseTitle', {}],
    ['pauseResume', {}],
    ['pauseSpeed', {}],
    ['pauseSound', {}],
    ['pauseRestart', {}],
    ['pauseExit', {}],
    ['bossIncoming', {}],
    ['bossDown', {}],
    ['bossEnraged', {}],
    ['waveCleared', {}],
    ['victoryBanner', {}],
    ['defeatBanner', {}],
    ['manualAimBonus', {}],
    ['dragAimTutorial', {}],
    ['waveSegLabel', { cur: 3, max: 20 }],
    ['qualityUltra', {}],
    ['qualityHigh', {}],
    ['qualityBalanced', {}],
    ['qualityLite', {}],
  ];
  for (const [key, vars] of v9Keys) {
    for (const lang of ['en', 'zh']) {
      const val = translate(lang, key, vars);
      assert.ok(val && val !== key, `i18n '${key}' (${lang}) must resolve`);
      assert.equal(val.includes('{'), false, `i18n '${key}' (${lang}) has unresolved placeholder: ${val}`);
    }
  }

  // Headless Node motion helpers complete synchronously with zero errors
  let tweenVal = -1;
  let tweenDone = false;
  const tw = tween({
    from: 10,
    to: 250,
    duration: 300,
    ease: MOTION.ease.outExpo,
    onUpdate(v) { tweenVal = v; },
    onComplete() { tweenDone = true; },
  });
  assert.equal(tweenVal, 250);
  assert.equal(tweenDone, true);
  assert.equal(typeof tw.cancel, 'function');

  const rollEl = { textContent: '0' };
  let rollDone = false;
  animateNumberRoll(rollEl, 0, 1234, {
    duration: 450,
    format: (v) => `+${Math.round(v)}`,
    onComplete() { rollDone = true; },
  });
  assert.equal(rollEl.textContent, '+1234');
  assert.equal(rollDone, true);

  let landed = false;
  flyIconToTarget(null, null, null, {
    reduced: true,
    onLand() { landed = true; },
  });
  assert.equal(landed, true);

  assert.equal(triggerHaptic(20, true), false, 'triggerHaptic respects reducedMotion');
  const pal = readCssPalette(null, { force: true });
  assert.ok(pal.cyan && pal.gold && pal.danger && pal.elements?.fire);
});

// ============================================================================
// 2. PACING STRETCH, MULTI-LEVEL MERGE QUEUE & v9 EVENTS / RECOIL
// ============================================================================

test('v9 pacing: fast Lv 1-3 hook vs stretched Lv 6+ XP curve and Level 4+ MIN_LATE_DRAFT_INTERVAL gate', () => {
  // Lv 1-5 preserve crisp early hook; Lv 6+ stretches smoothly up to 1.14x
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((lv) => runXpRequired(lv)),
    [32, 51, 74, 101, 133],
  );
  for (let lv = 1; lv <= 20; lv += 1) {
    assert.equal(runXpRequired(lv), draftXpCost(lv), `runXpRequired(${lv}) matches draftXpCost(${lv})`);
  }
  for (let lv = 6; lv <= 20; lv += 1) {
    const base = xpRequiredForRunLevel(lv);
    const stretched = draftXpCost(lv);
    assert.ok(stretched > base, `Lv.${lv} stretched XP (${stretched}) > base (${base})`);
  }

  // Lv 1-3 opens immediately without pacing deferral
  const early = freshBattleState({ seed: 901, runId: 'v9-pacing-early' });
  early.level = 2;
  early.lastDraftAt = 5.0;
  early.time = 8.0; // only 3s elapsed
  early.nextDraftXp = draftXpCost(2);
  early.xp = early.nextDraftXp + 2;
  const earlyRes = updateDrafts(early);
  assert.equal(earlyRes.ok, true, 'Lv 2 draft opens immediately without pacing deferral');
  assert.equal(early.phase, 'draft');

  // Lv 4+ with healthy wall & <17s elapsed defers popup while banking XP
  const late = freshBattleState({ seed: 902, runId: 'v9-pacing-late' });
  late.level = 4;
  late.lastDraftAt = 20.0;
  late.time = 30.0; // 10s elapsed (< 17.0s MIN_LATE_DRAFT_INTERVAL)
  late.nextDraftXp = draftXpCost(4);
  late.xp = late.nextDraftXp + 5; // 1 level ready (< MAX_BATCHED_PICKS 3)
  const deferred = updateDrafts(late);
  assert.equal(deferred.ok, false);
  assert.equal(deferred.reason, 'pacing_deferred');
  assert.equal(late.phase, 'playing');

  // Releasing via elapsed >= 17.0s opens cleanly
  late.time = 37.5;
  const opened = updateDrafts(late);
  assert.equal(opened.ok, true, 'Lv 4+ opens once MIN_LATE_DRAFT_INTERVAL (17s) passes');
  assert.equal(late.phase, 'draft');
});

test('v9 multi-level merge queue: banks multi-level XP into pendingDrafts/queuedPicks and drains in a single open session', () => {
  const state = freshBattleState({ seed: 903, runId: 'v9-merge-queue' });
  state.level = 1;
  state.nextDraftXp = draftXpCost(1);
  // Enough XP to cross 3 levels at once (Lv 1 -> Lv 4)
  state.xp = draftXpCost(1) + draftXpCost(2) + draftXpCost(3) + 4;
  state.time = 6.0;

  const openRes = updateDrafts(state);
  assert.equal(openRes.ok, true);
  assert.equal(state.phase, 'draft');
  assert.equal(state.level, 4);
  assert.equal(state.pendingDrafts, 2, '2 remaining picks queued behind active pick');
  assert.equal(state.draft.queuedPicks, 2);
  assert.equal(state.draft.options.length, 3);

  const openEv = state.events.find((e) => e.type === 'draft_open');
  const lvEv = state.events.find((e) => e.type === 'level_up');
  assert.ok(openEv && openEv.queuedPicks === 2, 'draft_open carries queuedPicks=2');
  assert.ok(lvEv && lvEv.level === 4 && lvEv.queued === 2, 'level_up carries level=4 & queued=2');

  // Gaining extra XP while draft is ALREADY open queues directly via queuePendingDraftsIfOpen
  state.xp = draftXpCost(4) + 2;
  const extra = queuePendingDraftsIfOpen(state);
  assert.equal(extra, 1);
  assert.equal(state.level, 5);
  assert.equal(state.pendingDrafts, 3);
  assert.equal(state.draft.queuedPicks, 3);

  // Drain all 4 merged picks inside the SAME open draft session without closing between levels
  // With pendingDrafts=3 behind the active pick:
  // Pick 1 -> queuedPicks=2 (draft open), Pick 2 -> queuedPicks=1 (draft open),
  // Pick 3 -> queuedPicks=0 (draft open for final pick), Pick 4 -> queuedPicks=0 (playing!)
  const expectedSteps = [
    { queuedAfter: 2, phaseAfter: 'draft' },
    { queuedAfter: 1, phaseAfter: 'draft' },
    { queuedAfter: 0, phaseAfter: 'draft' },
    { queuedAfter: 0, phaseAfter: 'playing' },
  ];
  const pickEvents = [];
  for (const step of expectedSteps) {
    state.events = [];
    const pick = chooseDraft(state, 0);
    assert.equal(pick.ok, true, pick.reason);
    const ev = state.events.find((e) => e.type === 'draft_pick');
    assert.ok(ev, 'chooseDraft emits draft_pick');
    assert.equal(typeof ev.cardId, 'string');
    assert.equal(typeof ev.skillId, 'string');
    assert.equal(Number.isInteger(ev.slotIndex), true);
    assert.equal(typeof ev.isNew, 'boolean');
    assert.equal(ev.queuedPicks, step.queuedAfter);
    pickEvents.push(ev);

    assert.equal(state.phase, step.phaseAfter);
    assert.equal(state.pendingDrafts, step.queuedAfter);
    if (step.phaseAfter === 'draft') {
      assert.equal(state.draft.queuedPicks, step.queuedAfter);
      assert.equal(state.draft.options.length, 3);
    } else {
      assert.equal(state.draft, null);
    }
  }
  assert.equal(pickEvents.length, 4);
});

test('v9 combat & wave events: xp_orb, hit targetId, visual-only hitFlashTimer/hitRecoil decay & enriched boss_warning', () => {
  const state = freshBattleState({ stage: 20, seed: 904, runId: 'v9-events' });
  const target = spawnEnemy(state, 'walker', { x: 180, y: 240, hp: 500, exactStats: true });
  const yBefore = target.y;

  // Direct hit emits `hit` with targetId and sets visual-only hitFlashTimer & hitRecoil without mutating y
  const applied = damageEnemy(state, target, 80, {
    element: 'physical',
    skillId: 'gun',
    forceCrit: true,
    isDot: false,
  });
  assert.ok(applied > 0);
  assert.equal(target.y, yBefore, 'visual hitRecoil must never drift simulation enemy.y');
  assert.equal(target.hitFlashTimer, 0.06);
  assert.ok(target.hitRecoil >= 0.85, `expected crit recoil >= 0.85, got ${target.hitRecoil}`);

  const hitEv = state.events.find((e) => e.type === 'hit');
  assert.ok(hitEv, 'hit event emitted');
  assert.equal(hitEv.targetId, target.id, 'hit event carries targetId for 160ms aggregation');

  // Visual timers decay cleanly in updateCombat without breaking deterministic combat
  for (let i = 0; i < 15; i += 1) {
    updateCombat(state, STEP);
  }
  assert.equal(target.hitFlashTimer, 0, 'hitFlashTimer decays to 0');
  assert.equal(target.hitRecoil, 0, 'hitRecoil decays to 0');

  // Killing the enemy emits xp_orb with position & XP amount
  state.events = [];
  damageEnemy(state, target, 10000, { element: 'fire', source: 'gun', isDot: false });
  const xpOrbEv = state.events.find((e) => e.type === 'xp_orb');
  assert.ok(xpOrbEv, 'kill emits xp_orb event');
  assert.equal(Number.isFinite(xpOrbEv.x), true);
  assert.equal(Number.isFinite(xpOrbEv.y), true);
  assert.ok(xpOrbEv.amount > 0);
  assert.equal(typeof xpOrbEv.isElite, 'boolean');
  assert.equal(typeof xpOrbEv.isBoss, 'boolean');

  // Wave 20 emits enriched boss_warning with bilingual bossName & weaknesses/resists/immunities
  const bossState = freshBattleState({ stage: 20, seed: 905, runId: 'v9-boss-warn' });
  bossState.director.nextWave = 19; // Wave 20 index
  bossState.time = 200;
  bossState.events = [];
  updateWaves(bossState, STEP);
  const warnEv = bossState.events.find((e) => e.type === 'boss_warning');
  assert.ok(warnEv, 'Wave 20 emits boss_warning');
  assert.equal(warnEv.wave, 20);
  assert.ok(typeof warnEv.bossId === 'string' && warnEv.bossId.length > 0);
  assert.ok(warnEv.bossName && warnEv.bossName.en && warnEv.bossName.zh, 'boss_warning carries localized bossName');
  assert.equal(Array.isArray(warnEv.weaknesses), true);
  assert.equal(Array.isArray(warnEv.resists), true);
  assert.equal(Array.isArray(warnEv.immunities), true);
});

// ============================================================================
// 3. WEBGL 2 100x GTA 6 PBR TACTICAL HARDWARE & 4-TIER DYNAMIC QUALITY
// ============================================================================

test('v9 WebGL 2 dynamic quality: QUALITY_TIERS, adaptive downshift/upshift, lock & software-GL safe cap', () => {
  // All 4 tiers exist with monotonic budgets
  for (const name of ['ultra', 'high', 'balanced', 'lite']) {
    const t = QUALITY_TIERS[name];
    assert.ok(t, `QUALITY_TIERS.${name} exists`);
    assert.equal(t.tier, name);
  }
  assert.ok(QUALITY_TIERS.ultra.bloomPasses > QUALITY_TIERS.high.bloomPasses);
  assert.ok(QUALITY_TIERS.high.bloomPasses > QUALITY_TIERS.balanced.bloomPasses);
  assert.ok(QUALITY_TIERS.balanced.bloomPasses > QUALITY_TIERS.lite.bloomPasses);
  assert.ok(QUALITY_TIERS.ultra.maxLights >= QUALITY_TIERS.high.maxLights);
  assert.ok(QUALITY_TIERS.high.maxLights > QUALITY_TIERS.balanced.maxLights);
  assert.ok(QUALITY_TIERS.balanced.maxLights > QUALITY_TIERS.lite.maxLights);

  // Hardware GPU starts at 'high', downshifts on slow frames, upshifts up to 'ultra' on fast frames
  const hwCanvas = { width: 360, height: 640 };
  const hwCaps = { isSoftwareRenderer: false, maxTextureSize: 4096 };
  resetAdaptiveDPR(hwCanvas, hwCaps);
  assert.equal(getDynamicQuality(hwCanvas, hwCaps).tier, 'high');

  for (let i = 0; i < 42; i += 1) recordFrameTime(hwCanvas, 29, hwCaps);
  assert.equal(getDynamicQuality(hwCanvas, hwCaps).tier, 'balanced', 'sustained 29ms demotes high -> balanced');

  for (let i = 0; i < 42; i += 1) recordFrameTime(hwCanvas, 31, hwCaps);
  assert.equal(getDynamicQuality(hwCanvas, hwCaps).tier, 'lite', 'sustained 31ms demotes balanced -> lite');

  // Fast frames promote lite -> balanced -> high -> ultra
  for (let i = 0; i < 90; i += 1) recordFrameTime(hwCanvas, 8, hwCaps);
  assert.equal(getDynamicQuality(hwCanvas, hwCaps).tier, 'balanced', 'fast 8ms promotes lite -> balanced');
  for (let i = 0; i < 90; i += 1) recordFrameTime(hwCanvas, 8, hwCaps);
  assert.equal(getDynamicQuality(hwCanvas, hwCaps).tier, 'high', 'fast 8ms promotes balanced -> high');
  for (let i = 0; i < 90; i += 1) recordFrameTime(hwCanvas, 8, hwCaps);
  assert.equal(getDynamicQuality(hwCanvas, hwCaps).tier, 'ultra', 'fast 8ms promotes high -> ultra');

  // Manual tier lock & unlock via setQualityTier
  const locked = setQualityTier(hwCanvas, 'lite', hwCaps);
  assert.equal(locked.tier, 'lite');
  for (let i = 0; i < 100; i += 1) recordFrameTime(hwCanvas, 5, hwCaps);
  assert.equal(getDynamicQuality(hwCanvas, hwCaps).tier, 'lite', 'locked tier does not auto-promote');
  setQualityTier(hwCanvas, null, hwCaps);

  // Software GPU (SwiftShader/llvmpipe) safe cap: starts at balanced, dprCap <= 1.0, texSize 512, never exceeds balanced
  const swCanvas = { width: 360, height: 640 };
  const swCaps = { isSoftwareRenderer: true, maxTextureSize: 4096 };
  resetAdaptiveDPR(swCanvas, swCaps);
  const swInit = getDynamicQuality(swCanvas, swCaps);
  assert.equal(swInit.tier, 'balanced');
  assert.ok(swInit.dprCap <= 1.0, `software GPU dprCap must be <= 1.0, got ${swInit.dprCap}`);
  assert.equal(swInit.texSize, 512);
  for (let i = 0; i < 120; i += 1) recordFrameTime(swCanvas, 4, swCaps);
  assert.equal(getDynamicQuality(swCanvas, swCaps).tier, 'balanced', 'software GPU stays safely capped at balanced');

  const resized = resizeCanvasAdaptive(null, swCanvas, 360, 640, 2.5);
  assert.equal(resized.tier, 'balanced');
  assert.ok(resized.dpr <= 1.0);

  // Headless createWebGL2BattleRenderer degrades cleanly to null
  assert.equal(createWebGL2BattleRenderer(makeMinimalCanvasMock().canvas), null);
});

test('v9 WebGL 2 PBR hardware pipeline: textures-pbr bakers, actors3d routing, vfx3d non-blob, world3d urban props & postprocess CAS', () => {
  // Verify runtime exports & ActorAtlasCache baker methods
  assert.equal(typeof generateRoadPBR, 'function');
  assert.equal(typeof generateRampartPBR, 'function');
  assert.equal(typeof generateFacadeAtlas, 'function');
  assert.equal(typeof createBiomePBRCache, 'function');
  assert.equal(typeof createActorAtlasCache, 'function');
  assert.equal(typeof ActorAtlasCache.prototype.getDroneSprite, 'function');
  assert.equal(typeof ActorAtlasCache.prototype.getMineSprite, 'function');
  assert.equal(typeof ActorAtlasCache.prototype.getVehicleSprite, 'function');
  assert.equal(typeof ActorAtlasCache.prototype.getHazardPropSprite, 'function');

  for (const kind of ['thermobaric', 'interceptor_missile', 'dry_ice', 'dry_ice_shard', 'glacier', 'air_blade']) {
    assert.equal(PBR_PROJECTILE_KINDS.has(kind), true, `PBR_PROJECTILE_KINDS includes ${kind}`);
  }

  // Static contract audit across all WebGL 2 modules
  const texSrc = readRepoFile('src/render/gl/textures-pbr.js');
  assert.match(texSrc, /\bcrackTex\b/, 'textures-pbr bakes progressive wall crackTex');
  assert.match(texSrc, /if\s*\(\s*crackTex\s*\)\s*gl\.deleteTexture\(crackTex\)/, 'textures-pbr disposes crackTex');

  const actorsSrc = readRepoFile('src/render/gl/actors3d.js');
  for (const token of [
    'renderGroundHardware',
    'renderAerialHardware',
    'getHardwareCounts',
    'getMineSprite',
    'getDroneSprite',
    'getVehicleSprite',
    'getHazardPropSprite',
    'frag_mine',
    'repair_drone',
    'armored_car',
    'heavy_tank',
    'scorched_train',
    'ice_storm',
  ]) {
    assert.ok(actorsSrc.includes(token), `actors3d.js includes '${token}'`);
  }

  const vfxSrc = readRepoFile('src/render/gl/vfx3d.js');
  assert.match(vfxSrc, /Mode 7:.*Laser Trigger Ring|frag_mine.*laser trip-ring/i, 'vfx3d renders razor-thin laser trip-ring for frag_mine (no opaque blob)');
  assert.match(vfxSrc, /actors3d/, 'vfx3d defers solid hardware bodies to actors3d PBR pipeline');

  const worldSrc = readRepoFile('src/render/gl/world3d.js');
  assert.match(worldSrc, /SECTOR 09/, 'world3d includes SECTOR 09 overhead gantry signage');
  assert.match(worldSrc, /crackTex/, 'world3d binds crackTex for progressive wall fractures');
  assert.match(worldSrc, /Jersey/i, 'world3d includes concrete Jersey barriers');
  assert.match(worldSrc, /cruiser|NCPD/i, 'world3d includes parked patrol cruisers');

  const postSrc = readRepoFile('src/render/gl/postprocess.js');
  assert.match(postSrc, /bloomPasses/, 'postprocess honors dynamic bloomPasses');
  assert.match(postSrc, /uSharpness/, 'postprocess includes uSharpness CAS sharpening uniform');

  const glIndexSrc = readRepoFile('src/render/gl/index.js');
  assert.match(glIndexSrc, /lastReducedMotion/, 'gl/index tracks & honors lastReducedMotion');
  assert.match(glIndexSrc, /getDynamicQuality/, 'gl/index queries getDynamicQuality');
  assert.match(glIndexSrc, /recordFrameTime/, 'gl/index feeds recordFrameTime');
  assert.match(glIndexSrc, /skipBossIntro/, 'gl/index exposes skipBossIntro');
  assert.match(glIndexSrc, /hardwareActors/, 'gl/index exposes hardwareActors telemetry');
});

// ============================================================================
// 4. CANVAS 2D PARITY & HEADLESS !isRichCtx SMOKE RENDERING
// ============================================================================

test('v9 Canvas 2D parity: headless !isRichCtx and rich 2D smoke renders with all hardware, cracks, XP orbs, boss intro & reducedMotion', () => {
  const state = freshBattleState({ stage: 20, seed: 906, runId: 'v9-2d-smoke' });
  state.time = 22.5;
  state.wave.current = 20;
  // Cracked wall (<20% HP)
  state.fence.maxHp = 2000;
  state.fence.hp = 320;
  state.fence.flashTimer = 0.08;
  state.manualAim = { active: true, x: 180, y: 260 };

  const z1 = spawnEnemy(state, 'walker', { x: 140, y: 260, hp: 200, exactStats: true });
  z1.hitFlashTimer = 0.05;
  z1.hitRecoil = 0.7;
  const boss = spawnEnemy(state, 'boss_abyssal', { x: 180, y: 150, hp: 50000, maxHp: 50000, isBoss: true, exactStats: true });
  boss.hitFlashTimer = 0.04;
  boss.hitRecoil = 0.4;

  state.hazards = [
    { id: 'h1', kind: 'frag_mine', x: 130, y: 390, radius: 24, life: 6, maxLife: 10 },
    { id: 'h2', kind: 'drone', x: 210, y: 280, radius: 18, life: 8, maxLife: 12 },
    { id: 'h3', kind: 'repair_drone', x: 180, y: 470, radius: 18, life: 8, maxLife: 12 },
    { id: 'h4', kind: 'armored_car', x: 160, y: 340, vx: 0, vy: -120, radius: 24, life: 3, maxLife: 4 },
    { id: 'h5', kind: 'ice_storm', x: 240, y: 310, radius: 48, life: 4, maxLife: 5 },
    { id: 'h6', kind: 'fuel_fire', x: 100, y: 350, radius: 36, life: 4, maxLife: 5 },
  ];
  state.projectiles = [
    { id: 'p1', kind: 'thermobaric', element: 'fire', x: 180, y: 360, vx: 0, vy: -260, radius: 8 },
    { id: 'p2', kind: 'dry_ice', element: 'ice', x: 200, y: 320, vx: 20, vy: -240, radius: 7 },
  ];

  const v9EventBatch = [
    { type: 'xp_orb', x: 150, y: 260, amount: 18, isElite: false, isBoss: false },
    { type: 'xp_orb', x: 190, y: 180, amount: 65, isElite: true, isBoss: false },
    { type: 'level_up', level: 4, queued: 1 },
    {
      type: 'boss_warning',
      wave: 20,
      bossId: 'boss_abyssal',
      bossName: { en: 'Abyssal Sovereign', zh: '深渊领主' },
      tier: 'S',
      weaknesses: ['fire', 'electric'],
      resists: ['ice'],
      immunities: [],
    },
    { type: 'hit', targetId: z1.id, x: z1.x, y: z1.y, amount: 42, crit: false, element: 'physical' },
    { type: 'hit', targetId: z1.id, x: z1.x, y: z1.y, amount: 45, crit: false, element: 'physical' },
    { type: 'hit', targetId: boss.id, x: boss.x, y: boss.y, amount: 980, crit: true, pointBlank: true, element: 'fire' },
    { type: 'fence_hit', amount: 120, hp: 320, maxHp: 2000 },
    { type: 'wave_surge', wave: 18 },
    { type: 'boss_kill', x: 180, y: 150 },
  ];

  for (const mockFactory of [makeMinimalCanvasMock, makeRichCanvasMock]) {
    for (const reducedMotion of [false, true]) {
      const { canvas, ctx } = mockFactory();
      const renderer = createRenderer(canvas);
      assert.doesNotThrow(() => {
        renderer.ingestEvents(v9EventBatch, { reducedMotion });
        renderer.draw(state, { reducedMotion, lang: 'zh', settings: { reducedMotion } });
        state.time += 0.25;
        renderer.draw(state, { reducedMotion, lang: 'en', settings: { reducedMotion } });
        // Direct hazard & world parity draws
        drawWorld(ctx, state, { reducedMotion });
        drawHazardsGround(ctx, state.hazards, state.time, reducedMotion);
        drawHazardsOverhead(ctx, state.hazards, state.time, reducedMotion);
        drawRampartForeground(ctx, state, { reducedMotion });
      }, `2D smoke render failed (reducedMotion=${reducedMotion})`);
      renderer.destroy();
    }
  }
});

// ============================================================================
// 5. UI / HUD / BOTTOM DRAFT DRAWER / PAUSE MODAL / LOBBY HOST / CSS PERF
// ============================================================================

test('v9 build-panel: Bottom Draft Drawer, draft-queue-badge, collapsible desc, synergy-lit, zero emoji & in-place Gunner Inspector', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const profile = createProfile('zh');
    const state = freshBattleState({ stage: 1, seed: 907, profile, runId: 'v9-drawer' });
    state.learnedSkills = ['thermobaric'];
    state.upgrades = { learn_thermobaric: 1 };
    state.phase = 'draft';
    state.pendingDrafts = 2;
    state.draft = {
      level: 4,
      openingDrop: false,
      queuedPicks: 2,
      options: [
        { id: 'learn_dry_ice', skillId: 'dry_ice', kind: 'learn', tier: 1, maxRank: 1, currentRank: 0, nextRank: 1 },
        { id: 'thermo_blast_plus', skillId: 'thermobaric', kind: 'upgrade', tier: 2, maxRank: 3, currentRank: 0, nextRank: 1 },
        { id: 'gun_burst', skillId: 'gun', kind: 'upgrade', tier: 1, maxRank: 3, currentRank: 0, nextRank: 1 },
      ],
    };

    const overlay = doc.createElement('div');
    overlay.setAttribute('data-ui', 'overlay');
    doc.body.append(overlay);

    const api = {
      act() { return { ok: true }; },
      t: (k, v) => translate('zh', k, v),
      getState: () => state,
      getProfile: () => profile,
      getUI: () => ({ screen: 'battle', selectedSlot: -1 }),
    };

    renderBuildPanel(overlay, state, api);

    const drawer = findByTestId(overlay, 'build-draft');
    assert.ok(drawer, 'draft drawer mounted');
    assert.equal(drawer.classList.contains('ff-draft-drawer'), true, 'uses .ff-draft-drawer');
    assert.equal(overlay.classList.contains('is-draft-drawer'), true, 'overlay receives .is-draft-drawer');

    const queueBadge = findByTestId(overlay, 'draft-queue-badge');
    assert.ok(queueBadge, 'draft-queue-badge visible when queuedPicks > 0');
    assert.ok(queueBadge.textContent.includes('2'), `queue badge reflects 2 queued picks: ${queueBadge.textContent}`);

    // Zero emoji across entire draft drawer
    assert.equal(EMOJI_RE.test(drawer.textContent), false, `draft drawer must have zero emoji, got: ${drawer.textContent}`);

    // At least one learned skill chip pulses with .is-synergy-lit (dry_ice ice+fire reaction with thermobaric!)
    const litChips = findAllNodes(drawer, (n) => n.classList?.contains('is-synergy-lit'));
    assert.ok(litChips.length > 0, 'synergy-matching learned skill chip gets .is-synergy-lit');

    // Collapsible description: collapsed by default, toggles .is-desc-open when clicking sibling info button
    const item0 = findByTestId(overlay, 'draft-card-0');
    const infoBtn0 = findByTestId(overlay, 'draft-choice-0-info');
    const desc0 = findByTestId(overlay, 'draft-choice-0-effect');
    assert.ok(item0 && infoBtn0 && desc0, 'draft card 0 has item, info button, and desc');
    assert.equal(item0.classList.contains('is-desc-open'), false, 'desc collapsed by default');
    assert.equal(infoBtn0.getAttribute('aria-expanded'), 'false');
    infoBtn0.click();
    assert.equal(item0.classList.contains('is-desc-open'), true, 'clicking info button opens desc');
    assert.equal(infoBtn0.getAttribute('aria-expanded'), 'true');

    // In-Place Gunner Inspector preserves exact .ff-sheet DOM node identity across mag/kills updates
    state.phase = 'playing';
    state.draft = null;
    const panel = doc.createElement('div');
    panel.setAttribute('data-ui', 'panel');
    doc.body.append(panel);
    const panelApi = { ...api, getUI: () => ({ screen: 'battle', selectedSlot: 2 }) };

    renderBuildPanel(panel, state, panelApi);
    const sheet1 = findByTestId(panel, 'build-details');
    assert.ok(sheet1, 'Gunner Inspector mounted');

    state.gun.mag = 17;
    state.kills = 42;
    renderBuildPanel(panel, state, panelApi);
    const sheet2 = findByTestId(panel, 'build-details');
    assert.equal(sheet2, sheet1, 'Gunner Inspector updates mag & kills IN-PLACE without rebuilding DOM sheet');
    assert.ok(findByTestId(panel, 'unit-mag-pill').textContent.includes('17/'));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v9 shell HUD & Pause Modal: 20 wave segments, 2 boss marks, sr-only top wall bar, pause modal & zero enemies.filter', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const root = doc.createElement('div');
    doc.body.append(root);
    const profile = createProfile('zh');
    const state = freshBattleState({ stage: 5, seed: 908, profile, runId: 'v9-shell' });
    state.wave.current = 10;

    const shellView = mountShell(root, {
      act(action) {
        if (action === 'pause') state.paused = true;
        if (action === 'resume') state.paused = false;
        return { ok: true };
      },
      t: (k, v) => translate('zh', k, v),
      getState: () => state,
      getProfile: () => profile,
      getUI: () => ({ screen: 'battle', selectedSlot: -1 }),
    });

    shellView.render();

    // 20 wave segments + 2 boss milestone markers (Wave 10 & Wave 20)
    const segs = findAllNodes(root, (n) => n.classList?.contains('hud-wave-seg'));
    assert.equal(segs.length, WAVES_PER_STAGE, '20 wave segments rendered');
    const bossMarks = segs.filter((s) => s.classList.contains('is-boss-mark'));
    assert.equal(bossMarks.length, 2, 'exactly 2 boss milestone markers (W10 & W20)');
    assert.deepEqual(bossMarks.map((s) => s.getAttribute('data-wave')), ['10', '20']);

    // Duplicate top Wall HP bar & immunity mirror are visually hidden via sr-only
    const topFence = findByTestId(root, 'hud-fence');
    const topImm = findByTestId(root, 'hud-wall-immunity');
    assert.equal(topFence.classList.contains('sr-only'), true, 'top Wall HP bar is visually hidden (sr-only)');
    assert.equal(topImm.classList.contains('sr-only'), true, 'top Wall immunity mirror is sr-only');

    // Pause Modal toggles cleanly on pause / resume
    const pauseModal = findByTestId(root, 'pause-modal');
    assert.equal(pauseModal.hidden, true, 'pause-modal hidden while fighting');
    state.paused = true;
    shellView.render();
    assert.equal(pauseModal.hidden, false, 'pause-modal visible when paused');
    assert.equal(pauseModal.classList.contains('is-open'), true);
    assert.ok(findByTestId(pauseModal, 'btn-pause-resume'));
    assert.ok(findByTestId(pauseModal, 'btn-pause-restart'));
    assert.ok(findByTestId(pauseModal, 'btn-fight-menu'));

    state.paused = false;
    shellView.render();
    assert.equal(pauseModal.hidden, true, 'pause-modal closes cleanly on resume');

    shellView.destroy();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  // Static audit: zero per-frame enemies.filter allocations in shell.js (strip comments first)
  const shellSrc = readRepoFile('src/ui/shell.js')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.equal(/enemies\s*\.\s*filter\s*\(/.test(shellSrc), false, 'shell.js must have ZERO enemies.filter calls');
});

test('v9 meta-panel & icons: Lobby declutter, persistent meta-toast-layer preserves meta-screen-host, 10 new SVG micro-icons', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    // All 10 new v9 SVG micro-icons exist with unique paths
    const iconNames = ['synergy', 'counter', 'warn', 'air', 'ground', 'boss_skull', 'info', 'bolt', 'pause', 'play'];
    const pathSet = new Set();
    for (const name of iconNames) {
      const svg = navIcon(doc, name, 16);
      assert.equal(svg.tagName, 'SVG');
      assert.equal(svg.getAttribute('data-nav-icon'), name);
      const d = svg.children[0]?.getAttribute('d') || '';
      assert.ok(d.length > 10, `navIcon('${name}') has valid SVG path`);
      pathSet.add(d);
    }
    assert.equal(pathSet.size, iconNames.length, 'all 10 v9 SVG micro-icons have distinct paths');

    // Lobby removes duplicate commander-header & currency-strip
    const host = doc.createElement('div');
    doc.body.append(host);
    const profile = createProfile('zh');
    // An enabled preview can become stale before the claim is received.
    // A new profile with zero time makes this a disabled button.
    profile.patrol.lastClaimMs -= 3600_000;
    const api = {
      t: (k, v) => translate('zh', k, v),
      act(action) {
        if (action === 'claimPatrol') return { ok: false, reason: 'nothingToClaim' };
        return { ok: true };
      },
      getProfile: () => profile,
      getState: () => null,
      getUI: () => ({ screen: 'menu' }),
      getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
    };

    renderMetaPanel(host, 'menu', null, profile, api);

    assert.equal(findByTestId(host, 'commander-header'), null, 'Lobby removed duplicate commander-header');
    assert.equal(findByTestId(host, 'currency-strip'), null, 'Lobby removed duplicate currency-strip');

    findByTestId(host, 'btn-quick-patrol').click();
    const screenHost = findByTestId(host, 'meta-screen-host');
    const toastLayer = findByTestId(host, 'meta-toast-layer');
    const initialPage = findByTestId(host, 'meta-panel');
    assert.ok(screenHost && toastLayer && initialPage, 'persistent meta-screen-host + meta-toast-layer mounted');

    // Triggering a failed patrol claim toast + closing toast must NOT rebuild meta-screen-host or meta-panel!
    const patrolBtn = findByTestId(host, 'btn-claim-patrol');
    assert.ok(patrolBtn, 'patrol claim button exists');
    assert.equal(patrolBtn.disabled, false);
    patrolBtn.click();

    assert.equal(findByTestId(host, 'meta-screen-host'), screenHost, 'toast show preserves exact meta-screen-host reference');
    assert.equal(findByTestId(host, 'meta-panel'), initialPage, 'toast show does NOT rebuild meta-screen-host DOM');
    const flash = findByTestId(toastLayer, 'meta-flash');
    assert.ok(flash, 'toast renders inside dedicated meta-toast-layer');

    const closeToast = findByTestId(toastLayer, 'btn-toast-close');
    assert.ok(closeToast, 'toast close button mounted');
    closeToast.click();
    assert.equal(findByTestId(toastLayer, 'meta-flash'), null, 'toast cleared cleanly');
    assert.equal(findByTestId(host, 'meta-panel'), initialPage, 'toast dismiss does NOT rebuild meta-screen-host DOM');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v9 styles.css performance & integrity: ALL @keyframes strictly GPU-composited (transform/opacity only), balanced braces & iOS standalone rules', () => {
  const rawCss = readRepoFile('src/styles.css');
  // Strip CSS comments for exact parsing
  const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

  // 1. Balanced braces check
  let depth = 0;
  let minDepth = 0;
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth < minDepth) minDepth = depth;
    }
  }
  assert.equal(depth, 0, `styles.css braces must balance (final depth=${depth})`);
  assert.equal(minDepth, 0, `styles.css must have no stray closing braces (minDepth=${minDepth})`);

  // 2. Parse every @keyframes block and assert ONLY transform & opacity properties are animated
  const ALLOWED_PROPS = new Set(['transform', 'opacity']);
  const kfRegex = /@keyframes\s+([A-Za-z0-9_-]+)\s*\{/g;
  const keyframesChecked = [];
  const violations = [];
  let match;
  while ((match = kfRegex.exec(css)) !== null) {
    const name = match[1];
    let idx = match.index + match[0].length;
    let kfDepth = 1;
    const start = idx;
    while (idx < css.length && kfDepth > 0) {
      if (css[idx] === '{') kfDepth += 1;
      else if (css[idx] === '}') kfDepth -= 1;
      idx += 1;
    }
    const body = css.slice(start, idx - 1);
    keyframesChecked.push(name);

    // Extract every declaration block inside this @keyframes
    const blockRegex = /\{([^{}]*)\}/g;
    let bm;
    while ((bm = blockRegex.exec(body)) !== null) {
      const decls = bm[1].split(';');
      for (const decl of decls) {
        const trimmed = decl.trim();
        if (!trimmed) continue;
        const colon = trimmed.indexOf(':');
        if (colon < 0) continue;
        const prop = trimmed.slice(0, colon).trim().toLowerCase();
        if (!ALLOWED_PROPS.has(prop)) {
          violations.push(`@keyframes ${name} animates non-composited property '${prop}'`);
        }
      }
    }
  }

  assert.ok(keyframesChecked.length >= 25, `expected >= 25 @keyframes blocks, found ${keyframesChecked.length}`);
  assert.deepEqual(violations, [], `All @keyframes must animate ONLY transform/opacity:\n${violations.join('\n')}`);

  // 3. iOS standalone .topbar rules & reduced-motion media query preserved
  assert.match(css, /@media\s*\(\s*display-mode\s*:\s*standalone\s*\)/, 'PWA standalone display-mode rule preserved');
  assert.match(css, /html\.is-ios-standalone\s+\.topbar/, 'iOS standalone .topbar rule preserved');
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/, 'prefers-reduced-motion media query preserved');
});

// ============================================================================
// 6. BOOT CHOREOGRAPHY: VIEW TRANSITIONS, NO-GUNSHOT REBUILD, REDUCED MOTION & TERMINAL CLEANUP
// ============================================================================

test('v9 boot View Transitions: resolveViewTransitionDirection & runViewTransition safety/fallback/AbortError guard', async () => {
  assert.equal(resolveViewTransitionDirection('menu', 'armory'), 'slide-left');
  assert.equal(resolveViewTransitionDirection('lobby', 'skills'), 'slide-left');
  assert.equal(resolveViewTransitionDirection('codex', 'armory'), 'slide-right');
  assert.equal(resolveViewTransitionDirection('bastion', 'menu'), 'slide-right');
  assert.equal(resolveViewTransitionDirection('menu', 'battle'), 'enter-battle');
  assert.equal(resolveViewTransitionDirection('battle', 'results'), 'exit-battle');
  assert.equal(resolveViewTransitionDirection('battle', 'menu'), 'exit-battle');
  assert.equal(resolveViewTransitionDirection('armory', 'armory'), '');

  // Graceful synchronous fallback when reducedMotion, hidden doc, or no startViewTransition
  let syncCalls = 0;
  const stubNoVt = createDomStub();
  assert.equal(runViewTransition('slide-left', () => { syncCalls += 1; }, { doc: stubNoVt, reducedMotion: false }), null);
  assert.equal(syncCalls, 1);

  const vtDoc = createDomStub();
  let vtInvocations = 0;
  let resolveFinished1;
  let rejectFinished2;
  const finishedQueue = [
    new Promise((res) => { resolveFinished1 = res; }),
    new Promise((_res, rej) => { rejectFinished2 = rej; }),
  ];
  vtDoc.startViewTransition = (cb) => {
    vtInvocations += 1;
    cb();
    const finished = finishedQueue.shift() || Promise.resolve();
    return {
      finished,
      ready: Promise.reject(new Error('AbortError: skipped')),
      updateCallbackDone: Promise.resolve(),
    };
  };

  // Reduced motion bypasses startViewTransition cleanly
  let reducedRan = 0;
  assert.equal(runViewTransition('slide-left', () => { reducedRan += 1; }, { doc: vtDoc, reducedMotion: true }), null);
  assert.equal(reducedRan, 1);
  assert.equal(vtInvocations, 0);
  assert.equal(vtDoc.documentElement.dataset.vt, undefined);

  // Active transition sets dataset.vt before updateFn, and monotonic token prevents old finish from wiping newer transition
  let seenVtDuringUpdate = '';
  const vt1 = runViewTransition('slide-left', () => {
    seenVtDuringUpdate = vtDoc.documentElement.dataset.vt;
  }, { doc: vtDoc, reducedMotion: false });
  assert.ok(vt1);
  assert.equal(seenVtDuringUpdate, 'slide-left');
  assert.equal(vtDoc.documentElement.dataset.vt, 'slide-left');

  // Start second transition before first finishes; finishing vt1 must NOT clear vt2's dataset.vt!
  const vt2 = runViewTransition('enter-battle', () => {}, { doc: vtDoc, reducedMotion: false });
  assert.ok(vt2);
  assert.equal(vtDoc.documentElement.dataset.vt, 'enter-battle');
  resolveFinished1();
  await new Promise((r) => setImmediate(r));
  assert.equal(vtDoc.documentElement.dataset.vt, 'enter-battle', 'stale transition finish must not clear active vt');

  // Rejecting vt2.finished cleans up dataset.vt with zero unhandled rejection
  rejectFinished2(new Error('AbortError'));
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(vtDoc.documentElement.dataset.vt, undefined, 'dataset.vt cleared after vt.finished settles');
});

test('v9 boot Gunner Inspector no-gunshot-rebuild: computeUiMark stability & patchGunnerInspectorLive in-place updates', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const profile = createProfile('en');
    const state = freshBattleState({ stage: 1, seed: 910, profile, runId: 'v9-boot-inspector' });
    const view = { screen: 'battle', selectedSlot: 2, message: '', exportText: '' };

    // computeUiMark must remain 100% invariant across per-gunshot mag, reloadTimer, and kill changes
    const markBefore = computeUiMark(view, state, profile, null);
    state.gun.mag = 29;
    state.gun.reloadTimer = 0.8;
    state.kills = 14;
    assert.equal(computeUiMark(view, state, profile, null), markBefore, 'per-gunshot mag/reload/kills must NOT invalidate UI mark');

    // Structural changes MUST invalidate computeUiMark immediately
    state.pendingDrafts = 2;
    assert.notEqual(computeUiMark(view, state, profile, null), markBefore, 'pendingDrafts change invalidates UI mark');
    state.pendingDrafts = 0;

    state.upgrades.gun_burst = 1;
    assert.notEqual(computeUiMark(view, state, profile, null), markBefore, 'upgrades rank change invalidates UI mark');
    delete state.upgrades.gun_burst;

    state.hero.targeting = 'strongest';
    assert.notEqual(computeUiMark(view, state, profile, null), markBefore, 'targeting mode change invalidates UI mark');
    state.hero.targeting = 'foremost';

    // Mount Gunner Inspector via build-panel and patch live mag/kills in-place via boot's patchGunnerInspectorLive
    const panel = doc.createElement('div');
    panel.setAttribute('data-ui', 'panel');
    doc.body.append(panel);
    const api = {
      act() { return { ok: true }; },
      t: (k, v) => translate('en', k, v),
      getState: () => state,
      getProfile: () => profile,
      getUI: () => view,
    };

    renderBuildPanel(panel, state, api);
    const mountedSheet = findByTestId(panel, 'build-details');
    assert.ok(mountedSheet, 'Gunner Inspector mounted');

    state.gun.mag = 11;
    state.kills = 77;
    const patched = patchGunnerInspectorLive(panel, state, api);
    assert.equal(patched, true, 'patchGunnerInspectorLive returns true for mounted inspector');
    assert.equal(findByTestId(panel, 'build-details'), mountedSheet, 'exact .ff-sheet DOM node preserved');
    assert.ok(findByTestId(panel, 'unit-mag-pill').textContent.includes('11/'));
    assert.ok(findByTestId(panel, 'unit-stats').textContent.includes('77'));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v9 boot Terminal Choreography, reducedMotion propagation, audio dedupe & render stats', async () => {
  // 1. Unit test createTerminalChoreography: interactive schedule, double-trigger guard, skip, cancel & reducedMotion immediate
  const doc = createDomStub();
  const scheduled = new Map();
  let nextTimerId = 1;
  const schedule = (fn, ms) => {
    const id = nextTimerId++;
    scheduled.set(id, { fn, ms });
    return id;
  };
  const cancelSchedule = (id) => { scheduled.delete(id); };

  const choreo = createTerminalChoreography({ durationMs: 1050, doc, schedule, cancelSchedule });

  // Interactive victory schedules 1050ms timer and guards against duplicate start for same runId/phase
  let triggers = 0;
  let completions = [];
  const r1 = choreo.start({
    runId: 'run-v9-1',
    phase: 'victory',
    reducedMotion: false,
    onTrigger() { triggers += 1; },
    onComplete(info) { completions.push(info); },
  });
  assert.equal(r1.started, true);
  assert.equal(r1.pending, true);
  assert.equal(choreo.isPending(), true);
  assert.equal(triggers, 1);
  assert.equal(scheduled.size, 1);

  const dup = choreo.start({
    runId: 'run-v9-1',
    phase: 'victory',
    reducedMotion: false,
    onTrigger() { triggers += 1; },
    onComplete(info) { completions.push(info); },
  });
  assert.equal(dup.started, false, 'duplicate start for same runId/phase is ignored');
  assert.equal(triggers, 1);

  // Keydown skips immediately, cancels timer, and invokes onComplete({ skipped: true })
  doc.documentElement.emit('keydown', { type: 'keydown', code: 'Space' });
  assert.equal(choreo.isPending(), false);
  assert.equal(scheduled.size, 0, 'skip cancels pending timeout cleanly');
  assert.equal(completions.length, 1);
  assert.equal(completions[0].skipped, true);

  // Cancel mid-window clears timer & prevents callback firing
  completions = [];
  choreo.start({
    runId: 'run-v9-2',
    phase: 'defeat',
    reducedMotion: false,
    onComplete(info) { completions.push(info); },
  });
  assert.equal(choreo.isPending(), true);
  assert.equal(scheduled.size, 1);
  choreo.cancel();
  assert.equal(choreo.isPending(), false);
  assert.equal(scheduled.size, 0, 'cancel cleans up timer');
  assert.equal(completions.length, 0, 'canceled choreography never fires onComplete');

  // Reduced motion transitions synchronously with ZERO scheduled timers
  const rReduced = choreo.start({
    runId: 'run-v9-3',
    phase: 'victory',
    reducedMotion: true,
    onComplete(info) { completions.push(info); },
  });
  assert.equal(rReduced.immediate, true);
  assert.equal(rReduced.pending, false);
  assert.equal(scheduled.size, 0, 'reducedMotion schedules zero timers');
  assert.equal(completions.length, 1);
  assert.equal(completions[0].immediate, true);

  // 2. Controller integration: reducedMotion propagation, audio dedupe, getRenderStats & terminal settle cleanup
  const memStore = new Map();
  const ctrl = await createController({
    storage: {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: (k) => memStore.delete(k),
    },
  });

  const audioLog = [];
  ctrl.setAudio({
    setEnabled() {},
    setMuted() {},
    playMusic() {},
    consumeEvents(events, hint) { audioLog.push({ events, hint }); },
  });

  // Enable reducedMotion and verify propagation to audio.consumeEvents + dedupe of choose_draft echo
  const rmRes = ctrl.act('reducedMotion', { value: true });
  assert.equal(rmRes.ok, true);
  assert.equal(ctrl.getProfile().settings.reducedMotion, true);

  ctrl.publish([
    { type: 'ui', action: 'choose_draft' },
    { type: 'level_up', level: 3, time: 12 },
  ]);
  assert.equal(audioLog.length, 1);
  assert.equal(audioLog[0].hint.reducedMotion, true, 'reducedMotion propagates to audio.consumeEvents');
  assert.equal(
    audioLog[0].events.some((e) => e.type === 'ui' && e.action === 'choose_draft'),
    false,
    'duplicate choose_draft ui echo dropped',
  );
  assert.equal(
    audioLog[0].events.filter((e) => e.type === 'draft').length,
    1,
    'queued level_up bridges to a single draft audio cue',
  );

  // getRenderStats exposes v9 qualityTier & hardwareActors keys cleanly
  const stats = ctrl.getRenderStats();
  assert.equal(typeof stats.backend, 'string');
  assert.equal(typeof stats.qualityTier, 'string');
  assert.equal(Object.hasOwn(stats, 'hardwareActors'), true);

  // Terminal choreography hook via setRendererBridge: double-settle guard + cancel on leaving battle
  ctrl.act('reducedMotion', { value: false });
  let pendingComplete = null;
  let cancelCount = 0;
  ctrl.setRendererBridge({
    onTerminal(_run, _opts, complete) { pendingComplete = complete; },
    onTerminalCancel() { cancelCount += 1; pendingComplete = null; },
  });

  ctrl.act('start', { seed: 912 });
  const run = ctrl.getState();
  run.phase = 'victory';
  const s1 = ctrl.settleTerminal();
  assert.equal(s1.ok, true);
  assert.equal(s1.deferred, true, 'live terminal victory defers screen switch via choreography');
  assert.equal(ctrl.isTerminalChoreoPending(), true);
  assert.equal(ctrl.getUI().screen, 'battle', 'stays on battle during terminal slow-mo window');

  const s2 = ctrl.settleTerminal();
  assert.equal(s2.deferred, true, 'repeated settleTerminal stays idempotent while pending');

  // Leaving battle cancels pending terminal choreography cleanly
  ctrl.act('screen', { name: 'menu' });
  assert.equal(ctrl.isTerminalChoreoPending(), false, 'leaving battle clears terminalChoreoPending');
  assert.ok(cancelCount >= 1, 'leaving battle invokes onTerminalCancel');
  assert.equal(pendingComplete, null);

  // Static audit of boot.js live wiring contracts
  const bootSrc = readRepoFile('src/boot.js');
  assert.match(bootSrc, /activeRenderer\?\.skipBossIntro\?\.\(\)/, 'boot.js wires canvas tap to skipBossIntro()');
  assert.match(bootSrc, /activeRenderer\?\.ingestEvents\?\.\([^)]*reducedMotion/, 'boot.js passes reducedMotion to renderer.ingestEvents');
  assert.match(bootSrc, /DEFAULT_CF_WORKER_URL/, 'boot.js preserves Cloud Sync DEFAULT_CF_WORKER_URL');
});

