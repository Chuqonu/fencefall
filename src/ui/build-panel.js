/**
 * Fencefall v6 (1:1 《向僵尸开炮》) — In-Run Modals & Inspector.
 *
 * 1. 3-Pick Roguelike Draft Modal (`state.phase === 'draft'`):
 *    - Tier-styled cards: Tier 1 Learn/Gun Mod, Tier 2 Branch, Tier 3 Gold-Red Glow Evolution/Combo!
 *    - Shows Skill cel-shaded icon, rank transition (`Lv.1→2` / `NEW`), prerequisite/combo pills,
 *      active learned skill slot counter (`X/4`), and `Reroll` (`刷新`) button with remaining count.
 * 2. Elite Supply Crate Slot-Machine Roulette Modal (`state.eliteRoulette`):
 *    - Dramatic 3-reel slot showcase revealing `1抽 / 3连抽 / 5连大满贯!` and every awarded card.
 *    - "收下全部 (Claim All)" CTA calling `claimEliteRoulette`.
 * 3. Gunner Inspector Bottom Sheet (when tapping Slot 0 or Hero during combat).
 */
import {MAX_ACTIVE_SKILLS, TARGET_MODES} from '../shared.js';
import {DRAFT_CARDS, SKILLS, getCard} from '../data/skills.js';
import {getStageSpec} from '../data/expeditions.js';
import {ENEMIES} from '../data/enemies.js';
import {formatNum, localize, t as translate} from '../i18n.js';
import {catalogIcon, navIcon} from './icons.js';

let currentDoc = null;

const ELEMENTAL_BULLET_IDS = new Set([
  'gun_fire_bullet',
  'gun_electro_bullet',
  'gun_cryo_bullet',
]);

const KEY_BRANCH_IDS = new Set([
  'gun_split_2',
  'gun_explosive',
  'gun_pierce',
  'gun_ricochet',
  'gun_fire_bullet',
  'gun_electro_bullet',
  'gun_cryo_bullet',
]);

const REACTION_PARTNERS = Object.freeze({
  fire: ['ice', 'electric'],
  ice: ['fire'],
  electric: ['fire'],
});

function el(tag, attrs = {}, children = []) {
  const doc = currentDoc || globalThis.document;
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k === 'disabled' && v === true) node.disabled = true;
    else node.setAttribute(k, String(v));
  }
  const list = Array.isArray(children) ? children : [children];
  for (const c of list) {
    if (c == null || c === false) continue;
    node.append(typeof c === 'string' ? doc.createTextNode(c) : c);
  }
  return node;
}

function btn(attrs = {}, children = []) {
  const {class: cls, primary, text, ...rest} = attrs;
  const node = el('button', {
    type: 'button',
    class: `btn${primary ? ' btn-primary' : ''}${cls ? ` ${cls}` : ''}`,
    ...rest,
  }, children);
  if (text != null) node.textContent = String(text);
  return node;
}

function langOf(state, api) {
  const raw = api?.getProfile?.()?.settings?.language
    || api?.getProfile?.()?.language
    || state?.profileSnapshot?.settings?.language
    || 'zh';
  return raw === 'zh' ? 'zh' : 'en';
}

function trFn(api, lang) {
  return (key, vars) => {
    try {
      const val = api?.t?.(key, vars);
      if (typeof val === 'string' && val !== key) return val;
    } catch { /* fallback */ }
    return translate(lang, key, vars);
  };
}

function loc(value, lang) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return localize(value, lang) || value[lang] || value.en || value.zh || '';
}

function stripLearnPrefix(name) {
  return String(name || '').replace(/^(学习[:：]\s*|Learn:\s*)/i, '');
}

function toUnlockedSet(state) {
  const raw = state?.metaStats?.unlockedSkills;
  if (!raw) return null;
  if (raw instanceof Set) return raw;
  if (Array.isArray(raw)) return new Set(raw);
  if (typeof raw === 'object') {
    return new Set(Object.keys(raw).filter((k) => raw[k]));
  }
  return null;
}

function isCardExcluded(card, upgrades, metaLevels) {
  const excludes = Array.isArray(card?.excludesCards) ? card.excludesCards : [];
  if (!excludes.length) return false;
  const skillMetaLv = Math.max(1, Math.floor(Number(metaLevels?.[card.skillId]) || 1));
  if (card.bypassExcludesAtMetaLevel && skillMetaLv >= card.bypassExcludesAtMetaLevel) {
    return false;
  }
  return excludes.some((exId) => (Number(upgrades?.[exId]) || 0) > 0);
}

function analyzePrereqs(card, upgrades, learnedSet, metaLevels) {
  const skillMetaLv = Math.max(1, Math.floor(Number(metaLevels?.[card.skillId]) || 1));
  const missingSkills = [];
  const missingSkillSet = new Set();
  const missingCards = [];
  const missingCardSet = new Set();
  let missingAnySkills = null;
  let ownedCount = 0;

  const addMissingSkill = (sid) => {
    if (!sid || sid === 'gun' || missingSkillSet.has(sid)) return;
    missingSkillSet.add(sid);
    missingSkills.push(sid);
  };
  const addMissingCard = (cid) => {
    if (!cid || missingCardSet.has(cid)) return;
    missingCardSet.add(cid);
    missingCards.push(cid);
  };

  if (card.skillId && card.skillId !== 'gun') {
    if (learnedSet.has(card.skillId)) ownedCount += 1;
    else addMissingSkill(card.skillId);
  }

  const bypassed = Boolean(card.bypassPrereqAtMetaLevel && skillMetaLv >= card.bypassPrereqAtMetaLevel);
  if (!bypassed) {
    for (const reqSkill of card.requiresSkills || []) {
      if (reqSkill === 'gun') continue;
      if (learnedSet.has(reqSkill)) {
        if (reqSkill !== card.skillId) ownedCount += 1;
      } else {
        addMissingSkill(reqSkill);
      }
    }
    const anySkills = card.requiresAnySkills || [];
    if (anySkills.length > 0) {
      const hasAny = anySkills.some((s) => s === 'gun' || learnedSet.has(s));
      if (hasAny) ownedCount += 1;
      else missingAnySkills = anySkills;
    }
    for (const reqCardId of card.requiresCards || []) {
      const needed = card.requiresCardRanks?.[reqCardId] ?? 1;
      if ((Number(upgrades?.[reqCardId]) || 0) >= needed) ownedCount += 1;
      else addMissingCard(reqCardId);
    }
    const anyGroups = card.requiresAnyCards || [];
    if (anyGroups.length > 0) {
      const groupMet = anyGroups.some((g) => g.every((cid) => (Number(upgrades?.[cid]) || 0) >= 1));
      if (groupMet) {
        ownedCount += 1;
      } else {
        let bestGroupMissing = null;
        for (const group of anyGroups) {
          const miss = group.filter((cid) => (Number(upgrades?.[cid]) || 0) < 1);
          if (!bestGroupMissing || miss.length < bestGroupMissing.length) {
            bestGroupMissing = miss;
          }
        }
        for (const cid of bestGroupMissing || []) addMissingCard(cid);
      }
    }
  }

  const totalMissing = missingSkills.length + missingCards.length + (missingAnySkills ? 1 : 0);
  return {
    missingSkills,
    missingAnySkills,
    missingCards,
    totalMissing,
    ownedCount,
    bypassed,
  };
}

function resolveCardElements(info, state) {
  const fx = info.card?.effects || {};
  const elements = new Set();
  if (fx.convertElement) {
    elements.add(fx.convertElement);
  } else if (info.skillId === 'gun') {
    elements.add(state?.gun?.element || 'physical');
  } else if (info.skill?.damageType) {
    elements.add(info.skill.damageType);
  }
  if (fx.fireVortex || fx.fireTrail || fx.igniteOnHit || fx.burnDuration) elements.add('fire');
  if (fx.frostVortex || fx.cryoShardCount || fx.freezeDuration) elements.add('ice');
  if (fx.thunderVortex) elements.add('electric');
  return elements;
}

function getStageEnemyContext(state) {
  const stageKey = state?.stageNum ?? state?.stageNumber ?? state?.stageId ?? state?.expedition;
  if (stageKey == null) return null;
  const spec = getStageSpec(stageKey);
  if (!spec) return null;
  const kinds = Array.isArray(spec.allEnemyKinds)
    ? spec.allEnemyKinds
    : [...(spec.enemies || []), ...(spec.boss ? [spec.boss] : [])];
  const defs = kinds.map((k) => ENEMIES[k]).filter(Boolean);
  if (!defs.length) return null;
  const bossDef = spec.boss ? ENEMIES[spec.boss] || null : null;
  const hasAir = defs.some((def) => def.layer === 'air' || def.special?.flying === true);
  return {spec, defs, bossDef, hasAir};
}

function computeSynergyHint(info, state, lang, tr) {
  const curUpgrades = state?.upgrades || {};
  const learned = Array.isArray(state?.learnedSkills) ? state.learnedSkills : [];
  const curLearnedSet = new Set(learned);
  const metaLevels = state?.metaStats?.skillLevels || {};
  const unlockedSet = toUnlockedSet(state);

  const nextUpgrades = {
    ...curUpgrades,
    [info.id]: (Number(curUpgrades[info.id]) || 0) + 1,
  };
  const nextLearnedSet = new Set(curLearnedSet);
  if (info.kind === 'learn' && info.skillId && info.skillId !== 'gun') {
    nextLearnedSet.add(info.skillId);
  }

  let best = null;
  for (const target of DRAFT_CARDS) {
    if (!target || target.kind === 'learn' || target.id === info.id) continue;
    if ((Number(curUpgrades[target.id]) || 0) > 0) continue;
    const isEvo = target.kind === 'evolution' || target.tier >= 3;
    const isCombo = target.kind === 'combo';
    const isKeyBranch = KEY_BRANCH_IDS.has(target.id);
    if (!isEvo && !isCombo && !isKeyBranch) continue;
    if (isCardExcluded(target, nextUpgrades, metaLevels)) continue;

    const before = analyzePrereqs(target, curUpgrades, curLearnedSet, metaLevels);
    const after = analyzePrereqs(target, nextUpgrades, nextLearnedSet, metaLevels);
    if (after.totalMissing >= before.totalMissing) continue;
    if (after.totalMissing > 1) continue;

    const targetMetaLv = Math.max(1, Math.floor(Number(metaLevels[target.skillId]) || 1));
    const metaOk = targetMetaLv >= (target.minMetaLevel || 1);
    const completedNow = after.totalMissing === 0;

    // Avoid advertising high-meta-level combos on learn cards when neither partner nor meta level is met
    if (!completedNow && !metaOk && info.kind === 'learn') continue;

    let score = completedNow ? 100 : 35;
    if (metaOk) score += 40;
    if (isCombo && completedNow) score += 35;
    else if (isCombo) score += 12;
    if (isEvo) score += 20;
    if (target.skillId !== info.skillId) score += 15;
    if (isKeyBranch) score += 18;
    if (after.missingSkills.length > 0 && unlockedSet) {
      if (!after.missingSkills.every((sid) => unlockedSet.has(sid))) score -= 25;
    }

    if (!best || score > best.score) {
      best = {target, score, completedNow, isCombo};
    }
  }

  if (best) {
    const targetName = stripLearnPrefix(loc(best.target.name, lang) || best.target.id);
    if (best.isCombo && best.completedNow) {
      return `🔥 ${tr('tagSynergy')}: ${targetName}`;
    }
    return `⚡ ${tr('tagUnlocks', {name: targetName})}`;
  }

  if (info.kind === 'combo') {
    return `🔥 ${tr('tagSynergy')}`;
  }

  // Fallback elemental reaction synergy for active skill learns paired with an owned skill
  if (info.kind === 'learn' && info.skill?.damageType && learned.length > 0) {
    const partners = REACTION_PARTNERS[info.skill.damageType];
    if (partners) {
      const hasPartner = learned.some((sid) => partners.includes(SKILLS[sid]?.damageType));
      if (hasPartner) return `🔥 ${tr('tagSynergy')}`;
    }
  }

  return null;
}

function computeCounterHint(info, state, stageCtx, tr) {
  if (!stageCtx) return null;
  const elements = resolveCardElements(info, state);
  let bestBonusPct = 0;

  for (const elem of elements) {
    if (stageCtx.bossDef) {
      const bossMult = stageCtx.bossDef.resists?.[elem];
      if (bossMult === 0) continue;
      if (elem === 'ice' && (stageCtx.bossDef.healOnFreeze || 0) > 0) continue;
    }
    for (const def of stageCtx.defs) {
      const mult = def.resists?.[elem];
      if (typeof mult === 'number' && mult > 1) {
        const pct = Math.round((mult - 1) * 100);
        if (pct > bestBonusPct) bestBonusPct = pct;
      }
    }
  }

  if (bestBonusPct > 0) {
    return {
      isAirOnly: false,
      text: `🎯 ${tr('tagCounters')} +${bestBonusPct}%`,
    };
  }

  if (stageCtx.hasAir && info.skillId !== 'gun' && info.skill?.hitsAir) {
    return {
      isAirOnly: true,
      text: `🎯 ${tr('tagAirCapable')}`,
    };
  }

  return null;
}

function computeExclusivityHint(info, state, tr) {
  const upgrades = state?.upgrades || {};
  const hasElemBullet = [...ELEMENTAL_BULLET_IDS].some((cid) => (Number(upgrades[cid]) || 0) > 0);
  const hasSplit = (Number(upgrades.gun_split_2) || 0) > 0;
  if (info.id === 'gun_split_2' && !hasElemBullet) {
    return `⚠ ${tr('tagExcludesElem')}`;
  }
  if (ELEMENTAL_BULLET_IDS.has(info.id) && !hasSplit) {
    return `⚠ ${tr('tagExcludesElem')}`;
  }
  return null;
}

function computeBuildPathPreview(state, lang) {
  const upgrades = state?.upgrades || {};
  const learned = Array.isArray(state?.learnedSkills) ? state.learnedSkills : [];
  const learnedSet = new Set(learned);
  const metaLevels = state?.metaStats?.skillLevels || {};
  const unlockedSet = toUnlockedSet(state);

  const candidates = [];
  for (const card of DRAFT_CARDS) {
    if (!card || card.kind === 'learn') continue;
    if ((Number(upgrades[card.id]) || 0) > 0) continue;
    const isEvo = card.kind === 'evolution' || card.tier >= 3;
    const isCombo = card.kind === 'combo';
    const isKeyBranch = KEY_BRANCH_IDS.has(card.id);
    if (!isEvo && !isCombo && !isKeyBranch) continue;
    if (isCardExcluded(card, upgrades, metaLevels)) continue;

    const req = analyzePrereqs(card, upgrades, learnedSet, metaLevels);
    if (req.totalMissing > 1) continue;

    const skillMetaLv = Math.max(1, Math.floor(Number(metaLevels[card.skillId]) || 1));
    const metaOk = skillMetaLv >= (card.minMetaLevel || 1);

    if (req.totalMissing === 0) {
      if (!metaOk) continue;
      const targetName = stripLearnPrefix(loc(card.name, lang) || card.id);
      candidates.push({
        id: card.id,
        ready: true,
        text: `✨ ${targetName}`,
        score: 200 + (isCombo ? 35 : 0) + (isEvo ? 25 : 0) + (isKeyBranch ? 15 : 0),
      });
      continue;
    }

    // 1 step away: require either partial progress already owned OR a meta-eligible iconic gun starter chain
    const isStarterChain = card.id === 'gun_split_2' || card.id === 'gun_explosive' || card.id === 'gun_pierce';
    if (req.ownedCount <= 0 && !(isStarterChain && metaOk)) continue;
    if (!metaOk && req.ownedCount <= 0) continue;

    let needLabel = '';
    let needMetaOk = true;
    if (req.missingCards.length > 0) {
      const needCard = getCard(req.missingCards[0]);
      if (needCard) {
        const needMetaLv = Math.max(1, Math.floor(Number(metaLevels[needCard.skillId]) || 1));
        needMetaOk = needMetaLv >= (needCard.minMetaLevel || 1);
      }
      needLabel = stripLearnPrefix(loc(needCard?.name, lang) || req.missingCards[0]);
    } else if (req.missingSkills.length > 0) {
      const sid = req.missingSkills[0];
      if (unlockedSet && !unlockedSet.has(sid) && !metaOk) continue;
      needLabel = loc(SKILLS[sid]?.shortName || SKILLS[sid]?.name, lang) || sid;
    } else if (req.missingAnySkills && req.missingAnySkills.length > 0) {
      const preferred = unlockedSet
        ? (req.missingAnySkills.find((s) => unlockedSet.has(s)) || req.missingAnySkills[0])
        : req.missingAnySkills[0];
      needLabel = loc(SKILLS[preferred]?.shortName || SKILLS[preferred]?.name, lang) || preferred;
    }
    if (!needLabel) continue;

    const targetName = stripLearnPrefix(loc(card.name, lang) || card.id);
    let score = (metaOk ? 110 : 50) + (needMetaOk ? 25 : -20) + (req.ownedCount > 0 ? 30 : 0);
    if (isCombo) score += 25;
    if (isEvo) score += 20;
    if (isKeyBranch) score += 16;
    if (req.missingSkills.length > 0 && unlockedSet && !unlockedSet.has(req.missingSkills[0])) {
      score -= 30;
    }

    candidates.push({
      id: card.id,
      ready: false,
      text: `${needLabel} → ${targetName}`,
      score,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 3);
}

function resolveCardOption(option, state) {
  const id = option?.cardId || option?.id || option?.upgradeId || '';
  const catalog = getCard(id);
  const skillId = catalog?.skillId || option?.skillId || 'gun';
  const skill = SKILLS[skillId] || SKILLS.gun;
  const tier = catalog?.tier || option?.tier || 1;
  const kind = catalog?.kind || option?.kind || 'upgrade';
  const curRank = Math.max(0, Math.floor(Number(state?.upgrades?.[id] ?? option?.currentRank ?? 0)));
  const maxRank = catalog?.maxRank || option?.maxRank || 1;
  const nextRank = Math.min(maxRank, option?.nextRank || option?.nextLevel || (curRank + 1));
  return {
    id,
    card: catalog || option || {},
    skillId,
    skill,
    tier,
    kind,
    curRank,
    nextRank,
    maxRank,
  };
}

function tierTagInfo(info, tr) {
  if (info.kind === 'combo') return {cls: 'is-combo', label: tr('tierCombo')};
  if (info.kind === 'evolution' || info.tier >= 3) return {cls: 'is-evo', label: tr('tierEvolution')};
  if (info.kind === 'learn') return {cls: 'is-learn', label: tr('tierLearn')};
  if (info.tier === 2) return {cls: 'is-branch', label: tr('tierBranch')};
  return {cls: 'is-gun', label: tr('tierGun')};
}

// =========================================================================
// 1. 3-PICK ROGUELIKE DRAFT MODAL (ICONIC 3-COLUMN VERTICAL SKILL CARDS)
// =========================================================================
function renderDraft(state, lang, tr) {
  const doc = currentDoc;
  const isOpening = state.draft?.openingDrop === true;
  const rerollsLeft = Number.isFinite(state.rerollsLeft) ? Math.max(0, Math.floor(state.rerollsLeft)) : 0;
  const learned = Array.isArray(state.learnedSkills) ? state.learnedSkills : [];
  const runLv = Math.max(1, Number(state.level) || ((Number(state.draftLevel) || 0) + 1));
  const stageCtx = getStageEnemyContext(state);

  const modal = el('section', {
    class: `ff-draft-modal${isOpening ? ' is-opening' : ''}`,
    'data-testid': 'build-draft',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': isOpening ? tr('openingDropTitle') : tr('chooseOneOfThree'),
  });

  // Centered Celebratory Level-Up Header
  const head = el('div', {class: 'ff-draft-head'}, [
    el('span', {
      class: 'ff-draft-eyebrow',
      text: isOpening
        ? (lang === 'zh' ? '开局宝石空投' : 'OPENING GEM DROP')
        : `LV.${runLv} · ${tr('slotsCount', {cur: learned.length, max: MAX_ACTIVE_SKILLS})}`,
    }),
    el('h2', {
      class: 'ff-draft-title',
      'data-testid': 'draft-title',
      text: isOpening ? tr('openingDropTitle') : tr('chooseOneOfThree'),
    }),
  ]);
  modal.append(head);

  // Compact Active Learned Skill Loadout Strip (1 Gun + 4 Active Slots)
  const slotBar = el('div', {class: 'ff-draft-slots'});
  slotBar.append(el('span', {class: 'ff-draft-slot-chip is-gun'}, [
    catalogIcon(doc, 'gun', 18),
    el('span', {text: loc(SKILLS.gun.shortName, lang)}),
  ]));
  for (let i = 0; i < MAX_ACTIVE_SKILLS; i += 1) {
    const sid = learned[i];
    if (sid && SKILLS[sid]) {
      slotBar.append(el('span', {class: 'ff-draft-slot-chip is-filled'}, [
        catalogIcon(doc, sid, 18),
        el('span', {text: loc(SKILLS[sid].shortName, lang)}),
      ]));
    } else {
      slotBar.append(el('span', {class: 'ff-draft-slot-chip is-empty', text: '+'}));
    }
  }
  modal.append(slotBar);

  // Iconic 3-Column Side-by-Side Vertical Skill Cards
  const options = Array.isArray(state.draft?.options) ? state.draft.options : [];
  const list = el('ol', {
    class: 'ff-draft-list',
    'data-testid': 'draft-list',
    'data-count': String(options.length),
  });

  options.forEach((option, index) => {
    const info = resolveCardOption(option, state);
    const tInfo = tierTagInfo(info, tr);
    const isTier3 = info.tier >= 3 || info.kind === 'evolution' || info.kind === 'combo';
    const rawName = loc(info.card.name, lang) || info.id;
    const cardName = info.kind === 'learn' ? stripLearnPrefix(rawName) : rawName;
    const cardDesc = loc(info.card.description, lang) || '';
    const rankLabel = info.kind === 'learn'
      ? 'NEW'
      : info.curRank <= 0
        ? (isTier3 && info.maxRank === 1 ? 'MAX' : `Lv.${info.nextRank}`)
        : info.maxRank > 1
          ? `Lv.${info.curRank}→${info.nextRank}`
          : (isTier3 ? 'MAX' : `Lv.${info.nextRank}`);

    const cardBtn = btn({
      class: `ff-choice is-tier-${info.tier} ${tInfo.cls} is-el-${info.skill.damageType || 'physical'}${isTier3 ? ' is-tier3-glow' : ''}`,
      style: `--choice-accent:${info.skill.color || '#f2c864'};--card-delay:${index * 75}ms`,
      'data-action': 'chooseDraft',
      'data-index': String(index),
      'data-card-id': info.id,
      'data-skill-id': info.skillId,
      'data-tier': String(info.tier),
      'data-testid': `draft-choice-${index}`,
      'aria-label': `${rawName}. ${tInfo.label}. ${cardDesc}`,
    });

    // Top Tier Ribbon Banner
    const ribbon = el('span', {class: `ff-choice-ribbon ${tInfo.cls}`}, [
      el('span', {class: 'ff-choice-tag-txt', 'data-testid': `draft-choice-${index}-tag`, text: tInfo.label}),
      el('span', {class: 'ff-choice-rank', text: rankLabel}),
    ]);

    // Centered Hero Skill Icon with Halo + Element Corner Badge
    const iconStage = el('span', {class: 'ff-choice-icon-stage', 'aria-hidden': 'true'}, [
      el('span', {class: 'ff-choice-halo'}),
      el('span', {class: 'ff-choice-icon'}, [
        catalogIcon(doc, info.skillId, 52),
        el('span', {class: `ff-choice-el is-el-${info.skill.damageType}`, text: tr(`elemShort.${info.skill.damageType}`)}),
      ]),
    ]);

    // Compact Tactical Hints (max 3 crisp pills so 106px mobile cards stay scannable)
    const subTags = [];
    const synergyText = computeSynergyHint(info, state, lang, tr);
    const counterInfo = computeCounterHint(info, state, stageCtx, tr);
    const warnText = computeExclusivityHint(info, state, tr);

    if (info.kind === 'combo' && Array.isArray(info.card.requiresSkills) && info.card.requiresSkills.length > 1) {
      const pairText = info.card.requiresSkills.map((s) => loc(SKILLS[s]?.shortName, lang) || s).join('+');
      subTags.push(el('span', {class: 'ff-choice-combo-pill', text: pairText}));
    }
    if (warnText) {
      subTags.push(el('span', {
        class: 'ff-choice-warn',
        'data-hint': 'warn',
        text: warnText,
      }));
    }
    if (synergyText) {
      subTags.push(el('span', {
        class: 'ff-choice-synergy',
        'data-hint': 'synergy',
        text: synergyText,
      }));
    }
    if (counterInfo) {
      subTags.push(el('span', {
        class: `ff-choice-counter${counterInfo.isAirOnly ? ' is-air' : ''}`,
        'data-hint': 'counter',
        text: counterInfo.text,
      }));
    }
    if (info.kind === 'learn' && !(counterInfo && counterInfo.isAirOnly) && subTags.length < 3) {
      const airHighlight = Boolean(stageCtx?.hasAir && info.skill.hitsAir);
      subTags.push(el('span', {
        class: `ff-choice-layer ${info.skill.hitsAir ? 'is-air' : 'is-ground'}${airHighlight ? ' is-stage-air' : ''}`,
        text: info.skill.hitsAir ? tr('hitsAir') : tr('groundOnly'),
      }));
    }
    const cappedTags = subTags.slice(0, 3);

    const body = el('span', {class: 'ff-choice-body'}, [
      el('strong', {class: 'ff-choice-name', 'data-testid': `draft-choice-${index}-name`, text: cardName}),
      cappedTags.length ? el('span', {class: 'ff-choice-subtags ff-choice-hints'}, cappedTags) : null,
      el('span', {class: 'ff-choice-desc', 'data-testid': `draft-choice-${index}-effect`, text: cardDesc}),
    ]);

    const pickBar = el('span', {
      class: `ff-choice-pick ${tInfo.cls}`,
      'aria-hidden': 'true',
      text: lang === 'zh' ? '选择' : 'PICK',
    });

    cardBtn.append(ribbon, iconStage, body, pickBar);
    list.append(el('li', {class: 'ff-draft-item', 'data-testid': `draft-card-${index}`}, cardBtn));
  });

  // Bottom Footer: Sleek Secondary Reroll Pill + Tap Hint
  const rerollBtn = btn({
    class: 'ff-reroll-btn',
    'data-action': 'rerollDraft',
    'data-testid': 'reroll-draft',
    disabled: rerollsLeft <= 0,
  }, [
    navIcon(doc, 'reroll', 16),
    el('span', {text: `${tr('reroll')} (${rerollsLeft})`}),
  ]);

  const footRow = el('div', {class: 'ff-draft-footer'}, [
    rerollBtn,
    el('p', {class: 'ff-draft-foot', text: tr('draftWaiting')}),
  ]);

  modal.append(list, footRow);
  return modal;
}

// =========================================================================
// 2. ELITE SUPPLY CRATE SLOT-MACHINE ROULETTE MODAL
// =========================================================================
function renderEliteRoulette(state, lang, tr) {
  const doc = currentDoc;
  const r = state.eliteRoulette || {};
  const rawAwards = Array.isArray(r.awardedOptions) && r.awardedOptions.length
    ? r.awardedOptions
    : Array.isArray(r.rewards) && r.rewards.length
      ? r.rewards
      : (Array.isArray(r.awardedCards) ? r.awardedCards : []);

  const cards = rawAwards.map((entry) => {
    const id = typeof entry === 'string' ? entry : (entry?.cardId || entry?.id || '');
    const cat = getCard(id);
    const merged = cat || (typeof entry === 'object' ? entry : {});
    const count = typeof entry === 'object' && Number.isFinite(Number(entry?.count))
      ? Math.max(1, Math.floor(Number(entry.count)))
      : 1;
    return {
      id,
      card: merged,
      skillId: merged?.skillId || entry?.skillId || 'gun',
      tier: merged?.tier || entry?.tier || 2,
      kind: merged?.kind || entry?.kind || 'upgrade',
      count,
    };
  });

  // Collapse duplicate rolled cards into stacked entries with glowing ×2/×3 badges
  const stacked = [];
  const byKey = new Map();
  let totalAwardCount = 0;
  for (const item of cards) {
    totalAwardCount += item.count;
    const key = item.id || `${item.skillId}:${loc(item.card.name, lang)}`;
    const prev = byKey.get(key);
    if (prev) {
      prev.count += item.count;
    } else {
      const grouped = {...item};
      byKey.set(key, grouped);
      stacked.push(grouped);
    }
  }

  const rolls = Number(r.rolls) || totalAwardCount || 1;
  const claimTotal = totalAwardCount || rolls;
  const tierCls = rolls >= 5 ? 'is-jackpot-5' : rolls >= 3 ? 'is-jackpot-3' : 'is-jackpot-1';
  const headlineKey = rolls >= 5 ? 'roulette5' : rolls >= 3 ? 'roulette3' : 'roulette1';

  const modal = el('section', {
    class: `ff-roulette-modal ${tierCls}`,
    'data-testid': 'elite-roulette-modal',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr(headlineKey),
  });

  // Marquee Arcade Lights Bar
  const marquee = el('div', {class: 'ff-marquee-lights', 'aria-hidden': 'true'},
    Array.from({length: 9}, (_, i) => el('span', {class: `ff-bulb${i % 2 === 0 ? ' is-even' : ''}`}))
  );

  modal.append(
    marquee,
    el('div', {class: 'ff-roulette-head'}, [
      el('span', {class: 'ff-roulette-eyebrow', text: tr('rouletteEyebrow', {wave: r.wave || state.wave?.current || 5})}),
      el('h2', {class: 'ff-roulette-title', 'data-testid': 'roulette-title', text: tr(headlineKey)}),
      el('p', {class: 'ff-roulette-sub', text: tr('rouletteSub', {rolls})}),
    ])
  );

  // 3-Reel Slot Machine Arcade Cabinet Bay with staggered lock-in classes
  const reelIcons = [
    stacked[0]?.skillId || cards[0]?.skillId || 'thermobaric',
    stacked[1]?.skillId || cards[1]?.skillId || stacked[0]?.skillId || 'electro_pierce',
    stacked[2]?.skillId || cards[2]?.skillId || stacked[0]?.skillId || 'dry_ice',
  ];
  const reels = el('div', {class: 'ff-roulette-reels', 'data-testid': 'roulette-reels'}, [
    el('div', {class: 'ff-reel is-r1 is-spin-1'}, [catalogIcon(doc, reelIcons[0], 42)]),
    el('div', {class: 'ff-reel is-r2 is-spin-2'}, [catalogIcon(doc, reelIcons[1], 42)]),
    el('div', {class: 'ff-reel is-r3 is-spin-3 is-mult'}, [
      el('strong', {class: 'ff-reel-mult', text: `×${rolls}`}),
    ]),
  ]);
  modal.append(reels);

  // Stacked Awarded Cards List (unclipped even on 5-jackpot!)
  const awardList = el('ul', {
    class: 'ff-roulette-awards',
    'data-testid': 'roulette-awards',
    'data-total': String(claimTotal),
  });
  stacked.forEach((item, idx) => {
    const sk = SKILLS[item.skillId] || SKILLS.gun;
    const tInfo = tierTagInfo(item, tr);
    const rawAwardName = loc(item.card.name, lang) || item.id;
    const cleanAwardName = item.kind === 'learn' ? stripLearnPrefix(rawAwardName) : rawAwardName;
    awardList.append(el('li', {
      class: `ff-roulette-item is-tier-${item.tier} ${tInfo.cls}`,
      style: `--delay:${idx * 65}ms;--choice-accent:${sk.color || '#f2c864'}`,
      'data-testid': `roulette-award-${idx}`,
      'data-card-id': item.id,
      'data-count': String(item.count),
    }, [
      catalogIcon(doc, item.skillId, 38),
      el('div', {class: 'ff-roulette-item-body'}, [
        el('div', {class: 'ff-choice-top'}, [
          el('strong', {text: cleanAwardName}),
          item.count > 1
            ? el('span', {
                class: 'ff-roulette-mult',
                'data-testid': `roulette-award-${idx}-count`,
                text: `×${item.count}`,
              })
            : null,
          el('span', {class: `ff-choice-tag ${tInfo.cls}`, text: tInfo.label}),
        ]),
        el('span', {class: 'ff-choice-desc', text: loc(item.card.description, lang) || ''}),
      ]),
    ]));
  });
  modal.append(awardList);

  // Synchronous Claim All CTA (never blocks fast clicks or tests)
  const claimBtn = btn({
    primary: true,
    class: 'ff-roulette-claim-btn',
    'data-action': 'claimEliteRoulette',
    'data-testid': 'btn-claim-roulette',
    text: tr('rouletteClaimAll', {n: claimTotal}),
  });
  modal.append(claimBtn);
  return modal;
}

// =========================================================================
// 3. GUNNER & IN-RUN BUILD INSPECTOR BOTTOM SHEET
// =========================================================================
function renderInspector(state, ui, lang, tr) {
  const idx = ui?.selectedSlot;
  if (!Number.isInteger(idx) || idx < 0 || idx >= 10) return null;
  const unit = state.slots?.[idx]?.unit;
  if (!unit) return null;

  const doc = currentDoc;
  const meta = state.metaStats || {};
  const gun = state.gun || {};
  const curTarget = state.hero?.targeting || unit.targeting || 'foremost';
  const upgEntries = Object.entries(state.upgrades || {}).filter(([, lv]) => Number(lv) > 0);
  const buildPaths = computeBuildPathPreview(state, lang);

  const sheet = el('section', {
    class: 'ff-sheet',
    'data-testid': 'build-details',
    role: 'region',
    'aria-label': tr('gunnerTitle'),
  });

  const head = el('div', {class: 'ff-sheet-head'}, [
    el('div', {class: 'ff-sheet-id'}, [
      el('span', {class: 'ff-sheet-icon'}, [catalogIcon(doc, 'hero', 38)]),
      el('div', {class: 'ff-sheet-titles'}, [
        el('div', {class: 'ff-sheet-name-row'}, [
          el('h3', {'data-testid': 'unit-name', text: tr('gunnerTitle')}),
          el('span', {class: 'ff-rank-pill', text: `${tr(`elem.${gun.element || 'physical'}`)} · ${gun.mag ?? 30}/${gun.maxMag ?? 30}`}),
        ]),
        el('span', {class: 'ff-sheet-sub', text: tr('swapHint')}),
      ]),
    ]),
    btn({
      class: 'ff-sheet-close',
      'data-intent': 'dismiss',
      'data-testid': 'unit-close',
      'aria-label': tr('close'),
      text: '✕',
    }),
  ]);
  sheet.append(head);

  // 4-Mode Auto-Targeting Priority Bar
  const modeBtns = el('div', {class: 'ff-target-pills'});
  for (const mode of TARGET_MODES) {
    const active = curTarget === mode;
    modeBtns.append(btn({
      class: `ff-target-pill${active ? ' is-active' : ''}`,
      'data-action': 'setTargeting',
      'data-index': String(idx),
      'data-mode': mode,
      'data-testid': `target-mode-${mode}`,
      'aria-pressed': active ? 'true' : 'false',
      text: tr(mode),
    }));
  }
  sheet.append(el('div', {class: 'ff-target-row', role: 'group', 'data-testid': 'unit-targeting'}, [
    el('span', {class: 'ff-target-label', text: tr('targeting')}),
    modeBtns,
  ]));

  // Live Stat Strip
  const statStrip = el('div', {class: 'ff-stat-strip', 'data-testid': 'unit-stats'});
  const chips = [
    [tr('baseAtk'), formatNum(meta.baseAtk || 60, lang)],
    [tr('critRate'), `${Math.round((meta.critChance || 0.05) * 100)}%`],
    [tr('critDmg'), `${Math.round((meta.critDamage || 1.5) * 100)}%`],
    [tr('kills'), formatNum(state.kills || 0, lang)],
  ];
  for (const [k, v] of chips) {
    statStrip.append(el('div', {class: 'ff-stat-chip'}, [
      el('span', {class: 'ff-stat-k', text: k}),
      el('strong', {class: 'ff-stat-v', text: v}),
    ]));
  }
  sheet.append(statStrip);

  // Active Build & Next Evolution Preview Row
  if (buildPaths.length) {
    sheet.append(el('div', {class: 'ff-build-path', 'data-testid': 'build-path-preview'}, [
      el('span', {class: 'ff-build-path-label', text: tr('tagBuildPath')}),
      el('div', {class: 'ff-build-path-chips'}, buildPaths.map((p) =>
        el('span', {
          class: `ff-build-path-chip${p.ready ? ' is-ready' : ''}`,
          'data-target-card': p.id,
          text: p.text,
        })
      )),
    ]));
  }

  // Active In-Run Cards Chips (clean labels without Learn:/学习: prefix)
  if (upgEntries.length) {
    const mods = el('div', {class: 'ff-mod-chips', 'data-testid': 'hero-upgrades'});
    for (const [cid, lv] of upgEntries.slice(0, 14)) {
      const card = getCard(cid);
      const isT3 = card && (card.tier >= 3 || card.kind === 'evolution' || card.kind === 'combo');
      const rawChipName = loc(card?.name, lang) || cid;
      const cleanChipName = stripLearnPrefix(rawChipName);
      mods.append(el('span', {
        class: `ff-mod-chip${isT3 ? ' is-super' : ''}`,
        text: `${cleanChipName}${lv > 1 ? ` ×${lv}` : ''}`,
      }));
    }
    sheet.append(mods);
  }

  return sheet;
}

function bind(container) {
  if (container.__ffBound) return;
  container.__ffBound = true;
  container.addEventListener('click', (event) => {
    const control = event.target?.closest?.('button[data-action], button[data-intent]');
    if (!control || !container.contains(control) || control.disabled) return;
    const api = container.__ffApi;
    if (!api || typeof api.act !== 'function') return;
    if (control.getAttribute('data-intent') === 'dismiss') {
      api.act('selectSlot', {index: -1});
      return;
    }
    const action = control.getAttribute('data-action');
    if (action === 'chooseDraft') {
      const index = Number(control.getAttribute('data-index'));
      if (Number.isInteger(index)) api.act('chooseDraft', {index});
    } else if (action === 'rerollDraft') {
      api.act('rerollDraft');
    } else if (action === 'claimEliteRoulette') {
      api.act('claimEliteRoulette');
    } else if (action === 'setTargeting') {
      const index = Number(control.getAttribute('data-index'));
      const mode = control.getAttribute('data-mode') || undefined;
      if (Number.isInteger(index)) api.act('setTargeting', {index, mode});
    }
  });
}

export function renderBuildPanel(container, state, api) {
  if (!container || typeof container.appendChild !== 'function') return;
  const doc = container.ownerDocument || globalThis.document;
  if (!doc?.createElement) return;
  currentDoc = doc;
  bind(container);
  container.__ffApi = api;

  const ui = api?.getUI?.() || {};
  if ((ui.screen && ui.screen !== 'battle') || !state) {
    container.replaceChildren();
    return;
  }

  const role = container.getAttribute?.('data-ui') || '';
  const lang = langOf(state, api);
  const tr = trFn(api, lang);
  const hasRoulette = Boolean(state.eliteRoulette && !state.eliteRoulette.resolved) || state.phase === 'roulette';
  const hasDraft = state.phase === 'draft' && !hasRoulette;

  if (hasRoulette) {
    if (role === 'panel') { container.replaceChildren(); return; }
    container.replaceChildren(renderEliteRoulette(state, lang, tr));
    return;
  }

  if (hasDraft) {
    if (role === 'panel') { container.replaceChildren(); return; }
    container.replaceChildren(renderDraft(state, lang, tr));
    return;
  }

  if (role === 'overlay') {
    container.replaceChildren();
    return;
  }

  const sheet = renderInspector(state, ui, lang, tr);
  if (sheet) container.replaceChildren(sheet);
  else container.replaceChildren();
}
