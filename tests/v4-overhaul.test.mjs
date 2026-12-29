import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {
  BASE_TYPES,
  CONTRACT_VERSION,
  MAX_ACTIVE_SKILLS,
  STEP,
  TARGET_MODES,
  TOTAL_STAGES,
} from '../src/shared.js';
import {createProfile, createRun} from '../src/state.js';
import {exportRun, integrationInfo, prepare} from '../src/engine.js';
import {TOWERS} from '../src/data/towers.js';
import {DRAFT_CARD_MAP} from '../src/data/skills.js';
import {applyDraftCard, getHeroStats} from '../src/systems/hero.js';
import {chooseDraft, generateDraft, rerollDraft, rollEliteRoulette, updateDrafts} from '../src/systems/drafts.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {updateCombat} from '../src/systems/combat.js';
import {claimStarterPack, createGemItem, equipGem, upgradeBastion} from '../src/systems/progression.js';
import {exportSave, importSave} from '../src/storage.js';
import {ACTIONS, createController} from '../src/boot.js';
import {renderBuildPanel} from '../src/ui/build-panel.js';
import {renderMetaPanel} from '../src/ui/meta-panel.js';
import {t} from '../src/i18n.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function makeDoc() {
  function makeEl(tag) {
    return {
      nodeType: 1,
      tagName: String(tag).toUpperCase(),
      className: '',
      _text: '',
      get textContent() { return this._text || this.children.map(c => c.textContent || '').join(''); },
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
      getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; },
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
        this.parentNode.children = this.parentNode.children.filter(c => c !== this);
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
      get lastChild() { return this.children.at(-1) || null; },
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

test('v6 removes all PvZ field modules, merge tower modules, harvest tower, and energy currency (Contract v4)', () => {
  assert.equal(CONTRACT_VERSION, 4);
  assert.equal(integrationInfo().contract, 4);
  assert.equal(TOTAL_STAGES, 300);
  assert.equal(existsSync('src/data/field-units.js'), false);
  assert.equal(existsSync('src/systems/field.js'), false);
  assert.equal(existsSync('src/data/recipes.js'), false);
  assert.equal(existsSync('src/systems/merges.js'), false);
  assert.deepEqual(BASE_TYPES, ['bolt', 'fire', 'frost', 'lightning', 'poison', 'support']);
  assert.equal(TOWERS.harvest, undefined);

  const state = createRun({seed: 101, difficulty: 'normal', stage: 1, runId: 'v6-clean-state'});
  assert.equal(state.energy, undefined);
  assert.equal(state.maxEnergy, undefined);
  assert.equal(state.fieldSlots, undefined);
  assert.equal(state.fieldCooldowns, undefined);
  assert.equal(state.pendingUnit, undefined);
  assert.equal(state.stats.merges, undefined);
  assert.equal(state.rerollsLeft, 3);
  assert.ok(Array.isArray(state.learnedSkills));
  assert.ok(state.gun && state.gun.maxMag === 30);

  for (const banned of ['place', 'cancelPlacement', 'mergePreview', 'mergeConfirm', 'mergeCancel', 'deployField', 'clearField']) {
    assert.equal(ACTIONS.includes(banned), false, `${banned} must not be in ACTIONS`);
  }
  for (const required of ['rerollDraft', 'claimEliteRoulette', 'manualAim', 'reinforceSlot', 'equipGem', 'autoSynthesizeGems', 'washGem', 'openSupplyCrate', 'upgradeSkill', 'upgradeBastion', 'claimChapterChest', 'claimStageKey', 'claimPatrol', 'quickSweep']) {
    assert.equal(ACTIONS.includes(required), true, `${required} must be in ACTIONS`);
  }
});

test('1-tap draft offers ONLY v6 Gun Mods & Active Skills (zero turrets), scales to maxRank, and enforces 4-skill cap', () => {
  const state = createRun({seed: 202, difficulty: 'normal', stage: 1, runId: 'v6-1tap-solo'});
  prepare(state);

  for (let i = 0; i < 20; i += 1) {
    const cards = generateDraft(state);
    assert.equal(cards.length, 3);
    assert.equal(cards.some(c => c.kind === 'tower'), false, 'zero turret cards offered');
    assert.ok(cards.every(c => Boolean(DRAFT_CARD_MAP[c.id])), 'every card is a canonical v6 draft card');
  }

  const dmgBefore = getHeroStats(state.slots[2].unit, state).damage;
  const maxRank = DRAFT_CARD_MAP.gun_dmg_amp.maxRank;
  for (let next = 1; next <= maxRank; next += 1) {
    state.phase = 'draft';
    state.draft = {
      level: next + 1,
      options: [
        {id: 'gun_dmg_amp', cardId: 'gun_dmg_amp', skillId: 'gun', tier: 1, kind: 'upgrade'},
        {id: 'learn_thermobaric', cardId: 'learn_thermobaric', skillId: 'thermobaric', tier: 1, kind: 'learn'},
        {id: 'gun_volley', cardId: 'gun_volley', skillId: 'gun', tier: 1, kind: 'upgrade'},
      ],
    };
    const res = chooseDraft(state, 0);
    assert.equal(res.ok, true);
    assert.equal(state.phase, 'playing');
    assert.equal(state.upgrades.gun_dmg_amp, next);
    assert.equal(state.slots.filter(s => s.unit).length, 1);
  }

  const dmgMax = getHeroStats(state.slots[2].unit, state).damage;
  assert.ok(dmgMax > dmgBefore * 2.0, `Max rank gun_dmg_amp (${dmgMax}) scales cleanly over Lv.0 (${dmgBefore})`);

  for (let i = 0; i < 15; i += 1) {
    const cards = generateDraft(state);
    assert.equal(cards.some(c => c.id === 'gun_dmg_amp'), false, 'maxed Gun Mod excluded from draft');
  }

  // Fill all 4 active slots and verify learn cards are excluded
  for (const id of ['learn_thermobaric', 'learn_dry_ice', 'learn_electro_pierce', 'learn_fuel_bomb']) {
    assert.equal(applyDraftCard(state, id).ok, true);
  }
  assert.equal(state.learnedSkills.length, MAX_ACTIVE_SKILLS);
  for (let i = 0; i < 15; i += 1) {
    const cards = generateDraft(state);
    assert.equal(cards.some(c => c.kind === 'learn'), false, '4-skill cap locks out learn cards');
  }
});

test('charge-based rerollDraft spends rerollsLeft cleanly and stops when depleted', () => {
  const profile = createProfile('zh');
  const state = createRun({seed: 303, difficulty: 'normal', stage: 1, profile, runId: 'v6-reroll'});
  prepare(state);
  assert.equal(state.rerollsLeft, 3, 'v6 starts with 3 reroll charges per run');

  state.xp = state.nextDraftXp;
  assert.equal(updateDrafts(state).ok, true);
  assert.equal(state.phase, 'draft');

  assert.equal(rerollDraft(state).ok, true);
  assert.equal(state.rerollsLeft, 2);
  assert.equal(rerollDraft(state).ok, true);
  assert.equal(state.rerollsLeft, 1);
  assert.equal(rerollDraft(state).ok, true);
  assert.equal(state.rerollsLeft, 0);
  const exhausted = rerollDraft(state);
  assert.equal(exhausted.ok, false, 'cannot reroll with 0 charges left');
  assert.equal(exhausted.reason, 'no_rerolls');
});

test('Bastion fortification and Wall Immunity gem fortify wall HP and counter melee attackers', () => {
  const profile = createProfile('en');
  profile.currencies.coins = 500000;
  profile.currency = 500000;
  profile.currencies.wallMats = 5000;

  const baseState = createRun({seed: 404, difficulty: 'normal', stage: 1, profile, runId: 'v6-wall-base'});
  prepare(baseState);
  const baseWallHp = baseState.fence.maxHp;

  // Upgrade Bastion to Lv.35 to unlock Electric Fence wall skill + higher Wall HP & DR
  while (profile.bastion.level < 35) {
    assert.equal(upgradeBastion(profile).ok, true);
  }
  const immGem = createGemItem(profile, {slot: 'boots', rarity: 'epic', affixId: 'wall_immunity'});
  assert.equal(equipGem(profile, 'boots', 0, immGem.id).ok, true);

  const state = createRun({seed: 404, difficulty: 'normal', stage: 1, profile, runId: 'v6-wall-fortified'});
  prepare(state);
  assert.ok(state.fence.maxHp > baseWallHp * 2, 'Bastion Lv.35 significantly boosted wallMaxHp');
  assert.ok(state.fence.immunityHits >= 3, 'Wall Immunity gem granted hit immunity');
  assert.ok(state.metaStats.wallSkills.includes('electric_fence'));

  // Melee attacker hitting wall triggers immunity block + 70% ATK counterattack
  const biter = spawnEnemy(state, 'walker', {x: 180, y: 500, hp: 1000, maxHp: 1000, damage: 20, speed: 0});
  biter.attacking = true;
  biter.attackTimer = 0;
  // Step melee attacks (accounting for 15% Emergency Shield chance at Bastion Lv.35) until immunity counter procs
  for (let i = 0; i < 10 && biter.hp === 1000; i += 1) {
    biter.attackTimer = 0;
    updateCombat(state, STEP);
  }
  assert.equal(state.fence.hp, state.fence.maxHp, 'Wall Immunity/Shield absorbed hits without HP loss');
  assert.ok(biter.hp < 1000, `Wall counter reflected damage (${biter.hp} < 1000)`);
});

test('Gunner stays anchored at center slot 2, setTargeting switches all 4 modes, and manualAim clamps coordinates', async () => {
  const api = await createController({storage: memoryStorage()});
  assert.equal(api.act('start', {seed: 505, difficulty: 'normal', stage: 1, runId: 'v6-fixed-target'}).ok, true);
  const state = api.getState();
  const hero = state.slots[2].unit;

  const dragged = api.act('dragDrop', {from: 2, to: 1});
  assert.equal(dragged.ok, false);
  assert.equal(dragged.reason, 'heroFixed');
  assert.equal(state.slots[2].unit, hero);
  assert.equal(state.slots[1].unit, null);

  for (const mode of TARGET_MODES) {
    assert.equal(api.act('setTargeting', {index: 2, mode}).ok, true);
    assert.equal(state.hero.targeting, mode);
    assert.equal(state.slots[2].unit.targeting, mode);
  }

  assert.equal(api.act('manualAim', {active: true, x: 999, y: -50}).ok, true);
  assert.equal(state.manualAim.active, true);
  assert.equal(state.manualAim.x, 360);
  assert.equal(state.manualAim.y, 0);
  assert.equal(api.act('manualAim', {active: false, x: 180, y: 200}).ok, true);
  assert.equal(state.manualAim.active, false);
});

test('mobile-first v6 UI renders 200-Stage Lobby, Armory, Skills, Bastion, Codex, Draft, Roulette, and Gunner Sheet', () => {
  const doc = makeDoc();
  const profile = createProfile('zh');
  const api = {
    t: (k, v) => t('zh', k, v),
    act: () => ({ok: true}),
    getProfile: () => profile,
    getUI: () => ({screen: 'battle', selectedSlot: 2}),
  };

  // 1. Lobby (200-Stage Paginated Chapter Selector — strictly 10 stage cells per chapter)
  const home = doc.createElement('div');
  renderMetaPanel(home, 'menu', null, profile, api);
  assert.ok(findTestId(home, 'starter-pack-card'), 'Starter Pack visible on Lobby');
  assert.equal(findTestId(home, 'stage-grid'), null, 'Do not mount preview data on the first frame');
  const openQuick = id => findTestId(home, 'btn-quick-' + id).listeners.click[0]();
  openQuick('stages');
  assert.ok(findTestId(home, 'chapter-bar'), 'Chapter switcher rendered');
  const stageGrid = findTestId(home, 'stage-grid');
  assert.ok(stageGrid && stageGrid.children.length === 10, 'strictly 10 stages rendered per chapter');
  openQuick('chests');
  assert.ok(findTestId(home, 'chapter-star-chests'), 'Chapter Star Chests rendered');
  assert.ok(findTestId(home, 'stage-intel-panel'), 'Pre-Stage Intel Panel rendered');
  openQuick('patrol');
  assert.ok(findTestId(home, 'patrol-card'), 'Patrol & Quick Sweep card rendered');
  assert.ok(findTestId(home, 'btn-start'), 'Primary Deploy CTA rendered');
  assert.equal(findTestId(home, 'difficulty-bar'), null, 'No redundant difficulty bar on Lobby');

  // 2. Gatling Parts (6-Slot Turret Assembly + Workbench + 2 Sub-Tabs: Parts Bag & Crates, zero gems)
  const armory = doc.createElement('div');
  renderMetaPanel(armory, 'armory', null, profile, api);
  assert.ok(findTestId(armory, 'paperdoll-grid'));
  assert.ok(findTestId(armory, 'slot-workbench'));
  assert.ok(findTestId(armory, 'turret-assembly-bonuses'));
  assert.equal(findTestId(armory, 'gem-sockets-helmet'), null);
  assert.equal(findTestId(armory, 'armory-tab-gems'), null);
  assert.ok(findTestId(armory, 'armory-tab-gear'));
  assert.ok(findTestId(armory, 'armory-tab-crates'));

  // 2b. Standalone S3/S4 LoL Gem Page (9 Marks / 9 Seals / 9 Glyphs / 3 Quints)
  const gemsEl = doc.createElement('div');
  renderMetaPanel(gemsEl, 'gems', null, profile, api);
  assert.ok(findTestId(gemsEl, 'gem-page-board'));
  assert.ok(findTestId(gemsEl, 'gem-sockets-mark'));
  assert.ok(findTestId(gemsEl, 'gem-sockets-seal'));
  assert.ok(findTestId(gemsEl, 'gem-sockets-glyph'));
  assert.ok(findTestId(gemsEl, 'gem-sockets-quint'));

  // 3. Skills Tab (14 Skills + Global Crit DMG banner)
  const skillsEl = doc.createElement('div');
  renderMetaPanel(skillsEl, 'skills', null, profile, api);
  assert.ok(findTestId(skillsEl, 'skills-crit-bonus'));
  assert.ok(findTestId(skillsEl, 'skill-card-gun'));
  assert.ok(findTestId(skillsEl, 'skill-card-thermobaric'));

  // 4. Bastion Tab (Lv.1-120 + 10 Wall Skills)
  const bastionEl = doc.createElement('div');
  renderMetaPanel(bastionEl, 'bastion', null, profile, api);
  assert.ok(findTestId(bastionEl, 'bastion-level'));
  assert.ok(findTestId(bastionEl, 'wall-skills-grid'));
  assert.equal(findTestId(bastionEl, 'wall-skills-grid').children.length, 10);

  // 5. Codex (Zombies / Bosses / Skills / Settings — zero Turrets or Recipes tabs)
  const codex = doc.createElement('div');
  renderMetaPanel(codex, 'codex', null, profile, api);
  assert.equal(findTestId(codex, 'codex-tab-towers'), null);
  assert.equal(findTestId(codex, 'codex-tab-recipes'), null);
  assert.ok(findTestId(codex, 'codex-tab-zombies'));
  assert.ok(findTestId(codex, 'codex-tab-bosses'));
  assert.ok(findTestId(codex, 'codex-tab-skills'));
  assert.ok(findTestId(codex, 'codex-tab-settings'));

  // 6. Draft Modal with 3 cards + Reroll button
  const run = createRun({seed: 606, difficulty: 'normal', stage: 1, profile, runId: 'v6-ui'});
  prepare(run);
  run.xp = run.nextDraftXp;
  updateDrafts(run);
  const draftHost = doc.createElement('div');
  renderBuildPanel(draftHost, run, api);
  assert.ok(findTestId(draftHost, 'build-draft'));
  assert.ok(findTestId(draftHost, 'draft-choice-0'));
  assert.ok(findTestId(draftHost, 'draft-choice-1'));
  assert.ok(findTestId(draftHost, 'draft-choice-2'));
  assert.ok(findTestId(draftHost, 'reroll-draft'));

  // 7. Gunner Inspector Sheet with 4-mode targeting buttons
  chooseDraft(run, 0);
  const sheetHost = doc.createElement('div');
  renderBuildPanel(sheetHost, run, api);
  assert.ok(findTestId(sheetHost, 'build-details'));
  for (const mode of TARGET_MODES) {
    assert.ok(findTestId(sheetHost, `target-mode-${mode}`), `targeting button ${mode}`);
  }

  // 8. Elite Supply Crate Roulette Modal
  rollEliteRoulette(run, {wave: 5, rolls: 3});
  const rouletteHost = doc.createElement('div');
  renderBuildPanel(rouletteHost, run, api);
  assert.ok(findTestId(rouletteHost, 'elite-roulette-modal'));
  assert.ok(findTestId(rouletteHost, 'btn-claim-roulette'));
});

test('Stage 5 and Stage 200 v4 saves round-trip completely with full meta and run state', () => {
  const store = memoryStorage();
  const profile = createProfile('zh');
  claimStarterPack(profile);
  profile.campaign.highestCleared = 199;
  profile.campaign.selectedStage = 200;

  for (const stage of [5, 200]) {
    const run = createRun({seed: 707 + stage, difficulty: 'normal', stage, profile, runId: `v6-stage-${stage}`});
    prepare(run);
    run.rerollsLeft = 1;
    assert.equal(applyDraftCard(run, 'learn_electro_pierce').ok, true);
    assert.equal(applyDraftCard(run, 'gun_volley').ok, true);

    const raw = exportSave(profile, exportRun(run));
    const res = importSave(raw, store);
    assert.equal(res.ok, true, `stage ${stage}: ${res.reason}`);
    assert.equal(res.profile.version, CONTRACT_VERSION);
    assert.equal(res.run.version, CONTRACT_VERSION);
    assert.equal(res.run.stageId, `stage_${stage}`);
    assert.equal(res.run.stageNumber, stage);
    assert.equal(res.run.rerollsLeft, 1);
    assert.deepEqual(res.run.learnedSkills, ['electro_pierce']);
    assert.equal(res.run.upgrades.gun_volley, 1);
  }
});
