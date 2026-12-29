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
import { activePlan, blocksBlueprint, blueprintPath } from './blueprints.js';
import { autoSupplyOn, rememberSupply } from './auto-supply.js';
import { doctrineDraft } from './doctrines.js';

export const FALLBACK_OVERCLOCK_CARDS = Object.freeze([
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

// Level 4+ battle rhythm: let players slaughter hordes for 15-25s between draft sessions,
// merging crossed levels cleanly into a single multi-pick drawer (capped at 3 banked picks).
const MIN_LATE_DRAFT_INTERVAL = 17.0;
const MAX_BATCHED_PICKS = 3;
const MIN_DECISION_GAP = 3;

/** Hold newly earned cards in the XP meter. Never cover an entry warning,
 * the first attack, or the last seconds of an interruptible barrage.
 * A genuine wall emergency takes priority over all spacing. */
function protectBattleMoment(state) {
  // Preserve a supply hold across an XP threshold. Resume the normal offer
  // order after pickup or expiry. No discount, skipped choice, or extra roll.
  if(state.systems?.rematch?.active && !state.endless)return true;
  // Keep a two-lane hold continuous. Rewards and XP remain banked until
  // the volley resolves. This check does not close an already open decision.
  const signal=state.endless && state.systems?.waves?.endlessSignal;
  if (signal && !signal.result && signal.wave===state.wave?.current) return true;
  if (state.fence?.hp <= state.fence?.maxHp * .3 && state.fence?.flashTimer > 0) return false;
  const now = state.time;
  const waves = state.systems?.waves;
  const until = waves?.approach?.spawnAt;
  if (Number.isFinite(until) && until >= now && until - now <= 2.1) return true;
  if (Number.isFinite(waves?.bossAt) && now >= waves.bossAt && now - waves.bossAt < 1.65) return true;
  const next = state.systems?.frontier;
  if (next && !state.endless) {
    const urgent = deadline => Number.isFinite(deadline) && deadline > now && deadline - now <= 1.8;
    if (urgent(next.tideAt) || urgent(next.salvo?.until) || urgent(next.flank?.until)) return true;
  }
  const last = state.systems?.lastDecisionAt;
  return Number.isFinite(last) && now >= last && now - last < MIN_DECISION_GAP - 1e-6;
}

function finishDecision(state) {
  if (!(state.time > 0)) return;
  state.systems ??= {};
  state.systems.lastDecisionAt = state.time;
}


export function draftXpCost(level = 1) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  const base = xpRequiredForRunLevel(lv);
  if (lv <= 5) return base;
  const mult = 1 + Math.min(0.14, (lv - 5) * 0.025);
  return Math.round(base * mult);
}

function ensurePendingDrafts(state) {
  const raw = Number(state?.pendingDrafts);
  const clean = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  if (state && typeof state === 'object') state.pendingDrafts = clean;
  return clean;
}

function currentDraftThreshold(state) {
  return Number.isFinite(state?.nextDraftXp) && state.nextDraftXp > 0
    ? state.nextDraftXp
    : draftXpCost(state?.level || 1);
}

function countCrossableLevels(state) {
  let xp = Number(state?.xp);
  if (!Number.isFinite(xp) || xp <= 0) return 0;
  let lv = Math.max(1, Math.floor(Number(state?.level) || 1));
  let cost = currentDraftThreshold(state);
  let count = 0;
  while (count < 20 && xp >= cost) {
    xp = Math.max(0, Math.round((xp - cost) * 1000) / 1000);
    lv += 1;
    cost = draftXpCost(lv);
    count += 1;
  }
  return count;
}

function isWallInCrisis(state, elapsedSinceDraft) {
  const fence = state?.fence;
  if (!fence || !(fence.maxHp > 0)) return false;
  const hpRatio = fence.hp / fence.maxHp;
  const takingDmgNow = (fence.flashTimer || 0) > 0;
  const burningImmunityNow = (fence.shieldTimer || 0) > 0 && (fence.maxImmunityHits || 0) > 0;
  // Clutch rescue: if zombies are actively hitting the barricade or burning immunity shields,
  // release any banked draft immediately rather than letting the wall crumble with unspent XP.
  if (takingDmgNow || burningImmunityNow) return true;
  // Frontline breach threat: 2+ living enemies (or any elite/boss) right at the barricade gate
  if (Array.isArray(state.enemies) && state.enemies.length > 0) {
    let nearWall = 0;
    for (let i = 0; i < state.enemies.length; i += 1) {
      const e = state.enemies[i];
      if (!e || e.dead || !(e.hp > 0)) continue;
      if (e.attacking || e.y >= 456) {
        if (e.isElite || e.isBoss) return true;
        nearWall += 1;
        if (nearWall >= 2) return true;
      }
    }
  }
  // Barricade already weakened below 85% HP -> keep upgrades flowing promptly
  if (hpRatio < 0.85) return true;
  // Wave 20 Boss finale: release banked upgrades cleanly without stalling
  if (state.wave?.bossSpawned && elapsedSinceDraft >= 8.0) return true;
  return false;
}

function consumeXpLevelUps(state) {
  let gained = 0;
  let safety = 0;
  while (safety < 20) {
    const cost = currentDraftThreshold(state);
    if (!Number.isFinite(state.xp) || state.xp < cost) break;
    state.xp = Math.max(0, Math.round((state.xp - cost) * 1000) / 1000);
    state.level = Math.max(1, Math.floor(Number(state.level) || 1)) + 1;
    state.draftLevel = Math.floor(Number(state.draftLevel) || 0) + 1;
    state.nextDraftXp = draftXpCost(state.level);
    gained += 1;
    safety += 1;
  }
  return gained;
}

/**
 * If XP crosses one or more thresholds while a draft session is already open,
 * absorbs those level-ups into `state.pendingDrafts` and updates `state.draft.queuedPicks`.
 */
export function queuePendingDraftsIfOpen(state) {
  if (!state || state.phase !== 'draft' || !state.draft) return 0;
  if ((state.settlement && !state.endless) || defeatOrVictoryPending(state)) return 0;
  const gained = consumeXpLevelUps(state);
  if (gained > 0) {
    state.pendingDrafts = ensurePendingDrafts(state) + gained;
    state.draft.queuedPicks = state.pendingDrafts;
    state.draft.level = state.level || 1;
    emit(state, 'level_up', {
      level: state.level || 1,
      queued: state.pendingDrafts,
    });
  }
  return gained;
}

export function formatOption(state, card) {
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
  const favored = doctrineDraft(state, eligible);
  if (favored) {
    picked.push(favored);
    remaining.splice(remaining.indexOf(favored), 1);
  }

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

export function draftHasAlternatives(state) {
  const options=state?.draft?.options;
  if (!Array.isArray(options) || !options.length || options.some(o=>o?.id==='gun_overclock' || o?.id==='skill_overclock')) {
    return false;
  }
  const offered=new Set(options.map(c=>c.id));
  return getEligibleCards(state,state.metaStats?.skillLevels||{}).some(c=>!offered.has(c.id));
}

/**
 * Spends 1 of `state.rerollsLeft` (default 3/run) to regenerate 3 fresh weighted cards.
 */
export function rerollDraft(state) {
  if (!state || state.phase !== 'draft' || !state.draft) return fail('no_draft');
  const left = Number.isFinite(state.rerollsLeft) ? Math.floor(state.rerollsLeft) : 0;
  if (left <= 0) return fail('no_rerolls');
  if (!draftHasAlternatives(state)) return fail('draftExhausted');

  const prevKey = (state.draft.options || []).map((o) => o.id).sort().join('|');
  let nextOptions = state.draft.options;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = generateDraft(state);
    if (candidate.length > 0) nextOptions = candidate;
    if (candidate.map((o) => o.id).sort().join('|') !== prevKey) break;
  }

  if (nextOptions.map(o=>o.id).sort().join('|')===prevKey) {
    const missing=getEligibleCards(state,state.metaStats?.skillLevels||{}).filter(c=>!nextOptions.some(o=>o.id===c.id));
    const alternative=weightedPickOne(state,missing,c=>effectiveCardWeight(state,c));
    nextOptions=nextOptions.slice(0,-1).concat(formatOption(state,alternative));
  }
  state.draft.options = nextOptions;
  state.draft.queuedPicks = ensurePendingDrafts(state);
  state.rerollsLeft = left - 1;
  state.draftRerollsUsed = (state.draftRerollsUsed || 0) + 1;
  emit(state, 'draft_reroll', {
    rerollsLeft: state.rerollsLeft,
    rerollsUsed: state.draftRerollsUsed,
  });
  return ok({ rerollsLeft: state.rerollsLeft, options: nextOptions });
}

/** Spend a regular reroll to exchange only the rightmost choice. The target
 * belongs to the captured loadout; callers never supply a free card id. */
export function getFocusOffer(state, path = blueprintPath(state)) {
  if (!path?.steps.length || state.phase !== 'draft' || state.draft?.options?.length !== 3
      || state.eliteRoulette || state.hiddenPaused) return null;
  if (state.draft.options.some(o => path.candidates.has(o.id))) return null;
  const card = path.steps[0];
  if (!isCardEligible(card, state)) return null;
  return {id: card.id, card, replaced: state.draft.options[2].id};
}

export function focusDraft(state, expected) {
  if (!state || state.phase !== 'draft' || !state.draft) return fail('no_draft');
  if (!Number.isInteger(state.rerollsLeft) || state.rerollsLeft <= 0) return fail('no_rerolls');
  const offer = getFocusOffer(state);
  if (!offer || expected?.id !== offer.id || expected?.replaced !== offer.replaced) {
    return fail('focusUnavailable');
  }
  const options = state.draft.options.slice(0, 2);
  options.push(formatOption(state, offer.card));
  state.draft = {...state.draft, options};
  state.rerollsLeft--;
  state.draftRerollsUsed = (state.draftRerollsUsed || 0) + 1;
  emit(state, 'draft_reroll', {
    focused: offer.id, rerollsLeft: state.rerollsLeft, rerollsUsed: state.draftRerollsUsed,
  });
  return ok({focused: offer.id, rerollsLeft: state.rerollsLeft, options});
}

/**
 * Chooses draft option at `index`, applies the card to Gun or Active Skill, and either
 * continues seamlessly into the next queued pick (Multi-Level Merge Queue) or resumes combat.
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

  const wasLearned = option.skillId !== 'gun'
    && Array.isArray(state.learnedSkills)
    && state.learnedSkills.includes(option.skillId);
  const prevOpeningRemaining = Math.max(0, Math.floor(Number(state.draft.openingRemaining) || 0));

  const res = applyDraftCard(state, option.id);
  if (!res.ok) return fail(res.reason || 'apply_failed');

  const isNew = Boolean(
    res.learned
    || option.kind === 'learn'
    || (option.skillId !== 'gun' && !wasLearned)
  );
  const learned = Array.isArray(state.learnedSkills) ? state.learnedSkills : [];
  let slotIndex = 0;
  if (option.skillId && option.skillId !== 'gun') {
    const idx = learned.indexOf(option.skillId);
    slotIndex = idx >= 0 ? idx + 1 : 0;
  }

  const runEnded = Boolean((state.settlement && !state.endless) || defeatOrVictoryPending(state));
  if (!runEnded) {
    const extraGained = consumeXpLevelUps(state);
    if (extraGained > 0) {
      state.pendingDrafts = ensurePendingDrafts(state) + extraGained;
      emit(state, 'level_up', {
        level: state.level || 1,
        queued: state.pendingDrafts,
      });
    }
  } else {
    state.pendingDrafts = 0;
  }

  const pending = ensurePendingDrafts(state);
  let keptOpen = false;
  if (pending > 0 && !runEnded) {
    const nextOptions = generateDraft(state);
    if (Array.isArray(nextOptions) && nextOptions.length > 0) {
      state.pendingDrafts = pending - 1;
      state.draft = {
        options: nextOptions,
        level: state.level || 1,
        openingDrop: prevOpeningRemaining > 0,
        queuedPicks: state.pendingDrafts,
      };
      if (prevOpeningRemaining > 1) {
        state.draft.openingRemaining = prevOpeningRemaining - 1;
      }
      state.phase = 'draft';
      keptOpen = true;
    } else {
      state.pendingDrafts = 0;
    }
  }

  if (!keptOpen) {
    finishDecision(state);
    state.draft = null;
    state.phase = 'playing';
  }

  emit(state, 'draft_pick', {
    cardId: option.id,
    skillId: option.skillId,
    slotIndex,
    isNew,
    rank: res.rank,
    queuedPicks: state.pendingDrafts || 0,
  });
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
  return ok({
    cardId: option.id,
    skillId: option.skillId,
    rank: res.rank,
    slotIndex,
    isNew,
    queuedPicks: state.pendingDrafts || 0,
  });
}

export function getRoulettePool(virtualState, trackedId = null) {
  const metaLevels = virtualState.metaStats?.skillLevels || {};
  const allEligible = getEligibleCards(virtualState, metaLevels);
  // Prefer upgrades/evolutions/combos for owned skills + Gun (non-learn cards)
  const ownedPool = allEligible.filter((c) => c.kind !== 'learn');
  let pool = ownedPool.length > 0 ? ownedPool : allEligible;
  // A non-interactive supply drop must not lock out a planned element or
  // spend the last slot on an unrelated skill. The player can still pivot.
  if (trackedId) {
    const path = blueprintPath(virtualState, trackedId);
    if (path && !path.complete && !path.blocked) {
      pool = pool.filter(c => !blocksBlueprint(virtualState, c, path));
    }
  }
  return pool;
}

/**
 * Rolls an Elite Kill Supply Crate Roulette (`1` / `3` / `5` bonus cards from owned skills + Gun).
 * Each rolled card is evaluated sequentially on a virtual upgrades copy so earlier rolls can
 * unlock Tier-3 evolutions for subsequent rolls within the same 3-roll or 5-roll jackpot!
 */
export function rollEliteRoulette(state, entry = null) {
  if (!state || typeof state !== 'object') return fail('invalid_state');
  const _roulRoll = entry?.rolls ? 0 : random(state);
  const rolls = entry?.rolls || (_roulRoll < 0.55 ? 1 : _roulRoll < 0.88 ? 3 : 5);
  const wave = entry?.wave || state.wave?.current || 1;
  const id = entry?.id || uid(state, 'roul');

  const virtualState = {
    upgrades: { ...(state.upgrades || {}) },
    learnedSkills: Array.isArray(state.learnedSkills) ? [...state.learnedSkills] : [],
    metaStats: state.metaStats,
  };

  const awardedCards = [];
  const awardedOptions = [];
  const trackedId = activePlan(state.profileSnapshot)?.id;

  for (let i = 0; i < rolls; i += 1) {
    const pool = getRoulettePool(virtualState, trackedId);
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

  const restoreUserPause = roulette.wasUserPaused === true || state.userPaused === true;
  finishDecision(state);
  state.eliteRoulette = null;
  state.paused = restoreUserPause;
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
  if (!state || state.paused || state.hiddenPaused) {
    return fail('not_playing');
  }
  if ((state.settlement && !state.endless) || defeatOrVictoryPending(state)) return fail('not_playing');

  // If a draft is already open, absorb any newly crossed XP thresholds into the merge queue
  if (state.phase === 'draft' && state.draft) {
    const queuedNow = queuePendingDraftsIfOpen(state);
    if (queuedNow > 0) {
      return ok({ level: state.level || 1, queued: state.pendingDrafts || 0, openingDrop: false });
    }
    return fail('busy');
  }

  if (state.phase !== 'playing') {
    return fail('not_playing');
  }
  if (state.draft || (state.eliteRoulette && !state.eliteRoulette.resolved)) return fail('busy');

  // 1. Pending Elite Supply Crate Roulette takes priority!
  if (Array.isArray(state.pendingRoulettes) && state.pendingRoulettes.length > 0) {
    if (protectBattleMoment(state)) return fail('pacing_deferred');
    const nextEntry = state.pendingRoulettes.shift();
    const rolled=rollEliteRoulette(state,nextEntry);
    if(!rolled.ok||!autoSupplyOn(state.profileSnapshot))return rolled;
    const awarded=claimEliteRoulette(state);
    rememberSupply(state,awarded);
    return awarded;
  }

  // 2. Opening Extra Draft Gem (Helmet Mythic/Supreme)
  const freeOpening = (state.openingDraftPending || 0) > 0 && state.time >= 0.25;
  const pending = ensurePendingDrafts(state);
  const cost = currentDraftThreshold(state);
  const hasXpReady = Number.isFinite(state.xp) && state.xp >= cost;

  if (!freeOpening && pending <= 0 && !hasXpReady) {
    return fail('not_ready');
  }

  if (!freeOpening && protectBattleMoment(state)) return fail('pacing_deferred');

  // 3. Level 4+ Pacing Gate: keep Levels 1-3 fast & snappy, then hold Level 4+ popups for
  // MIN_LATE_DRAFT_INTERVAL seconds of uninterrupted combat while XP banks toward merged picks
  // (releasing immediately if 3+ levels bank or the barricade enters active assault crisis).
  if (!freeOpening) {
    const currentLv = Math.max(1, Math.floor(Number(state.level) || 1));
    const hasLast = Number.isFinite(state.lastDraftAt) && state.lastDraftAt >= 0;
    const elapsedSinceDraft = hasLast ? (state.time - state.lastDraftAt) : Infinity;
    const totalReady = pending + countCrossableLevels(state);
    const deferForPacing =
      currentLv >= 4
      && state.time > 0
      && hasLast
      && elapsedSinceDraft >= 0
      && elapsedSinceDraft < MIN_LATE_DRAFT_INTERVAL
      && totalReady < MAX_BATCHED_PICKS
      && !isWallInCrisis(state, elapsedSinceDraft);

    if (deferForPacing) {
      return fail('pacing_deferred');
    }
  }

  const options = generateDraft(state);
  if (!Array.isArray(options) || options.length === 0) {
    return fail('no_options');
  }

  let extraOpening = 0;
  if (freeOpening) {
    const openingCount = Math.max(1, Math.floor(state.openingDraftPending));
    state.openingDraftPending = 0;
    extraOpening = openingCount - 1;
    state.pendingDrafts = pending + extraOpening;
  } else {
    const gained = consumeXpLevelUps(state);
    const totalPicks = ensurePendingDrafts(state) + gained;
    state.pendingDrafts = Math.max(0, totalPicks - 1);
  }

  if (Number.isFinite(state.time) && state.time > 0) {
    state.lastDraftAt = state.time;
  }

  state.draft = {
    options,
    level: state.level || 1,
    openingDrop: freeOpening,
    queuedPicks: state.pendingDrafts || 0,
  };
  if (freeOpening && extraOpening > 0) {
    state.draft.openingRemaining = extraOpening;
  }
  state.phase = 'draft';

  emit(state, 'draft_open', {
    level: state.level || 1,
    openingDrop: freeOpening,
    queuedPicks: state.pendingDrafts || 0,
  });
  if (!freeOpening) {
    emit(state, 'level_up', {
      level: state.level || 1,
      queued: state.pendingDrafts || 0,
    });
  }
  emit(state, 'draft', {
    level: state.level || 1,
    xp: state.xp,
    nextDraftXp: state.nextDraftXp,
    openingDrop: freeOpening,
    queuedPicks: state.pendingDrafts || 0,
  });

  return ok({
    level: state.level,
    openingDrop: freeOpening,
    queuedPicks: state.pendingDrafts || 0,
  });
}

export { DRAFT_CARD_MAP, getCard, isCardEligible, xpRequiredForRunLevel };
