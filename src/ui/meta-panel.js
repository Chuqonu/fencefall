/**
 * Fencefall V14 — Meta-Progression Screens & Post-Battle Settlement.
 *
 * Screens:
 * 1. Lobby (`menu`): Campaign diorama, frontier records, Quick-Action Modals (Ops/Stages/Chests/Patrol/Sync),
 *    Pre-Stage Intel & Deploy CTA.
 * 2. Gatling Parts (`armory`): 6-Part Rotary Gatling Showcase (Fire-Control Optics, Armored Gunshield,
 *    Rotary Barrels, Rotary Drive Motor, Belt Ammo Drum, Hydraulic Stabilizer) with distinct per-part
 *    reinforce specialties, Parts Bag, and Supply Crates. Strictly ZERO gems/runes.
 * 3. Standalone Gem Page (`gems`): S3/S4 LoL-Style 30-Socket Rune Page (9 Marks / 9 Seals / 9 Glyphs /
 *    3 Quintessences) × 3 swappable preset pages, live stat totals, stacked Gem Inventory, 5→1 category
 *    synthesis, lock, and Epic+ wash. Strictly ZERO equipment.
 * 4. Skills (`skills`): Gun Research (Lv.1–30) + 13 Active Skills (Lv.1–31), +2% Global Crit DMG/lv,
 *    expandable Milestone Timeline.
 * 5. Bastion (`bastion`): Bastion Lv.1–120 upgrade (Wall HP, Flat DR, % DR) + 10 Defense Line Skills.
 * 6. Codex & Settings (`codex`, `settings`, `howto`): 18 Zombies + 11 Bosses + 14 Skills + Settings/Sync.
 * 7. Post-Battle Settlement (`results`): 1★–3★ Victory or Fail-safe Defeat Loot & Damage Breakdown.
 */
import {missionButton,missionReport,openMission} from './rematch.js';
import {supplyReport} from './auto-supply.js';
import {canAutoSupply,autoSupplyOn} from '../systems/auto-supply.js';
import {bossPortrait} from '../render/boss-portraits.js';
import {
  CONTRACT_VERSION,
  GEAR_SLOTS,
  RARITIES,
  SKILL_IDS,
  TOTAL_STAGES,
  WAVES_PER_STAGE,
} from '../shared.js';
import {
  BOSS_KINDS,
  ENEMIES,
  REGULAR_ENEMY_KINDS,
  SUMMON_ENEMY_KINDS,
  getEnemyResists,
  getEnemyWeaknesses,
} from '../data/enemies.js';
import {
  CHAPTERS,
  getChapterForStage,
  getStageSpec,
  highestClearedStage,
  highestUnlockedStage,
  isStageUnlocked,
  nextStageId,
  stageClearRecord,
  stageIdFor,
  stageNumber,
  totalStarsEarned,
} from '../data/expeditions.js';
import {
  SKILLS,
  getCard,
  getSkillMetaMultiplier,
} from '../data/skills.js';
import {
  ACTIVE_SKILL_UNLOCK_LEVELS,
  BASTION_MAX_LEVEL,
  CHAPTER_CHEST_MILESTONES,
  GEAR_SLOT_INFO,
  GEM_AFFIXES,
  GEM_AFFIX_SHORT_NAMES,
  GEM_BUCKET_INFO,
  GEM_BUCKET_ORDER,
  GEM_PAGE_COUNT,
  LEFT_GEAR_SLOTS,
  MAX_SWEEPS_PER_DAY,
  NEXT_RARITY,
  RARITY_INDEX,
  RIGHT_GEAR_SLOTS,
  STAGE_KEY_MILESTONE_STEP,
  SUPPLY_CRATES,
  TOTAL_GEM_PAGE_SOCKETS,
  WALL_SKILLS,
  getBastionStats,
  getBastionUpgradeCost,
  getGearForgeCost,
  getGemBucketForAffix,
  getGemWashCost,
  getSkillMaxMetaLevel,
  getSkillUpgradeCost,
  getSlotReinforceAtk,
  getSlotReinforceBonus,
  getSlotReinforceCost,
  getSlotReinforceHp,
} from '../data/meta-catalog.js';
import {
  GEM_BAG_LIMIT,GEAR_BAG_LIMIT,
  previewSupplyCrate,previewStarterPack,
  computeGemPageStats,
  computeMetaStats,
  findGemSocket,
  gemAutoScore,
  getActionableBadges,
  getActiveGemPage,
  getChapterStars,
  getGearItemScore,
  getSavedGearRoutes,
  getMissionStates,
  getPatrolPendingRewards,
  isGemEquippedAnyPage,
} from '../systems/progression.js';
import {
  formatDuration,
  formatGemEffect,
  formatNum,
  formatSubAffix,
  localize,
  t as translate,
} from '../i18n.js';
import * as icons from './icons.js';
import { h, btn, openPanel, confirmRunReplacement } from './controls.js';
import { backupCard, localWarning } from './backups.js';
import { openLoadout, undoGearNotice, equipWithSetReview } from './loadouts.js';
import { battleReview } from './debrief.js';
import { reviewSingle, reviewSpares } from './salvage.js';
import { openGemSynthesis, recycleButton } from './gem-tools.js';
import { bindCrate, crateReceipt, convertedChip, reviewStarter, starterMessage } from './crate-review.js';
import { gemUndo, gemKeepIds, openGemFit, pageName, socketWithReview } from './gem-fit.js';
import { pageRows, appendPageControl } from './bag-page.js';
import { exchangeButton } from './gear-exchange.js';
import { imprintButton } from './engraving.js';
import { setMark } from './gear-sets.js';
import { presetButton } from './presets.js';
import { collectButton, nextRewards } from './rewards.js';
import { patrolProgress, reviewSpace, supplyReceipt } from './supply-report.js';
import { openRefit } from './refit.js';
import { trainingButton, targetWashButton } from './training.js';
import { gemGuideButton } from './gem-guide.js';
import { randomWash, paidWash } from './wash.js';
import { bookButton } from './build-book.js';
import { PLAN_UNLOCK_STAGE, activePlan } from '../systems/blueprints.js';
import { trialButton, trialDetails, trialReport, recordsButton } from './frontier-records.js';
import { getFrontierTrial } from '../data/frontier.js';
import { openTactics, tacticsButton, planDebrief } from './tactics.js';
import { getFrontierObjective } from '../systems/frontier.js';
import { DOCTRINES, FRONTIER_START, getDoctrineGoal } from '../systems/doctrines.js';
import {DEFAULT_CF_WORKER_URL, GITHUB_TOKEN_CREATE_URL} from '../cloud-sync.js';
import {animateNumberRoll} from '../motion.js';
import {emitMenuCameraMode} from './shell.js';

const {bastionWallSvg, catalogIcon, currencyIcon, gemBucketShapeSvg, gemShapeIcon, navIcon, settlementCrestSvg, stageDioramaSvg} = icons;

const SCREENS = ['menu', 'battle', 'armory', 'gems', 'skills', 'bastion', 'codex', 'settings', 'howto', 'results'];

const BUCKET_ICON_KEY = Object.freeze({
  mark: 'rune_mark',
  seal: 'rune_seal',
  glyph: 'rune_glyph',
  quint: 'rune_quint',
});

// =========================================================================
// BILINGUAL TACTICAL UI STRINGS (EN / ZH)
// =========================================================================
export const V11_UI_STRINGS = Object.freeze({
  en: Object.freeze({
    skillsFilterAll: 'ALL',
    skillsFilterReady: 'READY',
    skillsFilterUnlocked: 'UNLOCKED',
    skillsNextMs: 'NEXT',
    skillsMsMax: 'ALL UNLOCKED',
    skillsEmptyFilter: 'No skills match the active filter.',
    lobbySectorTag: 'SECTOR COMMAND',
    lobbyDeployLabel: 'DEPLOY',
    lobbySortiePrefix: 'SORTIE',
    lobbySquadTag: 'TURRET 01',
    lobbyObjSecure: 'OBJECTIVE: SECURE BASTION GATE',
    lobbyObjBoss: 'OBJECTIVE: ELIMINATE SECTOR BOSS',
    lobbyZoneLabel: 'ZONE',
    lobbyThreatLabel: 'THREAT LEVEL',
    lobbyOperatorTag: 'TURRET // M-61 GATLING',
    lobbyBastionJump: 'BASTION',
    bastionPerimeterTag: 'PERIMETER WALL',
  }),
  zh: Object.freeze({
    skillsFilterAll: '全部',
    skillsFilterReady: '可升级',
    skillsFilterUnlocked: '已解锁',
    skillsNextMs: '下阶',
    skillsMsMax: '全里程碑',
    skillsEmptyFilter: '当前筛选下暂无技能。',
    lobbySectorTag: '防区指挥',
    lobbyDeployLabel: '开始部署',
    lobbySortiePrefix: '出击',
    lobbySquadTag: '机枪炮台 01',
    lobbyObjSecure: '目标: 固守防线闸门',
    lobbyObjBoss: '目标: 清除防区首领',
    lobbyZoneLabel: '防区',
    lobbyThreatLabel: '威胁等级',
    lobbyOperatorTag: '炮台 // M-61 重机枪',
    lobbyBastionJump: '城墙防线',
    bastionPerimeterTag: '主防线城墙',
  }),
});

const ROMAN_SECTORS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X',
  'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX', 'XXI', 'XXII', 'XXIII', 'XXIV', 'XXV', 'XXVI', 'XXVII', 'XXVIII', 'XXIX', 'XXX'];

function createDiagonalLeaderSvg(doc) {
  const ns = 'http://www.w3.org/2000/svg';
  const create = (tag, attrs) => {
    const node = typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const svg = create('svg', {
    class: 'ff-leader-svg',
    viewBox: '0 0 320 14',
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  svg.appendChild(create('rect', {x: '0', y: '0', width: '54', height: '2', fill: '#eae5dc', opacity: '0.88'}));
  svg.appendChild(create('line', {x1: '0', y1: '1', x2: '320', y2: '1', stroke: 'rgba(234,229,220,0.42)', 'stroke-width': '1'}));
  svg.appendChild(create('polyline', {
    points: '0,13 154,13 166,1',
    fill: 'none',
    stroke: 'rgba(234,229,220,0.42)',
    'stroke-width': '1',
  }));
  return svg;
}

function createInwardChevrons(doc, dir = 'right') {
  const ns = 'http://www.w3.org/2000/svg';
  const create = (tag, attrs) => {
    const node = typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const svg = create('svg', {
    class: `ff-cta-chev is-${dir}`,
    viewBox: '0 0 18 14',
    width: '16',
    height: '12',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.8',
    'stroke-linecap': 'square',
    'stroke-linejoin': 'miter',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  if (dir === 'right') {
    svg.appendChild(create('polyline', {points: '2,2 7,7 2,12'}));
    svg.appendChild(create('polyline', {points: '8,2 13,7 8,12'}));
  } else {
    svg.appendChild(create('polyline', {points: '16,2 11,7 16,12'}));
    svg.appendChild(create('polyline', {points: '10,2 5,7 10,12'}));
  }
  return svg;
}

function wrapDoubleFramedCta(doc, buttonEl, active = true) {
  const wrap = h(doc, 'div', {
    className: `ff-cta-double${active ? ' is-armed' : ' is-locked'}`,
    'data-double-frame': 'true',
  });
  const ns = 'http://www.w3.org/2000/svg';
  const create = (tag, attrs) => {
    const node = typeof doc.createElementNS === 'function' ? doc.createElementNS(ns, tag) : doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const frameSvg = create('svg', {
    class: 'ff-cta-outer-svg',
    viewBox: '0 0 320 68',
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  frameSvg.appendChild(create('polygon', {
    points: '14,1 319,1 319,54 306,67 1,67 1,14',
    fill: 'none',
    stroke: active ? '#f5a60a' : 'rgba(234,229,220,0.22)',
    'stroke-width': '1.4',
    'vector-effect': 'non-scaling-stroke',
  }));
  wrap.append(frameSvg, buttonEl);
  return wrap;
}

function v11t(lang, key, vars) {
  const dict = lang === 'zh' ? V11_UI_STRINGS.zh : V11_UI_STRINGS.en;
  let out = dict[key] ?? V11_UI_STRINGS.en[key] ?? key;
  if (vars && typeof vars === 'object') {
    for (const [k, v] of Object.entries(vars)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
}

const hostStateMap = new WeakMap();

const local = {
  screen: null,
  stageNum: null,
  chapterIdx: null,
  lastSyncedSelected: null,
  lastProfileRef: null,
  selectedGearSlot: 'helmet',
  armorySubTab: 'gear',
  gemBucketFilter: 'all',
  gemRarityFilter: 'all',
  gemEffectFilter: 'all',
  gearSlotFilter: 'all',
  expandedSkill: null,
  skillFilter: 'all',
  codexTab: 'zombies',
  codexSearch: '',
  codexFilter: 'all',
  confirmAbandon: false,
  lastCratePull: null,
  animatedCratePull: null,
  justClaimedStarter: false,
  lobbyModal: null,
  supplyReceipt: null,
  supplyInspect: null,
  partModal: null,
  partSpecsModalOpen: false,
  gemModal: null,
  gemStatsModalOpen: false,
  accountOpen: false,
  codeInput: '',
  syncLink: '',
  cloudProviderTab: 'cloudflare',
  cfEndpointInput: '',
  cfCodeInput: '',
  cfPinInput: '',
  cloudTokenInput: '',
  cloudPairLink: '',
  exportText: '',
  importText: '',
  flash: null,
  flashTimer: null,
};

function renderGatlingShowcase(doc, size = 148, opts = {}) {
  if (typeof icons.gatlingTurretSvg === 'function') {
    return icons.gatlingTurretSvg(doc, size, opts);
  }
  return catalogIcon(doc, 'hero', 58);
}

// A phone may be rotated or its window moved to a larger display without
// rebuilding the lobby. Keep one listener per window and no stale DOM refs.
const showcaseWindows=new WeakSet();
function mountWideTurret(doc,host) {
  const view=doc.defaultView;
  const wide=view?.matchMedia?.('(min-width: 880px) and (min-height: 565px)');
  if (wide?.matches) host.append(renderGatlingShowcase(doc,225));
  if (!wide?.addEventListener || showcaseWindows.has(view)) return;
  showcaseWindows.add(view);
  wide.addEventListener('change',event=>{
    if(!event.matches)return;
    const target=doc.querySelector('.ff-base-showcase');
    if(target && !target.querySelector('.m-gatling-stage-svg'))target.append(renderGatlingShowcase(doc,225));
  });
}

function formatSpecialtyStatValue(slot, bonus, lang) {
  const info = GEAR_SLOT_INFO[slot];
  if (!info || !bonus) return '';
  const val = Number(bonus[info.specialtyStat]) || 0;
  if (info.specialtyUnit === 'flat') {
    return `+${formatNum(Math.round(val), lang)}`;
  }
  const pct = Math.round(val * 1000) / 10;
  return `+${pct}%`;
}

function compactChapterOption(ch, chStars, chUnlocked, lang) {
  const lock = chUnlocked ? '' : (lang === 'zh' ? '[未解锁] ' : '[Locked] ');
  if (lang === 'en') {
    const raw = loc(ch.shortName, 'en') || '';
    const concise = raw.length > 10 ? raw.split(/\s+/)[0] : raw;
    const starSuffix = chStars > 0 ? ` ★${chStars}` : '';
    return `${lock}Ch.${ch.id} · ${concise} (${ch.stageStart}-${ch.stageEnd})${starSuffix}`;
  }
  return `${lock}${loc(ch.name, lang)} (${ch.stageStart}-${ch.stageEnd}) ★${chStars}/30`;
}

function gemBucketOf(gem) {
  if (!gem) return 'mark';
  if (gem.bucket && GEM_BUCKET_INFO[gem.bucket]) return gem.bucket;
  return getGemBucketForAffix(gem.affixId);
}

/**
 * Finds the best socket index in the active S3/S4 LoL Gem Page for a gem's category bucket:
 * 1. First empty socket in `activePage.sockets[bucket]`.
 * 2. If full and `!strictUpgradeOnly`, replaces weakest unlocked socket in that bucket.
 * 3. If `strictUpgradeOnly`, only replaces weakest unlocked socket if `gemAutoScore(gem)` is strictly higher.
 */
function findSmartGemPageSocket(profile, gem, {strictUpgradeOnly = false} = {}) {
  if (!gem || !profile?.gems) return { bucket: 'mark', socketIdx: -1 };
  const bucket = gemBucketOf(gem);
  const cap = GEM_BUCKET_INFO[bucket]?.cap || 9;
  const page = getActiveGemPage(profile);
  const sockets = Array.isArray(page?.sockets?.[bucket]) ? page.sockets[bucket] : [];
  const bagMap = new Map((profile.gems.bag || []).map((x) => [x.id, x]));

  for (let i = 0; i < cap; i += 1) {
    if (!sockets[i]) return { bucket, socketIdx: i };
  }

  let weakestIdx = -1;
  let weakestScore = Infinity;
  for (let i = 0; i < cap; i += 1) {
    const curGem = sockets[i] ? bagMap.get(sockets[i]) : null;
    if (curGem?.locked || curGem?.pendingWash) continue;
    const sc = curGem ? gemAutoScore(curGem, profile.doctrines?.active) : -1;
    if (sc < weakestScore) {
      weakestScore = sc;
      weakestIdx = i;
    }
  }
  if (weakestIdx < 0) return { bucket, socketIdx: -1 };
  if (strictUpgradeOnly && gemAutoScore(gem, profile.doctrines?.active) <= weakestScore) {
    return { bucket, socketIdx: -1 };
  }
  return { bucket, socketIdx: weakestIdx };
}

function tr(api, lang, key, vars) {
  try {
    const val = api?.t?.(key, vars);
    if (typeof val === 'string' && val !== key) return val;
  } catch { /* fallback */ }
  return translate(lang, key, vars);
}

function loc(value, lang) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return localize(value, lang) || value[lang] || value.en || value.zh || '';
}

function frontierActions(ctx) {
  return {
    visit(stage) {
      local.lobbyModal = null;
      local.stageNum = stage;
      local.chapterIdx = getChapterForStage(stage).index;
      const res = act(ctx, 'selectStage', {stage});
      if (res?.ok && ctx.screen !== 'menu') act(ctx, 'screen', {name: 'menu'});
    },
    bag() {
      local.lobbyModal=null;
      sourceActions(ctx).bag();
    },
    review(stage,id,goal) {
      sourceActions(ctx).visit(stage,id,true,true,goal);
    },
    deployMission(stage) {
      local.lobbyModal=null;
      act(ctx,'start',{stage,rematch:true});
    },
    inspect(item){inspectSupply(ctx,'gems',item);},
    deploy(stage,trialFocus) {
      local.lobbyModal = null;
      act(ctx, 'start', {stage, trial: true, trialFocus});
    },
  };
}

function sourceActions(ctx) {
  const {doc,lang,api,profile}=ctx;
  const zh=lang==='zh';
  const notify=(...args)=>setFlash(ctx,...args);
  return {
    notify,
    mission(n,trigger){openMission(ctx,trigger,frontierActions(ctx),n);},
    inspect(item){inspectSupply(ctx,'gems',item);},
    bag() {
      local.gemModal=null;
      local.gemStatsModalOpen=false;
      local.gemBucketFilter=local.gemRarityFilter=local.gemEffectFilter='all';
      if(ctx.screen==='gems')ctx.rerender();
      else act(ctx,'screen',{name:'gems'});
      doc.querySelector?.('[data-testid="gem-bag-section"]')?.scrollIntoView?.({block:'start'});
    },
    visit(stage,id,trial,review,trackedGoal) {
      if(api.getProfile()!==profile || !isStageUnlocked(profile,stage))return;
      frontierActions(ctx).visit(stage);
      const trigger=doc.querySelector?.('[data-testid="btn-tactics"]');
      const menu={...ctx,screen:'menu',rerender:()=>ctx.rerenderScreen('menu')};
      const checkTrial=()=>{
        if(!trial || api.getProfile()!==profile || (!trackedGoal&&profile.doctrines?.active!==id))return;
        const control=doc.querySelector?.('[data-testid="btn-trial-lobby"]');
        trialDetails(menu,stage,control||trigger,frontierActions(menu),trackedGoal);
      };
      const prepare=()=>{menu.rerender();checkTrial();};
      // Navigation is explicit. Tactic, socket page, equipment and deployment
      // remain unchanged until the player confirms them in their own panels.
      if(!review){checkTrial();return;}
      if(id) {
        openTactics(menu,getStageSpec(stage),trigger,prepare,id);
      } else {
        const panel=openPanel(ctx,{id:'source-standard',trigger,
          title:zh?'核对基础战术':'Review standard tactic',
          subtitle:zh?'第 '+stage+' 关 · 试炼':'Trial · Stage '+stage});
        panel.body.append(h(doc,'p',{text:zh?'这项首胜奖励需要停用战术。当前宝石页和部件保持不变。'
          :'This first-win reward requires the standard tactic. Your gem page and parts stay as they are.'}));
        const keep=btn(ctx,{testid:'btn-source-keep',label:zh?'保留当前':'Keep tactic'});
        const stop=btn(ctx,{testid:'btn-source-stop',label:zh?'停用战术':'Use standard',primary:true});
        keep.addEventListener('click',panel.close);
        stop.addEventListener('click',()=>{
          if(!stop.disabled && api.getProfile()===profile && api.act('configureDoctrine',{id:null}).ok) {
            stop.disabled=true;
            panel.close();
            prepare();
          }
        });
        panel.foot.append(keep,stop);
        panel.show();
        keep.focus?.({preventScroll:true});
      }
    },
  };
}

function act(ctx, action, payload, confirmed = false) {
  const current = ctx.run;
  if (!confirmed && (action === 'start' || action === 'restart') && current
      && !['victory', 'defeat', 'abandon'].includes(current.phase)) {
    confirmRunReplacement(ctx, current, ctx.doc.activeElement, action === 'restart',
      () => act(ctx, action, payload, true));
    return {ok: false, pending: true};
  }
  try {
    const res = ctx.api?.act?.(action, payload);
    if (res && !res.ok && res.reason) {
      setFlash(ctx, 'warn', res.reason);
      return res;
    }
    // Let the shell own the screen swap. Redrawing the old lobby here
    // creates a spurious paused-run banner underneath the deployment.
    if (res?.ok && ['start','restart','resume','endless'].includes(action)
        && ctx.api?.getUI?.()?.screen === 'battle') return res;
    if (action === 'screen' && res?.ok && payload?.name && typeof ctx.rerenderScreen === 'function') {
      ctx.rerenderScreen(payload.name);
    } else {
      ctx.rerender();
    }
    return res;
  } catch {
    return {ok: false, reason: 'error'};
  }
}

function reviewRefit(ctx,trigger,stage) {
  openRefit(ctx,trigger,stage,{
    onApplied(result) {
      ctx.rerender();
      setFlash(ctx,'ok','refitDone',{n:result.levels},{powerDelta:result.powerGain});
    },
    manual: ctx.screen === 'armory' ? null : () => act(ctx,'screen',{name:'armory'}),
  });
}

function batchButton(ctx,kind,id,mode) {
  return trainingButton(ctx,kind,id,quote => {
    ctx.rerender();
    setFlash(ctx,'ok','trainingDone',{n:quote.count},{powerDelta:quote.powerGain});
  },mode);
}

function readCombatPower(profile) {
  try {
    const stats = computeMetaStats(profile);
    return Math.round(Number(stats?.combatPower ?? stats?.power ?? 0) || 0);
  } catch {
    return 0;
  }
}

function actWithPowerDelta(ctx, action, payload) {
  const beforeProfile = ctx.api?.getProfile?.() ?? ctx.profile;
  const prevPower = readCombatPower(beforeProfile);
  const res = act(ctx, action, payload);
  if (!res?.ok) return {res, deltaPower: 0};
  const afterProfile = ctx.api?.getProfile?.() ?? ctx.profile;
  const nextPower = readCombatPower(afterProfile);
  return {res, deltaPower: nextPower - prevPower};
}

function pulseHighlightElement(el, reducedMotion = false) {
  if (!el || !el.classList?.add || !el.classList?.remove) return;
  el.classList.remove('is-spotlight-pulse');
  if (!reducedMotion) {
    try { void el.offsetWidth; } catch { /* ignore stub */ }
  }
  el.classList.add('is-spotlight-pulse');
  if (typeof globalThis.setTimeout === 'function') {
    const timer = globalThis.setTimeout(() => {
      try { el.classList?.remove?.('is-spotlight-pulse'); } catch { /* ignore */ }
    }, 1450);
    if (typeof timer?.unref === 'function') timer.unref();
  }
}

function setFlash(ctx, kind, keyOrText, vars, extra = null) {
  if (local.flashTimer) {
    try { clearTimeout(local.flashTimer); } catch { /* ignore */ }
    local.flashTimer = null;
  }
  const translated = tr(ctx.api, ctx.lang, keyOrText, vars);
  const deltaNum = Math.round(Number(extra?.powerDelta) || 0);
  const flashObj = {
    kind,
    text: translated,
    powerDelta: deltaNum,
    ctaLabel: extra?.ctaLabel || null,
    ctaTestid: extra?.ctaTestid || null,
    onCta: extra?.onCta || null,
  };
  local.flash = flashObj;
  if (typeof ctx.renderToast === 'function') ctx.renderToast();
  else ctx.rerender();
  if (typeof globalThis.window !== 'undefined' && typeof globalThis.setTimeout === 'function') {
    const ms = flashObj.ctaLabel ? 6500 : 3800;
    const timer = globalThis.setTimeout(() => {
      if (local.flash === flashObj) {
        local.flash = null;
        local.flashTimer = null;
        try {
          if (typeof ctx.renderToast === 'function') ctx.renderToast();
          else ctx.rerender();
        } catch { /* ignore */ }
      }
    }, ms);
    if (typeof timer?.unref === 'function') timer.unref();
    local.flashTimer = timer;
  }
}

function starRow(doc, earned, max = 3, className = 'm-stars', {staggerStamp = false} = {}) {
  const wrap = h(doc, 'span', {className, 'aria-label': `${earned}/${max}`});
  for (let i = 1; i <= max; i += 1) {
    const lit = i <= earned;
    wrap.append(h(doc, 'span', {
      className: `m-star${lit ? ' is-lit' : ''}${lit && staggerStamp ? ' is-star-stamp' : ''}`,
      style: lit && staggerStamp ? `--star-delay:${(i - 1) * 150}ms` : undefined,
      text: '★',
    }));
  }
  return wrap;
}

function renderEnemyIntelTags(ctx, enemyDef) {
  const {doc, api, lang} = ctx;
  const wrap = h(doc, 'div', {className: 'intel-tags'});
  wrap.append(h(doc, 'span', {
    className: `intel-tag ${enemyDef.layer === 'air' ? 'is-air' : 'is-ground'}`,
    text: tr(api, lang, enemyDef.layer === 'air' ? 'layer.air' : 'layer.ground'),
  }));
  if (enemyDef.special?.ranged) {
    wrap.append(h(doc, 'span', {className: 'intel-tag is-ranged', text: tr(api, lang, 'rangedTag')}));
  }
  if (enemyDef.special?.healer) {
    wrap.append(h(doc, 'span', {className: 'intel-tag is-healer', text: tr(api, lang, 'healerTag')}));
  }
  for (const w of getEnemyWeaknesses(enemyDef)) {
    wrap.append(h(doc, 'span', {
      className: `intel-tag is-weak is-el-${w.type}`,
      text: `${tr(api, lang, `elemShort.${w.type}`)}+${w.bonusPct}%`,
    }));
  }
  for (const r of getEnemyResists(enemyDef)) {
    if (r.kind === 'ground_immune') continue; // Air badge already shown; add explicit 免地 tag
    const lbl = r.kind === 'immune'
      ? tr(api, lang, `immune.${r.type}`)
      : r.kind === 'resist'
        ? `${tr(api, lang, `elemShort.${r.type}`)}-${r.reducePct}%`
        : loc(r.label, lang);
    wrap.append(h(doc, 'span', {
      className: `intel-tag ${r.kind === 'immune' || r.kind === 'heal_on_freeze' ? 'is-imm' : 'is-res'}`,
      text: lbl,
    }));
  }
  if (enemyDef.layer === 'air') {
    wrap.append(h(doc, 'span', {className: 'intel-tag is-imm', text: tr(api, lang, 'immune.ground')}));
  }
  return wrap;
}

// =========================================================================
// 0. PASSWORDLESS CODE LOGIN + VIP UNLIMITED DIAMONDS + CROSS-DEVICE SYNC
// =========================================================================
function formatSyncClock(ts) {
  if (!ts) return '';
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  } catch {
    return '';
  }
}

function modalCloseBtn(ctx, onClose, testid = 'btn-close-modal') {
  const b = btn(ctx, {
    testid,
    className: 'm-modal-close',
    label: '×',
    'aria-label': tr(ctx.api, ctx.lang, 'closeModal'),
  });
  b.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    onClose?.();
  });
  return b;
}

function accountCard(ctx, {alwaysOpen = false, asModal = false, isOpen = false, onClose = null} = {}) {
  const {doc, api, lang, profile} = ctx;
  const acct = api?.getAccount?.() || {code: profile?.accountCode || null, vip: profile?.unlimitedDiamonds === true, recentCodes: []};
  const cloud = api?.getCloudSync?.() || acct.cloud || {connected: false, status: 'off', user: '', lastSyncAt: 0, error: ''};
  const code = acct.code || null;
  const isVip = acct.vip === true || profile?.unlimitedDiamonds === true;
  const recent = Array.isArray(acct.recentCodes) ? acct.recentCodes : [];
  const expanded = alwaysOpen || local.accountOpen;

  const modalCls = asModal ? ` m-lobby-modal${isOpen ? ' is-modal-open' : ''}` : '';
  const card = h(doc, 'section', {
    className: `m-card m-account-card${isVip ? ' is-vip' : ''}${modalCls}`,
    'data-testid': 'account-card',
    'data-modal': asModal ? 'account' : undefined,
  });

  const handleCloudPromise = (promise, connectedJustNow = false) => {
    if (!promise || typeof promise.then !== 'function') return;
    promise.then((r) => {
      if (r?.ok) {
        const isCf = r.provider === 'cloudflare';
        if (r.direction === 'pulled') {
          local.stageNum = null;
          local.chapterIdx = null;
          local.lastSyncedSelected = null;
          ctx.rerender();
          setFlash(ctx, 'ok', r.conflictResolved ? 'cfConflictPulled' : 'cloudPulledMsg');
        } else if (r.direction === 'pushed') {
          const okKey = isCf
            ? (r.registered ? 'cfRegisteredMsg' : (connectedJustNow ? 'cfConnectedMsg' : 'cfPushedMsg'))
            : (connectedJustNow ? 'cloudConnectedMsg' : 'cloudPushedMsg');
          ctx.rerender();
          setFlash(ctx, 'ok', okKey);
        } else {
          const okKey = isCf
            ? (r.registered ? 'cfRegisteredMsg' : (connectedJustNow ? 'cfConnectedMsg' : 'cloudUpToDateMsg'))
            : (connectedJustNow ? 'cloudConnectedMsg' : 'cloudUpToDateMsg');
          ctx.rerender();
          setFlash(ctx, 'ok', okKey);
        }
      } else {
        ctx.rerender();
        setFlash(ctx, 'warn', r?.reason || 'cloudApiError');
      }
    }).catch(() => {
      ctx.rerender();
      setFlash(ctx, 'warn', 'cloudNetworkError');
    });
  };

  const submitCode = (raw) => {
    const val = String(raw || '').trim();
    if (!val) {
      setFlash(ctx, 'warn', 'invalidCode');
      return;
    }
    const res = act(ctx, 'loginCode', {input: val});
    if (res?.ok) {
      local.codeInput = '';
      local.syncLink = '';
      local.cloudPairLink = '';
      local.stageNum = null;
      local.chapterIdx = null;
      local.lastSyncedSelected = null;
      local.accountOpen = false;
      local.lobbyModal = null;
      ctx.rerender();
      if (res.cloud && res.promise) {
        handleCloudPromise(res.promise, true);
        return;
      }
      const shownCode = res.code || tr(api, lang, 'guestMode');
      if (res.synced) setFlash(ctx, 'ok', 'syncRestored', {code: shownCode});
      else if (res.vip) setFlash(ctx, 'ok', 'loggedInVip', {code: shownCode});
      else setFlash(ctx, 'ok', 'loggedInAs', {code: shownCode});
    } else {
      setFlash(ctx, 'warn', res?.reason || 'invalidCode');
    }
  };

  const cloudChipLabel = cloud.status === 'syncing'
    ? tr(api, lang, 'cloudStatusSyncing')
    : cloud.status === 'error'
      ? tr(api, lang, 'cloudStatusError')
      : cloud.lastSyncAt
        ? tr(api, lang, 'cloudStatusSynced', {time: formatSyncClock(cloud.lastSyncAt)})
        : tr(api, lang, 'cloudConnected');

  // Slim header row
  const head = h(doc, 'div', {className: 'm-account-head'});
  const identity = h(doc, 'div', {className: 'm-account-id'}, [
    h(doc, 'span', {className: `m-account-ico${isVip ? ' is-vip' : ''}`, 'aria-hidden': 'true'}, [
      navIcon(doc, isVip ? 'diamond' : 'user', 16),
    ]),
    h(doc, 'div', {className: 'm-account-meta'}, [
      h(doc, 'strong', {
        className: 'm-account-name',
        'data-testid': 'account-status',
        text: code || tr(api, lang, 'guestMode'),
      }),
      isVip
        ? h(doc, 'span', {className: 'm-vip-badge', 'data-testid': 'account-vip-badge', text: tr(api, lang, 'vipUnlimited')})
        : h(doc, 'span', {className: 'm-account-sub', text: tr(api, lang, 'accountTitle')}),
      cloud.connected
        ? h(doc, 'span', {
            className: `m-cloud-pill is-${cloud.status || 'idle'}`,
            'data-testid': 'account-cloud-badge',
          }, [
            navIcon(doc, 'cloud', 11),
            h(doc, 'span', {text: cloudChipLabel}),
          ])
        : null,
    ]),
  ]);

  if (!alwaysOpen) {
    const toggleBtn = btn(ctx, {
      testid: 'btn-toggle-account',
      className: `m-account-toggle${expanded ? ' is-active' : ''}`,
      label: expanded ? tr(api, lang, 'collapseAccount') : tr(api, lang, 'switchAccount'),
      pressed: expanded,
    });
    toggleBtn.addEventListener('click', () => {
      local.accountOpen = !local.accountOpen;
      ctx.rerender();
    });
    const headTools = h(doc, 'div', {className: 'm-modal-head-tools'}, [
      toggleBtn,
      onClose ? modalCloseBtn(ctx, onClose, 'btn-close-modal-account') : null,
    ]);
    head.append(identity, headTools);
  } else {
    head.append(identity);
  }
  card.append(head);

  if (!expanded) return card;

  // Full Expanded Drawer: Code Switch + Recent Chips + GitHub Gist Auto Cloud Sync + 1-Tap Sync Link + VIP Tools
  const body = h(doc, 'div', {className: 'm-account-body', 'data-testid': 'account-drawer'});

  const formRow = h(doc, 'div', {className: 'm-account-row'});
  const input = h(doc, 'input', {
    type: 'text',
    className: 'm-code-input',
    'data-testid': 'input-login-code',
    placeholder: tr(api, lang, 'loginCodePlaceholder'),
    value: local.codeInput,
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
  });
  input.addEventListener('input', (e) => { local.codeInput = e.target.value; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitCode(input.value);
    }
  });
  const loginBtn = btn(ctx, {
    testid: 'btn-login-code',
    label: tr(api, lang, 'loginBtn'),
    primary: true,
    className: 'm-code-submit',
  });
  loginBtn.addEventListener('click', () => submitCode(input.value));
  formRow.append(input, loginBtn);
  body.append(formRow);

  if (recent.length > 0 || code) {
    const chips = h(doc, 'div', {className: 'm-recent-row'});
    for (const item of recent) {
      const active = item === code;
      const chip = btn(ctx, {
        testid: `recent-code-${item}`,
        className: `m-recent-chip${active ? ' is-active' : ''}`,
        label: item,
        disabled: active,
      });
      chip.addEventListener('click', () => submitCode(item));
      chips.append(chip);
    }
    if (code) {
      const outBtn = btn(ctx, {
        testid: 'btn-logout-account',
        className: 'm-recent-chip is-logout',
        label: tr(api, lang, 'logoutGuest'),
      });
      outBtn.addEventListener('click', () => {
        const res = act(ctx, 'logoutAccount');
        if (res?.ok) {
          local.syncLink = '';
          local.cloudPairLink = '';
          local.stageNum = null;
          local.chapterIdx = null;
          local.lastSyncedSelected = null;
          ctx.rerender();
          setFlash(ctx, 'ok', 'loggedOutGuest');
        }
      });
      chips.append(outBtn);
    }
    body.append(chips);
  }

  // --- Multi-Provider Automatic Multi-Device Cloud Sync (Cloudflare Workers KV/D1 & GitHub Gist) ---
  const isCfConnected = cloud.connected && cloud.provider === 'cloudflare';
  const activeCloudTab = local.cloudProviderTab === 'gist' ? 'gist' : 'cloudflare';
  const cloudBox = h(doc, 'div', {
    className: `m-cloud-box${cloud.connected ? ' is-connected' : ''}`,
    'data-testid': 'cloud-sync-box',
  });
  const cloudHeadTitle = cloud.connected
    ? (isCfConnected
        ? tr(api, lang, 'cfConnectedAs', {user: cloud.user || code || ''})
        : (cloud.user ? tr(api, lang, 'cloudConnectedAs', {user: cloud.user}) : tr(api, lang, 'cloudConnected')))
    : (activeCloudTab === 'cloudflare' ? tr(api, lang, 'cfTitle') : tr(api, lang, 'cloudTitle'));
  const cloudHead = h(doc, 'div', {className: 'm-cloud-head'}, [
    h(doc, 'span', {className: 'm-cloud-title'}, [
      navIcon(doc, 'cloud', 14),
      h(doc, 'strong', {text: cloudHeadTitle}),
      cloud.connected
        ? h(doc, 'span', {
            className: 'm-cloud-provider-tag',
            'data-testid': 'cloud-provider-tag',
            text: isCfConnected
              ? (cloud.remoteRev > 0 ? `CF · v${cloud.remoteRev}` : 'CF KV')
              : 'Gist',
          })
        : null,
    ]),
    cloud.connected
      ? h(doc, 'span', {className: `m-cloud-pill is-${cloud.status || 'idle'}`, text: cloudChipLabel})
      : null,
  ]);
  cloudBox.append(cloudHead);

  if (!cloud.connected) {
    const providerTabs = h(doc, 'div', {className: 'm-cloud-tabs', role: 'tablist'});
    const cfTabBtn = btn(ctx, {
      testid: 'btn-cloud-tab-cf',
      className: `m-cloud-tab${activeCloudTab === 'cloudflare' ? ' is-active' : ''}`,
      label: tr(api, lang, 'cfTab'),
      pressed: activeCloudTab === 'cloudflare',
    });
    cfTabBtn.addEventListener('click', () => {
      local.cloudProviderTab = 'cloudflare';
      ctx.rerender();
    });
    const gistTabBtn = btn(ctx, {
      testid: 'btn-cloud-tab-gist',
      className: `m-cloud-tab${activeCloudTab === 'gist' ? ' is-active' : ''}`,
      label: tr(api, lang, 'gistTab'),
      pressed: activeCloudTab === 'gist',
    });
    gistTabBtn.addEventListener('click', () => {
      local.cloudProviderTab = 'gist';
      ctx.rerender();
    });
    providerTabs.append(cfTabBtn, gistTabBtn);
    cloudBox.append(providerTabs);

    if (cloud.status === 'error' && cloud.error) {
      cloudBox.append(h(doc, 'p', {className: 'm-cloud-err', text: tr(api, lang, cloud.error)}));
    }

    if (activeCloudTab === 'cloudflare') {
      cloudBox.append(h(doc, 'p', {className: 'm-cloud-hint', text: tr(api, lang, 'cfHint')}));
      const initialEp = local.cfEndpointInput || cloud.endpoint || DEFAULT_CF_WORKER_URL || '';
      const initialCode = local.cfCodeInput || code || '';
      const form = h(doc, 'div', {className: 'm-cloud-form'});

      const epInp = h(doc, 'input', {
        type: 'url',
        className: 'm-code-input m-cloud-input',
        'data-testid': 'input-cf-endpoint',
        placeholder: tr(api, lang, 'cfEndpointPlaceholder'),
        value: initialEp,
        autocomplete: 'off',
        spellcheck: 'false',
      });
      epInp.addEventListener('input', (e) => { local.cfEndpointInput = e.target.value; });

      const credRow = h(doc, 'div', {className: 'm-row-2'});
      const cfCodeInp = h(doc, 'input', {
        type: 'text',
        className: 'm-code-input m-cloud-input',
        'data-testid': 'input-cf-code',
        placeholder: tr(api, lang, 'cfCodePlaceholder'),
        value: initialCode,
        autocomplete: 'off',
        autocapitalize: 'characters',
        spellcheck: 'false',
      });
      cfCodeInp.addEventListener('input', (e) => { local.cfCodeInput = e.target.value; });

      const cfPinInp = h(doc, 'input', {
        type: 'password',
        className: 'm-code-input m-cloud-input',
        'data-testid': 'input-cf-pin',
        placeholder: tr(api, lang, 'cfPinPlaceholder'),
        value: local.cfPinInput,
        autocomplete: 'off',
        spellcheck: 'false',
      });
      cfPinInp.addEventListener('input', (e) => { local.cfPinInput = e.target.value; });

      const submitCf = () => {
        const res = act(ctx, 'cloudConnectWorker', {
          endpoint: epInp.value,
          code: cfCodeInp.value,
          pin: cfPinInp.value,
        });
        if (res?.ok) {
          local.cfPinInput = '';
          local.cloudPairLink = '';
          handleCloudPromise(res.promise, true);
        } else {
          setFlash(ctx, 'warn', res?.reason || 'cloudApiError');
        }
      };

      cfPinInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitCf();
        }
      });

      credRow.append(cfCodeInp, cfPinInp);

      const cfBtn = btn(ctx, {
        testid: 'btn-cf-connect',
        className: 'm-full-btn m-cloud-btn btn-emerald',
        label: tr(api, lang, 'cfConnectBtn'),
      });
      cfBtn.addEventListener('click', submitCf);

      form.append(credRow, cfBtn);
      if (DEFAULT_CF_WORKER_URL) {
        const adv = h(doc, 'details', {className: 'm-cloud-adv'}, [
          h(doc, 'summary', {
            className: 'm-cloud-hint',
            text: lang === 'zh' ? '高级：更换自定义 Worker 服务器' : 'Advanced: custom Worker server URL',
          }),
          epInp,
        ]);
        form.append(adv);
      } else {
        form.prepend(epInp);
      }
      cloudBox.append(form);
    } else {
      cloudBox.append(
        h(doc, 'p', {className: 'm-cloud-hint', text: tr(api, lang, 'cloudHint')}),
        h(doc, 'a', {
          className: 'm-cloud-token-link',
          href: GITHUB_TOKEN_CREATE_URL,
          target: '_blank',
          rel: 'noopener noreferrer',
          'data-testid': 'link-create-gh-token',
          text: tr(api, lang, 'cloudCreateToken'),
        })
      );
      const submitCloud = (raw) => {
        const val = String(raw || '').trim();
        const res = act(ctx, 'cloudConnect', {token: val});
        if (res?.ok) {
          local.cloudTokenInput = '';
          local.cloudPairLink = '';
          handleCloudPromise(res.promise, true);
        } else {
          setFlash(ctx, 'warn', res?.reason || 'cloudInvalidToken');
        }
      };
      const tokRow = h(doc, 'div', {className: 'm-account-row'});
      const tokInp = h(doc, 'input', {
        type: 'password',
        className: 'm-code-input m-cloud-input',
        'data-testid': 'input-cloud-token',
        placeholder: tr(api, lang, 'cloudTokenPlaceholder'),
        value: local.cloudTokenInput,
        autocomplete: 'off',
        spellcheck: 'false',
      });
      tokInp.addEventListener('input', (e) => { local.cloudTokenInput = e.target.value; });
      tokInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitCloud(tokInp.value);
        }
      });
      const connBtn = btn(ctx, {
        testid: 'btn-cloud-connect',
        className: 'm-code-submit btn-emerald',
        label: tr(api, lang, 'cloudConnectBtn'),
      });
      connBtn.addEventListener('click', () => submitCloud(tokInp.value));
      tokRow.append(tokInp, connBtn);
      cloudBox.append(tokRow);
    }
  } else {
    if (cloud.status === 'error' && cloud.error) {
      cloudBox.append(h(doc, 'p', {className: 'm-cloud-err', text: tr(api, lang, cloud.error)}));
    }
    const actRow = h(doc, 'div', {className: 'm-row-2'});
    const nowBtn = btn(ctx, {
      testid: 'btn-cloud-sync-now',
      className: 'm-cloud-btn btn-emerald',
      disabled: cloud.status === 'syncing',
    }, [navIcon(doc, 'sync', 14), h(doc, 'span', {text: tr(api, lang, 'cloudSyncNow')})]);
    nowBtn.addEventListener('click', () => {
      const res = act(ctx, 'cloudSyncNow');
      if (res?.ok) handleCloudPromise(res.promise, false);
    });
    const discBtn = btn(ctx, {
      testid: 'btn-cloud-disconnect',
      className: 'm-cloud-btn is-muted',
      label: tr(api, lang, 'cloudDisconnect'),
    });
    discBtn.addEventListener('click', () => {
      const res = act(ctx, 'cloudDisconnect');
      if (res?.ok) {
        local.cloudPairLink = '';
        ctx.rerender();
        setFlash(ctx, 'ok', 'cloudDisconnectedMsg');
      }
    });
    actRow.append(nowBtn, discBtn);
    cloudBox.append(actRow);

    const pairBtn = btn(ctx, {
      testid: 'btn-cloud-pair-link',
      className: 'm-full-btn m-sync-btn',
    }, [navIcon(doc, 'cloud', 14), h(doc, 'span', {text: tr(api, lang, 'cloudPairDevice')})]);
    pairBtn.addEventListener('click', () => {
      const res = act(ctx, 'getCloudPairingLink');
      if (res?.ok && res.url) {
        local.cloudPairLink = res.url;
        ctx.rerender();
        setFlash(ctx, 'ok', 'cloudPairCopied');
        if (globalThis.navigator?.clipboard?.writeText) {
          globalThis.navigator.clipboard.writeText(res.url).catch(() => {});
        }
      }
    });
    cloudBox.append(pairBtn);

    if (local.cloudPairLink) {
      const pairOut = h(doc, 'input', {
        type: 'text',
        className: 'm-sync-url',
        'data-testid': 'cloud-pair-output',
        readonly: 'true',
        value: local.cloudPairLink,
      });
      pairOut.addEventListener('click', () => { try { pairOut.select(); } catch { /* ignore */ } });
      cloudBox.append(
        pairOut,
        h(doc, 'p', {className: 'm-cloud-hint', text: tr(api, lang, isCfConnected ? 'cfPairHint' : 'cloudPairHint')})
      );
    }

    const forceRow = h(doc, 'div', {className: 'm-row-2'});
    const pushBtn = btn(ctx, {
      testid: 'btn-cloud-force-push',
      className: 'm-mini-btn',
      label: tr(api, lang, 'cloudForcePush'),
      disabled: cloud.status === 'syncing',
    });
    pushBtn.addEventListener('click', () => {
      const res = act(ctx, 'cloudForcePush');
      if (res?.ok) handleCloudPromise(res.promise, false);
    });
    const pullBtn = btn(ctx, {
      testid: 'btn-cloud-force-pull',
      className: 'm-mini-btn',
      label: tr(api, lang, 'cloudForcePull'),
      disabled: cloud.status === 'syncing',
    });
    pullBtn.addEventListener('click', () => {
      const res = act(ctx, 'cloudForcePull');
      if (res?.ok) handleCloudPromise(res.promise, false);
    });
    forceRow.append(pushBtn, pullBtn);
    cloudBox.append(forceRow);
  }
  body.append(cloudBox);

  // 1-Tap Offline Cross-Device Sync Link (no token needed)
  const syncBtn = btn(ctx, {
    testid: 'btn-copy-sync-link',
    className: 'm-full-btn m-sync-btn',
  }, [navIcon(doc, 'sync', 15), tr(api, lang, 'copySyncLink')]);
  syncBtn.addEventListener('click', () => {
    const res = act(ctx, 'getSyncLink');
    if (res?.ok && res.url) {
      local.syncLink = res.url;
      ctx.rerender();
      setFlash(ctx, 'ok', 'syncLinkCopied');
      if (globalThis.navigator?.clipboard?.writeText) {
        globalThis.navigator.clipboard.writeText(res.url).catch(() => {});
      }
    }
  });
  body.append(syncBtn);

  if (local.syncLink) {
    const urlOut = h(doc, 'input', {
      type: 'text',
      className: 'm-sync-url',
      'data-testid': 'sync-link-output',
      readonly: 'true',
      value: local.syncLink,
    });
    urlOut.addEventListener('click', () => {
      try { urlOut.select(); } catch { /* ignore */ }
    });
    body.append(urlOut);
  }

  // VIP Unlimited Account Quick Multi-Device Testing Tools
  if (isVip) {
    const tools = h(doc, 'div', {className: 'm-vip-tools', 'data-testid': 'vip-tools'});
    tools.append(h(doc, 'span', {className: 'm-vip-tools-label', text: tr(api, lang, 'vipToolsTitle')}));
    const btnRow = h(doc, 'div', {className: 'm-vip-tools-grid'});

    const matsBtn = btn(ctx, {
      testid: 'btn-vip-topup-mats',
      className: 'm-vip-tool-btn',
      label: tr(api, lang, 'vipTopUpMats'),
    });
    matsBtn.addEventListener('click', () => {
      const res = act(ctx, 'vipTopUpMats');
      if (res?.ok) setFlash(ctx, 'ok', 'vipMatsToppedUp');
    });

    const unlockBtn = btn(ctx, {
      testid: 'btn-vip-unlock-stages',
      className: 'm-vip-tool-btn',
      label: tr(api, lang, 'vipUnlockStages'),
    });
    unlockBtn.addEventListener('click', () => {
      const res = act(ctx, 'vipUnlockStages');
      if (res?.ok) {
        local.stageNum = null;
        local.chapterIdx = null;
        local.lastSyncedSelected = null;
        ctx.rerender();
        setFlash(ctx, 'ok', 'vipStagesUnlocked');
      }
    });

    const resetBtn = btn(ctx, {
      testid: 'btn-vip-reset',
      className: 'm-vip-tool-btn is-muted',
      label: tr(api, lang, 'vipResetProgress'),
    });
    resetBtn.addEventListener('click', () => {
      const res = act(ctx, 'vipResetProgress');
      if (res?.ok) {
        local.stageNum = 1;
        local.chapterIdx = 0;
        local.lastSyncedSelected = 1;
        ctx.rerender();
        setFlash(ctx, 'ok', 'vipProgressReset');
      }
    });

    btnRow.append(matsBtn, unlockBtn, resetBtn);
    tools.append(btnRow);
    if (acct.homeSlot) {
      const original = acct.homeSlot === 'fresh';
      const label = lang === 'zh' ? (original ? '切回旧存档' : '切回新版存档')
        : (original ? 'Switch to previous save' : 'Switch to new save');
      const slot = btn(ctx, {testid:'btn-vip-home-slot', className:'m-vip-tool-btn is-muted', label});
      slot.addEventListener('click', () => {
        const prompt = lang === 'zh' ? '切换后将重新打开游戏。两份本机进度都会保留。'
          : 'The game will reload. Both saves will remain on this device.';
        if (globalThis.confirm(prompt)) api.switchHomeSlot();
      });
      tools.append(slot);
    }
    body.append(tools);
  }

  card.append(body);
  return card;
}

function renderRookieOpsCard(ctx, root, {asModal = false, isOpen = false, onClose = null} = {}) {
  const {doc, api, lang, profile} = ctx;
  const missions = getMissionStates(profile);
  const total = missions.length;
  const claimedCount = missions.filter((m) => m.claimed).length;
  const allDone = total > 0 && claimedCount >= total;

  const modalCls = asModal ? ` m-lobby-modal${isOpen ? ' is-modal-open' : ''}` : '';
  const card = h(doc, 'section', {
    className: `m-card m-ops-card${allDone ? ' is-all-done' : ''}${modalCls}`,
    'data-testid': 'rookie-ops-card',
    'data-modal': asModal ? 'ops' : undefined,
  });

  if (allDone) {
    card.append(h(doc, 'div', {className: 'm-ops-done', 'data-testid': 'rookie-ops-done'}, [
      h(doc, 'span', {className: 'm-ops-done-txt', text: `${tr(api, lang, 'allOpsDone')} ✓`}),
      h(doc, 'span', {className: 'badge is-ok', 'data-testid': 'rookie-ops-progress', text: `${claimedCount}/${total}`}),
      onClose ? modalCloseBtn(ctx, onClose, 'btn-close-modal-ops') : null,
    ]));
    return card;
  }

  const claimable = missions.filter((m) => m.claimable);
  const pending = missions.filter((m) => !m.claimed && !m.claimable);
  const visible = asModal ? [...claimable, ...pending] : [...claimable, ...pending].slice(0, 3);

  card.append(h(doc, 'div', {className: 'm-ops-head'}, [
    h(doc, 'div', {className: 'm-ops-head-left'}, [
      h(doc, 'span', {className: 'm-eyebrow', text: tr(api, lang, 'rookieOpsTitle')}),
    ]),
    h(doc, 'div', {className: 'm-modal-head-tools'}, [
      h(doc, 'span', {
        className: `badge${claimable.length > 0 ? ' badge-legend' : ''}`,
        'data-testid': 'rookie-ops-progress',
        text: `${claimedCount}/${total}`,
      }),
      onClose ? modalCloseBtn(ctx, onClose, 'btn-close-modal-ops') : null,
    ]),
  ]));

  const bundle = asModal && collectButton(ctx,(...args)=>setFlash(ctx,...args));
  if (bundle) card.append(bundle);
  const list = h(doc, 'div', {className: 'm-ops-list'});
  for (const m of visible) {
    const pct = Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100));
    const rewardNodes = Object.entries(m.rewards || {})
      .filter(([, amt]) => amt > 0)
      .map(([rk, amt]) => h(doc, 'span', {className: `m-ops-rchip is-${rk}`}, [
        currencyIcon(doc, rk, 12),
        h(doc, 'span', {text: `+${formatNum(amt, lang)}`}),
      ]));

    let actionBtn;
    if (m.claimable) {
      actionBtn = btn(ctx, {
        testid: `btn-claim-mission-${m.id}`,
        className: 'm-mini-btn m-ops-claim btn-emerald',
        label: tr(api, lang, 'claimBtn'),
      });
      actionBtn.addEventListener('click', () => {
        const res = act(ctx, 'claimMission', {id: m.id});
        if (res?.ok) {
          const rwParts = Object.entries(res.rewards || {})
            .filter(([, v]) => v > 0)
            .map(([k, v]) => `+${formatNum(v, lang)} ${tr(api, lang, k)}`);
          const msg = rwParts.length
            ? `${tr(api, lang, 'missionClaimed')} ${rwParts.join(' · ')}`
            : tr(api, lang, 'missionClaimed');
          setFlash(ctx, 'ok', msg);
        }
      });
    } else {
      actionBtn = btn(ctx, {
        testid: `btn-go-mission-${m.id}`,
        className: 'm-mini-btn m-ops-go',
        label: tr(api, lang, 'goDoBtn'),
      });
      actionBtn.addEventListener('click', () => {
        if (m.targetScreen === 'menu') {
          const isStarterOp = m.id === 'op_starter' && !profile.starterClaimed;
          const targetId = isStarterOp ? 'starter-pack-card' : 'btn-start';
          if (asModal) {
            local.lobbyModal = null;
            local.accountOpen = false;
            ctx.rerender();
          }
          const el = doc.querySelector?.(`[data-testid="${targetId}"]`) || root.querySelector?.(`[data-testid="${targetId}"]`);
          const reduced = profile.settings?.reducedMotion === true;
          el?.scrollIntoView?.({behavior: reduced ? 'auto' : 'smooth', block: 'center'});
          pulseHighlightElement(el, reduced);
          const focusTarget = isStarterOp
            ? (el?.querySelector?.('[data-testid="btn-claim-starter"]') || el)
            : el;
          try { focusTarget?.focus?.({preventScroll: true}); } catch { focusTarget?.focus?.(); }
          return;
        }
        if (m.id === 'op_socket_gem' || m.targetScreen === 'gems') {
          local.lobbyModal = null;
          act(ctx, 'screen', {name: 'gems'});
          return;
        }
        if (m.targetScreen === 'armory' && (m.targetSubTab === 'gear' || m.targetSubTab === 'crates')) {
          local.armorySubTab = m.targetSubTab;
        }
        local.lobbyModal = null;
        act(ctx, 'screen', {name: m.targetScreen});
      });
    }

    list.append(h(doc, 'div', {
      className: `m-ops-row${m.claimable ? ' is-claimable' : ''}`,
      'data-testid': `rookie-op-${m.id}`,
    }, [
      h(doc, 'div', {className: 'm-ops-info'}, [
        h(doc, 'div', {className: 'm-ops-top'}, [
          h(doc, 'strong', {text: loc(m.title, lang)}),
          h(doc, 'span', {className: 'm-ops-frac', text: `${m.progress}/${m.target}`}),
        ]),
        h(doc, 'div', {className: 'm-ops-bar'}, [
          h(doc, 'div', {className: 'm-ops-fill', style: `width:${pct}%`}),
        ]),
        rewardNodes.length ? h(doc, 'div', {className: 'm-ops-rewards'}, rewardNodes) : null,
      ]),
      actionBtn,
    ]));
  }
  card.append(list);
  return card;
}

function renderEnemyMicroPills(ctx, enemyDef) {
  const {doc, api, lang} = ctx;
  const pills = [];
  if (enemyDef.isBoss) {
    pills.push(h(doc, 'span', {className: 'm-mob-pill is-boss', text: tr(api, lang, 'bossBadge')}));
  } else if (enemyDef.layer === 'air') {
    pills.push(h(doc, 'span', {className: 'm-mob-pill is-air', text: tr(api, lang, 'layer.air')}));
  } else if (enemyDef.special?.ranged) {
    pills.push(h(doc, 'span', {className: 'm-mob-pill is-ranged', text: tr(api, lang, 'rangedTag')}));
  } else if (enemyDef.special?.healer) {
    pills.push(h(doc, 'span', {className: 'm-mob-pill is-healer', text: tr(api, lang, 'healerTag')}));
  }

  const weaks = getEnemyWeaknesses(enemyDef);
  if (weaks.length > 0 && pills.length < 2) {
    const w = weaks[0];
    pills.push(h(doc, 'span', {
      className: `m-mob-pill is-weak is-el-${w.type}`,
      text: `${tr(api, lang, `elemShort.${w.type}`)}+`,
    }));
  }

  if (pills.length < 2) {
    const resists = getEnemyResists(enemyDef).filter((r) => r.kind !== 'ground_immune');
    if (resists.length > 0) {
      const r = resists[0];
      const lbl = r.kind === 'immune'
        ? tr(api, lang, `immune.${r.type}`)
        : r.kind === 'resist'
          ? `${tr(api, lang, `elemShort.${r.type}`)}-`
          : r.kind === 'ballistic'
            ? (lang === 'zh' ? '弹−' : 'KIN−')
            : r.kind === 'heal_on_freeze'
              ? (lang === 'zh' ? '冰回血' : 'Ice heals')
              : loc(r.label, lang);
      pills.push(h(doc, 'span', {
        className: `m-mob-pill ${r.kind === 'immune' || r.kind === 'heal_on_freeze' ? 'is-imm' : 'is-res'}`,
        title: loc(r.label, lang) || lbl, text: lbl,
      }));
    }
  }

  if (pills.length === 0) {
    pills.push(h(doc, 'span', {className: 'm-mob-pill is-ground', text: tr(api, lang, 'layer.ground')}));
  }
  return h(doc, 'div', {className: 'm-intel-micro-pills'}, pills.slice(0, 2));
}

function renderEnemyDetailModal(ctx, kind, spec, onClose) {
  const {doc, api, lang} = ctx;
  const eDef = ENEMIES[kind];
  if (!eDef) return null;
  const isBoss = Boolean(eDef.isBoss);
  const titleName = isBoss && spec?.boss === kind && spec?.bossTitle ? loc(spec.bossTitle, lang) : loc(eDef.name, lang);
  return h(doc, 'section', {
    className: `m-card m-enemy-modal m-lobby-modal is-modal-open${isBoss ? ' is-boss' : ''}`,
    'data-testid': 'enemy-intel-modal',
    role: 'dialog',
    'aria-modal': 'true',
  }, [
    h(doc, 'div', {className: 'm-modal-head'}, [
      h(doc, 'span', {className: 'm-eyebrow', text: tr(api, lang, 'enemyDetailTitle')}),
      modalCloseBtn(ctx, onClose, 'btn-close-modal-enemy'),
    ]),
    h(doc, 'div', {className: 'm-enemy-modal-hero'}, [
      bossPortrait(doc,spec?.stage,kind,54)||catalogIcon(doc, kind, 54),
      h(doc, 'div', {className: 'm-item-info'}, [
        h(doc, 'div', {className: 'm-item-title-row'}, [
          h(doc, 'h3', {text: titleName}),
          isBoss ? h(doc, 'span', {className: 'badge is-boss', text: tr(api, lang, 'bossWave20')}) : null,
        ]),
        h(doc, 'div', {className: 'm-enemy-modal-meta'}, [
          h(doc, 'span', {className: `badge${isBoss ? ' is-boss' : ''}`, text: loc(eDef.role, lang)}),
          h(doc, 'span', {className: 'badge m-hp-badge', text: `HP×${eDef.hpMult}`}),
        ]),
      ]),
    ]),
    renderEnemyIntelTags(ctx, eDef),
    isBoss && spec?.boss===kind && spec?.frontier?.counter
      ? h(doc,'p',{className:'ff-trial-tip','data-testid':'boss-counter',text:loc(spec.frontier.counter,lang)})
      : h(doc, 'p', {className: 'm-item-desc', text: loc(eDef.description, lang)}),
  ]);
}

// =========================================================================
// 1. LOBBY (BATTLE TAB) — ZERO-SCROLL 390×844 DIORAMA + QUICK-ACTION MODALS
// =========================================================================
function renderMenu(ctx, root) {
  const {doc, api, lang, run, profile, metaStats} = ctx;
  const live = Boolean(run && run.phase !== 'victory' && run.phase !== 'defeat' && run.phase !== 'abandon');
  const unlockedMax = highestUnlockedStage(profile);
  const clearedCount = highestClearedStage(profile);
  const cur = profile.currencies || {};
  const badges = getActionableBadges(profile);
  const mb = badges.menuBreakdown || {
    starter: profile.starterClaimed ? 0 : 1,
    missions: badges.missions || 0,
    chests: badges.chests || 0,
    patrol: badges.patrol || 0,
    patrolReady: 0,
    sweepsLeft: 0,
  };
  if (!profile.starterClaimed) local.justClaimedStarter = false;

  const selectedFromProfile = Math.max(1, Math.min(TOTAL_STAGES,
    Number(profile.campaign?.selectedStage) || stageNumber(profile.settings?.expedition) || unlockedMax
  ));
  if (local.lastProfileRef !== profile || local.lastSyncedSelected !== selectedFromProfile) {
    if (local.lastProfileRef !== profile) {
      local.justClaimedStarter = false;
      local.lobbyModal = null;
    }
    local.lastProfileRef = profile;
    local.lastSyncedSelected = selectedFromProfile;
    local.stageNum = selectedFromProfile;
    local.chapterIdx = getChapterForStage(selectedFromProfile).index;
  }
  const stageNum = Math.max(1, Math.min(TOTAL_STAGES, local.stageNum ?? Math.min(unlockedMax, selectedFromProfile)));
  const currentChap = local.chapterIdx != null
    ? (CHAPTERS[local.chapterIdx] || getChapterForStage(stageNum))
    : getChapterForStage(stageNum);
  const spec = getStageSpec(stageNum);
  const unlocked = isStageUnlocked(profile, stageNum);
  const rec = stageClearRecord(profile, stageNum);

  const closeModal = () => {
    if (local.lobbyModal === 'chests') local.chapterIdx = getChapterForStage(stageNum).index;
    local.lobbyModal = null;
    local.accountOpen = false;
    ctx.rerender();
  };
  const openModal = (name) => {
    if (local.lobbyModal === name) {
      closeModal();
      return;
    }
    local.supplyReceipt = null;
    local.lobbyModal = name;
    local.accountOpen = name === 'account';
    ctx.rerender();
  };

  const stack = h(doc, 'div', {className: 'm-stack m-lobby-stack', 'data-testid': 'meta-menu'});

  if (api?.getUI?.()?.message === 'legacyRunReset') {
    stack.append(h(doc, 'div', {className: 'm-notice', text: tr(api, lang, 'legacyRunReset')}));
  }

  // A returning player may have a legitimate replay selected. Offer a jump
  // to the frontier without overwriting the saved stage or active battle.
  const nextFront = [FRONTIER_START-1,260,300].includes(clearedCount) && clearedCount<TOTAL_STAGES
    ?clearedCount+1:null;
  if (!live && nextFront && nextFront <= unlockedMax && stageNum !== nextFront) {
    const bridge = btn(ctx, {
      testid: 'btn-frontier-jump', className: 'ff-frontier-jump',
      label: lang === 'zh' ? '新战区已开放 · 前往第 '+nextFront+' 关  ›'
        : 'Frontier unlocked · Go to Stage '+nextFront+'  ›',
    });
    bridge.addEventListener('click', () => act(ctx, 'selectStage', {stage: nextFront}));
    stack.append(bridge);
  }

  // --- 1. Active Paused Run Banner (top priority if battle paused) ---
  if (live) {
    const curWave = typeof run.wave === 'object' ? (run.wave.current || 1) : (run.wave || 1);
    const hpPct = run.fence?.maxHp > 0 ? Math.round((run.fence.hp / run.fence.maxHp) * 100) : 100;
    const runSpec = getStageSpec(run.stageNum || run.stageNumber || run.expedition || 1);
    const resumeCard = h(doc, 'section', {className: 'm-card m-resume-card', 'data-testid': 'active-run-card'}, [
      h(doc, 'div', {className: 'm-resume-head'}, [
        h(doc, 'div', {}, [
          h(doc, 'span', {className: 'm-eyebrow', text: lang === 'zh' ? '战斗暂停中' : 'PAUSED BATTLE'}),
          h(doc, 'h3', {text: `${loc(runSpec?.name, lang)} · ${tr(api, lang, 'waveNumber', {wave: curWave})}`}),
        ]),
        h(doc, 'span', {className: 'badge is-ok', text: `${tr(api, lang, 'fence')} ${hpPct}%`}),
      ]),
    ]);
    const contBtn = btn(ctx, {action: 'resume', testid: 'btn-continue', label: tr(api, lang, 'continue'), primary: true, className: 'm-cta-btn'});
    contBtn.addEventListener('click', () => act(ctx, 'resume'));
    const subRow = h(doc, 'div', {className: local.confirmAbandon ? 'm-row-3-confirm' : 'm-row-2'});
    const restartBtn = btn(ctx, {testid: 'btn-restart', label: tr(api, lang, 'restart')});
    restartBtn.addEventListener('click', () => act(ctx, 'restart'));
    subRow.append(restartBtn);
    if (local.confirmAbandon) {
      const cBtn = btn(ctx, {testid: 'btn-abandon-confirm', label: tr(api, lang, 'confirm'), className: 'btn-danger'});
      cBtn.addEventListener('click', () => { local.confirmAbandon = false; act(ctx, 'abandon'); });
      const xBtn = btn(ctx, {testid: 'btn-abandon-cancel', label: tr(api, lang, 'cancel')});
      xBtn.addEventListener('click', () => { local.confirmAbandon = false; ctx.rerender(); });
      subRow.append(cBtn, xBtn);
    } else {
      const aBtn = btn(ctx, {testid: 'btn-abandon', label: tr(api, lang, 'abandon')});
      aBtn.addEventListener('click', () => { local.confirmAbandon = true; ctx.rerender(); });
      subRow.append(aBtn);
    }
    resumeCard.append(contBtn, subRow);
    stack.append(resumeCard);
  }

  // --- 2. HERO STAGE SHOWCASE DIORAMA + SINGLE-ROW VERTICAL ZOMBIES + GIANT DEPLOY CTA ---
  const powerRatio = metaStats.combatPower / Math.max(1, spec.recPower);
  const atkRatio = metaStats.baseAtk / Math.max(1, spec.recAtk);
  // Maxed gear and gem procs can inflate power far beyond a stage's
  // recommendation. A weak base gun still struggles to earn the first pick.
  const researchShare = Math.max(0, Math.min(1, (stageNum - 55) / 70));
  const ratio = Math.min(powerRatio, atkRatio * (1.12 + 0.5 * researchShare));
  const readiness = ratio >= 1.02
    ? {cls: 'is-ready', label: tr(api, lang, 'readinessReady')}
    : ratio >= 0.72
      ? {cls: 'is-fair', label: tr(api, lang, 'readinessFair')}
      : {cls: 'is-low', label: tr(api, lang, 'readinessLow')};
  const powerReadyCls = metaStats.combatPower >= spec.recPower ? 'is-ready-ok' : 'is-ready-low';
  const atkReadyCls = metaStats.baseAtk >= spec.recAtk ? 'is-ready-ok' : 'is-ready-low';

  const heroChap = getChapterForStage(stageNum);
  const prevStageBtn = btn(ctx, {
    testid: 'btn-stage-prev',
    className: 'm-hero-nav',
    label: '‹',
    disabled: stageNum <= 1,
    'aria-label': tr(api, lang, 'priorStage'),
  });
  prevStageBtn.addEventListener('click', () => {
    const nextN = Math.max(1, stageNum - 1);
    local.stageNum = nextN;
    local.chapterIdx = getChapterForStage(nextN).index;
    if (isStageUnlocked(profile, nextN)) act(ctx, 'selectStage', {stage: nextN});
    else ctx.rerender();
  });

  const nextStageBtn = btn(ctx, {
    testid: 'btn-stage-next',
    className: 'm-hero-nav',
    label: '›',
    disabled: stageNum >= TOTAL_STAGES,
    'aria-label': tr(api, lang, 'followingStage'),
  });
  nextStageBtn.addEventListener('click', () => {
    const nextN = Math.min(TOTAL_STAGES, stageNum + 1);
    local.stageNum = nextN;
    local.chapterIdx = getChapterForStage(nextN).index;
    if (isStageUnlocked(profile, nextN)) act(ctx, 'selectStage', {stage: nextN});
    else ctx.rerender();
  });

  const stagePad = String(stageNum).padStart(2, '0');
  const sectorRoman = ROMAN_SECTORS[heroChap.index] || String(heroChap.index + 1);
  const readyDots = ratio >= 1.02 ? 3 : ratio >= 0.72 ? 2 : 1;
  const squadTagText = readiness.label;
  const objective = getFrontierObjective(stageNum);
  const objectiveEarned = profile.campaign?.frontierMedals?.includes(stageNum);
  const zh = lang === 'zh';
  const bastionLv = profile.bastion?.level || 1;
  const gunLv = profile.skills?.gun || 1;

  const stageBanner = h(doc, 'div', {
    className: `m-stage-diorama ff-hero-sightline${spec.hasBoss ? ' is-boss' : ''}`,
    style: `--biome-accent:${spec.palette?.accent || '#f5a60a'}`,
  }, [
    stageDioramaSvg(doc, heroChap.index, spec.hasBoss),
    h(doc, 'div', {className: 'm-stage-diorama-scrim'}),
    h(doc, 'div', {className: 'ff-hero-top-controls'}, [
      h(doc, 'div', {className: 'ff-hero-headline-grp'}, [
        h(doc, 'div', {className: 'ff-stage-kicker-row'}, [
          h(doc, 'div', {className: 'ff-stage-kicker'}, [
            h(doc, 'span', {className: 'ff-stage-stencil-num', text: zh ? `第 ${stagePad} 关` : `STAGE ${stagePad}`}),
            h(doc, 'span', {className: 'ff-zone-name', text: loc(heroChap.shortName, lang)}),
          ]),
          h(doc, 'div', {className: 'ff-stage-nav-pair'}, [prevStageBtn, nextStageBtn]),
        ]),
        h(doc, 'h2', {className: 'ff-stage-stencil-sub', 'data-testid': 'stage-title', text: loc(spec.shortName, lang)}),
      ]),
    ]),
    h(doc, 'div', {className: 'ff-bare-telemetry', 'data-testid': 'stage-bare-telemetry'}, [
      h(doc, 'div', {className: 'ff-recommended'}, [
        h(doc, 'span', {}, [tr(api, lang, 'recPowerLabel') + ' ',
          h(doc, 'strong', {className: powerReadyCls, text: formatNum(spec.recPower, lang)})]),
        h(doc, 'span', {}, [tr(api, lang, 'recAtkLabel') + ' ',
          h(doc, 'strong', {className: atkReadyCls, text: formatNum(spec.recAtk, lang)})]),
      ]),
      !spec.frontier
        ? h(doc, 'p', {text: stageNum === 1
          ? (zh ? '自动开火，拖动瞄准。击杀升级后选一张强化卡。' : 'Auto-fire is on. Drag to aim. Pick a card when you level up.')
          : loc(spec.advice?.hint || spec.focus, lang)})
        : null,
    ]),
    h(doc, 'div', {className: 'ff-leader-wrap', 'data-testid': 'stage-leader-line'}, [
      createDiagonalLeaderSvg(doc),
      h(doc, 'div', {className: 'ff-leader-meta'}, [
        h(doc, 'div', {className: `ff-ghost-tag ff-squad-tag ${readiness.cls}`, 'data-testid': 'stage-readiness'}, [
          h(doc, 'span', {className: 'ff-ghost-tag-txt', text: squadTagText}),
          h(doc, 'span', {className: 'ff-squad-dots', 'aria-hidden': 'true'}, [0, 1, 2].map((di) =>
            h(doc, 'span', {className: `ff-squad-dot${di < readyDots ? ' is-lit' : ''}`})
          )),
        ]),
        h(doc, 'div', {className: 'ff-leader-stars'}, [
          starRow(doc, rec.stars, 3),
          rec.clears > 0
            ? h(doc, 'span', {className: 'ff-clear-mark is-done', text: tr(api, lang, 'firstClearClaimed')})
            : h(doc, 'span', {className: 'ff-clear-mark', text: tr(api, lang, 'firstClearBonus')}),
        ]),
      ]),
    ]),
  ]);

  const intelCard = h(doc, 'section', {
    className: `m-card m-intel-card m-hero-stage-card ff-lobby-hero${spec.hasBoss ? ' is-boss' : ''}`,
    'data-testid': 'stage-intel-panel',
  }, [
    stageBanner,
  ]);

  // Keep boss intel visible even at 320 px. All cards still open the full dossier.
  // Single-Row Vertical Zombie Portrait Cards (tap any card -> centered Zombie Intel modal!)
  const roster = h(doc, 'div', {className: 'm-intel-roster', 'data-testid': 'stage-enemies'});
  for (const kind of spec.allEnemyKinds) {
    const eDef = ENEMIES[kind];
    if (!eDef) continue;
    const isBoss = Boolean(eDef.isBoss);
    const accessibleName = loc(isBoss && spec.boss === kind && spec.bossTitle || eDef.name, lang);
    const shortLabel = zh ? accessibleName : accessibleName.replace(/ Zombie$/, '');
    const mobBtn = btn(ctx, {
      testid: `stage-enemy-${kind}`,
      className: `m-intel-mob${isBoss ? ' is-boss' : ''}`,
      title: accessibleName + ' · ' + tr(api, lang, 'tapForDetails'),
      'aria-label': accessibleName + ' · ' + tr(api, lang, 'tapForDetails'),
    }, [
      h(doc, 'span', {className: 'm-intel-mob-ico'}, [bossPortrait(doc,stageNum,kind,32)||catalogIcon(doc, kind, 32)]),
      h(doc, 'strong', {className: 'm-intel-mob-name', text: shortLabel}),
      renderEnemyMicroPills(ctx, eDef),
    ]);
    mobBtn.addEventListener('click', () => {
      local.lobbyModal = {type: 'enemy', kind};
      ctx.rerender();
    });
    roster.append(mobBtn);
  }
  if (spec.frontier) {
    const rule = spec.frontier;
    const guide = h(doc, 'details', {className: 'ff-brief', 'data-testid': 'frontier-brief',
      style: `--theatre:${rule.accent || spec.palette.accent}`}, [
      h(doc, 'summary', {}, [
        navIcon(doc, 'shield', 18),
        h(doc, 'strong', {text: loc(rule.name, lang)}),
        h(doc, 'span', {text: loc(rule.hint, lang)}),
      ]),
      h(doc, 'p', {text: loc(rule.counter, lang)}),
      rule.formationHint ? h(doc, 'p', {className: 'ff-formation', text: loc(rule.formationHint, lang)}) : null,
      objective ? h(doc, 'p', {className: 'ff-objective', text: (objectiveEarned ? '✓ ' : '') +
        loc(objective.name, lang) + ' · ' + loc(objective.goal, lang)
          + (objectiveEarned ? '' : zh ? ' · 首获洗练剂 ×2' : ' · +2 Solvent on first award')}) : null,
      h(doc, 'div', {className: 'ff-plan-skills'}, rule.skills.map(id => h(doc, 'span', {}, [
        catalogIcon(doc, id, 21), loc(SKILLS[id]?.name, lang),
      ]))),
    ]);
    intelCard.append(guide);
  }
  intelCard.append(roster);

  const sectorText = tr(api, lang, 'sectorLabel', {roman: sectorRoman, num: heroChap.index + 1});
  const sortieSub = lang === 'zh'
    ? `${v11t(lang, 'lobbySortiePrefix')} // 第 ${stagePad} 关 // ${sectorText}`
    : `${v11t(lang, 'lobbySortiePrefix')} // STAGE ${stagePad} // ${sectorText}`;
  const startBtn = btn(ctx, {
    action: 'start',
    testid: 'btn-start',
    primary: unlocked,
    disabled: !unlocked,
    className: `m-cta-btn ff-cta-inner${!unlocked ? ' is-locked' : ''}`,
  }, unlocked
    ? [
        createInwardChevrons(doc, 'right'),
        h(doc, 'span', {className: 'ff-cta-copy'}, [
          h(doc, 'strong', {className: 'ff-cta-main', text: v11t(lang, 'lobbyDeployLabel')}),
          h(doc, 'small', {className: 'ff-cta-sub', text: sortieSub}),
        ]),
        createInwardChevrons(doc, 'left'),
      ]
    : [navIcon(doc, 'lock', 15), h(doc, 'span', {className: 'ff-cta-main', text: tr(api, lang, 'stageLocked', {prev: stageNum - 1})})]
  );
  if (unlocked) {
    startBtn.addEventListener('click', () => {
      local.lobbyModal = null;
      act(ctx, 'start', {difficulty: 'normal', expedition: stageIdFor(stageNum)});
    });
  }

  const objTag = h(doc, 'div', {className: 'ff-cta-obj-row'}, [
    h(doc, 'span', {className: 'ff-cta-elbow', 'aria-hidden': 'true'}),
    h(doc, 'span', {
      className: `ff-ghost-tag ff-obj-tag${spec.hasBoss ? ' is-boss' : ''}`,
      'data-testid': 'stage-objective-tag',
      text: objective
        ? (objectiveEarned ? '✓ ' + loc(objective.name, lang) : loc(objective.goal, lang))
        : (spec.hasBoss ? tr(api, lang, 'bossWave20') : (zh ? '坚守 20 波' : 'Hold for 20 waves')),
    }),
  ]);

  const bastionJumpBtn = btn(ctx, {
    testid: 'btn-open-bastion',
    className: 'ff-ghost-tag ff-operator-tag',
  }, [
    catalogIcon(doc, 'reinforced_armor', 26),
    h(doc, 'div', {}, [
      h(doc, 'span', {className: 'ff-op-line', text: v11t(lang, 'lobbyBastionJump')}),
      h(doc, 'span', {className: 'ff-op-line is-sub', text: `Lv.${bastionLv}`}),
    ]),
    h(doc, 'span', {'aria-hidden': 'true', text: '›'}),
  ]);
  bastionJumpBtn.addEventListener('click', () => {
    local.lobbyModal = null;
    act(ctx, 'screen', {name: 'bastion'});
  });

  // The desktop layout uses the released turret art as the preparation
  // station. Reuse the same image as Parts and avoid decoding it on phones.
  const showcase = h(doc, 'div', {className: 'ff-base-showcase'}, [
    h(doc, 'div', {className: 'ff-base-designation'}, [
      h(doc, 'strong', {text: zh ? 'M-61 加特林' : 'M-61 GATLING'}),
      h(doc, 'span', {text: 'Lv.' + gunLv}),
    ]),
  ]);
  mountWideTurret(doc,showcase);
  intelCard.append(h(doc, 'div', {className: 'ff-lobby-cta-zone'}, [
    showcase,
    h(doc, 'div', {className: 'ff-prep-row'}, [
      bastionJumpBtn,
      clearedCount > 0 || profile.doctrines?.debriefed ? tacticsButton(ctx, spec, ctx.rerender) : null,
      clearedCount >= PLAN_UNLOCK_STAGE ? bookButton(ctx) : null,
    ]),
    h(doc, 'div', {className: 'ff-deploy-cluster'}, [
      objTag,
      wrapDoubleFramedCta(doc, startBtn, unlocked),
    ]),
  ]));
  stack.append(intelCard);
  const trial = trialButton(ctx, stageNum, frontierActions(ctx));
  if (trial) stack.append(trial);
  const pinned=gemGuideButton(ctx,sourceActions(ctx),'lobby');
  if(pinned)stack.append(pinned);

  // --- 3. Compact 1-Line Free Welcome Gift Banner (while unclaimed) + Post-Claim 1-Tap Crate Jump ---
  const jumpToCrates = () => {
    local.armorySubTab = 'crates';
    local.justClaimedStarter = false;
    local.lobbyModal = null;
    act(ctx, 'screen', {name: 'armory'});
  };
  if (!profile.starterClaimed) {
    const claimBtn = btn(ctx, {
      testid: 'btn-claim-starter',
      label: tr(api, lang, 'claimStarterPack'),
      className: 'm-mini-btn m-starter-cta btn-emerald is-starter-beacon',
    });
    const offer=previewStarterPack(profile);
    if(offer.atRisk||offer.capRisk?.length)claimBtn.setAttribute('aria-haspopup','dialog');
    claimBtn.addEventListener('click',()=>reviewStarter(ctx,claimBtn,offer,{
      stale:()=>{ctx.rerender();setFlash(ctx,'warn','staleStarter');},
      bag:()=>sourceActions(ctx).bag(),
      redeem(expected,confirmed) {
        if(claimBtn.disabled||api.getProfile()!==profile)return;
        claimBtn.disabled=true;
        const {res,deltaPower}=actWithPowerDelta(ctx,'claimStarterPack',{expected,confirmed});
        if(!res?.ok){ctx.rerender();return;}
        const jump=res.rewards?.keys===2&&!res.atRisk&&!res.capRisk?.length;
        local.justClaimedStarter=jump;
        ctx.rerender();
        const inspect=!res.autoEquipped&&res.gemsAdded===1;
        setFlash(ctx,'ok',starterMessage(res,lang),undefined,{
          powerDelta:deltaPower,
          ...(inspect?{
            ctaLabel:lang==='zh'?'查看宝石':'View gem',ctaTestid:'starter-view-gem',
            onCta:()=>inspectSupply(ctx,'gems',res.gem),
          }:jump?{
            ctaLabel:tr(api,lang,'starterOpenCratesCta'),ctaTestid:'btn-toast-open-crates',
            onCta:jumpToCrates,
          }:{}),
        });
      },
    }));
    const starter = h(doc, 'section', {
      className: 'm-starter m-starter-compact',
      'data-testid': 'starter-pack-card',
      tabindex: '-1',
    }, [
      h(doc, 'div', {className: 'm-starter-top'}, [
        catalogIcon(doc, 'gem_rare', 32),
        h(doc, 'div', {className: 'm-starter-copy'}, [
          h(doc, 'h3', {text: tr(api, lang, 'starterPackTitle')}),
          h(doc, 'p', {text: tr(api, lang, 'starterPackDesc')}),
        ]),
      ]),
      claimBtn,
    ]);
    stack.append(starter);
  } else if (local.justClaimedStarter && ((cur.keys || 0) >= 1 || (cur.diamonds || 0) >= 60)) {
    const jumpCard = h(doc, 'section', {className: 'm-card m-starter-jump', 'data-testid': 'starter-crates-cta'}, [
      h(doc, 'div', {className: 'm-starter-jump-copy'}, [
        catalogIcon(doc, 'crate_ordinary', 30),
        h(doc, 'div', {}, [
          h(doc, 'strong', {text: tr(api, lang, 'starterKeysReadyTitle')}),
          h(doc, 'p', {className: 'muted', text: tr(api, lang, 'starterKeysReadyDesc')}),
        ]),
      ]),
    ]);
    const openCratesBtn = btn(ctx, {
      testid: 'btn-open-starter-crates',
      className: 'm-mini-btn btn-emerald',
      label: tr(api, lang, 'starterOpenCratesCta'),
    });
    openCratesBtn.addEventListener('click', jumpToCrates);
    jumpCard.append(openCratesBtn);
    stack.append(jumpCard);
  }

  // --- 4. Tactical Quick-Action Floating Icon Dock (Triggers Centered Modals) ---
  // Only genuinely immediately claimable rewards display crimson notification badges.
  const acct = api?.getAccount?.() || {code: profile?.accountCode || null, vip: profile?.unlimitedDiamonds === true};
  const cloud = api?.getCloudSync?.() || acct.cloud || {connected: false};
  const isVip = acct.vip === true || profile?.unlimitedDiamonds === true;
  const patrolReadyCount = mb.patrolReady || 0;
  const patrolSweepsSub = patrolReadyCount === 0 && clearedCount >= 1 && (mb.sweepsLeft || 0) > 0
    ? `${mb.sweepsLeft}/${MAX_SWEEPS_PER_DAY}`
    : null;
  const quickDock = h(doc, 'div', {className: 'm-quick-dock', 'data-testid': 'lobby-quick-dock'});
  const quickItems = [
    {id: 'ops', icon: 'armory', label: tr(api, lang, 'quickRookieOps'), badge: mb.missions || 0},
    {id: 'stages', icon: 'menu', label: tr(api, lang, 'quickStages'), sub: `${clearedCount}/${TOTAL_STAGES}`},
    {id: 'chests', icon: 'crate', label: tr(api, lang, 'quickChests'), badge: mb.chests || 0},
    {id: 'patrol', icon: 'reroll', label: tr(api, lang, 'quickPatrol'), badge: patrolReadyCount, sub: patrolSweepsSub},
    {id: 'account', icon: isVip ? 'diamond' : 'user', label: tr(api, lang, 'quickAccount'), dot: isVip || cloud.status === 'error'},
  ];
  for (const q of quickItems) {
    const isActive = local.lobbyModal === q.id;
    const qb = btn(ctx, {
      testid: `btn-quick-${q.id}`,
      className: `m-quick-btn${isActive ? ' is-active' : ''}${q.badge > 0 ? ' has-badge' : ''}`,
      pressed: isActive,
    }, [
      h(doc, 'span', {className: 'm-quick-ico'}, [navIcon(doc, q.icon, 16)]),
      h(doc, 'span', {className: 'm-quick-lbl', text: q.label}),
      q.badge > 0
        ? h(doc, 'span', {
            className: 'm-quick-badge',
            'data-testid': `quick-badge-${q.id}`,
            text: q.badge > 99 ? '99+' : String(q.badge),
          })
        : q.sub
          ? h(doc, 'span', {className: 'm-quick-sub', text: q.sub})
          : q.dot
            ? h(doc, 'span', {className: `m-quick-dot${isVip ? ' is-vip' : ''}`, 'aria-hidden': 'true'})
            : null,
    ]);
    qb.addEventListener('click', () => openModal(q.id));
    quickDock.append(qb);
  }
  stack.append(quickDock);
  const missions=missionButton(ctx,frontierActions(ctx),'board');
  if(missions)stack.append(missions);
  if (unlockedMax >= FRONTIER_START) stack.append(recordsButton(ctx, frontierActions(ctx)));
  if (!live && run?.settlement) {
    const report = btn(ctx, {testid: 'btn-last-report', className: 'ff-last-report',
      label: tr(api, lang, 'lastDebrief') + '  ·  ' + (run.endless
        ? tr(api, lang, 'endlessEnd', {wave: run.wave?.current || WAVES_PER_STAGE})
        : tr(api, lang, 'stageLabel', {n: run.stageNumber})) + '  ›'});
    report.addEventListener('click', () => act(ctx, 'screen', {name: 'results'}));
    stack.append(report);
  }

  // Construct just the open dialog. A cold launch needs one stage, not every
  // reward, patrol, account and chapter preview hidden underneath the lobby.
  if (local.lobbyModal === 'ops') {
    stack.append(renderRookieOpsCard(ctx, root, {asModal: true, isOpen: true, onClose: closeModal}));
  } else if (local.lobbyModal === 'stages') {
    stack.append(renderStagePicker(ctx, currentChap, stageNum, closeModal));
  } else if (local.lobbyModal === 'chests') {
    stack.append(renderChestPicker(ctx, currentChap, closeModal));
  } else if (local.lobbyModal === 'patrol') {
    stack.append(renderPatrol(ctx, closeModal));
  } else if (local.lobbyModal === 'account') {
    stack.append(accountCard(ctx, {alwaysOpen: false, asModal: true, isOpen: true, onClose: closeModal}));
  }

  // --- 11. Centered Modal: Zombie Intel Detail (on tap of any stage enemy portrait card) ---
  if (local.lobbyModal && typeof local.lobbyModal === 'object' && local.lobbyModal.type === 'enemy') {
    const detailModal = renderEnemyDetailModal(ctx, local.lobbyModal.kind, spec, closeModal);
    if (detailModal) stack.append(detailModal);
  }

  // --- 12. Dimmed Backdrop when any Lobby Modal is open ---
  if (local.lobbyModal != null) {
    const backdrop = h(doc, 'div', {
      className: 'm-modal-backdrop is-modal-open',
      'data-testid': 'lobby-modal-backdrop',
      'aria-hidden': 'true',
    });
    backdrop.addEventListener('click', closeModal);
    stack.append(backdrop);
  }

  root.append(stack);
}

function renderStagePicker(ctx, currentChap, stageNum, closeModal) {
  const {doc, api, lang, profile} = ctx;
  const clearedCount = highestClearedStage(profile);
  const starsTotal = totalStarsEarned(profile);
  const unlockedMax = highestUnlockedStage(profile);
  const unlocked = isStageUnlocked(profile, stageNum);
  const campCard = h(doc, 'section', {
    className: `m-card m-campaign-card m-lobby-modal is-modal-open`,
    'data-testid': 'campaign-card',
    'data-modal': 'stages',
  });
  const campTop = h(doc, 'div', {className: 'm-stage-prog-head'}, [
    h(doc, 'div', {className: 'm-stage-chap-meta'}, [
      h(doc, 'span', {className: 'm-eyebrow', text: tr(api, lang, 'campaignTitle')}),
      h(doc, 'span', {
        className: 'm-stage-prog-pill',
        'data-testid': 'campaign-progress',
        text: `${tr(api, lang, 'clearedOfTotal', {cleared: clearedCount, total: TOTAL_STAGES})} · ★ ${starsTotal}/${TOTAL_STAGES * 3}`,
      }),
    ]),
  ]);
  const jumpBtn = btn(ctx, {
    testid: 'btn-jump-highest',
    className: 'm-mini-btn',
    label: tr(api, lang, 'jumpHighest', {n: unlockedMax}),
  });
  jumpBtn.addEventListener('click', () => {
    local.stageNum = unlockedMax;
    local.chapterIdx = getChapterForStage(unlockedMax).index;
    act(ctx, 'selectStage', {stage: unlockedMax});
  });
  campTop.append(h(doc, 'div', {className: 'm-modal-head-tools'}, [
    jumpBtn,
    modalCloseBtn(ctx, closeModal, 'btn-close-modal-stages'),
  ]));
  campCard.append(campTop);

  const chapBar = h(doc, 'div', {className: 'm-chap-bar', 'data-testid': 'chapter-bar'});
  const prevChBtn = btn(ctx, {
    testid: 'btn-chap-prev',
    className: 'm-stage-arrow',
    label: '‹',
    disabled: currentChap.index <= 0,
    'aria-label': tr(api, lang, 'prevStageAria'),
  });
  prevChBtn.addEventListener('click', () => {
    const nextIdx = Math.max(0, currentChap.index - 1);
    local.chapterIdx = nextIdx;
    local.stageNum = CHAPTERS[nextIdx].stageStart;
    ctx.rerender();
  });

  const chapSelect = h(doc, 'select', {
    className: 'm-chap-select',
    'data-testid': 'chapter-select',
    'aria-label': tr(api, lang, 'campaignTitle'),
  });
  for (const ch of CHAPTERS) {
    const chStars = getChapterStars(profile, ch.index);
    const chUnlocked = isStageUnlocked(profile, ch.stageStart);
    chapSelect.append(h(doc, 'option', {
      value: String(ch.index),
      selected: ch.index === currentChap.index,
      text: compactChapterOption(ch, chStars, chUnlocked, lang),
    }));
  }
  chapSelect.addEventListener('change', (e) => {
    const idx = Math.max(0, Math.min(CHAPTERS.length - 1, Number(e.target.value) || 0));
    local.chapterIdx = idx;
    const ch = CHAPTERS[idx];
    if (stageNum < ch.stageStart || stageNum > ch.stageEnd) {
      local.stageNum = Math.min(ch.stageEnd, Math.max(ch.stageStart, unlockedMax >= ch.stageStart && unlockedMax <= ch.stageEnd ? unlockedMax : ch.stageStart));
    }
    ctx.rerender();
  });

  const nextChBtn = btn(ctx, {
    testid: 'btn-chap-next',
    className: 'm-stage-arrow',
    label: '›',
    disabled: currentChap.index >= CHAPTERS.length - 1,
    'aria-label': tr(api, lang, 'nextStageAria'),
  });
  nextChBtn.addEventListener('click', () => {
    const nextIdx = Math.min(CHAPTERS.length - 1, currentChap.index + 1);
    local.chapterIdx = nextIdx;
    local.stageNum = CHAPTERS[nextIdx].stageStart;
    ctx.rerender();
  });
  chapBar.append(prevChBtn, chapSelect, nextChBtn);
  campCard.append(chapBar);

  // 10-Stage Grid (strictly 10 buttons for active chapter)
  const plan = DOCTRINES[profile.doctrines?.active];
  const medals = new Set(profile.doctrines?.routes?.[plan?.id]?.stages || []);
  if (plan) {
    const count = [...medals].filter(n => n >= currentChap.stageStart && n <= currentChap.stageEnd).length;
    campCard.append(h(doc, 'div', {className: 'ff-chapter-medals'}, [
      catalogIcon(doc, plan.icon, 22),
      h(doc, 'strong', {text: loc(plan.name, lang) + ' · ' + count + '/10'}),
      h(doc, 'span', {text: loc(getDoctrineGoal(plan.id, stageNum).goal, lang)}),
    ]));
  }
  const stageGrid = h(doc, 'div', {className: 'm-stage-grid-10', role: 'group', 'data-testid': 'stage-grid'});
  for (let n = currentChap.stageStart; n <= currentChap.stageEnd; n += 1) {
    const sSpec = getStageSpec(n);
    const sUnlocked = isStageUnlocked(profile, n);
    const sRec = stageClearRecord(profile, n);
    const isSel = n === stageNum;
    const isFrontier = n === unlockedMax && sRec.clears === 0;
    const cell = btn(ctx, {
      testid: `stage-cell-${n}`,
      className: `m-stage-cell${isSel ? ' is-active' : ''}${sSpec.hasBoss ? ' is-boss' : ''}${!sUnlocked ? ' is-locked' : ''}${isFrontier ? ' is-frontier' : ''}`,
      pressed: isSel,
      'data-stage': String(n),
      'aria-label': loc(sSpec.name, lang) + (sUnlocked ? ' · ★ ' + sRec.stars : ' · ' + tr(api, lang, 'locked'))
        + (medals.has(n) ? (lang === 'zh' ? ' · 已获勋章' : ' · Medal earned') : ''),
    }, [
      medals.has(n) ? h(doc, 'i', {className: 'ff-cell-medal', text: '✓'}) : null,
      h(doc, 'div', {className: 'm-stage-cell-top'}, [
        h(doc, 'strong', {className: 'm-stage-num', text: String(n)}),
        sSpec.hasBoss ? h(doc, 'span', {className: 'm-boss-skull'}, [navIcon(doc, 'boss_skull', 11)]) : null,
      ]),
      !sUnlocked
        ? h(doc, 'span', {className: 'm-stage-cell-meta'}, [navIcon(doc, 'lock', 10)])
        : h(doc, 'span', {
            className: 'm-stage-cell-meta',
            text: sRec.stars > 0 ? '★'.repeat(sRec.stars) : (isFrontier ? 'NEW' : '•'),
          }),
    ]);
    cell.addEventListener('click', () => {
      local.stageNum = n;
      local.chapterIdx = currentChap.index;
      if (sUnlocked) act(ctx, 'selectStage', {stage: n});
      else ctx.rerender();
    });
    stageGrid.append(cell);
  }
  campCard.append(stageGrid);
  const selectedSpec = getStageSpec(stageNum);
  campCard.append(h(doc, 'div', {className: 'ff-selected-stage'}, [
    h(doc, 'strong', {text: loc(selectedSpec.name, lang)}),
    h(doc, 'p', {text: loc(selectedSpec.frontier?.counter || selectedSpec.summary, lang)}),
  ]));

  const modalDeployBtn = btn(ctx, {
    testid: 'btn-modal-deploy',
    primary: unlocked,
    disabled: !unlocked,
    className: 'm-full-btn',
  }, unlocked
    ? [navIcon(doc, 'battle', 15), tr(api, lang, 'playStage', {n: stageNum})]
    : [navIcon(doc, 'lock', 14), tr(api, lang, 'stageLocked', {prev: stageNum - 1})]
  );
  if (unlocked) {
    modalDeployBtn.addEventListener('click', () => {
      local.lobbyModal = null;
      act(ctx, 'start', {difficulty: 'normal', expedition: stageIdFor(stageNum)});
    });
  }
  campCard.append(modalDeployBtn);
  const trial = trialButton(ctx, stageNum, frontierActions(ctx), 'map');
  if (trial) campCard.append(trial);
  const mission=missionButton(ctx,frontierActions(ctx),'map',stageNum);
  if(mission)campCard.append(mission);
  return campCard;
}

// These are view-only intents. No auto-equip on claim, and an item link is
// consumed on the one screen transition it initiated, never on a later import.
function inspectSupply(ctx,screen,item) {
  if(ctx.api.getProfile?.()!==ctx.profile)return;
  if(screen==='armory') {
    local.armorySubTab='gear';
    local.gearSlotFilter='all';
  } else {
    local.gemBucketFilter=local.gemRarityFilter=local.gemEffectFilter='all';
  }
  local.supplyInspect=item?{screen,item,profile:ctx.profile}:null;
  act(ctx,'screen',{name:screen});
  local.supplyInspect=null;
}

function receiveSupply(ctx,trigger,kind,quote,action,payload) {
  if(trigger.disabled)return;
  return reviewSpace(ctx,trigger,kind,quote,()=>{
    if(trigger.disabled || trigger.isConnected===false || ctx.api.getProfile?.()!==ctx.profile)return;
    trigger.disabled=true;
    const result=ctx.api.act(action,payload);
    if(!result?.ok) {
      trigger.disabled=false;
      setFlash(ctx,'warn',result?.reason||'error');
      return;
    }
    local.supplyReceipt={kind,result,profile:ctx.profile};
    ctx.rerender();
  },screen=>inspectSupply(ctx,screen));
}

function appendSupply(ctx,container,chest=false) {
  const receipt=local.supplyReceipt;
  if(receipt?.profile===ctx.profile && receipt.result?.rewards &&
    (receipt.kind==='chest')===chest) {
    container.append(supplyReceipt(ctx,receipt,(screen,item)=>inspectSupply(ctx,screen,item)));
  }
}

function renderChestPicker(ctx, currentChap, closeModal) {
  const {doc, api, lang, profile} = ctx;
  const clearedCount = highestClearedStage(profile);

  const chestsCard = h(doc, 'section', {
    className: `m-card m-chests-modal m-lobby-modal is-modal-open`,
    'data-testid': 'chests-modal-card',
    'data-modal': 'chests',
  });
  const chStars = getChapterStars(profile, currentChap.index);
  const chestPrevBtn = btn(ctx, {
    testid: 'btn-chests-chap-prev',
    className: 'm-mini-btn',
    label: '‹',
    disabled: currentChap.index <= 0,
  });
  chestPrevBtn.addEventListener('click', () => {
    local.chapterIdx = Math.max(0, currentChap.index - 1);
    ctx.rerender();
  });
  const chestNextBtn = btn(ctx, {
    testid: 'btn-chests-chap-next',
    className: 'm-mini-btn',
    label: '›',
    disabled: currentChap.index >= CHAPTERS.length - 1,
  });
  chestNextBtn.addEventListener('click', () => {
    local.chapterIdx = Math.min(CHAPTERS.length - 1, currentChap.index + 1);
    ctx.rerender();
  });

  chestsCard.append(h(doc, 'div', {className: 'm-modal-head'}, [
    h(doc, 'span', {className: 'm-eyebrow', text: `${tr(api, lang, 'chapterStars')} · ${loc(currentChap.shortName, lang)}`}),
    h(doc, 'div', {className: 'm-modal-head-tools'}, [
      chestPrevBtn,
      chestNextBtn,
      modalCloseBtn(ctx, closeModal, 'btn-close-modal-chests'),
    ]),
  ]));

  const bundle = collectButton(ctx,(...args)=>setFlash(ctx,...args));
  if (bundle) chestsCard.append(bundle);
  const starRatio = Math.min(1, Math.max(0, chStars / 30));
  const chestRow = h(doc, 'div', {className: 'm-chest-strip', 'data-testid': 'chapter-star-chests'}, [
    h(doc, 'div', {className: 'm-chest-head'}, [
      h(doc, 'span', {text: `${loc(currentChap.name, lang)} (${currentChap.stageStart}-${currentChap.stageEnd})`}),
      h(doc, 'strong', {text: `★ ${chStars} / 30`}),
    ]),
    h(doc, 'div', {className: 'meter-track is-star'}, [
      h(doc, 'div', {className: 'meter-fill is-gold', style: `transform:scaleX(${starRatio.toFixed(4)})`}),
    ]),
  ]);
  const chestBtns = h(doc, 'div', {className: 'm-chest-btns'});
  for (const ms of CHAPTER_CHEST_MILESTONES) {
    const claimKey = `${currentChap.index}_${ms}`;
    const claimed = Boolean(profile.campaign?.claimedChapterChests?.[claimKey]);
    const ready = !claimed && chStars >= ms;
    const cBtn = btn(ctx, {
      testid: `btn-star-chest-${currentChap.index}-${ms}`,
      className: `m-chest-btn${ready ? ' is-ready' : ''}${claimed ? ' is-claimed' : ''}`,
      disabled: !ready,
    }, claimed
      ? [h(doc, 'span', {text: `${ms}★ ✓`})]
      : ready
        ? [navIcon(doc, 'crate', 12), h(doc, 'span', {text: `${ms}★ ${tr(api, lang, 'claim')}`})]
        : [navIcon(doc, 'lock', 11), h(doc, 'span', {text: `${ms}★`})]
    );
    if (ready) {
      cBtn.addEventListener('click', () => receiveSupply(ctx,cBtn,'chest',ms,
        'claimChapterChest',{chapterIdx:currentChap.index,milestone:ms}));
    }
    chestBtns.append(cBtn);
  }
  chestRow.append(chestBtns);
  chestsCard.append(chestRow);
  appendSupply(ctx,chestsCard,true);

  // Global Stage Key Milestones
  const claimedKeys = profile.campaign?.claimedStageKeys || {};
  const visibleMilestones = [];
  for (let m = STAGE_KEY_MILESTONE_STEP; m <= TOTAL_STAGES; m += STAGE_KEY_MILESTONE_STEP) {
    if (claimedKeys[String(m)]) continue;
    visibleMilestones.push(m);
    if (m > clearedCount && visibleMilestones.filter((x) => x > clearedCount).length >= 2) break;
  }
  if (visibleMilestones.length) {
    const keyRow = h(doc, 'div', {className: 'm-key-milestones', 'data-testid': 'stage-key-milestones'}, [
      h(doc, 'span', {className: 'm-key-ms-lbl', text: tr(api, lang, 'stageKeyMilestones')}),
      h(doc, 'div', {className: 'm-key-ms-pills'}, visibleMilestones.slice(0, 6).map((m) => {
        const ready = clearedCount >= m;
        const keysAmt = m % 50 === 0 ? 5 : m % 10 === 0 ? 3 : 2;
        const b = btn(ctx, {
          testid: `btn-stage-key-${m}`,
          className: `m-mini-btn${ready ? ' is-ready' : ''}`,
          disabled: !ready,
        }, [
          ready ? currencyIcon(doc, 'keys', 12) : navIcon(doc, 'lock', 11),
          h(doc, 'span', {text: `${tr(api, lang, 'milestoneStage', {n: m})} (+${keysAmt})`}),
        ]);
        if (ready) {
          b.addEventListener('click', () => {
            const res = act(ctx, 'claimStageKey', {stageMilestone: m});
            if (res?.ok) {
              setFlash(ctx, 'ok', lang === 'zh'
                ? `领取第 ${m} 关里程碑：+${res.keys} 钥匙，+${res.diamonds} 钻石！`
                : `Stage ${m} Milestone: +${res.keys} Keys, +${res.diamonds} Diamonds!`);
            }
          });
        }
        return b;
      })),
    ]);
    chestsCard.append(keyRow);
  }
  return chestsCard;
}

function renderPatrol(ctx, closeModal) {
  const {doc, api, lang, profile} = ctx;
  const clearedCount = highestClearedStage(profile);

  const zh=lang==='zh';
  const time=h(doc,'p',{className:'muted m-item-desc'});
  const preview=h(doc,'div',{className:'m-patrol-preview'});
  const cap=h(doc,'span',{className:'badge badge-legend',text:tr(api,lang,'patrolCap')});
  const patrolCard=h(doc,'section',{
    className:'m-card m-patrol-card m-lobby-modal is-modal-open',
    'data-testid':'patrol-card','data-modal':'patrol',
  },[
    h(doc,'div',{className:'m-item-head'},[
      catalogIcon(doc,'patrol_car',42),
      h(doc,'div',{className:'m-item-info'},[
        h(doc,'div',{className:'m-item-title-row'},[
          h(doc,'h3',{text:tr(api,lang,'patrolTitle')}),
          h(doc,'div',{className:'m-modal-head-tools'},[cap,modalCloseBtn(ctx,closeModal,'btn-close-modal-patrol')]),
        ]),
        time,
      ]),
    ]),
    preview,
  ]);
  const claim=btn(ctx,{
    testid:'btn-claim-patrol',label:tr(api,lang,'claimPatrol'),className:'btn-emerald',
  });
  claim.addEventListener('click',()=>receiveSupply(ctx,claim,'patrol',getPatrolPendingRewards(profile),'claimPatrol'));
  const sweep=btn(ctx,{testid:'btn-quick-sweep'});
  sweep.addEventListener('click',()=>receiveSupply(ctx,sweep,'sweep',null,'quickSweep'));
  const tip=h(doc,'p',{className:'ff-sweep-tip',text:clearedCount
    ?(zh?'扫荡第 '+clearedCount+' 关 · 宝石 1–3 颗、部件 1–2 件，不消耗巡逻进度。'
      :'Sweep S'+clearedCount+' for 1–3 gems and 1–2 parts. Patrol progress stays intact.')
    :(zh?'首胜后可直接扫荡已通关的最高关卡。':'Win your first battle to sweep the highest cleared stage.')});
  if (local.supplyReceipt?.profile===profile && local.supplyReceipt.kind!=='chest') {
    const details=h(doc,'details',{className:'ff-patrol-fold','data-testid':'patrol-details'});
    details.append(h(doc,'summary',{text:zh?'查看巡逻进度与扫荡说明':'Patrol progress and sweep info'}),preview,tip);
    patrolCard.append(details);
  } else patrolCard.append(tip);
  patrolCard.append(h(doc,'div',{className:'m-row-2'},[claim,sweep]));
  appendSupply(ctx,patrolCard);
  function update() {
    const pending=getPatrolPendingRewards(profile);
    const left=getActionableBadges(profile).menuBreakdown.sweepsLeft;
    cap.hidden=!pending.capReached;
    const hElapsed=Math.floor(pending.elapsedMs/3600_000);
    const minElapsed=Math.floor(pending.elapsedMs/60_000)%60;
    const clock=zh?hElapsed+'时'+minElapsed+'分':hElapsed+'h '+minElapsed+'m';
    time.textContent=zh?clock+' / '+pending.maxHours+'时 · 按第 '+pending.baseStage+' 关产率':
      clock+' / '+pending.maxHours+'h · S'+pending.baseStage+' rate';
    preview.replaceChildren(patrolProgress(ctx,pending));
    claim.disabled=!pending.claimable;
    sweep.disabled=clearedCount<1||left<=0;
    sweep.textContent=tr(api,lang,'quickSweep',{left,max:MAX_SWEEPS_PER_DAY});
    // Update just the mounted preview. The surrounding controls retain focus.
    doc.defaultView?.setTimeout?.(()=>{
      if(patrolCard.isConnected && ctx.api.getProfile?.()===profile) update();
    },10000);
  }
  update();
  return patrolCard;
}

function costBadge(doc, currencyKey, amountText) {
  return h(doc, 'span', {className: `m-cost-chip is-${currencyKey}`}, [
    currencyIcon(doc, currencyKey, 13),
    h(doc, 'span', {text: String(amountText)}),
  ]);
}

function formatGemDesc(gem, lang) {
  const spec = GEM_AFFIXES[gem?.affixId];
  if (!spec) return '';
  const raw = loc(spec.desc, lang) || '';
  if (!raw.includes('X')) return raw;
  const numVal = Number(gem.value);
  if (!Number.isFinite(numVal)) return raw;
  let rep;
  if (spec.unit === '%' || spec.unit === '%hp') rep = String(Math.round(numVal * 1000) / 10);
  else if (spec.unit === '%atk') rep = String(Math.round(numVal * 100));
  else if (spec.unit === 'volley' || spec.unit === 'pierce') rep = `${Math.round(Math.abs(numVal) * 100)}`;
  else rep = formatNum(numVal, lang);
  return raw.replace(/\+?X/g, (m) => (m.startsWith('+') ? `+${rep}` : rep));
}

// =========================================================================
// 2. GATLING PARTS TAB (`armory`) — ARCHERO 2 COMPACT 1-SCREEN LAYOUT
//    6 HD Gatling Parts (Tier-Free: Rarity + Slot Reinforce ONLY) + 4-Col Bag
//    + Tap-to-Open Part Detail/Upgrade Modal & 6-Part Specialty Overview Modal
// =========================================================================
function renderArmory(ctx, root) {
  const {doc, api, lang, profile, metaStats} = ctx;
  const stack = h(doc, 'div', {className: 'm-stack m-armory-stack', 'data-testid': 'meta-armory'});
  const cur = profile.currencies || {};
  const gear = profile.gear || {slotLevels: {}, equipped: {}, bag: []};
  const gearById = new Map((gear.bag || []).map((g) => [g.id, g]));
  const badges = getActionableBadges(profile);
  const gearSlotBadges = badges.gearSlots || badges.slotUpgrades || {};
  const armorySlotsCount = badges.armorySlots ?? 0;

  // Validate open part modal target still exists
  if (local.partModal?.mode === 'item' && !gearById.has(local.partModal.itemId)) {
    local.partModal = null;
  }

  const closeArmoryModals = () => {
    local.partModal = null;
    local.partSpecsModalOpen = false;
    ctx.rerender();
  };

  // Compact 1-Row Core Turret Stat Strip
  const summary = h(doc, 'section', {className: 'm-bonus-bar ff-bracket', 'data-testid': 'profile-bonuses'}, [
    [tr(api, lang, 'baseAtk'), formatNum(metaStats.baseAtk, lang)],
    [tr(api, lang, 'wallHp'), formatNum(metaStats.wallMaxHp, lang)],
    [tr(api, lang, 'critRate'), `${Math.round(metaStats.critChance * 100)}%`],
    [tr(api, lang, 'critDmg'), `${Math.round(metaStats.critDamage * 100)}%`],
  ].map(([k, v]) => h(doc, 'div', {className: 'm-bonus-tile'}, [
    h(doc, 'span', {className: 'm-bonus-k', text: k}),
    h(doc, 'strong', {className: 'm-bonus-v', text: v}),
  ])));
  stack.append(summary);

  // Archero 2 Hero Turret Stage: Left 3 BIG HD Part Tiles · M-61 Gatling · Right 3 BIG HD Part Tiles
  const renderPartTile = (slot) => {
    const eqId = gear.equipped?.[slot];
    const item = eqId ? gearById.get(eqId) : null;
    const rarity = item?.rarity || 'common';
    const sLv = gear.slotLevels?.[slot] || 0;
    const isSel = Boolean(local.partModal?.mode === 'slot' && local.partModal.slot === slot);
    const slotBadge = gearSlotBadges[slot] || 0;
    const slotUpg = badges.slotUpgrades?.[slot] || 0;
    const tile = btn(ctx, {
      testid: `paperdoll-slot-${slot}`,
      className: `m-doll-slot is-standalone is-archero-tile is-r-${rarity}${isSel ? ' is-selected' : ''}${slotUpg > 0 ? ' has-slot-upg' : ''}`,
      pressed: isSel,
    }, [
      slotBadge > 0
        ? h(doc, 'span', {
            className: `m-slot-pip${slotBadge > 1 ? ' is-num' : ''}`,
            'data-testid': `slot-pip-${slot}`,
            text: slotBadge > 1 ? (slotBadge > 9 ? '9+' : String(slotBadge)) : '',
            'aria-hidden': 'true',
          })
        : null,
      h(doc, 'span', {className: `m-doll-lv-corner${sLv > 0 ? ' is-lit' : ''}`, text: `+${sLv}`}),
      h(doc, 'span', {className: 'm-doll-art'}, [catalogIcon(doc, slot, 58)]),
      setMark(ctx,item,true),
      h(doc, 'span', {className: 'm-doll-name-pill', text: tr(api, lang, slot)}),
      h(doc, 'span', {className: `m-doll-rar-bar is-r-${rarity}`, 'aria-hidden': 'true'}),
    ]);
    tile.addEventListener('click', () => {
      local.selectedGearSlot = slot;
      local.partSpecsModalOpen = false;
      local.partModal = {mode: 'slot', slot};
      ctx.rerender();
    });
    return tile;
  };

  const dollCard = h(doc, 'section', {className: 'm-card m-paperdoll', 'data-testid': 'paperdoll-grid'}, [
    h(doc, 'div', {className: 'm-doll-col'}, LEFT_GEAR_SLOTS.map(renderPartTile)),
    h(doc, 'div', {className: 'm-doll-center'}, [
      h(doc, 'div', {className: 'm-doll-stage', 'data-testid': 'gatling-turret-stage'}, [
        h(doc, 'div', {className: 'm-doll-spotlight'}),
        renderGatlingShowcase(doc, 176, {selectedSlot: local.selectedGearSlot}),
        h(doc, 'div', {className: 'm-doll-pedestal'}),
      ]),
      h(doc, 'span', {className: 'm-turret-code', text: tr(api, lang, 'turretDesignation')}),
    ]),
    h(doc, 'div', {className: 'm-doll-col'}, RIGHT_GEAR_SLOTS.map(renderPartTile)),
  ]);
  stack.append(dollCard);

  // Compact 1-Row Action Strip: Auto-Equip Best Parts + 6-Part Specs Modal Trigger
  const hasGearUpgrade = (badges.armoryGear || 0) > 0;
  const autoEquipBtn = btn(ctx, {
    testid: 'btn-auto-equip',
    className: `m-mini-btn m-auto-equip-btn${hasGearUpgrade ? ' btn-emerald' : ''}`,
  }, [navIcon(doc, 'armory', 15), h(doc, 'span', {text: tr(api, lang, 'autoEquipParts')})]);
  autoEquipBtn.setAttribute('aria-haspopup', 'dialog');
  autoEquipBtn.addEventListener('click', () => openLoadout(ctx,autoEquipBtn,(...args) => setFlash(ctx,...args)));

  const specsBtn = btn(ctx, {
    testid: 'btn-open-part-specs',
    className: `m-mini-btn m-specs-open-btn${armorySlotsCount > 0 ? ' has-action-badge' : ''}`,
  }, [
    navIcon(doc, 'shield', 15),
    h(doc, 'span', {text: tr(api, lang, 'partSpecsBtn')}),
    armorySlotsCount > 0
      ? h(doc, 'span', {
          className: 'm-subtab-badge',
          'data-testid': 'armory-badge-slots',
          text: String(armorySlotsCount),
        })
      : null,
  ]);
  specsBtn.addEventListener('click', () => {
    local.partModal = null;
    local.partSpecsModalOpen = true;
    ctx.rerender();
  });

  stack.append(h(doc, 'div', {className: 'm-armory-actions is-compact-row'}, [
    autoEquipBtn, batchButton(ctx,'squad',undefined,'compact'), specsBtn,
  ]));

  const presets = presetButton(ctx,(...args)=>setFlash(ctx,...args));
  const refit=btn(ctx,{testid:'btn-refit',className:'ff-refit-entry','aria-haspopup':'dialog'},[
    navIcon(doc,'bolt',19),h(doc,'span',{text:lang==='zh'?'整备计划':'Upgrade plan'}),
  ]);
  refit.addEventListener('click',()=>reviewRefit(ctx,refit,profile.campaign.selectedStage));
  stack.append(h(doc,'div',{className:'ff-armory-tools'},[refit,presets,imprintButton(ctx)]));
  const undo = undoGearNotice(ctx,(...args)=>setFlash(ctx,...args));
  if (undo) stack.append(undo);

  // Sub-Tab Switcher: Strictly 2 Tabs — Parts Bag (部件背包) | Supply Crates (军需补给)
  if (local.armorySubTab !== 'gear' && local.armorySubTab !== 'crates') {
    local.armorySubTab = 'gear';
  }
  const subTabs = h(doc, 'div', {className: 'm-seg-tabs is-2col', role: 'tablist', 'data-testid': 'armory-tabs'});
  for (const [id, labelText, count] of [
    ['gear', tr(api, lang, 'armorySubParts'), badges.armoryGear],
    ['crates', tr(api, lang, 'armorySubCrates'), badges.armoryCrates],
  ]) {
    const active = local.armorySubTab === id;
    const tb = btn(ctx, {
      testid: `armory-tab-${id}`,
      className: `m-seg-tab${active ? ' is-active' : ''}`,
      role: 'tab',
      'aria-selected': active ? 'true' : 'false',
    }, [
      h(doc, 'span', {text: labelText}),
      count > 0 ? h(doc, 'span', {
        className: 'm-subtab-badge',
        'data-testid': `armory-badge-${id}`,
        text: count > 99 ? '99+' : String(count),
      }) : null,
    ]);
    tb.addEventListener('click', () => {
      local.armorySubTab = id;
      emitMenuCameraMode(api, null, id);
      ctx.rerender();
    });
    subTabs.append(tb);
  }
  stack.append(subTabs);

  if (local.armorySubTab === 'crates') renderSupplyCrates(ctx, stack, badges);
  else renderArmoryGearBag(ctx, stack, gearById);

  // --- Tap-to-Open Archero 2 Part Detail & Upgrade Modal (`[data-testid="slot-workbench"]`) ---
  const modalItem = local.partModal?.mode === 'item' ? gearById.get(local.partModal.itemId) : null;
  const modalSlot = modalItem?.slot || local.partModal?.slot || local.selectedGearSlot || 'helmet';
  const slotInfo = GEAR_SLOT_INFO[modalSlot] || GEAR_SLOT_INFO.helmet;
  const eqItem = gear.equipped?.[modalSlot] ? gearById.get(gear.equipped[modalSlot]) : null;
  const isBagItemInspect = Boolean(modalItem && modalItem.id !== eqItem?.id);
  const shownItem = isBagItemInspect ? modalItem : eqItem;
  const shownRarity = shownItem?.rarity || 'common';
  const sLv = gear.slotLevels?.[modalSlot] || 0;
  const cmdLv = profile.commander?.level || 1;
  const reinfCost = getSlotReinforceCost(sLv);
  const canReinf = sLv < cmdLv && (cur.coins || 0) >= reinfCost.coins && (cur.blueprints || 0) >= reinfCost.blueprints;
  const nextRar = eqItem ? NEXT_RARITY[eqItem.rarity] : null;
  const forgeCost = eqItem && nextRar ? getGearForgeCost(1, eqItem.rarity) : null;
  const canForge = Boolean(forgeCost && (cur.forgingStones || 0) >= forgeCost.forgingStones && (cur.coins || 0) >= forgeCost.coins);
  const curBonus = getSlotReinforceBonus(modalSlot, sLv);
  const nextBonus = getSlotReinforceBonus(modalSlot, sLv + 1);
  const reinfAtkGain = nextBonus.atk - curBonus.atk;
  const reinfHpGain = nextBonus.hp - curBonus.hp;
  const slotUpgMap = badges.slotUpgrades || {};
  const curSlotUpgrades = (canReinf ? 1 : 0) + (canForge ? 1 : 0);
  const otherSlotUpgrades = Math.max(0, armorySlotsCount - curSlotUpgrades);
  const nextOtherSlot = GEAR_SLOTS.find((s) => s !== modalSlot && (slotUpgMap[s] || 0) > 0) || null;
  const curSpecText = formatSpecialtyStatValue(modalSlot, curBonus, lang);
  const nextSpecText = formatSpecialtyStatValue(modalSlot, nextBonus, lang);
  const specLabel = tr(api, lang, `slot.${modalSlot}.specialty`);
  const magNote = slotInfo.magPerLevels > 0
    ? (lang === 'zh'
        ? ` · ${tr(api, lang, 'magCapBonus')} +${curBonus.gunMagBonus} (每${slotInfo.magPerLevels}级+1)`
        : ` · ${tr(api, lang, 'magCapBonus')} +${curBonus.gunMagBonus} (+1/${slotInfo.magPerLevels} lv)`)
    : '';

  const isPartModalOpen = local.partModal != null;
  const shownAtk = isBagItemInspect ? (shownItem?.baseAtk || 0) : ((eqItem?.baseAtk || 0) + curBonus.atk);
  const shownHp = isBagItemInspect ? (shownItem?.baseHp || 0) : ((eqItem?.baseHp || 0) + curBonus.hp);
  const deltaAtk = isBagItemInspect ? (shownAtk - (eqItem?.baseAtk || 0)) : 0;
  const deltaHp = isBagItemInspect ? (shownHp - (eqItem?.baseHp || 0)) : 0;

  const workbench = h(doc, 'section', {
    className: `m-card m-workbench m-detail-modal m-lobby-modal is-r-${shownRarity}${isPartModalOpen ? ' is-modal-open' : ''}`,
    'data-testid': 'slot-workbench',
    role: 'dialog',
    'aria-modal': 'true',
  }, [
    h(doc, 'div', {className: 'm-modal-head'}, [
      h(doc, 'span', {className: 'm-eyebrow', text: tr(api, lang, 'partDetailTitle')}),
      modalCloseBtn(ctx, closeArmoryModals, 'btn-close-modal-part'),
    ]),
    h(doc, 'div', {className: 'm-detail-hero'}, [
      h(doc, 'div', {className: `m-detail-icon-box is-r-${shownRarity}`}, [
        catalogIcon(doc, modalSlot, 76),
      ]),
      h(doc, 'div', {className: 'm-item-info'}, [
        h(doc, 'div', {className: 'm-item-title-row'}, [
          h(doc, 'h3', {text: tr(api, lang, modalSlot)}),
          h(doc, 'span', {className: `badge is-r-${shownRarity}`, text: tr(api, lang, `rarity.${shownRarity}.gearName`)}),
          !isBagItemInspect ? h(doc, 'span', {className: 'badge', text: tr(api, lang, 'slotReinforce', {lv: sLv})}) : null,
        ]),
        h(doc, 'p', {className: 'm-part-role', text: tr(api, lang, `slot.${modalSlot}.role`)}),
        h(doc, 'p', {
          className: 'm-detail-stats-line',
          text: `${tr(api, lang, 'baseAtk')} +${formatNum(shownAtk, lang)}${shownHp > 0 ? ` · ${tr(api, lang, 'wallHp')} +${formatNum(shownHp, lang)}` : ''}${!isBagItemInspect ? ` · ${tr(api, lang, 'slotCapTip', {lv: cmdLv})}` : ''}`,
        }),
        isBagItemInspect && (deltaAtk !== 0 || deltaHp !== 0)
          ? h(doc, 'div', {className: 'm-compare-row'}, [
              h(doc, 'span', {className: 'm-compare-k', text: tr(api, lang, 'compareEquipped')}),
              deltaAtk !== 0 ? h(doc, 'span', {className: `badge ${deltaAtk > 0 ? 'is-ok' : 'is-warn'}`, text: `${tr(api, lang, 'baseAtk')} ${deltaAtk > 0 ? '+' : ''}${formatNum(deltaAtk, lang)}`}) : null,
              deltaHp !== 0 ? h(doc, 'span', {className: `badge ${deltaHp > 0 ? 'is-ok' : 'is-warn'}`, text: `${tr(api, lang, 'wallHp')} ${deltaHp > 0 ? '+' : ''}${formatNum(deltaHp, lang)}`}) : null,
            ])
          : null,
      ]),
    ]),
    h(doc, 'div', {className: 'm-part-spec-line', 'data-testid': `part-specialty-${modalSlot}`}, [
      h(doc, 'span', {className: 'm-part-spec-tag', text: tr(api, lang, 'partSpecialty')}),
      h(doc, 'strong', {text: sLv>=cmdLv
        ? `${specLabel} ${curSpecText} · ${lang==='zh'?'已达上限':'MAX'}${magNote}`
        : `${specLabel} ${curSpecText} → ${nextSpecText}${magNote}`}),
    ]),
    setMark(ctx,shownItem),
    shownItem?.subAffixes?.length ? h(doc, 'div', {className: 'm-sub-affixes'},
      shownItem.subAffixes.map((s,i) => {
        const hidden=shownItem.imprint?.index===i;
        return h(doc,'span',{className:'m-sub-pill'+(hidden?' ff-suspended':''),text:
          (hidden?(lang==='zh'?'暂停 · ':'Off · '):'')+formatSubAffix(s,lang)});
      })
    ) : null,
  ]);

  const savedFor = shownItem ? getSavedGearRoutes(profile,shownItem.id) : [];
  if (savedFor.length) {
    workbench.append(h(doc,'p',{className:'ff-preset-protected','data-testid':'saved-part-info'},[
      navIcon(doc,'lock',14),
      (lang==='zh'?'套装保护 · ':'Saved for ')+savedFor.map(id=>DOCTRINES[id].name[lang]).join(' · '),
    ]));
  }
  if (isBagItemInspect && modalItem) {
    const bagActRow = h(doc, 'div', {className: 'm-detail-actions'});
    const eqBtn = btn(ctx, {
      testid: `btn-equip-gear-${modalItem.id}`,
      className: 'm-mini-btn btn-emerald m-detail-main-btn',
      label: tr(api, lang, 'equip'),
    });
    eqBtn.addEventListener('click', () => equipWithSetReview(ctx,eqBtn,modalItem,remember=>{
      const {res, deltaPower} = actWithPowerDelta(ctx, 'equipGear', {itemId: modalItem.id});
      if (res?.ok) {
        remember();
        local.selectedGearSlot = modalItem.slot;
        local.partModal = {mode: 'slot', slot: modalItem.slot};
        ctx.rerender();
        setFlash(ctx, 'ok', `${tr(api, lang, 'equippedTag')}: ${tr(api, lang, modalItem.slot)}`, undefined, {powerDelta: deltaPower});
      }
    }));
    const lockBtn = btn(ctx, {
      testid: `btn-lock-gear-${modalItem.id}`,
      className: `m-mini-btn${modalItem.locked ? ' is-active' : ''}`,
    }, [navIcon(doc, modalItem.locked ? 'lock' : 'unlock', 14), h(doc, 'span', {text: tr(api, lang, modalItem.locked ? 'unlock' : 'lock')})]);
    lockBtn.addEventListener('click', () => act(ctx, 'toggleGearLock', {itemId: modalItem.id}));

    const salBtn = btn(ctx, {
      testid: `btn-salvage-gear-${modalItem.id}`,
      className: 'm-mini-btn btn-danger',
      disabled: modalItem.locked || !!modalItem.imprint || savedFor.length > 0,
      title: modalItem.imprint ? tr(api,lang,'imprintedGear') : savedFor.length ? tr(api,lang,'savedGear') : undefined,
      label: tr(api, lang, 'salvage'),
    });
    salBtn.setAttribute('aria-haspopup','dialog');
    salBtn.addEventListener('click', () => reviewSingle(ctx,salBtn,modalItem,res=>{
      local.partModal=null;
      ctx.rerender();
      setFlash(ctx,'ok','salvageSuccess',{count:1,stones:res.forgingStones,coins:res.coins});
    }));
    bagActRow.append(eqBtn, lockBtn, salBtn);
    workbench.append(bagActRow);
    const exchange=exchangeButton(ctx,(...args)=>setFlash(ctx,...args),modalItem);
    if(exchange)workbench.append(exchange);
  } else {
    if (otherSlotUpgrades > 0 && nextOtherSlot) {
      const hintBtn = btn(ctx, {
        testid: 'workbench-ready-hint',
        className: 'm-wb-hint-pill',
        label: `${tr(api, lang, 'workbenchReadyHint', {n: otherSlotUpgrades})} → ${tr(api, lang, nextOtherSlot)}`,
      });
      hintBtn.addEventListener('click', () => {
        local.selectedGearSlot = nextOtherSlot;
        local.partModal = {mode: 'slot', slot: nextOtherSlot};
        ctx.rerender();
      });
      workbench.append(hintBtn);
    }

    const wbActions = h(doc, 'div', {className: 'm-row-2'});
    const reinfBtn = btn(ctx, {
      testid: `btn-reinforce-${modalSlot}`,
      className: `m-2row-btn${canReinf ? ' btn-emerald has-action-badge' : ''}`,
      disabled: !canReinf,
    }, sLv >= cmdLv
      ? [
          h(doc, 'span', {className: 'm-btn-main', text: tr(api, lang, 'reinforce')}),
          h(doc, 'span', {className: 'm-btn-cost', text: `Lv.${cmdLv} MAX`}),
        ]
      : [
          canReinf ? h(doc, 'span', {className: 'm-btn-action-badge', 'data-testid': `badge-reinforce-${modalSlot}`, text: '+1'}) : null,
          h(doc, 'span', {className: 'm-btn-main', text: `${tr(api, lang, 'reinforce')} +${reinfAtkGain}${reinfHpGain ? `/+${reinfHpGain}` : ''}`}),
          h(doc, 'span', {className: 'm-btn-cost'}, [
            costBadge(doc, 'coins', formatNum(reinfCost.coins, lang)),
            costBadge(doc, 'blueprints', reinfCost.blueprints),
          ]),
        ]
    );
    reinfBtn.addEventListener('click', () => {
      const {res, deltaPower} = actWithPowerDelta(ctx, 'reinforceSlot', {slot: modalSlot});
      if (res?.ok) {
        setFlash(ctx, 'ok', 'reinforceSuccess', {lv: res.level}, {powerDelta: deltaPower});
      }
    });

    const forgeBtn = btn(ctx, {
      testid: `btn-forge-${modalSlot}`,
      primary: canForge,
      className: `m-2row-btn${canForge ? ' has-action-badge' : ''}`,
      disabled: !canForge,
    }, !nextRar
      ? [h(doc, 'span', {className: 'm-btn-main', text: tr(api, lang, 'maxRarity')})]
      : [
          canForge ? h(doc, 'span', {className: 'm-btn-action-badge', 'data-testid': `badge-forge-${modalSlot}`, text: '↑'}) : null,
          h(doc, 'span', {className: 'm-btn-main', text: `${tr(api, lang, 'forge')} → ${tr(api, lang, `rarity.${nextRar}.gearName`)}`}),
          h(doc, 'span', {className: 'm-btn-cost'}, [
            costBadge(doc, 'forgingStones', forgeCost.forgingStones),
            costBadge(doc, 'coins', formatNum(forgeCost.coins, lang)),
          ]),
        ]
    );
    if (nextRar) {
      forgeBtn.addEventListener('click', () => {
        const {res, deltaPower} = actWithPowerDelta(ctx, 'forgeSlot', {slot: modalSlot});
        if (res?.ok) {
          setFlash(ctx, 'ok', 'forgeSuccess', {rarity: tr(api, lang, `rarity.${res.newRarity}.gearName`)}, {powerDelta: deltaPower});
        }
      });
    }
    wbActions.append(reinfBtn, forgeBtn);
    workbench.append(wbActions);
    if (sLv < cmdLv) workbench.append(batchButton(ctx,'gear',modalSlot));

    if (eqItem) {
      const lockRow = h(doc, 'div', {className: 'm-detail-foot-row'});
      const lockBtn = btn(ctx, {
        testid: `btn-lock-gear-${eqItem.id}`,
        className: `m-mini-btn${eqItem.locked ? ' is-active' : ''}`,
      }, [navIcon(doc, eqItem.locked ? 'lock' : 'unlock', 14), h(doc, 'span', {text: tr(api, lang, eqItem.locked ? 'unlock' : 'lock')})]);
      lockBtn.addEventListener('click', () => act(ctx, 'toggleGearLock', {itemId: eqItem.id}));
      lockRow.append(lockBtn);
      workbench.append(lockRow);
    }
  }
  stack.append(workbench);

  // --- Tap-to-Open 6-Part Assembly Specialty Overview Modal (`[data-testid="turret-assembly-bonuses"]`) ---
  const partSpecCells = GEAR_SLOTS.map((s) => {
    const lv = gear.slotLevels?.[s] || 0;
    const b = getSlotReinforceBonus(s, lv);
    const valStr = formatSpecialtyStatValue(s, b, lang);
    const eqS = gear.equipped?.[s] ? gearById.get(gear.equipped[s]) : null;
    const cell = btn(ctx, {
      testid: `assembly-spec-${s}`,
      className: `m-part-spec-cell is-r-${eqS?.rarity || 'common'}${lv > 0 ? ' is-lit' : ''}${s === local.selectedGearSlot ? ' is-selected' : ''}`,
    }, [
      h(doc, 'div', {className: 'm-spec-cell-head'}, [
        catalogIcon(doc, s, 32),
        h(doc, 'div', {className: 'm-spec-cell-copy'}, [
          h(doc, 'span', {className: 'm-part-spec-name', text: tr(api, lang, `slot.${s}.specialty`)}),
          h(doc, 'strong', {className: 'm-part-spec-val', text: valStr}),
        ]),
      ]),
      h(doc, 'small', {className: 'm-part-spec-lv', text: `${tr(api, lang, s)} +${lv}`}),
    ]);
    cell.addEventListener('click', () => {
      local.selectedGearSlot = s;
      local.partSpecsModalOpen = false;
      local.partModal = {mode: 'slot', slot: s};
      ctx.rerender();
    });
    return cell;
  });

  stack.append(h(doc, 'section', {
    className: `m-card m-specs-modal m-lobby-modal${local.partSpecsModalOpen ? ' is-modal-open' : ''}`,
    'data-testid': 'turret-assembly-bonuses',
    role: 'dialog',
    'aria-modal': 'true',
  }, [
    h(doc, 'div', {className: 'm-modal-head'}, [
      h(doc, 'span', {className: 'm-eyebrow', text: tr(api, lang, 'partSpecsTitle')}),
      modalCloseBtn(ctx, closeArmoryModals, 'btn-close-modal-specs'),
    ]),
    h(doc, 'p', {className: 'm-set-sync', text: tr(api, lang, 'turretSpecHint')}),
    h(doc, 'div', {className: 'm-part-spec-grid'}, partSpecCells),
  ]));

  if (isPartModalOpen || local.partSpecsModalOpen) {
    const backdrop = h(doc, 'div', {
      className: 'm-modal-backdrop is-modal-open',
      'data-testid': 'armory-modal-backdrop',
      'aria-hidden': 'true',
    });
    backdrop.addEventListener('click', closeArmoryModals);
    stack.append(backdrop);
  }

  root.append(stack);
}

// =========================================================================
// 2b. STANDALONE ARCHERO 2 COMPACT 18-SOCKET GEM PAGE (`gems`) — ZERO EQUIPMENT!
//     18 Sockets (3 Star Cores + 5 Marks + 5 Seals + 5 Glyphs) × 3 Preset Pages
//     + Compact 4-Col Gem Bag Tiles + Tap-to-Open Gem Detail & Stats Modals
// =========================================================================
const GEM_BOARD_VISUAL_ORDER = Object.freeze(['quint', 'mark', 'seal', 'glyph']);

function getGemShortStatLabel(affixId, lang) {
  const entry = GEM_AFFIX_SHORT_NAMES[affixId];
  if (entry) return lang === 'zh' ? entry.zh : entry.en;
  const spec = GEM_AFFIXES[affixId];
  return spec ? loc(spec.name, lang) : String(affixId || '');
}

function formatCompactSocketParts(gem, lang) {
  const spec = GEM_AFFIXES[gem?.affixId];
  if (!spec) return {label: '', value: ''};
  const label = getGemShortStatLabel(gem.affixId, lang);
  const numVal = Number(gem.value);
  let value = '';
  if (spec.unit === 'volley' || spec.unit === 'pierce') value = '+1';
  else if (spec.unit === 'hits') value = `×${numVal}`;
  else if (spec.unit === 'stacks') value = `×${numVal}`;
  else if (spec.unit === 'int') value = `+${numVal}`;
  else if (spec.unit === 's') value = `+${numVal}s`;
  else if (spec.unit === '%') value = `+${Math.round(numVal * 1000) / 10}%`;
  else if (spec.unit === '%hp') value = `${Math.round(numVal * 1000) / 10}%`;
  else if (spec.unit === '%atk') value = `${Math.round(numVal * 100)}%`;
  else value = `+${formatNum(numVal, lang)}`;
  return {label, value};
}

function formatGemStatTotalPill(entry, lang) {
  const spec = GEM_AFFIXES[entry.affixId];
  if (!spec) return {label: String(entry.affixId || ''), value: String(entry.value || '')};
  const label = getGemShortStatLabel(entry.affixId, lang);
  if (spec.unit === 'volley' || spec.unit === 'pierce') {
    const pctMod = Math.round(entry.value * 100);
    const modTxt = pctMod === 0 ? '' : ` (${pctMod > 0 ? '+' : ''}${pctMod}%)`;
    return {label, value: `+${entry.extra || entry.count}${modTxt}`};
  }
  if (spec.unit === '%') return {label, value: `+${Math.round(entry.value * 1000) / 10}%`};
  if (spec.unit === '%hp') return {label, value: `${Math.round(entry.value * 1000) / 10}%HP`};
  if (spec.unit === '%atk') return {label, value: `${Math.round(entry.value * 100)}%ATK`};
  if (spec.unit === 's') return {label, value: `+${Math.round(entry.value * 10) / 10}s`};
  if (spec.unit === 'hits' || spec.unit === 'stacks') return {label, value: `×${entry.value}`};
  if (spec.unit === 'int') return {label, value: `+${entry.value}`};
  return {label, value: `+${formatNum(entry.value, lang)}`};
}

function renderGemsPage(ctx, root) {
  const {doc, api, lang, profile} = ctx;
  const stack = h(doc, 'div', {className: 'm-stack gp-stack', 'data-testid': 'meta-gems'});
  const gemsBag = Array.isArray(profile.gems?.bag) ? profile.gems.bag : [];
  const gemById = new Map(gemsBag.map((g) => [g.id, g]));
  const cur = profile.currencies || {};
  const badges = getActionableBadges(profile);

  const pageCount=Math.max(GEM_PAGE_COUNT,profile.gems?.pages?.length||0);
  const activePageIdx = Math.max(0, Math.min(pageCount - 1, Number(profile.gems?.activePageIndex) || 0));
  const activePage = getActiveGemPage(profile);
  const pageStats = computeGemPageStats(profile, activePageIdx);
  const pages = Array.isArray(profile.gems?.pages) ? profile.gems.pages : [];

  // Validate active gem detail modal still exists
  if (local.gemModal?.gemId && !gemById.has(local.gemModal.gemId)) {
    local.gemModal = null;
  }

  const closeGemModals = () => {
    local.gemModal = null;
    local.gemStatsModalOpen = false;
    ctx.rerender();
  };

  // Map every gem ID to which page(s) have it socketed
  const gemPageMap = new Map();
  for (let p = 0; p < pages.length; p += 1) {
    const pg = pages[p];
    if (!pg?.sockets) continue;
    for (const bucket of GEM_BUCKET_ORDER) {
      const arr = Array.isArray(pg.sockets[bucket]) ? pg.sockets[bucket] : [];
      for (let i = 0; i < arr.length; i += 1) {
        const gid = arr[i];
        if (!gid) continue;
        if (!gemPageMap.has(gid)) gemPageMap.set(gid, []);
        gemPageMap.get(gid).push({pageIndex: p, bucket, socketIdx: i});
      }
    }
  }

  // --- 1. Compact Header Card: 3 Preset Page Tabs + Count + 1-Row Quick Actions ---
  const headCard = h(doc, 'section', {className: 'm-card gp-head-card ff-bracket', 'data-testid': 'gem-page-header'});

  const presetRow = h(doc, 'div', {className: 'gp-preset-row'});
  const presetTabs = h(doc, 'div', {className:'gp-preset-tabs'+(pageCount>3?' has-legacy':''), role: 'tablist', 'data-testid': 'gem-page-tabs'});
  for (let i = 0; i < pageCount; i += 1) {
    const isAct = i === activePageIdx;
    const pBtn = btn(ctx, {
      testid: `btn-gem-page-${i}`,
      className: `gp-preset-btn${isAct ? ' is-active' : ''}`,
      role: 'tab',
      'aria-selected': isAct ? 'true' : 'false',
      label: pageName(lang,i),
    });
    pBtn.addEventListener('click', () => {
      if (i !== activePageIdx) act(ctx, 'setGemPage', {pageIndex: i});
    });
    presetTabs.append(pBtn);
  }
  presetRow.append(
    presetTabs,
    h(doc, 'span', {
      className: 'badge badge-legend gp-count-pill',
      'data-testid': 'gem-page-count',
      text: tr(api, lang, 'gemPageEquippedCount', {used: pageStats.socketedCount, total: TOTAL_GEM_PAGE_SOCKETS}),
    })
  );
  headCard.append(presetRow);
  const tactic = DOCTRINES[profile.doctrines?.active];
  if (tactic) {
    headCard.append(h(doc, 'p', {className: 'ff-gem-plan', text: lang === 'zh'
      ? `${tactic.name.zh} · 空位直接补齐，替换前先预览。锁定可固定孔位。`
      : `${tactic.name.en} · Fills open sockets. Preview swaps first. Lock to keep a gem.`}));
  }

  const pageActRow = h(doc, 'div', {className: 'gp-page-actions is-3col'});
  const autoFillBtn = btn(ctx, {
    testid: 'btn-gem-autofill',
    className: `m-mini-btn gp-autofill-btn${(badges.gems || 0) > 0 ? ' btn-emerald' : ''}`,
  }, [navIcon(doc, 'rune', 14), h(doc, 'span', {text: tr(api, lang, 'gemAutoFill')})]);
  autoFillBtn.addEventListener('click',()=>openGemFit(ctx,autoFillBtn,(...args)=>setFlash(ctx,...args)));

  const statsBtn = btn(ctx, {
    testid: 'btn-gem-stats-modal',
    className: 'm-mini-btn gp-stats-open-btn',
  }, [
    gemBucketShapeSvg(doc, 'quint', 13),
    h(doc, 'span', {text: tr(api, lang, 'gemStatsBtn')}),
  ]);
  statsBtn.addEventListener('click', () => {
    local.gemModal = null;
    local.gemStatsModalOpen = true;
    ctx.rerender();
  });

  const clearBtn = btn(ctx, {
    testid: 'btn-gem-clear',
    className: 'm-mini-btn gp-clear-btn',
    label: tr(api, lang, 'gemClearPage'),
    disabled: pageStats.socketedCount <= 0,
  });
  clearBtn.addEventListener('click', () => {
    const res = act(ctx, 'clearGemPage', {pageIndex: activePageIdx});
    if (res?.ok) setFlash(ctx, 'ok', 'gemClearDone', {count: res.cleared ?? res.removed ?? 0});
  });

  pageActRow.append(autoFillBtn, statsBtn, clearBtn);
  headCard.append(pageActRow);
  const cappedStats=Object.values(pageStats.totals).filter(stat=>stat.capped);
  if (cappedStats.length) {
    const examples=cappedStats.map(entry=>{
      const name=formatGemStatTotalPill(entry,lang);
      const raw=formatGemStatTotalPill({...entry,value:entry.rawValue},lang);
      return name.label+' '+raw.value+' → '+name.value;
    });
    const capButton=btn(ctx,{testid:'btn-gem-capped',className:'ff-gem-over',label:
      (lang==='zh'?'超出上限 · ':'Capped · ')+examples.slice(0,2).join(' · ')+(examples.length>2?' …':'')});
    capButton.addEventListener('click',()=>statsBtn.click());
    headCard.append(capButton);
  }
  const undoFit=gemUndo(ctx,(...args)=>setFlash(ctx,...args));
  if (undoFit) headCard.append(undoFit);
  stack.append(headCard,gemGuideButton(ctx,sourceActions(ctx)));

  // --- 2. Archero 2 Compact 18-Socket Rune Board (3 Star Cores + 5 Marks + 5 Seals + 5 Glyphs) ---
  //     Shape = Category (monochrome neutral framing) · Color = Rarity ONLY
  const board = h(doc, 'section', {className: 'gp-board', 'data-testid': 'gem-page-board'});
  for (const bucket of GEM_BOARD_VISUAL_ORDER) {
    const bInfo = GEM_BUCKET_INFO[bucket];
    const cap = bInfo.cap;
    const arr = Array.isArray(activePage?.sockets?.[bucket]) ? activePage.sockets[bucket] : [];
    const filledCount = pageStats.byBucket[bucket] || 0;
    const isFocused = local.gemBucketFilter === bucket;
    const bucketAlert = badges.gemBuckets?.[bucket] || 0;

    const bCard = h(doc, 'div', {
      className: `m-card gp-bucket-card is-bucket-${bucket}${isFocused ? ' is-focused' : ''}`,
      'data-testid': `gem-bucket-${bucket}`,
      'data-cap': String(cap),
    });

    const bHead = btn(ctx, {
      testid: `btn-focus-bucket-${bucket}`,
      className: 'gp-bucket-head',
      title: tr(api, lang, 'gemTapToFilter', {bucket: loc(bInfo.name, lang)}),
    }, [
      h(doc, 'div', {className: 'gp-bucket-id'}, [
        h(doc, 'span', {className: 'gp-bucket-ico'}, [gemBucketShapeSvg(doc, bucket, 15)]),
        h(doc, 'strong', {className: 'gp-bucket-name', text: loc(bInfo.name, lang)}),
        h(doc, 'small', {className: 'gp-bucket-role', text: loc(bInfo.role, lang)}),
      ]),
      h(doc, 'div', {className: 'gp-bucket-meta'}, [
        bucketAlert > 0 ? h(doc, 'span', {className: 'm-subtab-badge', text: String(bucketAlert)}) : null,
        h(doc, 'span', {
          className: 'gp-bucket-count',
          'data-testid': `gem-bucket-count-${bucket}`,
          text: `${filledCount}/${cap}`,
        }),
      ]),
    ]);
    bHead.addEventListener('click', () => {
      local.gemBucketFilter = local.gemBucketFilter === bucket ? 'all' : bucket;
      local.gemEffectFilter='all';
      ctx.rerender();
    });
    bCard.append(bHead);

    const sockGrid = h(doc, 'div', {
      className: `gp-socket-grid is-cap-${cap}`,
      'data-testid': `gem-sockets-${bucket}`,
    });
    for (let i = 0; i < cap; i += 1) {
      const gid = arr[i] || null;
      const g = gid ? gemById.get(gid) : null;
      const parts = g ? formatCompactSocketParts(g, lang) : null;
      const isQuint = bucket === 'quint';
      const sockBtn = btn(ctx, {
        testid: `gem-page-socket-${bucket}-${i}`,
        'aria-label': loc(bInfo.shortName,lang)+' '+(i+1)+' · '+(g
          ? formatGemEffect(g.affixId,g.value,lang) : tr(api,lang,'gemSlotEmpty')),
        className: `gp-socket is-bucket-${bucket}${g ? ` is-filled is-r-${g.rarity}` : ' is-empty'}`,
        title: g
          ? `${formatGemEffect(g.affixId, g.value, lang)} · ${lang==='zh'?'查看详情':'Details'}`
          : tr(api, lang, 'gemTapToFilter', {bucket: loc(bInfo.name, lang)}),
      }, g
        ? [
            h(doc, 'span', {className: 'gp-sock-ico'}, [gemShapeIcon(doc, bucket, g.rarity, isQuint ? 42 : 34)]),
            h(doc, 'span', {className: 'gp-sock-copy'}, [
              h(doc, 'span', {className: 'gp-sock-label', text: parts.label}),
              h(doc, 'strong', {className: 'gp-sock-val', text: parts.value}),
            ]),
            g.locked ? h(doc, 'span', {className: 'gp-sock-lock', 'aria-hidden': 'true'}, [navIcon(doc, 'lock', 10)]) : null,
          ]
        : [
            h(doc, 'span', {className: 'gp-sock-ghost'}, [
              gemBucketShapeSvg(doc, bucket, isQuint ? 32 : 24, true),
              h(doc, 'span', {className: 'gp-sock-plus', text: '+'}),
            ]),
            h(doc, 'span', {className: 'gp-sock-idx', text: loc(bInfo.shortName, lang)}),
          ]
      );
      if (g) {
        sockBtn.addEventListener('click', () => {
          local.gemStatsModalOpen = false;
          local.gemModal = {gemId: g.id, bucket, socketIdx: i};
          ctx.rerender();
        });
      } else {
        sockBtn.addEventListener('click', () => {
          local.gemBucketFilter = bucket;
          local.gemEffectFilter='all';
          ctx.rerender();
          doc.querySelector?.('[data-testid="gem-bag-section"]')?.scrollIntoView?.({block:'start'});
        });
      }
      sockGrid.append(sockBtn);
    }
    bCard.append(sockGrid);
    board.append(bCard);
  }
  stack.append(board);

  // --- 3. Compact Archero 2 4-Column Gem Inventory Bag ---
  const bagSec = h(doc, 'section', {className: 'gp-bag-section', 'data-testid': 'gem-bag-section'});

  const bucketTotals = {all: gemsBag.length, mark: 0, seal: 0, glyph: 0, quint: 0};
  for (const g of gemsBag) {
    const b = gemBucketOf(g);
    if (bucketTotals[b] != null) bucketTotals[b] += 1;
  }

  const catPills = h(doc, 'div', {className: 'gp-cat-pills', role: 'tablist', 'data-testid': 'gem-bucket-filters'});
  for (const id of ['all', ...GEM_BOARD_VISUAL_ORDER]) {
    const active = local.gemBucketFilter === id;
    const lbl = id === 'all' ? tr(api, lang, 'all') : loc(GEM_BUCKET_INFO[id].shortName, lang);
    const pBtn = btn(ctx, {
      testid: `btn-gem-bucket-filter-${id}`,
      className: `m-mini-btn gp-cat-pill${active ? ' is-active' : ''}`,
      role: 'tab',
      'aria-selected': active ? 'true' : 'false',
    }, [
      h(doc, 'span', {text:lbl}),
      h(doc, 'span', {className:'gp-cat-total'},[
        id !== 'all' ? gemBucketShapeSvg(doc, id, 13) : null,
        String(bucketTotals[id]||0),
      ]),
    ]);
    pBtn.addEventListener('click', () => {
      local.gemBucketFilter = id;
      local.gemEffectFilter='all';
      ctx.rerender();
    });
    catPills.append(pBtn);
  }
  bagSec.append(catPills);

  const rarLabelPrefix = tr(api, lang, 'gemFilterRarity');
  const rarSelect = h(doc, 'select', {
    className: 'm-mini-select',
    'data-testid': 'gem-rarity-filter',
    'aria-label': rarLabelPrefix,
  });
  rarSelect.append(h(doc, 'option', {
    value: 'all',
    selected: local.gemRarityFilter === 'all',
    text: `${rarLabelPrefix}: ${tr(api, lang, 'all')}`,
  }));
  for (const r of RARITIES) {
    rarSelect.append(h(doc, 'option', {
      value: r,
      selected: local.gemRarityFilter === r,
      text: `${rarLabelPrefix}: ${tr(api, lang, `rarity.${r}.name`)}`,
    }));
  }
  rarSelect.addEventListener('change', (e) => { local.gemRarityFilter = e.target.value; ctx.rerender(); });

  const synthBtn = btn(ctx, {
    testid: 'btn-auto-synth-gems',
    primary: true,
    className: 'm-mini-btn',
  }, [navIcon(doc, 'rune', 14), tr(api, lang, 'autoSynth')]);
  synthBtn.setAttribute('aria-haspopup','dialog');
  const notify=(...args)=>setFlash(ctx,...args);
  synthBtn.addEventListener('click',()=>openGemSynthesis(ctx,synthBtn,notify,local.gemBucketFilter));
  const recycle=recycleButton(ctx,notify,local.gemBucketFilter);
  const options=new Set(gemsBag.filter(g=>local.gemBucketFilter==='all'||gemBucketOf(g)===local.gemBucketFilter)
    .map(g=>g.affixId));
  if (!options.has(local.gemEffectFilter) && !['locked','pending','loose'].includes(local.gemEffectFilter)) {
    local.gemEffectFilter='all';
  }
  const legacy=new Set(Object.values(profile.gems.sockets||{}).flat().filter(Boolean));
  const worn=g=>gemPageMap.has(g.id)||legacy.has(g.id);
  const chooseFilter=h(doc,'select',{className:'m-mini-select','data-testid':'gem-effect-filter',
    'aria-label':lang==='zh'?'筛选宝石词条或状态':'Filter by effect or status'});
  const filters=[
    ['all',lang==='zh'?'全部词条':'All effects'],
    ['pending',lang==='zh'?'待确认洗练':'Pending washes'],
    ['locked',lang==='zh'?'已锁定':'Locked'],
    ['loose',lang==='zh'?'未用且未锁':'Free spares'],
    ...[...options].map(key=>[key,loc(GEM_AFFIXES[key].name,lang)]).sort((a,b)=>a[1].localeCompare(b[1],lang)),
  ];
  for (const [id,label] of filters) chooseFilter.append(h(doc,'option',{
    value:id,text:label,selected:id===local.gemEffectFilter,
  }));
  chooseFilter.addEventListener('change',e=>{local.gemEffectFilter=e.target.value;ctx.rerender();});
  const capacity=h(doc,'span',{className:'ff-capacity'+(gemsBag.length>=GEM_BAG_LIMIT?' is-full':''),
    'data-testid':'gem-capacity',text:(lang==='zh'?'背包 ':'Bag ')+gemsBag.length+'/'+GEM_BAG_LIMIT});
  bagSec.append(h(doc,'div',{className:'ff-bag-filters'},[rarSelect,chooseFilter]));
  bagSec.append(h(doc, 'div', {className:'m-filter-row gp-bag-toolbar'}, [
    capacity,
    h(doc, 'span', {className:'badge m-res-pill'}, [currencyIcon(doc,'washSolvent',14),formatNum(cur.washSolvent||0,lang)]),
    recycle,synthBtn,
  ]));
  const filter=local.gemEffectFilter;
  const match=g=>filter==='all'||(filter==='locked'?g.locked:filter==='pending'?g.pendingWash
    :filter==='loose'?!worn(g)&&!g.locked&&!g.pendingWash:g.affixId===filter);

  const filtered = gemsBag
    .filter((g) => g && match(g) && (local.gemBucketFilter === 'all' || gemBucketOf(g) === local.gemBucketFilter))
    .filter((g) => local.gemRarityFilter === 'all' || g.rarity === local.gemRarityFilter)
    .sort((a, b) => {
      const aInCur = (gemPageMap.get(a.id) || []).some((x) => x.pageIndex === activePageIdx) ? 1 : 0;
      const bInCur = (gemPageMap.get(b.id) || []).some((x) => x.pageIndex === activePageIdx) ? 1 : 0;
      if (bInCur !== aInCur) return bInCur - aInCur;
      return (RARITY_INDEX[b.rarity] - RARITY_INDEX[a.rarity]) || (b.locked ? 1 : 0) - (a.locked ? 1 : 0);
    });

  // Collapse identical unequipped (on ANY page), unlocked, non-washing gems into clean ×N stacks
  const stackedEntries = [];
  const stackLookup = new Map();
  const stackCountByGemId = new Map();
  for (const gem of filtered) {
    const placements = gemPageMap.get(gem.id) || [];
    const curPlacement = placements.find((x) => x.pageIndex === activePageIdx) || null;
    const anyEquipped = worn(gem);
    if (!anyEquipped && !gem.locked && !gem.pendingWash) {
      const b = gemBucketOf(gem);
      const sKey = `${b}|${gem.rarity}|${gem.affixId}`;
      const existingGroup = stackLookup.get(sKey);
      if (existingGroup) {
        existingGroup.count += 1;
        stackCountByGemId.set(existingGroup.gem.id, existingGroup.count);
        continue;
      }
      const entry = {gem, curPlacement: null, otherPages: [], count: 1};
      stackLookup.set(sKey, entry);
      stackCountByGemId.set(gem.id, 1);
      stackedEntries.push(entry);
    } else {
      const otherPages = placements.filter((x) => x.pageIndex !== activePageIdx).map((x) => x.pageIndex + 1);
      stackCountByGemId.set(gem.id, 1);
      stackedEntries.push({gem, curPlacement, otherPages, count: 1});
    }
  }

  if (!stackedEntries.length) {
    if (!gemsBag.length) bagSec.append(h(doc,'p',{className:'muted m-empty-note',text:tr(api,lang,'gemBagEmpty')}));
    else {
      const clear=btn(ctx,{className:'m-mini-btn',testid:'btn-reset-gem-filters',
        label:lang==='zh'?'没有匹配项 · 清除筛选':'No matches · Clear filters'});
      clear.addEventListener('click',()=>{
        local.gemBucketFilter=local.gemRarityFilter=local.gemEffectFilter='all';
        ctx.rerender();
      });
      bagSec.append(clear);
    }
  } else {
    const grid = h(doc, 'div', {className: 'm-grid m-tile-grid-4', 'data-testid': 'gem-bag-grid'});
    const page=pageRows(ctx,'gem',stackedEntries,[activePageIdx,local.gemBucketFilter,local.gemRarityFilter,filter].join('/'));
    appendPageControl(bagSec,page,'top');
    for (const {gem, curPlacement, otherPages, count} of page.rows) {
      const bucket = gemBucketOf(gem);
      const isEqHere = Boolean(curPlacement);
      const pendingWash = Boolean(gem.pendingWash && typeof gem.pendingWash === 'object');
      const parts = formatCompactSocketParts(gem, lang);

      const tileBtn = btn(ctx, {
        testid: `gem-item-${gem.id}`,
        className: `m-bag-tile m-gem-tile is-r-${gem.rarity}${isEqHere ? ' is-equipped' : ''}${pendingWash ? ' is-washing' : ''}`,
        title: formatGemEffect(gem.affixId, gem.value, lang),
      }, [
        isEqHere
          ? h(doc, 'span', {className: 'm-tile-tag is-eq', text: tr(api, lang, 'gemSocketedTag')})
          : pendingWash
            ? h(doc, 'span', {className: 'm-tile-tag is-wash', text: tr(api, lang, 'wash')})
            : otherPages.length > 0
              ? h(doc, 'span', {className: 'm-tile-tag is-other', text: tr(api, lang, 'gemSocketedOther', {n: otherPages[0]})})
              : null,
        count > 1
          ? h(doc, 'span', {className: 'm-tile-stack', 'data-testid': `gem-stack-${gem.id}`, text: `×${count}`})
          : gem.locked
            ? h(doc, 'span', {className: 'm-tile-lock', 'aria-hidden': 'true'}, [navIcon(doc, 'lock', 11)])
            : null,
        h(doc, 'span', {className: 'm-tile-art'}, [gemShapeIcon(doc, bucket, gem.rarity, 48)]),
        h(doc, 'span', {className: 'm-tile-label', text: parts.label}),
        h(doc, 'strong', {className: 'm-tile-val', text: parts.value}),
        h(doc, 'span', {className: `m-doll-rar-bar is-r-${gem.rarity}`, 'aria-hidden': 'true'}),
      ]);
      tileBtn.addEventListener('click', () => {
        local.gemStatsModalOpen = false;
        local.gemModal = {
          gemId: gem.id,
          bucket,
          socketIdx: curPlacement ? curPlacement.socketIdx : null,
        };
        ctx.rerender();
      });
      grid.append(tileBtn);
    }
    bagSec.append(grid);
    appendPageControl(bagSec,page,'bottom');
  }
  stack.append(bagSec);

  // --- 4. Tap-to-Open Archero 2 Gem Detail Modal (`[data-testid="gem-detail-modal"]`) ---
  const modalGem = local.gemModal?.gemId ? gemById.get(local.gemModal.gemId) : null;
  if (modalGem) {
    const bucket = gemBucketOf(modalGem);
    const bInfo = GEM_BUCKET_INFO[bucket];
    const placements = gemPageMap.get(modalGem.id) || [];
    const curPlacement = placements.find((x) => x.pageIndex === activePageIdx) || null;
    const otherPages = placements.filter((x) => x.pageIndex !== activePageIdx).map((x) => x.pageIndex + 1);
    const isEqHere = Boolean(curPlacement);
    const stackN = stackCountByGemId.get(modalGem.id) || 1;
    const canWash = (RARITY_INDEX[modalGem.rarity] ?? 0) >= RARITY_INDEX.epic;
    const washCost = getGemWashCost(modalGem.rarity);
    const pendingWash = modalGem.pendingWash && typeof modalGem.pendingWash === 'object' ? modalGem.pendingWash : null;

    const modalCard = h(doc, 'section', {
      className: `m-card m-detail-modal m-gem-detail-modal m-lobby-modal is-modal-open is-r-${modalGem.rarity}`,
      'data-testid': 'gem-detail-modal',
      role: 'dialog',
      'aria-modal': 'true',
    }, [
      h(doc, 'div', {className: 'm-modal-head'}, [
        h(doc, 'span', {className: 'm-eyebrow', text: tr(api, lang, 'gemDetailTitle')}),
        modalCloseBtn(ctx, closeGemModals, 'btn-close-modal-gem'),
      ]),
      h(doc, 'div', {className: 'm-detail-hero'}, [
        h(doc, 'div', {className: `m-detail-icon-box is-r-${modalGem.rarity}`}, [
          gemShapeIcon(doc, bucket, modalGem.rarity, 68),
        ]),
        h(doc, 'div', {className: 'm-item-info'}, [
          h(doc, 'h3', {className: 'm-gem-modal-title', text: formatGemEffect(modalGem.affixId, modalGem.value, lang)}),
          h(doc, 'div', {className: 'm-item-title-row'}, [
            h(doc, 'span', {className: `badge is-r-${modalGem.rarity}`, text: tr(api, lang, `rarity.${modalGem.rarity}.name`)}),
            h(doc, 'span', {className: 'badge gp-shape-tag'}, [
              gemBucketShapeSvg(doc, bucket, 12),
              h(doc, 'span', {text: loc(bInfo.name, lang)}),
            ]),
            stackN > 1 ? h(doc, 'span', {className: 'badge is-ok', text: `×${stackN}`}) : null,
            isEqHere ? h(doc, 'span', {className: 'badge is-ok', text: tr(api, lang, 'gemSocketedTag')}) : null,
            !isEqHere && otherPages.length > 0 ? h(doc, 'span', {className: 'badge', text: tr(api, lang, 'gemSocketedOther', {n: otherPages[0]})}) : null,
          ]),
          h(doc, 'p', {className: 'm-item-desc m-detail-desc', text: formatGemDesc(modalGem, lang)}),
        ]),
      ]),
    ]);

    const actions = h(doc, 'div', {className:'m-detail-actions'});
    if (pendingWash) {
      modalCard.append(paidWash(ctx,modalGem,(...args)=>setFlash(ctx,...args)));
    } else {
      if (isEqHere) {
        const uneqBtn = btn(ctx, {
          testid: `btn-unequip-gem-${modalGem.id}`,
          className: 'm-mini-btn is-active m-detail-main-btn',
          label: tr(api, lang, 'unequip'),
        });
        uneqBtn.addEventListener('click', () => {
          const res = act(ctx, 'unequipGem', {bucket, socketIdx: curPlacement.socketIdx, pageIndex: activePageIdx});
          if (res?.ok) {
            local.gemModal = null;
            ctx.rerender();
          }
        });
        actions.append(uneqBtn);
      } else {
        const eqBtn = btn(ctx, {
          testid: `btn-equip-gem-${modalGem.id}`,
          className: 'm-mini-btn btn-emerald m-detail-main-btn',
          label: tr(api, lang, 'gemSocketBtn'),
        });
        eqBtn.addEventListener('click', () => {
          const target = findSmartGemPageSocket(profile, modalGem);
          if (target.socketIdx < 0) {
            setFlash(ctx, 'warn', 'gemBucketFull', {cap: bInfo.cap, bucket: loc(bInfo.name, lang)});
            return;
          }
          socketLootGem(ctx,eqBtn,modalGem,target,()=>{local.gemModal=null;});
        });
        actions.append(eqBtn);
      }

      const lockBtn = btn(ctx, {
        testid: `btn-lock-gem-${modalGem.id}`,
        className: `m-mini-btn${modalGem.locked ? ' is-active' : ''}`,
      }, [navIcon(doc, modalGem.locked ? 'lock' : 'unlock', 14), tr(api, lang, modalGem.locked ? 'unlock' : 'lock')]);
      lockBtn.addEventListener('click', () => act(ctx, 'toggleGemLock', {gemId: modalGem.id}));
      actions.append(lockBtn);

      if (canWash) {
        const wBtn = btn(ctx, {
          testid: `btn-wash-gem-${modalGem.id}`,
          className: 'm-mini-btn',
          disabled: modalGem.locked || gemKeepIds(profile).includes(modalGem.id),
          'aria-haspopup':'dialog',
        }, [currencyIcon(doc,'washSolvent',14),
          (lang==='zh'?'随机洗练':'Reroll')+' ('+washCost+')']);
        wBtn.addEventListener('click',()=>randomWash(ctx,modalGem,wBtn,(...args)=>setFlash(ctx,...args)));
        actions.append(wBtn);
      }
    }
    if(!pendingWash)modalCard.append(actions);
    if (canWash && !pendingWash) {
      const refit = targetWashButton(ctx, modalGem, result => {
        if (result?.ok) {
          ctx.rerender();
          setFlash(ctx,'ok','targetWashDone',{name:formatGemEffect(result.affixId,result.value,lang)});
        } else setFlash(ctx,'warn',result?.reason || 'staleWash');
      });
      if (refit) modalCard.append(refit);
    }
    if(!pendingWash)modalCard.append(gemGuideButton(ctx,sourceActions(ctx),'detail',modalGem));
    stack.append(modalCard);
  }

  // --- 5. Tap-to-Open Gem Active Page Stat Totals & Shape/Rarity Legend Modal ---
  const statEntries = Object.values(pageStats.totals || {});
  const statsModal = h(doc, 'section', {
    className: `m-card gp-stats-modal m-lobby-modal${local.gemStatsModalOpen ? ' is-modal-open' : ''}`,
    'data-testid': 'gem-stats-modal',
    role: 'dialog',
    'aria-modal': 'true',
  }, [
    h(doc, 'div', {className: 'm-modal-head'}, [
      h(doc, 'span', {className: 'm-eyebrow', text: tr(api, lang, 'gemStatsTitle')}),
      modalCloseBtn(ctx, closeGemModals, 'btn-close-modal-gem-stats'),
    ]),
    cappedStats.length?h(doc,'p',{className:'ff-fit-hint',text:lang==='zh'
      ?'箭头显示原始合计 → 实际增益。超过上限或不能叠加的部分不会生效。'
      :'Arrows show total → effective gain. Excess and non-stacking effects are excluded.'}):null,
    h(doc, 'div', {className: 'gp-stats-rail', 'data-testid': 'gem-page-stats'}, [
      statEntries.length > 0
        ? h(doc, 'div', {className: 'gp-stats-list'}, statEntries.map((entry) => {
            const b = getGemBucketForAffix(entry.affixId);
            const {label, value} = formatGemStatTotalPill(entry, lang);
            const raw=entry.capped?formatGemStatTotalPill({...entry,value:entry.rawValue},lang).value:'';
            return h(doc, 'span', {className:'gp-stat-pill'+(entry.capped?' is-capped':'')}, [
              gemBucketShapeSvg(doc, b, 13),
              h(doc, 'span', {className: 'gp-stat-name', text: label}),
              h(doc, 'strong', {className: 'gp-stat-num', text:entry.capped?raw+' → '+value:value}),
            ]);
          }))
        : h(doc, 'p', {className: 'gp-stats-empty', text: tr(api, lang, 'gemStatsEmpty')}),
    ]),
    h(doc, 'div', {className: 'gp-legend-bar', 'data-testid': 'gem-visual-legend'}, [
      h(doc, 'div', {className: 'gp-legend-row'}, [
        h(doc, 'span', {className: 'gp-legend-k', text: tr(api, lang, 'gemLegendShape')}),
        h(doc, 'div', {className: 'gp-legend-items'}, GEM_BOARD_VISUAL_ORDER.map((b) => (
          h(doc, 'span', {className: 'gp-legend-shape-chip'}, [
            gemBucketShapeSvg(doc, b, 13),
            h(doc, 'span', {text: `${loc(GEM_BUCKET_INFO[b].shortName, lang)} (${GEM_BUCKET_INFO[b].cap})`}),
          ])
        ))),
      ]),
      h(doc, 'div', {className: 'gp-legend-row'}, [
        h(doc, 'span', {className: 'gp-legend-k', text: tr(api, lang, 'gemLegendRarity')}),
        h(doc, 'div', {className: 'gp-legend-items'}, RARITIES.map((r) => (
          h(doc, 'span', {className: `gp-legend-rar-chip is-r-${r}`}, [
            h(doc, 'i', {className: `gp-rar-dot is-r-${r}`, 'aria-hidden': 'true'}),
            h(doc, 'span', {text: tr(api, lang, `rarity.${r}.name`)}),
          ])
        ))),
      ]),
    ]),
  ]);
  stack.append(statsModal);

  if (modalGem || local.gemStatsModalOpen) {
    const backdrop = h(doc, 'div', {
      className: 'm-modal-backdrop is-modal-open',
      'data-testid': 'gems-modal-backdrop',
      'aria-hidden': 'true',
    });
    backdrop.addEventListener('click', closeGemModals);
    stack.append(backdrop);
  }

  root.append(stack);
}

function renderArmoryGearBag(ctx, host, gearById) {
  const {doc, api, lang, profile} = ctx;
  const bag = Array.isArray(profile.gear?.bag) ? profile.gear.bag : [];
  const equippedMap = profile.gear?.equipped || {};
  const cur = profile.currencies || {};

  const bar = h(doc, 'div', {className: 'm-filter-row'});
  const fBtn = btn(ctx, {
    testid: 'btn-gear-filter',
    className: `m-mini-btn${local.gearSlotFilter === 'selected' ? ' is-active' : ''}`,
    label: local.gearSlotFilter === 'selected' ? tr(api, lang, local.selectedGearSlot) : tr(api, lang, 'all'),
  });
  fBtn.addEventListener('click', () => {
    local.gearSlotFilter = local.gearSlotFilter === 'selected' ? 'all' : 'selected';
    ctx.rerender();
  });

  const salvageAllBtn = btn(ctx, {
    testid: 'btn-salvage-lower',
    className: 'm-mini-btn btn-danger',
  }, [navIcon(doc, 'trash', 14), tr(api, lang, 'salvageLower')]);
  salvageAllBtn.setAttribute('aria-haspopup','dialog');
  salvageAllBtn.addEventListener('click', () => reviewSpares(ctx,salvageAllBtn,(...args)=>setFlash(ctx,...args)));
  bar.append(
    fBtn,
    h(doc, 'span', {className: 'badge m-res-pill'}, [currencyIcon(doc, 'forgingStones', 14), formatNum(cur.forgingStones || 0, lang)]),
    salvageAllBtn
  );
  if (bag.length>24) bar.append(h(doc,'span',{className:'ff-capacity'+(bag.length>=GEAR_BAG_LIMIT?' is-full':''),
    'data-testid':'gear-capacity',text:bag.length+'/'+GEAR_BAG_LIMIT}));
  host.append(bar);
  const exchange=exchangeButton(ctx,(...args)=>setFlash(ctx,...args));
  if(exchange)host.append(exchange);

  const scores=new Map(bag.filter(Boolean).map(g=>[g.id,getGearItemScore(g,profile.doctrines?.active)]));
  const isUpgradeItem = (item) => {
    if (equippedMap[item.slot] === item.id) return false;
    const eqCur = equippedMap[item.slot] ? gearById.get(equippedMap[item.slot]) : null;
    return !eqCur || scores.get(item.id)>scores.get(eqCur.id);
  };

  const items = bag
    .filter((g) => g && (local.gearSlotFilter === 'all' || g.slot === local.selectedGearSlot))
    .sort((a, b) => {
      const ua = isUpgradeItem(a) ? 1 : 0;
      const ub = isUpgradeItem(b) ? 1 : 0;
      if (ub !== ua) return ub - ua;
      const ea = equippedMap[a.slot] === a.id ? 1 : 0;
      const eb = equippedMap[b.slot] === b.id ? 1 : 0;
      if (eb !== ea) return eb - ea;
      return scores.get(b.id)-scores.get(a.id);
    });

  if (!items.length) {
    host.append(h(doc, 'p', {className: 'muted m-empty-note', text: tr(api, lang, 'gearBagEmpty')}));
    return;
  }

  // Archero 2 Compact 4-Column Square Part Tile Grid (tap any tile -> Part Detail Modal!)
  const grid = h(doc, 'div', {className: 'm-grid m-tile-grid-4', 'data-testid': 'gear-bag-grid'});
  const savedIds=new Set(Object.values(profile.doctrines?.routes||{}).flatMap(r=>Object.values(r.gear||{})));
  const page=pageRows(ctx,'gear',items,local.gearSlotFilter==='all'?'all':local.selectedGearSlot);
  appendPageControl(host,page,'top');
  for (const item of page.rows) {
    const isEq = equippedMap[item.slot] === item.id;
    const isUpgrade = isUpgradeItem(item);
    const sLv = isEq ? (profile.gear?.slotLevels?.[item.slot] || 0) : 0;

    const tile = btn(ctx, {
      testid: `gear-item-${item.id}`,
      className: `m-bag-tile m-part-tile is-r-${item.rarity}${isEq ? ' is-equipped' : ''}${isUpgrade ? ' is-upgrade-glow' : ''}`,
      title: `${tr(api, lang, item.slot)} (${tr(api, lang, `rarity.${item.rarity}.gearName`)})`,
    }, [
      isEq
        ? h(doc, 'span', {className: 'm-tile-tag is-eq', text: tr(api, lang, 'equipped')})
        : isUpgrade
          ? h(doc, 'span', {className: 'm-tile-tag is-upg', text: '▲'})
          : null,
      item.locked || savedIds.has(item.id)
        ? h(doc, 'span', {className: 'm-tile-lock', 'aria-hidden': 'true'}, [navIcon(doc, 'lock', 11)])
        : isEq && sLv > 0
          ? h(doc, 'span', {className: 'm-tile-stack is-lv', text: `+${sLv}`})
          : null,
      h(doc, 'span', {className: 'm-tile-art'}, [catalogIcon(doc, item.slot, 58)]),
      setMark(ctx,item,true),
      h(doc, 'span', {className: 'm-tile-name', text: tr(api, lang, item.slot)}),
      h(doc, 'span', {className: `m-doll-rar-bar is-r-${item.rarity}`, 'aria-hidden': 'true'}),
    ]);
    tile.addEventListener('click', () => {
      local.selectedGearSlot = item.slot;
      local.partSpecsModalOpen = false;
      local.partModal = isEq ? {mode: 'slot', slot: item.slot} : {mode: 'item', itemId: item.id};
      ctx.rerender();
    });
    grid.append(tile);
  }
  host.append(grid);
  appendPageControl(host,page,'bottom');
}

// The item on the receipt may have been dismantled or changed in a
// different view. Look it up before quoting or applying any replacement.
function socketLootGem(ctx,button,gem,target,after) {
  const {lang,api,profile}=ctx;
  socketWithReview(ctx,button,gem,target,remember=>{
    if(!remember){setFlash(ctx,'warn','staleGems');return;}
    const {res,deltaPower}=actWithPowerDelta(ctx,'equipGem',{
      bucket:target.bucket,socketIdx:target.socketIdx,gemId:gem.id,pageIndex:profile.gems.activePageIndex,
    });
    if(!res?.ok)return;
    remember();
    after?.();
    ctx.rerender();
    setFlash(ctx,'ok',tr(api,lang,'equippedTag')+' · '+formatGemEffect(gem.affixId,gem.value,lang),undefined,{powerDelta:deltaPower});
  });
}

function equipLootPart(ctx,button,item) {
  const {lang,api,profile}=ctx;
  if(!item||api.getProfile()!==profile||!profile.gear.bag.includes(item)){
    setFlash(ctx,'warn','staleGear');return;
  }
  equipWithSetReview(ctx,button,item,remember=>{
    const {res,deltaPower}=actWithPowerDelta(ctx,'equipGear',{itemId:item.id});
    if(!res?.ok)return;
    remember();
    local.selectedGearSlot=item.slot;
    ctx.rerender();
    setFlash(ctx,'ok',tr(api,lang,'equippedTag')+' · '+tr(api,lang,item.slot),undefined,{powerDelta:deltaPower});
  },true);
}

function renderSupplyCrates(ctx, host, badges = null) {
  const {doc, api, lang, profile} = ctx;
  const cur = profile.currencies || {};
  const pity = profile.cratePity || {ordinary: 0, radiant: 0, radiantMythic: 0};

  const zh=lang==='zh';
  if(local.lastCratePull && local.lastCratePull.owner!==profile) {
    local.lastCratePull=null;
    local.animatedCratePull=null;
  }
  const purchase={
    stale() {ctx.rerender();setFlash(ctx,'warn','staleCrate');},
    manage(kind) {
      if(kind==='gems') { sourceActions(ctx).bag();return; }
      local.armorySubTab='gear';
      local.gearSlotFilter='all';
      ctx.rerender();
      doc.querySelector?.('[data-testid="armory-tabs"]')?.scrollIntoView?.({block:'start'});
    },
    buy(q,confirmed) {
      const result=act(ctx,'openSupplyCrate',{tier:q.tier,count:q.count,expected:q,confirmed});
      if(!result?.ok){ctx.rerender();return;}
      local.lastCratePull={...result,owner:profile,
        gems:result.gems.map(g=>({...g})),gear:result.gear.map(g=>({...g}))};
      local.justClaimedStarter=false;
      ctx.rerender();
      const section=doc.querySelector?.('[data-testid="crate-pull-results"]');
      section?.scrollIntoView?.({block:'start',behavior:'instant'});
      section?.querySelector?.('[data-testid="btn-close-crate-pull"]')?.focus?.({preventScroll:true});
    },
  };
  if (local.lastCratePull) {
    const pull = local.lastCratePull;
    const isNewCratePull = local.animatedCratePull !== pull;
    local.animatedCratePull = pull;
    const pullGems = Array.isArray(pull.gems) ? pull.gems : [];
    const pullGear = Array.isArray(pull.gear) ? pull.gear : [];
    let bestRank = -1;
    let bestRarity = 'rare';
    for (const item of [...pullGems, ...pullGear]) {
      const rIdx = RARITY_INDEX[item?.rarity] ?? 0;
      if (rIdx > bestRank) {
        bestRank = rIdx;
        bestRarity = item.rarity;
      }
    }
    const pullTier = pull.tier === 'radiant' ? 'radiant' : 'ordinary';
    const pullSpec = SUPPLY_CRATES[pullTier] || SUPPLY_CRATES.ordinary;
    const pityCur = pullTier === 'radiant' ? (pity.radiant || 0) : (pity.ordinary || 0);
    const pityMax = pullTier === 'radiant' ? pullSpec.pityLegendaryAt : pullSpec.pityEpicAt;
    const pityLeft = Math.max(1, pityMax - pityCur);
    const pityRarityName = tr(api, lang, pullTier === 'radiant' ? 'rarity.legendary.name' : 'rarity.epic.name');

    const closeBtn = btn(ctx, {className: 'm-mini-btn', label: '✕', testid: 'btn-close-crate-pull','aria-label':zh?'关闭开箱结果':'Close crate receipt'});
    closeBtn.addEventListener('click', () => {
      local.lastCratePull = null;
      local.animatedCratePull = null;
      ctx.rerender();
      const opener=doc.querySelector?.('[data-testid="btn-open-crate-'+pullTier+'-'+pull.count+'"]');
      opener?.scrollIntoView?.({block:'nearest'});
      opener?.focus?.({preventScroll:true});
    });

    let idx = 0;
    const stageChildren = [
      h(doc, 'div', {className: 'm-crate-beam', 'aria-hidden': 'true'}),
      h(doc, 'div', {className: 'm-crate-stage-head'}, [
        h(doc, 'div', {}, [
          h(doc, 'span', {className: 'm-eyebrow', text: `${tr(api, lang, 'crateResultTitle')} ×${pull.count}`}),
          h(doc, 'h3', {className: 'm-crate-burst-title', text: tr(api, lang, 'crateOpenBurst')}),
          h(doc, 'span', {className: 'm-crate-pity-rem', text: tr(api, lang, 'pityRemaining', {n: pityLeft, rarity: pityRarityName})}),
        ]),
        closeBtn,
      ]),
    ];

    stageChildren.push(crateReceipt(ctx,pull));
    const itemNodes=[];
    const processed=[];
    const gemsById=new Map(profile.gems.bag.map(g=>[g.id,g]));
    const partsById=new Map(profile.gear.bag.map(g=>[g.id,g]));
    const gone=()=>h(doc,'span',{className:'ff-crate-label',text:zh?'已不在背包':'No longer in bag'});
    for (const g of pullGems) {
      const bucket = gemBucketOf(g);
      const bInfo = GEM_BUCKET_INFO[bucket];
      const actual=gemsById.get(g.id);
      const isEq=!!findGemSocket(profile,g.id);
      let eqBtn;
      if(g.autoConverted)eqBtn=convertedChip(ctx,g);
      else if(!actual)eqBtn=gone();
      else if(actual.affixId!==g.affixId||actual.rarity!==g.rarity||actual.value!==g.value)
        eqBtn=h(doc,'span',{className:'ff-crate-label',text:zh?'词条已改':'Affix changed'});
      else {
        const target=findSmartGemPageSocket(profile,actual);
        const full=target.socketIdx<0;
        const occupied=!full&&!!getActiveGemPage(profile)?.sockets?.[target.bucket]?.[target.socketIdx];
        const review=occupied||actual.value<0;
        eqBtn=btn(ctx,{
          testid:'btn-crate-equip-gem-'+g.id,
          className:'m-mini-btn m-crate-equip-btn'+(isEq?' is-equipped':' btn-emerald'),
          disabled:isEq,'aria-haspopup':!isEq&&(review||full)?'dialog':null,
          label:isEq?tr(api,lang,'equippedTag'):full?(zh?'查看':'Inspect'):review?(zh?'比较':'Review'):tr(api,lang,'equipNow'),
        });
        if(!isEq)eqBtn.addEventListener('click',()=>{
          if(full){inspectSupply(ctx,'gems',actual);return;}
          socketLootGem(ctx,eqBtn,actual,target);
        });
      }
      const row=g.autoConverted?processed:itemNodes;
      row.push(h(doc, 'div', {
        className: `m-drop-chip m-crate-item is-r-${g.rarity}`,
        style: `--pop-delay:${(idx++) * 32}ms`,
      }, [
        gemShapeIcon(doc, bucket, g.rarity, 38),
        h(doc, 'div', {className: 'm-drop-copy'}, [
          h(doc, 'span', {className: 'm-drop-slot', text: `${bInfo.glyph} ${loc(bInfo.shortName, lang)} · ${tr(api, lang, `rarity.${g.rarity}.name`)}`}),
          h(doc, 'strong', {className: 'm-drop-eff', text: formatGemEffect(g.affixId, g.value, lang)}),
        ]),
        eqBtn,
      ]));
    }

    for (const eq of pullGear) {
      const current=profile.gear?.equipped?.[eq.slot];
      const actual=partsById.get(eq.id);
      const isEq=current===eq.id;
      let eqBtn;
      if(eq.autoSalvaged)eqBtn=convertedChip(ctx,eq);
      else if(!actual)eqBtn=gone();
      else if(actual.rarity!==eq.rarity||actual.slot!==eq.slot)
        eqBtn=h(doc,'span',{className:'ff-crate-label',text:zh?'已锻造':'Reforged'});
      else {
        eqBtn=btn(ctx,{
          testid:'btn-crate-equip-gear-'+eq.id,
          className:'m-mini-btn m-crate-equip-btn'+(isEq?' is-equipped':' btn-emerald'),
          disabled:isEq,'aria-haspopup':!isEq&&current?'dialog':null,
          label:isEq?tr(api,lang,'equippedTag'):current?(zh?'比较':'Review'):tr(api,lang,'equipNow'),
        });
        if(!isEq)eqBtn.addEventListener('click',()=>equipLootPart(ctx,eqBtn,actual));
      }
      const row=eq.autoSalvaged?processed:itemNodes;
      row.push(h(doc, 'div', {
        className: `m-drop-chip m-crate-item is-r-${eq.rarity}`,
        style: `--pop-delay:${(idx++) * 32}ms`,
      }, [
        catalogIcon(doc, eq.slot, 40),
        h(doc, 'div', {className: 'm-drop-copy'}, [
          h(doc, 'span', {className: 'm-drop-slot', text: tr(api, lang, `rarity.${eq.rarity}.gearName`)}),
          h(doc, 'strong', {className: 'm-drop-eff', text: tr(api, lang, eq.slot)}),
        ]),
        eqBtn,
      ]));
    }

    if(itemNodes.length)stageChildren.push(h(doc, 'div', {className: 'm-drop-grid m-crate-items'}, itemNodes));
    if(processed.length)stageChildren.push(h(doc,'details',{className:'ff-crate-processed',open:!itemNodes.length},[
      h(doc,'summary',{'data-testid':'crate-processed',text:(zh?'折币与分解明细':'Conversion details')+' · '+processed.length}),
      h(doc,'div',{className:'m-crate-items'},processed),
    ]));
    const showcase = h(doc, 'section', {
      className: `m-card m-crate-showcase m-crate-stage is-r-${bestRarity}${isNewCratePull ? ' is-crate-enter' : ''}`,
      'data-testid': 'crate-pull-results',
    }, stageChildren);
    host.append(showcase);
  }

  for (const tier of ['ordinary', 'radiant']) {
    const spec = SUPPLY_CRATES[tier];
    const pityCur = tier === 'ordinary' ? (pity.ordinary || 0) : (pity.radiant || 0);
    const pityMax = tier === 'ordinary' ? spec.pityEpicAt : spec.pityLegendaryAt;
    const pityRatio = Math.min(1, Math.max(0, pityCur / Math.max(1, pityMax)));
    const pityTxt = tier === 'ordinary'
      ? `${tr(api, lang, 'pityProgress', {cur: pityCur, max: pityMax})} (${tr(api, lang, 'rarity.epic.name')})`
      : `${tr(api, lang, 'pityProgress', {cur: pityCur, max: pityMax})} (${tr(api, lang, 'rarity.legendary.name')}) · ${pity.radiantMythic || 0}/${spec.pityMythicAt} (${tr(api, lang, 'rarity.mythic.name')})`;

    const unlimitedDia = profile.unlimitedDiamonds === true;
    const can1 = unlimitedDia || (cur.keys || 0) >= spec.costKeys || (cur.diamonds || 0) >= spec.costDiamonds;
    const can10 = unlimitedDia || (cur.keys || 0) >= spec.costKeys * 10 || (cur.diamonds || 0) >= spec.costDiamonds * 10;
    const tierKeyPulls = tier === 'ordinary'
      ? (badges?.crateKeyPulls ?? Math.floor((cur.keys || 0) / spec.costKeys))
      : (badges?.crateRadiantKeyPulls ?? Math.floor((cur.keys || 0) / spec.costKeys));

    const card = h(doc, 'section', {
      className: `m-card m-crate-card is-${tier}`,
      'data-testid': `crate-card-${tier}`,
    }, [
      h(doc, 'div', {className: 'm-item-head'}, [
        catalogIcon(doc, `crate_${tier}`, 46),
        h(doc, 'div', {className: 'm-item-info'}, [
          h(doc, 'div', {className: 'm-item-title-row'}, [
            h(doc, 'h3', {text: loc(spec.name, lang)}),
            !unlimitedDia && tierKeyPulls > 0
              ? h(doc, 'span', {className: 'badge is-ok', text: tr(api, lang, 'freeKeyPulls', {n: tierKeyPulls})})
              : null,
          ]),
          h(doc, 'p', {className: 'm-item-desc', text: loc(spec.desc, lang)}),
          h(doc, 'div', {className: 'm-pity-wrap'}, [
            h(doc, 'div', {className: 'meter-track is-pity'}, [
              h(doc, 'div', {className: `meter-fill ${tier === 'radiant' ? 'is-gold' : 'is-xp'}`, style: `transform:scaleX(${pityRatio.toFixed(4)})`}),
            ]),
            h(doc, 'span', {className: 'm-pity-lbl', text: pityTxt}),
          ]),
        ]),
      ]),
    ]);

    const row = h(doc, 'div', {className: 'm-row-2'});
    const b1UseKey = !unlimitedDia && (cur.keys || 0) >= spec.costKeys;
    const b1 = btn(ctx, {
      testid: `btn-open-crate-${tier}-1`,
      className: `m-2row-btn${can1 ? ' btn-emerald' : ''}${b1UseKey && tierKeyPulls > 0 ? ' has-action-badge' : ''}`,
      disabled: !can1,
    }, [
      b1UseKey && tierKeyPulls > 0
        ? h(doc, 'span', {
            className: 'm-key-pull-badge',
            'data-testid': `crate-key-badge-${tier}-1`,
          }, [currencyIcon(doc, 'keys', 10), h(doc, 'span', {text: `×${tierKeyPulls > 99 ? '99+' : tierKeyPulls}`})])
        : null,
      h(doc, 'span', {className: 'm-btn-main', text: tr(api, lang, 'open1x')}),
      h(doc, 'span', {className: 'm-btn-cost'}, [
        costBadge(doc, b1UseKey ? 'keys' : 'diamonds', unlimitedDia ? '∞' : (b1UseKey ? spec.costKeys : spec.costDiamonds)),
      ]),
    ]);
    if(can1)bindCrate(ctx,b1,previewSupplyCrate(profile,tier,1),purchase);
    const b10UseKey = !unlimitedDia && (cur.keys || 0) >= spec.costKeys * 10;
    const tenPulls = Math.floor(tierKeyPulls / 10);
    const b10 = btn(ctx, {
      testid: `btn-open-crate-${tier}-10`,
      primary: can10,
      className: `m-2row-btn${b10UseKey && tenPulls > 0 ? ' has-action-badge' : ''}`,
      disabled: !can10,
    }, [
      b10UseKey && tenPulls > 0
        ? h(doc, 'span', {
            className: 'm-key-pull-badge',
            'data-testid': `crate-key-badge-${tier}-10`,
          }, [currencyIcon(doc, 'keys', 10), h(doc, 'span', {text: `×${tenPulls > 99 ? '99+' : tenPulls}`})])
        : null,
      h(doc, 'span', {className: 'm-btn-main', text: tr(api, lang, 'open10x')}),
      h(doc, 'span', {className: 'm-btn-cost'}, [
        costBadge(doc, b10UseKey ? 'keys' : 'diamonds', unlimitedDia ? '∞' : (b10UseKey ? spec.costKeys * 10 : spec.costDiamonds * 10)),
      ]),
    ]);
    if(can10)bindCrate(ctx,b10,previewSupplyCrate(profile,tier,10),purchase);
    row.append(b1, b10);
    card.append(row);
    host.append(card);
  }
}

// =========================================================================
// 3. SKILLS TAB — GUN RESEARCH (LV.1–30) & 13 ACTIVE SKILLS (LV.1–31)
// =========================================================================
function renderSkills(ctx, root) {
  const {doc, api, lang, profile} = ctx;
  const cur = profile.currencies || {};
  const cmdLv = profile.commander?.level || 1;
  const skillLevels = profile.skills || {};
  const sortedSkillIds = [...SKILL_IDS].sort((a, b) => {
    const ra = a === 'gun' ? 0 : (ACTIVE_SKILL_UNLOCK_LEVELS[a] || 1);
    const rb = b === 'gun' ? 0 : (ACTIVE_SKILL_UNLOCK_LEVELS[b] || 1);
    return ra - rb || SKILL_IDS.indexOf(a) - SKILL_IDS.indexOf(b);
  });

  let totalUpgrades = 0;
  let unlockedCount = 0;
  for (const sid of sortedSkillIds) {
    totalUpgrades += Math.max(0, (skillLevels[sid] || 1) - 1);
    const req = sid === 'gun' ? 1 : (ACTIVE_SKILL_UNLOCK_LEVELS[sid] || 1);
    if (cmdLv >= req) unlockedCount += 1;
  }

  const stack = h(doc, 'div', {className: 'm-stack', 'data-testid': 'meta-skills'});

  // Compact Skills Header + Resource Strip + Filter Rail
  stack.append(h(doc, 'section', {className: 'm-card m-skills-banner'}, [
    h(doc, 'div', {className: 'm-item-title-row'}, [
      h(doc, 'div', {className: 'm-skills-title-grp'}, [
        h(doc, 'h2', {text: tr(api, lang, 'skillsTitle')}),
        h(doc, 'span', {className: 'badge', text: `${unlockedCount}/${SKILL_IDS.length}`}),
      ]),
      h(doc, 'span', {className: 'badge badge-legend m-crit-pill', 'data-testid': 'skills-crit-bonus', text: tr(api, lang, 'globalCritBonus', {pct: totalUpgrades * 2})}),
    ]),
    h(doc, 'div', {className: 'm-skills-meta-row'}, [
      h(doc, 'span', {className: 'm-skills-hint', text: tr(api, lang, 'skillsHint')}),
      h(doc, 'div', {className: 'm-cur-strip m-cur-strip-2'}, [
        h(doc, 'span', {className: 'm-cur-chip is-coins'}, [currencyIcon(doc, 'coins', 13), h(doc, 'strong', {text: formatNum(cur.coins || 0, lang)})]),
        h(doc, 'span', {className: 'm-cur-chip is-manuals'}, [currencyIcon(doc, 'manuals', 13), h(doc, 'strong', {text: formatNum(cur.manuals || 0, lang)})]),
      ]),
    ]),
  ]));

  stack.append(bookButton(ctx, 'skills'));
  let readyCount = 0;
  for (const sid of sortedSkillIds) {
    const reqC = sid === 'gun' ? 1 : (ACTIVE_SKILL_UNLOCK_LEVELS[sid] || 1);
    const lvC = Math.max(1, Number(skillLevels[sid]) || 1);
    const maxC = getSkillMaxMetaLevel(sid);
    if (cmdLv >= reqC && lvC < maxC) {
      const c = getSkillUpgradeCost(sid, lvC);
      if ((cur.coins || 0) >= c.coins && (cur.manuals || 0) >= c.manuals) readyCount += 1;
    }
  }
  const activeSkFilter = local.skillFilter || 'all';
  const skFilterBar = h(doc, 'div', {className: 'm-sk-filter-bar', 'data-testid': 'skills-filter-bar', role: 'tablist'}, [
    ['all', `${v11t(lang, 'skillsFilterAll')} (${SKILL_IDS.length})`],
    ['ready', `${v11t(lang, 'skillsFilterReady')} (${readyCount})`],
    ['unlocked', `${v11t(lang, 'skillsFilterUnlocked')} (${unlockedCount})`],
  ].map(([fid, labelText]) => {
    const fBtn = btn(ctx, {
      testid: `btn-skills-filter-${fid}`,
      className: `m-sk-filter-btn${activeSkFilter === fid ? ' is-active' : ''}`,
      role: 'tab',
      'aria-selected': activeSkFilter === fid ? 'true' : 'false',
      label: labelText,
    });
    fBtn.addEventListener('click', () => {
      local.skillFilter = fid;
      ctx.rerender();
    });
    return fBtn;
  }));
  stack.append(skFilterBar);

  const list = h(doc, 'div', {className: 'm-skills-grid-2', 'data-testid': 'skills-list'});
  let renderedSkills = 0;
  for (const sid of sortedSkillIds) {
    const sk = SKILLS[sid];
    const reqCmd = sid === 'gun' ? 1 : (ACTIVE_SKILL_UNLOCK_LEVELS[sid] || 1);
    const unlocked = cmdLv >= reqCmd;
    const lv = Math.max(1, Number(skillLevels[sid]) || 1);
    const maxLv = getSkillMaxMetaLevel(sid);
    const maxed = lv >= maxLv;
    const cost = maxed ? null : getSkillUpgradeCost(sid, lv);
    const canUp = unlocked && !maxed && (cur.coins || 0) >= cost.coins && (cur.manuals || 0) >= cost.manuals;
    const mult = getSkillMetaMultiplier(sid, lv);
    const nextMs = sk.milestones.find((m) => m.level > lv) || null;
    if (activeSkFilter === 'ready' && !canUp) continue;
    if (activeSkFilter === 'unlocked' && !unlocked) continue;
    renderedSkills += 1;
    const prevMsLv = sk.milestones.reduce((acc, m) => (m.level <= lv ? m.level : acc), 1);
    const msProg = nextMs
      ? Math.max(0.04, Math.min(1, (lv - prevMsLv) / Math.max(1, nextMs.level - prevMsLv)))
      : 1;
    const isExpanded = local.expandedSkill === sid;

    const toggleExpand = () => {
      local.expandedSkill = isExpanded ? null : sid;
      ctx.rerender();
    };

    const headTap = h(doc, 'div', {className: 'm-skill-card-tap', title: tr(api, lang, 'tapForDetails'),
      role: 'button', tabindex: '0', 'aria-expanded': String(isExpanded), 'data-testid':'skill-details-'+sid}, [
      h(doc, 'div', {className: 'm-skill-head-compact'}, [
        h(doc, 'div', {className: 'm-skill-icon-wrap'}, [
          catalogIcon(doc, sid, 36),
          h(doc, 'span', {className: 'm-skill-lv-badge', text: `Lv.${lv}`}),
        ]),
        h(doc, 'div', {className: 'm-skill-head-copy'}, [
          h(doc, 'h3', {className: 'm-skill-card-name', text: loc(sk.name, lang)}),
          h(doc, 'div', {className: 'm-skill-micro-row'}, [
            h(doc, 'span', {className: `intel-tag is-el-${sk.damageType}`, text: tr(api, lang, isExpanded ? `elem.${sk.damageType}` : `elemShort.${sk.damageType}`)}),
            isExpanded
              ? h(doc, 'span', {className: `intel-tag ${sk.hitsAir ? 'is-air' : 'is-ground'}`, text: sk.hitsAir ? tr(api, lang, 'hitsAir') : tr(api, lang, 'groundOnly')})
              : null,
            h(doc, 'span', {className: 'm-skill-mult', text: `×${mult.toFixed(2)}`}),
          ]),
        ]),
      ]),
      h(doc, 'p', {className: `m-item-desc${isExpanded ? '' : ' m-skill-desc-clamp'}`, text: loc(sk.description, lang)}),
      h(doc, 'div', {className: 'm-skill-ms-prog', 'data-testid': `skill-ms-prog-${sid}`}, [
        h(doc, 'div', {className: 'm-skill-ms-track'}, [
          h(doc, 'span', {className: 'm-skill-ms-fill', style: `transform:scaleX(${msProg.toFixed(4)})`}),
        ]),
        h(doc, 'span', {
          className: 'm-skill-ms-lbl',
          text: nextMs ? `${v11t(lang, 'skillsNextMs')} L${nextMs.level}` : v11t(lang, 'skillsMsMax'),
        }),
      ]),
    ]);
    headTap.addEventListener('click', toggleExpand);
    headTap.addEventListener('keydown', e => {
      if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      toggleExpand();
      doc.querySelector?.('[data-testid="skill-details-'+sid+'"]')?.focus?.({preventScroll: true});
    });

    const card = h(doc, 'article', {
      className: `m-card m-skill-card is-el-card-${sk.damageType}${!unlocked ? ' is-locked' : ''}${isExpanded ? ' is-expanded' : ''}${canUp ? ' is-ready' : ''}`,
      'data-testid': `skill-card-${sid}`,
    }, [headTap]);

    if (isExpanded) {
      // Full-Width Connected Milestone Track & Detailed Evolution Timeline
      const timeline = h(doc, 'div', {
        className: 'm-milestone-bar',
        'data-testid': `skill-milestones-${sid}`,
        style: `--ms-count:${sk.milestones.length}`,
      });
      for (const m of sk.milestones) {
        const lit = lv >= m.level;
        timeline.append(h(doc, 'span', {
          className: `m-ms-node${lit ? ' is-lit' : ''}${nextMs?.level === m.level ? ' is-next' : ''}`,
          title: `${loc(m.name, lang)}: ${loc(m.desc, lang)}`,
          text: `L${m.level}`,
        }));
      }
      card.append(timeline);

      const msList = h(doc, 'ul', {className: 'm-ms-details'});
      for (const m of sk.milestones) {
        const lit = lv >= m.level;
        const cardNames = (m.unlocksCards || []).map((cid) => loc(getCard(cid)?.name, lang) || cid).join(' / ');
        msList.append(h(doc, 'li', {className: `m-ms-row${lit ? ' is-lit' : ''}`}, [
          h(doc, 'strong', {text: `Lv.${m.level} ${loc(m.name, lang)}`}),
          h(doc, 'span', {text: loc(m.desc, lang)}),
          cardNames ? h(doc, 'small', {className: 'm-ms-cards', text: `★ ${cardNames}`}) : null,
        ]));
      }
      card.append(msList);
    }

    const row = h(doc, 'div', {className: 'm-skill-actions'});
    const upChildren = !unlocked
      ? [
          h(doc, 'span', {className: 'm-btn-main m-lock-inline'}, [
            navIcon(doc, 'lock', 11),
            h(doc, 'span', {text: `Lv.${reqCmd}`}),
          ]),
        ]
      : maxed
        ? [h(doc, 'span', {className: 'm-btn-main', text: tr(api, lang, 'maxed')})]
        : [
            h(doc, 'span', {className: 'm-btn-main', text: isExpanded ? `${tr(api, lang, 'upgrade')} (+2% ${lang === 'zh' ? '暴伤' : 'Crit'})` : `${tr(api, lang, 'upgrade')} +1`}),
            h(doc, 'span', {className: 'm-btn-cost'}, [
              costBadge(doc, 'coins', formatNum(cost.coins, lang)),
              costBadge(doc, 'manuals', formatNum(cost.manuals, lang)),
            ]),
          ];
    const upBtn = btn(ctx, {
      testid: `btn-upgrade-skill-${sid}`,
      primary: canUp,
      disabled: !canUp,
      className: 'm-grow-btn m-2row-btn m-skill-up-btn',
    }, upChildren);
    if (unlocked && !maxed) {
      upBtn.addEventListener('click', (e) => {
        e?.stopPropagation?.();
        const {res, deltaPower} = actWithPowerDelta(ctx, 'upgradeSkill', {skillId: sid});
        if (res?.ok) {
          setFlash(ctx, 'ok', 'skillUpgraded', {name: loc(sk.name, lang), lv: res.level}, {powerDelta: deltaPower});
        }
      });
    }
    const toggleMsBtn = btn(ctx, {
      testid: `btn-toggle-ms-${sid}`,
      'aria-expanded': String(isExpanded),
      className: `m-mini-btn m-ms-toggle-btn${isExpanded ? ' is-active' : ''}`,
      label: isExpanded ? '▴' : '▾',
      'aria-label': isExpanded ? tr(api, lang, 'hideMilestones') : tr(api, lang, 'showMilestones'),
    });
    toggleMsBtn.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      toggleExpand();
    });
    row.append(upBtn);
    if (unlocked && !maxed) row.append(batchButton(ctx,'skill',sid,'small'));
    row.append(toggleMsBtn);
    card.append(row);
    list.append(card);
  }
  if (renderedSkills === 0) {
    stack.append(h(doc, 'p', {className: 'muted m-empty-note', text: v11t(lang, 'skillsEmptyFilter')}));
  } else {
    stack.append(list);
  }
  root.append(stack);
}

// =========================================================================
// 4. BASTION TAB — WALL LV.1–120 & 10 DEFENSE LINE SKILLS
// =========================================================================
function renderBastion(ctx, root) {
  const {doc, api, lang, profile, metaStats} = ctx;
  const cur = profile.currencies || {};
  const bLv = profile.bastion?.level || 1;
  const maxed = bLv >= BASTION_MAX_LEVEL;
  const bStats = getBastionStats(bLv);
  const nextStats = maxed ? bStats : getBastionStats(bLv + 1);
  const cost = maxed ? null : getBastionUpgradeCost(bLv);
  const canUp = !maxed && (cur.coins || 0) >= cost.coins && (cur.wallMats || 0) >= cost.wallMats;
  const lvRatio = Math.min(1, Math.max(0, bLv / BASTION_MAX_LEVEL));
  const flatDrVal = Math.max(0, Number(metaStats.wallFlatDr) || 0);

  const stack = h(doc, 'div', {className: 'm-stack', 'data-testid': 'meta-bastion'});

  const backBtn = btn(ctx, {
    testid: 'btn-bastion-back',
    className: 'm-mini-btn m-bastion-back-btn',
    label: tr(api, lang, 'backToLobby'),
  });
  backBtn.addEventListener('click', () => act(ctx, 'screen', {name: 'menu'}));
  stack.append(h(doc, 'div', {className: 'm-bastion-nav-row'}, [
    backBtn,
    h(doc, 'span', {className: 'm-eyebrow', text: v11t(lang, 'bastionPerimeterTag')}),
  ]));

  const hero = h(doc, 'section', {className: 'm-card m-bastion-hero'}, [
    h(doc, 'div', {className: 'm-bastion-stage'}, [
      bastionWallSvg(doc, bLv),
      h(doc, 'div', {className: 'm-bastion-top-row'}, [
        h(doc, 'div', {className: 'm-bastion-id'}, [
          h(doc, 'h2', {text: tr(api, lang, 'bastionTitle')}),
          h(doc, 'span', {
            className: 'badge badge-legend',
            'data-testid': 'bastion-level',
            text: tr(api, lang, 'bastionLevel', {lv: bLv, max: BASTION_MAX_LEVEL}),
          }),
        ]),
        h(doc, 'div', {className: 'm-cur-strip'}, [
          h(doc, 'span', {className: 'm-cur-chip is-coins'}, [currencyIcon(doc, 'coins', 13), h(doc, 'strong', {text: formatNum(cur.coins || 0, lang)})]),
          h(doc, 'span', {className: 'm-cur-chip is-wallMats'}, [currencyIcon(doc, 'wallMats', 13), h(doc, 'strong', {text: formatNum(cur.wallMats || 0, lang)})]),
        ]),
      ]),
      h(doc, 'div', {className: 'm-bastion-lv-bar'}, [
        h(doc, 'div', {className: 'meter-track is-bastion'}, [
          h(doc, 'div', {className: 'meter-fill is-gold', style: `transform:scaleX(${lvRatio.toFixed(4)})`}),
        ]),
      ]),
    ]),
    h(doc, 'div', {className: 'm-bonus-bar'}, [
      h(doc, 'div', {className: 'm-bonus-tile'}, [
        h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'wallHp')}),
        h(doc, 'strong', {className: 'm-bonus-v', text: formatNum(metaStats.wallMaxHp, lang)}),
      ]),
      h(doc, 'div', {className: 'm-bonus-tile'}, [
        h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'wallFlatDr')}),
        h(doc, 'strong', {
          className: 'm-bonus-v',
          'data-testid': 'bastion-flat-dr',
          text: flatDrVal > 0 ? `-${formatNum(flatDrVal, lang)}` : '0',
        }),
      ]),
      h(doc, 'div', {className: 'm-bonus-tile'}, [
        h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'wallPctDr')}),
        h(doc, 'strong', {className: 'm-bonus-v', text: `${Math.round(metaStats.wallPctDr * 100)}%`}),
      ]),
      h(doc, 'div', {className: 'm-bonus-tile'}, [
        h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'wallImmunity')}),
        h(doc, 'strong', {className: 'm-bonus-v m-imm-val'}, [
          navIcon(doc, 'shield', 13),
          h(doc, 'span', {text: `×${metaStats.wallImmunityHits}`}),
        ]),
      ]),
    ]),
  ]);

  const upBtn = btn(ctx, {
    testid: 'btn-upgrade-bastion',
    className: `m-cta-btn m-2row-btn${canUp ? ' btn-emerald' : ''}`,
    disabled: !canUp,
  }, maxed
    ? [h(doc, 'span', {className: 'm-btn-main', text: tr(api, lang, 'maxed')})]
    : [
        h(doc, 'span', {
          className: 'm-btn-main',
          text: tr(api, lang, 'bastionUpgradeGain', {
            hp: formatNum(nextStats.wallHpBonus - bStats.wallHpBonus, lang),
            dr: formatNum(nextStats.flatDr - bStats.flatDr, lang),
          }),
        }),
        h(doc, 'span', {className: 'm-btn-cost'}, [
          costBadge(doc, 'coins', formatNum(cost.coins, lang)),
          costBadge(doc, 'wallMats', formatNum(cost.wallMats, lang)),
        ]),
      ]);
  if (!maxed) {
    upBtn.addEventListener('click', () => {
      const {res, deltaPower} = actWithPowerDelta(ctx, 'upgradeBastion');
      if (res?.ok) {
        setFlash(ctx, 'ok', 'bastionUpgraded', {lv: res.level}, {powerDelta: deltaPower});
      }
    });
  }
  hero.append(wrapDoubleFramedCta(doc, upBtn, canUp && !maxed));
  if (!maxed) hero.append(batchButton(ctx,'wall'));
  stack.append(hero);

  // 10 Defense Line Skills — Crisp 2-Column Tactical Matrix
  stack.append(h(doc, 'div', {className: 'm-section-bar'}, [
    h(doc, 'h3', {className: 'm-section-h', text: tr(api, lang, 'bastionSkillsTitle')}),
    h(doc, 'span', {className: 'badge is-ok', text: `${bStats.unlockedSkills.length} / ${WALL_SKILLS.length}`}),
  ]));
  const grid = h(doc, 'div', {className: 'm-wall-grid', 'data-testid': 'wall-skills-grid'});
  for (const ws of WALL_SKILLS) {
    const active = bLv >= ws.unlockLevel;
    grid.append(h(doc, 'article', {
      className: `m-wall-card${active ? ' is-active' : ' is-locked'}`,
      'data-testid': `wall-skill-${ws.id}`,
    }, [
      h(doc, 'div', {className: 'm-wall-card-top'}, [
        catalogIcon(doc, ws.id, 38),
        active
          ? h(doc, 'span', {className: 'badge is-ok', text: tr(api, lang, 'active')})
          : h(doc, 'span', {className: 'badge m-lock-pill'}, [
              navIcon(doc, 'lock', 10),
              h(doc, 'span', {text: `Lv.${ws.unlockLevel}`}),
            ]),
      ]),
      h(doc, 'h3', {className: 'm-wall-card-name', text: loc(ws.name, lang)}),
      h(doc, 'p', {className: 'm-item-desc', text: loc(ws.desc, lang)}),
    ]));
  }
  stack.append(grid);
  root.append(stack);
}

// =========================================================================
// 5. CODEX (18 ZOMBIES + 11 BOSSES + 14 SKILLS) & SETTINGS / SAVE BACKUP
// =========================================================================
const CODEX_DATA_TABS = ['zombies', 'bosses', 'skills'];

function renderCodex(ctx, root, forceSettings = false) {
  const {doc, api, lang} = ctx;
  if (forceSettings) {
    local.codexTab = 'settings';
  } else if (!CODEX_DATA_TABS.includes(local.codexTab)) {
    local.codexTab = 'zombies';
  }
  const stack = h(doc, 'div', {className: 'm-stack', 'data-testid': 'meta-codex'});

  const tabs = h(doc, 'div', {className: 'm-seg-tabs', role: 'tablist', 'data-testid': 'codex-tabs'});
  for (const [id, key] of [
    ['zombies', 'codexTabZombies'],
    ['bosses', 'codexTabBosses'],
    ['skills', 'codexTabSkills'],
    ['settings', 'codexTabSettings'],
  ]) {
    const active = local.codexTab === id;
    const tb = btn(ctx, {
      testid: `codex-tab-${id}`,
      className: `m-seg-tab${active ? ' is-active' : ''}`,
      label: tr(api, lang, key),
      role: 'tab',
      'aria-selected': active ? 'true' : 'false',
    });
    tb.addEventListener('click', () => {
      local.codexTab = id;
      if (id === 'settings') {
        const res = api?.act?.('screen', {name: 'settings'});
        if (res?.ok) ctx.rerenderScreen('settings');
        else renderCodexInPlace(ctx, root, true);
      } else {
        if (forceSettings) {
          const res = api?.act?.('screen', {name: 'codex'});
          if (res?.ok) {
            ctx.rerenderScreen('codex');
            return;
          }
        }
        ctx.rerender();
      }
    });
    tabs.append(tb);
  }
  stack.append(tabs);

  if (local.codexTab === 'settings') {
    renderSettingsBody(ctx, stack);
  } else if (local.codexTab === 'skills') {
    const grid = h(doc, 'div', {className: 'm-grid'});
    for (const sid of SKILL_IDS) {
      const sk = SKILLS[sid];
      grid.append(h(doc, 'article', {className: `m-item-card is-el-card-${sk.damageType}`, 'data-testid': `codex-skill-${sid}`}, [
        h(doc, 'div', {className: 'm-item-head'}, [
          catalogIcon(doc, sid, 42),
          h(doc, 'div', {className: 'm-item-info'}, [
            h(doc, 'div', {className: 'm-item-title-row'}, [
              h(doc, 'h3', {text: loc(sk.name, lang)}),
              h(doc, 'span', {className: `intel-tag is-el-${sk.damageType}`, text: tr(api, lang, `elem.${sk.damageType}`)}),
              h(doc, 'span', {className: `intel-tag ${sk.hitsAir ? 'is-air' : 'is-ground'}`, text: sk.hitsAir ? tr(api, lang, 'hitsAir') : tr(api, lang, 'groundOnly')}),
            ]),
            h(doc, 'p', {className: 'm-item-desc', text: loc(sk.description, lang)}),
          ]),
        ]),
      ]));
    }
    stack.append(grid);
  } else {
    const isBosses = local.codexTab === 'bosses';
    const kinds = isBosses ? BOSS_KINDS : [...REGULAR_ENEMY_KINDS, ...SUMMON_ENEMY_KINDS];

    // Tidy 2-Row Search + 4-Col Filter Pills
    const filterBox = h(doc, 'div', {className: 'm-codex-controls'});
    const grid = h(doc, 'div', {className: 'm-grid', 'data-testid': 'codex-enemy-grid'});
    const fillGrid = () => {
      const q = local.codexSearch.trim().toLowerCase();
      const cards = [];
      for (const kind of kinds) {
        const eDef = ENEMIES[kind];
        if (!eDef) continue;
        if (local.codexFilter === 'air' && eDef.layer !== 'air') continue;
        if (local.codexFilter === 'ranged' && !eDef.special?.ranged) continue;
        if (local.codexFilter === 'immune') {
          const hasImm = Object.values(eDef.resists || {}).some((v) => v === 0) || eDef.layer === 'air' || (eDef.statusImmune?.length || 0) > 0;
          if (!hasImm) continue;
        }
        if (q) {
          const hay = `${eDef.name.en} ${eDef.name.zh} ${eDef.description.en} ${eDef.description.zh} ${eDef.role.en} ${eDef.role.zh}`.toLowerCase();
          if (!hay.includes(q)) continue;
        }
        cards.push(h(doc, 'article', {
          className: `m-item-card m-dossier-card${eDef.isBoss ? ' is-boss-card' : ''}`,
          'data-testid': `codex-enemy-${kind}`,
        }, [
          h(doc, 'div', {className: 'm-item-head'}, [
            catalogIcon(doc, kind, 46),
            h(doc, 'div', {className: 'm-item-info'}, [
              h(doc, 'div', {className: 'm-item-title-row'}, [
                h(doc, 'h3', {text: loc(eDef.name, lang)}),
                h(doc, 'div', {className: 'm-dossier-badges'}, [
                  h(doc, 'span', {className: `badge${eDef.isBoss ? ' is-boss' : ''}`, text: loc(eDef.role, lang)}),
                  h(doc, 'span', {className: 'badge m-hp-badge', text: `HP×${eDef.hpMult}`}),
                ]),
              ]),
              renderEnemyIntelTags(ctx, eDef),
              h(doc, 'p', {className: 'm-item-desc', text: loc(eDef.description, lang)}),
            ]),
          ]),
        ]));
      }
      grid.replaceChildren(...cards);
    };

    const input = h(doc, 'input', {
      type: 'search',
      className: 'm-search-input m-codex-search',
      'data-testid': 'codex-search',
      placeholder: tr(api, lang, 'searchEnemies'),
      value: local.codexSearch,
    });
    input.addEventListener('input', (e) => {
      local.codexSearch = e.target.value || '';
      fillGrid();
    });
    const filterPills = h(doc, 'div', {className: 'm-codex-filter-pills'});
    for (const [fid, fKey] of [['all', 'filterAll'], ['air', 'filterAir'], ['ranged', 'filterRanged'], ['immune', 'filterImmune']]) {
      const fb = btn(ctx, {
        testid: `codex-filter-${fid}`,
        className: `m-mini-btn${local.codexFilter === fid ? ' is-active' : ''}`,
        label: tr(api, lang, fKey),
      });
      fb.addEventListener('click', () => { local.codexFilter = fid; ctx.rerender(); });
      filterPills.append(fb);
    }
    filterBox.append(input, filterPills);
    stack.append(filterBox);
    fillGrid();
    stack.append(grid);
  }
  root.append(stack);
}

function renderCodexInPlace(ctx, root, forceSettings) {
  root.replaceChildren();
  renderCodex(ctx, root, forceSettings);
}

function renderSettingsBody(ctx, stack) {
  const {doc, api, lang, profile} = ctx;
  const prefs = h(doc, 'section', {className: 'm-card m-prefs', 'data-testid': 'meta-settings'}, [
    h(doc, 'h2', {text: tr(api, lang, 'settings')}),
    h(doc, 'div', {className: 'm-pref-row'}, [
      h(doc, 'span', {text: tr(api, lang, 'language')}),
      h(doc, 'div', {className: 'm-row-inline'}, [
        (() => {
          const b = btn(ctx, {testid: 'lang-zh', label: '中文', active: lang === 'zh', pressed: lang === 'zh'});
          b.addEventListener('click', () => act(ctx, 'language', {value: 'zh'}));
          return b;
        })(),
        (() => {
          const b = btn(ctx, {testid: 'lang-en', label: 'EN', active: lang === 'en', pressed: lang === 'en'});
          b.addEventListener('click', () => act(ctx, 'language', {value: 'en'}));
          return b;
        })(),
      ]),
    ]),
  ]);

  const soundOn = profile.settings?.sound === true;
  const soundBtn = btn(ctx, {testid: 'settings-btn-sound', label: tr(api, lang, soundOn ? 'on' : 'off'), active: soundOn, pressed: soundOn});
  soundBtn.addEventListener('click', () => act(ctx, 'sound'));
  prefs.append(h(doc, 'div', {className: 'm-pref-row'}, [h(doc, 'span', {text: tr(api, lang, 'sound')}), soundBtn]));

  if(canAutoSupply(profile)) {
    const enabled=autoSupplyOn(profile);
    const supply=btn(ctx,{testid:'settings-btn-supply',label:tr(api,lang,enabled?'on':'off'),active:enabled,
      pressed:enabled,'aria-label':lang==='zh'?'自动领取精英补给':'Auto-collect elite drops'});
    supply.addEventListener('click',()=>act(ctx,'autoSupply',{enabled:!enabled}));
    prefs.append(h(doc,'div',{className:'m-pref-row'},[
      h(doc,'span',{text:lang==='zh'?'自动领取精英补给':'Auto-collect elite drops'}),supply,
    ]));
  }
  const reduced = profile.settings?.reducedMotion === true;
  const motionBtn = btn(ctx, {testid: 'btn-reduced-motion', label: tr(api, lang, reduced ? 'on' : 'off'), active: reduced, pressed: reduced});
  motionBtn.addEventListener('click', () => act(ctx, 'reducedMotion', {value: !reduced}));
  prefs.append(h(doc, 'div', {className: 'm-pref-row'}, [h(doc, 'span', {text: tr(api, lang, 'reducedMotion')}), motionBtn]));

  const rendererMode = profile.settings?.renderer === 'canvas2d' ? 'canvas2d' : 'webgl2';
  const selectRenderer = (mode) => {
    const res = api?.act?.('setRenderer', {mode});
    if (res?.ok) {
      ctx.rerender();
      return;
    }
    if (!res || res.reason === 'unknown-action') {
      if (!profile.settings) profile.settings = {};
      profile.settings.renderer = mode;
      ctx.rerender();
      return;
    }
    if (res.reason) setFlash(ctx, 'warn', res.reason);
  };
  const glBtn = btn(ctx, {
    testid: 'btn-renderer-webgl2',
    label: tr(api, lang, 'graphicsWebGL'),
    active: rendererMode === 'webgl2',
    pressed: rendererMode === 'webgl2',
    className: 'm-mini-btn',
  });
  glBtn.addEventListener('click', () => selectRenderer('webgl2'));
  const c2dBtn = btn(ctx, {
    testid: 'btn-renderer-canvas2d',
    label: tr(api, lang, 'graphics2D'),
    active: rendererMode === 'canvas2d',
    pressed: rendererMode === 'canvas2d',
    className: 'm-mini-btn',
  });
  c2dBtn.addEventListener('click', () => selectRenderer('canvas2d'));
  prefs.append(h(doc, 'div', {className: 'm-pref-row m-pref-row-stack', 'data-testid': 'setting-graphics'}, [
    h(doc, 'div', {className: 'm-pref-row-top'}, [
      h(doc, 'span', {text: tr(api, lang, 'graphicsTitle')}),
      h(doc, 'div', {className: 'm-row-inline'}, [glBtn, c2dBtn]),
    ]),
    h(doc, 'p', {className: 'muted m-pref-hint', text: tr(api, lang, 'graphicsHint')}),
  ]));
  const graphics = api?.getRenderStats?.();
  if (rendererMode === 'webgl2' && graphics?.fallbackReason && graphics.backend === 'canvas2d') {
    prefs.append(h(doc,'p',{className:'ff-pref-warning',role:'status','data-testid':'graphics-fallback',
      text:lang==='zh'?'当前设备无法启用 3D，已自动使用 2D。':'3D is unavailable. Using 2D for this session.'}));
  }
  stack.append(prefs);

  // 5-Step Quick Guide (cleanly numbered by <ol> with zero duplicate "1. 1." prefixes)
  const guide = h(doc, 'section', {className: 'm-card m-guide', 'data-testid': 'howto-guide'}, [
    h(doc, 'h3', {text: tr(api, lang, 'howto')}),
    h(doc, 'p', {className: 'muted', text: tr(api, lang, 'howtoLead')}),
    h(doc, 'ol', {className: 'm-guide-list'}, ['helpOverview', 'helpDraft', 'helpRange', 'helpFence', 'helpPlacement'].map((k) =>
      h(doc, 'li', {text: tr(api, lang, k).replace(/^\s*\d+\.\s*/, '')})
    )),
  ]);

  // Save Export / Import
  stack.append(backupCard(ctx, local, (kind,key) => setFlash(ctx,kind,key), result => {
    local.importText = '';
    local.exportText = '';
    local.backupOwner = null;
    local.stageNum = null;
    local.chapterIdx = null;
    local.lastSyncedSelected = null;
    if (api.getUI?.()?.screen !== 'battle') {
      ctx.rerenderScreen(api.getUI?.()?.screen || 'menu');
      setFlash(ctx, 'ok', result.notice || 'saved');
    }
  }));
  guide.append(h(doc,'p',{className:'ff-controls-help',text:lang==='zh'
    ? '键盘 · 空格或 P 暂停，1、2、3 选卡，E 释放超载，M 返回大厅。'
    : 'Keyboard · Space or P pauses, 1–3 pick cards, E activates overdrive and M returns to the lobby.'}));
  stack.append(guide,accountCard(ctx));
  stack.append(h(doc, 'p', {className: 'muted m-footnote', text: `Fencefall V14 · ${TOTAL_STAGES} ${lang === 'zh' ? '关' : 'stages'} · v${CONTRACT_VERSION}`}));
}

// =========================================================================
// 6. POST-BATTLE SETTLEMENT SCREEN — POWER FUNNEL, MILESTONES & MVP DPS CHART
// =========================================================================
function renderResults(ctx, root) {
  const {doc, api, lang, run, profile} = ctx;
  const endless = run?.endless === true;
  // The original winning settlement stays on the run for idempotency, but
  // its currency, drops and stars must never look like a second reward.
  const s = endless ? null : (run?.settlement || null);
  const trial = !endless && run?.trial ? getFrontierTrial(run.stageNumber) : null;
  const mission=!endless&&s?.rematch;
  const outcome = s?.result || (run?.phase === 'victory' || run?.phase === 'defeat' || run?.phase === 'abandon' ? run.phase : 'defeat');
  const isWin = outcome === 'victory';
  const stageNum = s?.stageNumber || run?.stageNum || run?.stageNumber || stageNumber(run?.expedition) || 1;
  const spec = getStageSpec(stageNum);
  const nextId = isWin ? nextStageId(stageNum) : null;
  const nextNum = nextId ? stageNumber(nextId) : 0;
  const earnedStars = isWin ? (s?.stars || 1) : 0;
  const curWave = s?.wavesCleared ?? (typeof run?.wave === 'object' ? run.wave.current : run?.wave) ?? 0;
  const runSecs = Math.max(1, Number(s?.time ?? run?.time ?? 0) || 1);
  const badges = getActionableBadges(profile);
  const gearById = new Map((profile.gear?.bag || []).map((g) => [g.id, g]));
  const gemById = new Map((profile.gems?.bag || []).map((g) => [g.id, g]));
  const reducedMotion = profile.settings?.reducedMotion === true;

  // Trigger dramatic settlement intro (number rolls + staggered star stamps) ONLY once per run settlement,
  // never replaying on in-screen updates like tapping Equip Now on a dropped gem/gear!
  const runKey = `${run?.runId || ''}:${stageNum}:${outcome}:${s?.coins ?? 0}:${s?.kills ?? run?.kills ?? 0}`;
  const playSettlementIntro = ctx.hostState?.lastResultRunId !== runKey;
  if (ctx.hostState) ctx.hostState.lastResultRunId = runKey;

  const stack = h(doc, 'div', {
    className: `m-stack${playSettlementIntro ? ' is-settle-enter' : ''}`,
    'data-testid': 'meta-results',
  });

  // Celebratory Winged Crest + Outcome Banner
  const outcomeTitle = endless
    ? tr(api, lang, 'endlessEnd', {wave: curWave})
    : isWin
    ? tr(api, lang, 'victory')
    : (outcome === 'abandon' ? tr(api, lang, 'abandoned') : tr(api, lang, 'defeat'));
  const badgeNodes = [
    s?.isFirstClear ? h(doc, 'span', {className: 'badge badge-legend', text: `★ ${tr(api, lang, 'firstClearBonus')}`}) : null,
    (s?.levelsGained || 0) > 0 ? h(doc, 'span', {className: 'badge is-ok', 'data-testid': 'result-level-up', text: `${tr(api, lang, 'levelUpDelta', {n: s.levelsGained})} (Lv.${profile.commander?.level || 1})`}) : null,
    isWin && stageNum === TOTAL_STAGES ? h(doc, 'span', {className: 'badge badge-legend', text: tr(api, lang, 'campaignCleared')}) : null,
  ].filter(Boolean);

  const hero = h(doc, 'section', {className: `m-card m-result-hero${isWin ? ' is-victory' : ' is-defeat'}`}, [
    h(doc, 'div', {className: 'm-result-banner'}, [
      settlementCrestSvg(doc, isWin),
      h(doc, 'span', {className: 'm-result-stage-pill', text: trial
        ? (lang === 'zh' ? '试炼 · ' : 'Trial · ') + trial.name[lang]
        : mission ? (lang==='zh'?'补给行动 · 第 '+stageNum+' 关':'Supply run · Stage '+stageNum)
        : loc(spec?.name, lang) || tr(api, lang, 'stageLabel', {n: stageNum})}),
      h(doc, 'h2', {className: 'm-result-title', 'data-testid': 'result-outcome', text: outcomeTitle}),
      isWin ? starRow(doc, earnedStars, 3, 'm-stars m-result-stars', {staggerStamp: playSettlementIntro}) : null,
      badgeNodes.length ? h(doc, 'div', {className: 'm-result-badges'}, badgeNodes) : null,
    ]),
  ]);

  const overview = h(doc,'div',{className:'ff-settle-overview'});
  const nextBuild = h(doc,'div',{className:'ff-settle-build'});
  const inventory = h(doc,'div',{className:'ff-settle-loot'});
  const analysis = h(doc,'div',{className:'ff-settle-analysis'});
  const further = h(doc,'div',{className:'ff-settle-more'});

  // Celebratory "NEW SKILL UNLOCKED!" Banner
  const newSkills = Array.isArray(s?.newlyUnlockedSkills)
    ? s.newlyUnlockedSkills.filter((sid) => Boolean(SKILLS[sid]))
    : [];
  if (newSkills.length > 0) {
    nextBuild.append(h(doc, 'div', {className: 'm-settle-unlock', 'data-testid': 'settlement-new-skills'}, [
      h(doc, 'span', {className: 'm-settle-unlock-title', text: `★ ${tr(api, lang, 'newSkillUnlocked')}`}),
      h(doc, 'div', {className: 'm-settle-unlock-list'}, newSkills.map((sid) => {
        const sk = SKILLS[sid];
        return h(doc, 'div', {className: 'm-settle-unlock-item', 'data-skill': sid}, [
          catalogIcon(doc, sid, 36),
          h(doc, 'div', {className: 'm-settle-unlock-copy'}, [
            h(doc, 'strong', {text: loc(sk.name, lang)}),
            h(doc, 'small', {text: loc(sk.description, lang)}),
          ]),
        ]);
      })),
    ]));
  }

  // 4-Column Compact Battle Stats Strip (with smooth number roll on Kills & Damage!)
  const killsVal = Math.max(0, Math.round(Number(s?.kills ?? run?.kills ?? 0) || 0));
  const totalStatDmg = Math.max(0, Math.round(Number(run?.stats?.damage || 0) || 0));
  const killsNode = h(doc, 'strong', {className: 'm-bonus-v', text: formatNum(killsVal, lang)});
  const dmgNode = h(doc, 'strong', {className: 'm-bonus-v', text: formatNum(totalStatDmg, lang)});
  if (playSettlementIntro) {
    if (killsVal > 0) {
      animateNumberRoll(killsNode, 0, killsVal, {
        duration: 420,
        reduced: reducedMotion,
        format: (v) => formatNum(Math.round(v), lang),
      });
    }
    if (totalStatDmg > 0) {
      animateNumberRoll(dmgNode, 0, totalStatDmg, {
        duration: 500,
        reduced: reducedMotion,
        format: (v) => formatNum(Math.round(v), lang),
      });
    }
  }
  const summaryGrid = h(doc, 'div', {className: 'm-stat-grid'}, [
    h(doc, 'div', {className: 'm-bonus-tile'}, [
      h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'wave')}),
      h(doc, 'strong', {className: 'm-bonus-v', text: endless ? `∞ ${curWave}` : `${curWave}/${WAVES_PER_STAGE}`}),
    ]),
    h(doc, 'div', {className: 'm-bonus-tile'}, [
      h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'kills')}),
      killsNode,
    ]),
    h(doc, 'div', {className: 'm-bonus-tile'}, [
      h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'time')}),
      h(doc, 'strong', {className: 'm-bonus-v', text: formatDuration(s?.time ?? run?.time ?? 0, lang)}),
    ]),
    h(doc, 'div', {className: 'm-bonus-tile'}, [
      h(doc, 'span', {className: 'm-bonus-k', text: tr(api, lang, 'damage')}),
      dmgNode,
    ]),
  ]);
  overview.append(summaryGrid);
  if(mission) {
    nextBuild.append(missionReport(ctx,frontierActions(ctx),mission));
    const next=missionButton(ctx,frontierActions(ctx),'board');
    if(next)nextBuild.append(next);
  } else if(!endless&&isWin&&!trial) {
    const unlock=missionButton(ctx,frontierActions(ctx),'result',stageNum);
    if(unlock)nextBuild.append(unlock);
  }
  const review = battleReview(ctx);
  if (review) nextBuild.append(review);
  const notify = (...args) => setFlash(ctx,...args);
  if (!endless && (badges.armoryGear || 0)>0) {
    const fit = btn(ctx,{
      testid:'btn-result-fit',className:'ff-result-fit','aria-haspopup':'dialog',
    },[navIcon(doc,'armory',20),h(doc,'span',{text:lang==='zh'
      ? '比较推荐部件 · '+badges.armoryGear : 'Compare parts · '+badges.armoryGear}),h(doc,'b',{text:'›'})]);
    fit.addEventListener('click',()=>openLoadout(ctx,fit,notify));
    nextBuild.append(fit);
  }
  const undo = undoGearNotice(ctx,notify);
  if (undo && !endless) nextBuild.append(undo);
  if (!endless && run && (profile.campaign?.highestCleared || profile.doctrines?.debriefed)) {
    nextBuild.append(planDebrief(ctx, !mission && isWin && nextNum ? nextNum : stageNum, ctx.rerender));
  }
  if (!endless && run && (s?.masteredCards?.length || activePlan(run.profileSnapshot) ||
      (isWin && stageNum === PLAN_UNLOCK_STAGE && s?.isFirstClear))) {
    nextBuild.append(bookButton(ctx, 'result'));
  }
  if (s?.frontier) {
    const f = getFrontierObjective(run);
    if (f) {
      const prize = s.frontier.isNew
        ? (lang === 'zh' ? '洗练剂 +2' : '+2 Solvent')
        : f.achieved ? '✓' : f.count + '/' + f.target;
      nextBuild.append(h(doc, 'div', {className: `ff-objective-result${f.achieved ? ' earned' : ''}`, 'data-testid': 'objective-result'}, [
        h(doc, 'strong', {text: loc(f.name, lang) + ' · ' + prize}),
        h(doc, 'span', {text: f.achieved
          ? (lang === 'zh' ? `远征应变 ${s.frontier.medals}/${TOTAL_STAGES - FRONTIER_START + 1}` : `Frontier ${s.frontier.medals}/${TOTAL_STAGES - FRONTIER_START + 1}`)
          : loc(f.goal, lang)}),
      ]));
    }
  }
  const pinned=gemGuideButton(ctx,sourceActions(ctx),'result');
  if(pinned)nextBuild.append(pinned);
  if(!endless && (pinned||trial||mission) && isWin && highestClearedStage(profile)<TOTAL_STAGES) {
    const front=highestUnlockedStage(profile);
    if(stageNum + 1 < front || ((trial||mission) && stageNum < front)) {
      const back=btn(ctx,{testid:'btn-result-front',className:'ff-source-go',
        label:lang==='zh'?'回到主线 · 第 '+front+' 关备战':'Return to campaign · Prepare stage '+front});
      back.addEventListener('click',()=>frontierActions(ctx).visit(front));
      nextBuild.append(back);
    }
  }
  if (trial && s?.trial) nextBuild.append(trialReport(ctx, s.trial));
  if (!endless && !trial && isWin) {
    const unlock = trialButton(ctx, stageNum, frontierActions(ctx), 'result');
    if (unlock) nextBuild.append(unlock);
  }
  if ((stageNum === TOTAL_STAGES || trial) && !endless) nextBuild.append(recordsButton(ctx, frontierActions(ctx)));
  if (endless || isWin) {
    const bestWave = Number(profile.best?.endless?.wave) || 0;
    const extend = h(doc, 'div', {className: 'ff-endless', 'data-testid': 'endless-panel'});
    if (bestWave > 0) extend.append(h(doc, 'strong', {text: tr(api, lang, 'endlessBest', {wave: bestWave})}));
    if (!endless) {
      const entry = btn(ctx, {testid: 'btn-endless', label: tr(api, lang, 'endlessEnter')});
      entry.addEventListener('click', () => act(ctx, 'endless'));
      extend.append(h(doc, 'p', {text: tr(api, lang, 'endlessRules')}), entry);
    }
    further.append(extend);
  }

  // Compact Centered RPG Multi-Loot Row (with staggered animateNumberRoll!)
  if (s) {
    const lootItems = [
      ['coins', s.coins ?? s.currency ?? 0],
      ['exp', s.exp ?? 0],
      ['blueprints', s.blueprints ?? 0],
      ['manuals', s.manuals ?? 0],
      ['wallMats', s.wallMats ?? 0],
      ['diamonds', s.diamonds ?? 0],
      ['keys', s.keys ?? 0],
      ['washSolvent', s.washSolvent ?? 0],
    ].filter(([, amt]) => amt > 0);

    if (lootItems.length) {
      overview.append(
        h(doc, 'h3', {className: 'm-section-h m-result-sec-h', text: tr(api, lang, 'rewardsTitle')}),
        h(doc, 'div', {className: 'm-loot-grid m-loot-row-compact', 'data-testid': 'result-loot-grid'}, lootItems.map(([k, amt], idx) => {
          const amtNode = h(doc, 'strong', {className: 'm-loot-amt', text: `+${formatNum(amt, lang)}`});
          if (playSettlementIntro && amt > 0) {
            animateNumberRoll(amtNode, 0, amt, {
              duration: 450 + idx * 45,
              reduced: reducedMotion,
              format: (v) => `+${formatNum(Math.round(v), lang)}`,
            });
          }
          return h(doc, 'div', {
            className: `m-loot-chip is-${k}`,
            'data-testid': `loot-${k}`,
            style: `--pop-delay:${idx * 35}ms`,
          }, [
            h(doc, 'span', {className: 'm-loot-ico'}, [
              k === 'exp' ? h(doc, 'span', {className: 'm-loot-exp', text: 'EXP'}) : currencyIcon(doc, k, 20),
            ]),
            amtNode,
            h(doc, 'small', {className: 'm-loot-name', text: k === 'exp' ? tr(api, lang, 'cmdExpLabel') : tr(api, lang, k)}),
          ]);
        }))
      );
    }

    // Dropped Parts & Gems Showcase (with inline 1-Tap Install/Socket for upgrades!)
    const gearDrops = Array.isArray(s.gearDrops) ? s.gearDrops.filter(item => item && GEAR_SLOT_INFO[item.slot]) : [];
    const gemDrops = Array.isArray(s.gemDrops) ? s.gemDrops.filter(item => item && GEM_AFFIXES[item.affixId]) : [];
    if (gearDrops.length || gemDrops.length) {
      let dropIdx = 0;
      const dropNodes = [];
      for (const eq of gearDrops) {
        const isEq = profile.gear?.equipped?.[eq.slot] === eq.id;
        const eqCur = profile.gear?.equipped?.[eq.slot] ? gearById.get(profile.gear.equipped[eq.slot]) : null;
        const isUpgrade = gearById.has(eq.id) && !isEq && (!eqCur || getGearItemScore(eq, profile.doctrines?.active) > getGearItemScore(eqCur, profile.doctrines?.active));
        let eqBtn = null;
        if(eq.autoSalvaged)eqBtn=convertedChip(ctx,eq);
        else if (isEq || isUpgrade) {
          eqBtn = btn(ctx, {
            testid: 'btn-drop-equip-gear-'+eq.id,
            className: 'm-mini-btn m-crate-equip-btn'+(isEq?' is-equipped':' btn-emerald'),
            disabled: isEq,
            label: isEq?tr(api,lang,'equippedTag'):eqCur?(lang==='zh'?'比较':'Review'):tr(api,lang,'equipNow'),
          });
          if (!isEq)eqBtn.addEventListener('click',()=>equipLootPart(ctx,eqBtn,gearById.get(eq.id)));
        }
        dropNodes.push(h(doc, 'div', {
          className: `m-drop-chip m-crate-item is-r-${eq.rarity}`,
          style: `--pop-delay:${(dropIdx++) * 30}ms`,
        }, [
          catalogIcon(doc, eq.slot, 38),
          h(doc, 'div', {className: 'm-drop-copy'}, [
            h(doc, 'span', {className: 'm-drop-slot', text: tr(api, lang, `rarity.${eq.rarity}.gearName`)}),
            h(doc, 'strong', {className: 'm-drop-eff', text: tr(api, lang, eq.slot)}),
          ]),
          eqBtn,
        ]));
      }
      for (const g of gemDrops) {
        const bucket = gemBucketOf(g);
        const bInfo = GEM_BUCKET_INFO[bucket];
        const isEq = Boolean(findGemSocket(profile, g.id));
        const now = gemById.get(g.id);
        const unchanged = now && now.affixId === g.affixId && now.rarity === g.rarity && now.value === g.value;
        const target = !isEq && unchanged ? findSmartGemPageSocket(profile, now, {strictUpgradeOnly: true}) : {bucket, socketIdx: -1};
        let eqBtn = null;
        if(g.autoConverted)eqBtn=convertedChip(ctx,g);
        else if (isEq || target.socketIdx >= 0) {
          const review=now?.value<0||getActiveGemPage(profile)?.sockets?.[target.bucket]?.[target.socketIdx];
          eqBtn = btn(ctx, {
            testid: 'btn-drop-equip-gem-'+g.id,
            className: 'm-mini-btn m-crate-equip-btn'+(isEq?' is-equipped':' btn-emerald'),
            disabled: isEq,
            label: isEq?tr(api,lang,'equippedTag'):review?(lang==='zh'?'比较':'Review'):tr(api,lang,'equipNow'),
          });
          if (!isEq && target.socketIdx >= 0)
            eqBtn.addEventListener('click',()=>socketLootGem(ctx,eqBtn,now,target));
        }
        dropNodes.push(h(doc, 'div', {
          className: `m-drop-chip m-crate-item is-r-${g.rarity}${s.doctrine?.gemId === g.id ? ' is-medal-gem' : ''}`,
          style: `--pop-delay:${(dropIdx++) * 30}ms`,
        }, [
          gemShapeIcon(doc, bucket, g.rarity, 30),
          h(doc, 'div', {className: 'm-drop-copy'}, [
            h(doc, 'span', {className: 'm-drop-slot', text: `${bInfo.glyph} ${loc(bInfo.shortName, lang)} · ${tr(api, lang, `rarity.${g.rarity}.name`)}`}),
            h(doc, 'strong', {className: 'm-drop-eff', text: formatGemEffect(g.affixId, g.value, lang)}),
          ]),
          eqBtn,
        ]));
      }
      inventory.append(
        h(doc, 'h3', {className: 'm-section-h m-result-sec-h', text: tr(api, lang, 'lootDropsTitle')}),
        h(doc, 'div', {className: 'm-drop-grid', 'data-testid': 'result-drops'}, dropNodes)
      );
    }

    const milestones = nextRewards(ctx,stageNum,notify);
    if (milestones) inventory.append(milestones);
  }

  // Skill Damage Breakdown (伤害统计) + DPS (dmg/s) + Combat Highlights
  const dmgMap = s?.skillDamage || run?.skillDamage || {};
  const dmgEntries = Object.entries(dmgMap)
    .map(([id, val]) => ({id, dmg: Math.max(0, Number(val) || 0)}))
    .filter((x) => x.dmg > 0)
    .sort((a, b) => b.dmg - a.dmg);
  const totalDmg = dmgEntries.reduce((sum, x) => sum + x.dmg, 0);

  const cStats = s?.combatStats || {};
  const maxCombo = Math.max(0, Number(cStats.maxCombo ?? run?.stats?.maxCombo ?? run?.combo?.best) || 0);
  const reactions = Math.max(0, Number(cStats.reactions ?? run?.stats?.reactions) || 0);
  const overdriveUses = Math.max(0, Number(cStats.overdriveUses ?? run?.stats?.overdriveUses ?? run?.overdrive?.uses) || 0);
  const hasHighlights = maxCombo > 0 || reactions > 0 || overdriveUses > 0;

  if (dmgEntries.length > 0 && totalDmg > 0) {
    const chart = h(doc, 'div', {className: 'm-dmg-chart', 'data-testid': 'damage-breakdown'}, [
      h(doc, 'div', {className: 'm-dmg-head'}, [
        h(doc, 'h3', {text: tr(api, lang, 'damageBreakdown')}),
        h(doc, 'span', {className: 'badge', text: tr(api, lang, 'totalDamage', {val: formatNum(totalDmg, lang)})}),
      ]),
    ]);
    if (hasHighlights) {
      chart.append(h(doc, 'div', {className: 'm-combat-highlights', 'data-testid': 'combat-highlights'}, [
        maxCombo > 0 ? h(doc, 'span', {className: 'm-hl-pill', text: `${tr(api, lang, 'maxComboStat')} ${maxCombo}×`}) : null,
        reactions > 0 ? h(doc, 'span', {className: 'm-hl-pill', text: `${tr(api, lang, 'reactionsStat')} ${formatNum(reactions, lang)}`}) : null,
        overdriveUses > 0 ? h(doc, 'span', {className: 'm-hl-pill', text: `${tr(api, lang, 'overdriveStat')} ${formatNum(overdriveUses, lang)}`}) : null,
      ]));
    }
    const topDmg = dmgEntries[0].dmg;
    dmgEntries.forEach((row, idx) => {
      const sk = SKILLS[row.id];
      const name = sk ? loc(sk.name, lang) : (row.id === 'wall' ? tr(api, lang, 'bastionTitle') : row.id);
      const iconId = sk ? row.id : 'reinforced_armor';
      const pctShare = (row.dmg / totalDmg) * 100;
      const barWidth = Math.max(4, Math.round((row.dmg / topDmg) * 100));
      const dps = Math.round(row.dmg / runSecs);
      const color = sk?.color || '#f2c864';
      const isMvp = idx === 0;
      chart.append(h(doc, 'div', {
        className: `m-dmg-row${isMvp ? ' is-mvp' : ''}`,
        'data-skill': row.id,
        style: `--pop-delay:${idx * 45}ms`,
      }, [
        catalogIcon(doc, iconId, 32),
        h(doc, 'div', {className: 'm-dmg-body'}, [
          h(doc, 'div', {className: 'm-dmg-top'}, [
            h(doc, 'span', {className: 'm-dmg-name-grp'}, [
              h(doc, 'strong', {text: name}),
              isMvp ? h(doc, 'span', {className: 'm-mvp-badge', text: 'MVP'}) : null,
            ]),
            h(doc, 'span', {className: 'm-dmg-val'}, [
              `${formatNum(row.dmg, lang)} (${pctShare.toFixed(1)}%) `,
              h(doc, 'small', {className: 'm-dmg-dps', text: tr(api, lang, 'dpsUnit', {val: formatNum(dps, lang)})}),
            ]),
          ]),
          h(doc, 'div', {className: 'm-dmg-track'}, [
            h(doc, 'div', {className: 'm-dmg-fill', style: `width:${barWidth}%;--bar-pct:${barWidth}%;background:${color}`}),
          ]),
        ]),
      ]));
    });
    analysis.append(chart);
  } else if (hasHighlights) {
    analysis.append(h(doc, 'div', {className: 'm-combat-highlights', 'data-testid': 'combat-highlights'}, [
      maxCombo > 0 ? h(doc, 'span', {className: 'm-hl-pill', text: `${tr(api, lang, 'maxComboStat')} ${maxCombo}×`}) : null,
      reactions > 0 ? h(doc, 'span', {className: 'm-hl-pill', text: `${tr(api, lang, 'reactionsStat')} ${formatNum(reactions, lang)}`}) : null,
      overdriveUses > 0 ? h(doc, 'span', {className: 'm-hl-pill', text: `${tr(api, lang, 'overdriveStat')} ${formatNum(overdriveUses, lang)}`}) : null,
    ]));
  }

  if(run?.systems?.supplyRecap)analysis.append(supplyReport(doc,run.systems.supplyRecap,lang));
  hero.append(overview,nextBuild,inventory,analysis,further);
  stack.append(hero);

  // Sticky Bottom Action Dock — zero-scroll immediate thumb reach above .bottom-nav on 360×640 & 390×844
  const stickyBar = h(doc, 'div', {
    className: `m-settle-sticky-bar${isWin ? ' is-victory' : ' is-defeat'}`,
    'data-testid': 'settlement-sticky-bar',
  });
  if (isWin && nextId && !trial && !mission) {
    const nextBtn = btn(ctx, {
      testid: 'btn-next-stage',
      label: tr(api, lang, 'nextStageBtn', {n: nextNum}),
      primary: true,
      className: 'm-cta-btn m-settle-primary-btn',
    });
    nextBtn.addEventListener('click', () => {
      local.stageNum = nextNum;
      local.chapterIdx = getChapterForStage(nextNum).index;
      act(ctx, 'start', {difficulty: 'normal', expedition: nextId});
    });
    stickyBar.append(nextBtn);
  } else if (!isWin && !endless) {
    const upgBtn = btn(ctx, {
      testid: 'btn-results-upgrade',
      label: tr(api, lang, 'goUpgradeBtn'),
      primary: true,
      className: 'm-cta-btn m-settle-primary-btn',
    });
    upgBtn.setAttribute('aria-haspopup','dialog');
    upgBtn.addEventListener('click', () => reviewRefit(ctx,upgBtn,stageNum));
    stickyBar.append(upgBtn);
  }

  const upgradeTotal = badges.armory + badges.skills + badges.bastion;
  const hasQuickUpgrade = isWin && upgradeTotal > 0;
  const subRow = h(doc, 'div', {className: `m-settle-subrow${hasQuickUpgrade ? ' is-3col' : ''}`});
  if (hasQuickUpgrade) {
    const targetUpgradeScreen = (badges.gearOnly || 0) > 0
      ? 'armory'
      : (badges.gems || 0) > 0
        ? 'gems'
        : (badges.skills > 0 ? 'skills' : 'bastion');
    const trainable=(badges.armorySlots||0)+(badges.skills||0)+(badges.bastion||0)>0;
    const quickUpgBtn = btn(ctx, {
      testid: 'btn-results-armory-quick',
      className: 'm-results-quick-btn',
      'aria-haspopup':trainable?'dialog':undefined,
      label:trainable?(lang==='zh'?'整备计划':'Upgrades')
        :tr(api,lang,targetUpgradeScreen==='gems'?'tabGems':'tabArmory'),
    });
    quickUpgBtn.addEventListener('click', () => trainable
      ? reviewRefit(ctx,quickUpgBtn,!mission && !trial && nextNum ? nextNum : stageNum)
      : act(ctx,'screen',{name:targetUpgradeScreen}));
    subRow.append(quickUpgBtn);
  }
  const retryBtn = btn(ctx, {testid: 'btn-replay', label: trial
    ? (lang === 'zh' ? '再战试炼' : 'Retry trial')
    : mission?(lang==='zh'?'再战行动':'Retry run')
    : tr(api, lang, 'retryStage', {n: stageNum}), primary: isWin && !nextId});
  retryBtn.addEventListener('click', () => act(ctx, 'restart'));
  const lobbyBtn = btn(ctx, {testid: 'btn-results-menu', label: tr(api, lang, 'resultsLobbyBtn')});
  lobbyBtn.addEventListener('click', () => {
    if (isWin && nextNum > 0 && !trial && !mission) {
      local.stageNum = nextNum;
      local.chapterIdx = getChapterForStage(nextNum).index;
    }
    act(ctx, 'screen', {name: 'menu'});
  });
  subRow.append(retryBtn, lobbyBtn);
  stickyBar.append(subRow);
  stack.append(stickyBar);

  root.append(stack);
}

// =========================================================================
// PERSISTENT HOST LAYERS & DEDICATED TOAST LAYER (ZERO FULL-PAGE FLICKER)
// =========================================================================
function isChildAttached(parent, child) {
  if (!parent || !child) return false;
  if (child.parentNode === parent) return true;
  if (Array.isArray(parent.children) && parent.children.includes(child)) return true;
  return false;
}

function ensureHostLayers(container, doc) {
  let st = hostStateMap.get(container);
  const screenAttached = isChildAttached(container, st?.screenHost);
  const toastAttached = isChildAttached(container, st?.toastHost);
  if (!st || !screenAttached || !toastAttached) {
    const screenHost = h(doc, 'div', {
      className: 'meta-screen-host',
      'data-testid': 'meta-screen-host',
    });
    const toastHost = h(doc, 'div', {
      className: 'meta-toast-layer',
      'data-testid': 'meta-toast-layer',
      'aria-live': 'polite',
    });
    container.replaceChildren(screenHost, toastHost);
    st = {
      screenHost,
      toastHost,
      lastRenderedScreen: st?.lastRenderedScreen ?? null,
      lastResultRunId: st?.lastResultRunId ?? null,
    };
    hostStateMap.set(container, st);
  }
  return st;
}

function renderToastLayer(ctx, toastHost) {
  if (!toastHost || typeof toastHost.replaceChildren !== 'function') return;
  const {doc, api, lang} = ctx;
  const flash = local.flash;
  if (!flash) {
    toastHost.replaceChildren();
    return;
  }

  const hasCta = Boolean(flash.ctaLabel && typeof flash.onCta === 'function');
  const toastChildren = [
    h(doc, 'span', {className: 'm-toast-text', text: flash.text}),
  ];
  if (flash.powerDelta) {
    const loss=flash.powerDelta<0;
    const amount=formatNum(Math.abs(flash.powerDelta),lang);
    toastChildren.push(h(doc, 'span', {
      className: 'm-toast-power-delta'+(loss?' is-loss':''),
      'data-testid': 'toast-power-delta',
      text: loss?(lang==='zh'?'战力 −':'PWR −')+amount:tr(api, lang, 'powerDeltaBadge', {val: amount}),
    }));
  }
  const closeToastBtn = btn(ctx, {
    testid: 'btn-toast-close',
    className: 'm-toast-close',
    label: '×',
    'aria-label': tr(api, lang, 'close'),
  });
  closeToastBtn.addEventListener('click', () => {
    local.flash = null;
    if (local.flashTimer) {
      try { clearTimeout(local.flashTimer); } catch { /* ignore */ }
      local.flashTimer = null;
    }
    renderToastLayer(ctx, toastHost);
  });
  toastChildren.push(closeToastBtn);
  if (hasCta) {
    const ctaBtn = btn(ctx, {
      testid: flash.ctaTestid || 'btn-toast-cta',
      className: 'm-mini-btn m-toast-cta btn-emerald',
      label: flash.ctaLabel,
    });
    const onCta = flash.onCta;
    ctaBtn.addEventListener('click', () => {
      local.flash = null;
      if (local.flashTimer) {
        try { clearTimeout(local.flashTimer); } catch { /* ignore */ }
        local.flashTimer = null;
      }
      renderToastLayer(ctx, toastHost);
      onCta();
    });
    toastChildren.push(ctaBtn);
  }

  let toastStyle;
  try {
    const topbarEl = doc.querySelector?.('.topbar');
    const tbRect = topbarEl?.getBoundingClientRect?.();
    if (tbRect && tbRect.height > 0 && tbRect.bottom > 0) {
      toastStyle = `top:max(calc(var(--topbar-height, 54px) + 6px), ${Math.ceil(tbRect.bottom) + 6}px)`;
    }
  } catch { /* fallback to CSS top rule */ }

  toastHost.replaceChildren(h(doc, 'div', {
    className: `m-flash m-toast-fixed is-${flash.kind || 'ok'}${hasCta ? ' has-cta' : ''}`,
    role: 'status',
    'aria-live': 'polite',
    'data-testid': 'meta-flash',
    style: toastStyle,
  }, toastChildren));
}

// =========================================================================
// ENTRYPOINT
// =========================================================================
export function renderMetaPanel(container, screen, state, profile, api) {
  if (!container || typeof container.appendChild !== 'function') return;
  const doc = container.ownerDocument || globalThis.document;
  if (!doc?.createElement) return;

  const view = SCREENS.includes(screen) ? screen : 'menu';
  if (view === 'battle') {
    const prev = hostStateMap.get(container);
    if (prev) {
      prev.lastRenderedScreen = null;
      prev.lastResultRunId = null;
    }
    local.screen = null;
    local.flash = null;
    if (local.flashTimer) {
      try { clearTimeout(local.flashTimer); } catch { /* ignore */ }
      local.flashTimer = null;
    }
    container.replaceChildren();
    return;
  }

  const hostState = ensureHostLayers(container, doc);
  const isFirstMenu = hostState.lastRenderedScreen == null && view === 'menu';
  const isScreenEnter = hostState.lastRenderedScreen !== view;

  if (local.screen !== view || isScreenEnter) {
    local.confirmAbandon = false;
    local.lobbyModal = null;
    local.partModal = null;
    local.partSpecsModalOpen = false;
    local.gemModal = null;
    local.gemStatsModalOpen = false;
    local.accountOpen = false;
    local.flash = null;
    if (local.flashTimer) {
      try { clearTimeout(local.flashTimer); } catch { /* ignore */ }
      local.flashTimer = null;
    }
    if (local.screen === 'armory' && view !== 'armory') {
      local.lastCratePull = null;
      local.animatedCratePull = null;
    }
    if (view === 'codex' && !CODEX_DATA_TABS.includes(local.codexTab)) {
      local.codexTab = 'zombies';
    }
    if (view === 'skills') {
      local.skillFilter = 'all';
    }
    local.screen = view;
  }

  // Capture scrollTop & active element BEFORE in-screen DOM update (prevents jumps & focus loss!)
  const savedScrollTop = (!isScreenEnter && 'scrollTop' in container) ? (Number(container.scrollTop) || 0) : 0;
  let focusTestId = null;
  let focusSelection = null;
  if (!isScreenEnter) {
    const activeEl = doc.activeElement;
    if (activeEl && typeof activeEl.getAttribute === 'function') {
      const insideHost = (typeof hostState.screenHost.contains === 'function' && hostState.screenHost.contains(activeEl))
        || activeEl.parentNode === hostState.screenHost;
      if (insideHost) {
        focusTestId = activeEl.getAttribute('data-testid');
        if (typeof activeEl.selectionStart === 'number') {
          focusSelection = [activeEl.selectionStart, activeEl.selectionEnd ?? activeEl.selectionStart];
        }
      }
    }
  }

  hostState.lastRenderedScreen = view;
  if (container.dataset) container.dataset.lastRenderedScreen = view;
  container.setAttribute?.('data-last-screen', view);

  const safeProfile = profile && typeof profile === 'object' ? profile : {settings: {language: 'zh'}};
  if(local.supplyReceipt && (view!=='menu'||local.supplyReceipt.profile!==safeProfile ||
      !['patrol','chests'].includes(local.lobbyModal)))local.supplyReceipt=null;
  const inspect=local.supplyInspect;
  if(inspect?.profile===safeProfile && inspect.screen===view) {
    local.supplyInspect=null;
    const {item}=inspect;
    if(view==='gems' && safeProfile.gems?.bag?.some(g=>g.id===item.id))
      local.gemModal={gemId:item.id,bucket:gemBucketOf(item),socketIdx:null};
    if(view==='armory' && safeProfile.gear?.bag?.some(g=>g.id===item.id))
      local.partModal={mode:'item',itemId:item.id};
  }
  const lang = (safeProfile.settings?.language || safeProfile.language) === 'zh' ? 'zh' : 'en';
  const metaStats = computeMetaStats(safeProfile);

  const ctx = {
    doc,
    api,
    lang,
    run: state && typeof state === 'object' ? state : null,
    profile: safeProfile,
    metaStats,
    screen: view,
    isScreenEnter,
    hostState,
    renderToast: () => renderToastLayer(ctx, hostState.toastHost),
    rerender: () => renderMetaPanel(container, view, api?.getState?.() ?? state, api?.getProfile?.() ?? safeProfile, api),
    rerenderScreen: (nextScreen) => renderMetaPanel(container, nextScreen, api?.getState?.() ?? state, api?.getProfile?.() ?? safeProfile, api),
  };

  const root = h(doc, 'div', {
    className: `meta-page${view === 'results' ? ' is-results' : ''}${isScreenEnter && !isFirstMenu ? ' is-screen-enter' : ''}${safeProfile.settings?.reducedMotion ? ' is-reduced' : ''}`,
    lang: lang === 'zh' ? 'zh-CN' : 'en',
    'data-testid': 'meta-panel',
    'data-screen': view,
    'data-lang': lang,
  });

  if (local.backupOwner && local.backupOwner !== safeProfile) {
    local.exportText = local.importText = '';
    local.backupOwner = null;
  }
  const warning = localWarning(ctx);
  if (warning) root.append(warning);
  if (isScreenEnter) {
    const camTab = view === 'menu'
      ? 'lobby'
      : view === 'gems'
        ? 'runes'
        : view === 'armory'
          ? local.armorySubTab
          : view;
    emitMenuCameraMode(api, null, camTab);
  }
  if (view === 'armory') {
    if (local.armorySubTab !== 'gear' && local.armorySubTab !== 'crates') {
      local.armorySubTab = 'gear';
    }
    if (container.dataset) container.dataset.armorySubtab = local.armorySubTab;
    container.setAttribute?.('data-armory-subtab', local.armorySubTab);
    renderArmory(ctx, root);
  }
  else if (view === 'gems') renderGemsPage(ctx, root);
  else if (view === 'skills') renderSkills(ctx, root);
  else if (view === 'bastion') renderBastion(ctx, root);
  else if (view === 'codex') renderCodex(ctx, root, false);
  else if (view === 'settings' || view === 'howto') renderCodex(ctx, root, true);
  else if (view === 'results') renderResults(ctx, root);
  else renderMenu(ctx, root);

  hostState.screenHost.replaceChildren(root);
  renderToastLayer(ctx, hostState.toastHost);

  if ('scrollTop' in container) {
    container.scrollTop = isScreenEnter ? 0 : savedScrollTop;
  }
  if (!isScreenEnter && focusTestId) {
    try {
      const target = root.querySelector?.(`[data-testid="${focusTestId}"]`);
      if (target && !target.disabled && typeof target.focus === 'function') {
        try { target.focus({preventScroll: true}); } catch { target.focus(); }
        if (focusSelection && typeof target.setSelectionRange === 'function') {
          target.setSelectionRange(focusSelection[0], focusSelection[1]);
        }
      }
    } catch { /* ignore stub DOM */ }
  }
}
