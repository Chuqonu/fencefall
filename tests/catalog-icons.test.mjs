import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile} from '../src/state.js';
import {CURRENCIES, GEAR_SLOTS, RARITIES, SKILL_IDS} from '../src/shared.js';
import {ENEMIES, ENEMY_KINDS, REGULAR_ENEMY_KINDS, SUMMON_ENEMY_KINDS, BOSS_KINDS} from '../src/data/enemies.js';
import {SKILLS} from '../src/data/skills.js';
import {WALL_SKILLS} from '../src/data/meta-catalog.js';
import {claimStarterPack} from '../src/systems/progression.js';
import {renderMetaPanel} from '../src/ui/meta-panel.js';
import {catalogIcon, hasCatalogIcon} from '../src/ui/icons.js';
import {t} from '../src/i18n.js';

function element(doc, tag) {
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    className: '',
    _text: '',
    get textContent() { return this._text || this.children.map((c) => c.textContent || '').join(''); },
    set textContent(v) { this._text = v == null ? '' : String(v); },
    id: '',
    value: '',
    disabled: false,
    attrs: {},
    children: [],
    style: {},
    ownerDocument: doc,
    parentNode: null,
    listeners: {},
    setAttribute(name, value) {
      this.attrs[name] = String(value);
      if (name === 'id') this.id = String(value);
      if (name === 'class') this.className = String(value);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    addEventListener(type, fn) {
      (this.listeners[type] = this.listeners[type] || []).push(fn);
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    append(...items) {
      for (const item of items) {
        if (item == null || item === false) continue;
        if (typeof item === 'object' && item.nodeType) this.appendChild(item);
        else this.appendChild({nodeType: 3, textContent: String(item)});
      }
    },
    replaceChildren(...items) {
      this.children.length = 0;
      this.append(...items);
    },
    querySelector(sel) {
      const m = /^\[data-testid="([^"]+)"\]$/.exec(sel || '');
      if (m) return findByTestId(this, m[1]);
      return null;
    },
    querySelectorAll() { return []; },
    contains() { return false; },
    focus() {},
    get lastChild() { return this.children.at(-1) || null; },
    get childNodes() { return this.children; },
  };
  return node;
}

function documentStub() {
  const doc = {
    nodeType: 9,
    createElement(tag) { return element(doc, tag); },
    createElementNS(_ns, tag) { return element(doc, tag); },
    createTextNode(text) { return {nodeType: 3, textContent: String(text)}; },
    getElementById() { return null; },
    querySelectorAll() { return []; },
  };
  doc.documentElement = element(doc, 'html');
  doc.head = element(doc, 'head');
  doc.documentElement.appendChild(doc.head);
  return doc;
}

function findByTestId(node, id) {
  if (node?.getAttribute?.('data-testid') === id) return node;
  for (const child of node?.children || []) {
    const found = findByTestId(child, id);
    if (found) return found;
  }
  return null;
}

function walk(node, out = []) {
  if (!node || node.nodeType !== 1) return out;
  out.push(node);
  for (const child of node?.children || []) walk(child, out);
  return out;
}

function panel(language, screen, setupProfile) {
  const doc = documentStub();
  const container = element(doc, 'div');
  const profile = createProfile(language);
  if (typeof setupProfile === 'function') setupProfile(profile);
  renderMetaPanel(container, screen, null, profile, {
    t: (key, vars) => t(language, key, vars),
    act: () => ({ok: false}),
    getProfile: () => profile,
    getUI: () => ({}),
  });
  return {container, profile};
}

function clickTab(container, testid) {
  const tab = findByTestId(container, testid);
  assert.ok(tab, `tab ${testid}`);
  for (const fn of tab.listeners?.click || []) fn({preventDefault() {}, stopPropagation() {}});
}

function iconBeforeDescription(card, id, description) {
  assert.ok(card, `card ${id}`);
  const nodes = walk(card);
  const icon = nodes.find(node => node.getAttribute?.('data-icon') === id);
  const name = nodes.find(node => node.tagName === 'H3');
  const desc = nodes.find(node => node.tagName === 'P' && node.textContent === description);
  assert.ok(icon, `icon ${id}`);
  assert.equal(String(icon.tagName).toLowerCase(), 'svg');
  assert.equal(hasCatalogIcon(id), true, id);
  assert.ok(name && name.textContent, `name ${id}`);
  assert.ok(desc, `description ${id}`);
  const iconAt = nodes.indexOf(icon);
  const nameAt = nodes.indexOf(name);
  const descAt = nodes.indexOf(desc);
  assert.ok(iconAt < nameAt && nameAt < descAt, `${id}: icon, then name, then description`);
  return {icon, desc, nodes};
}

test('every v6 catalog asset (skills, gear, gems, currencies, wall skills, 30 enemies/bosses) has a unique SVG icon', () => {
  const doc = documentStub();
  const allIds = [
    'hero', 'patrol_car', 'crate_ordinary', 'crate_radiant',
    ...SKILL_IDS,
    ...GEAR_SLOTS,
    ...RARITIES.map((r) => `gem_${r}`),
    ...CURRENCIES,
    ...WALL_SKILLS.map((w) => w.id),
    ...ENEMY_KINDS,
  ];
  const signatures = new Set();
  for (const id of allIds) {
    assert.equal(hasCatalogIcon(id), true, `hasCatalogIcon(${id})`);
    const svg = catalogIcon(doc, id, 44);
    assert.equal(String(svg.tagName).toLowerCase(), 'svg');
    const paths = svg.getAttribute('data-paths');
    assert.ok(paths && paths.length > 0, `data-paths for ${id}`);
    assert.equal(signatures.has(paths), false, `duplicate SVG signature on ${id}`);
    signatures.add(paths);
  }
  assert.equal(signatures.size, allIds.length);
});

test('Skills, Bastion, and Armory tabs render an icon before name and description in both languages', () => {
  const drawn = new Map();
  for (const language of ['en', 'zh']) {
    // 1. Skills tab: all 14 skills (gun + 13 active)
    const {container: skillsEl} = panel(language, 'skills');
    for (const sid of SKILL_IDS) {
      const sk = SKILLS[sid];
      const card = findByTestId(skillsEl, `skill-card-${sid}`);
      const {icon, desc, nodes} = iconBeforeDescription(card, sid, sk.description[language]);
      const control = nodes.find(node => node.getAttribute?.('data-testid') === `btn-upgrade-skill-${sid}`);
      assert.ok(control, `btn-upgrade-skill-${sid}`);
      assert.ok(nodes.indexOf(desc) < nodes.indexOf(control), `upgrade button after description for ${sid}`);
      const paths = icon.getAttribute('data-paths');
      if (!drawn.has(sid)) drawn.set(sid, paths);
      else assert.equal(paths, drawn.get(sid), `${sid} keeps identical SVG in ${language}`);
    }

    // 2. Bastion tab: all 10 wall defense skills
    const {container: bastionEl} = panel(language, 'bastion');
    for (const ws of WALL_SKILLS) {
      const card = findByTestId(bastionEl, `wall-skill-${ws.id}`);
      const {icon} = iconBeforeDescription(card, ws.id, ws.desc[language]);
      const paths = icon.getAttribute('data-paths');
      if (!drawn.has(ws.id)) drawn.set(ws.id, paths);
      else assert.equal(paths, drawn.get(ws.id));
    }

    // 3. Armory paper-doll + gear bag + gem bag + supply crates
    const {container: armoryEl} = panel(language, 'armory', (p) => {
      claimStarterPack(p);
    });
    for (const slot of GEAR_SLOTS) {
      const tile = findByTestId(armoryEl, `paperdoll-slot-${slot}`);
      assert.ok(tile, `paperdoll-slot-${slot}`);
      const icon = walk(tile).find(n => n.getAttribute?.('data-icon') === slot);
      assert.ok(icon, `paperdoll icon ${slot}`);
    }
    clickTab(armoryEl, 'armory-tab-crates');
    assert.ok(findByTestId(armoryEl, 'crate-card-ordinary'), 'ordinary crate card');
    assert.ok(findByTestId(armoryEl, 'crate-card-radiant'), 'radiant crate card');
  }
  const signatures = new Set(drawn.values());
  assert.equal(signatures.size, drawn.size, 'every skill and bastion skill has a distinct icon');
});

test('Codex zombies, bosses, and skills use the icon-then-description card with zero legacy towers/recipes tabs', () => {
  for (const language of ['en', 'zh']) {
    const {container: codex} = panel(language, 'codex');
    assert.equal(findByTestId(codex, 'codex-tab-recipes'), null, 'recipes tab is removed');
    assert.equal(findByTestId(codex, 'codex-tab-towers'), null, 'towers tab is removed');

    // Zombies tab: 18 regular + mini_rusher
    clickTab(codex, 'codex-tab-zombies');
    for (const id of [...REGULAR_ENEMY_KINDS, ...SUMMON_ENEMY_KINDS]) {
      const card = findByTestId(codex, `codex-enemy-${id}`);
      iconBeforeDescription(card, id, ENEMIES[id].description[language]);
    }

    // Bosses tab: all 11 bosses
    clickTab(codex, 'codex-tab-bosses');
    for (const id of BOSS_KINDS) {
      const card = findByTestId(codex, `codex-enemy-${id}`);
      iconBeforeDescription(card, id, ENEMIES[id].description[language]);
    }

    // Skills tab: all 14 skills
    clickTab(codex, 'codex-tab-skills');
    for (const sid of SKILL_IDS) {
      const card = findByTestId(codex, `codex-skill-${sid}`);
      iconBeforeDescription(card, sid, SKILLS[sid].description[language]);
    }
  }
});
