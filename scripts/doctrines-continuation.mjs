// Live continuation from the 260-stage checkpoint. The same saved gear,
// plans and pages carry over. No level purchases or manual item edits.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOTAL_STAGES, CURRENCIES } from '../src/shared.js';
import { setManualAim, triggerOverdrive, setTargeting } from '../src/engine.js';
import { getStageSpec, highestUnlockedStage } from '../src/data/expeditions.js';
import { getFrontierTrial } from '../src/data/frontier.js';
import { setBlueprint } from '../src/systems/blueprints.js';
import { getFrontierObjective, getTrialFeats } from '../src/systems/frontier.js';
import { DOCTRINE_IDS, configureDoctrine } from '../src/systems/doctrines.js';
import {
  getImprintView, applyImprint, previewImprint, applyDoctrineLoadout, previewDoctrineLoadout,
  getTrialRewardPreview, claimStageKeyMilestone, claimChapterStarChest,
} from '../src/systems/progression.js';
import { exportSave, importSave, validateProfile } from '../src/storage.js';
import { compactTransferProfile, encodeSyncToken, decodeSyncToken } from '../src/account.js';
import { describe } from './doctrines-profile.mjs';
import { fight } from './doctrines-sim.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
const input = resolve(args.start || '../scratch/progression/imprint/earned/full.json');
const out = resolve(args.out || '../scratch/progression/continuation');
const through = Number(args.through || Math.min(300, TOTAL_STAGES));
const seed = Number(args.seed || 11);
const attempts = Number(args.attempts || 5);
const finish = args.finish === 'yes';
const complete = args.complete === 'yes' || finish;
const stripped = args.imprints === 'off';
assert.ok(Number.isInteger(seed) && Number.isInteger(attempts) && attempts > 0 && attempts <= 15);
assert.ok(Number.isInteger(through) && through >= 261 && through <= TOTAL_STAGES);
mkdirSync(out, { recursive: true });
const map = new Map();
const storage = {
  getItem: (key) => map.get(key) ?? null,
  setItem: (key, value) => map.set(key, value),
  removeItem: (key) => map.delete(key),
};
const opened = importSave(readFileSync(input, 'utf8'), storage);
assert.ok(opened.ok, opened.reason);
let profile = opened.profile;
assert.equal(profile.campaign.highestCleared, finish ? through : 260);
assert.equal(highestUnlockedStage(profile), finish ? Math.min(TOTAL_STAGES, through + 1) : 261);
assert.equal(getImprintView(profile).used, 18);
if (stripped) {
  const itemIds = getImprintView(profile).parts.map((part) => part.itemId);
  const expected = previewImprint(profile, { itemIds, setId: null });
  assert.ok(applyImprint(profile, { itemIds, setId: null, expected }).ok);
  assert.equal(getImprintView(profile).used, 0);
}
const initial = describe(profile);
const wallet = { ...profile.currencies };
const rows = [];
const checkpoints = [];
const missed = [];
const prefix = ['expansion', seed, finish ? 'final' : complete ? 'medals' : 'play'].join('-');

function checkpoint(stage) {
  const raw = exportSave(profile, null);
  const shadow = importSave(raw, storage);
  const token = decodeSyncToken(encodeSyncToken(null, profile));
  const compact = compactTransferProfile(profile);
  assert.ok(shadow.ok && token.ok && compact);
  for (const copy of [shadow.profile, token.profile, compact]) {
    const checked = validateProfile(copy);
    assert.ok(checked.ok);
    for (const key of ['campaign', 'doctrines', 'blueprints', 'currencies', 'gear', 'gems']) {
      assert.deepEqual(checked.value[key], profile[key]);
    }
  }
  const c = profile.campaign;
  const masks = Object.values(c.frontierFeats);
  const report = {
    stage, ...describe(profile), attempts: rows.length, seconds: Math.round(rows.reduce((n, r) => n + r.duration, 0)),
    defeats: rows.filter((r) => r.result === 'defeat').length,
    abandoned: rows.filter((r) => r.result === 'abandon').length,
    checks: rows.reduce((n, r) => n + r.checks, 0),
    stars: Object.values(c.stars).reduce((a, b) => a + b, 0),
    routes: DOCTRINE_IDS.map((id) => profile.doctrines.routes[id].stages.length),
    frontier: c.frontierMedals.length, trials: c.frontierTrials.length,
    honors: c.frontierTrials.length + masks.reduce((n, bits) => n + Number(!!(bits & 1)) + Number(!!(bits & 2)), 0),
    cards: Object.keys(profile.blueprints.mastered).length,
    balanceChange: Object.fromEntries(CURRENCIES.map((k) => [k, profile.currencies[k] - wallet[k]])),
    bytes: Buffer.byteLength(raw), compactBytes: Buffer.byteLength(JSON.stringify(compact)),
    paidIds: profile.settledRuns.length, compactIds: compact.settledRuns.length,
  };
  checkpoints.push(report);
  profile = shadow.profile;
  writeFileSync(resolve(out, 'results.json'), JSON.stringify({
    seed, through, complete, finish, stripped, initial, checkpoints, missed, rows,
  }));
  writeFileSync(resolve(out, 'save.json'), raw);
  console.log(stage, report.attempts, 'defeats', report.defeats, 'medals', report.routes.join('/'),
    'responses', report.frontier, 'honors', report.honors, 'missed', missed.length);
}

function controls(stage, trial, fallback) {
  let observed = null;
  let since = 0;
  return (state) => {
    if (state.tick % 15) return;
    const f = state.systems?.frontier;
    if (!f) return;
    const id = f.pulse?.id || f.link?.remainingId || f.flank?.id || f.salvo?.id || f.pilotId;
    const visible = (enemy) => enemy && enemy.hp > 0 && !enemy.dead && !enemy.burrowed && enemy.y > 0;
    const target = state.enemies.find((enemy) => visible(enemy) && enemy.id === id)
      || state.enemies.find((enemy) => visible(enemy)
        && (!finish || f.rule !== 'rail' || enemy.frontierDue)
        && (enemy.frontierPriority || enemy.frontierCarrier
        || (enemy.frontierRevealed === false && enemy.frontierDue > 0)));
    if (target?.id !== observed) {
      observed = target?.id;
      since = state.time;
    }
    setManualAim(state, !!target && state.time - since >= 0.35, target?.x, target?.y);
    if (!trial && !fallback) return;
    if (!state.manualAim.active && !(finish && f.rule === 'rail')) setTargeting(state, 'priority');
    const od = state.overdrive;
    if (od.activeTimer > 0 || od.charge < od.maxCharge) return;
    if (trial && od.uses >= ({ 220: 4, 240: 3, 260: 6, 290: 4 })[stage]) return;
    if (f.rule === 'rail' && !state.enemies.some((e) =>
      visible(e) && e.frontierCarrier && e.frontierDue > state.time && e.frontierDue - state.time < (finish ? 0.7 : 1.8))) return;
    if (f.rule === 'tide' && (!f.tideAt || f.tideAt - state.time > 2)) return;
    if (f.rule === 'siege' && (!f.flank || f.flank.until - state.time > 1.5)) return;
    if (f.rule === 'tether' && !f.link) return;
    if (f.rule === 'beacon' && !target) return;
    triggerOverdrive(state);
  };
}

function play(stage, id, n, kind) {
  const trial = kind === 'trial';
  const challenge = kind !== 'campaign';
  const expected = previewDoctrineLoadout(profile, { id });
  assert.ok(expected.hasSaved);
  if (!expected.applied) assert.ok(applyDoctrineLoadout(profile, { id, expected }).ok);
  if (n >= 2) assert.ok(configureDoctrine(profile, { id, picks: [n % 2, (n + 1) % 2, 1, n % 2] }).ok);
  const key = (seed + stage * 997 + n * 1000003 + (trial ? 50000003 : 0)) >>> 0;
  const runId = [prefix, kind, stage, id, n].join('-');
  const forecast = trial ? getTrialRewardPreview(profile, stage) : null;
  const railPlan = finish && trial && stage === 290;
  const previous = profile.blueprints.targets[id];
  if (railPlan) assert.ok(setBlueprint(profile, { id: n % 2 ? 'gun_electro_bullet' : 'gun_cryo_bullet' }).ok);
  const secondChance = kind === 'objective' || (trial && n !== 3);
  const live = {};
  assert.ok(!profile.settledRuns.includes(runId));
  const row = fight(profile, stage, key, n % 2 === 0 ? 'balanced' : id, {
    runId, trial, guided: kind === 'medal', check: true, focus: railPlan || n > 1, abandonAt: 360,
    overdrive: !secondChance,
    control: challenge ? controls(stage, secondChance && trial, secondChance) : undefined,
    observeTick: challenge ? (state) => {
      if (state.phase !== 'victory') return;
      live.objective = getFrontierObjective(state);
      if (trial) live.feats = getTrialFeats(state);
    } : undefined,
  });
  if (railPlan) {
    row.tracked = profile.blueprints.targets[id];
    assert.ok(setBlueprint(profile, { id: previous }).ok);
  }
  if (trial) {
    assert.equal(row.trial.isNew, row.result === 'victory' && !forecast.claimed);
    if (row.trial.isNew) {
      assert.equal(row.trial.affixId, row.medal ? forecast.withMedalAffixId : forecast.affixId);
    } else assert.equal(row.trial.gemId, null);
  }
  assert.ok(validateProfile(profile).ok);
  rows.push({ ...row, ...live, kind, attempt: n + 1 });
  return row;
}

for (let stage = 261; !finish && stage <= through; stage++) {
  assert.ok(highestUnlockedStage(profile) >= stage);
  const primary = getStageSpec(stage).advice.doctrine;
  const order = [primary, ...DOCTRINE_IDS.filter((id) => id !== primary)];
  for (const id of complete ? order : [primary]) {
    const goal = () => complete ? profile.doctrines.routes[id].stages.includes(stage)
      : profile.campaign.highestCleared >= stage;
    for (let n = 0; n < attempts && !goal(); n++) play(stage, complete ? id : order[n % order.length], n, complete ? 'medal' : 'campaign');
    if (!goal()) missed.push({ stage, id });
  }
  if (profile.campaign.highestCleared < stage) {
    checkpoint(stage);
    break;
  }
  if (complete) {
    for (let n = 0; n < attempts && !profile.campaign.frontierMedals.includes(stage); n++) {
      play(stage, order[n % order.length], n, 'objective');
    }
    if (!profile.campaign.frontierMedals.includes(stage)) missed.push({ stage, id: 'objective' });
  }
  if (stage % 5 === 0) assert.ok(claimStageKeyMilestone(profile, stage).ok);
  if (stage % 10 === 0) {
    for (const count of [10, 20, 30]) claimChapterStarChest(profile, stage / 10 - 1, count);
  }
  if (stage % 5 === 0 || stage === through) checkpoint(stage);
}
if (complete && profile.campaign.highestCleared >= through) {
  for (let stage = 210; stage <= through; stage += 10) {
    const trial = getFrontierTrial(stage);
    const mastered = () => profile.campaign.frontierFeats[stage] === 3;
    if (!trial || mastered()) continue;
    const order = [trial.doctrine, ...DOCTRINE_IDS.filter((id) => id !== trial.doctrine)];
    for (let n = 0; n < attempts && !mastered(); n++) play(stage, order[n % order.length], n, 'trial');
    if (!mastered()) missed.push({ stage, id: 'trial', mask: profile.campaign.frontierFeats[stage] || 0 });
  }
  checkpoint(through);
}
if (missed.length) process.exitCode = 1;
