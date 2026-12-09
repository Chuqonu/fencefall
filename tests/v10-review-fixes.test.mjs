import test from 'node:test';
import assert from 'node:assert/strict';

import worker, {_resetWorkerMemoryCaches} from '../cloud-worker/index.js';
import {createController, patchGunnerInspectorLive} from '../src/boot.js';
import {createProfile, createRun} from '../src/state.js';
import {addHazard, addProjectile, damageEnemy} from '../src/systems/combat.js';
import {applyPercentDot, applyStatus, isBurning, isFrozen, updateStatuses} from '../src/systems/status.js';
import {updateSkills} from '../src/systems/skills.js';
import {pullEnemyToward, spawnEnemy, teleportEnemyToSpawn, updateMovement} from '../src/systems/movement.js';
import {bossApproaching} from '../src/systems/waves.js';
import {claimEliteRoulette, rollEliteRoulette} from '../src/systems/drafts.js';
import {
  UNLIMITED_DIAMONDS,
  createGearItem,
  createGemItem,
  equipGearItem,
  equipGem,
  gemAutoScore,
  getGearItemScore,
  getMissionStates,
  openSupplyCrate,
  resolveGemWash,
  salvageAllLowerGear,
  washGem,
} from '../src/systems/progression.js';
import {getEnemyStatusValue} from '../src/render/enemies.js';
import {mountShell} from '../src/ui/shell.js';
import {renderBuildPanel} from '../src/ui/build-panel.js';
import {renderMetaPanel} from '../src/ui/meta-panel.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    keys: () => [...map.keys()],
  };
}

function createMockKV() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, value) {
      store.set(key, String(value));
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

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
    hidden: false,
    activeElement: null,
    createElement(tag) {
      return makeNode(tag);
    },
    createElementNS(_ns, tag) {
      return makeNode(tag);
    },
    createTextNode(text) {
      return {nodeType: 3, textContent: String(text), parent: null, parentNode: null};
    },
    querySelector(selector) {
      return walkFind(doc.body, (n) => matchesSelector(n, selector))[0] || null;
    },
    querySelectorAll(selector) {
      return walkFind(doc.body, (n) => matchesSelector(n, selector));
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
      get parentElement() { return node.parent; },
      get firstElementChild() {
        return node.children.find((c) => c && c.nodeType === 1) || null;
      },
      attributes: attrs,
      dataset: {},
      style: {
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
          if (c) c.parent = null;
        }
        node.children = [];
      },
      hidden: false,
      disabled: false,
      inert: false,
      width: 360,
      height: 640,
      getBoundingClientRect() {
        return {left: 0, top: 0, width: 360, height: 640};
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parent;
        }
        return false;
      },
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
      },
      querySelector(selector) {
        return walkFind(node, (n) => n !== node && matchesSelector(n, selector))[0] || null;
      },
      querySelectorAll(selector) {
        return walkFind(node, (n) => n !== node && matchesSelector(n, selector));
      },
      append(...items) {
        for (const item of items) {
          if (item == null || item === false) continue;
          const elem = typeof item === 'string' ? doc.createTextNode(item) : item;
          if (elem.parent && elem.parent !== node) {
            elem.parent.children = elem.parent.children.filter((c) => c !== elem);
          }
          elem.parent = node;
          node.children.push(elem);
        }
      },
      appendChild(item) { node.append(item); return item; },
      insertBefore(item, ref) {
        const idx = node.children.indexOf(ref);
        item.parent = node;
        if (idx === -1) node.children.push(item);
        else node.children.splice(idx, 0, item);
        return item;
      },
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
        const payload = {target: node, stopPropagation() {}, preventDefault() {}, ...event};
        for (const fn of [...(listeners.get(type) || [])]) fn(payload);
      },
      click() {
        node.emit('click', {target: node});
        let cur = node.parent;
        while (cur) {
          cur.emit('click', {target: node});
          cur = cur.parent;
        }
      },
      focus() { doc.activeElement = node; },
    };
    return node;
  }

  doc.documentElement = makeNode('html');
  doc.body = makeNode('body');
  doc.documentElement.append(doc.body);
  return doc;
}

test('v10 BUG-01/04: Cloudflare Worker blocks omitted-baseRev overwrite without force=true and serializes concurrent PUTs', async () => {
  _resetWorkerMemoryCaches();
  const env = {SYNC_KV: createMockKV(), ALLOWED_ORIGINS: '*'};

  const authRes = await worker.fetch(new Request('https://sync.example/api/auth', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10'},
    body: JSON.stringify({code: 'V10TEST', pin: '123456'}),
  }), env);
  assert.ok(authRes.status === 200 || authRes.status === 201);
  const {token} = await authRes.json();

  // Initial write succeeds when no save exists yet
  const put1 = await worker.fetch(new Request('https://sync.example/api/save/V10TEST', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({profile: {commanderLevel: 5}}),
  }), env);
  assert.equal(put1.status, 200);
  const body1 = await put1.json();
  assert.equal(body1.rev, 1);

  // Omitting baseRev on an existing save without force=true MUST return 409 Conflict (blocks rollback bypass!)
  const putBypass = await worker.fetch(new Request('https://sync.example/api/save/V10TEST', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({profile: {commanderLevel: 1}}),
  }), env);
  assert.equal(putBypass.status, 409);

  // Two concurrent PUTs with the same baseRev=1 serialize via per-key mutex so only one wins and the second gets 409
  const [rA, rB] = await Promise.all([
    worker.fetch(new Request('https://sync.example/api/save/V10TEST', {
      method: 'PUT',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
      body: JSON.stringify({baseRev: 1, profile: {commanderLevel: 6}}),
    }), env),
    worker.fetch(new Request('https://sync.example/api/save/V10TEST', {
      method: 'PUT',
      headers: {'Content-Type': 'application/json', Authorization: `Bearer ${token}`},
      body: JSON.stringify({baseRev: 1, profile: {commanderLevel: 7}}),
    }), env),
  ]);
  const statuses = [rA.status, rB.status].sort();
  assert.deepEqual(statuses, [200, 409]);
});

test('v10 BUG-02: high-ROF gun_bullet bursts past 320 projectile cap never evict enemy attacks or heavy skill warheads', () => {
  const run = createRun({seed: 101});
  const bossShot = addProjectile(run, {
    owner: 'enemy',
    kind: 'enemy_spit',
    x: 180,
    y: 120,
    vx: 0,
    vy: 140,
    radius: 6,
    damage: 45,
    life: 4,
  });
  const thermoWarhead = addProjectile(run, {
    owner: 'player',
    kind: 'thermobaric',
    skillId: 'thermobaric',
    x: 180,
    y: 480,
    vx: 0,
    vy: -260,
    radius: 10,
    damage: 300,
    life: 3,
  });

  for (let i = 0; i < 420; i += 1) {
    addProjectile(run, {
      owner: 'player',
      kind: 'gun_bullet',
      skillId: 'gun',
      x: 180,
      y: 520,
      vx: 0,
      vy: -520,
      radius: 3,
      damage: 25,
      life: 1.5,
    });
  }

  assert.equal(run.projectiles.length, 320);
  assert.ok(run.projectiles.some((p) => p.id === bossShot.id), 'enemy projectile must survive gun_bullet flood');
  assert.ok(run.projectiles.some((p) => p.id === thermoWarhead.id), 'thermobaric warhead must survive gun_bullet flood');
});

test('v10 BUG-03: high-ROF freeze/paralyze refreshes cannot lock a Boss indefinitely and trigger CC immunity window', () => {
  const run = createRun({seed: 202, stageId: 'stage_5'});
  const boss = spawnEnemy(run, 'boss_corpse_ball', {x: 180, y: 200});
  assert.equal(boss.isBoss, true);

  // Apply initial freeze, then simulate 20 ticks/sec of cryo bullet refreshes over 2.0 seconds
  assert.equal(applyStatus(run, boss, {type: 'freeze', duration: 2.0}).ok, true);
  assert.equal(isFrozen(boss), true);

  for (let step = 0; step < 40; step += 1) {
    applyStatus(run, boss, {type: 'freeze', duration: 2.0});
    updateStatuses(run, 0.05);
  }

  // Boss must break out after continuous CC cap (~1.25s) and hold active bossCcImmuneTimer
  assert.equal(isFrozen(boss), false);
  assert.ok((boss.bossCcImmuneTimer || 0) > 0, 'bossCcImmuneTimer must engage after continuous CC cap');
  assert.equal(applyStatus(run, boss, {type: 'paralyze', duration: 2.0}).ok, false, 'Boss must resist immediate CC chain during immunity');
});

test('v10 BUG-06: Guest/non-VIP save import strips tampered unlimitedDiamonds entitlement', async () => {
  const store = memoryStorage();
  const ctrl = await createController({storage: store});

  const expRes = ctrl.act('exportSave');
  assert.equal(expRes.ok, true);
  const rawExport = JSON.parse(expRes.text);
  rawExport.profile.unlimitedDiamonds = true;
  rawExport.profile.currencies.diamonds = UNLIMITED_DIAMONDS;

  const res = ctrl.act('importSave', {text: JSON.stringify(rawExport)});
  assert.equal(res.ok, true);

  const prof = ctrl.getProfile();
  assert.equal(prof.unlimitedDiamonds, false);
  assert.ok(prof.currencies.diamonds < UNLIMITED_DIAMONDS);
});

test('v10 BUG-07: Armored Car Lv.26 endShockwave deals real physical AoE damage and knockback to nearby ground enemies', () => {
  const run = createRun({seed: 303});
  const victim = spawnEnemy(run, 'walker', {x: 180, y: 40});
  const startHp = victim.hp;

  addHazard(run, {
    kind: 'armored_car',
    x: 180,
    y: -38,
    vy: -200,
    width: 48,
    coeff: 1.5,
    knockback: 40,
    endShockwave: true,
    timer: 0.05,
    maxTimer: 3.0,
    hitTimers: {},
  });

  updateSkills(run, 0.05);
  assert.ok(victim.hp < startHp, 'endShockwave must deal real physical damage');
});

test('v10 BUG-08 & 穿帮-05: non-fire %HP DoTs (wind/electric/energy) never set isBurning, Overload, or orange fire VFX', () => {
  const run = createRun({seed: 404});
  const target = spawnEnemy(run, 'heavy', {x: 180, y: 240});

  applyPercentDot(run, target, {
    sourceKey: 'cyclone_shred',
    pctPerSec: 0.015,
    duration: 4.0,
    damageType: 'wind',
    skillId: 'cyclone_cannon',
  });

  assert.equal(isBurning(target), false, 'Wind %HP bleed must not mark enemy as burning');
  assert.equal(getEnemyStatusValue(target, 'burn'), 0, 'Renderer must not draw orange fire flames for wind bleed');

  // Hitting a wind-bleeding enemy with electric damage must NOT trigger Fire+Electric Overload ('catalyst')
  run.events = [];
  damageEnemy(run, target, 50, {
    usePipeline: true,
    coeff: 1.0,
    damageType: 'electric',
    skillId: 'em_pierce',
  });
  assert.equal(run.events.some((ev) => ev.type === 'reaction' && ev.reaction === 'catalyst'), false);

  // Applying real fire burn turns both isBurning and renderer burn VFX on
  assert.equal(applyStatus(run, target, {type: 'burn', dps: 40, duration: 2.0}).ok, true);
  assert.equal(isBurning(target), true);
  assert.ok(getEnemyStatusValue(target, 'burn') > 0);
});

test('v10 BUG-09 & BUG-10 & 穿帮-12: strategic gemAutoScore, sub-affix gear salvage guard, and 2-step Gem Wash preview/resolve', () => {
  const profile = createProfile();
  profile.currencies.washSolvent = 30;

  assert.ok(
    gemAutoScore({rarity: 'legendary', affixId: 'crit_max_hp'}) > gemAutoScore({rarity: 'legendary', affixId: 'flat_atk'}),
    'T0 %HP gem must score higher than flat_atk of same rarity'
  );
  assert.ok(
    gemAutoScore({rarity: 'epic', affixId: 'gun_volley'}) > gemAutoScore({rarity: 'epic', affixId: 'kill_heal'}),
    'T0 volley gem must score higher than kill_heal of same rarity'
  );

  // Sub-affix gear scoring prevents salvaging same-tier gear with superior sub-affixes
  const weakEpic = createGearItem(profile, {slot: 'weapon', rarity: 'epic', tier: 2});
  weakEpic.subAffixes = [];
  const godRollEpic = createGearItem(profile, {slot: 'weapon', rarity: 'epic', tier: 2});
  godRollEpic.subAffixes = [
    {id: 'crit_rate', value: 0.05},
    {id: 'cdr', value: 0.05},
    {id: 'all_dmg', value: 0.08},
  ];
  assert.equal(equipGearItem(profile, weakEpic.id).ok, true);
  assert.ok(getGearItemScore(godRollEpic) > getGearItemScore(weakEpic));

  const salv = salvageAllLowerGear(profile);
  assert.equal(salv.ok, true);
  assert.ok(profile.gear.bag.some((g) => g.id === godRollEpic.id), 'same-tier gear with better sub-affixes must NOT be salvaged');

  // 2-step Gem Wash preview allows keeping original affix without overwriting it
  const washTarget = createGemItem(profile, {slot: 'gloves', rarity: 'legendary', affixId: 'crit_max_hp'});
  const origAffix = washTarget.affixId;
  const origVal = washTarget.value;

  const previewRes = washGem(profile, washTarget.id, {previewOnly: true});
  assert.equal(previewRes.ok, true);
  assert.equal(previewRes.preview, true);
  assert.equal(washTarget.affixId, origAffix, 'previewOnly must not overwrite original affix immediately');
  assert.ok(washTarget.pendingWash && typeof washTarget.pendingWash.affixId === 'string');

  // Rejecting candidate keeps original affix; accepting next preview applies candidate
  const keepRes = resolveGemWash(profile, washTarget.id, false);
  assert.equal(keepRes.ok, true);
  assert.equal(washTarget.affixId, origAffix);
  assert.equal(washTarget.value, origVal);
  assert.equal(washTarget.pendingWash, undefined);

  const preview2 = washGem(profile, washTarget.id, {previewOnly: true});
  const candAffix = preview2.newAffixId;
  const applyRes = resolveGemWash(profile, washTarget.id, true);
  assert.equal(applyRes.ok, true);
  assert.equal(washTarget.affixId, candAffix);
  assert.equal(washTarget.pendingWash, undefined);
});

test('v10 BUG-14/16/17/18: smooth vortex pull X, Endless Wave 21+ BGM release, Roulette pause restore, and strict op_open_crate counter', () => {
  // 1. Smooth pullEnemyToward without next-tick horizontal snap
  const run = createRun({seed: 505, stageId: 'stage_5'});
  const walker = spawnEnemy(run, 'walker', {x: 60, y: 260});
  walker.driftPhase = Math.PI / 2;
  walker.driftAmp = 22;
  pullEnemyToward(walker, 200, 260, 240, 0.25);
  const pulledX = walker.x;
  assert.ok(pulledX > 90, 'pullEnemyToward should displace enemy toward vortex center');
  updateMovement(run, 0.016);
  assert.ok(Math.abs(walker.x - pulledX) < 3.5, `enemy X must not snap back horizontally after vortex pull (got ${walker.x} vs ${pulledX})`);

  teleportEnemyToSpawn(run, walker);
  const tpX = walker.x;
  updateMovement(run, 0.016);
  assert.ok(Math.abs(walker.x - tpX) < 3.5, 'teleported enemy must not snap horizontally on next tick');

  // 2. Endless Wave 21+ releases bossApproaching once Boss is dead
  run.wave = {current: 22, total: 20};
  run.endless = true;
  run.director = {queue: [], done: false};
  run.enemies = [];
  assert.equal(bossApproaching(run), false, 'Endless wave without active/queued boss must not lock Boss BGM');

  // 3. Elite Roulette restores userPaused if player paused manually beforehand
  run.paused = true;
  run.userPaused = true;
  const rolled = rollEliteRoulette(run);
  assert.equal(rolled.ok, true);
  const claimed = claimEliteRoulette(run);
  assert.equal(claimed.ok, true);
  assert.equal(run.paused, true, 'claimEliteRoulette must respect explicit userPaused state');

  // 4. op_open_crate requires actual crate opening rather than starter/drop gems
  const profile = createProfile();
  createGemItem(profile, {slot: 'helmet', rarity: 'rare', affixId: 'crit_rate'});
  createGemItem(profile, {slot: 'armor', rarity: 'rare', affixId: 'gun_dmg'});
  const beforeCrate = getMissionStates(profile).find((m) => m.id === 'op_open_crate');
  assert.equal(beforeCrate.completed, false, 'owning 2 gems without opening a crate must not complete op_open_crate');

  profile.currencies.keys = 1;
  const opened = openSupplyCrate(profile, 'ordinary', 1);
  assert.equal(opened.ok, true);
  const afterCrate = getMissionStates(profile).find((m) => m.id === 'op_open_crate');
  assert.equal(afterCrate.completed, true);
});

test('v10 BUG-19 & 穿帮-02/03: Gem Bag ×N stacking, locked-socket protection, non-boss Stage W20 HUD marker, and live Gunner Inspector stats', async () => {
  // 1. Gem Bag collapses identical unequipped/unlocked duplicates into ×N stack and protects locked sockets
  const doc = createDomStub();
  const store = memoryStorage();
  const ctrl = await createController({storage: store});
  const prof = ctrl.getProfile();
  const g1 = createGemItem(prof, {bucket: 'mark', rarity: 'rare', affixId: 'flat_atk'});
  createGemItem(prof, {bucket: 'mark', rarity: 'rare', affixId: 'flat_atk'});
  createGemItem(prof, {bucket: 'mark', rarity: 'rare', affixId: 'flat_atk'});

  // Fill all 5 mark sockets on Page 1 with locked gems so equipping another refuses to overwrite locked gems
  const lockedIds = [];
  const lockAffixes = ['crit_rate', 'gun_dmg', 'crit_dmg', 'flat_atk', 'elite_boss_dmg'];
  for (let i = 0; i < 5; i += 1) {
    const lg = createGemItem(prof, {bucket: 'mark', rarity: 'epic', affixId: lockAffixes[i]});
    lg.locked = true;
    assert.equal(equipGem(prof, 'mark', i, lg.id).ok, true);
    lockedIds.push(lg.id);
  }

  const metaHost = doc.createElement('div');
  doc.body.append(metaHost);
  renderMetaPanel(metaHost, 'gems', null, prof, ctrl);

  const gemGrid = metaHost.querySelector('[data-testid="gem-bag-grid"]');
  assert.ok(gemGrid, 'gem-bag-grid should render on standalone Gems page');
  const stackBadge = gemGrid.querySelector(`[data-testid="gem-stack-${g1.id}"]`);
  assert.ok(stackBadge && stackBadge.textContent.includes('×3'), '3 identical unequipped gems must collapse into ×3 stack');

  // Tap gem tile -> opens Archero 2 Gem Detail Modal with Socket button
  const gemTile = gemGrid.querySelector(`[data-testid="gem-item-${g1.id}"]`);
  assert.ok(gemTile, 'stacked gem tile renders in 4-col grid');
  gemTile.click();
  const eqBtn = metaHost.querySelector(`[data-testid="btn-equip-gem-${g1.id}"]`);
  assert.ok(eqBtn, 'Socket button appears inside Archero 2 Gem Detail Modal');
  eqBtn.click();
  assert.deepEqual(prof.gems.pages[0].sockets.mark, lockedIds, 'clicking Socket when all 5 mark sockets are locked must NEVER overwrite a locked gem');

  // 2. Non-boss Stage 1 hides Wave 20 boss_skull while Boss Stage 5 shows it
  const docHud = createDomStub();
  ctrl.act('start', {expedition: 'stage_1'});
  const rootHud = docHud.createElement('div');
  docHud.body.append(rootHud);
  const shell = mountShell(rootHud, ctrl);
  const seg20 = docHud.querySelector('[data-wave="20"]');
  assert.ok(seg20);
  const skullWrapS1 = seg20.firstElementChild;
  assert.equal(skullWrapS1.hidden, true, 'Stage 1 (no Boss) must hide Wave 20 boss skull icon');

  ctrl.act('loginCode', {code: 'CHUQONU'});
  ctrl.act('vipUnlockStages');
  ctrl.act('start', {expedition: 'stage_5'});
  shell.render();
  assert.equal(skullWrapS1.hidden, false, 'Stage 5 (Boss stage) must display Wave 20 boss skull icon');
  shell.destroy();

  // 3. Gunner Inspector shows live drafted ATK & manual-aim +15% Crit Rate (supports both zh 万/亿 & en K/M/B compact numbers)
  const parseCompactNum = (raw) => {
    const s = String(raw || '').trim().replace(/,/g, '');
    if (s.endsWith('亿')) return parseFloat(s) * 1e8;
    if (s.endsWith('万')) return parseFloat(s) * 1e4;
    if (/k$/i.test(s)) return parseFloat(s) * 1e3;
    if (/m$/i.test(s)) return parseFloat(s) * 1e6;
    if (/b$/i.test(s)) return parseFloat(s) * 1e9;
    return Number(s);
  };
  const run = ctrl.getState();
  ctrl.act('selectSlot', {index: 2});
  const inspectorHost = docHud.createElement('div');
  docHud.body.append(inspectorHost);
  renderBuildPanel(inspectorHost, run, ctrl);
  const view = inspectorHost.__ffInspector;
  assert.ok(view, 'Gunner Inspector view cache must mount when slot 2 is selected');
  const baseDisplayedAtk = parseCompactNum(view.statAtk.textContent);

  run.upgrades.gun_dmg_amp = 3; // boosts in-run firearm multiplier well above baseAtk
  run.manualAim = {active: true, x: 180, y: 240};
  renderBuildPanel(inspectorHost, run, ctrl);
  const boostedDisplayedAtk = parseCompactNum(view.statAtk.textContent);
  assert.ok(boostedDisplayedAtk > baseDisplayedAtk, `Inspector ATK must reflect live drafted firearm multiplier (${boostedDisplayedAtk} vs ${baseDisplayedAtk})`);
  assert.ok(parseInt(view.statCritRate.textContent, 10) >= 20, 'Inspector Crit Rate must include +15% active manual-aim bonus');

  // Also verify live patchGunnerInspectorLive updates Crit Rate when manualAim turns off
  run.manualAim.active = false;
  patchGunnerInspectorLive(inspectorHost, run, ctrl);
  assert.ok(parseInt(view.statCritRate.textContent, 10) < 20, 'patchGunnerInspectorLive must update Crit Rate when manualAim ends');
});
