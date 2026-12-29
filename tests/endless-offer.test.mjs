import test from 'node:test';
import assert from 'node:assert/strict';
import {createRun} from '../src/engine.js';
import {createProfile} from '../src/state.js';
import {renderMetaPanel} from '../src/ui/meta-panel.js';
import {t} from '../src/i18n.js';

function element(doc, tag) {
  const node = {
    nodeType: 1,
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    id: '',
    disabled: false,
    attrs: {},
    listeners: {},
    children: [],
    style: {},
    ownerDocument: doc,
    parentNode: null,
    setAttribute(name, value) {
      this.attrs[name] = String(value);
      if (name === 'id') this.id = String(value);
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
        else this.appendChild(this.ownerDocument.createTextNode(String(item)));
      }
    },
    replaceChildren(...items) {
      this.children.length = 0;
      this.append(...items);
    },
    contains() { return false; },
    querySelector() { return null; },
    focus() {},
    get lastChild() { return this.children[this.children.length - 1] || null; },
    get childNodes() { return this.children; },
  };
  return node;
}

function documentStub() {
  const doc = {
    nodeType: 9,
    createElement(tag) { return element(doc, tag); },
    createTextNode(text) { return {nodeType: 3, textContent: String(text)}; },
    getElementById() { return null; },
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

function render(language, phase, stageId = 'stage_1') {
  const doc = documentStub();
  const container = element(doc, 'div');
  const profile = createProfile(language);
  const run = createRun({seed: 3, difficulty: 'normal', runId: `endless-offer-${stageId}`, profile, stageId});
  run.phase = phase;
  run.skillDamage = {gun: 4200, thermobaric: 6800};
  run.settlement = {
    result: phase,
    stageNumber: run.stageNumber,
    stars: phase === 'victory' ? 3 : 0,
    currency: 180,
    coins: 180,
    exp: 120,
    blueprints: 3,
    manuals: 3,
    wallMats: 2,
    wavesCleared: phase === 'victory' ? 20 : 8,
  };
  renderMetaPanel(container, 'results', run, profile, {
    t: (key, vars) => t(language, key, vars),
    act: () => ({ok: false}),
    getUI: () => ({}),
  });
  return container;
}

function collectText(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.textContent || '';
  return [node.textContent || '', ...(node.children || []).map(collectText)].join(' ');
}

test('a victory result offers Next Stage in both languages, renders loot and damage breakdown, and hides defeat upgrade CTA', () => {
  const zh = render('zh', 'victory', 'stage_1');
  assert.equal(findByTestId(zh, 'btn-next-stage')?.textContent, '下一关 · 第 2 关');
  assert.ok(findByTestId(zh, 'btn-results-upgrade') === null);
  assert.ok(findByTestId(zh, 'result-loot-grid'), 'zh victory shows multi-currency loot grid');
  assert.ok(findByTestId(zh, 'damage-breakdown'), 'zh victory shows skill damage breakdown');

  const en = render('en', 'victory', 'stage_1');
  assert.equal(findByTestId(en, 'btn-next-stage')?.textContent, 'Next · Stage 2');
  assert.ok(findByTestId(en, 'btn-results-upgrade') === null);
  assert.ok(findByTestId(en, 'result-loot-grid'), 'en victory shows multi-currency loot grid');
  assert.ok(findByTestId(en, 'damage-breakdown'), 'en victory shows skill damage breakdown');

  const bridge = render('zh', 'victory', 'stage_200');
  assert.match(findByTestId(bridge, 'btn-next-stage').textContent, /201/);
  assert.ok(findByTestId(bridge, 'btn-endless'));
  const eclipse = render('en','victory','stage_260');
  assert.match(findByTestId(eclipse,'btn-next-stage').textContent,/261/);
  assert.ok(findByTestId(eclipse,'btn-endless'));
  for (const language of ['zh','en']) {
    for (const stage of [300,310,320,330,340,350,359]) {
      const transition = render(language, 'victory', 'stage_' + stage);
      assert.ok(findByTestId(transition, 'btn-next-stage')?.textContent.endsWith(String(stage+1)+(language==='zh'?' 关':'')));
      assert.ok(findByTestId(transition, 'btn-endless'));
    }
  }
  // New campaign end offers Endless and no out-of-range next stage.
  const finalEn = render('en', 'victory', 'stage_360');
  assert.ok(findByTestId(finalEn, 'btn-endless'));
  assert.ok(findByTestId(finalEn, 'btn-next-stage') === null);
  assert.match(collectText(finalEn), /All 360 Stages Conquered/);
  const finalZh = render('zh', 'victory', 'stage_360');
  assert.ok(findByTestId(finalZh, 'btn-endless'));
  assert.ok(findByTestId(finalZh, 'btn-next-stage') === null);
  assert.match(collectText(finalZh), /360/);

  // Endless mode i18n copy remains cleanly localized in both languages
  assert.equal(t('en', 'endlessEnter'), 'Continue Endless');
  assert.equal(t('zh', 'endlessEnter'), '继续无尽挑战');
});

test('a defeat result shows an Armory/Skills upgrade CTA and partial loot in both languages', () => {
  const zh = render('zh', 'defeat', 'stage_5');
  const en = render('en', 'defeat', 'stage_5');
  assert.ok(findByTestId(zh, 'btn-next-stage') === null);
  assert.ok(findByTestId(en, 'btn-next-stage') === null);
  assert.match(findByTestId(zh, 'btn-results-upgrade')?.textContent || '', /前往强化部件与技能/);
  assert.match(findByTestId(en, 'btn-results-upgrade')?.textContent || '', /Upgrade Parts & Skills/);
  assert.ok(findByTestId(zh, 'result-loot-grid'), 'defeat displays fail-safe partial loot');
  assert.ok(findByTestId(en, 'result-loot-grid'), 'defeat displays fail-safe partial loot');
});
