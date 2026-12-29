// Exchange an existing affix, never generate an extra one. Only loose,
// standard-grade spare parts qualify. Both pieces and the original rolls
// are retained. The last exchange can be undone in the same session.
import { GEAR_SLOTS, TOTAL_STAGES, clone } from '../shared.js';
import { RARITY_INDEX, gearAffixSpec } from '../data/meta-catalog.js';
import { savedGearIds, sameQuote } from './doctrines-loadouts.js';
import { computeGearSetBonuses } from './runes.js';

export const EXCHANGE_RULES = Object.freeze({
  mythic: Object.freeze({ stage: 240, coins: 120000, blueprints: 360, forgingStones: 90 }),
  supreme: Object.freeze({ stage: 260, coins: 350000, blueprints: 720, forgingStones: 180 }),
});
const fail = reason => ({ ok: false, reason });
const validIndex = n => Number.isInteger(n) && n >= 0 && n < 3;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(id);
const affixes = item => item.subAffixes.map(a => ({ id: a.id, stat: a.stat, value: a.value }));
const gearProof = item => ({
  itemId: item.id, slot: item.slot, rarity: item.rarity, tier: item.tier, locked: !!item.locked,
  native: item.setId ?? null, imprint: item.imprint ?? null,
  baseAtk: item.baseAtk, baseHp: item.baseHp, affixes: affixes(item),
});

function inspect(profile, options, limit) {
  const gear = profile?.gear;
  if (!Array.isArray(gear?.bag) || !gear.equipped || !profile.currencies
      || typeof gear.equipped !== 'object' || Array.isArray(gear.equipped)
      || !Number.isInteger(profile.campaign?.highestCleared) || profile.campaign.highestCleared < 0
      || profile.campaign.highestCleared > TOTAL_STAGES) return fail('invalidProfile');
  if (!options || typeof options !== 'object' || Array.isArray(options)) return fail('invalidExchange');
  if (gear.bag.some(item => !validId(item?.id)) || (profile.settledRuns && !Array.isArray(profile.settledRuns))) {
    return fail('invalidProfile');
  }
  const { keepIds = [] } = options;
  const byId = new Map(gear.bag.map(g => [g?.id, g]));
  if (byId.size !== gear.bag.length || !Array.isArray(keepIds) || keepIds.length > gear.bag.length
      || new Set(keepIds).size !== keepIds.length || !keepIds.every(id => validId(id) && byId.has(id))) return fail('invalid_items');
  const keys = ['coins', 'blueprints', 'forgingStones'];
  if (!keys.every(k => Number.isSafeInteger(profile.currencies[k]) && profile.currencies[k] >= 0
      && profile.currencies[k] <= limit)) return fail('invalidProfile');
  return {
    ok: true, byId, routeId: profile.doctrines?.active ?? null, highest: profile.campaign.highestCleared,
    reserved: new Set(keepIds), saved: savedGearIds(profile), equipped: new Set(Object.values(gear.equipped)),
  };
}

function protection(item, state, undo = false) {
  if (!item || !validId(item.id)) return 'itemNotFound';
  if (!Object.hasOwn(EXCHANGE_RULES, item.rarity)) return 'exchangeRarity';
  if (!undo && item.locked) return 'itemLocked';
  if (item.setId) return 'nativeGear';
  if (item.imprint) return 'itemImprinted';
  if (state.equipped.has(item.id)) return 'itemEquipped';
  if (state.saved.has(item.id)) return 'itemSaved';
  if (state.reserved.has(item.id)) return 'itemProtected';
  // Legacy custom rolls stay usable unchanged. Never normalize them by
  // accident or transfer a nonstandard multiplier to another piece.
  const tier = RARITY_INDEX[item.rarity];
  const mods = item.subAffixes;
  if (item.tier !== 1 || !GEAR_SLOTS.includes(item.slot) || !Array.isArray(mods) || mods.length !== 3
    || !mods.every(a => {
      const spec = gearAffixSpec(a);
      return spec && spec.id === a.id && spec.values[tier] === a.value;
    }) || new Set(mods.map(a => a.stat)).size !== 3) return 'nonstandardGear';
  return null;
}

function bill(profile, state, rarity) {
  const { stage: unlockStage, ...cost } = EXCHANGE_RULES[rarity];
  const c = profile.currencies;
  const unlocked = state.highest >= unlockStage;
  const shortage = c.coins < cost.coins ? 'insufficientCoins'
    : c.blueprints < cost.blueprints ? 'insufficientBlueprints'
      : c.forgingStones < cost.forgingStones ? 'insufficientForgingStones' : null;
  return {
    routeId: state.routeId, unlockStage, unlocked, cost, affordable: !shortage,
    reason: unlocked ? shortage : 'exchangeLocked',
  };
}

function transfer(a, i, b, j) {
  const given = a.subAffixes[i], received = b.subAffixes[j];
  if (a.subAffixes.some(mod => mod.stat === received.stat)
    || b.subAffixes.some(mod => mod.stat === given.stat)) return null;
  const move = (item, index, incoming) => {
    const copy = affixes(item);
    copy[index] = { ...incoming };
    return { ...item, subAffixes: copy };
  };
  return [move(a, i, received), move(b, j, given)];
}

function tryOn(profile, item) {
  const gear = profile.gear;
  const equipped = { ...gear.equipped, [item.slot]: item.id };
  const ids = new Set(Object.values(equipped));
  const bag = gear.bag.filter(other => ids.has(other.id) && other.id !== item.id).concat(item);
  return { ...profile, gear: { ...gear, bag, equipped } };
}

export function createGearExchange({ stats, score, debit, credit, limit }) {
  // Keep the refund authority here, never in a mutable UI receipt or old
  // export. Reload commits the swap; another successful swap supersedes it.
  const recent = new WeakMap();
  let serial = 0;

  // One scan for the entire parts inventory. Two valid rows with
  // different sets of three stats have at least one legal exchange.
  function inventory(profile, request = {}) {
    const view = inspect(profile, request, limit);
    if (!view.ok) return view;
    const groups = new Map();
    const byItem = new Map();
    const items = [];
    for (const item of profile.gear.bag) {
      const problem = protection(item, view);
      const row = { itemId: item.id, slot: item.slot, rarity: item.rarity, donorCount: 0 };
      items.push(row);
      if (problem) { row.reason = problem; continue; }
      const key = item.slot + '/' + item.rarity;
      const signature = item.subAffixes.map(a => a.id).sort().join('/');
      const group = groups.get(key) || { count: 0, same: new Map() };
      ++group.count;
      group.same.set(signature, 1 + (group.same.get(signature) || 0));
      groups.set(key, group);
      byItem.set(row, { group, signature });
    }
    let available = 0, ready = 0;
    for (const [row, { group, signature }] of byItem) {
      Object.assign(row, bill(profile, view, row.rarity));
      row.donorCount = group.count - group.same.get(signature);
      if (!row.donorCount) { if (row.unlocked) row.reason = 'noExchange'; }
      else {
        ++available;
        if (!row.reason) ++ready;
      }
    }
    return { ok: true, routeId: view.routeId, available, ready, items };
  }

  function options(profile, itemId, request = {}) {
    const view = inspect(profile, request, limit);
    if (!view.ok) return view;
    const item = view.byId.get(itemId);
    const reason = protection(item, view);
    if (reason) return fail(reason);
    const base = score(item, view.routeId);
    const donors = [], blocked = {};
    const choicesByStat = new Map();
    const scores = new Map();
    function estimate(part, index, incoming) {
      const roll = part.subAffixes.slice();
      roll[index] = incoming;
      // Equal-quality canonical rolls are identical. Preserve the index
      // order for rounding and keep custom base stats distinct.
      const key = [part.baseAtk, part.baseHp, roll[0].id, roll[1].id, roll[2].id].join('/');
      if (!scores.has(key)) scores.set(key, score({ ...part, subAffixes: roll }, view.routeId));
      return scores.get(key);
    }
    let count = 0;
    for (const other of profile.gear.bag) {
      if (other.id === item.id || other.slot !== item.slot || other.rarity !== item.rarity) continue;
      const lock = protection(other, view);
      if (lock) {
        blocked[lock] = (blocked[lock] || 0) + 1;
        continue;
      }
      const choices = [], source = score(other, view.routeId);
      for (let index = 0; index < 3; ++index) {
        const given = item.subAffixes[index];
        if (other.subAffixes.some(a => a.stat === given.stat)) continue;
        for (let donorIndex = 0; donorIndex < 3; ++donorIndex) {
          const incoming = other.subAffixes[donorIndex];
          if (item.subAffixes.some(a => a.stat === incoming.stat)) continue;
          const key = index + '/' + incoming.id;
          const gain = estimate(item, index, incoming) - base;
          const donorGain = estimate(other, donorIndex, given) - source;
          const choice = { itemId, index, donorId: other.id, donorIndex, gain, donorGain };
          choices.push(choice);
          const row = choicesByStat.get(key);
          if (row) {
            ++row.donorCount;
            // Preserve the highest-scoring alternatives by default. The
            // player may select any other compatible donor for this effect.
            if (source < row.donorScore) {
              row.choice = choice;
              row.donorScore = source;
            }
          } else {
            choicesByStat.set(key, {
              index, affixId: incoming.id, stat: incoming.stat, value: incoming.value,
              donorCount: 1, gain, choice, donorScore: source,
            });
          }
          ++count;
        }
      }
      if (choices.length) {
        choices.sort((a, b) => b.gain - a.gain || b.donorGain - a.donorGain);
        donors.push({ item: gearProof(other), score: source, choices });
      } else blocked.duplicateAffix = (blocked.duplicateAffix || 0) + 1;
    }
    donors.sort((a, b) => b.choices[0].gain - a.choices[0].gain || b.score - a.score);
    const price = bill(profile, view, item.rarity);
    const alternatives = [...choicesByStat.values()].sort((a, b) =>
      a.index - b.index || b.gain - a.gain || b.donorCount - a.donorCount);
    return {
      ...price, ok: !!count, item: gearProof(item), score: base, count, blocked, donors, alternatives,
      reason: !count && price.unlocked ? 'noExchange' : price.reason,
    };
  }

  function preview(profile, request) {
    const view = inspect(profile, request, limit);
    if (!view.ok) return view;
    const { itemId, donorId, index, donorIndex } = request;
    if (itemId === donorId || !validIndex(index) || !validIndex(donorIndex)) return fail('invalidExchange');
    const a = view.byId.get(itemId), b = view.byId.get(donorId);
    const lock = protection(a, view) || protection(b, view);
    if (lock) return fail(lock);
    if (a.slot !== b.slot || a.rarity !== b.rarity) return fail('exchangeMismatch');
    const pair = transfer(a, index, b, donorIndex);
    if (!pair) return fail('duplicateAffix');
    const projected = tryOn(profile, pair[0]);
    const current = stats(profile);
    const currentSets = computeGearSetBonuses(profile).active;
    const wornSets = computeGearSetBonuses(projected).active;
    const lostSets = currentSets.filter(old => !wornSets.some(next => next.setId === old.setId && next.tier === old.tier));
    function comparison(item, next) {
      const before = stats(tryOn(profile, item)), after = stats(tryOn(profile, next));
      return {
        item: gearProof(item), next: affixes(next),
        score: score(item, view.routeId), nextScore: score(next, view.routeId),
        before, after, powerGain: after.combatPower - before.combatPower,
        vsWorn: after.combatPower - current.combatPower,
      };
    }
    return {
      ok: true, itemId, index, donorId, donorIndex, ...bill(profile, view, a.rarity),
      current, currentSets, wornSets, lostSets,
      left: comparison(a, pair[0]), right: comparison(b, pair[1]),
    };
  }

  function apply(profile, request) {
    const quote = preview(profile, request);
    if (!quote.ok) return quote;
    if (quote.reason) return fail(quote.reason);
    if (!sameQuote(request.expected, quote)) return fail('staleExchange');
    const pair = [quote.left, quote.right];
    const target = pair.map(row => profile.gear.bag.find(item => item.id === row.item.itemId));
    for (const [key, n] of Object.entries(quote.cost)) debit(profile, key, n);
    for (const [i, item] of target.entries()) {
      item.subAffixes = clone(pair[i].next);
      item.locked = true;
    }
    const undo = { serial: ++serial, itemId: quote.itemId, donorId: quote.donorId };
    recent.set(profile, {
      undo: { ...undo }, cost: { ...quote.cost }, runs: profile.totalRuns,
      last: profile.settledRuns?.at(-1), before: pair.map(row => clone(row.item.affixes)),
      after: target.map(gearProof),
    });
    return { ...quote, locked: true, undo };
  }

  function restore(profile, request) {
    const stored = recent.get(profile);
    if (!stored || !sameQuote(stored.undo, request?.undo) || !Array.isArray(profile.settledRuns) || stored.runs !== profile.totalRuns
        || stored.last !== profile.settledRuns?.at(-1)) return fail('staleExchange');
    const view = inspect(profile, request, limit);
    if (!view.ok) return view;
    const pair = stored.after.map(old => view.byId.get(old.itemId));
    for (const [i, item] of pair.entries()) {
      const reason = protection(item, view, true);
      if (['itemEquipped', 'itemSaved', 'itemProtected'].includes(reason)) return fail(reason);
      if (reason || !sameQuote(stored.after[i], gearProof(item))) return fail('staleExchange');
    }
    for (const [key, n] of Object.entries(stored.cost)) {
      if (profile.currencies[key] > limit - n) return fail('refundOverflow');
    }
    recent.delete(profile);
    for (const [i, item] of pair.entries()) {
      item.subAffixes = stored.before[i];
      item.locked = false;
    }
    for (const [key, n] of Object.entries(stored.cost)) credit(profile, key, n);
    return { ok: true, ...stored.undo, refunded: { ...stored.cost } };
  }

  function pending(profile) {
    const state = recent.get(profile);
    if (!state || !Array.isArray(profile.settledRuns) || state.runs !== profile.totalRuns || state.last !== profile.settledRuns.at(-1)
        || !Array.isArray(profile.gear?.bag)) return [];
    const byId = new Map(profile.gear.bag.map(item => [item.id, item]));
    for (const old of state.after) {
      const item = byId.get(old.itemId);
      if (!Array.isArray(item?.subAffixes) || !item.subAffixes.every(a => gearAffixSpec(a))
          || !sameQuote(old, gearProof(item))) return [];
    }
    return state.after.map(item => item.itemId);
  }

  return { inventory, options, preview, apply, restore, pending };
}
