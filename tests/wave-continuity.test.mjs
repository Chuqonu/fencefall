import test from 'node:test';
import assert from 'node:assert/strict';
import { createRun, simulate, takeEvents } from '../src/engine.js';
import { getStagePhases } from '../src/data/expeditions.js';
import { chooseDraft } from '../src/systems/drafts.js';
import { getGunStats } from '../src/systems/hero.js';
import { updateWaves, getWaveInfo } from '../src/systems/waves.js';

test('stage_1 clears all 20 waves with smooth continuity, elite roulettes, and early-to-late power escalation', () => {
  const state = createRun({ expedition: 'stage_1', seed: 101, difficulty: 'normal', runId: 'continuity-s1' });
  let maxEmptyRun = 0;
  let emptyRun = 0;
  let roulettesClaimed = 0;
  let earlySnap = null;
  let lateSnap = null;

  const prio = [
    'gun_volley', 'gun_burst', 'gun_dmg_amp', 'gun_split_2', 'gun_explosive',
    'learn_thermobaric', 'learn_electro_pierce', 'learn_dry_ice', 'learn_fuel_bomb',
    'thermo_blast_dmg', 'elec_split', 'dry_ice_burst',
  ];
  for (let stepIdx = 0; stepIdx < 4000 && state.phase !== 'victory' && state.phase !== 'defeat'; stepIdx++) {
    if (state.phase === 'draft') {
      const opts = state.draft.options;
      let pick = 0;
      let best = 999;
      opts.forEach((o, idx) => {
        const p = prio.indexOf(o.id);
        if (p >= 0 && p < best) { best = p; pick = idx; }
      });
      chooseDraft(state, pick);
    }
    simulate(state, 0.1);
    roulettesClaimed += takeEvents(state).filter((event) => event.type === 'elite_reward').length;
    const living = state.enemies.filter((e) => !e.dead && e.hp > 0);
    if (state.time >= 1.5 && state.phase === 'playing' && !state.director.done) {
      if (living.length === 0) {
        emptyRun += 0.1;
        if (emptyRun > maxEmptyRun) maxEmptyRun = emptyRun;
      } else {
        emptyRun = 0;
      }
    }
    if (!earlySnap && state.wave.current <= 2 && state.time >= 2.5 && living.length > 0) {
      const gs = getGunStats(state);
      earlySnap = {
        maxEnemyHp: Math.max(...living.map((e) => e.maxHp)),
        bulletsPerCycle: gs.volleyCount * gs.burstCount,
      };
    }
    if (!lateSnap && state.wave.current >= 18 && living.length > 0) {
      const gs = getGunStats(state);
      lateSnap = {
        maxEnemyHp: Math.max(...living.map((e) => e.maxHp)),
        bulletsPerCycle: gs.volleyCount * gs.burstCount,
        skills: state.learnedSkills.length,
      };
    }
  }

  assert.equal(state.phase, 'victory', 'Stage 1 should clear cleanly on 0-meta profile');
  assert.equal(state.wave.current, 20, 'Stage 1 reaches Wave 20');
  assert.equal(state.wave.cleared, 20, 'All 20 waves cleared');
  assert.ok(roulettesClaimed >= 1, `Expected Elite Supply Roulettes on W5/10/15, claimed ${roulettesClaimed}`);
  assert.ok(maxEmptyRun <= 3.0, `Expected crisp wave cadence without long dead gaps, saw ${maxEmptyRun.toFixed(2)}s`);
  assert.ok(earlySnap && lateSnap, 'Both early and late snapshots captured');
  assert.ok(lateSnap.maxEnemyHp > earlySnap.maxEnemyHp, `Late wave HP escalates (${earlySnap.maxEnemyHp} -> ${lateSnap.maxEnemyHp})`);
  assert.ok(lateSnap.skills >= 2, `Late build unlocks multiple Active Skills (${lateSnap.skills})`);
  assert.ok(state.skillDamage.gun > 0, 'Gun dealt meaningful damage');
});

test('early wave pull-in immediately spawns the next wave when the player shreds the current wave fast', () => {
  const state = createRun({ expedition: 'stage_1', seed: 202, difficulty: 'normal', runId: 'early-pull' });
  const phases = getStagePhases(1);
  state.nextDraftXp = 1e9;
  // Advance past Wave 1 (0.5s) and Wave 2 start (phases[1].from = 10.5s)
  simulate(state, phases[1].from + 0.5);
  assert.equal(state.wave.current, 2);

  // Simulate high-DPS player clearing almost all Wave 2 zombies and draining queue
  const living = state.enemies.filter((e) => !e.dead);
  for (let i = 2; i < living.length; i++) {
    living[i].dead = true;
    living[i].hp = 0;
  }
  state.director.queue = [];

  // Advance past EARLY_PULL_THIN_AGE (3.2s after wave 2 started at 10.5s -> t = 14.2s, well before scheduled 20.5s!)
  state.time = phases[1].from + 3.7;
  updateWaves(state, 0);

  assert.equal(state.wave.current, 3, 'Wave 3 should be pulled in early while Wave 2 is thinning');
  assert.ok(state.systems.waves.timeShift > 4, `Expected positive timeShift, got ${state.systems.waves.timeShift}`);
  const info = getWaveInfo(state);
  assert.ok(info.remaining >= 4, 'Wave 3 queued/spawned enemies alongside remaining Wave 2');
});

test('early wave pull-in keeps a brief boss approach lead before pulling a Wave 20 boss wave', () => {
  const state = createRun({ expedition: 'stage_5', seed: 303, difficulty: 'normal', runId: 'early-boss-lead' });
  const phases = getStagePhases(5);
  const w19 = phases[18];
  const w20 = phases[19];
  assert.equal(w20.isBossWave, true);

  state.nextDraftXp = 1e9;
  // Advance cleanly into Wave 19 (just before Wave 20 Boss)
  state.director.nextWave = 18;
  state.time = w19.from + 0.1;
  updateWaves(state, 0);
  assert.equal(state.wave.current, 19);

  // Wipe Wave 19 quickly (waveAge >= EARLY_PULL_CLEAR_AGE = 1.2s, while w20.from is still ~8s away)
  state.enemies = [];
  state.director.queue = [];
  state.time = w19.from + 2.0;
  updateWaves(state, 0);

  const nextStart = w20.from - state.systems.waves.timeShift;
  const lead = nextStart - state.time;
  assert.equal(state.wave.current, 19, 'Boss wave should not insta-spawn without warning lead');
  assert.ok(lead >= 1.2 && lead <= 1.6, `Boss wave pulled to crisp ~1.4s warning lead, got ${lead.toFixed(2)}s`);
  // On the very next tick inside the 2.0s warning window, boss_warning fires before Wave 20 starts
  updateWaves(state, 0);
  assert.equal(state.wave.current, 19);
  assert.equal(state.events.some(e => e.type === 'boss_warning'), true, 'boss_warning emitted during lead');
});

test('stage 4 isolates its first throw, then teaches the same tell under opposite-flank pressure', () => {
  const phases = getStagePhases(4);
  const practice = phases[0].groups;
  const mixed = phases[2].groups;
  for (const groups of [practice, mixed]) {
    const [thrower, flank] = groups;
    assert.equal(thrower.kind, 'basketball');
    assert.equal(thrower.count, 1);
    assert.equal(flank.kind, 'hyena');
    assert.ok(Math.abs(flank.spawnX - thrower.spawnX) > 150);
  }
  assert.ok(practice[1].delay > mixed[1].delay);
  const state = createRun({ stageId: 'stage_4', seed: 11 });
  simulate(state, 2);
  assert.equal(state.enemies.length, 1);
  assert.equal(state.enemies[0].kind, 'basketball');
  assert.ok(takeEvents(state).some((ev) => ev.type === 'telegraph' && ev.kind === 'throw'));
});
