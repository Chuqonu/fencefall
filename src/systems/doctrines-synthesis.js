/**
 * Forecast batch counts only. A synthetic carry is an integer, never a
 * random gem. The player confirms the actual original IDs and final grade
 * counts before any inventory or RNG change.
 */
import { GEAR_SLOTS, RARITIES, clone } from '../shared.js';
import { GEM_BUCKET_ORDER, SYNTHESIS_COUNT, getGemBucketForAffix } from '../data/meta-catalog.js';
import { DOCTRINE_IDS } from '../data/doctrines.js';
import { sameQuote } from './doctrines-loadouts.js';

const fail = reason => ({ ok: false, reason });

function recommendReserves(profile, fit) {
  const out = new Set();
  const unlocked = profile.campaign?.highestCleared > 0 || profile.doctrines?.debriefed;
  for (const id of unlocked ? [null, ...DOCTRINE_IDS] : [null]) {
    const pageIndex = profile.doctrines?.routes?.[id]?.page ?? profile.gems.activePageIndex;
    const choice = fit.recommend(profile, { pageIndex }, id);
    if (!choice.ok) continue;
    for (const row of choice.changes) out.add(row.to);
  }
  return out;
}

function equipped(gems) {
  const worn = new Set();
  for (const page of gems.pages) {
    for (const b of GEM_BUCKET_ORDER) {
      for (const id of page.sockets[b]) if (id) worn.add(id);
    }
  }
  for (const slot of GEAR_SLOTS) {
    for (const id of gems.sockets?.[slot] || []) if (id) worn.add(id);
  }
  return worn;
}

export function hasLooseRecipe(profile) {
  const gems = profile.gems;
  if (gems.bag.length < SYNTHESIS_COUNT) return false;
  const worn = equipped(gems);
  const counts = {};
  for (const gem of gems.bag) {
    if (gem.locked || gem.pendingWash || gem.rarity === 'supreme' || worn.has(gem.id)) continue;
    const key = getGemBucketForAffix(gem.affixId) + ':' + gem.rarity;
    counts[key] = (counts[key] || 0) + 1;
    if (counts[key] >= SYNTHESIS_COUNT) return true;
  }
  return false;
}

export function createGemSynthesis(fit, synthesize) {
  function preview(profile, options = {}) {
    const gems = profile?.gems;
    if (!Array.isArray(gems?.bag) || !Array.isArray(gems?.pages)) return fail('invalidProfile');
    if (!options || typeof options !== 'object' || Array.isArray(options)) return fail('invalid_items');
    const { bucket = null, protectPlans = true, keepIds = [] } = options;
    if (bucket !== null && !GEM_BUCKET_ORDER.includes(bucket)) return fail('invalidBucket');
    if (typeof protectPlans !== 'boolean' || !Array.isArray(keepIds) || keepIds.length > gems.bag.length
        || new Set(keepIds).size !== keepIds.length) return fail('invalid_items');
    const keep = new Set(keepIds);
    const requested = gems.bag.filter((g) => keep.has(g.id)).map((g) => g.id);
    if (requested.length !== keep.size) return fail('invalid_items');

    const worn = equipped(gems);
    const plans = protectPlans ? recommendReserves(profile, fit) : new Set();
    const fixed = { equipped: 0, locked: 0, pending: 0, keep: 0, plans: 0, supreme: 0 };
    const groups = {};
    const byRarity = Object.fromEntries(RARITIES.map((r) => [r, { consumed: 0, retained: 0 }]));
    const reserveIds = [];
    const byBucket = Object.fromEntries(GEM_BUCKET_ORDER.map((b) => [b, 0]));
    let considered = 0;
    for (const gem of gems.bag) {
      const b = getGemBucketForAffix(gem.affixId);
      if (bucket && bucket !== b) continue;
      ++considered;
      if (gem.locked) ++fixed.locked;
      else if (gem.pendingWash) ++fixed.pending;
      else if (worn.has(gem.id)) ++fixed.equipped;
      else if (gem.rarity === 'supreme') ++fixed.supreme;
      else if (keep.has(gem.id) || plans.has(gem.id)) {
        ++fixed[keep.has(gem.id) ? 'keep' : 'plans'];
        reserveIds.push(gem.id);
      } else {
        const key = b + ':' + gem.rarity;
        (groups[key] ??= []).push(gem);
      }
    }

    // All original items are ahead of all generated ones, including
    // during cascading merges. A carry that survives is a real output.
    const consumedIds = [], proof = [];
    let count = 0, retainedCount = 0;
    for (const b of bucket ? [bucket] : GEM_BUCKET_ORDER) {
      let incoming = 0;
      for (const rarity of RARITIES) {
        const batch = groups[b + ':' + rarity] || [];
        const merges = rarity === 'supreme' ? 0 : Math.floor((batch.length + incoming) / SYNTHESIS_COUNT);
        const used = merges * SYNTHESIS_COUNT;
        const originals = Math.min(used, batch.length);
        const outputs = incoming - (used - originals);
        byRarity[rarity].consumed += originals;
        byRarity[rarity].retained += outputs;
        for (let i = 0; i < originals; i++) {
          const gem = batch[i];
          consumedIds.push(gem.id);
          proof.push([gem.id, gem.affixId, gem.rarity, gem.slot]);
        }
        count += merges;
        byBucket[b] += merges;
        retainedCount += outputs;
        incoming = merges;
      }
    }
    const protectedCount = Object.values(fixed).reduce((sum, n) => sum + n, 0);
    return {
      ...(count ? { ok: true } : fail(gems.bag.length ? 'insufficientGems' : 'emptyGems')),
      count, bucket, protectPlans, keepIds: requested, protected: fixed, protectedCount,
      availableCount: considered - protectedCount, consumedCount: consumedIds.length,
      retainedCount, byRarity, byBucket, consumedIds, reserveIds, proof,
    };
  }

  function apply(profile, options) {
    const current = preview(profile, options);
    if (!current.ok) return current;
    if (!sameQuote(options?.expected, current)) return fail('staleGems');
    const draft = clone({ ...profile, settlementLedger: {}, settledRuns: [] });
    const reserve = new Set(current.reserveIds);
    const originals = draft.gems.bag.slice();
    for (const gem of originals) if (reserve.has(gem.id)) gem.locked = true;
    const result = synthesize(draft, { bucket: current.bucket ?? undefined, all: true });
    if (!result.ok || result.count !== current.count) return fail('staleGems');
    const finalBag = new Set(draft.gems.bag);
    const retained = result.created.filter((gem) => finalBag.has(gem));
    const consumed = new Set(current.consumedIds);
    if (retained.length !== current.retainedCount
        || originals.some((g) => finalBag.has(g) === consumed.has(g.id))
        || RARITIES.some((r) => retained.filter((g) => g.rarity === r).length !== current.byRarity[r].retained)) {
      return fail('staleGems');
    }
    // Commit just the inventory delta and the exact generator continuation.
    // Other route bindings, page contents and locked originals stay intact.
    profile.gems.bag = profile.gems.bag.filter((g) => !consumed.has(g.id)).concat(retained);
    profile.gems.nextGemId = draft.gems.nextGemId;
    profile.metaRng = draft.metaRng;
    return { ...current, created: clone(retained) };
  }

  return { preview, apply };
}
