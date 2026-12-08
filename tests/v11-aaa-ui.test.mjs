import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createProfile } from '../src/state.js';
import { createRun } from '../src/engine.js';
import { t as translate } from '../src/i18n.js';
import { createGemItem } from '../src/systems/progression.js';
import { mountShell, emitMenuCameraMode } from '../src/ui/shell.js';
import { renderMetaPanel, V11_UI_STRINGS, RUNE_CATEGORIES } from '../src/ui/meta-panel.js';
import { dockIcon } from '../src/ui/icons.js';
import { createAudio, detectIosSwitchHapticBlocked, triggerSafeHaptic } from '../src/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepo = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createDomStub() {
  class ClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    _sync(str) {
      this.set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean));
    }
    _str() { return [...this.set].join(' '); }
    add(...names) { for (const n of names) if (n) this.set.add(n); }
    remove(...names) { for (const n of names) this.set.delete(n); }
    contains(n) { return this.set.has(n); }
    toggle(n, force) {
      if (force === undefined) {
        if (this.set.has(n)) { this.set.delete(n); return false; }
        this.set.add(n); return true;
      }
      if (force) { this.set.add(n); return true; }
      this.set.delete(n); return false;
    }
  }

  class Node {
    constructor(tag, ownerDocument) {
      this.tagName = String(tag).toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.childNodes = this.children;
      this.parentNode = null;
      this.parentElement = null;
      this.attrs = new Map();
      this.dataset = new Proxy({}, {
        get: (_, k) => this.attrs.get(`data-${String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`),
        set: (_, k, v) => {
          this.attrs.set(`data-${String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`, String(v));
          return true;
        },
        deleteProperty: (_, k) => {
          this.attrs.delete(`data-${String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`);
          return true;
        },
      });
      this.style = { setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; }, getPropertyValue(k) { return this[k] || ''; } };
      this.listeners = new Map();
      this.classList = new ClassList(this);
      this.hidden = false;
      this.disabled = false;
      this.inert = false;
      this._text = '';
      this.scrollTop = 0;
      this.value = '';
    }
    get className() { return this.classList._str(); }
    set className(v) { this.classList._sync(v); }
    get firstElementChild() { return this.children[0] || null; }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join('');
    }
    set textContent(v) {
      this.children.length = 0;
      this._text = String(v ?? '');
    }
    setAttribute(k, v) {
      const sv = String(v);
      if (k === 'class') this.classList._sync(sv);
      else if (k === 'hidden') this.hidden = true;
      else if (k === 'disabled') this.disabled = true;
      else this.attrs.set(k, sv);
    }
    getAttribute(k) {
      if (k === 'class') return this.classList._str();
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) {
      if (k === 'hidden') this.hidden = false;
      else if (k === 'disabled') this.disabled = false;
      else this.attrs.delete(k);
    }
    appendChild(child) {
      if (child == null || child === false) return child;
      if (typeof child === 'string' || typeof child === 'number') {
        const tn = new Node('#text', this.ownerDocument);
        tn._text = String(child);
        tn.parentNode = this;
        tn.parentElement = this;
        this.children.push(tn);
        return tn;
      }
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    append(...items) {
      for (const it of items) {
        if (Array.isArray(it)) this.append(...it);
        else if (it != null && it !== false) this.appendChild(it);
      }
    }
    replaceChildren(...items) {
      this.children.length = 0;
      this._text = '';
      this.append(...items);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    emit(type, evt = {}) {
      const e = {
        type,
        target: evt.target || this,
        currentTarget: this,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        ...evt,
      };
      for (const fn of (this.listeners.get(type) || [])) fn(e);
      return e;
    }
    click() {
      if (this.disabled) return;
      let cur = this;
      while (cur) {
        cur.emit('click', { target: this });
        cur = cur.parentNode;
      }
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matches(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelector(sel) { return queryAll(this, sel)[0] || null; }
    querySelectorAll(sel) { return queryAll(this, sel); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 390, height: 844, right: 390, bottom: 844 }; }
    remove() { if (this.parentNode) { const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); this.parentNode = null; this.parentElement = null; } }
    focus() { this.ownerDocument.activeElement = this; }
  }

  function matches(node, sel) {
    if (!node || !sel || node.tagName === '#TEXT') return false;
    const parts = sel.split(',').map((s) => s.trim());
    for (const part of parts) {
      const attrMatch = part.match(/^([a-z0-9_-]*)\[([^=\]]+)(?:="([^"]*)")?\]$/i);
      if (attrMatch) {
        const [, tag, attr, val] = attrMatch;
        if (tag && node.tagName !== tag.toUpperCase()) continue;
        const actual = node.getAttribute(attr);
        if (val === undefined ? actual !== null : actual === val) return true;
        continue;
      }
      if (part.startsWith('.')) {
        const clsList = part.slice(1).split('.').filter(Boolean);
        if (clsList.length > 0 && clsList.every((c) => node.classList.contains(c))) return true;
        continue;
      }
      if (part.startsWith('#')) {
        if (node.getAttribute('id') === part.slice(1)) return true;
        continue;
      }
      if (node.tagName === part.toUpperCase()) return true;
    }
    return false;
  }

  function queryAll(root, sel, out = []) {
    for (const c of root.children) {
      if (matches(c, sel)) out.push(c);
      queryAll(c, sel, out);
    }
    return out;
  }

  const doc = {
    title: '',
    activeElement: null,
    listeners: new Map(),
    createElement(tag) { return new Node(tag, doc); },
    createElementNS(_ns, tag) { return new Node(tag, doc); },
    createTextNode(txt) { const n = new Node('#text', doc); n._text = String(txt ?? ''); return n; },
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
  };
  doc.documentElement = new Node('html', doc);
  doc.head = new Node('head', doc);
  doc.body = new Node('body', doc);
  const themeMeta = new Node('meta', doc);
  themeMeta.setAttribute('name', 'theme-color');
  themeMeta.setAttribute('content', '#050811');
  doc.head.appendChild(themeMeta);
  doc.documentElement.append(doc.head, doc.body);
  return doc;
}

const findTestId = (root, id) => root.querySelector(`[data-testid="${id}"]`);

test('v11 styles.css: ZERO backdrop-filter, GPU-only @keyframes, balanced braces, matte industrial palette & chamfer tokens', () => {
  const rawCss = readRepo('src/styles.css');
  assert.equal(/backdrop-filter\s*:/i.test(rawCss), false, 'src/styles.css must have ZERO backdrop-filter declarations');
  assert.equal(/-webkit-backdrop-filter\s*:/i.test(rawCss), false, 'src/styles.css must have ZERO -webkit-backdrop-filter declarations');

  const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

  // Balanced braces
  let depth = 0;
  let minDepth = 0;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth < minDepth) minDepth = depth;
    }
  }
  assert.equal(depth, 0, `styles.css braces must balance (depth=${depth})`);
  assert.equal(minDepth, 0, `styles.css must have no stray closing braces (minDepth=${minDepth})`);

  // GPU-only @keyframes (strictly transform & opacity)
  const ALLOWED = new Set(['transform', 'opacity']);
  const kfRegex = /@keyframes\s+([A-Za-z0-9_-]+)\s*\{/g;
  const violations = [];
  let count = 0;
  let m;
  while ((m = kfRegex.exec(css)) !== null) {
    count += 1;
    const name = m[1];
    let idx = m.index + m[0].length;
    let d = 1;
    const start = idx;
    while (idx < css.length && d > 0) {
      if (css[idx] === '{') d += 1;
      else if (css[idx] === '}') d -= 1;
      idx += 1;
    }
    const body = css.slice(start, idx - 1);
    const blockRe = /\{([^{}]*)\}/g;
    let bm;
    while ((bm = blockRe.exec(body)) !== null) {
      for (const decl of bm[1].split(';')) {
        const trimmed = decl.trim();
        if (!trimmed) continue;
        const colon = trimmed.indexOf(':');
        if (colon < 0) continue;
        const prop = trimmed.slice(0, colon).trim().toLowerCase();
        if (!ALLOWED.has(prop)) violations.push(`@keyframes ${name}: ${prop}`);
      }
    }
  }
  assert.ok(count >= 25, `expected >= 25 @keyframes, found ${count}`);
  assert.deepEqual(violations, [], `Non-GPU @keyframes properties found:\n${violations.join('\n')}`);

  // Exact locked matte dark-industrial brutalist palette tokens
  for (const hex of ['#0d0f12', '#16191f', '#e8e4dc', '#f59e0b', '#dc2626', '#0d1014', '#1c252f', '#f5a60a', '#eae5dc']) {
    assert.ok(css.toLowerCase().includes(hex), `Expected palette color ${hex} in src/styles.css`);
  }
  // Chamfer clip-path tokens, SVG noise grain, corner brackets, condensed font & tabular-nums
  assert.match(css, /--chamfer-sm\s*:\s*polygon\(/);
  assert.match(css, /--chamfer-md\s*:\s*polygon\(/);
  assert.match(css, /--chamfer-lg\s*:\s*polygon\(/);
  assert.match(css, /--tex-grain\s*:\s*url\("data:image\/svg\+xml,/);
  assert.match(css, /feTurbulence/);
  assert.match(css, /\.ff-bracket\s*\{/);
  assert.match(css, /--font-display\s*:[^;]*Oswald[^;]*DIN Condensed/);
  assert.match(css, /font-variant-numeric\s*:\s*tabular-nums/);
  // Live 3D canvas sightline open behind menus (NOT hidden via display:none)
  assert.match(css, /\.shell\.is-menu\s+\.field-slot\s*\{\s*display:\s*flex;/);
});

test('v11 zero Masteries (天赋) tab/copy anywhere across source & rendered EN/ZH screens', () => {
  for (const file of ['src/ui/shell.js', 'src/ui/meta-panel.js', 'src/ui/build-panel.js', 'src/ui/icons.js']) {
    const src = readRepo(file);
    assert.equal(/\bmasteries\b/i.test(src), false, `${file} must not contain 'Masteries'`);
    assert.equal(/天赋/.test(src), false, `${file} must not contain '天赋'`);
  }

  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    for (const lang of ['en', 'zh']) {
      const profile = createProfile(lang);
      const api = {
        act: () => ({ ok: true }),
        t: (k, v) => translate(lang, k, v),
        getProfile: () => profile,
        getState: () => null,
        getUI: () => ({ screen: 'menu', selectedSlot: -1 }),
        getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
      };
      const shellRoot = doc.createElement('div');
      doc.body.appendChild(shellRoot);
      const shell = mountShell(shellRoot, api);
      shell.render();

      // Verify exact 5-tab hairline bottom dock: BATTLE · GEAR · RUNES · SKILLS · CODEX
      const expected = lang === 'zh'
        ? ['战斗', '装备', '符文', '技能', '图鉴']
        : ['BATTLE', 'GEAR', 'RUNES', 'SKILLS', 'CODEX'];
      const tabBtns = shellRoot.querySelectorAll('.tab-btn');
      assert.equal(tabBtns.length, 5, 'Bottom dock renders exactly 5 tabs');
      assert.deepEqual(tabBtns.map((b) => b.querySelector('.tab-label').textContent), expected);
      assert.equal(findTestId(shellRoot, 'btn-screen-masteries'), null);

      for (const iconKey of ['battle', 'gear', 'runes', 'skills', 'codex']) {
        const svg = dockIcon(doc, iconKey, 19);
        assert.equal(svg.getAttribute('data-dock-icon'), iconKey);
        assert.equal(svg.getAttribute('fill'), 'none');
        assert.equal(svg.getAttribute('stroke'), 'currentColor');
      }

      // Verify theme-color synced to flat obsidian #0d1014
      assert.equal(doc.querySelector('meta[name="theme-color"]').getAttribute('content'), '#0d1014');

      // Check all non-battle screens for zero Masteries / 天赋 text
      const host = doc.createElement('div');
      for (const scr of ['menu', 'armory', 'skills', 'bastion', 'codex', 'settings']) {
        renderMetaPanel(host, scr, null, profile, api);
        const txt = host.textContent;
        assert.equal(/\bmasteries\b/i.test(txt), false, `${scr} (${lang}) contains 'Masteries'`);
        assert.equal(/天赋/.test(txt), false, `${scr} (${lang}) contains '天赋'`);
      }
      shell.destroy();
    }
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v11 locked brutalist Lobby & Topbar components + optional setMenuCameraMode(tab) hook', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const profile = createProfile('en');
    const cameraCalls = [];
    const ui = { screen: 'menu', selectedSlot: -1 };
    const api = {
      act: (name, payload) => {
        if (name === 'screen') ui.screen = payload.name;
        return { ok: true };
      },
      setMenuCameraMode: (mode) => cameraCalls.push(mode),
      t: (k, v) => translate('en', k, v),
      getProfile: () => profile,
      getState: () => null,
      getUI: () => ui,
      getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
    };

    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const shell = mountShell(root, api);
    shell.render();

    // Topbar corner-bracketed resource HUD with CR / EN / CELL
    const resHud = findTestId(root, 'topbar-resource-hud');
    assert.ok(resHud && resHud.classList.contains('ff-bracket'), 'Topbar resource HUD uses .ff-bracket corner ticks');
    assert.ok(resHud.textContent.includes('CR:'));
    assert.ok(resHud.textContent.includes('EN:'));
    assert.ok(resHud.textContent.includes('CELL:'));

    // Safe optional camera mode hook emitted on screen transitions
    assert.ok(cameraCalls.includes('lobby'));
    ui.screen = 'skills';
    shell.render();
    assert.ok(cameraCalls.includes('skills'));

    // Does NOT throw when renderer/api omits setMenuCameraMode
    assert.equal(emitMenuCameraMode({}, null, 'runes'), false);

    // Lobby hero signature brutalist elements
    const host = doc.createElement('div');
    renderMetaPanel(host, 'menu', null, profile, api);
    assert.ok(findTestId(host, 'stage-bare-telemetry'), 'Bare zero-box stacked monospace telemetry rendered');
    assert.ok(findTestId(host, 'stage-leader-line'), 'Diagonal architectural leader-line divider rendered');
    assert.ok(findTestId(host, 'stage-leader-line').querySelector('polyline'), 'Leader-line includes angled SVG polyline');
    assert.ok(findTestId(host, 'stage-readiness').classList.contains('ff-ghost-tag'), 'Squad readiness uses 1px ghost tag');
    assert.ok(findTestId(host, 'stage-objective-tag'), 'Objective ghost tag above CTA rendered');
    assert.ok(host.querySelector('.ff-cta-elbow'), 'Hairline elbow connector leads into primary CTA');
    assert.ok(findTestId(host, 'btn-open-bastion'), '1-tap Bastion Wall jump ghost link present');
    const doubleCta = host.querySelector('[data-double-frame="true"]');
    assert.ok(doubleCta && findTestId(doubleCta, 'btn-start'), 'DEPLOY CTA uses double-framed chamfered amber wrapper');
    assert.ok(doubleCta.querySelector('.ff-cta-chev.is-right') && doubleCta.querySelector('.ff-cta-chev.is-left'), 'Inward >> << chevrons rendered');

    shell.destroy();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v11 Universal Runes (9/9/9/3 segmented allocation strips) in BOTH legacy adapter & native profile.runes modes + Standalone Gear + Skills', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    // 1. Legacy adapter mode (profile.gems only)
    const legacyProf = createProfile('en');
    createGemItem(legacyProf, { slot: 'helmet', rarity: 'rare', affixId: 'flat_atk' });
    const legacyApi = {
      act: () => ({ ok: true }),
      t: (k, v) => translate('en', k, v),
      getProfile: () => legacyProf,
      getState: () => null,
      getUI: () => ({ screen: 'armory' }),
    };
    const host = doc.createElement('div');
    renderMetaPanel(host, 'armory', null, legacyProf, legacyApi);

    // Standalone Gear: ZERO cluttered 5-socket gem dots on gear cards + Set Resonance strip!
    assert.equal(host.querySelectorAll('.m-sock-dots').length, 0, 'Gear slot cards must have ZERO 5-socket gem dots');
    assert.ok(findTestId(host, 'gear-set-bonus-strip'), 'Gear set resonance strip rendered');
    assert.ok(findTestId(host, 'gem-sockets-helmet').classList.contains('sr-only'), 'Legacy socket mirror is visually hidden (sr-only)');

    // Universal Runes workbench: 9 Marks / 9 Seals / 9 Glyphs / 3 Quintessences = 30 segments
    const rwb = findTestId(host, 'runes-workbench');
    assert.ok(rwb, 'runes-workbench rendered');
    assert.equal(rwb.getAttribute('data-rune-mode'), 'adapter');
    const expectedCaps = { marks: 9, seals: 9, glyphs: 9, quints: 3 };
    let totalSegs = 0;
    for (const [cat, cap] of Object.entries(expectedCaps)) {
      const track = findTestId(rwb, `rune-segments-${cat}`);
      assert.ok(track, `rune-segments-${cat} present`);
      assert.equal(track.children.length, cap, `${cat} must render exactly ${cap} discrete segments`);
      totalSegs += track.children.length;
    }
    assert.equal(totalSegs, 30, 'Total rune segments must equal 30 (9+9+9+3)');

    // Zero circular glowing rune wheel markup
    assert.equal(/rune-wheel|circle-wheel|parchment/i.test(rwb.className), false);

    // Interactive FILL 9, +/- , preset switcher, vertical refine & live stat delta rail
    findTestId(host, 'btn-rune-fill-marks').click();
    assert.equal(findTestId(host, 'rune-count-marks').textContent, '9/9');
    findTestId(host, 'btn-rune-dec-marks').click();
    assert.equal(findTestId(host, 'rune-count-marks').textContent, '8/9');
    findTestId(host, 'btn-rune-inc-marks').click();
    assert.equal(findTestId(host, 'rune-count-marks').textContent, '9/9');
    findTestId(host, 'btn-rune-fill-quints').click();
    assert.equal(findTestId(host, 'rune-count-quints').textContent, '3/3');

    const deltaBefore = findTestId(host, 'rune-delta-rail').textContent;
    assert.ok(deltaBefore.includes('ATK%') && deltaBefore.includes('ALL DMG'), `Delta rail reflects active bonuses: ${deltaBefore}`);

    // Refine +1 bumps multiplier & live delta rail
    const multBefore = findTestId(host, 'rune-mult-val').textContent;
    findTestId(host, 'btn-rune-refine').click();
    const multAfter = findTestId(host, 'rune-mult-val').textContent;
    assert.notEqual(multAfter, multBefore, 'Refine button scales multiplier live');

    // Preset switch changes active page cleanly
    findTestId(host, 'btn-rune-preset-1').click();
    assert.equal(findTestId(host, 'btn-rune-preset-1').classList.contains('is-active'), true);

    // 2. Native profile.runes mode (forward-compatible with core patch)
    const nativeProf = createProfile('zh');
    nativeProf.runes = {
      activePageIndex: 0,
      tier: 3,
      refineLevel: 2,
      pages: [
        { id: 'alpha', name: '主力爆发', alloc: { marks: 9, seals: 6, glyphs: 9, quints: 3 } },
        { id: 'beta', name: '极限防线', alloc: { marks: 3, seals: 9, glyphs: 6, quints: 3 } },
      ],
    };
    const dispatched = [];
    const nativeApi = {
      act: (action, payload) => { dispatched.push({ action, payload }); return { ok: true }; },
      t: (k, v) => translate('zh', k, v),
      getProfile: () => nativeProf,
      getState: () => null,
      getUI: () => ({ screen: 'armory' }),
    };
    const nativeHost = doc.createElement('div');
    renderMetaPanel(nativeHost, 'armory', null, nativeProf, nativeApi);
    assert.equal(findTestId(nativeHost, 'runes-workbench').getAttribute('data-rune-mode'), 'native');
    assert.equal(findTestId(nativeHost, 'rune-total-budget').textContent.includes('27/30'), true);
    assert.equal(findTestId(nativeHost, 'rune-tier-val').textContent, 'T3');
    assert.equal(findTestId(nativeHost, 'rune-refine-val').textContent, '+2');
    assert.equal(findTestId(nativeHost, 'legacy-gems-archive'), null, 'Legacy gem archive hides when native profile.runes is active');

    findTestId(nativeHost, 'btn-rune-fill-seals').click();
    assert.equal(dispatched.some((d) => d.action === 'fillRuneCategory' && d.payload.category === 'seals' && d.payload.count === 9), true);
    findTestId(nativeHost, 'btn-rune-refine').click();
    assert.equal(dispatched.some((d) => d.action === 'refineRune'), true);

    // 3. Elevated Skills view: filter rail & next-milestone progress hairline bar
    const skHost = doc.createElement('div');
    renderMetaPanel(skHost, 'skills', null, legacyProf, legacyApi);
    assert.ok(findTestId(skHost, 'skills-filter-bar'));
    assert.ok(findTestId(skHost, 'skill-ms-prog-gun'));
    findTestId(skHost, 'btn-skills-filter-unlocked').click();
    assert.equal(findTestId(skHost, 'btn-skills-filter-unlocked').classList.contains('is-active'), true);
    assert.ok(RUNE_CATEGORIES.length === 4);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v11 mobile ergonomics: speed toggle moved to lower-right thumb zone (outside top-right .hud-right) & cycles 1×->2×->3×->1×', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const profile = createProfile('en');
    const state = createRun({ seed: 11, difficulty: 'normal', runId: 'v11-speed' });
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    const shell = mountShell(root, {
      act(action, payload) {
        if (action === 'speed') state.speed = payload.value;
        return { ok: true };
      },
      t: (k, v) => translate('en', k, v),
      getProfile: () => profile,
      getState: () => state,
      getUI: () => ({ screen: 'battle', selectedSlot: -1 }),
    });
    shell.render();

    const hudRight = root.querySelector('.hud-right');
    const speedBtn = findTestId(root, 'btn-speed-cycle');
    const pauseBtn = findTestId(root, 'btn-pause');
    assert.ok(speedBtn && pauseBtn && hudRight);
    assert.equal(hudRight.contains(pauseBtn), true, 'Pause remains in top-right .hud-right');
    assert.equal(hudRight.contains(speedBtn), false, 'Speed button removed from top-right hard regrip zone');
    assert.equal(speedBtn.getAttribute('data-thumb-zone'), 'lower-right');
    assert.equal(speedBtn.classList.contains('is-thumb-speed'), true);
    assert.equal(speedBtn.hidden, false);

    speedBtn.click();
    shell.render();
    assert.equal(state.speed, 2);
    assert.equal(speedBtn.textContent, '2×');
    assert.equal(speedBtn.classList.contains('is-spd-2'), true);

    speedBtn.click();
    shell.render();
    assert.equal(state.speed, 3);
    assert.equal(speedBtn.textContent, '3×');
    assert.equal(speedBtn.classList.contains('is-spd-3'), true);

    speedBtn.click();
    shell.render();
    assert.equal(state.speed, 1);
    assert.equal(speedBtn.textContent, '1×');

    shell.destroy();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v11 bilingual EN/ZH i18n coverage: V11_UI_STRINGS parity and non-empty labels', () => {
  const enKeys = Object.keys(V11_UI_STRINGS.en).sort();
  const zhKeys = Object.keys(V11_UI_STRINGS.zh).sort();
  assert.deepEqual(enKeys, zhKeys, 'EN and ZH v11 string key sets must match 1:1');
  assert.ok(enKeys.length >= 35, `Expected >= 35 bilingual v11 keys, found ${enKeys.length}`);
  for (const k of enKeys) {
    assert.ok(V11_UI_STRINGS.en[k].trim().length > 0, `Empty EN string for ${k}`);
    assert.ok(V11_UI_STRINGS.zh[k].trim().length > 0, `Empty ZH string for ${k}`);
  }
});

test('v11 audio.js iOS 26.5 hidden <input switch> haptic guard & safe fallback', () => {
  const uaIos265 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1';
  const uaIos270 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
  const uaIos264 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1';
  const uaIpadDesktop265 = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15';
  const uaAndroid = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';

  assert.equal(detectIosSwitchHapticBlocked(uaIos265), true);
  assert.equal(detectIosSwitchHapticBlocked(uaIos270), true);
  assert.equal(detectIosSwitchHapticBlocked(uaIos264), false);
  assert.equal(detectIosSwitchHapticBlocked(uaIpadDesktop265, { maxTouchPoints: 5 }), true);
  assert.equal(detectIosSwitchHapticBlocked(uaAndroid), false);

  // On iOS 26.5+, programmatic .click() on <input switch> MUST NEVER be called
  let switchClicks = 0;
  const visibleSwitch = { hidden: false, style: {}, click() { switchClicks += 1; } };
  const hiddenSwitch = { hidden: true, style: { display: 'none' }, click() { switchClicks += 1; } };

  const resBlocked = triggerSafeHaptic('light', {
    navigator: { userAgent: uaIos265 },
    switchElement: visibleSwitch,
    isTrusted: true,
  });
  assert.equal(switchClicks, 0, 'iOS 26.5 must block switch .click()');
  assert.equal(resBlocked.method, 'ios-26.5-guarded');

  // Even on pre-26.5 iOS, hidden switch elements are blocked
  const resHidden = triggerSafeHaptic('light', {
    navigator: { userAgent: uaIos264 },
    switchElement: hiddenSwitch,
    isTrusted: true,
  });
  assert.equal(switchClicks, 0, 'Hidden switch .click() must be blocked');
  assert.equal(resHidden.ok, false);

  // On pre-26.5 iOS with visible switch inside trusted gesture, it works
  const resLegacyOk = triggerSafeHaptic('light', {
    navigator: { userAgent: uaIos264 },
    switchElement: visibleSwitch,
    isTrusted: true,
  });
  assert.equal(switchClicks, 1);
  assert.equal(resLegacyOk.ok, true);
  assert.equal(resLegacyOk.method, 'ios-switch');

  // Standard Vibration API preferred on Android
  let vibrated = null;
  const resVib = triggerSafeHaptic('medium', {
    navigator: { userAgent: uaAndroid, vibrate(p) { vibrated = p; return true; } },
  });
  assert.equal(resVib.ok, true);
  assert.equal(resVib.method, 'vibrate');
  assert.equal(vibrated, 16);

  // Reduced motion disables haptics cleanly
  const resRm = triggerSafeHaptic('heavy', { reducedMotion: true });
  assert.equal(resRm.ok, false);
  assert.equal(resRm.method, 'disabled');

  // Audio fallback triggers cleanly on iOS 26.5+ when enabled
  let fbCalled = false;
  const resFb = triggerSafeHaptic('tick', {
    navigator: { userAgent: uaIos265 },
    audioFallback: () => { fbCalled = true; return true; },
  });
  assert.equal(fbCalled, true);
  assert.equal(resFb.ok, true);
  assert.equal(resFb.method, 'audio-fallback');

  // createAudio exposes playHaptic & supportsIosSwitchHaptic without breaking Web Audio lifecycle
  const audio = createAudio();
  assert.equal(audio.supportsIosSwitchHaptic(uaIos265), false);
  assert.equal(audio.supportsIosSwitchHaptic(uaIos264), true);
  const instRes = audio.playHaptic('light', { navigator: { userAgent: uaIos265 } });
  assert.equal(instRes.iosSwitchBlocked, true);
  audio.destroy();
});

test('v11 bottom dock GEAR <-> RUNES tab routing switches armory sub-tab cleanly & emits camera mode', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const profile = createProfile('en');
    const ui = { screen: 'menu', selectedSlot: -1 };
    const camModes = [];
    const root = doc.createElement('div');
    doc.body.appendChild(root);
    let shellRef = null;
    const api = {
      act(action, payload) {
        if (action === 'screen') {
          ui.screen = payload.name;
          renderMetaPanel(shellRef.menuRoot, ui.screen, null, profile, api);
          shellRef.render();
        }
        return { ok: true };
      },
      setMenuCameraMode(m) { camModes.push(m); },
      t: (k, v) => translate('en', k, v),
      getProfile: () => profile,
      getState: () => null,
      getUI: () => ui,
      getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
    };
    shellRef = mountShell(root, api);
    shellRef.render();

    // Click GEAR tab -> switches to armory with gear sub-tab active
    findTestId(root, 'btn-screen-armory').click();
    assert.equal(ui.screen, 'armory');
    assert.equal(findTestId(shellRef.menuRoot, 'armory-tab-gear').classList.contains('is-active'), true);
    assert.equal(findTestId(root, 'btn-screen-armory').classList.contains('is-active'), true);
    assert.ok(camModes.includes('gear'));

    // Click RUNES tab while already on armory -> switches directly to segmented Runes workbench!
    findTestId(root, 'btn-screen-runes').click();
    assert.equal(ui.screen, 'armory');
    assert.ok(findTestId(shellRef.menuRoot, 'runes-workbench'));
    assert.equal(findTestId(root, 'btn-screen-runes').classList.contains('is-active'), true);
    assert.ok(camModes.includes('runes'));

    // Reset armory intent cleanly
    globalThis.__ffArmoryTabIntent = null;
    shellRef.destroy();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
