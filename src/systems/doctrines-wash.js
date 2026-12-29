// Read-only wash quotes. A normal roll and its odds always consume this same
// pool. Querying it cannot advance the loot generator or reserve a donor.
import {
  GEM_AFFIXES, GEM_BUCKET_ORDER, GEM_IMPORT_PAGE_LIMIT, RARITY_INDEX,
  getEligibleGemAffixesByBucket, getGemAffixValue, getGemBucketForAffix, getGemWashCost,
} from '../data/meta-catalog.js';

export function washKeep(bag, options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return null;
  const { keepIds = [] } = options;
  if (!Array.isArray(keepIds) || keepIds.length > bag.length) return null;
  const keep = new Set(keepIds);
  if (keep.size !== keepIds.length) return null;
  if (keep.size) {
    const byId = new Set(bag.map(g => g?.id));
    for (const id of keep) if (typeof id !== 'string' || !byId.has(id)) return null;
  }
  return keep;
}

// Include equipped and locked copies: they remain usable in a build. Pending
// choices still exist in inventory but are unreliable as the only spare.
export function countWashCopies(bag) {
  const byAffix = new Map();
  for (const gem of bag) {
    if (!gem) continue;
    const values = byAffix.get(gem.affixId) || [];
    const i = RARITY_INDEX[gem.rarity];
    if (!Number.isInteger(i)) continue;
    values[i] ??= { all: 0, pending: 0 };
    ++values[i].all;
    if (gem.pendingWash) ++values[i].pending;
    byAffix.set(gem.affixId, values);
  }
  return (gem) => {
    const values = byAffix.get(gem.affixId) || [];
    const tier = RARITY_INDEX[gem.rarity];
    let ownedAtTier = 0, pendingAtTier = 0;
    for (let i = tier; i < values.length; i++) {
      ownedAtTier += values[i]?.all || 0;
      pendingAtTier += values[i]?.pending || 0;
    }
    const remainingAtTier = Math.max(0, ownedAtTier - 1);
    const stableSameTier = (values[tier]?.all || 0) - (values[tier]?.pending || 0);
    return {
      ownedAtTier, remainingAtTier, pendingAtTier, lastCopy: !remainingAtTier, stableSameTier,
    };
  };
}

export function preferWashSpare(bag) {
  const count = countWashCopies(bag);
  const scores = new Map();
  function rank(gem) {
    if (!scores.has(gem.id)) {
      const copies = count(gem);
      // Keep the cheapest eligible quality. Among equals, preserve the last
      // copy of an effect, then prefer the largest same-grade duplicate pile.
      const stable = copies.remainingAtTier - copies.pendingAtTier;
      scores.set(gem.id, { stable: Number(stable > 0), n: copies.stableSameTier, total: stable });
    }
    return scores.get(gem.id);
  }
  return (a, b) => RARITY_INDEX[a.rarity] - RARITY_INDEX[b.rarity]
    || rank(b).stable - rank(a).stable || rank(b).n - rank(a).n || rank(b).total - rank(a).total;
}

export function randomWashPreview(profile, gemId, options, findLegacy, limit) {
  const reject = (reason) => ({ ok: false, reason, options: [] });
  const bag = profile?.gems?.bag, presets = profile?.gems?.pages;
  if (!Array.isArray(bag) || !Array.isArray(presets) || !presets.length
      || presets.length > GEM_IMPORT_PAGE_LIMIT) return reject('invalidProfile');
  const gem = bag.find(g => g?.id === gemId);
  if (!gem) return reject('gemNotFound');
  if (gem.pendingWash) return reject('pendingWash');
  if (gem.locked) return reject('gemLocked');
  const keep = washKeep(bag, options);
  if (!keep) return reject('invalidKeepIds');
  if (keep.has(gemId)) return reject('gemProtected');
  if (!Object.hasOwn(GEM_AFFIXES, gem.affixId) || getGemAffixValue(gem.affixId, gem.rarity) == null) return reject('invalidProfile');
  if (RARITY_INDEX[gem.rarity] < RARITY_INDEX.epic) return reject('rarityTooLow');
  const cost = getGemWashCost(gem.rarity);
  const available = profile.currencies?.washSolvent;
  if (!Number.isSafeInteger(available) || available < 0 || available > limit) return reject('invalidProfile');
  const affordable = available >= cost;
  const bucket = getGemBucketForAffix(gem.affixId);
  const pages = [];
  for (let i = 0; i < presets.length; i++) {
    const sockets = presets[i]?.sockets;
    if (GEM_BUCKET_ORDER.some(key => Array.isArray(sockets?.[key]) && sockets[key].includes(gemId))) pages.push(i);
  }
  const legacySlot = findLegacy(profile, gemId)?.slot ?? null;
  const blocked = new Set([gem.affixId]);
  if (legacySlot) {
    const used = profile.gems.sockets[legacySlot];
    for (const other of bag) if (other && used.includes(other.id)) blocked.add(other.affixId);
  }
  const pool = getEligibleGemAffixesByBucket(bucket, gem.rarity).filter(a =>
    !blocked.has(a.id) && (!legacySlot || a.eligibleSlots.includes(legacySlot)));
  const total = pool.reduce((sum, a) => sum + (a.weight ?? 1), 0);
  if (!pool.length || total <= 0) return reject('noAlternativeAffix');
  return {
    ok: true, gemId, bucket, rarity: gem.rarity, oldAffixId: gem.affixId, oldValue: gem.value,
    cost, available, affordable, reason: affordable ? null : 'insufficientWashSolvent', pages, legacySlot,
    ...countWashCopies(bag)(gem),
    options: pool.map(a => ({
      affixId: a.id, value: getGemAffixValue(a.id, gem.rarity), weight: a.weight ?? 1,
      probability: (a.weight ?? 1) / total,
    })),
  };
}
