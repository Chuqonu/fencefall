import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createProfile } from '../src/state.js';
import { createRun, prepare } from '../src/engine.js';
import { t as translate } from '../src/i18n.js';
import { ENEMIES } from '../src/data/enemies.js';
import {
  GEAR_SLOTS,
  GEM_AFFIXES,
  GEM_AFFIX_SHORT_NAMES,
  GEM_BUCKET_ORDER,
  GEM_BUCKET_INFO,
  TOTAL_GEM_PAGE_SOCKETS,
  GEM_PAGE_COUNT,
  getSlotReinforceBonus,
  getGearBaseStats,
  getGearForgeCost,
} from '../src/data/meta-catalog.js';
import {
  createGearItem,
  equipGearItem,
  reinforceGearSlot,
  createGemItem,
  equipGem,
  unequipGem,
  setActiveGemPage,
  clearGemPage,
  autoFillGemPage,
  synthesizeGems,
  washGem,
  resolveGemWash,
  computeMetaStats,
  computeGemPageStats,
  isGemEquippedAnyPage,
} from '../src/systems/progression.js';
import { getGunStats, applyDraftCard } from '../src/systems/hero.js';
import { computeGatlingVisualParams } from '../src/render/defenders.js';
import { migrateProfile, validateProfile, exportSave, importSave } from '../src/storage.js';
import { mountShell } from '../src/ui/shell.js';
import { renderMetaPanel } from '../src/ui/meta-panel.js';
import { renderBuildPanel } from '../src/ui/build-panel.js';
import { catalogIcon, gatlingTurretSvg, gemShapeIcon } from '../src/ui/icons.js';

function createDomStub() {
  class ClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    _sync(str) { this.set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean)); }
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
        set: (_, k, v) => { this.attrs.set(`data-${String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`, String(v)); return true; },
        deleteProperty: (_, k) => { this.attrs.delete(`data-${String(k).replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}`); return true; },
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
    set textContent(v) { this.children.length = 0; this._text = String(v ?? ''); }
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
    replaceChildren(...items) { this.children.length = 0; this._text = ''; this.append(...items); }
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
      const e = { type, target: evt.target || this, currentTarget: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...evt };
      for (const fn of (this.listeners.get(type) || [])) fn(e);
      return e;
    }
    click() {
      if (this.disabled) return;
      let cur = this;
      while (cur) { cur.emit('click', { target: this }); cur = cur.parentNode; }
    }
    contains(other) {
      let cur = other;
      while (cur) { if (cur === this) return true; cur = cur.parentNode; }
      return false;
    }
    closest(sel) {
      let cur = this;
      while (cur) { if (matches(cur, sel)) return cur; cur = cur.parentElement; }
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
    for (const part of sel.split(',').map((s) => s.trim())) {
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
      if (part.startsWith('#')) { if (node.getAttribute('id') === part.slice(1)) return true; continue; }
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
    addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); },
    removeEventListener(type, fn) { const l = this.listeners.get(type); if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
  };
  doc.documentElement = new Node('html', doc);
  doc.head = new Node('head', doc);
  doc.body = new Node('body', doc);
  doc.documentElement.append(doc.head, doc.body);
  return doc;
}

const findTestId = (root, id) => root.querySelector(`[data-testid="${id}"]`);

test('v12 3a: All 6 Gatling Turret parts grant distinct per-part specialty stats on reinforce & flow into combat', () => {
  assert.deepEqual([...GEAR_SLOTS], ['helmet', 'armor', 'bracer', 'gloves', 'pants', 'boots']);

  // Verify each slot has a distinct specialty stat descriptor at Lv.10
  const expectedKeys = {
    helmet: 'critChance',
    armor: 'wallFlatDr',
    bracer: 'gunDmgPct',
    gloves: 'cdr',
    pants: 'eliteBossDmgPct',
    boots: 'critDamage',
  };

  for (const [slot, statKey] of Object.entries(expectedKeys)) {
    const spec = getSlotReinforceBonus(slot, 10);
    assert.ok(spec[statKey] > 0, `${slot} Lv.10 specialty must raise ${statKey}`);
  }
  assert.equal(getSlotReinforceBonus('pants', 10).gunMagBonus, 2, 'Belt Ammo Drum Lv.10 grants +2 Magazine bonus');

  // Verify reinforcing each part individually raises its dedicated stat in computeMetaStats
  const baseProfile = createProfile('en');
  const baseStats = computeMetaStats(baseProfile);

  for (const [slot, statKey] of Object.entries(expectedKeys)) {
    const p = createProfile('en');
    p.commander.level = 20;
    p.currencies.coins = 1_000_000;
    p.currencies.blueprints = 500;
    const before = computeMetaStats(p);
    for (let i = 0; i < 10; i += 1) {
      assert.equal(reinforceGearSlot(p, slot).ok, true);
    }
    const nextStats = computeMetaStats(p);
    assert.ok(
      nextStats[statKey] > before[statKey],
      `Reinforcing ${slot} to Lv.10 must increase ${statKey}: ${before[statKey]} -> ${nextStats[statKey]}`
    );
    if (slot === 'pants') {
      assert.ok(nextStats.gunMagBonus > before.gunMagBonus, 'Reinforcing pants increases gunMagBonus');
      const pBase = createProfile('en');
      pBase.commander.level = 20;
      const runBase = createRun({ seed: 7, difficulty: 'normal', stage: 1, profile: pBase, runId: 'mag-base' });
      const runUp = createRun({ seed: 7, difficulty: 'normal', stage: 1, profile: p, runId: 'mag-up' });
      prepare(runBase);
      prepare(runUp);
      assert.ok(
        getGunStats(runUp).maxMag > getGunStats(runBase).maxMag,
        'Belt Ammo Drum magazine bonus must flow directly into getGunStats().maxMag'
      );
    }
  }
});

test('v12 3b: Gatling physical barrel cluster thickens with Volley and spin speed accelerates with Burst + Fire Rate + Overdrive', () => {
  // 1. Volley monotonically widens & adds barrels to the rotary cluster
  const v1 = computeGatlingVisualParams({ volleyCount: 1, burstCount: 1, fireInterval: 0.25, overdriveActive: false });
  const v2 = computeGatlingVisualParams({ volleyCount: 2, burstCount: 1, fireInterval: 0.25, overdriveActive: false });
  const v3 = computeGatlingVisualParams({ volleyCount: 3, burstCount: 1, fireInterval: 0.25, overdriveActive: false });
  const v5 = computeGatlingVisualParams({ volleyCount: 5, burstCount: 1, fireInterval: 0.25, overdriveActive: false });

  assert.ok(v1.barrelCount < v2.barrelCount && v2.barrelCount < v3.barrelCount && v3.barrelCount < v5.barrelCount,
    `Barrel count must grow with volley: ${v1.barrelCount} < ${v2.barrelCount} < ${v3.barrelCount} < ${v5.barrelCount}`);
  assert.ok(v1.clusterRadius < v2.clusterRadius && v2.clusterRadius < v3.clusterRadius && v3.clusterRadius < v5.clusterRadius,
    'Cluster radius must thicken monotonically with volley');
  assert.ok(v1.barrelGauge < v3.barrelGauge && v3.barrelGauge <= v5.barrelGauge,
    'Individual barrel gauge must thicken with volley');
  assert.ok(v1.housingHalf < v3.housingHalf && v3.housingHalf < v5.housingHalf,
    'Barrel shroud housing width must scale with volley');
  assert.ok(v1.brakeRadius < v5.brakeRadius, 'Muzzle collar/brake radius must scale with volley');

  // 2. Burst, faster fire rate (lower fireInterval), and Overdrive monotonically increase spin rate
  const b1 = computeGatlingVisualParams({ volleyCount: 1, burstCount: 1, fireInterval: 0.25, overdriveActive: false });
  const b2 = computeGatlingVisualParams({ volleyCount: 1, burstCount: 2, fireInterval: 0.25, overdriveActive: false });
  const b4 = computeGatlingVisualParams({ volleyCount: 1, burstCount: 4, fireInterval: 0.25, overdriveActive: false });
  assert.ok(b1.targetSpinRate < b2.targetSpinRate && b2.targetSpinRate < b4.targetSpinRate,
    `Burst must increase rotary spin rate: ${b1.targetSpinRate} < ${b2.targetSpinRate} < ${b4.targetSpinRate}`);

  const slowRoF = computeGatlingVisualParams({ volleyCount: 1, burstCount: 1, fireInterval: 0.30, overdriveActive: false });
  const fastRoF = computeGatlingVisualParams({ volleyCount: 1, burstCount: 1, fireInterval: 0.14, overdriveActive: false });
  const overdriveRoF = computeGatlingVisualParams({ volleyCount: 1, burstCount: 1, fireInterval: 0.14, overdriveActive: true });
  assert.ok(slowRoF.targetSpinRate < fastRoF.targetSpinRate, 'Higher fire rate (shorter interval) must spin barrels faster');
  assert.ok(fastRoF.targetSpinRate < overdriveRoF.targetSpinRate, 'Overdrive must boost rotary spin rate further');

  // 3. End-to-end with live run draft upgrades (gun_volley & gun_burst)
  const run = createRun({ seed: 42, difficulty: 'normal', stage: 1, runId: 'gatling-draft' });
  prepare(run);
  const g0 = getGunStats(run);
  const p0 = computeGatlingVisualParams({ volleyCount: g0.volleyCount, burstCount: g0.burstCount, fireInterval: g0.fireInterval });
  applyDraftCard(run, 'gun_volley');
  const g1 = getGunStats(run);
  const p1 = computeGatlingVisualParams({ volleyCount: g1.volleyCount, burstCount: g1.burstCount, fireInterval: g1.fireInterval });
  assert.ok(p1.clusterRadius > p0.clusterRadius && p1.barrelCount > p0.barrelCount, 'Drafting Volley physically thickens Gatling cluster');

  applyDraftCard(run, 'gun_burst');
  const g2 = getGunStats(run);
  const p2 = computeGatlingVisualParams({ volleyCount: g2.volleyCount, burstCount: g2.burstCount, fireInterval: g2.fireInterval });
  assert.ok(p2.targetSpinRate > p1.targetSpinRate, 'Drafting Burst increases Gatling rotary spin rate');
});

test('v12 3c: Standalone Archero 2 18-socket (5+5+5+3) Gem Page, 3 preset pages, synth protection across pages, wash & save migration', () => {
  assert.deepEqual([...GEM_BUCKET_ORDER], ['mark', 'seal', 'glyph', 'quint']);
  assert.equal(GEM_BUCKET_INFO.mark.cap, 5);
  assert.equal(GEM_BUCKET_INFO.seal.cap, 5);
  assert.equal(GEM_BUCKET_INFO.glyph.cap, 5);
  assert.equal(GEM_BUCKET_INFO.quint.cap, 3);
  assert.equal(TOTAL_GEM_PAGE_SOCKETS, 18);
  assert.equal(GEM_PAGE_COUNT, 3);

  const prof = createProfile('zh');
  const baseAtk = computeMetaStats(prof).baseAtk;

  // Create gems across all 4 LoL buckets
  const gMark = createGemItem(prof, { bucket: 'mark', rarity: 'epic', affixId: 'flat_atk' });
  const gSeal = createGemItem(prof, { bucket: 'seal', rarity: 'epic', affixId: 'wave_heal' });
  const gGlyph = createGemItem(prof, { bucket: 'glyph', rarity: 'epic', affixId: 'skill_cdr' });
  const gQuint = createGemItem(prof, { bucket: 'quint', rarity: 'legendary', affixId: 'gun_volley' });

  // Socket onto Page 0 (Offense)
  assert.equal(equipGem(prof, 'mark', 0, gMark.id, 0).ok, true);
  assert.equal(equipGem(prof, 'seal', 0, gSeal.id, 0).ok, true);
  assert.equal(equipGem(prof, 'glyph', 0, gGlyph.id, 0).ok, true);
  assert.equal(equipGem(prof, 'quint', 0, gQuint.id, 0).ok, true);

  // Wrong bucket rejected cleanly
  assert.equal(equipGem(prof, 'seal', 1, gMark.id, 0).ok, false, 'Mark gem must not fit in a Seal socket');

  const p0Stats = computeGemPageStats(prof, 0);
  assert.equal(p0Stats.socketedCount, 4);
  assert.ok(computeMetaStats(prof).baseAtk > baseAtk, 'Active gem page boosts combat ATK');

  // Switch to Page 1 (empty) -> ATK reverts to base; switching back restores it
  assert.equal(setActiveGemPage(prof, 1).ok, true);
  assert.equal(computeMetaStats(prof).baseAtk, baseAtk, 'Empty Page 1 contributes no Page 0 gem stats');

  // 5->1 category synthesis must NEVER consume a gem equipped on an INACTIVE page!
  const extras = [];
  for (let i = 0; i < 4; i += 1) {
    extras.push(createGemItem(prof, { bucket: 'mark', rarity: 'epic', affixId: 'flat_atk' }));
  }
  assert.equal(isGemEquippedAnyPage(prof, gMark.id), true);
  const synFail = synthesizeGems(prof, { bucket: 'mark', rarity: 'epic' });
  assert.equal(synFail.ok, false, '4 loose + 1 gem equipped on inactive Page 0 must NOT synthesize');
  assert.ok(prof.gems.bag.some((g) => g.id === gMark.id), 'Gem equipped on Page 0 must remain intact');

  // Adding a 5th loose mark gem succeeds and still preserves gMark
  createGemItem(prof, { bucket: 'mark', rarity: 'epic', affixId: 'flat_atk' });
  const synOk = synthesizeGems(prof, { bucket: 'mark', rarity: 'epic' });
  assert.equal(synOk.ok, true);
  assert.ok(prof.gems.bag.some((g) => g.id === gMark.id), 'Equipped gem on Page 0 preserved after synthesis');

  // Auto-fill and clear Page 1
  const fillRes = autoFillGemPage(prof, 1);
  assert.equal(fillRes.ok, true);
  assert.ok(fillRes.gemsChanged >= 4);
  const clearRes = clearGemPage(prof, 1);
  assert.equal(clearRes.ok, true);
  assert.equal(computeGemPageStats(prof, 1).socketedCount, 0);

  // Epic+ wash preview + resolve
  prof.currencies.washSolvent = 20;
  const wPreview = washGem(prof, gQuint.id, { previewOnly: true });
  assert.equal(wPreview.ok, true);
  assert.ok(gQuint.pendingWash, 'previewOnly wash stores pendingWash candidate');
  assert.equal(resolveGemWash(prof, gQuint.id, true).ok, true);
  assert.equal(gQuint.pendingWash ?? null, null);

  // Unequip & re-export/import save roundtrip
  assert.equal(setActiveGemPage(prof, 0).ok, true);
  assert.equal(unequipGem(prof, 'seal', 0, 0).ok, true);
  const memMap = new Map();
  const memStorage = {
    getItem: (k) => (memMap.has(k) ? memMap.get(k) : null),
    setItem: (k, v) => { memMap.set(k, String(v)); },
    removeItem: (k) => { memMap.delete(k); },
  };
  const exported = exportSave(prof, null);
  const imported = importSave(exported, memStorage);
  assert.equal(imported.ok, true);
  assert.equal(imported.profile.gems.pages.length, 3);
  assert.equal(imported.profile.gems.pages[0].sockets.mark[0], gMark.id);
  assert.equal(imported.profile.gems.pages[0].sockets.seal[0], null);

  // Legacy v4 save migration: old gear-slot sockets migrate into Page 0 LoL buckets cleanly!
  const legacySave = {
    version: 4,
    language: 'zh',
    gems: {
      nextId: 5,
      bag: [
        { id: 'gem_1', slot: 'helmet', rarity: 'epic', affixId: 'crit_rate', value: 0.04, locked: false },
        { id: 'gem_2', slot: 'boots', rarity: 'rare', affixId: 'wave_heal', value: 0.03, locked: false },
        { id: 'gem_3', slot: 'helmet', rarity: 'rare', affixId: 'skill_cdr', value: 0.03, locked: false },
        { id: 'gem_4', slot: 'armor', rarity: 'legendary', affixId: 'gun_volley', value: 1, locked: true },
      ],
      sockets: {
        helmet: ['gem_1', 'gem_3', null, null, null],
        armor: ['gem_4', null, null, null, null],
        bracer: [null, null, null, null, null],
        gloves: [null, null, null, null, null],
        pants: [null, null, null, null, null],
        boots: ['gem_2', null, null, null, null],
      },
    },
  };
  const validated = validateProfile(migrateProfile(legacySave));
  assert.equal(validated.ok, true, `Legacy v4 save validates cleanly (${validated.reason || ''})`);
  const migrated = validated.value;
  assert.equal(migrated.gems.pages.length, 3);
  assert.ok(migrated.gems.pages[0].sockets.mark.includes('gem_1'), 'Legacy helmet crit_rate gem migrates to Mark socket');
  assert.ok(migrated.gems.pages[0].sockets.seal.includes('gem_2'), 'Legacy boots wave_heal gem migrates to Seal socket');
  assert.ok(migrated.gems.pages[0].sockets.glyph.includes('gem_3'), 'Legacy helmet skill_cdr gem migrates to Glyph socket');
  assert.ok(migrated.gems.pages[0].sockets.quint.includes('gem_4'), 'Legacy armor gun_volley gem migrates to Quintessence socket');
});

test('v12 3d & UI Bug Regressions: strict Parts/Gems separation, zero Universal Runes Matrix, Bastion back, clamped XP, clean EN/ZH copy', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    // 1. Strict separation on EN & ZH + zero "通用符文矩阵" / "UNIVERSAL RUNES"
    for (const lang of ['zh', 'en']) {
      const prof = createProfile(lang);
      createGemItem(prof, { bucket: 'mark', rarity: 'rare', affixId: 'flat_atk' });
      const ui = { screen: 'armory', selectedSlot: -1 };
      const api = {
        act: (action, payload) => {
          if (action === 'screen') ui.screen = payload.name;
          return { ok: true };
        },
        t: (k, v) => translate(lang, k, v),
        getProfile: () => prof,
        getState: () => null,
        getUI: () => ui,
        getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
      };

      const armoryHost = doc.createElement('div');
      renderMetaPanel(armoryHost, 'armory', null, prof, api);
      assert.ok(findTestId(armoryHost, 'gatling-turret-stage'));
      assert.ok(findTestId(armoryHost, 'part-specialty-helmet'), 'Part workbench shows dedicated specialty bonus');
      assert.ok(findTestId(armoryHost, 'turret-assembly-bonuses'));
      assert.equal(findTestId(armoryHost, 'armory-tab-gems'), null);
      assert.equal(findTestId(armoryHost, 'runes-workbench'), null);
      assert.equal(findTestId(armoryHost, 'gem-page-board'), null);
      assert.equal(armoryHost.textContent.includes('通用符文矩阵'), false);
      assert.equal(armoryHost.textContent.includes('UNIVERSAL RUNES'), false);

      const gemsHost = doc.createElement('div');
      renderMetaPanel(gemsHost, 'gems', null, prof, api);
      assert.ok(findTestId(gemsHost, 'gem-page-board'));
      assert.equal(findTestId(gemsHost, 'paperdoll-grid'), null);
      assert.equal(findTestId(gemsHost, 'gatling-turret-stage'), null);
      assert.equal(findTestId(gemsHost, 'runes-workbench'), null);
      assert.equal(gemsHost.textContent.includes('通用符文矩阵'), false);
      assert.equal(gemsHost.textContent.includes('UNIVERSAL RUNES'), false);

      // Rarity select option is clearly prefixed (Fixes Bug #17: no duplicate bare "All")
      const rarSel = findTestId(gemsHost, 'gem-rarity-filter');
      assert.ok(rarSel && rarSel.children[0].textContent.includes(':'), 'Rarity select uses labeled prefix');

      // Bastion top-left Back button returns cleanly to menu (Fixes Bug #19)
      const bastionHost = doc.createElement('div');
      ui.screen = 'bastion';
      renderMetaPanel(bastionHost, 'bastion', null, prof, api);
      const backBtn = findTestId(bastionHost, 'btn-bastion-back');
      assert.ok(backBtn, `${lang} bastion renders top-left Back button`);
      backBtn.click();
      assert.equal(ui.screen, 'menu', `${lang} bastion Back button navigates to lobby`);

      // Topbar localized currency codes (Fixes Bug #7)
      const shellRoot = doc.createElement('div');
      doc.body.appendChild(shellRoot);
      const shell = mountShell(shellRoot, api);
      shell.render();
      const resHud = findTestId(shellRoot, 'topbar-resource-hud');
      if (lang === 'zh') {
        assert.ok(resHud.textContent.includes('金币:') && resHud.textContent.includes('钻石:') && resHud.textContent.includes('钥匙:'));
      } else {
        assert.ok(resHud.textContent.includes('CR:') && resHud.textContent.includes('EN:') && resHud.textContent.includes('KEY:'));
      }
      shell.destroy();
    }

    // 2. EN howtoLead has zero stray Chinese characters (Fixes Bug #5)
    assert.equal(/[\u4e00-\u9fff]/.test(translate('en', 'howtoLead')), false, 'EN howtoLead must contain zero Chinese text');

    // 3. ZH Lobby has localized sector label (zero raw 'SECTOR') (Fixes Bug #4)
    const zhProf = createProfile('zh');
    const lobbyHost = doc.createElement('div');
    renderMetaPanel(lobbyHost, 'menu', null, zhProf, {
      act: () => ({ ok: true }),
      t: (k, v) => translate('zh', k, v),
      getProfile: () => zhProf,
      getState: () => null,
      getUI: () => ({ screen: 'menu' }),
      getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
    });
    assert.equal(lobbyHost.textContent.includes('SECTOR'), false, 'ZH Lobby must not show raw English SECTOR');

    // 4. Battle HUD clamps XP display when xp >= nextDraftXp (Fixes Bug #14)
    const run = createRun({ seed: 9, difficulty: 'normal', stage: 1, runId: 'xp-clamp' });
    prepare(run);
    run.xp = 158;
    run.nextDraftXp = 101;
    const hudRoot = doc.createElement('div');
    doc.body.appendChild(hudRoot);
    const hudShell = mountShell(hudRoot, {
      act: () => ({ ok: true }),
      t: (k, v) => translate('en', k, v),
      getProfile: () => createProfile('en'),
      getState: () => run,
      getUI: () => ({ screen: 'battle', selectedSlot: -1 }),
    });
    hudShell.render();
    const xpVal = findTestId(hudRoot, 'hud-xp');
    assert.ok(xpVal.textContent.includes('101/101'), `Battle XP counter must clamp to nextDraftXp (got ${xpVal.textContent})`);
    assert.equal(xpVal.textContent.includes('158'), false, 'Battle XP counter must not exceed nextDraftXp');
    hudShell.destroy();

    // 5. Draft choice ribbon places element badge inside .ff-choice-ribbon-meta (Fixes Bug #15)
    const draftState = {
      status: 'playing',
      phase: 'draft',
      level: 2,
      learnedSkills: [],
      upgrades: {},
      rerollsLeft: 1,
      draft: {
        openingDrop: false,
        options: [{ id: 'gun_volley', skillId: 'gun', category: 'gun', rarity: 'rare', currentLevel: 0, maxLevel: 5 }],
      },
    };
    const draftHost = doc.createElement('div');
    renderBuildPanel(draftHost, draftState, {
      t: (k, v) => translate('en', k, v),
      act: () => ({ ok: true }),
      getProfile: () => createProfile('en'),
      getUI: () => ({ screen: 'battle' }),
    });
    const ribbonMeta = draftHost.querySelector('.ff-choice-ribbon-meta');
    assert.ok(ribbonMeta && ribbonMeta.querySelector('.ff-choice-el'), 'Element badge lives inside top .ff-choice-ribbon-meta');

    // 6. Gatling Turret SVG renders cleanly without humanoid head/legs
    const turretSvg = gatlingTurretSvg(doc, 88);
    assert.ok(turretSvg && turretSvg.classList.contains('m-gatling-stage-svg'));
    assert.equal(turretSvg.getAttribute('data-icon'), 'gatling_turret');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v13 UX & Readability Overhaul: halved ranged enemy ranges, shape=category & color=rarity gems with explicit stat labels, frameless part icons, clean topbar, iOS PWA icon & safe-area', () => {
  // 1. ALL ranged enemies have attack distance halved (<= 120px)
  const rangedEnemies = Object.entries(ENEMIES).filter(([, def]) => def && def.special?.ranged === true);
  assert.ok(rangedEnemies.length >= 7, `Expected >= 7 ranged enemies, got ${rangedEnemies.length}`);
  for (const [id, def] of rangedEnemies) {
    assert.ok(
      Number.isFinite(def.range) && def.range > 0 && def.range <= 120,
      `Ranged enemy "${id}" range must be halved (<= 120), got ${def.range}`,
    );
  }

  // 2. Gem categories are distinguished by SHAPE (neutral color); color is strictly rarity
  const shapes = new Set();
  for (const bucket of GEM_BUCKET_ORDER) {
    const info = GEM_BUCKET_INFO[bucket];
    assert.ok(info && info.shape && info.glyph, `Bucket ${bucket} must define shape & glyph`);
    shapes.add(info.shape);
    assert.equal(info.color, '#cbd5e1', `Bucket ${bucket} accent must be neutral steel (color = rarity only)`);
  }
  assert.equal(shapes.size, 4, 'All 4 gem buckets must have distinct geometric shapes');

  // Every gem affix must have crisp short labels in BOTH en & zh
  for (const affix of Object.values(GEM_AFFIXES)) {
    const short = GEM_AFFIX_SHORT_NAMES[affix.id];
    assert.ok(short && short.en && short.zh, `Affix ${affix.id} must define en & zh short labels`);
  }

  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    // 3. Frameless photorealistic Nano Banana HD part icons (zero outer frame inside rarity cards) & shape-coded gem icons
    for (const slot of GEAR_SLOTS) {
      const icon = catalogIcon(doc, slot, 58);
      assert.ok(icon.classList.contains('is-bare'), `Part icon "${slot}" must render frameless (is-bare)`);
      assert.ok(icon.classList.contains('is-part-hd'), `Part icon "${slot}" must render Nano Banana HD sprite (is-part-hd)`);
      assert.equal(icon.getAttribute('viewBox'), '0 0 48 48', `Part icon "${slot}" fills edge-to-edge 48x48 viewBox`);
      const img = icon.querySelector('image');
      assert.ok(img && String(img.getAttribute('href') || '').startsWith('data:image/webp;base64,'), `Part icon "${slot}" embeds HD WebP sprite`);
    }
    for (const bucket of GEM_BUCKET_ORDER) {
      const gSvg = gemShapeIcon(doc, bucket, 'epic', 26);
      assert.equal(gSvg.getAttribute('data-gem-shape'), bucket);
      assert.equal(gSvg.getAttribute('data-gem-rarity'), 'epic');
    }

    // 4. Gem Page renders shape+rarity legend and EXPLICIT stat names on every filled socket (never lonely "+10%")
    for (const lang of ['zh', 'en']) {
      const prof = createProfile(lang);
      const gMark = createGemItem(prof, { bucket: 'mark', rarity: 'legendary', affixId: 'crit_rate' });
      const gSeal = createGemItem(prof, { bucket: 'seal', rarity: 'epic', affixId: 'wall_immunity' });
      const gGlyph = createGemItem(prof, { bucket: 'glyph', rarity: 'rare', affixId: 'skill_cdr' });
      const gQuint = createGemItem(prof, { bucket: 'quint', rarity: 'mythic', affixId: 'gun_volley' });
      assert.equal(equipGem(prof, 'mark', 0, gMark.id, 0).ok, true);
      assert.equal(equipGem(prof, 'seal', 0, gSeal.id, 0).ok, true);
      assert.equal(equipGem(prof, 'glyph', 0, gGlyph.id, 0).ok, true);
      assert.equal(equipGem(prof, 'quint', 0, gQuint.id, 0).ok, true);

      const api = {
        act: () => ({ ok: true }),
        t: (k, v) => translate(lang, k, v),
        getProfile: () => prof,
        getState: () => null,
        getUI: () => ({ screen: 'gems' }),
        getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
      };

      const gemsHost = doc.createElement('div');
      renderMetaPanel(gemsHost, 'gems', null, prof, api);
      assert.ok(findTestId(gemsHost, 'gem-visual-legend'), `${lang} Gem Page must render shape+rarity visual legend`);

      const filledSockets = [
        [findTestId(gemsHost, 'gem-sockets-mark')?.children?.[0], GEM_AFFIX_SHORT_NAMES.crit_rate[lang]],
        [findTestId(gemsHost, 'gem-sockets-seal')?.children?.[0], GEM_AFFIX_SHORT_NAMES.wall_immunity[lang]],
        [findTestId(gemsHost, 'gem-sockets-glyph')?.children?.[0], GEM_AFFIX_SHORT_NAMES.skill_cdr[lang]],
        [findTestId(gemsHost, 'gem-sockets-quint')?.children?.[0], GEM_AFFIX_SHORT_NAMES.gun_volley[lang]],
      ];
      for (const [sockEl, expectedLabel] of filledSockets) {
        assert.ok(sockEl, 'Filled gem socket must exist');
        const labelEl = sockEl.querySelector('.gp-sock-label');
        const valEl = sockEl.querySelector('.gp-sock-val');
        assert.ok(labelEl && labelEl.textContent.includes(expectedLabel), `${lang} filled socket must show explicit stat name "${expectedLabel}", got "${labelEl?.textContent}"`);
        assert.ok(valEl && valEl.textContent.trim().length > 0, `${lang} filled socket must show stat value`);
        assert.ok(sockEl.querySelector('.gem-shape-icon'), `${lang} filled socket must show frameless shape-coded crystal icon`);
      }

      // 5. De-cluttered Top Banner: Gatling avatar + LV + PWR + ATK + HP left; 3 currencies + Settings gear right
      const shellRoot = doc.createElement('div');
      doc.body.appendChild(shellRoot);
      const shell = mountShell(shellRoot, {
        ...api,
        getUI: () => ({ screen: 'menu' }),
      });
      shell.render();
      const profileArea = findTestId(shellRoot, 'topbar-profile');
      assert.ok(profileArea && profileArea.querySelector('.turret-avatar-svg'), 'Topbar left renders M-61 Gatling avatar');
      assert.ok(findTestId(shellRoot, 'topbar-cmd-lv'), 'Topbar left renders LV');
      assert.ok(findTestId(shellRoot, 'topbar-power'), 'Topbar left renders PWR');
      assert.ok(findTestId(shellRoot, 'topbar-atk'), 'Topbar left renders ATK');
      assert.ok(findTestId(shellRoot, 'topbar-hp'), 'Topbar left renders HP');
      assert.ok(findTestId(shellRoot, 'title').classList.contains('sr-only'), 'Topbar omits visible game title text');
      assert.ok(findTestId(shellRoot, 'btn-topbar-settings'), 'Topbar right keeps Settings gear');
      assert.equal(findTestId(shellRoot, 'topbar-telemetry'), null, 'Topbar right removes FPS telemetry clutter');
      assert.equal(findTestId(shellRoot, 'btn-topbar-audio'), null, 'Topbar right removes speaker clutter');
      assert.equal(findTestId(shellRoot, 'btn-language-en'), null, 'Topbar right removes language switch clutter');
      shell.destroy();
    }
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  // 6. PWA Manifest, Nano Banana M-61 App Icons, and iOS standalone safe-area CSS
  const rootDir = path.resolve(process.cwd());
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#0d1014');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.some((i) => i.sizes === '512x512'));

  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('manifest.webmanifest'), 'index.html links manifest.webmanifest');
  assert.ok(indexHtml.includes('assets/apple-touch-icon.png'), 'index.html links M-61 apple-touch-icon.png');
  assert.equal(indexHtml.includes('black-translucent'), false, 'index.html must omit deprecated black-translucent meta tag (Apple WebKit Bug 317153 forces undisableable top blur)');
  assert.ok(indexHtml.includes('id="ff-ios-statusbar-guard"'), 'index.html mounts #ff-ios-statusbar-guard at frame 0');

  for (const iconFile of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'favicon-32.png']) {
    const buf = fs.readFileSync(path.join(rootDir, 'assets', iconFile));
    assert.equal(buf[0], 0x89, `${iconFile} must be a valid PNG`);
    assert.equal(buf[1], 0x50, `${iconFile} must be a valid PNG`);
    assert.equal(buf[2], 0x4e, `${iconFile} must be a valid PNG`);
    assert.equal(buf[3], 0x47, `${iconFile} must be a valid PNG`);
  }

  const css = fs.readFileSync(path.join(rootDir, 'src', 'styles.css'), 'utf8');
  assert.match(
    css,
    /\.ios-statusbar-guard\s*\{[^}]*position:\s*fixed;[^}]*top:\s*0;[^}]*height:\s*max\(env\(safe-area-inset-top,\s*0px\),\s*12px\);[^}]*z-index:\s*9999\b/s,
    '.ios-statusbar-guard must be top-most position:fixed at y=0 with height >= 12px so iOS 26/27 WebKit disables Liquid Glass top blur',
  );
  assert.match(
    css,
    /html\.is-ios-translucent-pwa[^{]*\{\s*height:\s*100vh;\s*\}/s,
    'Legacy cached black-translucent icons apply height: 100vh to cure the 59pt chin gap without hitting WebKit Bug 316008 on clean installs',
  );
  assert.ok(css.includes('html.is-ios-standalone .topbar'), 'styles.css defines explicit iOS standalone topbar safe-area clearance');
});

test('v14 Archero 2 Overhaul: tier-free Parts, 5+5+5+3 (18) Gem Page, 4-col compact tile grids, tap-to-open detail modals & global font-size uplift', () => {
  // 1. Pure Rarity + Reinforce (tier-free!)
  assert.deepEqual(getGearBaseStats('helmet', 1, 'epic'), getGearBaseStats('helmet', 9, 'epic'), 'Gear base stats ignore legacy T-tiers');
  assert.deepEqual(getGearForgeCost(1, 'rare'), getGearForgeCost(12, 'rare'), 'Gear forge cost ignores legacy T-tiers');

  const prof = createProfile('zh');
  const sparePart = createGearItem(prof, { slot: 'bracer', tier: 7, rarity: 'legendary' });
  assert.equal(sparePart.tier, 1, 'createGearItem always normalizes tier to 1');

  // Legacy profile with T5 gear + 9-socket gem pages validates & migrates cleanly to tier:1 and 5+5+5+3 sockets!
  const legacyProf = createProfile('zh');
  legacyProf.gear.bag[0].tier = 5;
  legacyProf.gear.bag[0].baseAtk = 999;
  legacyProf.gems.pages[0].sockets.mark = Array(9).fill(null);
  legacyProf.gems.pages[0].sockets.seal = Array(9).fill(null);
  legacyProf.gems.pages[0].sockets.glyph = Array(9).fill(null);
  const valRes = validateProfile(legacyProf);
  assert.equal(valRes.ok, true, `Legacy T5 + 9-socket profile validates smoothly (${valRes.reason || ''})`);
  assert.equal(valRes.value.gear.bag[0].tier, 1, 'validateProfile normalizes legacy T5 part to tier 1');
  assert.equal(valRes.value.gear.bag[0].baseAtk, getGearBaseStats(legacyProf.gear.bag[0].slot, 1, legacyProf.gear.bag[0].rarity).baseAtk);
  assert.equal(valRes.value.gems.pages[0].sockets.mark.length, 5, 'Legacy 9-slot Mark array cleanly resized to 5');
  assert.equal(valRes.value.gems.pages[0].sockets.seal.length, 5, 'Legacy 9-slot Seal array cleanly resized to 5');
  assert.equal(valRes.value.gems.pages[0].sockets.glyph.length, 5, 'Legacy 9-slot Glyph array cleanly resized to 5');
  assert.equal(valRes.value.gems.pages[0].sockets.quint.length, 3, 'Quintessence stays 3');

  // 2. Archero 2 Compact UI + Modals + ZERO T1/T3/T4 labels
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const g1 = createGemItem(prof, { bucket: 'mark', rarity: 'epic', affixId: 'crit_rate' });
    const g2 = createGemItem(prof, { bucket: 'quint', rarity: 'legendary', affixId: 'gun_volley' });
    equipGem(prof, 'quint', 0, g2.id, 0);

    const api = {
      act: (action, payload = {}) => {
        if (action === 'equipGear') return equipGearItem(prof, payload.itemId);
        if (action === 'equipGem') return equipGem(prof, payload.bucket, payload.socketIdx, payload.gemId, payload.pageIndex);
        if (action === 'unequipGem') return unequipGem(prof, payload.bucket, payload.socketIdx, payload.pageIndex);
        return { ok: true };
      },
      t: (k, v) => translate('zh', k, v),
      getProfile: () => prof,
      getState: () => null,
      getUI: () => ({ screen: 'armory' }),
      getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
    };

    const armoryHost = doc.createElement('div');
    renderMetaPanel(armoryHost, 'armory', null, prof, api);
    assert.equal(/\bT[1-9]\d?\b/.test(armoryHost.textContent), false, 'Parts page must contain ZERO T1/T3/T4 tier labels');

    const bagGrid = findTestId(armoryHost, 'gear-bag-grid');
    assert.ok(bagGrid && bagGrid.classList.contains('m-tile-grid-4'), 'Parts bag uses compact Archero 2 4-column tile grid');

    // Part Detail Modal & Specs Modal start CLOSED (not taking up screen space!)
    assert.equal(findTestId(armoryHost, 'slot-workbench').classList.contains('is-modal-open'), false, 'Part detail modal stays hidden until tapped');
    assert.equal(findTestId(armoryHost, 'turret-assembly-bonuses').classList.contains('is-modal-open'), false, '6-Part specs modal stays hidden until tapped');

    // Tap equipped part slot -> opens Part Detail & Upgrade Modal
    findTestId(armoryHost, 'paperdoll-slot-helmet').click();
    assert.equal(findTestId(armoryHost, 'slot-workbench').classList.contains('is-modal-open'), true, 'Tapping part slot opens Part Detail Modal');

    // Tap 6-part specs button -> opens Specs Modal
    findTestId(armoryHost, 'btn-open-part-specs').click();
    assert.equal(findTestId(armoryHost, 'turret-assembly-bonuses').classList.contains('is-modal-open'), true, 'Tapping specs button opens 6-Part Specs Modal');

    // Tap spare part tile in 4-col bag -> opens Part Detail Modal with Equip action
    findTestId(armoryHost, `gear-item-${sparePart.id}`).click();
    assert.ok(findTestId(armoryHost, `btn-equip-gear-${sparePart.id}`), 'Tapping bag part opens modal with Equip button');

    // Gems Page: 3 + 5 + 5 + 5 = 18 sockets, Stats modal hidden until tapped, Gem Detail Modal opens on tap!
    const gemsHost = doc.createElement('div');
    renderMetaPanel(gemsHost, 'gems', null, prof, api);
    assert.ok(findTestId(gemsHost, 'gem-bag-grid').classList.contains('m-tile-grid-4'), 'Gem bag uses compact Archero 2 4-column tile grid');
    assert.equal(findTestId(gemsHost, 'gem-stats-modal').classList.contains('is-modal-open'), false, 'Gem stats & legend modal stays hidden until tapped');
    assert.equal(findTestId(gemsHost, 'gem-detail-modal'), null, 'Gem detail modal stays closed until a tile/socket is tapped');

    // Tap Stats & Legend button -> opens stats modal
    findTestId(gemsHost, 'btn-gem-stats-modal').click();
    assert.equal(findTestId(gemsHost, 'gem-stats-modal').classList.contains('is-modal-open'), true, 'Tapping Stats button opens Gem Stats & Legend Modal');

    // Tap filled Star Core socket -> opens Gem Detail Modal with Unequip button
    findTestId(gemsHost, 'gem-page-socket-quint-0').click();
    assert.ok(findTestId(gemsHost, 'gem-detail-modal'), 'Tapping filled socket opens Gem Detail Modal');
    assert.ok(findTestId(gemsHost, `btn-unequip-gem-${g2.id}`), 'Filled socket modal provides Unequip button');

    // Tap unequipped gem tile -> opens Gem Detail Modal with Socket button
    findTestId(gemsHost, `gem-item-${g1.id}`).click();
    assert.ok(findTestId(gemsHost, `btn-equip-gem-${g1.id}`), 'Bag gem modal provides Socket button');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  // 3. Global font-size legibility uplift verified in styles.css
  const css = fs.readFileSync(path.join(path.resolve(process.cwd()), 'src', 'styles.css'), 'utf8');
  const rootMatch = css.match(/:root\s*\{[^}]*font-size:\s*([\d.]+)px/s);
  assert.ok(rootMatch && parseFloat(rootMatch[1]) >= 15, `Root font-size must be raised >= 15px for readability (got ${rootMatch?.[1]}px)`);
});

