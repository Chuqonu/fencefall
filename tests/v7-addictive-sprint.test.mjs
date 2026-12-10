// Comprehensive end-to-end test suite for the v7 Addictive Overnight Sprint:
// Wave-1 Combat/Reactions/Overdrive/Bosses/Meta/Boot/Audio + Wave-2 UI contracts.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA,
  STEP,
} from '../src/shared.js';
import {
  BOSS_KINDS,
  ENEMIES,
} from '../src/data/enemies.js';
import {
  ROOKIE_MISSIONS,
  ROOKIE_MISSION_MAP,
  getCommanderExpNeeded,
} from '../src/data/meta-catalog.js';
import {
  DRAFT_CARD_MAP,
  isCardEligible,
} from '../src/data/skills.js';
import {
  advance,
  createProfile,
  createRun,
  exportRun,
  prepare,
  setManualAim,
  setSpeed,
  simulate,
  step,
  takeEvents,
  triggerOverdrive,
} from '../src/engine.js';
import {
  applyDraftCard,
  getGunStats,
} from '../src/systems/hero.js';
import {
  spawnEnemy,
  updateMovement,
} from '../src/systems/movement.js';
import {
  applyStatus,
  isStunned,
} from '../src/systems/status.js';
import {
  damageEnemy,
  killEnemy,
  updateCombat,
} from '../src/systems/combat.js';
import {
  updateSkills,
} from '../src/systems/skills.js';
import {
  autoEquipBest,
  claimMission,
  claimStarterPack,
  createGearItem,
  createGemItem,
  equipGem,
  getActionableBadges,
  getMissionStates,
  openSupplyCrate,
  reinforceGearSlot,
  settleRun,
  upgradeBastion,
  upgradeSkill,
} from '../src/systems/progression.js';
import {
  exportSave,
  importSave,
  loadProfile,
  loadRun,
  saveProfile,
  saveRun,
} from '../src/storage.js';
import {
  ACTIONS,
  createController,
} from '../src/boot.js';
import { createAudio } from '../src/audio.js';
import { renderBuildPanel } from '../src/ui/build-panel.js';
import { renderMetaPanel } from '../src/ui/meta-panel.js';
import { mountShell } from '../src/ui/shell.js';
import { t as translate } from '../src/i18n.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

function freshRun(overrides = {}) {
  return prepare(createRun({
    seed: 701,
    difficulty: 'normal',
    stage: 1,
    runId: 'v7-run',
    ...overrides,
  }));
}

function installAudioMock() {
  const voices = [];
  const contexts = [];

  class AudioParam {
    constructor(value = 0) {
      this.value = value;
      this.automation = [];
    }
    setValueAtTime(value, time) {
      this.automation.push(['set', value, time]);
      this.value = value;
    }
    linearRampToValueAtTime(value, time) {
      this.automation.push(['linear', value, time]);
      this.value = value;
    }
    exponentialRampToValueAtTime(value, time) {
      this.automation.push(['exp', value, time]);
      this.value = value;
    }
    cancelScheduledValues() {}
  }

  class AudioNode {
    connect() { return this; }
    disconnect() {}
  }

  class GainNode extends AudioNode {
    constructor() {
      super();
      this.gain = new AudioParam(1);
    }
  }

  class DelayNode extends AudioNode {
    constructor() {
      super();
      this.delayTime = new AudioParam(0);
    }
  }

  class OscillatorNode extends AudioNode {
    constructor() {
      super();
      this.frequency = new AudioParam(440);
      this.type = 'sine';
      this.onended = null;
    }
    start(when = 0) {
      const sets = this.frequency.automation.filter((s) => s[0] === 'set').map((s) => s[1]);
      voices.push({
        kind: 'osc',
        type: this.type,
        when,
        freq: sets.length ? sets[0] : this.frequency.value,
      });
    }
    stop() {}
  }

  class BufferSourceNode extends AudioNode {
    constructor() {
      super();
      this.buffer = null;
      this.loop = false;
      this.onended = null;
    }
    start(when = 0) {
      const length = (this.buffer && this.buffer.length) || 0;
      voices.push({
        kind: this.loop || length > 1 ? 'noise' : 'silence',
        when,
        length,
      });
    }
    stop() {}
  }

  class BiquadFilterNode extends AudioNode {
    constructor() {
      super();
      this.type = 'lowpass';
      this.frequency = new AudioParam(350);
      this.Q = new AudioParam(1);
    }
  }

  class DynamicsCompressorNode extends AudioNode {
    constructor() {
      super();
      this.threshold = new AudioParam(-24);
      this.knee = new AudioParam(30);
      this.ratio = new AudioParam(12);
      this.attack = new AudioParam(0.003);
      this.release = new AudioParam(0.25);
    }
  }

  class AudioBuffer {
    constructor(channels, length, sampleRate) {
      this.numberOfChannels = channels;
      this.length = length;
      this.sampleRate = sampleRate;
      this.channels = [new Float32Array(Math.max(0, length | 0))];
    }
    getChannelData(index) {
      return this.channels[index];
    }
  }

  class AudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.currentTime = 1;
      this.state = 'running';
      this.destination = new AudioNode();
      contexts.push(this);
    }
    createGain() { return new GainNode(); }
    createDelay() { return new DelayNode(); }
    createOscillator() { return new OscillatorNode(); }
    createBufferSource() { return new BufferSourceNode(); }
    createBiquadFilter() { return new BiquadFilterNode(); }
    createDynamicsCompressor() { return new DynamicsCompressorNode(); }
    createBuffer(channels, length, sampleRate) { return new AudioBuffer(channels, length, sampleRate); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
  }

  const prev = globalThis.AudioContext;
  const prevWebkit = globalThis.webkitAudioContext;
  globalThis.AudioContext = AudioContext;
  globalThis.webkitAudioContext = AudioContext;

  return {
    voices,
    contexts,
    restore() {
      if (prev === undefined) delete globalThis.AudioContext;
      else globalThis.AudioContext = prev;
      if (prevWebkit === undefined) delete globalThis.webkitAudioContext;
      else globalThis.webkitAudioContext = prevWebkit;
    },
  };
}

// ============================================================================
// 1. ELEMENTAL REACTIONS & DIRECT-DAMAGE ISOLATION
// ============================================================================

test('v7 reactions: Fire hitting Frozen triggers steam (+35%, AoE pulse, stats.reactions, reaction event)', () => {
  const state = freshRun({ runId: 'v7-steam' });
  const baseTarget = spawnEnemy(state, 'walker', { x: 80, y: 200, hp: 5000, exactStats: true });
  const frozenTarget = spawnEnemy(state, 'walker', { x: 200, y: 200, hp: 5000, exactStats: true });
  const neighbor = spawnEnemy(state, 'walker', { x: 230, y: 200, hp: 5000, exactStats: true });
  const farEnemy = spawnEnemy(state, 'walker', { x: 330, y: 200, hp: 5000, exactStats: true });

  const baseDealt = damageEnemy(state, baseTarget, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'fire',
    skillId: 'thermobaric',
    noCrit: true,
  });
  assert.ok(baseDealt > 0);
  takeEvents(state);

  assert.equal(applyStatus(state, frozenTarget, { type: 'freeze', duration: 2.0 }).ok, true);
  const steamDealt = damageEnemy(state, frozenTarget, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'fire',
    skillId: 'thermobaric',
    noCrit: true,
  });

  assert.ok(
    Math.abs(steamDealt / baseDealt - 1.35) < 0.01,
    `steam should deal +35% damage (got ${steamDealt} vs base ${baseDealt})`
  );
  assert.equal(state.stats.reactions, 1);

  const events = takeEvents(state);
  const reactionEv = events.find((e) => e.type === 'reaction');
  assert.ok(reactionEv, 'steam reaction event emitted');
  assert.equal(reactionEv.reaction, 'steam');
  assert.equal(reactionEv.skillId, 'thermobaric');

  const hitEv = events.find((e) => e.type === 'hit' && e.reaction === 'steam');
  assert.ok(hitEv, 'primary hit event carries reaction: steam');

  assert.ok(neighbor.hp < 5000, 'nearby enemy within radius 48 takes steam AoE pulse');
  assert.equal(farEnemy.hp, 5000, 'far enemy outside steam AoE pulse stays unharmed');
});

test('v7 reactions: Electric hitting Burning triggers catalyst (+30%, AoE splash, stun)', () => {
  const state = freshRun({ runId: 'v7-catalyst' });
  const baseTarget = spawnEnemy(state, 'walker', { x: 80, y: 220, hp: 5000, exactStats: true });
  const burningTarget = spawnEnemy(state, 'walker', { x: 200, y: 220, hp: 5000, exactStats: true });
  const neighbor = spawnEnemy(state, 'walker', { x: 245, y: 220, hp: 5000, exactStats: true });
  const farEnemy = spawnEnemy(state, 'walker', { x: 340, y: 220, hp: 5000, exactStats: true });

  const baseDealt = damageEnemy(state, baseTarget, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'electric',
    skillId: 'electro_pierce',
    noCrit: true,
  });
  takeEvents(state);

  assert.equal(applyStatus(state, burningTarget, { type: 'burn', dps: 10, duration: 3.0 }).ok, true);
  const catalystDealt = damageEnemy(state, burningTarget, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'electric',
    skillId: 'electro_pierce',
    noCrit: true,
  });

  assert.ok(
    Math.abs(catalystDealt / baseDealt - 1.30) < 0.01,
    `catalyst should deal +30% damage (got ${catalystDealt} vs base ${baseDealt})`
  );
  assert.equal(state.stats.reactions, 1);
  assert.equal(isStunned(burningTarget), true, 'catalyst stuns burning target for 0.35s');
  assert.ok(neighbor.hp < 5000, 'neighbor within radius 56 takes catalyst splash');
  assert.equal(farEnemy.hp, 5000, 'far enemy outside catalyst splash stays unharmed');

  const events = takeEvents(state);
  const reactionEv = events.find((e) => e.type === 'reaction' && e.reaction === 'catalyst');
  assert.ok(reactionEv, 'catalyst reaction event emitted');
});

test('v7 reactions: Armored Car and heavy/explosive physical hitting Frozen trigger shatter + cryo_shatter', () => {
  const state = freshRun({ runId: 'v7-shatter' });
  const baseTarget = spawnEnemy(state, 'walker', { x: 80, y: 240, hp: 5000, exactStats: true });
  const frozenCar = spawnEnemy(state, 'walker', { x: 180, y: 240, hp: 5000, exactStats: true });
  const frozenHeavy = spawnEnemy(state, 'walker', { x: 260, y: 240, hp: 5000, exactStats: true });

  const baseCar = damageEnemy(state, baseTarget, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'physical',
    skillId: 'armored_car',
    noCrit: true,
  });
  takeEvents(state);

  applyStatus(state, frozenCar, { type: 'freeze', duration: 2.0 });
  const shatterCar = damageEnemy(state, frozenCar, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'physical',
    skillId: 'armored_car',
    noCrit: true,
  });
  assert.ok(Math.abs(shatterCar / baseCar - 1.35) < 0.01, 'armored_car shatter deals +35%');
  const carEvents = takeEvents(state);
  assert.ok(carEvents.some((e) => e.type === 'reaction' && e.reaction === 'shatter'), 'shatter event emitted');
  assert.ok(carEvents.some((e) => e.type === 'cryo_shatter' && e.enemyId === frozenCar.id), 'cryo_shatter event emitted');

  applyStatus(state, frozenHeavy, { type: 'freeze', duration: 2.0 });
  const shatterHeavy = damageEnemy(state, frozenHeavy, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'physical',
    skillId: 'gun',
    tags: ['heavy'],
    noCrit: true,
  });
  assert.ok(shatterHeavy > 0);
  const heavyEvents = takeEvents(state);
  assert.ok(heavyEvents.some((e) => e.type === 'reaction' && e.reaction === 'shatter'), 'heavy tag triggers shatter');
  assert.ok(heavyEvents.some((e) => e.type === 'cryo_shatter' && e.enemyId === frozenHeavy.id), 'heavy tag emits cryo_shatter');
  assert.equal(state.stats.reactions, 2);
});

test('v7 reactions: raw damageEnemy without usePipeline stays 100% pure (zero reaction contamination)', () => {
  const state = freshRun({ runId: 'v7-raw-pure' });
  const frozen = spawnEnemy(state, 'walker', { x: 160, y: 200, hp: 5000, exactStats: true });
  const burning = spawnEnemy(state, 'walker', { x: 190, y: 200, hp: 5000, exactStats: true });
  const bystander = spawnEnemy(state, 'walker', { x: 175, y: 200, hp: 5000, exactStats: true });

  applyStatus(state, frozen, { type: 'freeze', duration: 2.0 });
  applyStatus(state, burning, { type: 'burn', dps: 10, duration: 2.0 });
  takeEvents(state);

  const dFire = damageEnemy(state, frozen, 100, { damageType: 'fire', noCrit: true });
  const dElec = damageEnemy(state, burning, 100, { damageType: 'electric', noCrit: true });
  const dCar = damageEnemy(state, frozen, 100, { damageType: 'physical', skillId: 'armored_car', tags: ['explosive'], noCrit: true });

  assert.equal(dFire, 100, 'raw fire hit on frozen deals exact 100 without steam bonus');
  assert.equal(dElec, 100, 'raw electric hit on burning deals exact 100 without catalyst bonus');
  assert.equal(dCar, 100, 'raw armored_car hit on frozen deals exact 100 without shatter bonus');
  assert.equal(bystander.hp, 5000, 'no reaction AoE splash on bystander');
  assert.equal(isStunned(burning), false, 'no catalyst stun on raw hit');
  assert.equal(state.stats.reactions, 0, 'stats.reactions stays 0');

  const events = takeEvents(state);
  assert.equal(events.some((e) => e.type === 'reaction' || e.type === 'cryo_shatter'), false);
  assert.equal(events.some((e) => e.type === 'hit' && e.reaction), false);
});

// ============================================================================
// 2. COMBO, PLAYER-ONLY OVERDRIVE & MANUAL-AIM WEAKSPOT
// ============================================================================

test('v7 combo & overdrive: kills increment combo, emit combo_milestone at 10, charge overdrive to 100 (overdrive_ready)', () => {
  const state = freshRun({ runId: 'v7-combo-od' });

  for (let i = 0; i < 10; i += 1) {
    const z = spawnEnemy(state, 'walker', { x: 140 + (i % 5) * 20, y: 180, hp: 10, exactStats: true });
    killEnemy(state, z, 'gun', { damageType: 'physical' });
  }

  assert.equal(state.combo.count, 10);
  assert.equal(state.combo.best, 10);
  assert.equal(state.stats.maxCombo, 10);
  assert.equal(state.overdrive.charge, 40, '10 regular kills * 4 charge = 40');

  const firstEvents = takeEvents(state);
  const milestone10 = firstEvents.find((e) => e.type === 'combo_milestone');
  assert.ok(milestone10, 'combo_milestone emitted at 10 kills');
  assert.equal(milestone10.combo, 10);
  assert.equal(firstEvents.some((e) => e.type === 'overdrive_ready'), false, 'not yet 100 charge');

  // Elite (+16) + Boss (+35) + 3 regulars (+12) -> capped at 100, triggers overdrive_ready once
  const elite = spawnEnemy(state, 'heavy', { x: 180, y: 180, hp: 10, isElite: true, exactStats: true });
  killEnemy(state, elite, 'gun');
  assert.equal(state.overdrive.charge, 56);

  const boss = spawnEnemy(state, 'boss_corpse_ball', { x: 180, y: 180, hp: 10, isBoss: true, exactStats: true });
  killEnemy(state, boss, 'gun');
  assert.equal(state.overdrive.charge, 91);

  for (let i = 0; i < 3; i += 1) {
    const z = spawnEnemy(state, 'walker', { x: 180, y: 180, hp: 10, exactStats: true });
    killEnemy(state, z, 'gun');
  }
  assert.equal(state.overdrive.charge, 100, 'overdrive charge caps at 100');

  const readyEvents = takeEvents(state);
  assert.equal(readyEvents.filter((e) => e.type === 'overdrive_ready').length, 1, 'overdrive_ready emitted exactly once');

  // Combo decays to 0 after 3.8s without kills while preserving combo.best & stats.maxCombo
  state.combo.timer = 0.05;
  updateCombat(state, 0.1);
  assert.equal(state.combo.count, 0);
  assert.equal(state.combo.best, 15);
  assert.equal(state.stats.maxCombo, 15);
});

test('v7 overdrive: headless simulate() NEVER auto-triggers Overdrive and preserves 1x/2x/3x determinism', () => {
  const simState = freshRun({ seed: 707, runId: 'v7-no-auto-od' });
  simState.overdrive.charge = 100;
  simulate(simState, 15);
  assert.equal(simState.overdrive.uses, 0, 'simulate() never auto-triggers Overdrive');
  assert.equal(simState.overdrive.activeTimer, 0);
  assert.equal(simState.overdrive.charge, 100, 'charge stays ready waiting for player input');

  // Determinism check: 1x vs 3x advance over identical simulated time yields identical state
  const run1x = freshRun({ seed: 909, runId: 'v7-det-1x' });
  const run3x = freshRun({ seed: 909, runId: 'v7-det-3x' });
  setSpeed(run1x, 1);
  setSpeed(run3x, 3);
  for (let i = 0; i < 180; i += 1) advance(run1x, 0.05); // 9s sim time
  for (let i = 0; i < 60; i += 1) advance(run3x, 0.05);  // 9s sim time

  assert.equal(run1x.tick, run3x.tick, '1x and 3x execute identical tick count');
  assert.equal(run1x.kills, run3x.kills);
  assert.equal(run1x.overdrive.charge, run3x.overdrive.charge);
  assert.equal(run1x.overdrive.uses, 0);
  assert.equal(run3x.overdrive.uses, 0);
  assert.equal(run1x.combo.best, run3x.combo.best);
});

test('v7 overdrive: triggerOverdrive refills mag, knocks back near-fence ground enemies, hastes gun & skills, rejects invalid re-triggers', () => {
  const state = freshRun({ runId: 'v7-trigger-od' });

  // Reject when uncharged
  const notReady = triggerOverdrive(state);
  assert.equal(notReady.ok, false);
  assert.equal(notReady.reason, 'not_ready');

  // Set up depleted mag, active reload, and enemies at varying positions/layers
  state.overdrive.charge = 100;
  state.gun.mag = 3;
  state.gun.reloadTimer = 1.4;
  const nearGround = spawnEnemy(state, 'walker', { x: 160, y: ARENA.fenceY - 50, hp: 2000, exactStats: true });
  const farGround = spawnEnemy(state, 'walker', { x: 200, y: ARENA.fenceY - 220, hp: 2000, exactStats: true });
  const nearAir = spawnEnemy(state, 'wasp', { x: 240, y: ARENA.fenceY - 50, hp: 2000, exactStats: true });

  const nearGroundY0 = nearGround.y;
  const farGroundY0 = farGround.y;
  const nearAirY0 = nearAir.y;

  takeEvents(state);
  const res = triggerOverdrive(state);
  assert.equal(res.ok, true);
  assert.equal(res.duration, 5);
  assert.equal(res.uses, 1);

  assert.equal(state.overdrive.activeTimer, 5);
  assert.equal(state.overdrive.charge, 0);
  assert.equal(state.stats.overdriveUses, 1);
  assert.equal(state.gun.mag, state.gun.maxMag, 'magazine refilled to maxMag');
  assert.equal(state.gun.reloadTimer, 0, 'reload timer cleared');

  assert.equal(nearGround.y, nearGroundY0 - 42, 'near-fence ground enemy knocked back 42px');
  assert.equal(farGround.y, farGroundY0, 'far ground enemy untouched');
  assert.equal(nearAir.y, nearAirY0, 'air enemy untouched by ground shockwave');

  const events = takeEvents(state);
  assert.ok(events.some((e) => e.type === 'overdrive_start' && e.duration === 5), 'overdrive_start emitted');

  // Reject re-trigger while active
  const alreadyActive = triggerOverdrive(state);
  assert.equal(alreadyActive.ok, false);
  assert.equal(alreadyActive.reason, 'already_active');

  // Verify gun fire rate (+45% -> interval / 1.45) and skill cooldown haste (1.25x)
  const normalState = freshRun({ runId: 'v7-od-normal-cmp' });
  spawnEnemy(normalState, 'walker', { x: 180, y: 200, hp: 5000, exactStats: true });
  normalState.gun.fireTimer = 0;
  updateCombat(normalState, STEP);
  const normalFireInterval = normalState.gun.fireTimer;

  state.gun.fireTimer = 0;
  updateCombat(state, STEP);
  const odFireInterval = state.gun.fireTimer;
  assert.ok(odFireInterval < normalFireInterval, 'overdrive accelerates hero gun fire interval');
  assert.ok(
    Math.abs(normalFireInterval / odFireInterval - 1.45) < 0.05,
    `expected ~1.45x fire rate (normal=${normalFireInterval}, od=${odFireInterval})`
  );

  // Skill CD ticks 1.25x faster while overdrive activeTimer > 0
  state.learnedSkills = ['thermobaric'];
  state.skillCooldowns = { thermobaric: 4.0 };
  updateSkills(state, 1.0);
  assert.ok(
    Math.abs(state.skillCooldowns.thermobaric - 2.75) < 1e-6,
    `expected 4.0 - 1.25 = 2.75s remaining (got ${state.skillCooldowns.thermobaric})`
  );
});

test('v7 manual aim: manualAim.active grants +15% crit chance on hero gun shots', () => {
  const autoState = freshRun({ runId: 'v7-aim-auto' });
  spawnEnemy(autoState, 'walker', { x: 180, y: 200, hp: 5000, exactStats: true });
  autoState.gun.fireTimer = 0;
  updateCombat(autoState, STEP);
  const autoProj = autoState.projectiles.find((p) => p.kind === 'gun_bullet');
  assert.ok(autoProj, 'auto-aim fires gun_bullet');

  const manualState = freshRun({ runId: 'v7-aim-manual' });
  spawnEnemy(manualState, 'walker', { x: 180, y: 200, hp: 5000, exactStats: true });
  setManualAim(manualState, true, 180, 200);
  manualState.gun.fireTimer = 0;
  updateCombat(manualState, STEP);
  const manualProj = manualState.projectiles.find((p) => p.kind === 'gun_bullet');
  assert.ok(manualProj, 'manual-aim fires gun_bullet');

  assert.ok(
    Math.abs((manualProj.critChanceAdd - autoProj.critChanceAdd) - 0.15) < 1e-9,
    `manualAim must add +0.15 critChanceAdd (auto=${autoProj.critChanceAdd}, manual=${manualProj.critChanceAdd})`
  );
});

// ============================================================================
// 3. 11-BOSS PHASE-2 ENRAGE, TELEGRAPHS & STAGE-1 SNAP
// ============================================================================

test('v7 bosses: all 11 bosses trigger Phase-2 Enrage exactly once at <=50% HP (corpse_ball 1.25x, others +18% speed & -20% CD)', () => {
  assert.equal(BOSS_KINDS.length, 11);

  for (const kind of BOSS_KINDS) {
    const state = freshRun({ stage: 5, runId: `v7-enrage-${kind}` });
    const boss = spawnEnemy(state, kind, { x: 180, y: 120, hp: 2000, exactStats: true });
    boss.hp = 1001; // > 50%
    updateMovement(state, STEP);
    assert.equal(boss.enraged, false, `${kind} stays calm above 50% HP`);
    assert.equal(state.events.some((e) => e.type === 'boss_enrage'), false);

    const baseSpeed = boss.speed;
    boss.hp = 1000; // <= 50%
    const yBefore = boss.y;
    updateMovement(state, STEP);

    assert.equal(boss.enraged, true, `${kind} enrages at 50% HP`);
    const expectedMult = kind === 'boss_corpse_ball' ? 1.25 : 1.18;
    const expectedDy = baseSpeed * expectedMult * STEP;
    assert.ok(
      Math.abs((boss.y - yBefore) - expectedDy) < 1e-5,
      `${kind} enraged speed mult should be ${expectedMult}x (got dy=${boss.y - yBefore} vs ${expectedDy})`
    );

    const enrageEvs = state.events.filter((e) => e.type === 'boss_enrage' && e.bossId === kind);
    const popupEvs = state.events.filter((e) => e.type === 'popup' && e.tag === 'enrage');
    assert.equal(enrageEvs.length, 1, `${kind} emits boss_enrage once`);
    assert.equal(popupEvs.length, 1, `${kind} emits popup: 'enrage' once`);

    // Second tick must NOT re-emit boss_enrage
    updateMovement(state, STEP);
    assert.equal(
      state.events.filter((e) => e.type === 'boss_enrage').length,
      1,
      `${kind} never emits boss_enrage twice`
    );

    // Non-corpse_ball enraged bosses also get -20% attack cooldown (0.8x baseInterval)
    if (kind !== 'boss_corpse_ball') {
      boss.attacking = true;
      boss.attackTimer = 0.01;
      updateCombat(state, STEP);
      const expectedCd = (boss.attackInterval || 1.2) * 0.8;
      assert.ok(
        Math.abs(boss.attackTimer - expectedCd) < 1e-5,
        `${kind} enraged attack CD should be 0.8x (${expectedCd}), got ${boss.attackTimer}`
      );
    }
  }
});

test('v7 telegraphs & boss_spawn: Storm Vanguard/Abyssal/Chaos Maker/Burrower emit telegraphs; Wave 20 emits boss_spawn', () => {
  // 1. Storm Vanguard charge telegraph
  const s1 = freshRun({ stage: 50, runId: 'v7-tel-storm' });
  const storm = spawnEnemy(s1, 'boss_storm_vanguard', { x: 180, y: 120, hp: 5000, exactStats: true });
  storm.gustTimer = 0.5;
  updateMovement(s1, STEP);
  assert.ok(storm.telegraphTimer > 0, 'boss_storm_vanguard sets telegraphTimer');
  assert.ok(
    takeEvents(s1).some((e) => e.type === 'telegraph' && e.kind === 'charge' && e.bossId === 'boss_storm_vanguard'),
    'boss_storm_vanguard emits charge telegraph'
  );

  // 2. Abyssal & Chaos Maker barrage telegraphs
  for (const kind of ['boss_abyssal', 'boss_chaos_maker']) {
    const sb = freshRun({ stage: 20, runId: `v7-tel-${kind}` });
    const boss = spawnEnemy(sb, kind, { x: 180, y: 300, hp: 5000, exactStats: true });
    boss.attacking = true;
    boss.attackTimer = 0.55;
    updateCombat(sb, STEP);
    assert.ok(boss.telegraphTimer > 0, `${kind} sets telegraphTimer`);
    assert.ok(
      takeEvents(sb).some((e) => e.type === 'telegraph' && e.kind === 'barrage' && e.bossId === kind),
      `${kind} emits barrage telegraph`
    );
  }

  // 3. Burrower surface telegraph
  const s3 = freshRun({ stage: 52, runId: 'v7-tel-burrower' });
  const surfaceY = ARENA.fenceY * ENEMIES.burrower.special.burrowUntilRatio;
  const bur = spawnEnemy(s3, 'burrower', { x: 180, y: surfaceY - 12, hp: 500, exactStats: true });
  assert.equal(bur.burrowed, true);
  updateMovement(s3, STEP);
  assert.ok(bur.telegraphTimer > 0, 'burrower sets telegraphTimer before surfacing');
  assert.ok(
    takeEvents(s3).some((e) => e.type === 'telegraph' && e.kind === 'surface'),
    'burrower emits surface telegraph'
  );

  // 4. Stage 5 Wave 20 emits boss_spawn when boss actually enters the arena
  const sBoss = freshRun({ stage: 5, runId: 'v7-wave20-boss-spawn' });
  // Fast-forward cleanly to Wave 20 start
  sBoss.director.nextWave = 19;
  sBoss.time = 300;
  sBoss.wave.current = 19;
  let bossSpawnEv = null;
  for (let i = 0; i < 600 && !bossSpawnEv; i += 1) {
    step(sBoss);
    const evs = takeEvents(sBoss);
    bossSpawnEv = evs.find((e) => e.type === 'boss_spawn') || null;
  }
  assert.ok(bossSpawnEv, 'Wave 20 emits boss_spawn when boss spawns');
  assert.equal(bossSpawnEv.bossId, 'boss_corpse_ball');
  assert.equal(sBoss.wave.bossSpawned, true);
});

test('v7 run-1 snap: 6 starter active-skill branch cards eligible at Meta Lv.1 while thermo_super_blast stays Lv.14; gun_burst spends 1 mag round per cycle', () => {
  const starterBranches = [
    ['thermo_burst', 'thermobaric'],
    ['dry_ice_burst', 'dry_ice'],
    ['elec_split', 'electro_pierce'],
    ['car_repeat', 'armored_car'],
    ['ray_widen', 'high_energy_ray'],
    ['fuel_repeat', 'fuel_bomb'],
  ];

  for (const [cardId, skillId] of starterBranches) {
    assert.equal(DRAFT_CARD_MAP[cardId].minMetaLevel, 1, `${cardId} has minMetaLevel === 1`);
    const mockState = {
      learnedSkills: [skillId],
      upgrades: {},
      metaStats: { skillLevels: { [skillId]: 1 } },
    };
    assert.equal(isCardEligible(cardId, mockState), true, `${cardId} is eligible at Meta Lv.1`);
  }

  // thermo_super_blast MUST stay locked at Meta Lv.14
  assert.equal(DRAFT_CARD_MAP.thermo_super_blast.minMetaLevel, 14);
  const superStateLv1 = {
    learnedSkills: ['thermobaric'],
    upgrades: { thermo_blast_dmg: 1, thermo_blast_rad: 1 },
    metaStats: { skillLevels: { thermobaric: 1 } },
  };
  assert.equal(isCardEligible('thermo_super_blast', superStateLv1), false, 'thermo_super_blast locked at Meta Lv.1');
  const superStateLv14 = {
    ...superStateLv1,
    metaStats: { skillLevels: { thermobaric: 14 } },
  };
  assert.equal(isCardEligible('thermo_super_blast', superStateLv14), true, 'thermo_super_blast eligible at Meta Lv.14');

  // gun_burst consumes ONLY 1 mag round per entire burst cycle (even with 3 burst rows!)
  const burstState = freshRun({ runId: 'v7-gun-burst-mag' });
  applyDraftCard(burstState, 'gun_burst');
  applyDraftCard(burstState, 'gun_burst');
  const gunStats = getGunStats(burstState);
  assert.equal(gunStats.burstCount, 3, '2 ranks of gun_burst -> 3 burst rows per cycle');

  spawnEnemy(burstState, 'walker', { x: 180, y: 120, hp: 50000, exactStats: true });
  const magStart = burstState.gun.mag;
  burstState.gun.fireTimer = 0;
  let shotsFired = 0;
  // Advance 0.25s (enough for initial shot + 2 queued burst rows at 0.085s intervals, before next fire cycle)
  for (let i = 0; i < 15; i += 1) {
    updateCombat(burstState, STEP);
    shotsFired += takeEvents(burstState).filter((e) => e.type === 'shot').length;
  }
  assert.equal(shotsFired, 3, 'all 3 burst rows fired');
  assert.equal(burstState.gun.mag, magStart - 1, 'entire 3-shot burst cycle consumed only 1 magazine round');
});

// ============================================================================
// 4. ROOKIE OPS BOUNTIES, ACTIONABLE BADGES, AUTO-EQUIP & SETTLEMENT FUNNEL
// ============================================================================

test('v7 rookie ops: getMissionStates tracks all 8 ROOKIE_MISSIONS, claimMission is idempotent and survives storage round-trip', () => {
  assert.equal(ROOKIE_MISSIONS.length, 8);
  const profile = createProfile('en');
  const initial = getMissionStates(profile);
  assert.equal(initial.length, 8);
  assert.equal(initial.every((m) => !m.claimed && !m.claimable), true);

  // Reject uncompleted and unknown missions
  assert.equal(claimMission(profile, 'op_starter').reason, 'missionNotCompleted');
  assert.equal(claimMission(profile, 'not_a_real_op').reason, 'unknownMission');

  // Complete op_starter via claimStarterPack
  assert.equal(claimStarterPack(profile).ok, true);
  const afterStarter = getMissionStates(profile);
  const opStarter = afterStarter.find((m) => m.id === 'op_starter');
  assert.equal(opStarter.completed, true);
  assert.equal(opStarter.claimable, true);

  const coinsBefore = profile.currencies.coins;
  const keysBefore = profile.currencies.keys;
  const claimRes = claimMission(profile, 'op_starter');
  assert.equal(claimRes.ok, true);
  assert.equal(profile.currencies.coins, coinsBefore + ROOKIE_MISSION_MAP.op_starter.rewards.coins);
  assert.equal(profile.currencies.keys, keysBefore + ROOKIE_MISSION_MAP.op_starter.rewards.keys);
  assert.equal(profile.claimedMissions.op_starter, true);

  // Idempotent: second claim fails without granting double rewards
  const repeat = claimMission(profile, 'op_starter');
  assert.equal(repeat.ok, false);
  assert.equal(repeat.reason, 'alreadyClaimed');
  assert.equal(profile.currencies.coins, coinsBefore + ROOKIE_MISSION_MAP.op_starter.rewards.coins);

  // Progress the remaining 7 missions and verify tracking
  profile.campaign.highestCleared = 5;
  profile.commander.level = 5;
  profile.currencies.coins += 10000;
  profile.currencies.blueprints += 500;
  profile.currencies.manuals += 500;
  profile.currencies.wallMats += 500;
  profile.currencies.keys += 5;

  assert.equal(reinforceGearSlot(profile, 'helmet').ok, true);
  assert.equal(reinforceGearSlot(profile, 'helmet').ok, true);
  assert.equal(openSupplyCrate(profile, 'ordinary', 1).ok, true);
  const g1 = createGemItem(profile, { slot: 'helmet', rarity: 'rare', affixId: 'crit_rate' });
  const g2 = createGemItem(profile, { slot: 'armor', rarity: 'rare', affixId: 'crit_rate' });
  assert.equal(equipGem(profile, 'helmet', 0, g1.id).ok, true);
  assert.equal(equipGem(profile, 'armor', 0, g2.id).ok, true);
  assert.equal(upgradeSkill(profile, 'gun').ok, true);
  assert.equal(upgradeBastion(profile).ok, true);

  const allDone = getMissionStates(profile);
  for (const m of allDone) {
    assert.equal(m.completed, true, `mission ${m.id} should now be completed`);
    if (m.id === 'op_starter') {
      assert.equal(m.claimed, true);
      assert.equal(m.claimable, false);
    } else {
      assert.equal(m.claimable, true, `mission ${m.id} should be claimable`);
    }
  }

  // Storage save/load + export/import round-trip preserves claimedMissions & hintDismissed
  profile.hintDismissed = true;
  const store = createMemoryStorage();
  assert.equal(saveProfile(profile, store).ok, true);
  const loaded = loadProfile(store);
  assert.equal(loaded.claimedMissions.op_starter, true);
  assert.equal(loaded.hintDismissed, true);

  const exported = exportSave(profile, null);
  const store2 = createMemoryStorage();
  const imported = importSave(exported, store2);
  assert.equal(imported.ok, true);
  assert.equal(imported.profile.claimedMissions.op_starter, true);
  assert.equal(imported.profile.hintDismissed, true);
});

test('v7 actionable badges: getActionableBadges reports accurate tab & Armory sub-tab counts', () => {
  const fresh = createProfile('en');
  const now = fresh.patrol.lastClaimMs;

  // Strip starter currencies to verify clean zero-actionable baseline (only unclaimed starter pack -> menu === 1)
  fresh.currencies.coins = 0;
  fresh.currencies.blueprints = 0;
  fresh.currencies.manuals = 0;
  fresh.currencies.wallMats = 0;
  fresh.currencies.diamonds = 0;
  fresh.currencies.keys = 0;
  fresh.currency = 0;

  const b0 = getActionableBadges(fresh, now);
  assert.equal(b0.menu, 1, 'unclaimed starter pack counts as 1 menu badge');
  assert.equal(b0.missions, 0);
  assert.equal(b0.armory, 0);
  assert.equal(b0.armoryGems, 0);
  assert.equal(b0.armoryGear, 0);
  assert.equal(b0.armorySlots, 0);
  assert.equal(b0.armoryCrates, 0);
  assert.equal(b0.skills, 0);
  assert.equal(b0.bastion, 0);
  assert.equal(b0.total, 1);

  // Claim starter pack:
  // - starterCount drops to 0, op_starter becomes claimable (+1 mission -> menu === 1)
  // - 2 free starter keys -> armoryCrates >= 2 (saved diamonds do NOT inflate armoryCrates)
  // - 500 coins + 10 blueprints + 15 manuals + 8 wallMats -> armorySlots (Workbench), skills, bastion become actionable; Gear Bag stays 0
  assert.equal(claimStarterPack(fresh).ok, true);
  const b1 = getActionableBadges(fresh, now);
  assert.equal(b1.missions, 1, 'op_starter is now claimable');
  assert.equal(b1.menu, 1);
  assert.ok(b1.armoryCrates >= 2, '2 starter keys count toward armoryCrates');
  assert.equal(b1.armoryGems, 0, 'starter helmet gem was auto-socketed');
  assert.ok(b1.armorySlots >= 1, 'starter blueprints + coins allow Workbench slot reinforcement');
  assert.equal(b1.armoryGear, 0, 'slot reinforcement belongs in armorySlots, not Gear Bag armoryGear');
  assert.equal(b1.armory, b1.armoryGems + b1.armoryGear + b1.armorySlots + b1.armoryCrates);
  assert.ok(b1.skills >= 1, 'starter manuals + coins allow skill upgrade');
  assert.equal(b1.bastion, 1, 'starter wallMats + coins allow bastion upgrade');
  assert.equal(b1.total, b1.menu + b1.armory + b1.skills + b1.bastion);

  // Adding an unequipped armor gem raises armoryGems to 1 and lights up slots.armor
  createGemItem(fresh, { slot: 'armor', rarity: 'rare', affixId: 'crit_rate' });
  const b2 = getActionableBadges(fresh, now);
  assert.equal(b2.armoryGems, 1, 'unequipped armor gem fills empty armor socket');
  assert.ok(b2.slots.armor >= 1, 'armor paper-doll slot shows actionable count');
  assert.equal(b2.armory, b2.armoryGems + b2.armoryGear + b2.armorySlots + b2.armoryCrates);
  assert.equal(b2.total, b2.menu + b2.armory + b2.skills + b2.bastion);
});

test('v7 autoEquipBest: equips superior gear, upgrades higher-rarity gems & fills empty sockets respecting anti-duplicate affix rules', () => {
  const profile = createProfile('en');

  // Fresh profile starts with starter gear & no gems -> already_optimal
  const opt0 = autoEquipBest(profile);
  assert.equal(opt0.ok, false);
  assert.equal(opt0.reason, 'already_optimal');

  // Add superior epic helmet gear and weaker common gear
  const epicHelmet = createGearItem(profile, { slot: 'helmet', tier: 2, rarity: 'epic' });
  createGearItem(profile, { slot: 'helmet', tier: 1, rarity: 'common' });

  // Socket a common crit_rate gem in helmet[0], then add:
  // - a legendary crit_rate gem (should upgrade socket 0!)
  // - a rare crit_rate duplicate (must NOT also be socketed into helmet!)
  // - an epic gun_pierce gem (distinct affix -> should fill empty socket 1!)
  const commonCrit = createGemItem(profile, { slot: 'helmet', rarity: 'common', affixId: 'crit_rate' });
  assert.equal(equipGem(profile, 'helmet', 0, commonCrit.id).ok, true);
  const legCrit = createGemItem(profile, { slot: 'helmet', rarity: 'legendary', affixId: 'crit_rate' });
  const rareCritDup = createGemItem(profile, { slot: 'helmet', rarity: 'rare', affixId: 'crit_rate' });
  const epicPierce = createGemItem(profile, { slot: 'helmet', rarity: 'epic', affixId: 'gun_pierce' });

  const res = autoEquipBest(profile);
  assert.equal(res.ok, true);
  assert.equal(res.gearChanged, 1);
  assert.equal(res.gemsChanged, 2);
  assert.equal(profile.gear.equipped.helmet, epicHelmet.id, 'equipped superior epic helmet');

  const helmetSockets = profile.gems.sockets.helmet.filter(Boolean);
  assert.equal(helmetSockets.length, 2, 'only 2 distinct-affix gems socketed (duplicate rejected)');
  assert.equal(profile.gems.sockets.helmet[0], legCrit.id, 'upgraded common crit_rate to legendary');
  assert.equal(profile.gems.sockets.helmet[1], epicPierce.id, 'filled empty socket with distinct affix');
  assert.equal(helmetSockets.includes(rareCritDup.id), false, 'anti-duplicate affix rule respected');

  // Running again returns already_optimal
  const res2 = autoEquipBest(profile);
  assert.equal(res2.ok, false);
  assert.equal(res2.reason, 'already_optimal');
});

test('v7 settlement funnel: settleRun preserves newlyUnlockedSkills, nextMilestone, and combatStats across save/load round-trip', () => {
  const profile = createProfile('en');
  // Put Commander 1 XP shy of Lv.2 (which unlocks 'cyclone')
  profile.commander.level = 1;
  profile.commander.exp = Math.max(0, getCommanderExpNeeded(1) - 10);

  const run = freshRun({ stage: 1, runId: 'v7-settle-funnel' });
  run.phase = 'victory';
  run.time = 88.5;
  run.kills = 120;
  run.wave.current = 20;
  run.wave.cleared = 20;
  run.combo.best = 28;
  run.stats.maxCombo = 28;
  run.stats.reactions = 7;
  run.stats.overdriveUses = 2;
  run.overdrive.uses = 2;
  run.stats.crits = 44;
  run.stats.instakills = 3;

  const settlement = settleRun(profile, run);
  assert.equal(settlement.result, 'victory');
  assert.ok(Array.isArray(settlement.newlyUnlockedSkills));
  assert.ok(settlement.newlyUnlockedSkills.includes('cyclone'), 'Commander Lv.2 unlock preserved in settlement');
  assert.ok(settlement.nextMilestone?.starChest, 'nextMilestone.starChest populated');
  assert.equal(settlement.nextMilestone.starChest.chapter, 1);
  assert.equal(settlement.nextMilestone.starChest.stars, 3);
  assert.equal(settlement.nextMilestone.starChest.targetStars, 10);
  assert.ok(settlement.nextMilestone?.stageKey, 'nextMilestone.stageKey populated');
  assert.equal(settlement.nextMilestone.stageKey.stageNum, 1);
  assert.equal(settlement.nextMilestone.stageKey.targetStage, 5);
  assert.deepEqual(settlement.combatStats, {
    maxCombo: 28,
    reactions: 7,
    overdriveUses: 2,
    crits: 44,
    instakills: 3,
  });

  // Save & load round-trip preserves all Wave-1 run & settlement fields
  const store = createMemoryStorage();
  assert.equal(saveRun(exportRun(run), store).ok, true);
  const loadedRun = loadRun(store);
  assert.ok(loadedRun);
  assert.equal(loadedRun.overdrive.uses, 2);
  assert.equal(loadedRun.combo.best, 28);
  assert.equal(loadedRun.stats.reactions, 7);
  assert.equal(loadedRun.stats.maxCombo, 28);
  assert.deepEqual(loadedRun.settlement.newlyUnlockedSkills, settlement.newlyUnlockedSkills);
  assert.deepEqual(loadedRun.settlement.nextMilestone, settlement.nextMilestone);
  assert.deepEqual(loadedRun.settlement.combatStats, settlement.combatStats);
});

test('v7 boot actions: triggerOverdrive, claimMission, autoEquipBest, dismissHint exist in ACTIONS and handle empty {} safely', async () => {
  for (const name of ['triggerOverdrive', 'claimMission', 'autoEquipBest', 'dismissHint']) {
    assert.equal(ACTIONS.includes(name), true, `${name} must be listed in ACTIONS`);
  }

  const store = createMemoryStorage();
  const ctrl = await createController({ storage: store });

  // Safe empty {} handling — NEVER 'unknown-action'
  const rOd = ctrl.act('triggerOverdrive', {});
  assert.notEqual(rOd.reason, 'unknown-action');
  assert.equal(rOd.ok, false);
  assert.equal(rOd.reason, 'not_ready');

  const rMis = ctrl.act('claimMission', {});
  assert.notEqual(rMis.reason, 'unknown-action');
  assert.equal(rMis.ok, false);
  assert.equal(rMis.reason, 'unknownMission');

  const rAuto = ctrl.act('autoEquipBest', {});
  assert.notEqual(rAuto.reason, 'unknown-action');
  assert.equal(rAuto.ok, false);
  assert.equal(rAuto.reason, 'already_optimal');

  const rHint = ctrl.act('dismissHint', {});
  assert.notEqual(rHint.reason, 'unknown-action');
  assert.equal(rHint.ok, true);
  assert.equal(ctrl.getProfile().hintDismissed, true);

  // Claim starter pack -> claimMission + open crate -> autoEquipBest succeed through boot.js
  assert.equal(ctrl.act('claimStarterPack', {}).ok, true);
  assert.equal(ctrl.act('claimMission', { id: 'op_starter' }).ok, true);
  assert.equal(ctrl.act('openSupplyCrate', { tier: 'ordinary', count: 1 }).ok, true);
  // Ensure there is at least one unequipped distinct gem if crate rolled helmet crit_rate
  createGemItem(ctrl.getProfile(), { slot: 'boots', rarity: 'epic', affixId: 'crit_rate' });
  assert.equal(ctrl.act('autoEquipBest', {}).ok, true);

  // Start battle -> charge overdrive -> triggerOverdrive succeeds via boot.js
  assert.equal(ctrl.act('start', { seed: 42, stage: 1 }).ok, true);
  const run = ctrl.getState();
  run.overdrive.charge = 100;
  const rOdGo = ctrl.act('triggerOverdrive', {});
  assert.equal(rOdGo.ok, true);
  assert.equal(run.overdrive.activeTimer, 5);
});

// ============================================================================
// 5. WAVE-1 AUDIO CUES (ZERO SQUARE WAVES & MUTE SAFETY)
// ============================================================================

test('v7 audio: all Wave-1 hype events and direct helpers emit voices with zero square waves and stay silent when muted', async () => {
  const mock = installAudioMock();
  try {
    const audio = createAudio();
    assert.equal(await audio.unlock(), true);
    audio.setEnabled(true);

    const wave1Events = [
      { type: 'reload_start', duration: 1.5 },
      { type: 'reload_done', mag: 30 },
      { type: 'overdrive_ready', charge: 100 },
      { type: 'overdrive_start', duration: 5 },
      { type: 'combo_milestone', combo: 10 },
      { type: 'combo_milestone', combo: 50 },
      { type: 'evolution', cardId: 'thermo_super_blast', skillId: 'thermobaric' },
      { type: 'fire_tornado', x: 180, y: 200 },
      { type: 'reaction', reaction: 'steam' },
      { type: 'reaction', reaction: 'catalyst' },
      { type: 'reaction', reaction: 'shatter' },
      { type: 'telegraph', kind: 'charge' },
      { type: 'telegraph', kind: 'barrage' },
      { type: 'telegraph', kind: 'surface' },
      { type: 'crate_open', rarity: 'legendary' },
      { type: 'mission_claim', missionId: 'op_starter' },
      { type: 'equip', slot: 'helmet' },
    ];

    let tCursor = 2;
    for (const ev of wave1Events) {
      tCursor += 1;
      mock.contexts[0].currentTime = tCursor;
      mock.voices.length = 0;
      audio.playEvents([ev]);
      const realVoices = mock.voices.filter((v) => v.kind !== 'silence');
      assert.ok(realVoices.length > 0, `event ${ev.type}${ev.reaction ? ':' + ev.reaction : ''}${ev.kind ? ':' + ev.kind : ''} must emit audio voices`);
      assert.equal(
        realVoices.some((v) => v.kind === 'osc' && v.type === 'square'),
        false,
        `event ${ev.type} must emit zero square waves`
      );
    }

    // Direct helper exports also emit voices with zero square waves
    for (const [label, fn] of [
      ['playReloadStart', () => audio.playReloadStart()],
      ['playReloadDone', () => audio.playReloadDone()],
      ['playOverdriveReady', () => audio.playOverdriveReady()],
      ['playOverdriveStart', () => audio.playOverdriveStart()],
      ['playComboMilestone', () => audio.playComboMilestone(25)],
      ['playEvolution', () => audio.playEvolution()],
      ['playFireTornado', () => audio.playFireTornado()],
      ['playReaction', () => audio.playReaction('steam')],
      ['playTelegraph', () => audio.playTelegraph('charge')],
      ['playCrateOpen', () => audio.playCrateOpen('mythic')],
      ['playMissionClaim', () => audio.playMissionClaim()],
      ['playEquip', () => audio.playEquip()],
    ]) {
      tCursor += 1;
      mock.contexts[0].currentTime = tCursor;
      mock.voices.length = 0;
      fn();
      const realVoices = mock.voices.filter((v) => v.kind !== 'silence');
      assert.ok(realVoices.length > 0, `direct helper ${label} emits voices`);
      assert.equal(
        realVoices.some((v) => v.kind === 'osc' && v.type === 'square'),
        false,
        `direct helper ${label} emits zero square waves`
      );
    }

    // Mute safety: zero voices emitted when muted
    audio.setMuted(true);
    mock.voices.length = 0;
    mock.contexts[0].currentTime = tCursor + 2;
    audio.playEvents(wave1Events);
    audio.playOverdriveStart();
    audio.playCrateOpen('supreme');
    audio.playMissionClaim();
    audio.playEquip();
    assert.equal(mock.voices.filter((v) => v.kind !== 'silence').length, 0, 'muted audio emits zero voices');

    audio.destroy();
  } finally {
    mock.restore();
  }
});

// ============================================================================
// 6. WAVE-2 UI CONTRACTS (DOM-STUB END-TO-END TESTS)
// ============================================================================

function createDomStub() {
  function makeEl(tag, doc) {
    const classes = new Set();
    const listeners = new Map();
    const node = {
      nodeType: 1,
      tagName: String(tag || '').toUpperCase(),
      id: '',
      value: '',
      disabled: false,
      hidden: false,
      inert: false,
      offsetHeight: 0,
      width: 0,
      height: 0,
      attrs: {},
      dataset: {},
      children: [],
      parentNode: null,
      parent: null,
      ownerDocument: doc,
      style: {
        width: '',
        background: '',
        setProperty(name, val) { this[name] = String(val); },
        removeProperty(name) { delete this[name]; },
      },
      _text: '',
      get className() { return [...classes].join(' '); },
      set className(val) {
        classes.clear();
        for (const token of String(val || '').split(/\s+/).filter(Boolean)) classes.add(token);
      },
      classList: {
        add(...names) { for (const n of names) if (n) classes.add(n); },
        remove(...names) { for (const n of names) classes.delete(n); },
        contains(name) { return classes.has(name); },
        toggle(name, force) {
          const on = force === undefined ? !classes.has(name) : Boolean(force);
          if (on) classes.add(name);
          else classes.delete(name);
          return on;
        },
      },
      get textContent() {
        return this._text || this.children.map((c) => c.textContent || '').join('');
      },
      set textContent(v) {
        this._text = v == null ? '' : String(v);
      },
      setAttribute(name, value) {
        const str = String(value);
        this.attrs[name] = str;
        if (name === 'id') this.id = str;
        if (name === 'class') this.className = str;
        if (name.startsWith('data-')) {
          const prop = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
          this.dataset[prop] = str;
        }
      },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
      },
      removeAttribute(name) {
        delete this.attrs[name];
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
      emit(type, ev = {}) {
        const event = { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of listeners.get(type) || []) fn(event);
      },
      appendChild(child) {
        if (child.parentNode && child.parentNode !== node) {
          child.parentNode.children = child.parentNode.children.filter((c) => c !== child);
        }
        child.parentNode = node;
        child.parent = node;
        this.children.push(child);
        return child;
      },
      append(...items) {
        for (const item of items) {
          if (item == null || item === false) continue;
          if (typeof item === 'object' && (item.nodeType || item.tagName)) this.appendChild(item);
          else this.appendChild({ nodeType: 3, textContent: String(item), children: [] });
        }
      },
      replaceChildren(...items) {
        for (const c of this.children) { c.parentNode = null; c.parent = null; }
        this.children.length = 0;
        this._text = '';
        this.append(...items);
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== node);
        this.parentNode = null;
        this.parent = null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentNode || cur.parent;
        }
        return false;
      },
      closest(selector) {
        let cur = node;
        while (cur) {
          if (selector === '[data-ui]' && cur.getAttribute?.('data-ui')) return cur;
          if (selector.includes('button[data-action]') && cur.tagName === 'BUTTON' && cur.getAttribute?.('data-action')) return cur;
          if (selector.includes('button[data-intent]') && cur.tagName === 'BUTTON' && cur.getAttribute?.('data-intent')) return cur;
          if (selector === 'button[data-nav]' && cur.tagName === 'BUTTON' && cur.getAttribute?.('data-nav')) return cur;
          cur = cur.parentNode || cur.parent;
        }
        return null;
      },
      querySelector(sel) {
        const m = /^\[data-testid="([^"]+)"\]$/.exec(sel || '');
        if (m) return findByTestId(node, m[1]);
        const cls = /^\.([a-zA-Z0-9_-]+)$/.exec(sel || '');
        if (cls) return findAll(node, (n) => n.classList?.contains(cls[1]))[0] || null;
        return null;
      },
      querySelectorAll(sel) {
        const cls = /^\.([a-zA-Z0-9_-]+)$/.exec(sel || '');
        if (cls) return findAll(node, (n) => n.classList?.contains(cls[1]));
        return [];
      },
      getBoundingClientRect() {
        return { left: 0, top: 0, right: 360, bottom: 640, width: 360, height: 640 };
      },
      setPointerCapture() {},
      releasePointerCapture() {},
      focus() {},
      get lastChild() { return this.children.at(-1) || null; },
      get childNodes() { return this.children; },
    };
    return node;
  }

  const doc = {
    nodeType: 9,
    title: '',
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text), children: [] }; },
    getElementById() { return null; },
    addEventListener(type, fn) { doc.documentElement.addEventListener(type, fn); },
    removeEventListener(type, fn) { doc.documentElement.removeEventListener(type, fn); },
  };
  doc.documentElement = makeEl('html', doc);
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return doc;
}

function findAll(node, predicate, out = []) {
  if (!node) return out;
  if (predicate(node)) out.push(node);
  for (const child of node.children || []) {
    findAll(child, predicate, out);
  }
  return out;
}

function findByTestId(node, id) {
  return findAll(node, (n) => n.getAttribute?.('data-testid') === id)[0] || null;
}

test('v7 Wave-2 UI (build-panel): Draft cards render synergy/counter/warn tags, crisp Lv.1 copy; Elite 5x Roulette collapses duplicates; Gunner Sheet shows Build Path', () => {
  const doc = createDomStub();
  const host = doc.createElement('div');
  const profile = createProfile('en');
  const state = freshRun({ stage: 5, runId: 'v7-ui-draft' });
  state.phase = 'draft';
  state.level = 2;
  state.learnedSkills = ['fuel_bomb'];
  state.upgrades = { gun_dmg_amp: 0 };
  state.draft = {
    level: 2,
    options: [
      { id: 'gun_dmg_amp', cardId: 'gun_dmg_amp', skillId: 'gun', tier: 1, kind: 'upgrade' },
      { id: 'learn_thermobaric', cardId: 'learn_thermobaric', skillId: 'thermobaric', tier: 1, kind: 'learn' },
      { id: 'gun_split_2', cardId: 'gun_split_2', skillId: 'gun', tier: 2, kind: 'upgrade' },
    ],
  };

  renderBuildPanel(host, state, {
    t: (k, v) => translate('en', k, v),
    act: () => ({ ok: true }),
    getProfile: () => profile,
    getUI: () => ({ screen: 'battle' }),
  });

  // Draft title invariant preserved
  assert.equal(findByTestId(host, 'draft-title')?.textContent, translate('en', 'chooseOneOfThree'));

  // Card 0 (gun_dmg_amp): crisp Lv.1 (NOT Lv.0->1) + synergy unlock pill (Split Bullets)
  const card0 = findByTestId(host, 'draft-choice-0');
  assert.ok(card0);
  assert.equal(card0.textContent.includes('Lv.0→1'), false, 'must not show awkward Lv.0->1');
  assert.equal(card0.textContent.includes('Lv.1'), true, 'unranked upgrade displays clean Lv.1');
  const syn0 = findAll(card0, (n) => n.getAttribute?.('data-hint') === 'synergy');
  assert.ok(syn0.length >= 1, 'gun_dmg_amp shows synergy/unlock hint');

  // Card 1 (learn_thermobaric on Stage 5 where boss_corpse_ball is weak to Fire +50%): counter tag!
  const card1 = findByTestId(host, 'draft-choice-1');
  assert.ok(card1);
  const counter1 = findAll(card1, (n) => n.getAttribute?.('data-hint') === 'counter');
  assert.ok(counter1.length >= 1, 'fire skill on Stage 5 shows stage counter tag');
  assert.ok(counter1[0].textContent.includes('+50%'), 'stage counter highlights +50% weakness');

  // Card 2 (gun_split_2): exclusivity warning pill
  const card2 = findByTestId(host, 'draft-choice-2');
  assert.ok(card2);
  const warn2 = findAll(card2, (n) => n.getAttribute?.('data-hint') === 'warn');
  assert.ok(warn2.length >= 1, 'gun_split_2 displays elemental exclusivity warning pill');

  // Reroll button uses sleek secondary class without btn-emerald
  const rerollBtn = findByTestId(host, 'reroll-draft');
  assert.ok(rerollBtn);
  assert.equal(rerollBtn.classList.contains('ff-reroll-btn'), true);
  assert.equal(rerollBtn.classList.contains('btn-emerald'), false);

  // Elite 5x Roulette: collapses duplicate cards cleanly while preserving total count = 5
  state.phase = 'roulette';
  state.eliteRoulette = {
    wave: 10,
    rolls: 5,
    resolved: false,
    rewards: [
      { id: 'gun_dmg_amp', skillId: 'gun', tier: 1, kind: 'upgrade' },
      { id: 'gun_dmg_amp', skillId: 'gun', tier: 1, kind: 'upgrade' },
      { id: 'gun_volley', skillId: 'gun', tier: 1, kind: 'upgrade' },
      { id: 'gun_volley', skillId: 'gun', tier: 1, kind: 'upgrade' },
      { id: 'gun_volley', skillId: 'gun', tier: 1, kind: 'upgrade' },
    ],
  };

  renderBuildPanel(host, state, {
    t: (k, v) => translate('en', k, v),
    act: () => ({ ok: true }),
    getProfile: () => profile,
    getUI: () => ({ screen: 'battle' }),
  });

  const roulModal = findByTestId(host, 'elite-roulette-modal');
  assert.ok(roulModal);
  assert.equal(roulModal.classList.contains('is-jackpot-5'), true);
  const awards = findByTestId(host, 'roulette-awards');
  assert.equal(awards.getAttribute('data-total'), '5');
  assert.equal(awards.children.length, 2, '5 duplicate rewards collapse into 2 stacked entries');
  assert.equal(findByTestId(host, 'roulette-award-0-count')?.textContent, '×2');
  assert.equal(findByTestId(host, 'roulette-award-1-count')?.textContent, '×3');
  const claimBtn = findByTestId(host, 'btn-claim-roulette');
  assert.ok(claimBtn && claimBtn.textContent.includes('5'), 'Claim All button still reports total 5');

  // Gunner Sheet: strips Learn:/学习: prefixes & shows Build Path preview
  state.eliteRoulette = null;
  state.phase = 'playing';
  state.upgrades = { learn_thermobaric: 1, gun_dmg_amp: 1 };
  state.learnedSkills = ['thermobaric'];

  renderBuildPanel(host, state, {
    t: (k, v) => translate('en', k, v),
    act: () => ({ ok: true }),
    getProfile: () => profile,
    getUI: () => ({ screen: 'battle', selectedSlot: 2 }),
  });

  const buildPath = findByTestId(host, 'build-path-preview');
  assert.ok(buildPath, 'Gunner Sheet displays build-path-preview');
  const heroUpg = findByTestId(host, 'hero-upgrades');
  assert.ok(heroUpg);
  assert.equal(heroUpg.textContent.includes('Learn:'), false, 'Learn: prefix stripped from chips');
  assert.equal(heroUpg.textContent.includes('学习:'), false, '学习: prefix stripped from chips');
});

test('v7 Wave-2 UI (shell): Overdrive HUD button & KeyE hotkey, FTUE micro-coach, bottom-nav count badges, empty skill slot hint & desktop side-wing', () => {
  const prevDoc = globalThis.document;
  const doc = createDomStub();
  globalThis.document = doc;
  try {
    const root = doc.createElement('div');
    const profile = createProfile('en');
    const state = freshRun({ stage: 1, runId: 'v7-ui-shell' });
    const ui = { screen: 'menu', selectedSlot: -1 };
    const actions = [];

    const shellView = mountShell(root, {
      act(action, payload) {
        actions.push({ action, payload });
        if (action === 'dismissHint') profile.hintDismissed = true;
        return { ok: true };
      },
      getState: () => state,
      getProfile: () => profile,
      getUI: () => ui,
      t: (k, v) => translate(profile.settings.language, k, v),
    });

    // 1. Non-battle screen: bottom nav count pills reflect actionable badges
    shellView.render();
    const menuBadge = findByTestId(root, 'tab-badge-menu');
    assert.ok(menuBadge && menuBadge.hidden === false, 'menu badge visible for unclaimed starter pack');
    assert.equal(menuBadge.textContent, '1');
    const odBtn = findByTestId(root, 'btn-overdrive');
    const ftue = findByTestId(root, 'ftue-coach');
    const sideWing = findByTestId(root, 'desktop-side-wing');
    assert.equal(odBtn.hidden, true, 'overdrive button hidden on menu');
    assert.equal(ftue.hidden, true, 'ftue micro-coach hidden on menu');
    assert.equal(sideWing.hidden, true, 'desktop side-wing hidden on menu');

    // 2. Battle screen: charging Overdrive, FTUE micro-coach visible on Wave 1, Lv.2+ empty slot hint, side-wing live telemetry
    ui.screen = 'battle';
    state.wave.current = 1;
    state.overdrive.charge = 40;
    state.overdrive.activeTimer = 0;
    state.kills = 12;
    state.combo.count = 6;
    state.combo.best = 10;
    state.stats.reactions = 3;
    shellView.render();

    assert.equal(odBtn.hidden, false);
    assert.equal(odBtn.classList.contains('is-charging'), true);
    assert.equal(odBtn.disabled, true, 'overdrive button disabled while charging');
    assert.equal(odBtn.textContent.includes('40%'), true);

    // In v9, the 2-line DOM FTUE bar stays intentionally hidden (superseded by in-canvas drag-hand tutorial & reticle +15% Crit badge)
    assert.equal(ftue.hidden, true, 'ftue micro-coach stays intentionally hidden in v9');
    assert.equal(ftue.inert, true, 'ftue micro-coach stays inert in v9');

    const emptySlot1 = findByTestId(root, 'hud-skill-slot-1');
    assert.ok(emptySlot1 && emptySlot1.textContent.includes('Draft a skill'), 'empty skill slot explains how a skill is equipped');

    assert.equal(sideWing.hidden, false, 'desktop side-wing mounted in battle');
    assert.equal(findByTestId(root, 'dsw-kills')?.textContent, '12');
    assert.equal(findByTestId(root, 'dsw-reactions')?.textContent, '3');

    // 3. Overdrive ready (100%): button enables, clicking & KeyE both call triggerOverdrive
    state.overdrive.charge = 100;
    shellView.render();
    assert.equal(odBtn.classList.contains('is-ready'), true);
    assert.equal(odBtn.disabled, false);

    const shellNode = root.children[0];
    shellNode.emit('click', { target: odBtn });
    assert.equal(actions.some((a) => a.action === 'triggerOverdrive'), true, 'clicking btn-overdrive calls triggerOverdrive');

    actions.length = 0;
    doc.documentElement.emit('keydown', { code: 'KeyE', target: doc.body });
    assert.equal(actions.some((a) => a.action === 'triggerOverdrive'), true, 'pressing KeyE calls triggerOverdrive');

    // 4. Overdrive active: switches to is-active with live countdown
    state.overdrive.charge = 0;
    state.overdrive.activeTimer = 4.2;
    shellView.render();
    assert.equal(odBtn.classList.contains('is-active'), true);
    assert.equal(odBtn.textContent.includes('4.2s'), true);

    // 5. Clicking dismiss button hides FTUE micro-coach via dismissHint
    const dismissBtn = findByTestId(root, 'btn-dismiss-hint');
    assert.ok(dismissBtn);
    actions.length = 0;
    shellNode.emit('click', { target: dismissBtn });
    assert.equal(actions.some((a) => a.action === 'dismissHint'), true);
    shellView.render();
    assert.equal(ftue.hidden, true, 'ftue micro-coach hides once hintDismissed is true');

    shellView.destroy();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('v7 Wave-2 UI (meta-panel): Lobby hierarchy & Rookie Ops, Armory all-slots gems + Auto-Equip + Standing Hero, Codex reset, Bastion no -0, Settlement funnel', () => {
  const doc = createDomStub();
  const host = doc.createElement('div');
  const profile = createProfile('en');
  let screen = 'menu';
  const actions = [];

  const api = {
    t: (k, v) => translate(profile.settings.language, k, v),
    act(action, payload) {
      actions.push({ action, payload });
      if (action === 'screen' && payload?.name) screen = payload.name;
      if (action === 'claimStarterPack') return claimStarterPack(profile);
      if (action === 'claimMission') return claimMission(profile, payload?.id);
      if (action === 'autoEquipBest') return autoEquipBest(profile);
      return { ok: true };
    },
    getProfile: () => profile,
    getState: () => null,
    getUI: () => ({ screen }),
    getAccount: () => ({ code: null, vip: false, recentCodes: [] }),
  };

  // 1. Lobby: Hero Stage -> Starter Pack -> Rookie Ops, with Guest Account collapsed BELOW
  renderMetaPanel(host, 'menu', null, profile, api);
  const stack = host.querySelector('.m-stack');
  assert.ok(stack, 'Lobby renders m-stack');
  const stagePanel = findByTestId(host, 'stage-intel-panel');
  const starterCard = findByTestId(host, 'starter-pack-card');
  const rookieOps = findByTestId(host, 'rookie-ops-card');
  const accountCard = findByTestId(host, 'account-card');

  assert.ok(stagePanel, 'Lobby renders stage-intel-panel');
  assert.ok(starterCard, 'Lobby renders starter-pack-card for new player');
  assert.ok(rookieOps, 'Lobby renders rookie-ops-card');
  assert.ok(accountCard, 'Lobby renders account-card');

  const idxStage = stack.children.indexOf(stagePanel);
  const idxStarter = stack.children.indexOf(starterCard);
  const idxOps = stack.children.indexOf(rookieOps);
  const idxAccount = stack.children.indexOf(accountCard);
  assert.ok(idxStage >= 0 && idxStarter > idxStage && idxOps > idxStarter && idxAccount > idxOps,
    `Lobby order must be Hero Stage (${idxStage}) < Starter (${idxStarter}) < Rookie Ops (${idxOps}) < Guest Login (${idxAccount})`
  );
  assert.equal(findByTestId(accountCard, 'account-drawer'), null, 'Guest login drawer is collapsed by default');
  assert.equal(
    findAll(accountCard, (n) => n.tagName === 'BUTTON' && n.classList.contains('btn-primary')).length,
    0,
    'Collapsed guest strip has no competing btn-primary Login CTA'
  );

  // Claiming starter pack makes op_starter claimable in Rookie Ops
  assert.equal(claimStarterPack(profile).ok, true);
  renderMetaPanel(host, 'menu', null, profile, api);
  assert.ok(findByTestId(host, 'btn-claim-mission-op_starter'), 'op_starter shows Claim CTA right after starter pack');

  // 2. Gatling Parts & Standalone Gems Page separation: Parts renders Gatling turret SVG + Auto-Equip + Crates badge (zero gems); Gems page defaults to gemBucketFilter === 'all'
  const critGem = createGemItem(profile, { bucket: 'mark', rarity: 'epic', affixId: 'crit_rate' });
  screen = 'armory';
  renderMetaPanel(host, 'armory', null, profile, api);

  assert.ok(findByTestId(host, 'btn-auto-equip'), 'Parts page renders 1-tap Auto-Equip Best button');
  assert.equal(findByTestId(host, `gem-item-${critGem.id}`), null, 'Parts page must NOT render gems');
  assert.ok(host.querySelector('.m-gatling-stage-svg'), 'Parts center stage renders rotary Gatling Turret SVG');
  assert.equal(findByTestId(host, 'armory-badge-gems'), null, 'Parts page has no Gems sub-tab');
  assert.ok(findByTestId(host, 'armory-badge-crates'), 'Parts Crates sub-tab displays actionable count pill');

  screen = 'gems';
  renderMetaPanel(host, 'gems', null, profile, api);
  assert.ok(findByTestId(host, 'gem-page-board'), 'Standalone Gems page renders S3/S4 LoL socket board');
  assert.ok(findByTestId(host, `gem-item-${critGem.id}`), 'Gems page defaults to showing all category buckets');

  // 3. Codex resets cleanly out of Settings tab when switching back to screen='codex'
  screen = 'settings';
  renderMetaPanel(host, 'settings', null, profile, api);
  const settingsTab = findByTestId(host, 'codex-tab-settings');
  assert.ok(settingsTab && settingsTab.classList.contains('is-active'), 'settings screen activates settings tab');

  screen = 'codex';
  renderMetaPanel(host, 'codex', null, profile, api);
  const zombiesTab = findByTestId(host, 'codex-tab-zombies');
  assert.ok(zombiesTab && zombiesTab.classList.contains('is-active'), 'switching back to codex resets cleanly out of settings to zombies');
  assert.ok(findByTestId(host, 'codex-enemy-grid'), 'codex renders enemy grid after resetting from settings');

  // 4. Bastion never renders '-0' (EN & ZH) and ZH upgrade CTA has zero mixed 'DR'
  for (const lang of ['en', 'zh']) {
    profile.settings.language = lang;
    profile.language = lang;
    screen = 'bastion';
    renderMetaPanel(host, 'bastion', null, profile, api);
    const flatDr = findByTestId(host, 'bastion-flat-dr');
    assert.ok(flatDr, `${lang} bastion-flat-dr rendered`);
    assert.equal(flatDr.textContent, '0', `${lang} bastion Lv.1 flat DR displays '0', never '-0'`);
    assert.equal(host.textContent.includes('-0'), false, `${lang} bastion never renders '-0'`);
    if (lang === 'zh') {
      const upBtn = findByTestId(host, 'btn-upgrade-bastion');
      assert.ok(upBtn && !upBtn.textContent.includes('DR'), 'ZH bastion upgrade CTA has zero mixed English DR');
    }
  }

  // 5. Settlement Power Funnel: New Skill Unlocked, Next Milestone, Combat Highlights, Victory quick armory CTA
  profile.settings.language = 'en';
  profile.language = 'en';
  profile.commander.level = 1;
  profile.commander.exp = Math.max(0, getCommanderExpNeeded(1) - 10);
  const winRun = freshRun({ stage: 1, runId: 'v7-ui-settle-win' });
  winRun.phase = 'victory';
  winRun.time = 60;
  winRun.kills = 95;
  winRun.wave.current = 20;
  winRun.wave.cleared = 20;
  winRun.skillDamage = { gun: 4200, thermobaric: 3600 };
  winRun.stats.damage = 7800;
  winRun.stats.maxCombo = 24;
  winRun.combo.best = 24;
  winRun.stats.reactions = 5;
  winRun.stats.overdriveUses = 1;
  winRun.overdrive.uses = 1;
  settleRun(profile, winRun);

  screen = 'results';
  renderMetaPanel(host, 'results', winRun, profile, { ...api, getState: () => winRun });

  assert.ok(findByTestId(host, 'settlement-new-skills'), 'Settlement renders NEW SKILL UNLOCKED banner');
  assert.ok(findByTestId(host, 'settlement-milestones'), 'Settlement renders Next Milestone progress strip');
  assert.ok(findByTestId(host, 'damage-breakdown'), 'Settlement renders damage breakdown with DPS');
  assert.ok(findByTestId(host, 'btn-next-stage')?.textContent === translate('en', 'nextStageBtn', { n: 2 }), 'Victory btn-next-stage exact copy preserved');
  assert.equal(findByTestId(host, 'btn-results-upgrade'), null, 'Victory preserves btn-results-upgrade === null invariant');
  assert.ok(findByTestId(host, 'btn-results-armory-quick'), 'Victory renders secondary quick upgrade CTA when upgrades available');
});
