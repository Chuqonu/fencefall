// Candidate search is bounded by six slots, not the number of possible
// full outfits. The final eligibility check always uses real combat stats.
import { GEAR_SLOTS } from '../shared.js';
import { computeGearSetBonuses } from './runes.js';
import { activeGearAffixes, getImprintAccess } from './doctrines-imprint.js';

function kept(before, after) {
  return before.every((old) => after.some((next) => next.setId === old.setId && next.tier === old.tier));
}

function constraints(profile, active) {
  const tier = new Map();
  for (const effect of active) tier.set(effect.setId, Math.max(effect.tier, tier.get(effect.setId) || 0));
  const tags = new Map();
  let scale = 1;
  // At most three 2-piece effects can coexist, so there are at most
  // 3 × 3 × 3 = 27 counters, regardless of bag size.
  for (const [id, n] of tier) {
    const access = getImprintAccess(profile, id);
    const nativeOnly = n === 4 ? !access?.advanced : !access?.basic;
    tags.set(id, { n, scale, nativeOnly });
    scale *= n + 1;
  }
  function tag(item) {
    const row = tags.get(item?.setId || item?.imprint?.setId);
    return row?.nativeOnly && !item?.setId ? null : row;
  }
  function add(code, item) {
    const mark = tag(item);
    if (!mark || Math.floor(code / mark.scale) % (mark.n + 1) === mark.n) return code;
    return code + mark.scale;
  }
  return { tag, add, target: scale - 1 };
}

const byScore = (a, b) => b.score - a.score || b.estimate - a.estimate || a.count - b.count;
function shortlist(records, limit) {
  records.sort(byScore);
  const efficient = [];
  let strength = -Infinity;
  for (const record of records) {
    if (record.estimate <= strength) continue;
    strength = record.estimate;
    efficient.push(record);
  }
  if (efficient.length <= limit) return efficient;
  return Array.from({ length: limit }, (_, i) =>
    efficient[Math.round(i * (efficient.length - 1) / (limit - 1))]);
}

function projectItem(stats, item, sign) {
  if (!item) return;
  stats.baseAtk += sign * (item.baseAtk || 0);
  stats.wallMaxHp += sign * (item.baseHp || 0);
  for (const sub of activeGearAffixes(item)) {
    if (!sub || typeof sub.stat !== 'string') continue;
    if (sub.stat.startsWith('elem_')) stats.elemDmg[sub.stat.slice(5)] += sign * sub.value;
    else if (typeof stats[sub.stat] === 'number') stats[sub.stat] += sign * sub.value;
  }
}

// Only used for keeping promising partial combinations. Projection ignores
// newly activated set bonuses, which are recomputed from the complete set.
function expectedGain(before, current, item, power) {
  const stats = { ...before, elemDmg: { ...before.elemDmg } };
  projectItem(stats, current, -1);
  projectItem(stats, item, 1);
  stats.critChance = Math.min(1, stats.critChance);
  return power(stats, 0) - power(before, 0);
}

function activeStones(profile) {
  const page = profile.gems?.pages?.[profile.gems?.activePageIndex];
  if (!page?.sockets || !Array.isArray(profile.gems.bag)) return profile.gems;
  const ids = new Set(Object.values(page.sockets).flat());
  return { ...profile.gems, bag: profile.gems.bag.filter((item) => ids.has(item.id)) };
}

export function createGearPlanner(computeStats, score, power) {
  function plan(profile, slots, mode) {
    const routeId = profile.doctrines?.active ?? null;
    const gear = profile.gear;
    const byId = new Map(gear.bag.filter(Boolean).map((item) => [item.id, item]));
    const before = computeStats(profile);
    const activeBefore = computeGearSetBonuses(profile).active;
    const loadout = GEAR_SLOTS.map((slot) => byId.get(gear.equipped[slot]) || null);
    const columns = [];
    const columnBySlot = new Map();
    for (const [index, slot] of GEAR_SLOTS.entries()) {
      if (!slots.includes(slot)) continue;
      const current = loadout[index];
      const from = current?.id ?? null;
      const fromScore = current ? score(current, routeId) : -1;
      const column = { index, slot, from, current, fromScore, upgrades: [], best: null };
      columns.push(column);
      columnBySlot.set(slot, column);
    }
    for (const item of gear.bag) {
      const col = columnBySlot.get(item?.slot);
      if (!col || item.id === col.from) continue;
      const toScore = score(item, routeId);
      const gain = toScore - col.fromScore;
      if (gain <= 0) continue;
      const choice = { index: col.index, item, score: gain, count: 1, estimate: 0,
        move: { slot: col.slot, from: col.from, to: item.id, fromScore: col.fromScore, toScore } };
      col.upgrades.push(choice);
      if (!col.best || gain > col.best.score) col.best = choice;
    }
    const proposals = columns.map((c) => c.best).filter(Boolean);
    const gems = proposals.length ? activeStones(profile) : null;
    const base = { routeId, slots, mode, before, activeBefore, tradeAvailable: false };
    function quote(moves, after, activeAfter, preserved) {
      return {
        ...(moves.length ? { ok: true } : { ok: false, reason: 'already_optimal' }),
        ...base, replacements: moves, gearChanged: moves.length, powerGain: after.combatPower - before.combatPower,
        after, activeAfter, preserved,
        tradeAvailable: base.tradeAvailable || !preserved || after.combatPower < before.combatPower,
      };
    }
    function assess(choices) {
      const equipped = { ...gear.equipped };
      const items = loadout.slice();
      for (const { index, item } of choices) {
        items[index] = item;
        equipped[item.slot] = item.id;
      }
      const proposed = { ...profile, gems, gear: { ...gear, bag: items.filter(Boolean), equipped } };
      const activeAfter = computeGearSetBonuses(proposed).active;
      const preserved = kept(activeBefore, activeAfter);
      if (mode === 'safe' && !preserved) return null;
      const after = computeStats(proposed);
      if (mode === 'safe' && after.combatPower < before.combatPower) return null;
      return quote(choices.map((row) => row.move), after, activeAfter, preserved);
    }
    if (proposals.length) {
      const direct = assess(proposals);
      if (direct) return direct;
      base.tradeAvailable = true;
      const req = constraints(profile, activeBefore);
      const varied = columns.filter((c) => c.upgrades.length);
      let fixed = 0;
      for (const [index, item] of loadout.entries()) {
        if (!varied.some((c) => c.index === index)) fixed = req.add(fixed, item);
      }
      let partial = new Map([[fixed, [{ choices: [], score: 0, estimate: 0, count: 0 }]]]);
      // Keep the best route match, the best estimate of power, and
      // representative tradeoffs in between. Never evaluate more than 12
      // full fallback outfits once the independent slot maxima fail.
      const limit = 12;
      for (const column of varied) {
        const groups = new Map();
        const next = new Map();
        const keep = { item: column.current, move: null, count: 0, score: 0, estimate: 0 };
        for (const candidate of column.upgrades) {
          const group = req.tag(candidate.item)?.scale || 0;
          if (!groups.has(group)) groups.set(group, []);
          candidate.estimate = expectedGain(before, column.current, candidate.item, power);
          groups.get(group).push(candidate);
        }
        const choices = [keep];
        for (const list of groups.values()) choices.push(...shortlist(list, limit));
        for (const [code, states] of partial) {
          for (const candidate of choices) {
            const key = req.add(code, candidate.item);
            if (!next.has(key)) next.set(key, []);
            const batch = next.get(key);
            for (const state of states) {
              batch.push({
                score: state.score + candidate.score,
                estimate: state.estimate + candidate.estimate,
                count: state.count + candidate.count,
                choices: candidate.move ? [...state.choices, candidate] : state.choices,
              });
            }
          }
        }
        for (const [key, batch] of next) next.set(key, shortlist(batch, limit));
        partial = next;
      }
      const candidates = partial.get(req.target) || [];
      for (const entry of candidates) {
        if (!entry.choices.length) continue;
        const safe = assess(entry.choices);
        if (safe) return safe;
      }
    }
    return quote([], before, activeBefore, true);
  }

  return function preview(profile, slots, mode) {
    if (slots.length === GEAR_SLOTS.length || mode !== 'safe') return plan(profile, slots, mode);
    // Clicking "keep this part" may invalidate a paired replacement.
    // Reprice only the displayed IDs. Never silently substitute a second
    // item that happens to make the partial selection legal.
    const complete = plan(profile, GEAR_SLOTS, mode);
    const replacements = complete.replacements.filter((move) => slots.includes(move.slot));
    if (replacements.length !== slots.length) return plan(profile, slots, mode);
    if (replacements.length === complete.replacements.length) return { ...complete, slots };
    const equipped = { ...profile.gear.equipped };
    for (const change of replacements) equipped[change.slot] = change.to;
    const next = { ...profile, gear: { ...profile.gear, equipped } };
    const activeAfter = computeGearSetBonuses(next).active;
    const preserved = kept(complete.activeBefore, activeAfter);
    const after = computeStats(next);
    const powerGain = after.combatPower - complete.before.combatPower;
    const warning = !preserved || powerGain < 0;
    return {
      ...complete, slots, replacements, gearChanged: replacements.length, activeAfter, after, preserved, powerGain,
      ...(warning ? { ok: false, reason: 'unsafeGearSelection', tradeAvailable: true } : {}),
    };
  };
}
