/**
 * Returning players can save one set of part IDs per doctrine. These
 * bookmarks never own the items. Page, plan and branch choices continue
 * to come from the live doctrine, without a second copy in the save.
 */
import { GEAR_SLOTS, clone } from '../shared.js';
import { DOCTRINE_IDS, readDoctrines } from './doctrines.js';

const fail = (reason) => ({ ok: false, reason });
const gearMap = (source) => Object.fromEntries(GEAR_SLOTS.map((slot) => [slot, source[slot] ?? null]));
const sameGear = (a, b) => GEAR_SLOTS.every((slot) => a[slot] === b[slot]);

export function getSavedGearRoutes(profile, itemId) {
  if (typeof itemId !== 'string') return [];
  return DOCTRINE_IDS.filter((id) => {
    const parts = profile?.doctrines?.routes?.[id]?.gear;
    return parts && GEAR_SLOTS.some((slot) => parts[slot] === itemId);
  });
}

export function savedGearIds(profile) {
  const ids = new Set();
  for (const id of DOCTRINE_IDS) {
    const parts = profile?.doctrines?.routes?.[id]?.gear;
    if (parts) for (const slot of GEAR_SLOTS) if (parts[slot]) ids.add(parts[slot]);
  }
  return ids;
}

// Compare against a newly computed, bounded result. Object order may change
// during a save round trip. Never execute a supplied replacement or a stat
// payload, even if it claims to describe the right combat power.
export function sameQuote(expected, current) {
  if (expected === current) return true;
  if (!expected || !current || typeof current !== 'object' || typeof expected !== 'object'
      || Array.isArray(current) !== Array.isArray(expected)
      || (Array.isArray(current) && current.length !== expected.length)) return false;
  const keys = Object.keys(current);
  return keys.length === Object.keys(expected).length && keys.every((key) =>
    Object.hasOwn(expected, key) && sameQuote(expected[key], current[key]));
}

function validEquipped(source, byId) {
  return !!source && GEAR_SLOTS.every((slot) => source[slot] === null
    || (typeof source[slot] === 'string' && byId.get(source[slot])?.slot === slot));
}

function projected(profile, active, equipped, page) {
  return {
    ...profile,
    doctrines: { ...profile.doctrines, active },
    gear: { ...profile.gear, equipped },
    gems: { ...profile.gems, activePageIndex: page },
  };
}

function install(profile, active, equipped, page) {
  profile.doctrines.active = active;
  profile.gear.equipped = gearMap(equipped);
  profile.gems.activePageIndex = page;
}

// The stat functions are injected by progression.js so both the web bundle
// and the standalone simulator share the live combat calculation without a
// circular module dependency.
export function createLoadoutActions(stats, score) {
  function preview(profile, request) {
    const id = request?.id;
    if (!DOCTRINE_IDS.includes(id)) return fail('invalidDoctrine');
    if (!Array.isArray(profile?.gear?.bag) || !Array.isArray(profile.gems?.pages)) return fail('invalidProfile');
    const highest = profile.campaign?.highestCleared || 0;
    const byId = new Map(profile.gear.bag.map((part) => [part.id, part]));
    const dossier = readDoctrines(profile.doctrines, highest, byId);
    if (!dossier) return fail('invalidDoctrine');
    if (highest < 1 && !dossier.debriefed) return fail('doctrineLocked');
    if (!validEquipped(profile.gear.equipped, byId)) return fail('invalidProfile');
    const route = dossier.routes[id];
    const { active } = dossier;
    const previousPage = profile.gems.activePageIndex;
    const page = route.page ?? previousPage;
    if (!Number.isInteger(previousPage) || !profile.gems.pages[previousPage]?.sockets || !profile.gems.pages[page]?.sockets) {
      return fail('invalidPage');
    }
    const saved = route.gear ?? null;
    const equipped = gearMap(profile.gear.equipped);
    const next = gearMap(equipped);
    const missingSlots = [], emptySlots = [], replacements = [];
    if (saved) {
      for (const slot of GEAR_SLOTS) {
        const to = saved[slot];
        if (to === null) { emptySlots.push(slot); continue; }
        if (!byId.has(to)) { missingSlots.push(slot); continue; }
        const from = equipped[slot];
        if (to === from) continue;
        next[slot] = to;
        replacements.push({
          slot, from, to, fromScore: from === null ? -1 : score(byId.get(from), id),
          toScore: score(byId.get(to), id),
        });
      }
    }
    const canSave = GEAR_SLOTS.some((slot) => equipped[slot] !== null);
    const changesSaved = canSave && (!saved || !sameGear(equipped, saved));
    const routeChanged = active !== id;
    const pageChanged = previousPage !== page;
    const gearChanged = replacements.length;
    const applied = !!saved && !routeChanged && !pageChanged && !gearChanged;
    const before = stats(profile);
    const after = stats(projected({ ...profile, doctrines: dossier }, id, next, page));
    const plans = profile.blueprints?.targets;
    return {
      ok: true, id, active, routeId: id, hasSaved: !!saved, saved, equipped,
      canSave, changesSaved, applied, missingSlots, emptySlots, replacements,
      gearChanged, routeChanged, pageChanged, before, after,
      powerGain: after.combatPower - before.combatPower,
      page, linkedPage: route.page, previousPage,
      target: plans?.[id] ?? null, previousTarget: plans?.[active ?? 'standard'] ?? null,
      picks: route.picks,
      // Include page sockets so equal-stat swaps still invalidate a stale
      // confirmation. These details are never written to the profile.
      pageSockets: clone(profile.gems.pages[page].sockets),
      previousSockets: clone(profile.gems.pages[previousPage].sockets),
      imprints: clone(GEAR_SLOTS.map((slot) => [
        byId.get(equipped[slot])?.imprint ?? null, byId.get(saved?.[slot])?.imprint ?? null,
      ])),
    };
  }

  function change(profile, request, action) {
    const quote = preview(profile, request);
    if (!quote.ok) return quote;
    if (!sameQuote(request.expected, quote)) return fail('staleGear');
    const { id } = quote;
    if (action === 'save') {
      if (!quote.canSave) return fail('noSavedGear');
      if (!quote.changesSaved) return fail('already_optimal');
      if (!profile.doctrines) profile.doctrines = readDoctrines(undefined);
      profile.doctrines.routes[id].gear = gearMap(quote.equipped);
      return { ok: true, id, replaced: quote.hasSaved };
    }
    if (!quote.hasSaved) return fail('noSavedGear');
    if (action === 'delete') {
      delete profile.doctrines.routes[id].gear;
      return { ok: true, id };
    }
    if (quote.applied) return fail('already_optimal');
    const next = gearMap(quote.equipped);
    for (const { slot, to } of quote.replacements) next[slot] = to;
    install(profile, id, next, quote.page);
    return {
      ok: true, id, gearChanged: quote.gearChanged, powerGain: quote.powerGain,
      missingSlots: quote.missingSlots.slice(), undo: quote,
    };
  }

  function undoQuote(profile, request) {
    const undo = request?.undo;
    if (!undo?.ok || !undo.hasSaved || undo.applied || !DOCTRINE_IDS.includes(undo.id)
        || (undo.active !== null && !DOCTRINE_IDS.includes(undo.active))
        || profile?.doctrines?.active !== undo.id || profile.gems?.activePageIndex !== undo.page
        || !profile.gear?.equipped || !undo.equipped) return fail('staleGear');
    // Reconstruct the original preview from live items. Old parts may have
    // been salvaged or another piece manually changed in the meantime.
    const source = projected(profile, undo.active, undo.equipped, undo.previousPage);
    const quote = preview(source, { id: undo.id });
    if (!quote.ok || !sameQuote(undo, quote)) return fail('staleGear');
    const worn = gearMap(quote.equipped);
    for (const { slot, to } of quote.replacements) worn[slot] = to;
    if (!sameGear(profile.gear.equipped, worn)) return fail('staleGear');
    return quote;
  }

  function restore(profile, request) {
    const quote = undoQuote(profile, request);
    if (!quote.ok) return quote;
    install(profile, quote.active, quote.equipped, quote.previousPage);
    return { ok: true, id: quote.active, gearChanged: quote.gearChanged, powerGain: quote.before.combatPower - quote.after.combatPower };
  }

  return {
    preview, restore, canRestore: (p, r) => undoQuote(p, r).ok,
    save: (p, r) => change(p, r, 'save'),
    remove: (p, r) => change(p, r, 'delete'),
    apply: (p, r) => change(p, r, 'apply'),
  };
}
