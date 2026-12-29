// All inputs are newly generated fixtures or offline synthetic career outputs.
// Probability estimates condition on rejecting every unwanted paid roll.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createProfile } from '../src/state.js';
import {
  GEM_AFFIX_IDS, GEM_IMPORT_PAGE_LIMIT, createEmptyGemPageSockets,
  getGemAffixValue, getGemBucketForAffix, getGemWashCost,
} from '../src/data/meta-catalog.js';
import { configureDoctrine } from '../src/systems/doctrines.js';
import {
  createGemItem, equipGem, getGemWashPreview, washGem, getTargetWashOptions, applyTargetWash,
  getDoctrineRewardSources, isGemEquippedAnyPage, previewGemFit,
} from '../src/systems/progression.js';
import { validateProfile, exportSave } from '../src/storage.js';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.out) throw Error('Supply --out=<scratch output directory>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const write = (name, x) => writeFileSync(resolve(out, name + '.json'), JSON.stringify(x, null, 2));
function fixture(name, p) {
  const clean = validateProfile(p);
  assert.ok(clean.ok, name + ' ' + clean.reason);
  writeFileSync(resolve(out, name + '.json'), exportSave(clean.value, null));
}

function kit() {
  const p = createProfile('zh', { nowMs: 1700000000000 });
  p.metaRng = 227173;
  p.campaign.highestCleared = p.campaign.selectedStage = 300;
  for (let n = 1; n <= 300; ++n) {
    p.campaign.stars['stage_' + n] = 2;
    p.campaign.firstCleared['stage_' + n] = true;
  }
  for (const route of Object.values(p.doctrines.routes)) route.stages = [201, 202, 203];
  assert.ok(configureDoctrine(p, { id: 'guard', page: 0 }).ok);
  Object.assign(p.currencies, { coins: 45000, manuals: 768, blueprints: 768, wallMats: 768, washSolvent: 24 });
  p.currency = p.currencies.coins;
  return p;
}

const stone = (p, affixId, rarity = 'supreme', slot) => createGemItem(p, { affixId, rarity, slot });
function handTests() {
  const p = kit();
  while (p.gems.pages.length < GEM_IMPORT_PAGE_LIMIT) {
    p.gems.pages.push({ id: 'page_' + (p.gems.pages.length + 1), name: '', sockets: createEmptyGemPageSockets() });
  }
  const g = stone(p, 'skill_cdr', 'supreme', 'helmet');
  assert.ok(equipGem(p, 'helmet', 0, g.id).ok);
  assert.ok(equipGem(p, 'glyph', 0, g.id, 7).ok);
  const last = stone(p, 'gun_volley');
  const target = { affixId: 'thermo_pct_burn', minRarity: 'supreme' };
  const alone = getDoctrineRewardSources(p, target).wash.offer;
  assert.ok(alone.lastCopy && alone.gemId === last.id);
  fixture('single', p);
  const twin = stone(p, 'hit_max_hp'), equipped = stone(p, 'hit_max_hp');
  assert.ok(equipGem(p, 'quint', 1, equipped.id, 7).ok);
  const alternate = stone(p, 'skill_cdr');
  const offer = getDoctrineRewardSources(p, target).wash.offer;
  assert.ok(offer.gemId === twin.id && !offer.lastCopy && offer.affordable);
  fixture('duplicates', p);
  const preview = getGemWashPreview(p, alternate.id);
  assert.ok(washGem(p, alternate.id, { expected: preview, previewOnly: true, rng: () => 0 }).ok);
  alternate.locked = true;
  fixture('locked-pending', p);
  const clean = kit();
  const first = stone(clean, 'crit_rate', 'epic');
  assert.ok(equipGem(clean, 'mark', 0, first.id).ok);
  for (let i = 0; i < 5; ++i) stone(clean, 'crit_rate');
  const fit = previewGemFit(clean);
  assert.ok(fit.ok && fit.changes.some(c => c.from === first.id));
  fixture('before-undo', clean);
  return {
    single: alone, duplicates: offer, eighthPage: getGemWashPreview(p, g.id), protectedPending: alternate,
    beforeUndo: { id: first.id, changes: fit.changes },
  };
}

function rates() {
  const cases = [];
  for (const [from, to] of [
    ['skill_cdr', 'opening_draft'], ['crit_rate', 'ignore_resist'],
    ['wall_immunity', 'freeze_burn_stacks'], ['gun_volley', 'thermo_pct_burn'],
  ]) {
    const p = kit(), donor = stone(p, from);
    const quote = getGemWashPreview(p, donor.id);
    const { probability } = quote.options.find(x => x.affixId === to);
    const expected = getTargetWashOptions(p, donor.id).options.find(x => x.affixId === to);
    const exact = applyTargetWash(p, { gemId: donor.id, affixId: to, expected });
    assert.ok(exact.ok && exact.locked);
    const for90 = Math.ceil(Math.log(.1) / Math.log1p(-probability));
    cases.push({
      from, to, probability, for90, solvent90: for90 * quote.cost, expectedSolvent: quote.cost / probability,
      chanceInThree: 1 - (1 - probability) ** 3, guaranteed: exact.cost,
    });
  }
  return cases;
}

function audit(label, file) {
  const json = JSON.parse(readFileSync(resolve(file)));
  const check = validateProfile(json.profile ?? json);
  assert.ok(check.ok, label + ': ' + check.reason);
  const p = check.value;
  const pool = p.gems.bag.filter(g => g.rarity === 'supreme');
  const stars = pool.filter(g => getGemBucketForAffix(g.affixId) === 'quint');
  const spare = g => !g.locked && !g.pendingWash && !isGemEquippedAnyPage(p, g.id);
  const original = structuredClone(p);
  const rows = GEM_AFFIX_IDS.map(affixId => {
    const q = getDoctrineRewardSources(p, { affixId, minRarity: 'supreme' });
    const available = pool.filter(g => spare(g) && g.affixId !== affixId && getGemBucketForAffix(g.affixId) === q.bucket
      && getGemAffixValue(affixId, g.rarity) != null);
    const old = available[0];
    const offer = q.wash.offer;
    assert.equal(Boolean(old), Boolean(offer));
    const copies = g => pool.filter(x => x.affixId === g.affixId).length;
    const hasDuplicate = available.some(g => copies(g) >= 2);
    assert.ok(!hasDuplicate || !offer.lastCopy);
    return {
      affixId, missing: !q.ownedAtTier, bucket: q.bucket, affordable: Boolean(offer?.unlocked && offer?.affordable),
      donorCount: available.length, hasDuplicate, before: old?.affixId, after: offer?.oldAffixId,
      riskyBefore: old && copies(old) === 1, riskyAfter: Boolean(offer?.lastCopy),
      protectedCount: offer?.remainingAtTier ?? 0,
    };
  });
  assert.deepEqual(p, original);
  write('donors-' + label, rows);
  const solvent = p.currencies.washSolvent;
  return {
    label, stage: p.campaign.highestCleared, solvent, solventBudget: Math.floor(solvent / (3 * getGemWashCost('supreme'))),
    all: p.gems.bag.length, topGrade: pool.length, distinct: new Set(pool.map(g => g.affixId)).size,
    cores: stars.length, spareCores: stars.filter(spare).length, missing: rows.filter(x => x.missing).map(x => x.affixId),
    offered: rows.filter(x => x.donorCount).length, affordable: rows.filter(x => x.affordable).length,
    lastBefore: rows.filter(x => x.riskyBefore).length, lastAfter: rows.filter(x => x.riskyAfter).length,
  };
}

write('fixtures', handTests());
const summary = { rates: rates(), careers: [] };
if (args.careers) {
  for (const plan of ['yes', 'no']) {
    const dir = 'starter-' + plan;
    summary.careers.push(audit(dir, resolve(args.careers, dir, 'advised-42-profile.json')));
  }
}
if (args.full) summary.careers.push(audit('full', args.full));
write('summary', summary);
console.log(summary);
