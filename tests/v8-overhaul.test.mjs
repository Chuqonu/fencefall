// Comprehensive v8 Overhaul test suite covering:
// 1. Massive Horde Density & Late-Wave Swarm Escalation
// 2. Steeper Stage-to-Stage Difficulty Curve (S1..S200)
// 3. Unhit Rush-In -> Direct-Hit Micro-Stagger & Synthetic Unit-Test Compatibility
// 4. Distance Damage Falloff + Point-Blank Execution Bonus
// 5. Armory & Menu Actionable Badge Bugfixes
// 6. Compressed 3D Viewport, Hero Foreground Overlap & Bottom Wall HP Bar
// 7. WebGL2 Core Alignment, Graceful Fallback & 19 Bilingual i18n Keys
// 8. Settings `setRenderer` Persistence, Save Compatibility & Dual-Backend Telemetry
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ARENA,
  CONTRACT_VERSION,
  GEAR_SLOTS,
  STEP,
  TOTAL_STAGES,
} from '../src/shared.js';
import {
  getStagePhases,
  getStageSpec,
  recAtk,
  recPower,
  stageEnemyCount,
  walkerDmg,
  walkerHp,
} from '../src/data/expeditions.js';
import {
  createProfile,
  createRun,
  prepare,
  sanitizeRendererMode,
  setRenderer,
} from '../src/engine.js';
import {
  MAX_LIVING_ENEMIES,
  updateWaves,
} from '../src/systems/waves.js';
import {
  spawnEnemy,
  updateMovement,
} from '../src/systems/movement.js';
import {
  computeDistanceDamageMult,
  damageEnemy,
} from '../src/systems/combat.js';
import {
  autoEquipBest,
  createGearItem,
  getActionableBadges,
} from '../src/systems/progression.js';
import {
  exportSave,
  importSave,
  loadProfile,
  saveProfile,
} from '../src/storage.js';
import {
  ACTIONS,
  createController,
} from '../src/boot.js';
import {
  CAMERA_3D,
  projectPoint,
  unprojectScreen,
} from '../src/render/camera3d.js';
import {
  HERO_ANCHOR_Y_OFFSET,
  heroMuzzleOffset,
} from '../src/render/defenders.js';
import {
  createRenderer,
} from '../src/render/renderer.js';
import {
  createWebGL2BattleRenderer,
} from '../src/render/gl/index.js';
import {
  buildBattleCamera3D,
  project3DToScreen,
  worldTo3D,
} from '../src/render/gl/math3d.js';
import {
  t as translate,
} from '../src/i18n.js';

function freshState({ stage = 1, seed = 808, runId = 'v8-test', profile = null } = {}) {
  const state = prepare(createRun({
    seed,
    difficulty: 'normal',
    stage,
    runId,
    profile: profile || createProfile('en'),
  }));
  state.gun.fireTimer = 999;
  state.events = [];
  return state;
}

function makeRichCanvasMock(width = ARENA.width, height = ARENA.height) {
  const fillRects = [];
  const fillTexts = [];
  const noopGrad = { addColorStop() {} };
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'medium',
    save() {},
    restore() {},
    setTransform() {},
    resetTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    transform() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    arc() {},
    arcTo() {},
    ellipse() {},
    rect() {},
    roundRect() {},
    clip() {},
    fill() {},
    stroke() {},
    clearRect() {},
    strokeRect() {},
    setLineDash() {},
    getLineDash() { return []; },
    drawImage() {},
    createLinearGradient() { return noopGrad; },
    createRadialGradient() { return noopGrad; },
    createConicGradient() { return noopGrad; },
    createPattern() { return {}; },
    measureText(text) { return { width: String(text || '').length * 5 }; },
    fillRect(x, y, w, h) {
      fillRects.push({ x, y, w, h, fillStyle: this.fillStyle });
    },
    fillText(text, x, y) {
      fillTexts.push({ text: String(text), x, y, fillStyle: this.fillStyle });
    },
    strokeText() {},
  };
  const canvas = {
    width,
    height,
    style: {},
    getContext(kind) {
      return kind === '2d' ? ctx : null;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width, height, right: width, bottom: height };
    },
  };
  return { canvas, ctx, fillRects, fillTexts };
}

function makeMinimalCanvasMock(width = ARENA.width, height = ARENA.height) {
  const fillRects = [];
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    rotate() {},
    scale() {},
    clearRect() {},
    strokeRect() {},
    fillText() {},
    strokeText() {},
    fillRect(x, y, w, h) {
      fillRects.push({ x, y, w, h, fillStyle: this.fillStyle });
    },
  };
  const canvas = {
    width,
    height,
    style: {},
    getContext(kind) {
      return kind === '2d' ? ctx : null;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width, height, right: width, bottom: height };
    },
  };
  return { canvas, ctx, fillRects };
}

// ============================================================================
// 1. MASSIVE HORDE DENSITY & LATE-WAVE SWARM ESCALATION
// ============================================================================

test('v8 horde density: stageEnemyCount scales >=200 (S1) to >=800 (S200) and W8-20 surge waves hold majority of enemies', () => {
  assert.ok(stageEnemyCount(1) >= 200, `expected S1 enemy count >= 200, got ${stageEnemyCount(1)}`);
  assert.ok(stageEnemyCount(200) >= 800, `expected S200 enemy count >= 800, got ${stageEnemyCount(200)}`);

  for (const stageNum of [1, 20, 100, 200]) {
    const phases = getStagePhases(stageNum);
    assert.equal(phases.length, 20, `stage ${stageNum} has 20 waves`);

    let earlyRegular = 0;
    let lateRegular = 0;
    for (const p of phases) {
      let regularCount = 0;
      for (const g of p.groups) {
        if (!g.isBoss && !g.isElite) regularCount += g.count;
      }
      if (p.wave <= 7) earlyRegular += regularCount;
      else lateRegular += regularCount;

      if (p.wave === 10 || p.wave === 15 || p.wave === 18) {
        assert.equal(p.isSurgeWave, true, `S${stageNum} W${p.wave} must be flagged isSurgeWave`);
      }
    }
    assert.ok(
      lateRegular > earlyRegular,
      `S${stageNum}: W8-20 (${lateRegular}) must contain strictly more enemies than W1-7 (${earlyRegular})`
    );
    const lateShare = lateRegular / (earlyRegular + lateRegular);
    assert.ok(
      lateShare >= 0.70,
      `S${stageNum}: W8-20 should hold overwhelming majority of horde, got ${(lateShare * 100).toFixed(1)}%`
    );
  }
});

test('v8 horde density: Waves 10/15/18 emit wave_surge and W8-20 enqueue tight multi-lane squad clusters', () => {
  const state = freshState({ stage: 1, seed: 801, runId: 'v8-surge-squads' });
  const phases = getStagePhases(1);

  // Keep 6 dummy living enemies so early wave pull-in never alters wave timestamps
  for (let i = 0; i < 6; i += 1) {
    spawnEnemy(state, 'walker', { x: 100 + i * 20, y: 200, hp: 1e6, exactStats: true });
  }

  const surgeWavesEmitted = [];
  let tightSquadSamples = 0;
  let squadXSpreadChecks = 0;

  for (const phase of phases) {
    state.events = [];
    state.director.queue = [];
    state.time = phase.from + 0.001;
    updateWaves(state, STEP);

    const surgeEvs = state.events.filter((e) => e.type === 'wave_surge');
    const hordeEvs = state.events.filter((e) => e.type === 'wave_horde');
    if (phase.wave === 10 || phase.wave === 15 || phase.wave === 18) {
      assert.equal(surgeEvs.length, 1, `Wave ${phase.wave} must emit wave_surge`);
      assert.equal(hordeEvs.length, 1, `Wave ${phase.wave} must emit wave_horde`);
      assert.equal(surgeEvs[0].wave, phase.wave);
      assert.ok(surgeEvs[0].count > 0, `Wave ${phase.wave} wave_surge includes enemy count`);
      surgeWavesEmitted.push(phase.wave);
    } else {
      assert.equal(surgeEvs.length, 0, `Non-surge Wave ${phase.wave} must not emit wave_surge`);
    }

    // Inspect queued squad clusters in W8-20
    if (phase.wave >= 8) {
      const regularQueued = state.director.queue.filter((q) => !q.isBoss && !q.isElite);
      if (regularQueued.length >= 6) {
        const withSpawnX = regularQueued.filter((q) => Number.isFinite(q.spawnX));
        assert.ok(withSpawnX.length >= 4, `W${phase.wave} regular queue items should have squad spawnX`);
        for (const q of withSpawnX) {
          assert.ok(q.spawnX >= ARENA.enemyMinX && q.spawnX <= ARENA.enemyMaxX);
        }
        // Verify tight intra-squad timing (<= 0.05s) and cluster proximity
        let tightPairs = 0;
        for (let i = 1; i < withSpawnX.length; i += 1) {
          const dt = withSpawnX[i].at - withSpawnX[i - 1].at;
          if (dt >= 0 && dt <= 0.055) {
            tightPairs += 1;
            if (Math.abs(withSpawnX[i].spawnX - withSpawnX[i - 1].spawnX) <= 65) {
              squadXSpreadChecks += 1;
            }
          }
        }
        if (tightPairs > 0) tightSquadSamples += 1;
      }
    }

    // Trim freshly spawned wave enemies back to our 6 dummies for clean per-wave inspection
    state.enemies.length = 6;
  }

  assert.deepEqual(surgeWavesEmitted, [10, 15, 18], 'Waves 10, 15, and 18 must emit wave_surge');
  assert.ok(tightSquadSamples >= 10, `expected tight squad clusters across W8-20, got ${tightSquadSamples}`);
  assert.ok(squadXSpreadChecks >= 10, `expected tight X spread within squads, got ${squadXSpreadChecks}`);
});

test('v8 horde density: MAX_LIVING_ENEMIES caps regular mobs while Bosses and Elites bypass cap', () => {
  assert.ok(MAX_LIVING_ENEMIES >= 80 && MAX_LIVING_ENEMIES <= 150, `unexpected MAX_LIVING_ENEMIES=${MAX_LIVING_ENEMIES}`);
  const state = freshState({ stage: 5, seed: 802, runId: 'v8-living-cap' });
  state.director.nextWave = 20; // prevent new phase enqueueing
  state.director.queue = [];
  state.time = 50;

  // Fill arena exactly to MAX_LIVING_ENEMIES regular zombies
  for (let i = 0; i < MAX_LIVING_ENEMIES; i += 1) {
    spawnEnemy(state, 'walker', { x: 40 + (i % 10) * 28, y: 120 + Math.floor(i / 10) * 16, hp: 5000, exactStats: true });
  }
  assert.equal(state.enemies.length, MAX_LIVING_ENEMIES);

  // Queue 4 due regular zombies + 1 due Boss + 1 due Elite (regulars placed ahead of Boss to test queue scan)
  for (let i = 0; i < 4; i += 1) {
    state.director.queue.push({
      at: state.time,
      kind: 'walker',
      hp: 500,
      damage: 12,
      speedScale: 1,
      isElite: false,
      isBoss: false,
      eliteModifiers: [],
      dropsRoulette: false,
      waveNum: 20,
      spawnX: 180,
    });
  }
  state.director.queue.push({
    at: state.time,
    kind: 'boss_corpse_ball',
    hp: 25000,
    damage: 40,
    speedScale: 1,
    isElite: false,
    isBoss: true,
    eliteModifiers: [],
    dropsRoulette: false,
    waveNum: 20,
    spawnX: null,
  });
  state.director.queue.push({
    at: state.time,
    kind: 'heavy',
    hp: 4000,
    damage: 20,
    speedScale: 1,
    isElite: true,
    isBoss: false,
    eliteModifiers: [],
    dropsRoulette: true,
    waveNum: 20,
    spawnX: null,
  });

  state.events = [];
  updateWaves(state, STEP);

  // All 4 regular zombies remain blocked by MAX_LIVING_ENEMIES cap
  assert.equal(state.director.queue.length, 4, 'regular due mobs stay queued when at MAX_LIVING_ENEMIES cap');
  assert.equal(state.director.queue.every((q) => !q.isBoss && !q.isElite), true);

  // Boss and Elite bypassed the cap immediately and were tagged _spawnedInWave: true
  const spawnedBoss = state.enemies.find((e) => e.isBoss && e.kind === 'boss_corpse_ball');
  const spawnedElite = state.enemies.find((e) => e.isElite && e.kind === 'heavy');
  assert.ok(spawnedBoss, 'Boss must bypass MAX_LIVING_ENEMIES cap');
  assert.ok(spawnedElite, 'Elite must bypass MAX_LIVING_ENEMIES cap');
  assert.equal(spawnedBoss._spawnedInWave, true);
  assert.equal(spawnedBoss.everHit, false);
  assert.equal(state.wave.bossSpawned, true);
  assert.ok(state.events.some((e) => e.type === 'boss_spawn' && e.bossId === 'boss_corpse_ball'));

  // Kill 4 regular enemies so living drops to (MAX_LIVING_ENEMIES - 2) -> 2 queued regulars spawn up to cap
  for (let i = 0; i < 4; i += 1) {
    state.enemies[i].dead = true;
    state.enemies[i].hp = 0;
  }
  updateWaves(state, STEP);
  const livingAfter = state.enemies.filter((e) => !e.dead && e.hp > 0).length;
  assert.equal(livingAfter, MAX_LIVING_ENEMIES, 'regular spawns resume cleanly up to MAX_LIVING_ENEMIES');
  assert.equal(state.director.queue.length, 2);
});

// ============================================================================
// 2. STEEPER STAGE-TO-STAGE DIFFICULTY CURVE
// ============================================================================

test('v8 difficulty curve: S1 walkerHp === 45, S2..S10 jump >= 1.24x each, strictly monotonic across S1..S200', () => {
  assert.equal(walkerHp(1), 45, 'Stage 1 walkerHp stays 45 for effortless fresh clear');
  assert.equal(walkerDmg(1), 12, 'Stage 1 walkerDmg stays 12');
  assert.equal(recAtk(1), 66, 'Stage 1 recAtk stays 66');

  // v11 smoothed early ramp (Sprint 11): eliminates S2/S5 cliffs while staying brisk (1.13x..1.24x)
  for (let s = 2; s <= 10; s += 1) {
    const ratio = walkerHp(s) / walkerHp(s - 1);
    assert.ok(
      ratio >= 1.13 && ratio <= 1.24,
      `v11 Stage ${s} HP jump (${walkerHp(s - 1)} -> ${walkerHp(s)}, ${ratio.toFixed(3)}x) must stay in [1.13x, 1.24x]`
    );
  }

  for (let s = 2; s <= TOTAL_STAGES; s += 1) {
    assert.ok(walkerHp(s) > walkerHp(s - 1), `walkerHp strictly increasing at S${s}`);
    assert.ok(walkerDmg(s) > walkerDmg(s - 1), `walkerDmg strictly increasing at S${s}`);
    assert.ok(recAtk(s) > recAtk(s - 1), `recAtk strictly increasing at S${s}`);
    assert.ok(recPower(s) > recPower(s - 1), `recPower strictly increasing at S${s}`);
    assert.ok(stageEnemyCount(s) >= stageEnemyCount(s - 1), `stageEnemyCount non-decreasing at S${s}`);
  }

  assert.equal(getStageSpec(5).boss, 'boss_corpse_ball');
  assert.equal(getStageSpec(200).walkerHp, walkerHp(200));
  assert.equal(getStageSpec(200).recPower, recPower(200));
});

// ============================================================================
// 3. UNHIT RUSH-IN -> DIRECT-HIT MICRO-STAGGER & SYNTHETIC COMPATIBILITY
// ============================================================================

test('v8 rush-in & micro-stagger: wave-spawned rushes at ~1.65x unhit, staggers on first direct hit, recovers to 1.0x; synthetic stays exact 1.0x', () => {
  const state = freshState({ stage: 1, seed: 803, runId: 'v8-rush-stagger' });
  const dt = 0.04;

  // A. Wave-spawned regular enemy in upper road (y = 100 < 320)
  const waveEnemy = spawnEnemy(state, 'walker', {
    x: 180,
    y: 100,
    hp: 5000,
    exactStats: true,
    _spawnedInWave: true,
    everHit: false,
  });
  waveEnemy.driftAmp = 0;
  const baseSpeed = waveEnemy.speed;

  // Unhit rush-in: moves at ~1.65x without mutating enemy.speed
  const y0 = waveEnemy.y;
  updateMovement(state, dt);
  const rushRatio = (waveEnemy.y - y0) / (baseSpeed * dt);
  assert.equal(waveEnemy.speed, baseSpeed, 'rush-in must not mutate base enemy.speed');
  assert.ok(Math.abs(rushRatio - 1.65) < 0.01, `expected unhit rush-in ~1.65x, got ${rushRatio.toFixed(4)}x`);

  // DoT damage does NOT cancel unhit rush-in or trigger direct-hit stagger
  damageEnemy(state, waveEnemy, 10, { isDot: true, noCrit: true, allowProcs: false });
  assert.equal(waveEnemy.everHit, false, 'DoT hit must not flip everHit');
  assert.equal(waveEnemy.hitStaggerTimer, 0, 'DoT hit must not trigger hitStaggerTimer');
  const yAfterDot = waveEnemy.y;
  updateMovement(state, dt);
  const rushAfterDot = (waveEnemy.y - yAfterDot) / (baseSpeed * dt);
  assert.ok(Math.abs(rushAfterDot - 1.65) < 0.01, `rush-in persists after DoT, got ${rushAfterDot.toFixed(4)}x`);

  // First direct hit: sets everHit = true and hitStaggerTimer > 0 (80ms)
  damageEnemy(state, waveEnemy, 25, { noCrit: true, allowProcs: false });
  assert.equal(waveEnemy.everHit, true, 'direct hit must set everHit = true');
  assert.ok(waveEnemy.hitStaggerTimer > 0, 'direct hit must set hitStaggerTimer > 0');

  // Tick 1 & Tick 2 during 80ms micro-stagger -> regular moves at ~0.45x
  const yStag0 = waveEnemy.y;
  updateMovement(state, dt);
  const stagRatio1 = (waveEnemy.y - yStag0) / (baseSpeed * dt);
  assert.ok(Math.abs(stagRatio1 - 0.45) < 0.01, `expected regular micro-stagger ~0.45x, got ${stagRatio1.toFixed(4)}x`);

  // Finish decaying stagger timer (remaining 0.04s -> 0)
  updateMovement(state, dt);
  assert.equal(waveEnemy.hitStaggerTimer, 0, 'hitStaggerTimer should decay to 0 after 80ms');

  // Tick 3 after recovery -> moves cleanly at exact 1.0x (never rushes again because everHit === true)
  const yRec0 = waveEnemy.y;
  updateMovement(state, dt);
  const recRatio = (waveEnemy.y - yRec0) / (baseSpeed * dt);
  assert.ok(Math.abs(recRatio - 1.0) < 0.005, `expected post-stagger recovery 1.0x, got ${recRatio.toFixed(4)}x`);

  // B. Wave-spawned unhit enemy below y=320 threshold does NOT rush
  const lowUnhit = spawnEnemy(state, 'walker', {
    x: 120,
    y: 340,
    hp: 5000,
    exactStats: true,
    _spawnedInWave: true,
    everHit: false,
  });
  lowUnhit.driftAmp = 0;
  const yLow0 = lowUnhit.y;
  updateMovement(state, dt);
  const lowRatio = (lowUnhit.y - yLow0) / (lowUnhit.speed * dt);
  assert.ok(Math.abs(lowRatio - 1.0) < 0.005, `enemy at y>=320 moves at 1.0x, got ${lowRatio.toFixed(4)}x`);

  // C. Boss resists micro-stagger (~0.90x) and Elite resists partially (~0.65x)
  const elite = spawnEnemy(state, 'heavy', {
    x: 150,
    y: 200,
    hp: 50000,
    exactStats: true,
    isElite: true,
    _spawnedInWave: true,
  });
  elite.driftAmp = 0;
  const boss = spawnEnemy(state, 'boss_corpse_ball', {
    x: 210,
    y: 200,
    hp: 50000,
    exactStats: true,
    isBoss: true,
    _spawnedInWave: true,
  });
  boss.driftAmp = 0;
  damageEnemy(state, elite, 20, { noCrit: true, allowProcs: false });
  damageEnemy(state, boss, 20, { noCrit: true, allowProcs: false });
  const yEl0 = elite.y;
  const yBo0 = boss.y;
  updateMovement(state, dt);
  assert.ok(Math.abs((elite.y - yEl0) / (elite.speed * dt) - 0.65) < 0.01, 'elite stagger should be ~0.65x');
  assert.ok(Math.abs((boss.y - yBo0) / (boss.speed * dt) - 0.90) < 0.01, 'boss stagger should be ~0.90x');

  // D. Synthetic unit-test enemy (!_spawnedInWave) stays at exact 1.0x even unhit at y=100!
  const syntheticState = freshState({ stage: 1, seed: 804, runId: 'v8-synthetic-speed' });
  const synthetic = spawnEnemy(syntheticState, 'walker', {
    x: 180,
    y: 100,
    hp: 5000,
    exactStats: true,
  });
  synthetic.driftAmp = 0;
  assert.equal(synthetic._spawnedInWave, false);
  const ySyn0 = synthetic.y;
  updateMovement(syntheticState, dt);
  assert.ok(
    Math.abs((synthetic.y - ySyn0) - synthetic.speed * dt) < 1e-9,
    `synthetic enemy must move at exact 1.0x, delta=${synthetic.y - ySyn0}, expected=${synthetic.speed * dt}`
  );
});

// ============================================================================
// 4. DISTANCE DAMAGE FALLOFF + POINT-BLANK EXECUTION BONUS
// ============================================================================

test('v8 distance damage curve: computeDistanceDamageMult ballistic vs orbital/sky exemptions and damageEnemy pipeline vs raw', () => {
  // Direct curve checks: ballistic
  const farMult = computeDistanceDamageMult(60, 'gun');
  const midY = 20 + 0.62 * (ARENA.fenceY - 20);
  const midMult = computeDistanceDamageMult(midY, 'gun');
  const nearMult = computeDistanceDamageMult(480, 'gun');

  assert.ok(Math.abs(farMult - 0.48) < 1e-6, `ballistic far mult expected 0.48, got ${farMult}`);
  assert.ok(Math.abs(midMult - 1.0) < 1e-6, `ballistic mid mult expected 1.00, got ${midMult}`);
  assert.ok(Math.abs(nearMult - 1.28) < 1e-6, `ballistic near mult expected 1.28, got ${nearMult}`);

  // Monotonically non-decreasing across road
  let prev = computeDistanceDamageMult(20, 'gun');
  for (let y = 30; y <= ARENA.fenceY; y += 10) {
    const cur = computeDistanceDamageMult(y, 'gun');
    assert.ok(cur >= prev - 1e-9, `ballistic curve non-decreasing at y=${y}`);
    prev = cur;
  }

  // Orbital / sky / sniper precision skills stay exempt (>= 0.90x even at far horizon)
  for (const skillId of ['guided_laser', 'high_energy_ray', 'electro_pierce', 'airstrike', 'drone', 'drone_swarm']) {
    const skyFar = computeDistanceDamageMult(20, skillId);
    const skyNear = computeDistanceDamageMult(ARENA.fenceY, skillId);
    assert.ok(skyFar >= 0.90, `${skillId} far mult (${skyFar}) must stay >= 0.90x`);
    assert.ok(skyNear >= skyFar && skyNear <= 1.10, `${skillId} near mult (${skyNear}) smoothly scales`);
  }

  // damageEnemy with usePipeline: true emits farFalloff far, pointBlank near, neither at mid
  const state = freshState({ stage: 1, seed: 805, runId: 'v8-dist-pipeline' });
  const farMob = spawnEnemy(state, 'walker', { x: 140, y: 80, hp: 100000, exactStats: true });
  const midMob = spawnEnemy(state, 'walker', { x: 180, y: midY, hp: 100000, exactStats: true });
  const nearMob = spawnEnemy(state, 'walker', { x: 220, y: 480, hp: 100000, exactStats: true });
  const skyFarMob = spawnEnemy(state, 'walker', { x: 260, y: 80, hp: 100000, exactStats: true });

  const pipeOpts = {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'physical',
    skillId: 'gun',
    noCrit: true,
    allowProcs: false,
    noReactions: true,
  };

  state.events = [];
  const dmgFar = damageEnemy(state, farMob, 2.0, pipeOpts);
  const evFar = state.events.find((e) => e.type === 'hit');
  assert.equal(evFar?.farFalloff, true, 'far pipeline ballistic hit must emit farFalloff: true');
  assert.equal(evFar?.pointBlank, undefined, 'far hit must not emit pointBlank');

  state.events = [];
  const dmgMid = damageEnemy(state, midMob, 2.0, pipeOpts);
  const evMid = state.events.find((e) => e.type === 'hit');
  assert.equal(evMid?.farFalloff, undefined, 'mid hit emits neither farFalloff');
  assert.equal(evMid?.pointBlank, undefined, 'mid hit emits neither pointBlank');

  state.events = [];
  const dmgNear = damageEnemy(state, nearMob, 2.0, pipeOpts);
  const evNear = state.events.find((e) => e.type === 'hit');
  assert.equal(evNear?.pointBlank, true, 'near-fence pipeline ballistic hit must emit pointBlank: true');
  assert.equal(evNear?.farFalloff, undefined, 'near hit must not emit farFalloff');

  assert.ok(Math.abs(dmgFar / dmgMid - 0.48) < 0.02, `expected dmgFar/dmgMid ~0.48, got ${(dmgFar / dmgMid).toFixed(3)}`);
  assert.ok(Math.abs(dmgNear / dmgMid - 1.28) < 0.02, `expected dmgNear/dmgMid ~1.28, got ${(dmgNear / dmgMid).toFixed(3)}`);

  // Orbital skill at far horizon does NOT trigger farFalloff
  state.events = [];
  const dmgSkyFar = damageEnemy(state, skyFarMob, 2.0, {
    usePipeline: true,
    coeff: 2.0,
    damageType: 'energy',
    skillId: 'high_energy_ray',
    noCrit: true,
    allowProcs: false,
    noReactions: true,
  });
  const evSkyFar = state.events.find((e) => e.type === 'hit');
  assert.equal(evSkyFar?.farFalloff, undefined, 'orbital skill at horizon must NOT trigger farFalloff');
  assert.ok(dmgSkyFar > dmgFar * 1.8, 'orbital skill ignores harsh ballistic far falloff');

  // Raw non-pipeline damageEnemy stays 100% untouched by distance curve
  const rawFar = spawnEnemy(state, 'walker', { x: 100, y: 60, hp: 5000, exactStats: true });
  const rawNear = spawnEnemy(state, 'walker', { x: 260, y: 490, hp: 5000, exactStats: true });
  state.events = [];
  const rawDmgFar = damageEnemy(state, rawFar, 100, { noCrit: true, allowProcs: false });
  const rawDmgNear = damageEnemy(state, rawNear, 100, { noCrit: true, allowProcs: false });
  assert.equal(rawDmgFar, 100, 'raw non-pipeline far damage stays exact 100');
  assert.equal(rawDmgNear, 100, 'raw non-pipeline near damage stays exact 100');
  for (const ev of state.events.filter((e) => e.type === 'hit')) {
    assert.equal(ev.farFalloff, undefined, 'raw non-pipeline hit must not emit farFalloff');
    assert.equal(ev.pointBlank, undefined, 'raw non-pipeline hit must not emit pointBlank');
  }
});

// ============================================================================
// 5. ARMORY & MENU ACTIONABLE BADGE BUGFIXES
// ============================================================================

test('v8 badges: saved diamonds & VIP unlimited never inflate armoryCrates; slot reinforce -> armorySlots; better gear -> armoryGear; menuBreakdown exact', () => {
  const profile = createProfile('en');
  const now = profile.patrol.lastClaimMs;

  // Strip currencies to isolated zero baseline (starter already claimed)
  profile.starterClaimed = true;
  profile.currencies.coins = 0;
  profile.currencies.blueprints = 0;
  profile.currencies.manuals = 0;
  profile.currencies.wallMats = 0;
  profile.currencies.forgingStones = 0;
  profile.currencies.diamonds = 900;
  profile.currencies.keys = 0;
  profile.currency = 0;

  // Case 1: 900 saved diamonds + 0 keys -> armoryCrates === 0
  const bDia = getActionableBadges(profile, now);
  assert.equal(bDia.armoryCrates, 0, '900 saved diamonds with 0 keys must give armoryCrates === 0');
  assert.equal(bDia.crateKeyPulls, 0);
  assert.equal(bDia.crateRadiantKeyPulls, 0);

  // Case 2: VIP unlimitedDiamonds + 0 keys -> armoryCrates === 0
  profile.unlimitedDiamonds = true;
  profile.currencies.diamonds = 999999;
  const bVip = getActionableBadges(profile, now);
  assert.equal(bVip.armoryCrates, 0, 'VIP unlimitedDiamonds with 0 keys must still give armoryCrates === 0');

  // Case 3: 3 free keys -> armoryCrates === 3 (and 1 Radiant 3-key pull)
  profile.currencies.keys = 3;
  const bKeys = getActionableBadges(profile, now);
  assert.equal(bKeys.armoryCrates, 3, '3 keys must give armoryCrates === 3');
  assert.equal(bKeys.crateKeyPulls, 3);
  assert.equal(bKeys.crateRadiantKeyPulls, 1);

  // Case 4: Affordable slot reinforce increments armorySlots & slotUpgrades (NOT armoryGear)
  profile.currencies.keys = 0;
  profile.currencies.coins = 500;
  profile.currencies.blueprints = 10;
  const bSlots = getActionableBadges(profile, now);
  assert.equal(bSlots.armorySlots, 6, 'affordable slot reinforce across 6 Lv.0 slots gives armorySlots === 6');
  assert.equal(bSlots.armoryGear, 0, 'slot reinforce must NOT increment Gear Bag armoryGear');
  for (const slot of GEAR_SLOTS) {
    assert.equal(bSlots.slotUpgrades[slot], 1, `slotUpgrades.${slot} should be 1`);
  }
  assert.equal(bSlots.armory, bSlots.armoryGems + bSlots.armoryGear + bSlots.armorySlots + bSlots.armoryCrates);

  // Case 5: Better unequipped gear increments armoryGear; equipping clears it
  createGearItem(profile, { slot: 'helmet', tier: 2, rarity: 'epic' });
  const bGear = getActionableBadges(profile, now);
  assert.equal(bGear.armoryGear, 1, 'better unequipped helmet increments armoryGear to 1');
  assert.equal(bGear.armorySlots, 6, 'armorySlots stays 6');
  assert.equal(bGear.armory, bGear.armoryGems + bGear.armoryGear + bGear.armorySlots + bGear.armoryCrates);

  assert.equal(autoEquipBest(profile).ok, true);
  const bEquipped = getActionableBadges(profile, now);
  assert.equal(bEquipped.armoryGear, 0, 'equipping the superior gear clears armoryGear back to 0');

  // Case 6: menuBreakdown exposes { starter, missions, chests, patrol, patrolReady, sweepsLeft }
  profile.starterClaimed = false;
  profile.campaign.highestCleared = 1;
  const futureMs = now + 2 * 3600_000; // 2 hours elapsed -> patrolReady = 1
  const bMenu = getActionableBadges(profile, futureMs);
  assert.deepEqual(
    Object.keys(bMenu.menuBreakdown).sort(),
    ['chests', 'missions', 'patrol', 'patrolReady', 'starter', 'sweepsLeft']
  );
  assert.equal(bMenu.menuBreakdown.starter, 1);
  assert.equal(bMenu.menuBreakdown.patrolReady, 1);
  assert.ok(bMenu.menuBreakdown.sweepsLeft >= 1, 'clearing Stage 1 unlocks daily sweeps');
  assert.equal(
    bMenu.menuBreakdown.patrol,
    bMenu.menuBreakdown.patrolReady + bMenu.menuBreakdown.sweepsLeft
  );
  assert.equal(
    bMenu.menu,
    bMenu.menuBreakdown.starter
      + bMenu.menuBreakdown.missions
      + bMenu.menuBreakdown.chests
      + bMenu.menuBreakdown.patrol
  );

  // Null profile safety
  const bNull = getActionableBadges(null);
  assert.deepEqual(bNull.menuBreakdown, {
    starter: 0,
    missions: 0,
    chests: 0,
    patrol: 0,
    patrolReady: 0,
    sweepsLeft: 0,
  });
  assert.equal(bNull.total, 0);
});

// ============================================================================
// 6. COMPRESSED 3D VIEWPORT, HERO FOREGROUND OVERLAP & BOTTOM WALL HP BAR
// ============================================================================

test('v8 compressed 3D viewport: CAMERA_3D geometry, analytical unproject < 1e-9, Hero crown overlap, and Bottom Wall HP Bar', () => {
  assert.equal(CAMERA_3D.fenceBaseY, 530, 'fenceBaseY compressed down to 530');
  const roadSpan = CAMERA_3D.fenceBaseY - CAMERA_3D.fieldTopY;
  assert.ok(roadSpan >= 420, `road vertical span must be >= 420px, got ${roadSpan}px`);

  // Exact analytical inverse: unprojectScreen(projectPoint(wx, wy, 0)) error < 1e-9 across road & deck
  let maxErr = 0;
  for (const wy of [-24, 0, 48, 128, 256, 384, 512, 524, 560, 608]) {
    for (const wx of [24, 90, 180, 270, 336]) {
      const p = projectPoint(wx, wy, 0);
      const u = unprojectScreen(p.sx, p.sy);
      const err = Math.max(Math.abs(u.wx - wx), Math.abs(u.wy - wy));
      if (err > maxErr) maxErr = err;
      assert.ok(
        err < 1e-9,
        `unproject(project(${wx}, ${wy})) error ${err} must be < 1e-9`
      );
    }
  }
  assert.ok(maxErr < 1e-9);

  // HERO_ANCHOR_Y_OFFSET puts Hero crown above parapetTopY overlapping road, boots cleanly above bottom Wall HP bar
  const heroAnchorY = CAMERA_3D.deckHeroY + HERO_ANCHOR_Y_OFFSET;
  const heroCrownY = heroAnchorY - 61 * CAMERA_3D.deckScale;
  const heroBootsBottomY = heroAnchorY + 4.2 * CAMERA_3D.deckScale;
  const muzStraightUp = heroMuzzleOffset(-Math.PI / 2, 0, 0);
  const muzzleSy = heroAnchorY + muzStraightUp.y * CAMERA_3D.deckScale;

  assert.ok(
    heroCrownY < CAMERA_3D.parapetTopY,
    `Hero crown (${heroCrownY.toFixed(1)}) must rise above parapetTopY (${CAMERA_3D.parapetTopY})`
  );
  assert.ok(
    heroCrownY <= CAMERA_3D.fenceBaseY,
    `Hero crown (${heroCrownY.toFixed(1)}) overlaps road edge fenceBaseY (${CAMERA_3D.fenceBaseY})`
  );
  assert.ok(
    muzzleSy < CAMERA_3D.fenceBaseY,
    `Hero rifle muzzle (${muzzleSy.toFixed(1)}) extends onto lower road above fenceBaseY (${CAMERA_3D.fenceBaseY})`
  );
  assert.ok(
    heroBootsBottomY < 620,
    `Hero boots (${heroBootsBottomY.toFixed(1)}) clear the bottom Wall HP bar (>= 620)`
  );

  // Rich Canvas2D drawFence renders Bottom Wall HP bar below Hero (y >= 620)
  const state = freshState({ stage: 1, seed: 806, runId: 'v8-wall-hp-bar' });
  state.fence.maxHp = 1000;
  state.fence.hp = 850;
  state.fence.immunityHits = 2;

  const rich = makeRichCanvasMock();
  const richRenderer = createRenderer(rich.canvas);
  richRenderer.draw(state, { reducedMotion: true, lang: 'en' });
  richRenderer.destroy();

  const bottomWallBarRects = rich.fillRects.filter(
    (r) => r.x === 18 && r.y >= 620 && r.w > 200 && r.h >= 4 && r.h <= 8
  );
  assert.ok(
    bottomWallBarRects.length >= 1,
    'rich Canvas2D drawFence must draw bottom Wall HP bar below Hero (y >= 620)'
  );
  const hpTextCalls = rich.fillTexts.filter((t) => t.text === '850 / 1000');
  assert.ok(hpTextCalls.length >= 1, 'rich Canvas2D drawFence draws centered HP numeral');
  assert.ok(hpTextCalls[0].y >= 620, `HP numeral y=${hpTextCalls[0].y} must sit on bottom bar (y >= 620)`);
  assert.ok(
    rich.fillTexts.some((t) => t.text === '×2'),
    'rich Canvas2D drawFence draws Aegis immunity badge'
  );

  // Minimal (!isRichCtx) fallback draws Wall HP bar at ARENA.fenceY - 8 (504)
  const minimal = makeMinimalCanvasMock();
  const minRenderer = createRenderer(minimal.canvas);
  minRenderer.draw(state, { reducedMotion: true, lang: 'en' });
  minRenderer.destroy();

  const expectedFallbackW = Math.round((ARENA.width - 48) * 0.85);
  const fallbackBar = minimal.fillRects.find(
    (r) => r.x === 24 && r.y === ARENA.fenceY - 8 && r.w === expectedFallbackW && r.h === 5
  );
  assert.ok(
    fallbackBar,
    `!isRichCtx fallback drawFence must draw Wall HP bar at (24, ${ARENA.fenceY - 8}, ${expectedFallbackW}, 5)`
  );
});

// ============================================================================
// 7. WEBGL2 CORE ALIGNMENT, GRACEFUL FALLBACK & 19 BILINGUAL I18N KEYS
// ============================================================================

test('v8 WebGL2 core & fallback: null canvas returns null, worldTo3D+buildBattleCamera3D matches CAMERA_3D < 0.01px, all 19 en/zh i18n keys exist', () => {
  // Graceful fallback when WebGL2 is unavailable
  assert.equal(createWebGL2BattleRenderer(null, null), null, 'null canvas returns null cleanly');
  const noGlCanvas = {
    width: 360,
    height: 640,
    getContext() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 640 }; },
  };
  assert.equal(
    createWebGL2BattleRenderer(noGlCanvas, null),
    null,
    'canvas without webgl2 context returns null cleanly'
  );

  // worldTo3D + buildBattleCamera3D exact pixel alignment (< 0.01px) with CAMERA_3D.projectPoint
  const cam = buildBattleCamera3D(CAMERA_3D);
  assert.ok(cam && cam.viewProj instanceof Float32Array && cam.viewProj.length === 16);

  let maxErrX = 0;
  let maxErrY = 0;
  for (const wy of [-24, 0, 64, 160, 280, 400, 512, 536, 560, 600]) {
    for (const wx of [24, 96, 180, 264, 336]) {
      const p2d = projectPoint(wx, wy, 0);
      const p3d = worldTo3D(wx, wy, 0, CAMERA_3D);
      const pgl = project3DToScreen(p3d.x, p3d.y, p3d.z, cam.viewProj, CAMERA_3D.width, CAMERA_3D.height);
      const ex = Math.abs(pgl.sx - p2d.sx);
      const ey = Math.abs(pgl.sy - p2d.sy);
      if (ex > maxErrX) maxErrX = ex;
      if (ey > maxErrY) maxErrY = ey;
      assert.ok(ex < 0.01, `3D X projection mismatch at (${wx},${wy}): ${ex}px`);
      assert.ok(ey < 0.01, `3D Y projection mismatch at (${wx},${wy}): ${ey}px`);
    }
  }
  assert.ok(maxErrX < 0.01 && maxErrY < 0.01);

  // Desktop widescreen aspect widens FOV smoothly without NaN
  const wideCam = buildBattleCamera3D(CAMERA_3D, 1280 / 800);
  assert.ok(wideCam.arenaViewport.normW > 0 && wideCam.arenaViewport.normW < 1);
  assert.equal(wideCam.viewProj.every((v) => Number.isFinite(v)), true);

  // All 19 new v8 bilingual (en + zh) i18n keys present, non-empty, and distinct
  const V8_I18N_KEYS = [
    'quickStarter',
    'quickRookieOps',
    'quickPatrol',
    'quickChests',
    'quickStages',
    'quickAccount',
    'enemyDetailTitle',
    'closeModal',
    'tapForDetails',
    'slotUpgradeReady',
    'freeKeyPulls',
    'gearUpgradeBadge',
    'workbenchReadyHint',
    'graphicsTitle',
    'graphicsWebGL',
    'graphics2D',
    'graphicsHint',
    'hordeSurge',
    'pointBlankTag',
  ];
  assert.equal(V8_I18N_KEYS.length, 19);

  for (const key of V8_I18N_KEYS) {
    const en = translate('en', key, { n: 5 });
    const zh = translate('zh', key, { n: 5 });
    assert.ok(typeof en === 'string' && en.length > 0 && en !== key, `missing en i18n key: ${key}`);
    assert.ok(typeof zh === 'string' && zh.length > 0 && zh !== key, `missing zh i18n key: ${key}`);
    assert.notEqual(en, zh, `en and zh translations for ${key} should be localized`);
  }
  assert.ok(translate('en', 'freeKeyPulls', { n: 7 }).includes('7'));
  assert.ok(translate('zh', 'freeKeyPulls', { n: 7 }).includes('7'));
  assert.ok(translate('en', 'workbenchReadyHint', { n: 4 }).includes('4'));
  assert.ok(translate('zh', 'workbenchReadyHint', { n: 4 }).includes('4'));
});

// ============================================================================
// 8. SETTINGS `setRenderer` PERSISTENCE, SAVE COMPAT & DUAL-BACKEND TELEMETRY
// ============================================================================

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); },
  };
}

test('v8 setRenderer persistence: engine/storage toggle webgl2 <-> canvas2d, sanitize invalid modes, preserve v4 save compatibility', () => {
  assert.equal(CONTRACT_VERSION, 4, 'CONTRACT_VERSION must remain 4');

  const profile = createProfile('en');
  assert.equal(profile.settings.renderer, 'webgl2', 'new profile defaults to webgl2 renderer');

  // sanitizeRendererMode
  assert.equal(sanitizeRendererMode('webgl2'), 'webgl2');
  assert.equal(sanitizeRendererMode('canvas2d'), 'canvas2d');
  assert.equal(sanitizeRendererMode('unknown'), 'webgl2');
  assert.equal(sanitizeRendererMode(null), 'webgl2');
  assert.equal(sanitizeRendererMode(undefined), 'webgl2');

  // Engine setRenderer accepts both string and { mode } payload, rejects invalid without corruption
  assert.deepEqual(setRenderer(profile, 'canvas2d'), { ok: true, mode: 'canvas2d' });
  assert.equal(profile.settings.renderer, 'canvas2d');

  const badRes = setRenderer(profile, { mode: 'vulkan' });
  assert.equal(badRes.ok, false);
  assert.equal(badRes.reason, 'bad-renderer');
  assert.equal(profile.settings.renderer, 'canvas2d', 'invalid setRenderer call must not corrupt saved mode');

  assert.deepEqual(setRenderer(profile, { mode: 'webgl2' }), { ok: true, mode: 'webgl2' });
  assert.equal(profile.settings.renderer, 'webgl2');

  // Save/load + export/import round-trip preserves canvas2d preference
  setRenderer(profile, 'canvas2d');
  const store = createMemoryStorage();
  assert.equal(saveProfile(profile, store).ok, true);
  const loaded = loadProfile(store);
  assert.equal(loaded.settings.renderer, 'canvas2d', 'loadProfile preserves canvas2d preference');

  const exported = exportSave(profile, null);
  const store2 = createMemoryStorage();
  const imported = importSave(exported, store2);
  assert.equal(imported.ok, true);
  assert.equal(imported.profile.settings.renderer, 'canvas2d', 'importSave preserves canvas2d preference');

  // Backward compatibility: legacy v4 save missing settings.renderer sanitizes cleanly to webgl2
  const legacyObj = JSON.parse(exported);
  delete legacyObj.profile.settings.renderer;
  const legacyStore = createMemoryStorage();
  const legacyRes = importSave(JSON.stringify(legacyObj), legacyStore);
  assert.equal(legacyRes.ok, true, 'legacy v4 save without settings.renderer must import cleanly');
  assert.equal(legacyRes.profile.settings.renderer, 'webgl2', 'missing settings.renderer defaults to webgl2');

  // Unknown renderer string in imported save sanitizes safely to webgl2
  const badSaveObj = JSON.parse(exported);
  badSaveObj.profile.settings.renderer = 'software_rasterizer';
  const badStore = createMemoryStorage();
  const badImport = importSave(JSON.stringify(badSaveObj), badStore);
  assert.equal(badImport.ok, true);
  assert.equal(badImport.profile.settings.renderer, 'webgl2');
});

test('v8 boot setRenderer action: toggles webgl2 <-> canvas2d, persists across controller reload, notifies bridge & exposes getRenderStats', async () => {
  assert.equal(ACTIONS.includes('setRenderer'), true, 'setRenderer must be registered in boot ACTIONS');

  const store = createMemoryStorage();
  const ctrl = await createController({ storage: store });
  assert.equal(ctrl.getProfile().settings.renderer, 'webgl2');

  const bridgeNotifications = [];
  ctrl.setRendererBridge({
    onChange(mode) { bridgeNotifications.push(mode); },
  });

  // Safe empty {} handling — never unknown-action
  const emptyRes = ctrl.act('setRenderer', {});
  assert.equal(emptyRes.ok, false);
  assert.notEqual(emptyRes.reason, 'unknown-action');
  assert.equal(emptyRes.reason, 'bad-renderer');
  assert.equal(ctrl.getProfile().settings.renderer, 'webgl2');

  // Toggle webgl2 -> canvas2d
  const to2d = ctrl.act('setRenderer', { mode: 'canvas2d' });
  assert.deepEqual(to2d, { ok: true, mode: 'canvas2d' });
  assert.equal(ctrl.getProfile().settings.renderer, 'canvas2d');
  assert.deepEqual(bridgeNotifications, ['canvas2d']);

  const stats2d = ctrl.getRenderStats();
  assert.equal(stats2d.requested, 'canvas2d');
  assert.equal(stats2d.backend, 'canvas2d');

  // Reload fresh controller against same storage -> boots directly into persisted canvas2d
  const reloaded = await createController({ storage: store });
  assert.equal(reloaded.getProfile().settings.renderer, 'canvas2d', 'persisted canvas2d survives controller reload');

  // Toggle back canvas2d -> webgl2 and persist
  const toGl = reloaded.act('setRenderer', { mode: 'webgl2' });
  assert.deepEqual(toGl, { ok: true, mode: 'webgl2' });
  assert.equal(reloaded.getProfile().settings.renderer, 'webgl2');
  const statsGl = reloaded.getRenderStats();
  assert.equal(statsGl.requested, 'webgl2');
  assert.equal(statsGl.backend, 'canvas2d', 'headless controller gracefully reports canvas2d fallback backend');

  const reloaded2 = await createController({ storage: store });
  assert.equal(reloaded2.getProfile().settings.renderer, 'webgl2', 'persisted webgl2 survives controller reload');
});

