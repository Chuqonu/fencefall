// The battle HUD shows Stage #N, Wave X/20 (no percent), Wall HP & immunity badge,
// Critical danger chip (yields to Pause), Boss HP multi-segment banner, and 1×/2×/3× speed cycling.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {setSpeed} from '../src/engine.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {getWaveInfo} from '../src/systems/waves.js';
import {mountShell} from '../src/ui/shell.js';
import {t as translate} from '../src/i18n.js';

function makeNode(tag) {
  const names = new Set();
  const listeners = new Map();
  const node = {
    tagName: String(tag || '').toUpperCase(),
    children: [],
    parent: null,
    attributes: new Map(),
    dataset: {},
    style: {
      width: '',
      background: '',
      setProperty(name, value) { this[name] = value; },
      removeProperty(name) { delete this[name]; },
    },
    classList: {
      toggle(name, force) {
        const on = force === undefined ? !names.has(name) : Boolean(force);
        if (on) names.add(name);
        else names.delete(name);
        return on;
      },
      add(name) { names.add(name); },
      remove(name) { names.delete(name); },
      contains(name) { return names.has(name); }
    },
    _text: '',
    get textContent() {
      if (node._text) return node._text;
      return node.children.map(child => child.textContent || '').join('');
    },
    set textContent(value) {
      node._text = value == null ? '' : String(value);
    },
    hidden: false,
    disabled: false,
    inert: false,
    className: '',
    offsetHeight: 0,
    width: 0,
    height: 0,
    setAttribute(key, value) {
      node.attributes.set(key, String(value));
      if (key.startsWith('data-')) {
        const prop = key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        node.dataset[prop] = String(value);
      }
    },
    getAttribute(key) { return node.attributes.has(key) ? node.attributes.get(key) : null; },
    removeAttribute(key) { node.attributes.delete(key); },
    append(...items) {
      for (const item of items) {
        if (item == null) continue;
        if (item.parent && item.parent !== node) {
          item.parent.children = item.parent.children.filter(child => child !== item);
        }
        item.parent = node;
        node.children.push(item);
      }
    },
    appendChild(item) { node.append(item); return item; },
    replaceChildren(...items) {
      for (const child of node.children) child.parent = null;
      node.children = [];
      node.append(...items);
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      listeners.set(type, list.filter(item => item !== fn));
    },
    emit(type, event) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    querySelector(selector) {
      const match = /^\[data-testid="([^"]+)"\]$/.exec(selector || '');
      if (match) return findByTestId(node, match[1]);
      return null;
    },
    closest(selector) {
      let current = node;
      while (current) {
        if (selector === '[data-ui]' && current.getAttribute?.('data-ui')) return current;
        if (selector === 'button[data-action]' && current.tagName === 'BUTTON' && current.getAttribute?.('data-action')) return current;
        current = current.parent;
      }
      return null;
    },
    contains(other) {
      let current = other;
      while (current) {
        if (current === node) return true;
        current = current.parent;
      }
      return false;
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    remove() {
      if (!node.parent) return;
      node.parent.children = node.parent.children.filter(child => child !== node);
      node.parent = null;
    }
  };
  return node;
}

function installDocument() {
  const previous = globalThis.document;
  const documentElement = makeNode('html');
  const document = {
    documentElement,
    title: '',
    createElement(tag) { return makeNode(tag); },
    createElementNS(_ns, tag) { return makeNode(tag); },
    createTextNode(text) { return {nodeType: 3, textContent: String(text)}; },
    addEventListener(type, fn) { documentElement.addEventListener(type, fn); },
    removeEventListener(type, fn) { documentElement.removeEventListener(type, fn); }
  };
  globalThis.document = document;
  return () => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  };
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

function mount(state, language = 'en') {
  const restore = installDocument();
  const root = makeNode('div');
  const holder = {state};
  const profile = createProfile(language);
  const actions = [];
  const view = mountShell(root, {
    act(action, payload) {
      actions.push({action, payload});
      if (action === 'speed' && holder.state) {
        setSpeed(holder.state, payload.value);
      }
      return {ok: true};
    },
    t(key, vars) { return translate(language, key, vars); },
    getState() { return holder.state; },
    getProfile() { return profile; },
    getUI() { return {screen: 'battle'}; }
  });
  return {
    root,
    holder,
    actions,
    node(id) { return findByTestId(root, id); },
    text(id) { return findByTestId(root, id)?.textContent ?? ''; },
    fenceFill() {
      const meter = findByTestId(root, 'hud-fence');
      const findFill = (node) => {
        if (!node) return '';
        if (String(node.className).includes('meter-fill')) return node.className;
        for (const child of node.children || []) {
          const hit = findFill(child);
          if (hit) return hit;
        }
        return '';
      };
      return findFill(meter);
    },
    render() { view.render(); },
    close() {
      view.destroy();
      restore();
    }
  };
}

test('the battle HUD names the stage and wave out of 20 without percentages in both languages', () => {
  const state = createRun({seed: 5, difficulty: 'normal', runId: 'wave-hud-stage', expedition: 'stage_7'});
  state.wave.current = 3;
  state.wave.total = 20;
  const info = getWaveInfo(state);
  assert.equal(info.stageNum, 7);
  assert.equal(info.wave, 3);
  assert.equal(info.total, 20);

  const en = mount(state, 'en');
  try {
    assert.equal(en.text('hud-stage'), 'S7');
    assert.equal(en.text('hud-wave-value'), 'W3/20');
    assert.equal(en.text('hud-wave-value').includes('%'), false);
  } finally {
    en.close();
  }

  const zh = mount(state, 'zh');
  try {
    assert.equal(zh.text('hud-stage'), '第7关');
    assert.equal(zh.text('hud-wave-value'), '第3/20波');
    assert.equal(zh.text('hud-wave-value').includes('%'), false);
  } finally {
    zh.close();
  }
});

test('a failing wall shows the danger chip and low meter unless pause wins, and wall immunity badge tracks stacks', () => {
  const low = createRun({seed: 6, difficulty: 'normal', runId: 'fence-danger'});
  low.fence.maxHp = 1200;
  low.fence.hp = 240; // 20% <= 25% critical threshold
  low.fence.immunityHits = 4;

  const zh = mount(low, 'zh');
  try {
    assert.equal(zh.text('hud-phase'), '防线危急!');
    assert.equal(zh.node('hud-phase').hidden, false);
    assert.match(zh.fenceFill(), /is-low/);
    const immNode = zh.node('hud-wall-immunity');
    assert.equal(immNode.hidden, false);
    assert.equal(
      immNode.children.some((child) => child.tagName === 'SVG' && child.getAttribute('data-nav-icon') === 'shield'),
      true,
      'wall immunity badge renders DOM SVG shield icon'
    );
    assert.equal(zh.text('hud-wall-immunity'), '×4');
    assert.equal(zh.text('hud-wall-immunity').includes('🛡'), false, 'zero emoji in wall immunity badge');
  } finally {
    zh.close();
  }

  const safe = createRun({seed: 6, difficulty: 'normal', runId: 'fence-safe'});
  safe.fence.maxHp = 1200;
  safe.fence.hp = 1000;
  safe.fence.immunityHits = 0;

  const calm = mount(safe, 'en');
  try {
    assert.equal(calm.text('hud-phase'), '');
    assert.equal(calm.node('hud-phase').hidden, true);
    assert.equal(calm.fenceFill().includes('is-low'), false);
    assert.equal(calm.node('hud-wall-immunity').hidden, true);
  } finally {
    calm.close();
  }

  low.paused = true;
  const paused = mount(low, 'en');
  try {
    assert.equal(paused.text('hud-phase'), 'Paused');
    assert.equal(paused.node('hud-phase').hidden, false);
  } finally {
    paused.close();
  }
});

test('an active Wave 20 Boss shows the multi-segment Boss HP banner with weakness/immunity tags', () => {
  const state = createRun({seed: 9, difficulty: 'normal', stage: 20, runId: 'boss-hud-banner'});
  state.wave.current = 20;

  const hud = mount(state, 'en');
  try {
    assert.equal(hud.node('hud-boss-banner').hidden, true, 'hidden before boss spawns');

    spawnEnemy(state, 'boss_abyssal', {x: 180, y: 120, hp: 67500, maxHp: 67500, isBoss: true});
    hud.render();

    assert.equal(hud.node('hud-boss-banner').hidden, false, 'visible when boss is alive');
    assert.ok(hud.text('boss-name').length > 0, 'boss name shown');
    assert.match(hud.text('boss-bars-count'), /^×\d+$/);
    assert.ok(hud.text('boss-hp-text').includes('/'), 'boss HP text shown');
    assert.ok(hud.node('boss-tags').children.length > 0, 'weakness/immunity tags rendered');
  } finally {
    hud.close();
  }
});

test('the battle HUD speed button cycles 1× -> 2× -> 3× -> 1× cleanly', () => {
  const state = createRun({seed: 5, difficulty: 'normal', runId: 'speed-hud'});
  const hud = mount(state, 'en');
  try {
    const btn = hud.node('btn-speed-cycle');
    const shell = hud.node('shell-root');
    assert.equal(btn.textContent, '1×');

    shell.emit('click', {target: btn});
    hud.render();
    assert.equal(state.speed, 2);
    assert.equal(btn.textContent, '2×');

    shell.emit('click', {target: btn});
    hud.render();
    assert.equal(state.speed, 3);
    assert.equal(btn.textContent, '3×');

    shell.emit('click', {target: btn});
    hud.render();
    assert.equal(state.speed, 1);
    assert.equal(btn.textContent, '1×');
  } finally {
    hud.close();
  }
});
