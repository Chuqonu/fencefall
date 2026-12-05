/**
 * In-Run 3-Pick Roguelike Drafts, Rerolls & Elite Kill Supply Crate Roulette.
 *
 * Strictly adheres to #7, #8, #13, #14:
 * - Run XP pacing via `xpRequiredForRunLevel(level)` (reaches Run Lv.18–20 across 20 waves).
 * - 4-Active-Skill slot cap: once 4 active skills are learned, draft pool locks strictly to
 *   Slot 0 Gun + those 4 learned skills (enforced via `skills.isCardEligible`).
 * - Weighted 3-pick selection highlighting Tier-3 Evolutions & Cross-Skill Combos.
 * - `rerollDraft(run)` spends 1 of 3 free rerolls per run.
 * - Supports `openingExtraDrafts` & `startSkills` gems.
 * - `rollEliteRoulette(run)` / `claimEliteRoulette(run)`: 1 (55%) / 3 (33%) / 5 (12%)
 *   bonus upgrades from learned skills + Gun!
 */
import { MAX_ACTIVE_SKILLS, emit, random, uid } from '../shared.js';
import {
  DRAFT_CARD_MAP,
  getCard,
  getEligibleCards,
  isCardEligible,
  xpRequiredForRunLevel,
} from '../data/skills.js';
import { applyDraftCard } from './hero.js';

const FALLBACK_OVERCLOCK_CARDS = Object.freeze([
  {
    id: 'gun_overclock',
    skillId: 'gun',
    tier: 2,
    kind: 'upgrade',
    maxRank: 99,
    weight: 1.0,
    effects: { gunDmgPct: 0.15 },
    name: { en: 'Firearm Overclock', zh: '枪械超频' },
    description: { en: 'Primary Firearm damage +15% (repeatable).', zh: '枪械所有伤害额外 +15%（可无限叠加）。' },
    nameKey: 'card.gun_overclock.name',
    descKey: 'card.gun_overclock.desc',
  },
  {
    id: 'skill_overclock',
    skillId: 'gun',
    tier: 2,
    kind: 'upgrade',
    maxRank: 99,
    weight: 1.0,
    effects: { allSkillDmgPct: 0.15 },
    name: { en: 'Tactical Overclock', zh: '全技能超频' },
    description: { en: 'All Active Skill damage +15% (repeatable).', zh: '所有自动技能伤害额外 +15%（可无限叠加）。' },
    nameKey: 'card.skill_overclock.name',
    descKey: 'card.skill_overclock.desc',
  },
]);

function ok(extra = {}) {
  return { ok: true, ...extra };
}

function fail(reason) {
  return { ok: false, reason };
}

export function draftXpCost(level = 1) {
  return xpRequiredForRunLevel(Math.max(1, Math.floor(Number(level) || 1)));
}

function formatOption(state, card) {
  const currentRank = Math.max(0, Math.floor(Number(state?.upgrades?.[card.id]) || 0));
  const isEvo = card.kind === 'evolution' || card.kind === 'combo' || card.tier === 3;
  return {
    id: card.id,
    cardId: card.id,
    upgradeId: card.id,
    skillId: card.skillId,
    tier: card.tier,
    kind: card.kind,
    maxRank: card.maxRank,
    cap: card.maxRank,
    currentRank,
    nextRank: currentRank + 1,
    nextLevel: currentRank + 1,
    isEvolution: isEvo,
    superweapon: card.skillId !== 'gun',
    name: card.name,
    description: card.description,
    nameKey: card.nameKey,
    descKey: card.descKey,
    effects: card.effects,
    requiresSkills: card.requiresSkills || [],
    requiresCards: card.requiresCards || [],
  };
}

function effectiveCardWeight(state, card) {
  let w = Number(card.weight) || 1.0;
  const learnedCount = Array.isArray(state?.learnedSkills) ? state.learnedSkills.length : 0;
  const gunRanks = Object.entries(state?.upgrades || {})
    .filter(([id]) => id.startsWith('gun_'))
    .reduce((sum, [, r]) => sum + (Number(r) || 0), 0);

  // Early-run pacing: nudge players to discover their first 2 active skills & core gun mods
  if (card.kind === 'learn' && learnedCount < 2) {
    w *= 1.45;
  } else if (card.kind === 'learn' && learnedCount < MAX_ACTIVE_SKILLS) {
    w *= 1.05;
  }
  if (card.skillId === 'gun' && gunRanks < 2) {
    w *= 1.3;
  }
  // Highlight unlocked Tier-3 Evolutions & Cross-Skill Combos
  if (card.tier === 3 || card.kind === 'evolution' || card.kind === 'combo') {
    w *= 1.25;
  }
  return Math.max(0.05, w);
}

function weightedPickOne(state, pool, weightFn) {
  if (!pool.length) return null;
  let total = 0;
  for (const item of pool) total += Math.max(0.01, weightFn(item));
  let roll = random(state) * total;
  for (const item of pool) {
    roll -= Math.max(0.01, weightFn(item));
    if (roll <= 0) return item;
  }
  return pool[pool.length - 1];
}

/**
 * Generates up to 3 distinct weighted eligible draft cards respecting the 4-active-skill cap,
 * meta-level gates, prerequisites, and mutual exclusions.
 */
export function generateDraft(state) {
  if (!state || typeof state !== 'object') return [];
  const metaLevels = state.metaStats?.skillLevels || {};
  const eligible = getEligibleCards(state, metaLevels);

  const picked = [];
  const remaining = eligible.slice();

  while (picked.length < 3 && remaining.length > 0) {
    // Encourage build variety on pick #2 when possible (mix Gun & Active Skill cards)
    let subPool = remaining;
    if (picked.length === 1) {
      const firstIsGun = picked[0].skillId === 'gun';
      const opposite = remaining.filter((c) => (firstIsGun ? c.skillId !== 'gun' : c.skillId === 'gun'));
      if (opposite.length > 0 && random(state) < 0.72) {
        subPool = opposite;
      }
    }
    const chosen = weightedPickOne(state, subPool, (c) => effectiveCardWeight(state, c));
    if (!chosen) break;
    picked.push(chosen);
    const idx = remaining.findIndex((c) => c.id === chosen.id);
    if (idx !== -1) remaining.splice(idx, 1);
  }

  // Repeatable overclock fallback if all catalog cards are capped
  let fbIdx = 0;
  while (picked.length < 3 && fbIdx < FALLBACK_OVERCLOCK_CARDS.length) {
    const fb = FALLBACK_OVERCLOCK_CARDS[fbIdx++];
    if (!picked.some((c) => c.id === fb.id)) picked.push(fb);
  }

  return picked.map((card) => formatOption(state, card));
}

/**
 * Spends 1 of `state.rerollsLeft` (default 3/run) to regenerate 3 fresh weighted cards.
 */
export function rerollDraft(state) {
  if (!state || state.phase !== 'draft' || !state.draft) return fail('no_draft');
  const left = Number.isFinite(state.rerollsLeft) ? Math.floor(state.rerollsLeft) : 0;
  if (left <= 0) return fail('no_rerolls');

  const prevKey = (state.draft.options || []).map((o) => o.id).sort().join('|');
  let nextOptions = state.draft.options;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = generateDraft(state);
    if (candidate.length > 0) nextOptions = candidate;
    if (candidate.map((o) => o.id).sort().join('|') !== prevKey) break;
  }

  state.draft.options = nextOptions;
  state.rerollsLeft = left - 1;
  state.draftRerollsUsed = (state.draftRerollsUsed || 0) + 1;
  emit(state, 'draft_reroll', {
    rerollsLeft: state.rerollsLeft,
    rerollsUsed: state.draftRerollsUsed,
  });
  return ok({ rerollsLeft: state.rerollsLeft, options: nextOptions });
}

/**
 * Chooses draft option at `index`, applies the card to Gun or Active Skill, and resumes combat.
 */
export function chooseDraft(state, index) {
  if (!state || state.phase !== 'draft' || !state.draft || !Array.isArray(state.draft.options)) {
    return fail('no_draft');
  }
  if (!Number.isInteger(index) || index < 0 || index >= state.draft.options.length) {
    return fail('bad_index');
  }
  const option = state.draft.options[index];
  if (!option || typeof option.id !== 'string') return fail('bad_option');

  const res = applyDraftCard(state, option.id);
  if (!res.ok) return fail(res.reason || 'apply_failed');

  state.draft = null;
  state.phase = 'playing';
  emit(state, 'ui', {
    action: 'choose_draft',
    cardId: option.id,
    skillId: option.skillId,
    rank: res.rank,
  });
  const isEvoOrCombo =
    option.tier === 3
    || option.kind === 'evolution'
    || option.kind === 'combo'
    || option.isEvolution === true
    || option.isCombo === true;
  if (isEvoOrCombo) {
    emit(state, 'evolution', {
      cardId: option.id,
      skillId: option.skillId,
      name: option.name,
      kind: option.kind,
      tier: option.tier,
    });
  }
  return ok({ cardId: option.id, skillId: option.skillId, rank: res.rank });
}

/**
 * Rolls an Elite Kill Supply Crate Roulette (`1` / `3` / `5` bonus cards from owned skills + Gun).
 * Each rolled card is evaluated sequentially on a virtual upgrades copy so earlier rolls can
 * unlock Tier-3 evolutions for subsequent rolls within the same 3-roll or 5-roll jackpot!
 */
export function rollEliteRoulette(state, entry = null) {
  if (!state || typeof state !== 'object') return fail('invalid_state');
  const rolls = entry?.rolls || (random(state) < 0.55 ? 1 : random(state) < 0.88 ? 3 : 5);
  const wave = entry?.wave || state.wave?.current || 1;
  const id = entry?.id || uid(state, 'roul');

  const metaLevels = state.metaStats?.skillLevels || {};
  const virtualState = {
    upgrades: { ...(state.upgrades || {}) },
    learnedSkills: Array.isArray(state.learnedSkills) ? [...state.learnedSkills] : [],
    metaStats: state.metaStats,
  };

  const awardedCards = [];
  const awardedOptions = [];

  for (let i = 0; i < rolls; i += 1) {
    const allEligible = getEligibleCards(virtualState, metaLevels);
    // Prefer upgrades/evolutions/combos for owned skills + Gun (non-learn cards)
    const ownedPool = allEligible.filter((c) => c.kind !== 'learn');
    const pool = ownedPool.length > 0 ? ownedPool : allEligible;

    let picked = weightedPickOne(state, pool, (c) => effectiveCardWeight(virtualState, c));
    if (!picked) {
      picked = FALLBACK_OVERCLOCK_CARDS[i % FALLBACK_OVERCLOCK_CARDS.length];
    }

    awardedCards.push(picked.id);
    awardedOptions.push(formatOption(virtualState, picked));

    // Advance virtual state so multi-rolls stay strictly legal & unlock synergies
    if (picked.kind === 'learn') {
      if (!virtualState.learnedSkills.includes(picked.skillId) && virtualState.learnedSkills.length < MAX_ACTIVE_SKILLS) {
        virtualState.learnedSkills.push(picked.skillId);
      }
      virtualState.upgrades[picked.id] = 1;
    } else {
      virtualState.upgrades[picked.id] = (virtualState.upgrades[picked.id] || 0) + 1;
    }
  }

  state.eliteRoulette = {
    id,
    wave,
    rolls,
    awardedCards,
    awardedOptions,
    resolved: false,
  };

  return ok({ roulette: state.eliteRoulette });
}

/**
 * Confirms & applies all rolled cards in `state.eliteRoulette`, clears modal, and unpauses!
 */
export function claimEliteRoulette(state) {
  if (!state || !state.eliteRoulette) return fail('no_roulette');
  const roulette = state.eliteRoulette;
  const applied = [];

  if (!roulette.resolved && Array.isArray(roulette.awardedCards)) {
    for (const cardId of roulette.awardedCards) {
      const res = applyDraftCard(state, cardId);
      if (res.ok) applied.push(cardId);
    }
    roulette.resolved = true;
  }

  const summary = {
    id: roulette.id,
    wave: roulette.wave,
    rolls: roulette.rolls,
    awardedCards: applied,
  };

  state.eliteRoulette = null;
  state.paused = false;
  if (state.phase === 'roulette') state.phase = 'playing';

  emit(state, 'ui', {
    action: 'claim_elite_roulette',
    ...summary,
  });

  return ok(summary);
}

function defeatOrVictoryPending(state) {
  if (state.fence && Number.isFinite(state.fence.hp) && state.fence.hp <= 0) return true;
  if (state.endless === true) return false;
  if (state.director?.done !== true) return false;
  const queueEmpty = !Array.isArray(state.director?.queue) || state.director.queue.length === 0;
  if (!queueEmpty) return false;
  for (const e of state.enemies || []) {
    if (e && !e.dead && e.hp > 0) return false;
  }
  return true;
}

/**
 * Checks whether to open an Elite Supply Roulette, an Opening Extra Draft, or an XP Level-Up Draft.
 */
export function updateDrafts(state) {
  if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused) {
    return fail('not_playing');
  }
  if (state.settlement || defeatOrVictoryPending(state)) return fail('not_playing');
  if (state.draft || (state.eliteRoulette && !state.eliteRoulette.resolved)) return fail('busy');

  // 1. Pending Elite Supply Crate Roulette takes priority!
  if (Array.isArray(state.pendingRoulettes) && state.pendingRoulettes.length > 0) {
    const nextEntry = state.pendingRoulettes.shift();
    return rollEliteRoulette(state, nextEntry);
  }

  // 2. Opening Extra Draft Gem (Helmet Mythic/Supreme)
  const freeOpening = (state.openingDraftPending || 0) > 0 && state.time >= 0.25;
  const cost = Number.isFinite(state.nextDraftXp) && state.nextDraftXp > 0
    ? state.nextDraftXp
    : xpRequiredForRunLevel(state.level || 1);

  if (!freeOpening && (!Number.isFinite(state.xp) || state.xp < cost)) {
    return fail('not_ready');
  }

  const options = generateDraft(state);
  if (!Array.isArray(options) || options.length === 0) {
    return fail('no_options');
  }

  if (freeOpening) {
    state.openingDraftPending = Math.max(0, Math.floor(state.openingDraftPending) - 1);
  } else {
    state.xp = Math.max(0, Math.round((state.xp - cost) * 1000) / 1000);
    state.level = Math.max(1, Math.floor(Number(state.level) || 1)) + 1;
    state.draftLevel = (Math.floor(Number(state.draftLevel) || 0)) + 1;
    state.nextDraftXp = xpRequiredForRunLevel(state.level);
  }

  state.draft = {
    options,
    level: state.level || 1,
    openingDrop: freeOpening,
  };
  state.phase = 'draft';

  emit(state, 'draft_open', { level: state.level || 1, openingDrop: freeOpening });
  emit(state, 'draft', {
    level: state.level || 1,
    xp: state.xp,
    nextDraftXp: state.nextDraftXp,
    openingDrop: freeOpening,
  });

  return ok({ level: state.level, openingDrop: freeOpening });
}

export { DRAFT_CARD_MAP, getCard, isCardEligible, xpRequiredForRunLevel };
