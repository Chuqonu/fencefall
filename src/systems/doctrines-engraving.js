/**
 * Apply an exact, fully reversible change to existing equipment. No part
 * is rolled, created, moved, or consumed by this action. Stats are computed
 * before and after with precisely the same code used to start a battle.
 */
import { GEAR_SLOTS, clone } from '../shared.js';
import { gearAffixSpec } from '../data/meta-catalog.js';
import { computeGearSetBonuses } from './runes.js';
import { getSavedGearRoutes, sameQuote } from './doctrines-loadouts.js';
import {
  IMPRINT_LIMIT, getImprintAccess, getImprintCatalog, validImprintedPart,
} from './doctrines-imprint.js';

const fail = reason => ({ ok: false, reason });
const occupied = bag => bag.reduce((sum, item) => sum + (item.imprint ? 1 : 0), 0);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,64}$/.test(value);

function partInfo(profile, item) {
  const setId = item.imprint?.setId ?? null;
  const index = item.imprint?.index ?? ((item.subAffixes?.length || 0) - 1);
  const sub = item.subAffixes?.[index];
  const nativeSetId = item.setId ?? null;
  const locked = item.locked === true;
  const reason = nativeSetId ? 'nativeGear' : locked ? 'itemLocked'
    : !['epic', 'legendary', 'mythic', 'supreme'].includes(item.rarity) || !gearAffixSpec(sub)
      ? 'imprintRarity' : null;
  return {
    itemId: item.id, slot: item.slot, rarity: item.rarity, nativeSetId,
    worn: profile.gear.equipped[item.slot] === item.id, locked, setId,
    index, subAffix: sub ? { ...sub } : null, routes: getSavedGearRoutes(profile, item.id),
    eligible: !reason, reason,
  };
}

export function getImprintView(profile) {
  const bag = profile?.gear?.bag;
  const limit = IMPRINT_LIMIT;
  if (!Array.isArray(bag) || !profile.gear.equipped) {
    return { unlocked: false, used: 0, limit, patterns: [], parts: [] };
  }
  const byId = new Map(bag.map((item) => [item.id, item]));
  const parts = [];
  for (const slot of GEAR_SLOTS) {
    const item = byId.get(profile.gear.equipped[slot]);
    if (item) parts.push(partInfo(profile, item));
  }
  for (const item of bag) {
    if (item.imprint && profile.gear.equipped[item.slot] !== item.id) parts.push(partInfo(profile, item));
  }
  const { counts, active } = computeGearSetBonuses(profile);
  const patterns = getImprintCatalog(profile).map((pattern) => ({
    ...pattern, count: counts[pattern.id] || 0,
    active2: active.some((pair) => pair.setId === pattern.id && pair.tier === 2),
    active4: active.some((pair) => pair.setId === pattern.id && pair.tier === 4),
  }));
  return { unlocked: patterns.some((p) => p.basic), used: occupied(bag), limit, patterns, parts };
}

function assignMark(item, setId, index) {
  if (setId === null) delete item.imprint;
  else item.imprint = { setId, index };
}

function project(profile, changes, field) {
  const map = new Map(changes.map((change) => [change.itemId, change]));
  const bag = profile.gear.bag.map((item) => {
    const change = map.get(item.id);
    if (!change) return item;
    const updated = { ...item };
    assignMark(updated, change[field], change.index);
    return updated;
  });
  return { ...profile, gear: { ...profile.gear, bag } };
}

export function createImprintActions(computeStats, previewLoadout) {
  function preview(profile, request) {
    const bag = profile?.gear?.bag;
    if (!Array.isArray(bag) || !profile.gear.equipped) return fail('invalidProfile');
    const { setId, itemIds } = request || {};
    if (!Array.isArray(itemIds) || !itemIds.length || itemIds.length > Math.max(1, bag.length)
        || new Set(itemIds).size !== itemIds.length) return fail('invalidImprint');
    for (const id of itemIds) if (!validId(id)) return fail('invalidImprint');
    if (setId !== null) {
      const access = getImprintAccess(profile, setId);
      if (!access) return fail('invalidImprint');
      if (!access.basic) return fail('imprintLocked');
    }
    const selected = new Set(itemIds);
    const parts = bag.filter((item) => selected.has(item.id));
    if (parts.length !== itemIds.length) return fail('itemNotFound');
    const used = occupied(bag);
    if (used > IMPRINT_LIMIT) return fail('invalidImprint');
    let nextUsed = used;
    const changes = [];
    const linked = new Set();
    for (const item of parts) {
      if (!validImprintedPart(item, profile)) return fail('invalidImprint');
      const info = partInfo(profile, item);
      if (info.reason) return fail(info.reason);
      if (info.setId === setId) continue;
      const from = info.setId;
      const to = setId;
      nextUsed += Number(to !== null) - Number(from !== null);
      changes.push({
        itemId: item.id, slot: item.slot, rarity: item.rarity, from, to,
        worn: info.worn, index: info.index, subAffix: info.subAffix, routes: info.routes,
      });
      for (const id of info.routes) linked.add(id);
    }
    if (nextUsed > IMPRINT_LIMIT) return fail('imprintLimit');
    if (!changes.length) return fail('already_optimal');
    const routes = [...linked];
    const proposed = project(profile, changes, 'to');
    const before = computeStats(profile);
    const after = computeStats(proposed);
    const impacts = [];
    for (const id of routes) {
      const a = previewLoadout(profile, { id });
      const b = previewLoadout(proposed, { id });
      if (!a.ok || !b.ok) return fail('invalidProfile');
      impacts.push({
        id, saved: a.saved, page: a.page, target: a.target, picks: a.picks,
        before: a.after.combatPower, after: b.after.combatPower, powerGain: b.after.combatPower - a.after.combatPower,
      });
    }
    return {
      ok: true, setId, itemIds: parts.map((part) => part.id), changes, routes, impacts,
      count: changes.length, used, nextUsed, limit: IMPRINT_LIMIT,
      before, after, powerGain: after.combatPower - before.combatPower,
      activeBefore: computeGearSetBonuses(profile).active,
      activeAfter: computeGearSetBonuses(proposed).active,
      equipped: { ...profile.gear.equipped },
      // Compact details only for selected components, so a reloaded save
      // with matching local IDs but different sub-affixes cannot be charged.
      proof: clone(parts.map((part) => [part.id, part.baseAtk, part.baseHp, part.subAffixes])),
    };
  }

  function commit(profile, changes, field) {
    const byId = new Map(profile.gear.bag.map((item) => [item.id, item]));
    for (const item of changes) assignMark(byId.get(item.itemId), item[field], item.index);
  }

  function apply(profile, request) {
    const quote = preview(profile, request);
    if (!quote.ok) return quote;
    if (!sameQuote(request.expected, quote)) return fail('staleGear');
    commit(profile, quote.changes, 'to');
    return {
      ok: true, count: quote.count, used: quote.nextUsed, powerGain: quote.powerGain,
      undo: quote,
    };
  }

  function checkUndo(profile, request) {
    const saved = request?.undo;
    if (saved?.ok !== true || !Array.isArray(saved.changes) || !saved.changes.length
        || saved.changes.length > IMPRINT_LIMIT || !Array.isArray(profile?.gear?.bag)) return fail('staleGear');
    const byId = new Map(profile.gear.bag.map((item) => [item.id, item]));
    for (const c of saved.changes) {
      const part = byId.get(c?.itemId);
      if (!part || part.locked || (part.imprint?.setId ?? null) !== c.to
          || (part.imprint && part.imprint.index !== c.index)
          || (c.from !== null && (typeof c.from !== 'string' || !getImprintAccess(profile, c.from)?.basic))) {
        return fail('staleGear');
      }
    }
    const prior = project(profile, saved.changes, 'from');
    const fresh = preview(prior, saved);
    if (!fresh.ok || !sameQuote(saved, fresh)) return fail('staleGear');
    return fresh;
  }

  function restore(profile, request) {
    const fresh = checkUndo(profile, request);
    if (!fresh.ok) return fresh;
    commit(profile, fresh.changes, 'from');
    return {
      ok: true, count: fresh.count, used: fresh.used,
      powerGain: fresh.before.combatPower - fresh.after.combatPower,
    };
  }

  function undoIds(profile, request) {
    const live = checkUndo(profile, request);
    return live.ok ? live.changes.map(c => c.itemId) : [];
  }

  return { preview, apply, restore, undoIds };
}
