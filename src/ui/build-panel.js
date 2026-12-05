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
import {SKILLS, getCard} from '../data/skills.js';
import {formatNum, localize, t as translate} from '../i18n.js';
import {catalogIcon, navIcon} from './icons.js';

let currentDoc = null;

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
    const cardName = info.kind === 'learn'
      ? rawName.replace(/^(学习[:：]\s*|Learn:\s*)/i, '')
      : rawName;
    const cardDesc = loc(info.card.description, lang) || '';
    const rankLabel = info.kind === 'learn'
      ? (lang === 'zh' ? 'NEW' : 'NEW')
      : info.maxRank > 1
        ? `Lv.${info.curRank}→${info.nextRank}`
        : (isTier3 ? 'MAX' : 'Lv.1');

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

    // Sub-tags (Air/Ground or Combo Pair)
    const subTags = [];
    if (info.kind === 'learn') {
      subTags.push(el('span', {
        class: `ff-choice-layer ${info.skill.hitsAir ? 'is-air' : 'is-ground'}`,
        text: info.skill.hitsAir ? tr('hitsAir') : tr('groundOnly'),
      }));
    }
    if (info.kind === 'combo' && Array.isArray(info.card.requiresSkills) && info.card.requiresSkills.length > 1) {
      const pairText = info.card.requiresSkills.map((s) => loc(SKILLS[s]?.shortName, lang) || s).join('+');
      subTags.push(el('span', {class: 'ff-choice-combo-pill', text: pairText}));
    }

    const body = el('span', {class: 'ff-choice-body'}, [
      el('strong', {class: 'ff-choice-name', 'data-testid': `draft-choice-${index}-name`, text: cardName}),
      subTags.length ? el('span', {class: 'ff-choice-subtags'}, subTags) : null,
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

  // Bottom Footer: Reroll CTA + Tap Hint
  const rerollBtn = btn({
    class: `ff-reroll-btn${rerollsLeft > 0 ? ' btn-emerald' : ''}`,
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
  const rolls = Number(r.rolls) || (Array.isArray(r.awardedCards) ? r.awardedCards.length : 1) || 1;
  const tierCls = rolls >= 5 ? 'is-jackpot-5' : rolls >= 3 ? 'is-jackpot-3' : 'is-jackpot-1';
  const headlineKey = rolls >= 5 ? 'roulette5' : rolls >= 3 ? 'roulette3' : 'roulette1';
  const rawAwards = Array.isArray(r.awardedOptions) && r.awardedOptions.length
    ? r.awardedOptions
    : (Array.isArray(r.awardedCards) ? r.awardedCards : []);

  const cards = rawAwards.map((entry) => {
    const id = typeof entry === 'string' ? entry : (entry?.cardId || entry?.id || '');
    const cat = getCard(id);
    const merged = cat || (typeof entry === 'object' ? entry : {});
    return {
      id,
      card: merged,
      skillId: merged?.skillId || entry?.skillId || 'gun',
      tier: merged?.tier || entry?.tier || 2,
      kind: merged?.kind || entry?.kind || 'upgrade',
    };
  });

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

  // 3-Reel Slot Machine Arcade Cabinet Bay
  const reelIcons = [
    cards[0]?.skillId || 'thermobaric',
    cards[1]?.skillId || cards[0]?.skillId || 'electro_pierce',
    cards[2]?.skillId || cards[0]?.skillId || 'dry_ice',
  ];
  const reels = el('div', {class: 'ff-roulette-reels', 'data-testid': 'roulette-reels'}, [
    el('div', {class: 'ff-reel is-r1'}, [catalogIcon(doc, reelIcons[0], 42)]),
    el('div', {class: 'ff-reel is-r2'}, [catalogIcon(doc, reelIcons[1], 42)]),
    el('div', {class: 'ff-reel is-r3 is-mult'}, [
      el('strong', {class: 'ff-reel-mult', text: `×${rolls}`}),
    ]),
  ]);
  modal.append(reels);

  // Awarded Cards List
  const awardList = el('ul', {class: 'ff-roulette-awards', 'data-testid': 'roulette-awards'});
  cards.forEach((item, idx) => {
    const sk = SKILLS[item.skillId] || SKILLS.gun;
    const tInfo = tierTagInfo(item, tr);
    awardList.append(el('li', {
      class: `ff-roulette-item is-tier-${item.tier} ${tInfo.cls}`,
      style: `--delay:${idx * 60}ms;--choice-accent:${sk.color || '#f2c864'}`,
      'data-testid': `roulette-award-${idx}`,
    }, [
      catalogIcon(doc, item.skillId, 38),
      el('div', {class: 'ff-roulette-item-body'}, [
        el('div', {class: 'ff-choice-top'}, [
          el('strong', {text: loc(item.card.name, lang) || item.id}),
          el('span', {class: `ff-choice-tag ${tInfo.cls}`, text: tInfo.label}),
        ]),
        el('span', {class: 'ff-choice-desc', text: loc(item.card.description, lang) || ''}),
      ]),
    ]));
  });
  modal.append(awardList);

  const claimBtn = btn({
    primary: true,
    class: 'ff-roulette-claim-btn',
    'data-action': 'claimEliteRoulette',
    'data-testid': 'btn-claim-roulette',
    text: tr('rouletteClaimAll', {n: cards.length || rolls}),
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

  // Active In-Run Cards Chips
  if (upgEntries.length) {
    const mods = el('div', {class: 'ff-mod-chips', 'data-testid': 'hero-upgrades'});
    for (const [cid, lv] of upgEntries.slice(0, 14)) {
      const card = getCard(cid);
      const isT3 = card && (card.tier >= 3 || card.kind === 'evolution' || card.kind === 'combo');
      mods.append(el('span', {
        class: `ff-mod-chip${isT3 ? ' is-super' : ''}`,
        text: `${loc(card?.name, lang) || cid}${lv > 1 ? ` ×${lv}` : ''}`,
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
