// One page can reuse gems from any number of other pages. Locks and pending
// washes are fixed anchors. No gem in another loadout is moved or consumed.
import { GEM_BUCKET_ORDER, GEM_BUCKET_INFO, getGemAffixValue, getGemBucketForAffix } from '../data/meta-catalog.js';
import { DOCTRINES, DOCTRINE_IDS } from '../data/doctrines.js';
import { planInLobby } from './blueprints.js';
import { sameQuote } from './doctrines-loadouts.js';

const CONDITIONS = {
  thermo_burn_zone: ['thermobaric'], thermo_pct_burn: ['thermobaric'],
  arc_path_paralyze: ['arc_electron'], wind_pct_burn: ['cyclone'],
  elec_pct_burn: ['electro_pierce'], laser_pct_burn: ['guided_laser'],
  freeze_burn_stacks: ['dry_ice', 'ice_storm'],
};
const ELEMENTS = {
  elem_fire_dmg: ['thermobaric', 'fuel_bomb'],
  elem_ice_dmg: ['dry_ice', 'ice_storm'],
  elem_elec_dmg: ['electro_pierce', 'arc_electron'],
  elem_wind_dmg: ['cyclone', 'air_blade'],
  elem_energy_dmg: ['guided_laser', 'high_energy_ray'],
};
const CAPS = {
  opening_draft: ['openingExtraDrafts', 3], ignore_resist: ['ignoreResistChance', 1],
  skill_cdr: ['cdr', 0.70], crit_rate: ['critChance', 1],
  teleport: ['teleportChance', 0.50], instakill: ['instakillChance', 0.50],
};

const fail = reason => ({ ok: false, reason });
const gemIdentity = g => [g.id, g.affixId, g.rarity, !!g.locked, g.pendingWash?.affixId ?? null, g.slot];
const copyPage = sockets => Object.fromEntries(GEM_BUCKET_ORDER.map((key) => [key, sockets[key].slice()]));
const visiblePage = (profile, index, sockets) => ({
  ...profile,
  gems: {
    ...profile.gems, activePageIndex: index,
    pages: profile.gems.pages.map((page, i) => i === index ? { ...page, sockets } : page),
  },
});

function availableGain(stats, totals, item) {
  const id = item.gem.affixId;
  const value = item.value;
  const sum = totals[id] || 0;
  if (id === 'arc_path_paralyze') return value > sum ? 1 : 0;
  const cap = CAPS[id];
  if (!cap || !value) return 1;
  const left = cap[1] - (stats[cap[0]] || 0) - sum;
  return left < 1e-7 ? 0 : Math.min(1, left / value);
}

function record(totals, counts, item) {
  const id = item.gem.affixId;
  counts[id] = (counts[id] || 0) + 1;
  totals[id] = id === 'arc_path_paralyze' ? Math.max(totals[id] || 0, item.value)
    : (totals[id] || 0) + item.value;
}

function cappedSlots(stats, sockets, pool) {
  const result = [];
  for (const bucket of GEM_BUCKET_ORDER) {
    const totals = {}, counts = {};
    const ordered = sockets[bucket].map((gemId, index) => ({ item: pool.get(gemId), index }))
      .filter((entry) => entry.item)
      .sort((a, b) => Number(b.item.fixed) - Number(a.item.fixed) || b.item.value - a.item.value);
    for (const { item, index } of ordered) {
      if (availableGain(stats, totals, item) === 0) {
        result.push({ bucket, index, gemId: item.gem.id, affixId: item.gem.affixId, protected: item.fixed });
      }
      record(totals, counts, item);
    }
  }
  return result;
}

function chooseStrategy(stats, profile, id, strength) {
  const target = profile.blueprints?.targets?.[id || 'standard'] || null;
  const path = target && planInLobby(stats, target);
  const tracked = new Set();
  if (path && !path.blocked) {
    for (const step of path.steps) tracked.add(step.skillId);
    tracked.add(path.target.skillId);
    if (path.target.id === 'gun_cryo_bullet') tracked.add('dry_ice');
  }
  return {
    stats, id, target, tracked, strength, pierceDamage: 0,
    skills: DOCTRINES[id]?.skills || [],
  };
}

function rank(candidate, totals, counts, plan) {
  const gain = availableGain(plan.stats, totals, candidate);
  if (gain <= 0) return -Infinity;
  const capAdjusted = candidate.score * (0.35 + 0.65 * gain);
  if (!plan.strength) return capAdjusted;
  const id = candidate.gem.affixId;
  const n = counts[id] || 0;
  const affinity = CONDITIONS[id] || ELEMENTS[id];
  let bonus = 0;
  if (affinity) {
    const tracked = affinity.some((name) => plan.tracked.has(name));
    const suggested = affinity.some((name) => plan.skills.includes(name));
    const learned = affinity.some((name) => plan.stats.unlockedSkills.includes(name));
    if (!learned && !tracked) return -Infinity;
    const level = Math.max(...affinity.map((name) => plan.stats.skillLevels[name] || 1));
    const trained = Math.min(1, (level - 1) / 13);
    // Give an extra preference to skills trained up to their first evolution.
    // The first copy can support a legitimate tracked evolution. Generic
    // cooldown, wall blocks, volleys and critical hits still stack.
    if (tracked) bonus += n ? trained * 450 : 1200 + trained * 1800;
    else if (suggested) bonus += n ? 0 : trained * 500;
    else if (CONDITIONS[id] && plan.id) bonus -= 1500;
    if (CONDITIONS[id] && !tracked && level <= 1) bonus -= 1500;
  }
  if (id === 'opening_draft') bonus += n ? -150 * n : 11000;
  if (id === 'gun_pierce' || id === 'all_pierce') {
    const pierced = (counts.gun_pierce || 0) + (totals.all_pierce || 0);
    bonus -= Math.min(3, Math.max(0, pierced - 2)) * 850;
    if (candidate.value < 0 && pierced >= 2) return -Infinity;
  }
  if (id === 'gun_volley' && candidate.value < 0) {
    // Estimate one opening volley if every parallel round connects.
    // Three rare volley stones can reduce even this generous estimate to
    // 0.8x base damage, versus 1.4x for just the first stone.
    const shots = 1 + plan.stats.gunVolleyBonus + n;
    const gunDamage = 1 + plan.stats.gunDmgPct + plan.stats.elemDmg.physical
      + plan.pierceDamage + (totals.gun_volley || 0);
    if ((shots + 1) * Math.max(0.2, gunDamage + candidate.value) <= shots * Math.max(0.2, gunDamage)) {
      return -Infinity;
    }
  }
  if (id === 'crit_rate' && plan.stats.critDamage > 4) bonus += Math.max(0, 1400 - 550 * n);
  if (id === 'teleport' || id === 'thermo_burn_zone') bonus -= n * 800;
  if (id === 'wall_immunity' && plan.id === 'guard' && n < 2) bonus += 800;
  if (id === 'skill_cdr' && plan.id === 'arc') bonus += Math.max(0, 900 - n * 250);
  return capAdjusted + plan.strength * bonus;
}

function routeFor(profile, index) {
  if (index === profile.gems.activePageIndex) return profile.doctrines?.active ?? null;
  const owners = DOCTRINE_IDS.filter((id) => profile.doctrines?.routes?.[id]?.page === index);
  return owners.length === 1 ? owners[0] : null;
}

// A hand-picked gem uses the same comparison and undo format as the
// multi-socket planner, without asking that planner to choose the item.
export function singleSocketQuote(profile,gemId,index,computeStats) {
  const gems=profile?.gems;
  const pageIndex=gems?.activePageIndex;
  const current=gems?.pages?.[pageIndex]?.sockets;
  const incoming=gems?.bag?.find(g=>g.id===gemId);
  if(!current||!incoming||!Number.isInteger(index))return fail('staleGems');
  const bucket=getGemBucketForAffix(incoming.affixId);
  if(index<0||index>=current[bucket]?.length||current[bucket]?.includes(gemId))return fail('staleGems');
  const from=current[bucket][index];
  const old=from&&gems.bag.find(g=>g.id===from);
  if(from&&(!old||old.locked||old.pendingWash))return fail('staleGems');
  const sockets=copyPage(current);
  const next=copyPage(current);
  next[bucket][index]=gemId;
  const before=computeStats(visiblePage(profile,pageIndex,sockets));
  const after=computeStats(visiblePage(profile,pageIndex,next));
  const changes=[{bucket,index,from,to:gemId}];
  const details=[old,incoming].filter(Boolean).map(gemIdentity);
  return {
    ok:true, pageIndex, activePageIndex:pageIndex, sockets, next, changes, gemsChanged:1,
    details, routeId:routeFor(profile,pageIndex), fillOnly:!from, canUndo:!incoming.locked&&!incoming.pendingWash,
    before, after, powerGain:after.combatPower-before.combatPower,
  };
}

// The score and stats functions come from progression.js to avoid an import
// cycle. Both the quick action and detailed confirmation use this planner.
export function createGemFit(computeStats, score, strength = 1) {
  function recommend(profile, options = {}, forcedRoute) {
    const gems = profile?.gems;
    if (!Array.isArray(gems?.bag) || !Array.isArray(gems.pages)) return fail('invalidProfile');
    if (!options || typeof options !== 'object' || Array.isArray(options)) return fail('invalidPage');
    const index = options.pageIndex === undefined ? gems.activePageIndex : options.pageIndex;
    if (!Number.isInteger(index) || !gems.pages[index]?.sockets) return fail('invalidPage');
    const validRows = GEM_BUCKET_ORDER.every((bucket) => {
      const row = gems.pages[index].sockets[bucket];
      return Array.isArray(row) && row.length === GEM_BUCKET_INFO[bucket].cap;
    });
    if (!validRows) return fail('invalidPage');
    const fillOnly = options.fillOnly === undefined ? false : options.fillOnly;
    if (typeof fillOnly !== 'boolean') return fail('invalidPage');
    const id = forcedRoute === undefined ? routeFor(profile, index) : forcedRoute;
    const baseline = visiblePage(profile, index, {});
    if (profile.doctrines && id !== profile.doctrines.active) baseline.doctrines = { ...profile.doctrines, active: id };
    const stats = computeStats(baseline);
    const plan = chooseStrategy(stats, profile, id, strength);
    const sockets = copyPage(gems.pages[index].sockets);
    const next = copyPage(sockets);
    // Stones with the same rarity and affix have exactly the same value.
    // Rank one representative per group, retaining currently slotted IDs
    // before considering surplus copies from the bag.
    const groups = Object.fromEntries(GEM_BUCKET_ORDER.map((bucket) => [bucket, new Map()]));
    const pool = new Map();
    for (const gem of gems.bag) {
      const bucket = getGemBucketForAffix(gem.affixId);
      const group = groups[bucket];
      if (!group) continue;
      const key = gem.affixId + ':' + gem.rarity;
      let batch = group.get(key);
      if (!batch) {
        const value = getGemAffixValue(gem.affixId, gem.rarity);
        if (value === null) continue;
        batch = { value, score: score(gem, id), old: [], spare: [], index: 0 };
        group.set(key, batch);
      }
      const onPage = sockets[bucket].includes(gem.id);
      const fixed = !!(gem.locked || gem.pendingWash);
      const item = { gem, fixed, value: batch.value, onPage, score: batch.score };
      if (!fixed && !(onPage && fillOnly)) {
        if (onPage) batch.old.push(item);
        else batch.spare.push(item);
      }
      pool.set(gem.id, item);
    }
    const changes = [], blocked = [];
    for (const bucket of GEM_BUCKET_ORDER) {
      const row = sockets[bucket];
      const free = [], used = new Set(), totals = {}, counts = {};
      for (let i = 0; i < GEM_BUCKET_INFO[bucket].cap; ++i) {
        const item = pool.get(row[i]);
        if (!item || (!item.fixed && !fillOnly)) free.push(i);
        else {
          used.add(item.gem.id);
          record(totals, counts, item);
          if (item.fixed) blocked.push({ bucket, index: i, gemId: item.gem.id, locked: !!item.gem.locked, pending: !!item.gem.pendingWash });
        }
      }
      const chosen = [];
      for (let i = 0; i < free.length; ++i) {
        let best = null, source = null;
        let top = -Infinity;
        for (const batch of groups[bucket].values()) {
          const item = batch.old[batch.index] || batch.spare[batch.index - batch.old.length];
          if (!item) continue;
          const priority = rank(item, totals, counts, plan);
          if (priority > top || (priority === top && best && item.onPage && !best.onPage)) {
            best = item;
            source = batch;
            top = priority;
          }
        }
        if (!best) break;
        ++source.index;
        chosen.push(best.gem.id);
        used.add(best.gem.id);
        record(totals, counts, best);
      }
      const put = chosen.filter((gemId) => !row.includes(gemId));
      const slots = free.filter((i) => !used.has(row[i]));
      // Live sockets win ties, and when there aren't enough useful spares
      // an existing stone can simply stay in its current position.
      slots.sort((a, b) => Number(!!row[a]) - Number(!!row[b]));
      for (let j = 0; j < put.length; ++j) {
        const at = slots[j];
        changes.push({ bucket, index: at, from: row[at], to: put[j] });
        next[bucket][at] = put[j];
      }
      if (bucket === 'mark') {
        for (const gemId of next.mark) {
          const item = pool.get(gemId);
          if (item?.gem.affixId === 'gun_pierce') plan.pierceDamage += item.value;
        }
      }
    }
    return {
      ok: true, pageIndex: index, routeId: id, target: plan.target, fillOnly, sockets, next,
      gemsChanged: changes.length, changes, blocked,
      capped: cappedSlots(stats, sockets, pool), remaining: cappedSlots(stats, next, pool),
    };
  }

  function preview(profile, options) {
    const result = recommend(profile, options);
    if (!result.ok) return result;
    const { pageIndex, sockets, next, routeId } = result;
    const context = profile.doctrines ? { ...profile, doctrines: { ...profile.doctrines, active: routeId } } : profile;
    const before = computeStats(visiblePage(context, pageIndex, sockets));
    const after = computeStats(visiblePage(context, pageIndex, next));
    const ids = new Set([...Object.values(sockets).flat(), ...Object.values(next).flat()]);
    const details = profile.gems.bag.filter((g) => ids.has(g.id))
      .map(gemIdentity);
    const activePageIndex = profile.gems.activePageIndex;
    const quote = { ...result, before, after, powerGain: after.combatPower - before.combatPower, details, activePageIndex };
    return result.gemsChanged ? quote : { ...quote, ...fail(profile.gems.bag.length ? 'already_optimal' : 'emptyGems') };
  }

  function apply(profile, options) {
    const current = preview(profile, options);
    if (!current.ok) return current;
    if (!sameQuote(options?.expected, current)) return fail('staleGems');
    profile.gems.pages[current.pageIndex].sockets = copyPage(current.next);
    return { ok: true, pageIndex: current.pageIndex, gemsChanged: current.gemsChanged, powerGain: current.powerGain, undo: current };
  }

  function restore(profile, request) {
    const quote = request?.undo;
    const stale = () => fail('staleGems');
    if (!quote?.ok || !Number.isInteger(quote.pageIndex)
        || !Array.isArray(quote.details) || !Array.isArray(quote.changes)
        || !quote.changes.length || quote.gemsChanged !== quote.changes.length) return stale();
    const { pageIndex, sockets, next, fillOnly, routeId } = quote;
    const page = profile?.gems?.pages?.[pageIndex];
    if (!page || !sameQuote(next, page.sockets) || !sockets || !Array.isArray(profile.gems.bag)
        || profile.gems.activePageIndex !== quote.activePageIndex || routeFor(profile, pageIndex) !== routeId) {
      return stale();
    }
    const present = new Map(profile.gems.bag.map((g) => [g.id, g]));
    const known = new Map();
    for (const detail of quote.details) {
      if (!Array.isArray(detail) || known.has(detail[0])) return stale();
      known.set(detail[0], detail);
    }
    const changes = new Map();
    for (const move of quote.changes) {
      if (!move || !GEM_BUCKET_ORDER.includes(move.bucket) || !Number.isInteger(move.index)) return stale();
      const key = move.bucket + ':' + move.index;
      if (changes.has(key)) return stale();
      changes.set(key, move);
    }
    const seen = new Set();
    for (const bucket of GEM_BUCKET_ORDER) {
      const row = sockets[bucket];
      if (!Array.isArray(row) || row.length !== GEM_BUCKET_INFO[bucket].cap) return stale();
      for (let i = 0; i < row.length; ++i) {
        const from = row[i], to = next[bucket][i];
        if (from !== null) {
          if (seen.has(from) || !present.has(from)
              || getGemBucketForAffix(present.get(from).affixId) !== bucket) return stale();
          seen.add(from);
        }
        if (from === to) continue;
        const key = bucket + ':' + i;
        const move = changes.get(key);
        if (!move || move.from !== from || move.to !== to || !to || (fillOnly && from !== null)) return stale();
        changes.delete(key);
        for (const gemId of [from, to]) {
          if (gemId === null) continue;
          const gem = present.get(gemId);
          if (!gem || gem.locked || gem.pendingWash || getGemBucketForAffix(gem.affixId) !== bucket
              || !sameQuote(known.get(gemId), gemIdentity(gem))) return stale();
        }
      }
    }
    if (changes.size) return stale();
    // New loot, training and unrelated sockets on other pages can change
    // the best recommendation without invalidating the player's last fit.
    const context = profile.doctrines ? { ...profile, doctrines: { ...profile.doctrines, active: routeId } } : profile;
    const before = computeStats(visiblePage(context, pageIndex, next));
    const after = computeStats(visiblePage(context, pageIndex, sockets));
    page.sockets = copyPage(sockets);
    return {
      ok: true, pageIndex, gemsChanged: quote.gemsChanged, before, after,
      powerGain: after.combatPower - before.combatPower,
    };
  }
  function applyPageCaps(profile, index, totals) {
    // Include base gear and resonance. Opening drafts, cooldown and
    // resistance bypass must show only what this page adds in combat.
    let baseline;
    for (const entry of Object.values(totals)) {
      const cap = CAPS[entry.affixId];
      if (cap) {
        baseline ??= computeStats(visiblePage(profile, index, {}));
        const room = Math.max(0, cap[1] - (baseline[cap[0]] || 0));
        entry.value = Math.min(entry.value, Math.round(room * 10000) / 10000);
      }
      entry.capped = entry.value < entry.rawValue;
    }
  }
  return { recommend, preview, apply, restore, applyPageCaps };
}
