import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun} from '../src/state.js';
import {exportRun, prepare, step as stepEngine} from '../src/engine.js';
import {RARITIES, SKILL_IDS, STEP} from '../src/shared.js';
import {STARTER_PACK} from '../src/data/meta-catalog.js';
import {applyDraftCard} from '../src/systems/hero.js';
import {
  autoSynthesizeAllGems,
  claimStarterPack,
  computeMetaStats,
  createGemItem,
  equipGem,
  unequipGem,
  washGem,
} from '../src/systems/progression.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';
import {updateSkills} from '../src/systems/skills.js';
import {applyStatus} from '../src/systems/status.js';
import {exportSave, importSave} from '../src/storage.js';
import {createEffects} from '../src/render/effects.js';
import {createAudio} from '../src/audio.js';
import {catalogIcon, hasCatalogIcon} from '../src/ui/icons.js';
import {renderMetaPanel} from '../src/ui/meta-panel.js';
import {renderBuildPanel} from '../src/ui/build-panel.js';
import {t as translate} from '../src/i18n.js';

function createEngineRun(options) {
  const state = createRun(options);
  prepare(state);
  return state;
}

function makeDoc() {
  function makeEl(tag) {
    return {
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
      ownerDocument: null,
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
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      },
      querySelector(sel) {
        const m = /^\[data-testid="([^"]+)"\]$/.exec(sel || '');
        if (m) return findTestId(this, m[1]);
        return null;
      },
      querySelectorAll() { return []; },
      contains() { return false; },
      focus() {},
      get lastChild() { return this.children[this.children.length - 1] || null; },
      get childNodes() { return this.children; },
    };
  }
  const doc = {
    nodeType: 9,
    createElement(tag) { const n = makeEl(tag); n.ownerDocument = doc; return n; },
    createElementNS(_ns, tag) { const n = makeEl(tag); n.ownerDocument = doc; return n; },
    createTextNode(text) { return {nodeType: 3, textContent: String(text)}; },
    getElementById() { return null; },
  };
  doc.documentElement = doc.createElement('html');
  doc.head = doc.createElement('head');
  doc.documentElement.appendChild(doc.head);
  return doc;
}

function findTestId(node, id) {
  if (node?.getAttribute?.('data-testid') === id) return node;
  for (const child of node?.children || []) {
    const found = findTestId(child, id);
    if (found) return found;
  }
  return null;
}

function makeCanvasCtx() {
  const ops = [];
  const grad = {addColorStop() {}};
  return {
    ops,
    fillStyle: '#000',
    strokeStyle: '#000',
    globalAlpha: 1,
    lineWidth: 1,
    font: '12px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    lineCap: 'round',
    lineJoin: 'round',
    shadowBlur: 0,
    shadowColor: 'transparent',
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc(x, y, r) { ops.push({op: 'arc', x, y, r}); },
    ellipse(x, y, rx, ry) { ops.push({op: 'ellipse', x, y, rx, ry}); },
    rect(x, y, w, h) { ops.push({op: 'rect', x, y, w, h}); },
    fill() { ops.push({op: 'fill', color: this.fillStyle}); },
    stroke() { ops.push({op: 'stroke', color: this.strokeStyle}); },
    fillRect(x, y, w, h) { ops.push({op: 'fillRect', x, y, w, h, color: this.fillStyle}); },
    strokeRect(x, y, w, h) { ops.push({op: 'strokeRect', x, y, w, h}); },
    fillText(text, x, y) { ops.push({op: 'fillText', text, x, y}); },
    strokeText(text, x, y) { ops.push({op: 'strokeText', text, x, y}); },
    measureText(text) { return {width: String(text || '').length * 7}; },
    setLineDash() {},
    createRadialGradient() { return grad; },
    createLinearGradient() { return grad; },
  };
}

test('Starter Supply Pack grants calibrated Day-1 resources, auto-sockets Rare Crit Helmet Gem, and refuses double claim', () => {
  const profile = createProfile('zh');
  const coinsStart = profile.currencies.coins;
  const first = claimStarterPack(profile);
  assert.equal(first.ok, true);
  assert.equal(profile.starterClaimed, true);
  assert.equal(profile.currencies.coins, coinsStart + STARTER_PACK.currencies.coins);
  assert.equal(profile.currency, profile.currencies.coins);
  assert.ok(profile.currencies.manuals >= STARTER_PACK.currencies.manuals);
  assert.ok(profile.currencies.blueprints >= STARTER_PACK.currencies.blueprints);
  assert.ok(profile.currencies.keys >= STARTER_PACK.currencies.keys);
  assert.ok(first.gem && first.gem.slot === 'helmet' && first.gem.affixId === 'crit_rate');
  assert.equal(profile.gems.sockets.helmet[0], first.gem.id);

  const second = claimStarterPack(profile);
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'alreadyClaimed');
  assert.equal(profile.currencies.coins, coinsStart + STARTER_PACK.currencies.coins);
});

test('30-Socket Core Gems support equip, anti-duplicate affix rules, unequip, 5-to-1 synth, and Epic+ wash', () => {
  const profile = createProfile('en');
  profile.currencies.washSolvent = 10;
  const baseline = computeMetaStats(profile);

  const gCrit = createGemItem(profile, {slot: 'helmet', rarity: 'epic', affixId: 'crit_rate'});
  const gCdr = createGemItem(profile, {slot: 'helmet', rarity: 'epic', affixId: 'skill_cdr'});
  const gDupCrit = createGemItem(profile, {slot: 'helmet', rarity: 'rare', affixId: 'crit_rate'});
  const gVolley = createGemItem(profile, {slot: 'armor', rarity: 'legendary', affixId: 'gun_volley'});
  const gImm = createGemItem(profile, {slot: 'boots', rarity: 'epic', affixId: 'wall_immunity'});

  assert.equal(equipGem(profile, 'helmet', 0, gCrit.id).ok, true);
  assert.equal(equipGem(profile, 'helmet', 1, gCdr.id).ok, true);
  assert.equal(equipGem(profile, 'helmet', 2, gDupCrit.id).reason, 'duplicateAffixInSlot');
  assert.equal(equipGem(profile, 'armor', 0, gVolley.id).ok, true);
  assert.equal(equipGem(profile, 'boots', 0, gImm.id).ok, true);

  const stats = computeMetaStats(profile);
  assert.ok(stats.critChance > baseline.critChance);
  assert.ok(stats.cdr > 0);
  assert.equal(stats.gunVolleyBonus, 1);
  assert.ok(stats.wallImmunityHits >= 3);

  assert.equal(unequipGem(profile, 'boots', 0).ok, true);
  assert.equal(computeMetaStats(profile).wallImmunityHits, 0);

  // 5-to-1 synthesis upgrades 5 Common gems into 1 Fine gem
  for (let i = 0; i < 5; i += 1) {
    createGemItem(profile, {slot: 'pants', rarity: 'common', affixId: 'flat_atk'});
  }
  const syn = autoSynthesizeAllGems(profile, {rng: () => 0.4});
  assert.equal(syn.ok, true);
  assert.equal(syn.created.length, 1);
  assert.equal(syn.created[0].rarity, 'fine');

  // Epic+ wash re-rolls affix cleanly
  const washed = washGem(profile, gImm.id, {rng: () => 0.4});
  assert.equal(washed.ok, true);
  assert.notEqual(washed.newAffixId, washed.oldAffixId);
});

test('Opening Extra Draft Gem, Volley Gem, and Wall Immunity Gem work in live battle', () => {
  const profile = createProfile('zh');
  const openGem = createGemItem(profile, {slot: 'helmet', rarity: 'mythic', affixId: 'opening_draft'});
  const immGem = createGemItem(profile, {slot: 'boots', rarity: 'epic', affixId: 'wall_immunity'});
  const volleyGem = createGemItem(profile, {slot: 'armor', rarity: 'legendary', affixId: 'gun_volley'});
  assert.equal(equipGem(profile, 'helmet', 0, openGem.id).ok, true);
  assert.equal(equipGem(profile, 'boots', 0, immGem.id).ok, true);
  assert.equal(equipGem(profile, 'armor', 0, volleyGem.id).ok, true);

  const state = createEngineRun({seed: 17, difficulty: 'normal', stage: 1, profile, runId: 'v6-gems-live'});
  assert.ok(state.fence.immunityHits >= 3);
  assert.ok(state.openingDraftPending >= 1);
  assert.equal(state.energy, undefined);
  assert.equal(state.rerollsLeft, 3);
  assert.equal(state.metaStats.gunVolleyBonus, 1, 'Armor Volley+1 gem active in run metaStats');

  // Advancing 0.4s triggers the free Opening Gem Drop Draft
  for (let i = 0; i < 30 && state.phase === 'playing'; i += 1) stepEngine(state);
  assert.equal(state.phase, 'draft');
  assert.equal(state.draft?.openingDrop, true);
  assert.equal(state.draft?.options?.length, 3);

  // Resume and verify Wall Immunity blocks a zombie bite & reflects counter damage
  state.phase = 'playing';
  state.draft = null;
  const hpBefore = state.fence.hp;
  const immBefore = state.fence.immunityHits;
  const biter = spawnEnemy(state, 'walker', {x: 180, y: 500, hp: 500, maxHp: 500, damage: 25, speed: 0});
  biter.attacking = true;
  biter.attackTimer = 0;
  state.events = [];
  updateCombat(state, STEP);
  assert.equal(state.fence.hp, hpBefore, 'Wall Immunity blocked wall damage');
  assert.equal(state.fence.immunityHits, immBefore - 1, 'immunityHits decremented by 1');
  assert.ok(state.events.some((e) => e.type === 'wall_hit' && e.blockedByImmunity === true), 'emitted blockedByImmunity wall_hit event');
  assert.ok(biter.hp < 500, 'Wall Immunity reflected counter damage onto attacker');
});

test('Elemental Fire, Debuff DMG, and Crit %HP Gems boost live combat damage cleanly', () => {
  const baseProfile = createProfile('en');
  const gemProfile = createProfile('en');
  const fireGem = createGemItem(gemProfile, {slot: 'bracer', rarity: 'legendary', affixId: 'elem_fire_dmg'});
  const debuffGem = createGemItem(gemProfile, {slot: 'pants', rarity: 'legendary', affixId: 'debuff_dmg'});
  const critHpGem = createGemItem(gemProfile, {slot: 'gloves', rarity: 'mythic', affixId: 'crit_max_hp'});
  assert.equal(fireGem.affixId, 'elem_fire_dmg');
  assert.equal(debuffGem.affixId, 'debuff_dmg');
  assert.equal(critHpGem.affixId, 'crit_max_hp');
  assert.equal(equipGem(gemProfile, 'bracer', 0, fireGem.id).ok, true);
  assert.equal(equipGem(gemProfile, 'pants', 0, debuffGem.id).ok, true);
  assert.equal(equipGem(gemProfile, 'gloves', 0, critHpGem.id).ok, true);

  const sBase = createEngineRun({seed: 31, difficulty: 'normal', stage: 1, profile: baseProfile, runId: 'gem-dmg-base'});
  const sGem = createEngineRun({seed: 31, difficulty: 'normal', stage: 1, profile: gemProfile, runId: 'gem-dmg-boost'});
  for (const s of [sBase, sGem]) {
    assert.equal(applyDraftCard(s, 'gun_fire_bullet').ok, true);
    const e = spawnEnemy(s, 'heavy', {x: 180, y: 320, hp: 5000, maxHp: 5000, speed: 0, damage: 0});
    applyStatus(s, e, {type: 'burn', dps: 1, duration: 5, skillId: 'fuel_bomb'});
    for (let i = 0; i < 60; i += 1) updateCombat(s, STEP);
  }
  const dmgBase = 5000 - sBase.enemies[0].hp;
  const dmgGem = 5000 - sGem.enemies[0].hp;
  assert.ok(dmgBase > 0, 'baseline dealt damage');
  assert.ok(dmgGem > dmgBase * 1.25, `Gem boosted damage (${dmgGem}) should clearly beat baseline (${dmgBase})`);
});

test('Core v6 Active Skills trigger automatically in combat and emit skill_cast events & hazards', () => {
  // Run two sets of 4 active skills (respecting the 4-active-skill cap) so all 6 starter skills fire
  for (const quartet of [
    ['learn_thermobaric', 'learn_dry_ice', 'learn_electro_pierce', 'learn_armored_car'],
    ['learn_high_energy_ray', 'learn_fuel_bomb', 'learn_ice_storm', 'learn_cyclone'],
  ]) {
    const profile = createProfile('en');
    profile.commander.level = 10;
    const state = createEngineRun({seed: 42, difficulty: 'normal', stage: 1, profile, runId: `skills-${quartet[0]}`});
    for (const id of quartet) {
      assert.equal(applyDraftCard(state, id).ok, true, id);
    }

    for (let i = 0; i < 8; i += 1) {
      spawnEnemy(state, 'heavy', {
        x: 110 + (i % 4) * 46,
        y: 220 + Math.floor(i / 4) * 38,
        hp: 40000,
        maxHp: 40000,
        speed: 0,
        damage: 0,
      });
    }

    const castSkills = new Set();
    let sawHazardsOrProj = false;
    for (let i = 0; i < 180; i += 1) {
      state.events = [];
      updateCombat(state, STEP);
      updateSkills(state, STEP);
      for (const ev of state.events) {
        if (ev.type === 'skill_cast') castSkills.add(ev.skillId);
      }
      if (state.hazards.length > 0 || state.projectiles.length > 0) sawHazardsOrProj = true;
    }

    for (const sid of state.learnedSkills) {
      assert.equal(castSkills.has(sid), true, `${sid} fired skill_cast`);
    }
    assert.equal(sawHazardsOrProj, true, 'skills spawned active projectiles or hazards');
  }
});

test('v4 gems, starterClaimed, skills, UI panels, VFX, and audio cues all integrate cleanly', () => {
  // 1. Save round-trip with Starter Pack + Socketed Wall Immunity Gem + Learned Skills
  const profile = createProfile('zh');
  claimStarterPack(profile);
  const immGem = createGemItem(profile, {slot: 'boots', rarity: 'epic', affixId: 'wall_immunity'});
  equipGem(profile, 'boots', 0, immGem.id);
  const run = createEngineRun({seed: 99, difficulty: 'normal', stage: 1, profile, runId: 'v6-save'});
  applyDraftCard(run, 'learn_thermobaric');
  applyDraftCard(run, 'learn_armored_car');

  const store = new Map();
  const storage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
  };
  const loaded = importSave(exportSave(profile, exportRun(run)), storage);
  assert.equal(loaded.ok, true, loaded.reason);
  assert.equal(loaded.profile.starterClaimed, true);
  assert.equal(loaded.profile.gems.sockets.boots[0], immGem.id);
  assert.equal(loaded.run.stageId, 'stage_1');
  assert.ok(loaded.run.fence.immunityHits >= 3);
  assert.deepEqual(loaded.run.learnedSkills, ['thermobaric', 'armored_car']);

  // 2. Icons for all 14 skills + 7 gem rarities are present and unique
  const doc = makeDoc();
  const paths = new Set();
  for (const id of [...SKILL_IDS, ...RARITIES.map((r) => `gem_${r}`)]) {
    assert.equal(hasCatalogIcon(id), true, `hasCatalogIcon(${id})`);
    const sig = catalogIcon(doc, id).getAttribute('data-paths');
    assert.ok(sig && !paths.has(sig), `unique icon signature for ${id}`);
    paths.add(sig);
  }

  // 3. Draft modal renders v6 cards cleanly
  const draftState = createRun({seed: 5, difficulty: 'normal', stage: 1, runId: 'v6-draft-ui'});
  draftState.phase = 'draft';
  draftState.draft = {
    level: 2,
    options: [
      {id: 'learn_thermobaric', cardId: 'learn_thermobaric', skillId: 'thermobaric', tier: 1, kind: 'learn'},
      {id: 'gun_volley', cardId: 'gun_volley', skillId: 'gun', tier: 1, kind: 'upgrade'},
      {id: 'learn_electro_pierce', cardId: 'learn_electro_pierce', skillId: 'electro_pierce', tier: 1, kind: 'learn'},
    ],
  };
  const draftHost = doc.createElement('div');
  renderBuildPanel(draftHost, draftState, {
    t: (k, v) => translate('zh', k, v),
    act: () => ({ok: true}),
    getProfile: () => createProfile('zh'),
    getUI: () => ({screen: 'battle'}),
  });
  assert.ok(findTestId(draftHost, 'draft-card-0'));
  assert.ok(findTestId(draftHost, 'draft-card-1'));
  assert.ok(findTestId(draftHost, 'draft-card-2'));

  // 4. Menu Starter Pack hides after claim & Armory shows 6-slot Paper Doll + 5 Gem Sockets
  const freshProf = createProfile('zh');
  const menuBox = doc.createElement('div');
  const armoryBox = doc.createElement('div');
  const api = {t: (k, v) => translate('zh', k, v), act: () => ({ok: true}), getProfile: () => freshProf, getUI: () => ({})};
  renderMetaPanel(menuBox, 'menu', null, freshProf, api);
  assert.ok(findTestId(menuBox, 'starter-pack-card'));
  assert.ok(findTestId(menuBox, 'btn-claim-starter'));

  renderMetaPanel(armoryBox, 'armory', null, freshProf, api);
  assert.ok(findTestId(armoryBox, 'paperdoll-grid'));
  assert.ok(findTestId(armoryBox, 'gatling-turret-stage'));
  assert.ok(findTestId(armoryBox, 'turret-assembly-bonuses'));
  assert.equal(findTestId(armoryBox, 'gem-sockets-helmet'), null);

  const gemsBox = doc.createElement('div');
  renderMetaPanel(gemsBox, 'gems', null, freshProf, api);
  assert.ok(findTestId(gemsBox, 'gem-page-board'));
  assert.ok(findTestId(gemsBox, 'gem-sockets-mark'));

  claimStarterPack(freshProf);
  renderMetaPanel(menuBox, 'menu', null, freshProf, api);
  assert.equal(findTestId(menuBox, 'starter-pack-card'), null, 'Starter pack hides once claimed');

  // 5. VFX + Audio consume canonical #13 events cleanly
  const fx = createEffects();
  const audio = createAudio({enabled: true});
  const events = [
    {type: 'skill_cast', skillId: 'thermobaric', x: 180, y: 500, tx: 180, ty: 240, time: 1.0},
    {type: 'skill_cast', skillId: 'electro_pierce', x: 180, y: 500, tx: 200, ty: 220, time: 1.1},
    {type: 'hit', x: 180, y: 240, amount: 48500, damageType: 'fire', isCrit: true, isWeak: true, skillId: 'thermobaric', time: 1.2},
    {type: 'popup', x: 180, y: 210, tag: 'instakill', time: 1.3},
    {type: 'wall_hit', x: 180, y: 512, amount: 0, blockedByImmunity: true, time: 1.4},
    {type: 'elite_drop', x: 160, y: 280, wave: 5, rolls: 3, time: 1.5},
    {type: 'boss_warning', bossId: 'boss_corpse_ball', wave: 20, time: 1.6},
  ];
  fx.ingest(events);
  audio.consumeEvents(events);
  const ctx = makeCanvasCtx();
  fx.update(0.05);
  fx.draw(ctx);
  assert.ok(ctx.ops.length > 0, 'v6 events render visual effects');
});
