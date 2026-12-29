// Create offline, importable snapshots from actual continuous careers and
// a synthetic V14 archive. Any decision or victory in these files runs on
// the normal fixed-step engine, never on a fabricated completion flag.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { exportRun, setManualAim, triggerOverdrive, enterEndless, step } from '../src/engine.js';
import { getStageSpec } from '../src/data/expeditions.js';
import { getRematchStatus, isRematchUnlocked } from '../src/systems/rematch.js';
import { openingAdvice } from '../src/systems/opening-advice.js';
import { setGemTarget, gemProgress } from '../src/systems/gem-goal.js';
import { DOCTRINE_IDS, configureDoctrine } from '../src/systems/doctrines.js';
import { getRematchView, settleRun, autoEquipBestGear, autoFillGemPage } from '../src/systems/progression.js';
import { validateProfile, exportSave, importSave } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';
import { fight } from './doctrines-sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
const root = resolve(args.data || '..');
if (!args.out) throw Error('Supply --out=<fixture folder>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const rows = [];
const read = path => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
const regular = (stage, start) => read('updated300/restored/rebuilt-' + start + '/S' + (stage + 1) + '-1.json');
const store = new Map();
const memory = {
  getItem: key => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, value),
  removeItem: key => store.delete(key),
};
function save(label, p, run) {
  const text = exportSave(p, run ? exportRun(run) : null);
  const result = importSave(text, memory);
  assert.ok(result.ok, label + ' ' + result.reason);
  assert.deepEqual(result.profile.campaign, p.campaign);
  assert.deepEqual(result.profile.blueprints, p.blueprints);
  const token = decodeSyncToken(encodeSyncToken(null, p));
  assert.ok(token.ok);
  for (const raw of [token.profile, compactTransferProfile(p)]) {
    const checked = validateProfile(raw);
    assert.ok(checked.ok);
    assert.deepEqual(checked.value.campaign, p.campaign);
    assert.deepEqual(checked.value.blueprints, p.blueprints);
  }
  writeFileSync(resolve(out, label + '.json'), text);
  return result;
}
const fixtures = [
  [10, 's10', regular(10, 'no')], [80, 's80', regular(80, 'yes')],
  [200, 's200', regular(200, 'no')], [50, 's50-target', regular(50, 'no')],
  [200, 's200-v14', read('legacy-archive/stage200-gun26-seed1-debrief.json').profile],
  [200, 's200-collector', read('continuation/final/save.json').profile],
];
if (args.extended === 'yes') {
  fixtures.push([30, 's30', regular(30, 'no')], [90, 's90', regular(90, 'no')], [140, 's140', regular(140, 'yes')]);
}
for (const [stage, label, raw] of fixtures) {
  const start = validateProfile(raw);
  assert.ok(start.ok);
  const p = start.value;
  assert.ok(isRematchUnlocked(p, stage));
  p.campaign.selectedStage = stage;
  p.settings.expedition = 'stage_' + stage;
  if (!label.includes('collector') && !label.includes('v14')) {
    const id = getStageSpec(stage).advice?.doctrine || 'breach';
    assert.ok(configureDoctrine(p, { id, page: DOCTRINE_IDS.indexOf(id) }).ok);
    autoEquipBestGear(p);
    autoFillGemPage(p);
  }
  if (stage === 50) {
    assert.ok(setGemTarget(p, { affixId: 'gun_volley', minRarity: 'mythic' }).ok);
    assert.ok(!gemProgress(p).met);
  }
  const forecast = getRematchView(p, stage);
  assert.ok(forecast.unlocked && !forecast.claimed);
  if (stage === 50) assert.ok(forecast.reward.matched && forecast.reward.affixId === 'gun_volley');
  save(label + '-before', p);
  let last = null, capture = false, link = false;
  const hints = new Set();
  const active = label.includes('v14') ? 1 : 11;
  const fightId = 'rematch-sample-' + label + '-' + active;
  const result = fight(p, stage, active, 'balanced', {
    runId: fightId, rematch: true, check: true, guided: false, overdrive: false, abandonAt: 300,
    chooseCard(state, scores, picked) { if (!picked.length) return openingAdvice(state)?.index; },
    control(state) {
      const q = getRematchStatus(state);
      if (!q.active) {
        if (state.manualAim?.active) setManualAim(state, false);
        if (state.overdrive.charge >= state.overdrive.maxCharge) triggerOverdrive(state);
        return;
      }
      const a = q.active;
      if (a.duration - a.timeLeft < 1.8 || state.tick % 12) return;
      const preferred = a.offers[a.suggestedIndex ?? a.offers.findIndex(x => x.ready)];
      if (preferred) setManualAim(state, true, preferred.x, preferred.y);
    },
    observeTick(state) {
      if (state.phase === 'victory' || state.phase === 'defeat') last = state;
      const a = state.systems?.rematch?.active;
      if (!a) return;
      if (!capture && state.time - a.at >= .2 && state.phase === 'playing') {
        const reload = save(label + '-call', p, state);
        assert.deepEqual(getRematchStatus(reload.run), getRematchStatus(state));
        capture = true;
      }
      if (args.extended === 'yes' && !hints.has(a.wave) && (a.wave === 8 || a.wave === 18)
          && state.time - a.at >= .2 && state.phase === 'playing') {
        const suffix = a.wave === 8 ? '-next' : '-alert';
        const reload = save(label + suffix, p, state);
        assert.deepEqual(getRematchStatus(reload.run), getRematchStatus(state));
        hints.add(a.wave);
      }
      if (a.firstIndex !== null && !link && state.phase === 'playing') {
        const reload = save(label + '-link', p, state);
        assert.deepEqual(getRematchStatus(reload.run), getRematchStatus(state));
        link = true;
      }
    },
  });
  const receipt = last.settlement?.rematch;
  assert.ok(receipt && capture);
  if (result.result === 'victory' && receipt.isNew) {
    assert.deepEqual(receipt.reward, forecast.reward);
    const item = p.gems.bag.find(item => item.id === receipt.gemId);
    assert.equal(item.affixId, forecast.reward.affixId);
    assert.equal(item.rarity, forecast.reward.rarity);
    if (stage === 50) assert.ok(gemProgress(p).met);
  }
  const again = save(label + '-result', p, last);
  const after = structuredClone(again.profile);
  assert.deepEqual(settleRun(again.profile, again.run).rematch, receipt);
  assert.deepEqual(again.profile, after);
  save(label + '-after', p);
  if (result.result === 'victory') {
    assert.ok(enterEndless(again.run).ok);
    for (let n = 0; n < 120; ++n) step(again.run);
    assert.equal(getRematchStatus(again.run), null);
    const carried = save(label + '-endless', again.profile, again.run);
    settleRun(carried.profile, carried.run);
    assert.deepEqual(carried.profile, after);
  }
  const row = { stage, label, seed: active, result: result.result, time: result.duration, checks: result.checks, receipt };
  rows.push(row);
  console.log(label, result.result, receipt.saved, receipt.mastered, receipt.reward?.affixId, result.checks);
}
writeFileSync(resolve(out, 'index.json'), JSON.stringify(rows, null, 2));
