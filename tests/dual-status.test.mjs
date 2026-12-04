// Dual DoT statuses (Burn + Frostbite Frostburn) coexist on the same enemy in v6's
// canonical object-map statuses, both deal damage, keep tickTimer >= 0, and survive
// exportRun -> exportSave -> importSave -> resume round-trips cleanly.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createProfile, createRun, exportRun, prepare} from '../src/engine.js';
import {STEP} from '../src/shared.js';
import {spawnEnemy} from '../src/systems/movement.js';
import {applyStatus, updateStatuses} from '../src/systems/status.js';
import {damageEnemy} from '../src/systems/combat.js';
import {exportSave, importSave} from '../src/storage.js';

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

test('burn and frostbite frostburn on the same enemy both deal damage and survive save/import round-trips', () => {
  const profile = createProfile();
  const state = prepare(createRun({seed: 19, profile, runId: 'dual-status'}));
  const startHp = 100000;
  const enemy = spawnEnemy(state, 'heavy', {
    x: 180,
    y: 300,
    hp: startHp,
    exactStats: true,
  });

  const burn = applyStatus(state, enemy, {
    type: 'burn',
    dps: 16,
    duration: 4,
    skillId: 'fuel_bomb',
  });
  const frostbite = applyStatus(state, enemy, {
    type: 'frostbite',
    stacks: 2,
    duration: 4,
    frostburnDps: 10,
    skillId: 'dry_ice',
  });
  assert.equal(burn.ok, true);
  assert.equal(frostbite.ok, true);
  assert.ok(enemy.statuses.burn && enemy.statuses.burn.remaining > 0);
  assert.ok(enemy.statuses.frostbite && enemy.statuses.frostbite.remaining > 0);

  const dealt = {fire: 0, ice: 0};
  const store = memoryStorage();
  let lastImported = null;

  // 60 frames = 1.0s (crosses two 0.5s dotTick boundaries)
  for (let i = 0; i < 60; i += 1) {
    updateStatuses(state, STEP, (run, target, amount, options = {}) => {
      if (options.damageType === 'fire' || options.damageType === 'ice') {
        dealt[options.damageType] += amount;
      }
      return damageEnemy(run, target, amount, options);
    });

    for (const type of ['burn', 'frostbite']) {
      const st = enemy.statuses[type];
      assert.ok(st, `${type} vanished early at frame ${i}`);
      assert.equal(typeof st.tickTimer, 'number', `${type} tickTimer at frame ${i}`);
      assert.ok(st.tickTimer >= 0, `${type} tickTimer ${st.tickTimer} at frame ${i}`);
    }

    const text = exportSave(profile, exportRun(state));
    const imported = importSave(text, store);
    assert.equal(imported.ok, true, `round trip failed at frame ${i}: ${imported.reason}`);
    const saved = imported.run.enemies.find((item) => item.id === enemy.id);
    assert.ok(saved, `enemy missing from save at frame ${i}`);
    for (const type of ['burn', 'frostbite']) {
      const status = saved.statuses.find((item) => item.type === type);
      assert.ok(status, `${type} missing from save at frame ${i}`);
      assert.ok(status.tickTimer >= 0, `saved ${type} tickTimer ${status.tickTimer} at frame ${i}`);
    }
    lastImported = imported.run;
  }

  assert.ok(dealt.fire > 0, 'burn dealt no damage');
  assert.ok(dealt.ice > 0, 'frostbite frostburn dealt no damage');
  assert.ok(enemy.hp < startHp);
  assert.equal(enemy.dead, false);
  assert.ok(enemy.statuses.burn && enemy.statuses.burn.remaining > 0);
  assert.ok(enemy.statuses.frostbite && enemy.statuses.frostbite.remaining > 0);

  // Resuming imported run re-hydrates array statuses back to object-map cleanly and keeps ticking
  lastImported.paused = false;
  const hpBeforeResume = lastImported.enemies[0].hp;
  for (let i = 0; i < 35; i += 1) {
    updateStatuses(lastImported, STEP, damageEnemy);
  }
  assert.equal(Array.isArray(lastImported.enemies[0].statuses), false);
  assert.ok(lastImported.enemies[0].hp < hpBeforeResume, 'resumed dual statuses did not continue ticking');
});
