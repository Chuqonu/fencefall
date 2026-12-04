import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {step} from '../src/engine.js';
import {xpRequiredForRunLevel} from '../src/data/skills.js';
import {getStageSpec} from '../src/data/expeditions.js';
import {renderBuildPanel} from '../src/ui/build-panel.js';
import {t as translate} from '../src/i18n.js';

function makeDoc() {
  function makeEl(tag) {
    return {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      get textContent() { return this._text || this.children.map((c) => c.textContent || '').join(''); },
      set textContent(v) { this._text = v == null ? '' : String(v); },
      attrs: {},
      children: [],
      style: {},
      ownerDocument: null,
      parentNode: null,
      listeners: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
      addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      append(...items) {
        for (const item of items) {
          if (item == null || item === false) continue;
          if (typeof item === 'object' && item.nodeType) this.appendChild(item);
          else this.appendChild({nodeType: 3, textContent: String(item)});
        }
      },
      replaceChildren(...items) { this.children.length = 0; this.append(...items); },
      contains() { return false; },
    };
  }
  const doc = {
    nodeType: 9,
    createElement(tag) { const n = makeEl(tag); n.ownerDocument = doc; return n; },
    createElementNS(_ns, tag) { const n = makeEl(tag); n.ownerDocument = doc; return n; },
    createTextNode(text) { return {nodeType: 3, textContent: String(text)}; },
  };
  return doc;
}

function findByTestId(node, id) {
  if (node?.getAttribute?.('data-testid') === id) return node;
  for (const child of node?.children || []) {
    const hit = findByTestId(child, id);
    if (hit) return hit;
  }
  return null;
}

test('Stage 1 intel is bilingual and reaching the Run Lv.1 XP threshold opens the first 3-pick draft', () => {
  const spec = getStageSpec(1);
  assert.ok(spec);
  assert.equal(spec.stage, 1);
  assert.ok(typeof spec.name.en === 'string' && spec.name.en.length > 0);
  assert.ok(typeof spec.name.zh === 'string' && spec.name.zh.length > 0);
  assert.ok(typeof spec.focus.en === 'string' && spec.focus.en.length > 0);
  assert.ok(typeof spec.focus.zh === 'string' && spec.focus.zh.length > 0);
  assert.ok(typeof spec.summary.en === 'string' && spec.summary.en.length > 0);
  assert.ok(typeof spec.summary.zh === 'string' && spec.summary.zh.length > 0);

  const state = createRun({seed: 4, difficulty: 'normal', stage: 1, runId: 'first-draft-hint'});
  assert.equal(state.level, 1);
  assert.equal(state.nextDraftXp, xpRequiredForRunLevel(1));

  let sawDraftOpen = false;
  for (let i = 0; i < 6000 && state.phase === 'playing'; i += 1) {
    step(state);
    if (state.events.some((e) => e.type === 'draft_open')) sawDraftOpen = true;
    state.events.length = 0;
  }

  assert.equal(state.phase, 'draft', 'first draft opened after earning opening wave XP');
  assert.equal(sawDraftOpen, true, 'draft_open event emitted');
  assert.equal(state.level, 2);
  assert.equal(state.draftLevel, 1);
  assert.equal(state.nextDraftXp, xpRequiredForRunLevel(2));
  assert.equal(state.draft.options.length, 3);

  // Verify the draft modal renders bilingual prompts in both en and zh
  for (const lang of ['en', 'zh']) {
    const doc = makeDoc();
    const host = doc.createElement('div');
    const profile = createProfile(lang);
    renderBuildPanel(host, state, {
      t: (k, v) => translate(lang, k, v),
      act: () => ({ok: true}),
      getProfile: () => profile,
      getUI: () => ({screen: 'battle'}),
    });
    const title = findByTestId(host, 'draft-title');
    assert.ok(title && title.textContent.length > 0, `${lang} draft-title`);
    assert.equal(title.textContent, translate(lang, 'chooseOneOfThree'));
    assert.ok(findByTestId(host, 'draft-choice-0'), `${lang} draft-choice-0`);
    assert.ok(findByTestId(host, 'draft-choice-1'), `${lang} draft-choice-1`);
    assert.ok(findByTestId(host, 'draft-choice-2'), `${lang} draft-choice-2`);
    assert.ok(findByTestId(host, 'reroll-draft'), `${lang} reroll-draft`);
  }
});
