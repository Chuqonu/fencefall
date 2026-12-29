/**
 * Fencefall v9 — App Shell, Converged 3-Zone Battle HUD, Segmented 20-Wave Progress Bar
 * & Dimmed Tactical Pause Modal.
 *
 * - Non-battle screens: Slim Top App Bar (Commander Lv, Power, Coins/Diamonds/Keys,
 *   Sound, ZH/EN, Settings) + Sticky 5-Tab Bottom Navigation (`战斗/装备/技能/防线/图鉴`).
 * - Battle screen:
 *   - Converged 3-Zone Top Bar:
 *     - Left: Crisp Stage Pill (`第 5 关` / `S5`)
 *     - Center: Segmented 20-Wave Progress Bar with Wave 10 & Wave 20 Boss SVG skull markers,
 *       compact `W{cur}/20` label, and subtle remaining count
 *     - Right: `>= 44px` Speed Cycle (`1×/2×/3×`) + Pause (`⏸`)
 *     - ZERO duplicate visual Wall HP bar in the top HUD (Wall HP lives cleanly below the Hero
 *       on the battle canvas; a lightweight `sr-only` mirror keeps accessibility synced)
 *   - Run XP Strip with anti-backward-shrink `.is-resetting`, `.is-level-flash` burst,
 *     and GPU-composited `transform: scaleX(...)` fills.
 *   - Dimmed Tactical Pause Overlay Modal (`pause-modal`) with Resume, Speed, Sound,
 *     Restart, and Return to Lobby (`btn-fight-menu`).
 *   - Upper-Left Vertical 5-Slot Skill Rail + Lower-Right Overdrive Button (`.is-just-ready` flash).
 *   - 10Hz HUD text throttling & zero per-frame `enemies.filter` allocations.
 */
import {createSupplySignals,rematchCue} from './rematch-field.js';
import {getRematchSpec,getRematchStatus,REMATCH_ITEMS} from '../systems/rematch.js';
import {supplyToast,supplyReport,supplyLabel} from './auto-supply.js';
import {canAutoSupply,autoSupplyOn} from '../systems/auto-supply.js';
import {bossPortrait} from '../render/boss-portraits.js';
import {ARENA, MAX_ACTIVE_SKILLS, WAVES_PER_STAGE} from '../shared.js';
import {unstagePoint} from '../render/viewport.js';
import {CAMERA_3D, unprojectScreen} from '../render/camera3d.js';
import {ENEMIES, getEnemyResists, getEnemyWeaknesses} from '../data/enemies.js';
import {SKILLS, getCard} from '../data/skills.js';
import {getStageSpec, stageNumber} from '../data/expeditions.js';
import {createAimMap,mapAimPoint} from './aim-map.js';
import {createLaneKeys,signalHint} from './lane-aim.js';
import {readEndlessLane} from '../data/frontier-signals.js';
import {getFrontierTrial} from '../data/frontier.js';
import {getFrontierCue, getFrontierObjective} from '../systems/frontier.js';
import {DOCTRINES, getDoctrineProgress} from '../systems/doctrines.js';
import {computeMetaStats, getActionableBadges} from '../systems/progression.js';
import {catalogIcon, currencyIcon, dockIcon, navIcon, turretAvatarIcon} from './icons.js';
import {formatNum, localize, t as translate} from '../i18n.js';
import {confirmRunReplacement} from './controls.js';
import {trackedFeat,trialStatus,trialHud,exceeded} from './trial-goals.js';
import {readCssPalette, triggerHaptic} from '../motion.js';

const CYCLE_SPEEDS = [1, 2, 3];
const SCREEN_NAMES = ['menu', 'battle', 'armory', 'gems', 'skills', 'bastion', 'codex', 'settings', 'howto', 'results'];
const HUD_TEXT_THROTTLE_MS = 100;

const BOTTOM_TABS = Object.freeze([
  {name: 'menu', screen: 'menu', icon: 'battle', en: 'BATTLE', zh: '战斗', labelKey: 'tabBattle'},
  {name: 'armory', screen: 'armory', icon: 'gear', en: 'PARTS', zh: '部件', labelKey: 'tabArmory'},
  {name: 'gems', screen: 'gems', icon: 'runes', en: 'GEMS', zh: '宝石', labelKey: 'tabGems'},
  {name: 'skills', screen: 'skills', icon: 'skills', en: 'SKILLS', zh: '技能', labelKey: 'tabSkills'},
  {name: 'codex', screen: 'codex', icon: 'codex', en: 'CODEX', zh: '图鉴', labelKey: 'tabCodex'},
]);


const SCREEN_CAMERA_MODE = Object.freeze({
  menu: 'lobby',
  armory: 'gear',
  gems: 'runes',
  skills: 'skills',
  bastion: 'bastion',
  codex: 'codex',
  settings: 'codex',
  howto: 'codex',
  results: 'results',
  battle: 'battle',
});

/**
 * Safely notifies an optional live 3D renderer of the active out-of-battle tab
 * or battle mode so the Bastion camera can frame open sightlines smoothly.
 */
export function emitMenuCameraMode(api, canvas, mode) {
  const nextMode = String(mode || 'lobby');
  try {
    if (typeof api?.setMenuCameraMode === 'function') {
      api.setMenuCameraMode(nextMode);
      return true;
    }
    const renderer = (typeof api?.getRenderer === 'function' ? api.getRenderer() : null)
      || api?.renderer
      || canvas?.__ffRenderer
      || globalThis.__ffRenderer;
    if (typeof renderer?.setMenuCameraMode === 'function') {
      renderer.setMenuCameraMode(nextMode);
      return true;
    }
  } catch { /* optional renderer camera hook */ }
  return false;
}

export function mountShell(root, api) {
  if (!root || typeof root.appendChild !== 'function') {
    throw new Error('mountShell requires a root element');
  }
  if (!api || typeof api.act !== 'function') {
    throw new Error('mountShell requires an api');
  }

  const doc = root.ownerDocument || globalThis.document;
  try {
    const themeMeta = doc?.querySelector?.('meta[name="theme-color"]');
    if (themeMeta && typeof themeMeta.setAttribute === 'function') {
      themeMeta.setAttribute('content', '#0d1014');
    }
  } catch { /* ignore headless DOM stubs */ }
  const palette = readCssPalette(doc);
  const bossBarColors = [
    palette.danger,
    palette.elements.fire,
    palette.gold,
    palette.emerald,
    palette.cyan,
    palette.violet,
    palette.magenta,
    palette.elements.electric,
  ];
  const bossTrackFallbackBg = palette.surface1;

  const shell = el(doc, 'div', {class: 'shell', 'data-testid': 'shell-root'});

  // =========================================================================
  // 1. NON-BATTLE TOP APP BAR (Left: Avatar + LV + Core Stats | Right: Currencies + Settings)
  // =========================================================================
  const topbar = el(doc, 'header', {class: 'topbar', 'data-testid': 'topbar'});
  const titleNode = el(doc, 'h1', {class: 'sr-only', 'data-testid': 'title'});
  const cmdLvNode = el(doc, 'span', {class: 'top-cmd-lv', 'data-testid': 'topbar-cmd-lv', text: 'LV.1'});
  const powerKeyNode = el(doc, 'span', {class: 'top-power-k', text: 'PWR'});
  const powerValNode = el(doc, 'strong', {class: 'top-power-val', 'data-testid': 'topbar-power', text: '0'});
  const topAtkNode = el(doc, 'span', {class: 'top-stat-item', 'data-testid': 'topbar-atk', text: 'ATK 0'});
  const topHpNode = el(doc, 'span', {class: 'top-stat-item', 'data-testid': 'topbar-hp', text: 'HP 0'});

  const brand = el(doc, 'div', {class: 'brand', 'data-testid': 'topbar-profile'}, [
    titleNode,
    el(doc, 'div', {class: 'brand-crest', 'aria-hidden': 'true'}, [turretAvatarIcon(doc, 36)]),
    el(doc, 'div', {class: 'brand-copy'}, [
      el(doc, 'div', {class: 'brand-main-row'}, [
        cmdLvNode,
        el(doc, 'span', {class: 'top-power-chip'}, [powerKeyNode, powerValNode]),
      ]),
      el(doc, 'div', {class: 'brand-sub-row'}, [
        topAtkNode,
        el(doc, 'span', {class: 'top-stat-dot', text: '·', 'aria-hidden': 'true'}),
        topHpNode,
      ]),
    ]),
  ]);

  const coinCodeNode = el(doc, 'span', {class: 'top-res-code', text: 'CR:'});
  const diaCodeNode = el(doc, 'span', {class: 'top-res-code', text: 'EN:'});
  const keyCodeNode = el(doc, 'span', {class: 'top-res-code', text: 'KEY:'});
  const coinVal = el(doc, 'strong', {'data-testid': 'topbar-currency-value'});
  const diaVal = el(doc, 'strong', {'data-testid': 'topbar-diamonds-value'});
  const keyVal = el(doc, 'strong', {'data-testid': 'topbar-keys-value'});

  const diaChip = el(doc, 'span', {class: 'top-chip is-dia', 'data-testid': 'topbar-diamonds'}, [
    currencyIcon(doc, 'diamonds', 13),
    el(doc, 'span', {class: 'top-chip-txt'}, [diaCodeNode, diaVal]),
  ]);
  const currenciesBar = el(doc, 'div', {class: 'top-currencies'}, [
    el(doc, 'span', {class: 'top-chip is-coin', 'data-testid': 'topbar-currency'}, [
      currencyIcon(doc, 'coins', 13),
      el(doc, 'span', {class: 'top-chip-txt'}, [coinCodeNode, coinVal]),
    ]),
    diaChip,
    el(doc, 'span', {class: 'top-chip is-key', 'data-testid': 'topbar-keys'}, [
      currencyIcon(doc, 'keys', 13),
      el(doc, 'span', {class: 'top-chip-txt'}, [keyCodeNode, keyVal]),
    ]),
  ]);

  const settingsBtn = controlButton(doc, 'btn-topbar-settings', 'screen');
  settingsBtn.className = 'btn icon-btn top-settings-btn';
  settingsBtn.dataset.name = 'settings';
  settingsBtn.append(navIcon(doc, 'settings', 16));

  const tools = el(doc, 'div', {class: 'top-tools ff-bracket', 'data-testid': 'topbar-resource-hud'}, [
    currenciesBar,
    settingsBtn,
  ]);
  topbar.append(brand, tools);

  // =========================================================================
  // 2. BATTLE STAGE & DUAL-CANVAS (WebGL2 3D + 2D Retina HUD Overlay)
  // =========================================================================
  const body = el(doc, 'div', {class: 'shell-body'});
  const fieldSlot = el(doc, 'div', {class: 'field-slot'});
  const fieldFrame = el(doc, 'div', {class: 'field-frame', 'data-testid': 'field-frame'});
  const canvas = el(doc, 'canvas', {
    class: 'field',
    id: 'ff-canvas',
    'data-testid': 'field-canvas',
    tabindex: '0',
  });
  canvas.width = ARENA.width;
  canvas.height = ARENA.height;
  const hudCanvas = el(doc, 'canvas', {
    class: 'field-hud',
    id: 'ff-hud-canvas',
    'data-testid': 'field-hud-canvas',
    'aria-hidden': 'true',
  });
  hudCanvas.width = ARENA.width;
  hudCanvas.height = ARENA.height;
  const fieldHelp = el(doc, 'p', {class: 'sr-only', id: 'ff-field-help'});
  canvas.setAttribute('aria-describedby', 'ff-field-help');
  fieldFrame.append(canvas, hudCanvas, fieldHelp);
  fieldSlot.append(fieldFrame);

  const panelRoot = el(doc, 'div', {
    class: 'panel-root',
    id: 'ff-panel',
    'data-ui': 'panel',
    'data-testid': 'panel-root',
  });
  const panelWrap = el(doc, 'div', {class: 'panel-wrap'}, [panelRoot]);
  body.append(fieldSlot, panelWrap);

  // =========================================================================
  // 3. CONVERGED 3-ZONE TOP BATTLE HUD + SEGMENTED 20-WAVE BAR + BOSS BANNER
  // =========================================================================
  const hud = el(doc, 'header', {class: 'hud battle-top', 'data-testid': 'hud'});

  // Zone 1 (Left): Crisp Stage Pill
  const stageChip = el(doc, 'span', {class: 'hud-stage-pill', 'data-testid': 'hud-stage'});

  // Zone 2 (Center): Segmented 20-Wave Progress Bar + Boss 10/20 SVG Markers
  const waveValue = el(doc, 'strong', {class: 'hud-wave-val', 'data-testid': 'hud-wave-value'});
  const remainValue = el(doc, 'span', {class: 'hud-rem-val', 'data-testid': 'hud-enemies-left'});
  const waveSegments = [];
  let waveFinalBossIcoWrap = null;
  const waveSegsTrack = el(doc, 'div', {class: 'hud-wave-segs', 'aria-hidden': 'true'});
  for (let w = 1; w <= WAVES_PER_STAGE; w += 1) {
    const isMidMilestone = w === 10;
    const isFinalMilestone = w === WAVES_PER_STAGE;
    const segChildren = [];
    if (isMidMilestone) {
      // Wave 10 is an Elite Surge milestone (not a Boss): render tactical star/bolt marker instead of fake boss skull
      segChildren.push(el(doc, 'span', {class: 'hud-wave-boss-ico is-elite-ico'}, [
        navIcon(doc, 'synergy', 9),
      ]));
    } else if (isFinalMilestone) {
      waveFinalBossIcoWrap = el(doc, 'span', {class: 'hud-wave-boss-ico'}, [
        navIcon(doc, 'boss_skull', 10),
      ]);
      segChildren.push(waveFinalBossIcoWrap);
    }
    const seg = el(doc, 'span', {
      class: `hud-wave-seg is-upcoming${isMidMilestone ? ' is-boss-mark is-mid-boss' : ''}${isFinalMilestone ? ' is-boss-mark is-final-boss' : ''}`,
      'data-wave': String(w),
    }, segChildren);
    waveSegsTrack.append(seg);
    waveSegments.push(seg);
  }
  const waveProgress = el(doc, 'div', {class: 'hud-wave-prog', 'data-testid': 'hud-wave-progress'}, [
    el(doc, 'div', {class: 'hud-wave-meta'}, [waveValue, remainValue]),
    waveSegsTrack,
  ]);

  // Zone 3 (Right): Low-frequency Pause control only (Speed moved to lower thumb reach!)
  const speedButton = controlButton(doc, 'btn-speed-cycle', 'speedCycle');
  speedButton.className = 'btn hud-ctrl-btn is-speed is-thumb-speed';
  speedButton.setAttribute('data-thumb-zone', 'lower-right');
  speedButton.hidden = true;
  const pauseButton = controlButton(doc, 'btn-pause', 'pause');
  pauseButton.className = 'btn hud-ctrl-btn is-pause';

  const hudRow1 = el(doc, 'div', {class: 'hud-row-main'}, [
    el(doc, 'div', {class: 'hud-left'}, [stageChip]),
    el(doc, 'div', {class: 'hud-center'}, [waveProgress]),
    el(doc, 'div', {class: 'hud-right'}, [pauseButton]),
  ]);

  // Wide screens also surface this accessible reading away from the field.
  const fenceLabel = el(doc, 'span', {class:'ff-wall-label'});
  const fenceValue = el(doc, 'span', {'data-testid': 'hud-fence-value'});
  const fenceFill = el(doc, 'span', {class: 'meter-fill'});
  const fenceSrMirror = el(doc, 'div', {class: 'sr-only hud-wall-sr', 'data-testid': 'hud-fence'}, [
    fenceLabel, fenceValue,
    fenceFill,
  ]);
  const immunityText = el(doc, 'span');
  const immunityBadge = el(doc, 'span', {
    class: 'sr-only hud-aegis-sr',
    'data-testid': 'hud-wall-immunity',
    hidden: true,
  }, [navIcon(doc, 'shield', 12), immunityText]);

  // Run XP Strip (GPU scaleX + anti-backward-shrink reset + level-up white burst)
  const xpLabel = el(doc, 'span', {class: 'xp-lv-pill', 'data-testid': 'hud-xp-level', text: 'Lv.1'});
  const xpFill = el(doc, 'div', {class: 'meter-fill is-xp'});
  const xpValue = el(doc, 'strong', {class: 'xp-val-text', 'data-testid': 'hud-xp-value'});
  const manualAimPill = el(doc, 'span', {class: 'hud-aim-pill', 'data-testid': 'hud-manual-aim', hidden: true});
  const xpStrip = el(doc, 'div', {class: 'xp-strip', 'data-testid': 'hud-xp'}, [
    xpLabel,
    el(doc, 'div', {class: 'meter-track is-xp-track'}, [xpFill]),
    xpValue,
    manualAimPill,
  ]);

  // Top Boss HP Banner (appears during Boss Wave 20)
  const bossIconHost = el(doc, 'span', {class: 'boss-banner-icon'});
  const bossNameNode = el(doc, 'strong', {class: 'boss-banner-name', 'data-testid': 'boss-name'});
  const bossTierNode = el(doc, 'span', {class: 'boss-tier-badge'});
  const bossBarsCountNode = el(doc, 'span', {class: 'boss-bars-count', 'data-testid': 'boss-bars-count'});
  const bossHpTextNode = el(doc, 'span', {class: 'boss-hp-text', 'data-testid': 'boss-hp-text'});
  const bossTrackUnder = el(doc, 'div', {class: 'boss-bar-under'});
  const bossTrackFill = el(doc, 'div', {class: 'boss-bar-fill'});
  const bossTagsRow = el(doc, 'div', {class: 'boss-tags-row', 'data-testid': 'boss-tags'});
  const bossBanner = el(doc, 'div', {class: 'boss-banner', 'data-testid': 'hud-boss-banner', hidden: true}, [
    bossIconHost,
    el(doc, 'div', {class: 'boss-banner-body'}, [
      el(doc, 'div', {class: 'boss-banner-head'}, [
        bossNameNode,
        bossTierNode,
        bossHpTextNode,
        bossBarsCountNode,
      ]),
      el(doc, 'div', {class: 'boss-bar-track'}, [bossTrackUnder, bossTrackFill]),
      bossTagsRow,
    ]),
  ]);

  const phaseBadgeNode = el(doc, 'span', {class: 'badge hud-phase-pill', 'data-testid': 'hud-phase', hidden: true});
  const messageNode = el(doc, 'p', {class: 'hud-message', 'data-testid': 'hud-message'});
  const liveNode = el(doc, 'p', {class: 'sr-only', 'aria-live': 'polite', 'data-testid': 'hud-live'});

  const signalAnnouncement=el(doc,'span',{class:'sr-only','aria-live':'assertive','aria-atomic':'true',
    'data-testid':'salvo-announcement'});
  const medalText = el(doc, 'span', {class: 'ff-hud-medal', 'data-testid': 'hud-medal', hidden: true});
  const cueTitle = el(doc, 'strong');
  const cueHint = el(doc, 'span');
  const cueBar = el(doc, 'i');
  const cueBox = el(doc, 'div', {class: 'ff-hud-cue', 'data-testid': 'hud-frontier', hidden: true},
    [cueTitle, cueHint, cueBar]);
  const signals = el(doc, 'div', {class: 'ff-signals'}, [medalText, cueBox]);
  hud.append(hudRow1, xpStrip, bossBanner, signals, phaseBadgeNode, messageNode, fenceSrMirror, immunityBadge, liveNode,signalAnnouncement);

  // =========================================================================
  // 3b. DIMMED TACTICAL PAUSE OVERLAY MODAL
  // =========================================================================
  const pauseBackdrop = el(doc, 'div', {class: 'ff-pause-backdrop', 'aria-hidden': 'true'});
  const pauseTitleNode = el(doc, 'h2', {class: 'ff-pause-title', 'data-testid': 'pause-title'});
  const pauseMetaNode = el(doc, 'span', {class: 'ff-pause-meta', 'data-testid': 'pause-meta'});

  const pauseResumeBtn = controlButton(doc, 'btn-pause-resume', 'resume');
  pauseResumeBtn.className = 'btn btn-primary ff-pause-btn is-resume';
  const pauseResumeText = el(doc, 'span');
  pauseResumeBtn.append(navIcon(doc, 'play', 16), pauseResumeText);

  const pauseSpeedBtn = controlButton(doc, 'btn-pause-speed', 'speedCycle');
  pauseSpeedBtn.className = 'btn ff-pause-btn is-speed';
  const pauseSpeedLabel = el(doc, 'span', {class: 'ff-pause-btn-k'});
  const pauseSpeedVal = el(doc, 'strong', {class: 'ff-pause-btn-v'});
  pauseSpeedBtn.append(pauseSpeedLabel, pauseSpeedVal);

  const pauseSoundBtn = controlButton(doc, 'btn-pause-sound', 'sound');
  pauseSoundBtn.className = 'btn ff-pause-btn is-sound';
  const pauseSoundIconHost = el(doc, 'span', {class: 'ff-pause-ico'});
  const pauseSoundLabel = el(doc, 'span', {class: 'ff-pause-btn-k'});
  const pauseSoundVal = el(doc, 'strong', {class: 'ff-pause-btn-v'});
  pauseSoundBtn.append(pauseSoundIconHost, pauseSoundLabel, pauseSoundVal);

  const pauseRestartBtn = controlButton(doc, 'btn-pause-restart', 'restart');
  pauseRestartBtn.className = 'btn ff-pause-btn is-restart';
  const pauseRestartText = el(doc, 'span');
  pauseRestartBtn.append(navIcon(doc, 'reroll', 15), pauseRestartText);

  const menuButton = controlButton(doc, 'btn-fight-menu', 'screen');
  menuButton.className = 'btn ff-pause-btn is-exit';
  menuButton.dataset.name = 'menu';
  const menuButtonText = el(doc, 'span');
  menuButton.append(navIcon(doc, 'menu', 15), menuButtonText);

  const pauseGoals = el(doc, 'div', {class: 'ff-pause-goals', 'data-testid': 'pause-goals', hidden: true});
  const focusTrialBtn=controlButton(doc,'btn-trial-switch','focusTrial');
  focusTrialBtn.className='btn ff-pause-btn is-focus-trial';
  focusTrialBtn.hidden=true;
  const supplyToggle=controlButton(doc,'btn-pause-supply','autoSupply');
  supplyToggle.className='btn ff-pause-btn ff-auto-next';
  supplyToggle.hidden=true;
  const supplyHistory=el(doc,'div',{class:'ff-supply-history',hidden:true});
  const supplyHeading=el(doc,'strong');
  const supplyDetail=el(doc,'small');
  const supplyNotice=el(doc,'aside',{class:'ff-auto-notice','data-testid':'hud-auto-drop',
    role:'status','aria-live':'polite',hidden:true},[supplyHeading,supplyDetail]);
  let latestSupply=null,receiptLanguage='';
  const pauseCard = el(doc, 'div', {class: 'ff-pause-card'}, [
    el(doc, 'div', {class: 'ff-pause-head'}, [pauseTitleNode, pauseMetaNode]),
    pauseGoals,
    focusTrialBtn,
    pauseResumeBtn,
    el(doc, 'div', {class: 'ff-pause-row'}, [pauseSpeedBtn, pauseSoundBtn]),
    supplyToggle,
    el(doc, 'div', {class: 'ff-pause-actions'}, [pauseRestartBtn, menuButton]),
    supplyHistory,
  ]);

  const pauseModal = el(doc, 'div', {
    class: 'ff-pause-modal',
    'data-testid': 'pause-modal',
    role: 'dialog',
    'aria-modal': 'true',
    hidden: true,
  }, [pauseBackdrop, pauseCard]);

  // =========================================================================
  // 4. UPPER-LEFT VERTICAL 5-SLOT LIVE SKILL BAR (Slot 0 Gun + 4 Active Skills)
  // =========================================================================
  const skillBar = el(doc, 'footer', {class: 'skill-bar', 'data-testid': 'hud-skill-bar'});

  // Slot 0: Primary Gun (clickable to toggle Gunner Inspector)
  const gunIconHost = el(doc, 'span', {class: 'sk-slot-icon'}, [catalogIcon(doc, 'gun', 24)]);
  const gunElemBadge = el(doc, 'span', {class: 'sk-elem-badge', 'data-testid': 'hud-gun-elem'});
  const gunMagText = el(doc, 'span', {class: 'sk-slot-sub', 'data-testid': 'hud-gun-mag'});
  const gunReloadBar = el(doc, 'span', {class: 'sk-reload-fill'});
  const gunSlotBtn = controlButton(doc, 'hud-skill-slot-0', 'inspectGun');
  gunSlotBtn.className = 'sk-slot is-gun';
  gunSlotBtn.append(
    gunIconHost,
    gunElemBadge,
    gunMagText,
    el(doc, 'span', {class: 'sk-reload-track'}, [gunReloadBar]),
  );
  skillBar.append(gunSlotBtn);

  // Slots 1..4: Active Skills with Conic Cooldown Ring & Rank Badge
  const activeSlots = [];
  for (let i = 0; i < MAX_ACTIVE_SKILLS; i += 1) {
    const iconHost = el(doc, 'span', {class: 'sk-slot-icon'}, [
      el(doc, 'span', {class: 'sk-empty-plus', text: '+'}),
    ]);
    const cdSweep = el(doc, 'span', {class: 'sk-cd-sweep', hidden: true});
    const cdPill = el(doc, 'span', {class: 'sk-cd-pill'});
    const cdText = el(doc, 'span', {class: 'sk-cd-text', hidden: true}, [cdPill]);
    const rankBadge = el(doc, 'span', {class: 'sk-rank-badge', hidden: true});
    const nameLabel = el(doc, 'span', {class: 'sk-slot-sub'});
    const slotEl = el(doc, 'div', {
      class: 'sk-slot is-empty',
      'data-testid': `hud-skill-slot-${i + 1}`,
    }, [iconHost, cdSweep, cdText, rankBadge, nameLabel]);
    skillBar.append(slotEl);
    activeSlots.push({slotEl, iconHost, cdSweep, cdText, cdPill, rankBadge, nameLabel, renderedSkillId: ''});
  }

  // =========================================================================
  // 4b. FEVER OVERDRIVE TRIGGER BUTTON, HIDDEN FTUE COMPAT NODE & DESKTOP SIDE-WING
  // =========================================================================
  const overdriveFill = el(doc, 'span', {class: 'overdrive-fill'});
  const overdriveLabel = el(doc, 'span', {class: 'overdrive-label'});
  const overdrivePct = el(doc, 'span', {class: 'overdrive-pct'});
  const overdriveBtn = controlButton(doc, 'btn-overdrive', 'triggerOverdrive');
  overdriveBtn.className = 'btn overdrive-btn is-charging';
  overdriveBtn.hidden = true;
  overdriveBtn.append(
    overdriveFill,
    el(doc, 'span', {class: 'overdrive-content'}, [overdriveLabel, overdrivePct]),
  );

  // Superseded in v9 by canvas drag-hand tutorial & reticle `+15% Crit` badge;
  // kept hidden gracefully in DOM for backwards compatibility.
  const ftueCoachText = el(doc, 'span', {class: 'ftue-coach-text'});
  const ftueDismissBtn = controlButton(doc, 'btn-dismiss-hint', 'dismissHint');
  ftueDismissBtn.className = 'btn ftue-coach-close';
  ftueDismissBtn.textContent = '×';
  const ftueCoach = el(doc, 'div', {
    class: 'ftue-coach',
    'data-testid': 'ftue-coach',
    role: 'status',
    hidden: true,
  }, [ftueCoachText, ftueDismissBtn]);
  ftueCoach.inert = true;

  const dswTitle = el(doc, 'h2', {class: 'dsw-title'});
  const dswStage = el(doc, 'span', {class: 'dsw-stage'});
  const dswStatWaveK = el(doc, 'span', {class: 'dsw-stat-k'});
  const dswStatWaveV = el(doc, 'strong', {class: 'dsw-stat-v', 'data-testid': 'dsw-wave'});
  const dswStatKillsK = el(doc, 'span', {class: 'dsw-stat-k'});
  const dswStatKillsV = el(doc, 'strong', {class: 'dsw-stat-v', 'data-testid': 'dsw-kills'});
  const dswStatComboK = el(doc, 'span', {class: 'dsw-stat-k'});
  const dswStatComboV = el(doc, 'strong', {class: 'dsw-stat-v', 'data-testid': 'dsw-combo'});
  const dswStatOdK = el(doc, 'span', {class: 'dsw-stat-k'});
  const dswStatOdV = el(doc, 'strong', {class: 'dsw-stat-v', 'data-testid': 'dsw-overdrive'});
  const dswStatReactK = el(doc, 'span', {class: 'dsw-stat-k'});
  const dswStatReactV = el(doc, 'strong', {class: 'dsw-stat-v', 'data-testid': 'dsw-reactions'});
  const dswStatLvK = el(doc, 'span', {class: 'dsw-stat-k'});
  const dswStatLvV = el(doc, 'strong', {class: 'dsw-stat-v', 'data-testid': 'dsw-level'});
  const dswBuildTitle = el(doc, 'h3', {class: 'dsw-sec-title'});
  const dswGunElemPill = el(doc, 'span', {class: 'dsw-elem-pill'});
  const dswGunMag = el(doc, 'span', {class: 'dsw-gun-mag'});
  const dswSkillsList = el(doc, 'div', {class: 'dsw-skills-list'});
  const dswHotkeysTitle = el(doc, 'h3', {class: 'dsw-sec-title'});
  const dswHotkeyList = el(doc, 'ul', {class: 'dsw-hotkey-list'});
  const desktopSideWing = el(doc, 'aside', {
    class: 'desktop-side-wing',
    'data-testid': 'desktop-side-wing',
    hidden: true,
  }, [
    el(doc, 'div', {class: 'dsw-head'}, [dswTitle, dswStage]),
    el(doc, 'section', {class: 'dsw-section'}, [
      el(doc, 'div', {class: 'dsw-telemetry-grid'}, [
        el(doc, 'div', {class: 'dsw-stat'}, [dswStatWaveK, dswStatWaveV]),
        el(doc, 'div', {class: 'dsw-stat'}, [dswStatKillsK, dswStatKillsV]),
        el(doc, 'div', {class: 'dsw-stat'}, [dswStatComboK, dswStatComboV]),
        el(doc, 'div', {class: 'dsw-stat'}, [dswStatOdK, dswStatOdV]),
        el(doc, 'div', {class: 'dsw-stat'}, [dswStatReactK, dswStatReactV]),
        el(doc, 'div', {class: 'dsw-stat'}, [dswStatLvK, dswStatLvV]),
      ]),
    ]),
    el(doc, 'section', {class: 'dsw-section'}, [
      dswBuildTitle,
      el(doc, 'div', {class: 'dsw-gun-row'}, [dswGunElemPill, dswGunMag]),
      dswSkillsList,
    ]),
    el(doc, 'section', {class: 'dsw-section'}, [
      dswHotkeysTitle,
      dswHotkeyList,
    ]),
  ]);

  // =========================================================================
  // 5. NON-BATTLE 5-TAB STICKY BOTTOM NAVIGATION
  // =========================================================================
  const bottomNav = el(doc, 'nav', {class: 'bottom-nav', 'data-testid': 'screen-nav'});
  const screenButtons = new Map();
  for (const tab of BOTTOM_TABS) {
    const button = controlButton(doc, `btn-screen-${tab.name}`, 'screen');
    button.className = 'tab-btn';
    button.dataset.name = tab.screen;
    if (tab.subtab) button.dataset.subtab = tab.subtab;
    const iconWrap = el(doc, 'span', {class: 'tab-icon'}, [dockIcon(doc, tab.icon, 19)]);
    const dot = el(doc, 'span', {class: 'tab-dot', hidden: true});
    const countPill = el(doc, 'span', {
      class: 'tab-count',
      'data-testid': `tab-badge-${tab.name}`,
      hidden: true,
    });
    iconWrap.append(dot, countPill);
    const labelNode = el(doc, 'span', {class: 'tab-label'});
    const activeBar = el(doc, 'span', {class: 'tab-active-bar', 'aria-hidden': 'true'});
    button.append(iconWrap, labelNode, activeBar);
    bottomNav.append(button);
    screenButtons.set(tab.name, {button, labelNode, dot, countPill, tab});
  }

  const overlayRoot = el(doc, 'div', {
    class: 'overlay-root',
    id: 'ff-overlay',
    'data-ui': 'overlay',
    'data-testid': 'overlay-root',
  });
  const menuRoot = el(doc, 'div', {
    class: 'menu-root',
    id: 'ff-menu',
    'data-ui': 'menu',
    'data-testid': 'menu-root',
  });

  // The last tap on Overdrive can arrive just after victory. Its old
  // coordinates overlap the codex tab on tall phones. Keep the screen visible
  // and keyboard-accessible while absorbing only this short pointer spill.
  const gestureGuard = el(doc,'div',{
    class:'ff-transition-guard',hidden:true,'aria-hidden':'true','data-testid':'transition-guard',
  });
  gestureGuard.addEventListener('pointerdown',event=>event.preventDefault());
  const aimMap=createAimMap(doc);
  const supplySignals=createSupplySignals(doc,fieldFrame,canvas);
  shell.append(
    topbar,
    body,
    hud,
    speedButton,
    overdriveBtn,
    ftueCoach,
    skillBar,
    aimMap.root,
    supplyNotice,
    desktopSideWing,
    pauseModal,
    overlayRoot,
    menuRoot,
    bottomNav,
    gestureGuard,
  );
  root.replaceChildren(shell);

  // =========================================================================
  // RUNTIME STATE, TIMERS, MANUAL AIM & LAYOUT CACHE
  // =========================================================================
  let dead = false;
  let pointerState = null;
  let lastCriticalKey = '';
  let lastMenuKey = '';
  let lastFastKey = '';
  let lastPaint = 0;
  let lastTextPaint = -HUD_TEXT_THROTTLE_MS;
  let lastBossId = '';
  let lastCameraMode = '';
  let lastOdPctCss = '';
  let lastDswLang = '';
  let lastDswSkillsKey = '';
  let lastRunId = '';
  let lastXpLevel = -1;
  let lastWaveNum = -1;
  let lastOdReady = false;
  let timer = 0;
  let xpResetRaf = 0;
  const activeTimers = new Set();

  const layoutCache = {
    topbarHeight: -1,
    dockHeight: -1,
    boardLeft: -1,
    boardWidth: -1,
    boardTop: -1,
    boardHeight: -1,
  };
  let layoutDirty = true;
  let lastLayoutMode = '';
  let lastScreen = 'menu';
  let guardSequence=0;
  let wasPlaying=false;
  function protectTransitionInput(duration) {
    const id=++guardSequence;
    gestureGuard.hidden=false;
    const start=()=>{
      if (dead || guardSequence!==id) return;
      scheduleTimer(()=>{ if (guardSequence===id) gestureGuard.hidden=true; },duration);
    };
    // Count from the next render opportunity. A slow transition or shader
    // compile should not consume the guard before the page becomes visible.
    if (typeof win?.requestAnimationFrame==='function') win.requestAnimationFrame(start);
    else start();
  }
  let resizeRaf = 0;

  function scheduleTimer(fn, ms) {
    if (dead) return;
    const id = setTimeout(() => {
      activeTimers.delete(id);
      if (!dead) fn();
    }, ms);
    if (id && typeof id.unref === 'function') id.unref();
    activeTimers.add(id);
  }

  function isTerminalPhase(phase) {
    return phase === 'victory' || phase === 'defeat' || phase === 'abandon';
  }

  function clientToArena(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    const fit = Math.min(rect.width / ARENA.width, rect.height / ARENA.height);
    if (!(fit > 0)) return null;
    const destW = ARENA.width * fit;
    const destH = ARENA.height * fit;
    const offsetX = (rect.width - destW) / 2;
    const offsetY = (rect.height - destH) / 2;
    const rawSx = (clientX - rect.left - offsetX) / fit;
    const rawSy = (clientY - rect.top - offsetY) / fit;
    const {sx:adjSx,sy:adjSy}=unstagePoint(rawSx,rawSy,canvas.__ffCameraTransform);
    const sx = Math.max(0, Math.min(ARENA.width, adjSx));
    const sy = Math.max(0, Math.min(ARENA.height, adjSy));
    const mapped = unprojectScreen(sx, sy);
    if (sy <= CAMERA_3D.parapetTopY) {
      return {
        x: Math.round(Math.max(0, Math.min(ARENA.width, mapped.wx))),
        y: Math.round(Math.max(0, Math.min(ARENA.fenceY, mapped.wy))),
        sx,
        sy,
      };
    }
    return {
      x: Math.round(Math.max(0, Math.min(ARENA.width, mapped.wx))),
      y: Math.round(Math.max(0, Math.min(ARENA.height, mapped.wy))),
      sx,
      sy,
    };
  }

  function isOverlayBlocking(state) {
    if (!state) return true;
    if (state.phase === 'draft' || state.phase === 'roulette') return true;
    if (state.eliteRoulette && !state.eliteRoulette.resolved) return true;
    return false;
  }

  function maybeDismissHint() {
    const prof = readProfile();
    if (prof && prof.hintDismissed !== true) {
      api.act('dismissHint');
    }
  }

  function measureLayout(screen) {
    if (dead) return;
    const menuOpen = screen !== 'battle';
    const topEl = menuOpen ? topbar : hud;

    // Batch ALL DOM geometry reads before any style writes (zero forced layout thrashing)
    const topH = Math.ceil((typeof topEl.getBoundingClientRect === 'function' ? topEl.getBoundingClientRect().height : 0) || topEl.offsetHeight || 0);
    const dockH = menuOpen
      ? Math.ceil((typeof bottomNav.getBoundingClientRect === 'function' ? bottomNav.getBoundingClientRect().height : 0) || bottomNav.offsetHeight || 0)
      : 0;
    const frameBox = !menuOpen && typeof fieldFrame.getBoundingClientRect === 'function' ? fieldFrame.getBoundingClientRect() : null;
    const shellBox = !menuOpen && typeof shell.getBoundingClientRect === 'function' ? shell.getBoundingClientRect() : null;

    let dockChanged = false;
    if (topH > 0 && topH !== layoutCache.topbarHeight) {
      layoutCache.topbarHeight = topH;
      shell.style?.setProperty?.('--topbar-height', `${topH}px`);
    }
    if ((!menuOpen || dockH > 0) && dockH !== layoutCache.dockHeight) {
      layoutCache.dockHeight = dockH;
      shell.style?.setProperty?.('--dock-height', `${dockH}px`);
      dockChanged = true;
    }
    if (frameBox && shellBox && frameBox.width > 0 && shellBox.width > 0) {
      // With no lower dock a banner would cover Overdrive and the wall.
      // Put the compact receipt beside XP on short portrait layouts instead.
      const wide=shellBox.width>=550&&shellBox.width/shellBox.height>=1.3;
      const lowerDock=shellBox.width<=520&&shellBox.height>=740;
      const host=wide||lowerDock?shell:xpStrip;
      if(supplyNotice.parentNode!==host)host.append(supplyNotice);
      const bLeft = Math.max(0, Math.round(frameBox.left - shellBox.left));
      const bWidth = Math.round(frameBox.width);
      const bTop = Math.max(0, Math.round(frameBox.top - shellBox.top));
      const bHeight = Math.round(frameBox.height);
      if (bLeft !== layoutCache.boardLeft) {
        layoutCache.boardLeft = bLeft;
        shell.style?.setProperty?.('--board-left', `${bLeft}px`);
      }
      if (bWidth !== layoutCache.boardWidth) {
        aimMap.resize();
        layoutCache.boardWidth = bWidth;
        shell.style?.setProperty?.('--board-width', `${bWidth}px`);
      }
      if (bTop !== layoutCache.boardTop) {
        layoutCache.boardTop = bTop;
        shell.style?.setProperty?.('--board-top', `${bTop}px`);
      }
      if (bHeight !== layoutCache.boardHeight) {
        layoutCache.boardHeight = bHeight;
        shell.style?.setProperty?.('--board-height', `${bHeight}px`);
      }
    }
    const boardLeft = Math.max(0, layoutCache.boardLeft);
    shell.classList.toggle('has-side-card', screen === 'battle' && boardLeft >= 240);
    if (dockChanged && !menuOpen && !resizeObserver) {
      scheduleLayoutMeasure();
    }
  }

  function scheduleLayoutMeasure() {
    if (dead) return;
    layoutDirty = true;
    if (resizeRaf) return;
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf === 'function') {
      resizeRaf = raf(() => {
        resizeRaf = 0;
        if (dead) return;
        layoutDirty = false;
        measureLayout(lastScreen);
      });
    }
  }

  const win = doc.defaultView || globalThis.window || null;
  let showKeys=!win?.matchMedia?.('(pointer: coarse)')?.matches;
  const laneKeys=createLaneKeys(api);
  const onWindowResize = () => {
    if(pointerState && pointerState.clientWidth!==win.innerWidth)endAim();
    aimMap.resize();
    scheduleLayoutMeasure();
  };
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('resize', onWindowResize, {passive: true});
  }

  let resizeObserver = null;
  if (typeof globalThis.ResizeObserver === 'function') {
    try {
      resizeObserver = new globalThis.ResizeObserver(entries=>{
        if(entries?.some?.(entry=>entry.target===aimMap.surface))aimMap.resize();
        scheduleLayoutMeasure();
      });
      for (const target of [shell, fieldFrame, topbar, hud, bottomNav, aimMap.surface]) {
        try { resizeObserver.observe(target); } catch { /* ignore stub nodes */ }
      }
    } catch {
      resizeObserver = null;
    }
  }

  function endAim() {
    laneKeys.release();
    if (!pointerState) return;
    const {id,aiming,owner,surface}=pointerState;
    pointerState=null;
    if (aiming && owner===readState() && owner?.manualAim?.active) {
      api.act('manualAim',{...owner.manualAim,active:false});
    }
    try { surface.releasePointerCapture?.(id); } catch { /* already lost */ }
  }
  function onKeyUp(event) { laneKeys.release(event.code); }

  function pointerPoint(event,surface) {
    return surface===aimMap.surface
      ?mapAimPoint(surface.getBoundingClientRect(),event.clientX,event.clientY)
      :clientToArena(event.clientX,event.clientY);
  }

  function onPointerDown(event) {
    if (dead || pointerState || (event.button != null && event.button !== 0)) return;
    const state = readState();
    const ui = readUI();
    if (!state || screenName(ui, state) !== 'battle' || isOverlayBlocking(state)) return;
    if (state.paused || state.hiddenPaused) return;
    const surface=event.currentTarget===aimMap.surface?aimMap.surface:canvas;
    const pos=pointerPoint(event,surface);
    if (!pos) return;
    const heroDeckY = Number.isFinite(CAMERA_3D.deckHeroY) ? CAMERA_3D.deckHeroY : 604;
    const heroTopY = Math.min(CAMERA_3D.parapetTopY, heroDeckY - 66);
    const heroBotY = Math.min(ARENA.height - 14, heroDeckY + 18);
    const nearHero = surface===canvas && pos.sy >= heroTopY && pos.sy <= heroBotY && Math.abs(pos.sx - ARENA.heroX) <= 46;
    laneKeys.release();
    pointerState = {
      owner:state, surface, clientWidth:win?.innerWidth,
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      aiming: !nearHero && state.phase === 'playing' && !state.paused,
      nearHero,
    };
    try { surface.setPointerCapture?.(event.pointerId); } catch { /* ignore */ }
    if (pointerState.aiming) {
      api.act('manualAim', {active: true, x: pos.x, y: pos.y});
      maybeDismissHint();
    }
  }

  function onPointerMove(event) {
    if (dead || !pointerState || pointerState.id !== event.pointerId) return;
    const state = readState();
    if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused || isOverlayBlocking(state)) return;
    if(state!==pointerState.owner){endAim();return;}
    const pos=pointerPoint(event,pointerState.surface);
    if (!pos) return;
    if (!pointerState.aiming && Math.hypot(event.clientX - pointerState.startX, event.clientY - pointerState.startY) > 8) {
      pointerState.aiming = true;
      maybeDismissHint();
    }
    if (pointerState.aiming) {
      api.act('manualAim', {active: true, x: pos.x, y: pos.y});
    }
  }

  function onPointerEnd(event) {
    if (dead || !pointerState || pointerState.id !== event.pointerId) return;
    if(readState()!==pointerState.owner){endAim();return;}
    const {surface}=pointerState;
    const wasAiming = pointerState.aiming;
    const wasNearHero = pointerState.nearHero;
    const dist = Math.hypot(event.clientX - pointerState.startX, event.clientY - pointerState.startY);
    pointerState = null;
    try { surface.releasePointerCapture?.(event.pointerId); } catch { /* ignore */ }

    if (wasAiming) {
      const pos = pointerPoint(event,surface) || {x: ARENA.heroX, y: ARENA.fenceY * 0.5};
      api.act('manualAim', {active: false, x: pos.x, y: pos.y});
    } else if (event.type !== 'pointercancel' && event.type !== 'lostpointercapture' && wasNearHero && dist <= 24) {
      const state = readState();
      const ui = readUI();
      if (state && !isOverlayBlocking(state)) {
        const heroIdx = findHeroSlotIndex(state);
        if (heroIdx >= 0) {
          const next = ui?.selectedSlot === heroIdx ? -1 : heroIdx;
          api.act('selectSlot', {index: next});
        }
      }
    }
  }

  function onControl(event) {
    if (dead) return;
    if (event.target.closest?.('[data-ui]')) return;
    const button = event.target.closest?.('button[data-action]');
    if (!button || button.dataset.shellControl !== 'true' || !shell.contains(button) || button.disabled) return;
    const action = button.dataset.action;
    if (action === 'speedCycle') {
      const state = readState();
      if (readUI()?.entryPacing) {
        api.skipEntry?.();
        return;
      }
      const cur = Number(state?.speed) || 1;
      const idx = CYCLE_SPEEDS.indexOf(cur);
      const next = CYCLE_SPEEDS[(idx + 1) % CYCLE_SPEEDS.length];
      api.act('speed', {value: next});
      maybeDismissHint();
      return;
    }
    if(action==='autoSupply') {
      api.act('autoSupply',{enabled:!autoSupplyOn(api?.getProfile?.())});
      return;
    }
    if (action === 'focusTrial') {
      const current=readState()?.systems?.trialFocus;
      api.act('focusTrial',{value:current==='mastery'?'counter':'mastery'});
      return;
    }
    if (action === 'triggerOverdrive') {
      const state = readState();
      if (!state || state.phase !== 'playing' || state.paused || state.hiddenPaused || isOverlayBlocking(state)) return;
      api.act('triggerOverdrive');
      return;
    }
    if (action === 'dismissHint') {
      api.act('dismissHint');
      return;
    }
    if (action === 'inspectGun') {
      const state = readState();
      const ui = readUI();
      if (!state || isOverlayBlocking(state)) return;
      const heroIdx = findHeroSlotIndex(state);
      if (heroIdx >= 0) {
        api.act('selectSlot', {index: ui?.selectedSlot === heroIdx ? -1 : heroIdx});
      }
      return;
    }
    if (action === 'language') {
      api.act('language', {value: button.dataset.value === 'zh' ? 'zh' : 'en'});
      return;
    }
    if (action === 'screen') {
      const targetScreen = button.dataset.name;
      if (targetScreen) {
        emitMenuCameraMode(api, canvas, SCREEN_CAMERA_MODE[targetScreen] || 'lobby');
        api.act('screen', {name: targetScreen});
      }
      return;
    }
    if (action === 'restart') {
      const state = readState();
      if (state && !isTerminalPhase(state.phase)) {
        const currentId = state.runId;
        confirmRunReplacement({doc,lang:languageOf(readProfile())}, state, button, true, () => {
          if (readState()?.runId === currentId) api.act('restart');
        });
      }
      return;
    }
    if (action === 'resume') releaseHold();
    else if (action === 'pause' || action === 'sound') api.act(action);
  }

  function onKey(event) {
    if (dead || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTypingTarget(event.target) || event.defaultPrevented || event.target?.closest?.('dialog[open]')) return;
    const state = readState();
    const ui = readUI();
    const screen = screenName(ui, state);

    if (screen==='battle' && (state?.endless||state?.systems?.rematch?.active) && !pointerState && !isOverlayBlocking(state)
        && laneKeys.press(event.code,state)) {
      showKeys=true;
      event.preventDefault();
      return;
    }
    if (event.code === 'Space' && event.target?.closest?.('button')) return;
    if (event.code === 'Escape') {
      if (screen !== 'battle' && state && !isTerminalPhase(state.phase)) {
        event.preventDefault();
        api.act('screen', {name: 'battle'});
      } else if (screen === 'battle' && state && (state.paused || state.hiddenPaused) && !isOverlayBlocking(state)) {
        event.preventDefault();
        releaseHold();
      } else if (screen === 'battle' && Number(ui?.selectedSlot) >= 0) {
        event.preventDefault();
        api.act('selectSlot', {index: -1});
      } else if (screen === 'battle' && state?.phase === 'playing' && !isOverlayBlocking(state)) {
        event.preventDefault();
        api.act('pause');
      }
      return;
    }
    if (event.code === 'KeyM') {
      event.preventDefault();
      api.act('screen', {name: screen === 'menu' && state && !isTerminalPhase(state.phase) ? 'battle' : 'menu'});
      return;
    }
    if ((event.code === 'KeyE' || event.code === 'KeyF') && screen === 'battle' && state) {
      if (isTerminalPhase(state.phase) || state.paused || state.hiddenPaused || isOverlayBlocking(state)) return;
      event.preventDefault();
      api.act('triggerOverdrive');
      return;
    }
    if ((event.code === 'Enter' || event.code === 'Space' || event.code === 'NumpadEnter')
        && screen === 'battle' && state?.eliteRoulette && !state.eliteRoulette.resolved && !state.hiddenPaused) {
      event.preventDefault();
      if(gestureGuard.hidden && overlayRoot.__ffShownSupply===state.eliteRoulette)
        api.act('claimEliteRoulette');
      return;
    }
    if ((event.code === 'Space' || event.code === 'KeyP') && screen === 'battle' && state) {
      if (isTerminalPhase(state.phase) || isOverlayBlocking(state)) return;
      event.preventDefault();
      if (state.paused || state.hiddenPaused) releaseHold();
      else api.act('pause');
      return;
    }
    const digit = digitFromCode(event.code);
    if (digit == null || screen !== 'battle' || !state) return;
    if (state.phase === 'draft' && !state.eliteRoulette) {
      if (digit >= 1 && digit <= 3) {
        event.preventDefault();
        // A speed key already in flight must not become the first card
        // pick. The guard is shared with pointer input and expires once
        // per new drawer, never once per card in a queued pick sequence.
        if (!gestureGuard.hidden || state.draft !== overlayRoot.__ffShownDraft) return;
        const choice = overlayRoot.querySelector?.('[data-testid="draft-choice-' + (digit - 1) + '"]');
        if(!choice || choice.disabled)return;
        const chain = choice.getAttribute('data-chain');
        api.act('chooseDraft', chain ? {index: digit - 1, chain} : {index: digit - 1});
      }
      return;
    }
    if (!isOverlayBlocking(state) && digit >= 1 && digit <= 3) {
      event.preventDefault();
      api.act('speed', {value: CYCLE_SPEEDS[digit - 1]});
      maybeDismissHint();
    }
  }

  for(const surface of [canvas,aimMap.surface]) {
    surface.addEventListener('pointerdown', onPointerDown);
    surface.addEventListener('pointermove', onPointerMove);
    surface.addEventListener('pointerup', onPointerEnd);
    surface.addEventListener('pointercancel', onPointerEnd);
    surface.addEventListener('lostpointercapture', onPointerEnd);
  }
  shell.addEventListener('click', onControl);
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('keyup',onKeyUp);
  win?.addEventListener?.('blur',endAim);

  // =========================================================================
  // RENDER & 10Hz-THROTTLED LIVE HUD PAINT LOOP
  // =========================================================================
  function render() {
    if (dead) return;
    const state = readState();
    const profile = readProfile();
    const ui = readUI();
    const screen = screenName(ui, state);
    const now = globalThis.performance?.now?.() ?? Date.now();
    if (screen!=='battle' || state?.phase!=='playing' || state.paused || state.hiddenPaused
        || isOverlayBlocking(state) || (pointerState && pointerState.owner!==state)) endAim();
    else laneKeys.update(state);

    if (screen !== 'battle') {
      aimMap.resize();
      const mKey = menuStructuralKey(state, profile, ui, screen);
      if (mKey === lastMenuKey && lastCriticalKey === `menu:${screen}` && now - lastPaint < 120) return;
      lastMenuKey = mKey;
      lastCriticalKey = `menu:${screen}`;
      lastFastKey = '';
      lastPaint = now;
      lastTextPaint = now;
      paint(state, profile, ui, null, true);
      return;
    }

    // Single zero-allocation scan of living enemies & active Boss
    const scan = scanBattleEnemies(state?.enemies);
    const crit = battleCriticalKey(state, profile, ui, scan.activeBoss);
    const criticalChanged = crit !== lastCriticalKey;
    const fast = battleFastKey(state, scan);
    const textDue = now - lastTextPaint >= HUD_TEXT_THROTTLE_MS;
    aimMap.update(state,languageOf(profile),now);

    if (!criticalChanged && fast === lastFastKey && !textDue) return;

    const allowTextUpdate = criticalChanged || textDue;
    lastCriticalKey = crit;
    lastFastKey = fast;
    lastPaint = now;
    if (allowTextUpdate) lastTextPaint = now;

    paint(state, profile, ui, scan, allowTextUpdate);
  }

  function renderHotkeyItem(rawText) {
    const sep = ' · ';
    const idx = rawText.indexOf(sep);
    if (idx > 0) {
      return el(doc, 'li', {class: 'dsw-hotkey-item'}, [
        el(doc, 'kbd', {class: 'dsw-kbd', text: rawText.slice(0, idx)}),
        el(doc, 'span', {class: 'dsw-hotkey-sep', text: sep}),
        el(doc, 'span', {class: 'dsw-hotkey-desc', text: rawText.slice(idx + sep.length)}),
      ]);
    }
    return el(doc, 'li', {class: 'dsw-hotkey-item', text: rawText});
  }

  function paint(state, profile, ui, enemyScan, allowTextUpdate) {
    const lang = languageOf(profile);
    const screen = screenName(ui, state);
    const phaseName = state?.phase || '';
    const paused = Boolean(state?.paused);
    const hiddenPaused = Boolean(state?.hiddenPaused);
    const reduced = profile?.settings?.reducedMotion === true;
    const liveRun = Boolean(state && !isTerminalPhase(state.phase));
    const rouletteOpen = Boolean(state?.eliteRoulette && !state.eliteRoulette.resolved) || phaseName === 'roulette';
    const draftOpen = screen === 'battle' && phaseName === 'draft' && !rouletteOpen;
    const overlayOpen = screen === 'battle' && (draftOpen || rouletteOpen);
    const held = paused || hiddenPaused;
    // Protect the first decision from a shot aimed at the previous scene.
    // Later picks in a single queue stay instant.
    if (screen==='results' && lastScreen==='battle') protectTransitionInput(245);
    else if (overlayOpen && wasPlaying) protectTransitionInput(130);
    else if (screen!=='results' && !overlayOpen && !gestureGuard.hidden) {
      guardSequence++;
      gestureGuard.hidden=true;
    }
    lastScreen=screen;
    wasPlaying=screen==='battle' && !held && phaseName==='playing' && !overlayOpen;
    const showPauseModal = screen === 'battle' && phaseName === 'playing' && held && !overlayOpen;
    const recap=state?.systems?.supplyRecap;
    if(recap!==latestSupply||receiptLanguage!==lang) {
      receiptLanguage=lang;
      latestSupply=recap;
      supplyHistory.hidden=!recap;
      supplyHistory.replaceChildren();
      if(recap) {
        const receipt=supplyToast(recap,lang);
        setText(supplyHeading,receipt.caption);
        setText(supplyDetail,receipt.detail);
        supplyHistory.append(supplyReport(doc,recap,lang));
      }
    }
    const showSupply=wasPlaying && recap && state.time-recap.at<2.3*(state.speed||1);
    if(supplyNotice.hidden===!!showSupply)supplyNotice.hidden=!showSupply;

    setText(titleNode, text('title'));
    const nextLangAttr = lang === 'zh' ? 'zh-CN' : 'en';
    if (doc.documentElement.lang !== nextLangAttr) {
      doc.documentElement.lang = nextLangAttr;
    }
    const nextDocTitle = `${text('title')} · ${text('subtitle')}`;
    if (doc.title !== nextDocTitle) doc.title = nextDocTitle;

    shell.dataset.screen = screen;
    const camMode = SCREEN_CAMERA_MODE[screen] || 'lobby';
    shell.dataset.cameraMode = camMode;
    if (camMode !== lastCameraMode) {
      lastCameraMode = camMode;
      emitMenuCameraMode(api, canvas, camMode);
    }
    shell.dataset.phase = phaseName;
    shell.dataset.paused = paused ? 'true' : 'false';
    shell.classList.toggle('is-menu', screen !== 'battle');
    shell.classList.toggle('is-battle', screen === 'battle');
    shell.classList.toggle('is-paused', held);
    shell.classList.toggle('is-draft', overlayOpen);
    shell.classList.toggle('is-victory', phaseName === 'victory');
    shell.classList.toggle('is-defeat', phaseName === 'defeat' || phaseName === 'abandon');
    shell.classList.toggle('is-reduced-motion', reduced);

    const menuOpen = screen !== 'battle';
    fieldSlot.inert = menuOpen || overlayOpen || showPauseModal;
    panelWrap.inert = menuOpen || showPauseModal;
    hud.inert = menuOpen || overlayOpen || showPauseModal;
    skillBar.inert = menuOpen || showPauseModal;

    // Re-measure cached layout vars ONLY on screen transition or ResizeObserver/resize invalidation
    const layoutMode = menuOpen ? 'menu' : 'battle';
    if (layoutDirty || layoutMode !== lastLayoutMode) {
      lastLayoutMode = layoutMode;
      layoutDirty = false;
      measureLayout(screen);
    } else {
      const boardLeft = Math.max(0, layoutCache.boardLeft);
      shell.classList.toggle('has-side-card', screen === 'battle' && boardLeft >= 240);
    }

    const selected = Number.isInteger(ui?.selectedSlot) ? ui.selectedSlot : -1;
    const unitOpen = screen === 'battle' && selected >= 0 && Boolean(state?.slots?.[selected]?.unit) && !overlayOpen && !showPauseModal;
    shell.classList.toggle('is-unit-open', unitOpen);
    overlayRoot.classList.toggle('is-open', overlayOpen);
    overlayRoot.classList.toggle('is-modal', overlayOpen);
    overlayRoot.classList.toggle('is-draft-drawer', draftOpen);
    overlayRoot.classList.toggle('is-roulette', screen === 'battle' && rouletteOpen);
    menuRoot.classList.toggle('is-open', menuOpen);

    // Pause Modal visibility
    const enteringPause = showPauseModal && pauseModal.hidden;
    const leavingPause = !showPauseModal && !pauseModal.hidden;
    pauseModal.hidden = !showPauseModal;
    pauseModal.inert = !showPauseModal;
    pauseModal.classList.toggle('is-open', showPauseModal);
    if (enteringPause) {
      pauseModal.setAttribute('aria-label', text('pauseTitle'));
      pauseCard.scrollTop = 0;
      pauseResumeBtn.focus?.({preventScroll:true});
    } else if (leavingPause && !menuOpen && !overlayOpen) {
      pauseButton.focus?.({preventScroll:true});
    }

    // --- Non-Battle Topbar & Global Actionable 5-Tab Bottom Nav ---
    // Skip computeMetaStats() & getActionableBadges() completely during battle!
    if (menuOpen) {
      const metaStats = profile ? computeMetaStats(profile) : null;
      const cur = profile?.currencies || {};
      setText(cmdLvNode, `LV.${profile?.commander?.level || 1}`);
      setText(powerKeyNode, lang === 'zh' ? '战力' : 'PWR');
      setText(powerValNode, formatNum(metaStats?.combatPower || 0, lang));
      setText(topAtkNode, `${lang === 'zh' ? '攻' : 'ATK'} ${formatNum(metaStats?.baseAtk || 0, lang)}`);
      setText(topHpNode, `${lang === 'zh' ? '血' : 'HP'} ${formatNum(metaStats?.wallMaxHp || 0, lang)}`);
      setText(coinCodeNode, `${text('resCodeCoins')}:`);
      setText(diaCodeNode, `${text('resCodeDiamonds')}:`);
      setText(keyCodeNode, `${text('resCodeKeys')}:`);
      const unlimitedDia = profile?.unlimitedDiamonds === true;
      diaChip.classList.toggle('is-unlimited', unlimitedDia);
      setText(coinVal, formatNum(cur.coins ?? profile?.currency ?? 0, lang));
      setText(diaVal, unlimitedDia ? '∞' : formatNum(cur.diamonds ?? 0, lang));
      setText(keyVal, formatNum(cur.keys ?? 0, lang));

      settingsBtn.classList.toggle('is-active', screen === 'settings');
      settingsBtn.setAttribute('aria-label', text('settings'));

      const badges = profile ? getActionableBadges(profile) : null;
      const badgeCounts = {
        menu: badges?.menu || 0,
        armory: badges?.gearOnly ?? ((badges?.armoryGear || 0) + (badges?.armorySlots || 0) + (badges?.armoryCrates || 0)),
        gems: badges?.gems ?? badges?.armoryGems ?? 0,
        skills: badges?.skills || 0,
        codex: 0,
      };
      const activeTab = screen === 'results' || screen === 'bastion'
        ? 'menu'
        : (screen === 'settings' || screen === 'howto')
          ? 'codex'
          : screen;
      for (const [name, entry] of screenButtons) {
        setText(entry.labelNode, lang === 'zh' ? entry.tab.zh : entry.tab.en);
        const isCurrent = name === activeTab;
        entry.button.classList.toggle('is-active', isCurrent);
        if (isCurrent) entry.button.setAttribute('aria-current', 'page');
        else entry.button.removeAttribute('aria-current');

        const count = badgeCounts[name] || 0;
        if (count > 0) {
          entry.countPill.hidden = false;
          setText(entry.countPill, count > 99 ? '99+' : String(count));
          entry.dot.hidden = true;
        } else {
          entry.countPill.hidden = true;
          setText(entry.countPill, '');
          entry.dot.hidden = !(name === 'menu' && liveRun);
        }
      }
    }

    if (menuOpen || !state) {
      shell.classList.toggle('has-boss', false);
      speedButton.hidden = true;
      speedButton.inert = true;
      overdriveBtn.hidden = true;
      overdriveBtn.inert = true;
      ftueCoach.hidden = true;
      ftueCoach.inert = true;
      desktopSideWing.hidden = true;
      desktopSideWing.inert = true;
      lastRunId = '';
      lastXpLevel = -1;
      lastWaveNum = -1;
      lastOdReady = false;
      return;
    }

    // --- In-Battle HUD ---
    const scan = enemyScan || scanBattleEnemies(state.enemies);
    const runId = String(state.runId || '');
    const sNum = state.stageNum || state.stageNumber || stageNumber(state.stageId || state.expedition) || 1;
    const curWave = typeof state.wave === 'object' ? (state.wave.current || 1) : (Number(state.wave) || 1);
    const totalWaves = typeof state.wave === 'object' ? (state.wave.total || WAVES_PER_STAGE) : WAVES_PER_STAGE;
    const queuedCount = Array.isArray(state.director?.queue) ? state.director.queue.length : 0;
    const remCount = scan.aliveCount + queuedCount;
    const runLv = Math.max(1, Number(state.level) || ((Number(state.draftLevel) || 0) + 1));
    const trial = state.trial && !state.endless ? getFrontierTrial(sNum) : null;
    const stageText = trial ? ('◆' + sNum) : state.systems?.rematch ? ('◇'+sNum) : text('stageShort', {n: sNum});
    const waveText = state.endless
      ? text('endlessWave', {wave: Math.max(WAVES_PER_STAGE + 1, curWave)})
      : text('waveSegLabel', {cur: curWave, max: totalWaves});

    if (runId !== lastRunId) {
      lastRunId = runId;
      lastXpLevel = runLv;
      lastWaveNum = curWave;
      lastOdReady = false;
    }

    // Segmented 20-Wave Progress Bar updates
    setText(stageChip, stageText);
    setText(waveValue, waveText);
    if (allowTextUpdate) {
      const approaching=remCount===0 && !state.director?.done && state.phase==='playing';
      setText(remainValue, approaching ? (lang==='zh'?'接近中':'Incoming') : text('enemiesLeft', {n: remCount}));
    }
    const stageSpec = getStageSpec(state.stageId || state.expedition || sNum);
    const trialGoal = trial && allowTextUpdate ? trackedFeat(state) : null;
    if (allowTextUpdate) {
      const progress = getDoctrineProgress(state);
      const mission=state.systems?.rematch?rematchCue(state,lang,showKeys):null;
      const cue = mission || getFrontierCue(state, lang);
      const entry = !!state.systems?.waves?.approach;
      const focus = trialGoal;
      const showMedal = !mission && !!(focus||progress) && !state.endless && !entry && !scan.activeBoss && cue?.tone !== 'danger';
      const showCue = !!cue && (!entry || cue.tone === 'danger')
        && (!scan.activeBoss || cue.tone === 'danger' || cue.tone === 'success');
      signals.hidden = held || overlayOpen || (!showCue && !showMedal);
      medalText.hidden = !showMedal;
      medalText.classList.toggle('is-missed',!!focus && !!(exceeded(focus)||focus.blocked));
      if (showMedal && focus) {
        setText(medalText,trialHud(focus,lang));
        medalText.setAttribute('aria-label',focus.goal[lang]+' '+trialStatus(focus,lang));
        medalText.classList.toggle('is-done',focus.met);
      } else if (showMedal) {
        const plan = DOCTRINES[progress.id];
        const value = progress.met ? '✓' : `${progress.current}/${progress.target}`;
        const shield = progress.shield ? (lang === 'zh' ? ' 盾' : ' Shield ') + progress.shield : '';
        const label = (progress.shortGoal || plan.name)[lang];
        setText(medalText, label + ' ' + value + shield);
        medalText.setAttribute('aria-label', (progress.goal || plan.goal)[lang] + ' ' + value + shield);
        medalText.classList.toggle('is-done', progress.met);
      }
      const lane=state.endless && showCue ? readEndlessLane(state) : null;
      const announcement=lane && !held && !overlayOpen
        ?(lang==='zh'?'侧炮来袭，':'Incoming salvo. ')+signalHint({...lane,progress:0},lang,showKeys):'';
      setText(signalAnnouncement,(!held&&!overlayOpen&&mission?.announcement)||announcement);
      cueBox.hidden = !showCue;
      if (showCue) {
        cueBox.dataset.tone = cue.tone;
        setText(cueTitle, cue.label);
        setText(cueHint, lane?signalHint(lane,lang,showKeys):cue.hint);
        setScaleX(cueBar, cue.ratio);
      }
    }
    const stageHasBoss = Boolean(stageSpec?.hasBoss || stageSpec?.boss || state.wave?.bossId || scan.boss);
    if (waveFinalBossIcoWrap) {
      waveFinalBossIcoWrap.hidden = state.endless || !stageHasBoss;
    }
    for (let i = 0; i < waveSegments.length; i += 1) {
      const seg = waveSegments[i];
      const segWave = i + 1;
      seg.classList.toggle('is-cleared', segWave < curWave);
      seg.classList.toggle('is-current', segWave === curWave);
      seg.classList.toggle('is-upcoming', segWave > curWave);
    }
    if (lastWaveNum > 0 && curWave > lastWaveNum && curWave <= waveSegments.length) {
      const activeSeg = waveSegments[curWave - 1];
      activeSeg.classList.remove('is-seg-pulse');
      activeSeg.classList.add('is-seg-pulse');
      scheduleTimer(() => activeSeg.classList.remove('is-seg-pulse'), 650);
    }
    lastWaveNum = curWave;

    // Wall HP and immunity use the same thresholds as the field.
    const fenceHp = Number.isFinite(state.fence?.hp) ? state.fence.hp : 0;
    const fenceMax = Number.isFinite(state.fence?.maxHp) && state.fence.maxHp > 0 ? state.fence.maxHp : 1;
    const fencePct = clamp01(fenceHp / fenceMax);
    const fenceState = fencePct <= 0.3 ? ' is-low' : fencePct <= 0.6 ? ' is-mid' : '';
    fenceFill.className = `meter-fill${fenceState}`;
    setScaleX(fenceFill, fencePct);
    if (allowTextUpdate) {
      setText(fenceLabel,lang==='zh'?'城墙':'Wall');
      setText(fenceValue, `${formatNum(Math.ceil(Math.max(0, fenceHp)), lang)}/${formatNum(Math.ceil(fenceMax), lang)}`);
    }

    const immHits = Math.max(0, Math.floor(Number(state.fence?.immunityHits ?? state.wallImmunity) || 0));
    immunityBadge.hidden = immHits <= 0;
    if (immHits > 0) setText(immunityText, `×${immHits}`);

    // Lower-right mobile thumb-zone Speed Cycle (1×/2×/3×) & top-right Pause
    const spd = Number(state.speed) || 1;
    speedButton.hidden = false;
    speedButton.inert = overlayOpen || showPauseModal;
    const entryFocus = !!ui?.entryPacing;
    speedButton.classList.toggle('is-entry-pace', entryFocus);
    setText(speedButton, entryFocus ? '1×  ›  ' + spd + '×' : `${spd}×`);
    speedButton.disabled = isTerminalPhase(phaseName);
    speedButton.classList.toggle('is-spd-1', spd === 1);
    speedButton.classList.toggle('is-spd-2', spd === 2);
    speedButton.classList.toggle('is-spd-3', spd >= 3);
    speedButton.setAttribute('aria-label', entryFocus
      ? (lang === 'zh' ? '跳过首领入场，恢复 ' : 'Skip boss entrance and resume at ') + spd + '×'
      : `${text('pauseSpeed')}: ${spd}×`);

    pauseButton.disabled = isTerminalPhase(phaseName);
    pauseButton.setAttribute('data-action', held ? 'resume' : 'pause');
    pauseButton.setAttribute('aria-label', held ? text('resume') : text('pause'));
    const pKey = held ? 'play' : 'pause';
    if (pauseButton.dataset.iconKey !== pKey) {
      pauseButton.dataset.iconKey = pKey;
      pauseButton.replaceChildren(navIcon(doc, pKey, 16));
    }

    // Dimmed Tactical Pause Modal labels & live states
    const soundOn = profile?.settings?.sound === true;
    const pauseSoundIconKey = soundOn ? 'soundOn' : 'soundOff';
    if (showPauseModal && allowTextUpdate) {
      supplyToggle.hidden=!canAutoSupply(profile);
      if(!supplyToggle.hidden) {
        supplyToggle.setAttribute('aria-pressed',String(autoSupplyOn(profile)));
        setText(supplyToggle,supplyLabel(profile,lang));
      }
      const objective = getFrontierObjective(state);
      const progress = getDoctrineProgress(state);
      const goals = [];
      const mission=state.systems?.rematch?getRematchStatus(state):null;
      if(mission) {
        const spec=getRematchSpec(mission.stage);
        const zh=lang==='zh';
        const counts=Object.entries(mission.counts).map(([id,n])=>REMATCH_ITEMS[id].title[lang]+' '+n);
        const controls=showKeys?(zh?'也可按住 ← 或 →。':' Hold ← or →. '):'';
        goals.push(spec.title[lang]+' · '+mission.saved+'/4 · '+counts.join(' / '));
        const claimed=!!profile?.campaign?.rematches?.[mission.stage];
        const goal=claimed?(zh?'首奖已领，收满 4 份和全部三类可达成完美。'
          :'First reward claimed. Take all 4 and every type for mastery.')
          :(zh?'收满 3 份并获胜得首奖。':'Win with 3 for the first reward.');
        goals.push(spec.rule[lang]+controls+(zh?'超载收取闪电标记的一份。'
          :' Overdrive takes the marked drop. ')+goal);
        if(mission.active)goals.push(mission.active.offers.map(o=>REMATCH_ITEMS[o.id].title[lang]+' · '+REMATCH_ITEMS[o.id].effect[lang]).join('\n'));
      }
      if (state.endless && state.wave?.current>=61) {
        const keys=showKeys?(lang==='zh'?'也可按住 ← 左、↑ 中、→ 右。':' Hold ← for left, ↑ for center or → for right.'):'';
        goals.push((lang==='zh'?'侧炮预警时，在标记区域累计按住 0.8 秒。双发要依次换区，超载可全部拦截。'
          :'Hold the marked lane for 0.8s. For a pair, follow the second marker. Overdrive blocks both.')+keys);
      }
      if (progress && !state.endless) {
        const plan = DOCTRINES[progress.id];
        goals.push(plan.name[lang] + ' · ' + (progress.goal || plan.goal)[lang] +
          '  ' + Math.min(progress.current, progress.target) + '/' + progress.target);
      }
      if (objective) goals.push(objective.name[lang] + ' · ' + objective.goal[lang] +
        '  ' + objective.count + '/' + objective.target);
      const focus=trialGoal;
      focusTrialBtn.hidden=!focus;
      if (focus) {
        goals.push(focus.name[lang]+' · '+focus.goal[lang]+'\n'+trialStatus(focus,lang));
        setText(focusTrialBtn,lang==='zh'?'切换追踪战功':'Switch trial tracker');
      }
      if (trial) goals.push(trial.name[lang] + ' · ' + trial.counter[lang]);
      else if (stageSpec?.frontier && !state.endless) goals.push(stageSpec.frontier.counter[lang]);
      if (stageSpec?.frontier?.formationHint && !state.endless) goals.push(stageSpec.frontier.formationHint[lang]);
      if (ui?.saveIssue) goals.push(lang === 'zh' ? '进度尚未写入本机，返回大厅可备份。' : 'Progress is not saved. Return to the lobby for a backup.');
      pauseGoals.hidden = !goals.length;
      setText(pauseGoals, goals.join('\n'));
    }
    setText(pauseTitleNode, text('pauseTitle'));
    setText(pauseMetaNode, `${stageText} · ${waveText}`);
    setText(pauseResumeText, text('pauseResume'));
    setText(pauseSpeedLabel, text('pauseSpeed'));
    setText(pauseSpeedVal, `${spd}×`);
    setText(pauseSoundLabel, text('pauseSound'));
    setText(pauseSoundVal, text(soundOn ? 'on' : 'off'));
    if (pauseSoundIconHost.dataset.iconKey !== pauseSoundIconKey) {
      pauseSoundIconHost.dataset.iconKey = pauseSoundIconKey;
      pauseSoundIconHost.replaceChildren(navIcon(doc, pauseSoundIconKey, 16));
    }
    pauseSoundBtn.classList.toggle('is-active', soundOn);
    setText(pauseRestartText, text('pauseRestart'));
    setText(menuButtonText, text('pauseExit'));

    // XP bar (GPU scaleX + anti-backward-shrink reset + level-up flash burst)
    const xp = Number(state.xp) || 0;
    const nextXp = Math.max(1, Number(state.nextDraftXp) || 20);
    const xpRatio = clamp01(xp / nextXp);
    setText(xpLabel, `Lv.${runLv}`);
    if (allowTextUpdate) {
      const nextXpCeil = Math.ceil(nextXp);
      const shownXp = Math.min(Math.max(0, Math.floor(xp)), nextXpCeil);
      setText(xpValue, `${shownXp}/${nextXpCeil}`);
    }

    if (lastXpLevel > 0 && runLv > lastXpLevel) {
      // Momentarily disable transition for 1 frame so bar snaps to 0 instead of shrinking backward
      xpFill.classList.add('is-resetting');
      setScaleX(xpFill, 0);
      xpStrip.classList.add('is-level-flash');
      xpFill.classList.add('is-level-flash');
      triggerHaptic(15, reduced);
      if (xpResetRaf && typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(xpResetRaf);
        xpResetRaf = 0;
      }
      const raf = globalThis.requestAnimationFrame;
      if (typeof raf === 'function') {
        xpResetRaf = raf(() => {
          xpResetRaf = 0;
          if (dead) return;
          xpFill.classList.remove('is-resetting');
          setScaleX(xpFill, xpRatio);
        });
      } else {
        xpFill.classList.remove('is-resetting');
        setScaleX(xpFill, xpRatio);
      }
      scheduleTimer(() => {
        xpStrip.classList.remove('is-level-flash');
        xpFill.classList.remove('is-level-flash');
      }, 480);
    } else if (!xpResetRaf) {
      setScaleX(xpFill, xpRatio);
    }
    lastXpLevel = runLv;

    manualAimPill.hidden = !(state.manualAim && state.manualAim.active);
    if (!manualAimPill.hidden) setText(manualAimPill, text('manualAimOn'));

    // Boss HP Banner (multi-segment GPU scaleX HP bar + Weakness/Immunity tags)
    const activeBoss = scan.activeBoss;
    shell.classList.toggle('has-boss', Boolean(activeBoss));
    if (activeBoss) {
      bossBanner.hidden = false;
      bossBanner.classList.toggle('is-arriving', activeBoss.y < 140);
      const bDef = ENEMIES[activeBoss.kind] || null;
      const spec = getStageSpec(sNum);
      const bName = (!state.endless && spec?.boss === activeBoss.kind && spec?.bossTitle)
        ? localize(spec.bossTitle, lang)
        : (bDef ? localize(bDef.name, lang) : activeBoss.kind);
      setText(bossNameNode, bName);
      setText(bossTierNode, bDef?.bossTier ? `Tier ${bDef.bossTier}` : text('bossBadge'));
      const hp = Math.max(0, Number(activeBoss.hp) || 0);
      const maxHp = Math.max(1, Number(activeBoss.maxHp) || 1);
      const totalBars = bDef?.bossTier === 'S+' ? 20 : bDef?.bossTier === 'S' ? 15 : bDef?.bossTier === 'A' ? 12 : 8;
      const perBar = maxHp / totalBars;
      const exactBars = hp / perBar;
      const curBarIdx = Math.min(totalBars - 1, Math.floor(Math.max(0, exactBars - 1e-6)));
      const barFillPct = clamp01(exactBars - curBarIdx);
      const barsLeft = Math.max(1, Math.ceil(exactBars));
      const barCol = bossBarColors[curBarIdx % bossBarColors.length];

      if (allowTextUpdate) {
        setText(bossHpTextNode, `${formatNum(hp, lang)} / ${formatNum(maxHp, lang)}`);
        setText(bossBarsCountNode, `×${barsLeft}`);
      }
      bossBanner.classList.toggle('is-enraged', !!activeBoss.enraged || hp / maxHp <= 0.5);
      bossBanner.style?.setProperty?.('--boss-bar-color', barCol);
      if (bossTrackFill.style.background !== barCol) bossTrackFill.style.background = barCol;
      setScaleX(bossTrackFill, barFillPct);
      const underBg = curBarIdx > 0
        ? bossBarColors[(curBarIdx - 1) % bossBarColors.length]
        : bossTrackFallbackBg;
      if (bossTrackUnder.style.background !== underBg) bossTrackUnder.style.background = underBg;

      const portraitStage=state.endless?0:sNum;
      const bossKey = `${portraitStage}:${activeBoss.kind}:${lang}`;
      if (lastBossId !== bossKey) {
        lastBossId = bossKey;
        bossIconHost.replaceChildren(bossPortrait(doc,portraitStage,activeBoss.kind,38)||catalogIcon(doc, activeBoss.kind, 38));
        bossTagsRow.replaceChildren();
        if (bDef) {
          for (const w of getEnemyWeaknesses(bDef)) {
            bossTagsRow.append(el(doc, 'span', {
              class: `intel-tag is-weak is-el-${w.type}`,
              text: `${text(`elemShort.${w.type}`)}+${w.bonusPct}%`,
            }));
          }
          for (const r of getEnemyResists(bDef)) {
            const lbl = r.kind === 'immune'
              ? text(`immune.${r.type}`)
              : r.kind === 'resist'
                ? `${text(`elemShort.${r.type}`)}-${r.reducePct}%`
                : localize(r.label, lang);
            bossTagsRow.append(el(doc, 'span', {
              class: `intel-tag ${r.kind === 'immune' || r.kind === 'heal_on_freeze' ? 'is-imm' : 'is-res'}`,
              text: lbl,
            }));
          }
        }
      }
    } else {
      bossBanner.hidden = true;
      bossBanner.classList.toggle('is-enraged', false);
      lastBossId = '';
    }

    // Interactive Fever Overdrive Button (Lower-Right Thumb Zone + .is-just-ready flash)
    const od = state.overdrive || {};
    const odMax = Number.isFinite(od.maxCharge) && od.maxCharge > 0 ? od.maxCharge : 100;
    const odCharge = Math.max(0, Number(od.charge) || 0);
    const odActive = Math.max(0, Number(od.activeTimer) || 0);
    const odDur = Number.isFinite(od.duration) && od.duration > 0 ? od.duration : 5;
    const odIsActive = odActive > 0;
    const odIsReady = !odIsActive && odCharge >= odMax;
    const odRatio = odIsActive ? clamp01(odActive / odDur) : clamp01(odCharge / odMax);
    const odPctInt = odIsActive
      ? Math.round(odRatio * 100)
      : (odIsReady ? 100 : Math.min(99, Math.floor((odCharge / odMax) * 100)));

    overdriveBtn.hidden = false;
    overdriveBtn.inert = overlayOpen || showPauseModal;
    overdriveBtn.classList.toggle('is-active', odIsActive);
    overdriveBtn.classList.toggle('is-ready', odIsReady);
    overdriveBtn.classList.toggle('is-charging', !odIsActive && !odIsReady);
    overdriveBtn.disabled = !odIsReady || isTerminalPhase(phaseName) || held || overlayOpen;

    if (odIsReady && !lastOdReady) {
      overdriveBtn.classList.remove('is-just-ready');
      overdriveBtn.classList.add('is-just-ready');
      triggerHaptic([12, 20, 18], reduced);
      scheduleTimer(() => overdriveBtn.classList.remove('is-just-ready'), 760);
    } else if (!odIsReady) {
      overdriveBtn.classList.remove('is-just-ready');
    }
    lastOdReady = odIsReady;

    const odPctCss = `${Math.round(odRatio * 100)}%`;
    if (lastOdPctCss !== odPctCss) {
      lastOdPctCss = odPctCss;
      overdriveBtn.style?.setProperty?.('--od-pct', odPctCss);
    }
    setScaleX(overdriveFill, odRatio);
    if (allowTextUpdate) {
      if (odIsActive) {
        const secStr = odActive.toFixed(1);
        setText(overdriveLabel, text('overdriveFever'));
        setText(overdrivePct, `${secStr}s`);
        overdriveBtn.setAttribute('aria-label', text('overdriveActive', {sec: secStr}));
      } else if (odIsReady) {
        setText(overdriveLabel, text('overdriveReady'));
        setText(overdrivePct, '100%');
        overdriveBtn.setAttribute('aria-label', text('overdriveReady'));
      } else {
        setText(overdriveLabel, text('overdriveShort'));
        setText(overdrivePct, `${odPctInt}%`);
        overdriveBtn.setAttribute('aria-label', `${text('overdriveShort')} ${odPctInt}%`);
      }
      const limit=trialGoal?.limits.find(c=>c.id==='overdrive');
      if (limit) {
        const used=limit.count+'/'+limit.target;
        setText(overdriveLabel,(lang==='zh'?'超载 ':'OD ')+used);
        const advice=lang==='zh'?'本局战功已用超载 ':'Overdrives for this goal ';
        overdriveBtn.setAttribute('aria-label',overdriveBtn.getAttribute('aria-label')+' · '+advice+used);
      }
      overdriveBtn.classList.toggle('at-trial-limit',!!limit && limit.count>=limit.target);
      overdriveBtn.setAttribute('title', text('overdriveHint'));
    }

    // Long 2-line FTUE text bar removed in v9 (gracefully kept hidden)
    ftueCoach.hidden = true;
    ftueCoach.inert = true;

    // Upper-Left Vertical 5-Slot Live Skill Bar
    const gun = state.gun || {};
    const gunElem = gun.element || 'physical';
    gunElemBadge.className = `sk-elem-badge is-el-${gunElem}`;
    setText(gunElemBadge, text(`elemShort.${gunElem}`));
    const maxMag = Math.max(1, Number(gun.maxMag) || 30);
    const curMag = Math.max(0, Math.floor(Number(gun.mag) ?? maxMag));
    const reloading = Number(gun.reloadTimer) > 0;
    const reloadTotal = Math.max(0.1, Number(gun.reloadTime) || 1.5);
    if (allowTextUpdate) {
      setText(gunMagText, reloading ? text('reloading') : `${curMag}/${maxMag}`);
    }
    setScaleX(gunReloadBar, reloading ? clamp01(1 - gun.reloadTimer / reloadTotal) : clamp01(curMag / maxMag));
    gunSlotBtn.classList.toggle('is-gun', true);
    gunSlotBtn.classList.toggle('is-reloading', reloading);
    gunSlotBtn.classList.toggle('is-aiming', Boolean(state.manualAim?.active));
    gunSlotBtn.classList.toggle('is-selected', unitOpen);
    if (gunSlotBtn.dataset.elem !== gunElem) {
      if (gunSlotBtn.dataset.elem) gunSlotBtn.classList.remove(`is-el-${gunSlotBtn.dataset.elem}`);
      gunSlotBtn.classList.add(`is-el-${gunElem}`);
      gunSlotBtn.dataset.elem = gunElem;
    }

    const learned = Array.isArray(state.learnedSkills) ? state.learnedSkills : [];
    const cds = state.skillCooldowns || {};
    const upgrades = state.upgrades || {};
    const cdr = Math.min(0.7, Number(state.metaStats?.cdr) || 0);

    // Single pass to compute ranks invested per active skill
    const ranksBySkill = Object.create(null);
    for (const [cid, r] of Object.entries(upgrades)) {
      const c = getCard(cid);
      if (c && c.skillId && c.kind !== 'learn') {
        ranksBySkill[c.skillId] = (ranksBySkill[c.skillId] || 0) + (Number(r) || 0);
      }
    }

    for (let i = 0; i < MAX_ACTIVE_SKILLS; i += 1) {
      const slot = activeSlots[i];
      const sid = learned[i] || '';
      if (!sid || !SKILLS[sid]) {
        slot.slotEl.classList.add('is-empty');
        slot.slotEl.classList.remove('is-filled', 'is-cd', 'is-ready');
        if (slot.slotEl.dataset.elem) {
          slot.slotEl.classList.remove(`is-el-${slot.slotEl.dataset.elem}`);
          slot.slotEl.dataset.elem = '';
        }
        if (slot.renderedSkillId !== '') {
          slot.renderedSkillId = '';
          slot.iconHost.replaceChildren(el(doc, 'span', {class: 'sk-empty-plus', text: '+'}));
        }
        slot.cdSweep.style.removeProperty('--cd-pct');
        slot.cdSweep.hidden = true;
        slot.cdText.hidden = true;
        setText(slot.cdPill, '');
        setText(slot.rankBadge, '');
        slot.rankBadge.hidden = true;
        setText(slot.nameLabel, text('slotUnlockLv2'));
        continue;
      }
      const sk = SKILLS[sid];
      if (slot.renderedSkillId !== sid) {
        slot.renderedSkillId = sid;
        slot.iconHost.replaceChildren(catalogIcon(doc, sid, 24));
      }
      const remCd = Math.max(0, Number(cds[sid]) || 0);
      const baseCd = Math.max(0.5, (sk.baseCooldown || 5) * (1 - cdr));
      const pct = clamp01(remCd / baseCd);
      const onCd = remCd > 0.08;
      slot.slotEl.classList.remove('is-empty');
      slot.slotEl.classList.add('is-filled');
      slot.slotEl.classList.toggle('is-cd', onCd);
      slot.slotEl.classList.toggle('is-ready', !onCd);
      if (slot.slotEl.dataset.elem !== sk.damageType) {
        if (slot.slotEl.dataset.elem) slot.slotEl.classList.remove(`is-el-${slot.slotEl.dataset.elem}`);
        slot.slotEl.classList.add(`is-el-${sk.damageType}`);
        slot.slotEl.dataset.elem = sk.damageType;
      }
      slot.cdSweep.hidden = !onCd;
      slot.cdText.hidden = !onCd;
      if (onCd) {
        slot.cdSweep.style.setProperty('--cd-pct', `${Math.round(pct * 360)}deg`);
        if (allowTextUpdate) setText(slot.cdPill, `${remCd.toFixed(1)}s`);
      } else {
        setText(slot.cdPill, '');
      }
      const ranks = 1 + (ranksBySkill[sid] || 0);
      slot.rankBadge.hidden = false;
      setText(slot.rankBadge, `Lv.${ranks}`);
      setText(slot.nameLabel, localize(sk.shortName || sk.name, lang));
    }

    // Desktop Wide Side-Wing Tactical Panel (shown via CSS on >= 1080px, 10Hz text throttled)
    desktopSideWing.hidden = false;
    desktopSideWing.inert = overlayOpen || showPauseModal;
    const flankKeys=state.endless && curWave>=61;
    const keyGroup=flankKeys?lang+'-salvo':lang;
    if (lastDswLang !== keyGroup) {
      lastDswLang = keyGroup;
      setText(dswTitle, text('dswTitle'));
      setText(dswStatWaveK, text('wave'));
      setText(dswStatKillsK, text('kills'));
      setText(dswStatComboK, text('dswCombo'));
      setText(dswStatOdK, text('dswOverdrive'));
      setText(dswStatReactK, text('reactionsStat'));
      setText(dswStatLvK, text('dswRunLv'));
      setText(dswBuildTitle, text('dswLoadout'));
      setText(dswHotkeysTitle, text('hotkeysTitle'));
      dswHotkeyList.replaceChildren(
        renderHotkeyItem(text('hotkeyPause')),
        renderHotkeyItem(text('hotkeySpeed')),
        renderHotkeyItem(text('hotkeyOverdrive')),
        renderHotkeyItem(text('hotkeyAim')),
      );
      if (flankKeys) dswHotkeyList.append(renderHotkeyItem(lang==='zh'
        ?'← ↑ → · 侧炮拦截，按住左、中、右':'← ↑ → · Hold left, center or right for salvos'));
    }
    if (allowTextUpdate) {
      setText(dswStage, stageText);
      setText(dswStatWaveV, state.endless ? curWave+' / ∞' : `${curWave}/${totalWaves}`);
      setText(dswStatKillsV, formatNum(state.kills || 0, lang));
      const comboCur = Math.max(0, Math.floor(Number(state.combo?.count) || 0));
      const comboBest = Math.max(comboCur, Math.floor(Number(state.combo?.best ?? state.stats?.maxCombo) || 0));
      setText(dswStatComboV, `${comboCur}× / ${comboBest}×`);
      setText(dswStatOdV, odIsActive ? `${odActive.toFixed(1)}s` : `${odPctInt}%`);
      dswStatOdV.className = `dsw-stat-v${odIsActive ? ' is-active' : odIsReady ? ' is-ready' : ''}`;
      setText(dswStatReactV, formatNum(state.stats?.reactions || 0, lang));
      setText(dswStatLvV, `Lv.${runLv}`);

      dswGunElemPill.className = `dsw-elem-pill is-el-${gunElem}`;
      setText(dswGunElemPill, `${text('gunnerTitle')} · ${text(`elem.${gunElem}`)}`);
      setText(dswGunMag, reloading ? text('reloading') : `${curMag}/${maxMag}`);
    }

    const dswSkillsKey = `${lang}|${learned.map((sid) => `${sid}:${1 + (ranksBySkill[sid] || 0)}`).join(',')}`;
    if (dswSkillsKey !== lastDswSkillsKey) {
      lastDswSkillsKey = dswSkillsKey;
      dswSkillsList.replaceChildren();
      const validLearned = learned.filter((sid) => sid && SKILLS[sid]);
      if (validLearned.length === 0) {
        dswSkillsList.append(el(doc, 'span', {
          class: 'dsw-empty-note',
          text: text('dswEmptySkills'),
        }));
      } else {
        for (const sid of validLearned) {
          const sk = SKILLS[sid];
          const ranks = 1 + (ranksBySkill[sid] || 0);
          dswSkillsList.append(el(doc, 'span', {class: `dsw-skill-chip is-el-${sk.damageType}`}, [
            catalogIcon(doc, sid, 18),
            el(doc, 'span', {text: localize(sk.shortName || sk.name, lang)}),
            el(doc, 'span', {class: 'dsw-skill-rank', text: `Lv.${ranks}`}),
          ]));
        }
      }
    }

    // Phase badge & messages
    const pTxt = held ? text('paused') : fencePct <= 0.25 ? text('fenceDanger') : '';
    phaseBadgeNode.hidden = !pTxt;
    setText(phaseBadgeNode, pTxt);
    phaseBadgeNode.classList.toggle('is-danger', pTxt === text('fenceDanger'));

    const entryName = !state.endless && state.systems?.waves?.approach && stageSpec?.bossTitle
      ? (lang === 'zh' ? '首领接近 · ' : 'Boss approaching · ') + localize(stageSpec.bossTitle,lang)
      : '';
    const note = ui?.saveIssue && showPauseModal
      ? (lang === 'zh' ? '当前进度未保存，返回大厅可备份。' : 'Unsaved progress. Return to lobby to back up.')
      : messageText(ui?.message, lang);
    setText(messageNode, note);
    setText(liveNode, [entryName, pTxt, note].filter(Boolean).join(' · '));
  }

  function destroy() {
    if (dead) return;
    endAim();
    dead = true;
    clearInterval(timer);
    for (const id of activeTimers) clearTimeout(id);
    activeTimers.clear();
    if (resizeRaf && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(resizeRaf);
      resizeRaf = 0;
    }
    if (xpResetRaf && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(xpResetRaf);
      xpResetRaf = 0;
    }
    try { resizeObserver?.disconnect?.(); } catch { /* ignore */ }
    resizeObserver = null;
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('resize', onWindowResize);
    }
    for(const surface of [canvas,aimMap.surface]) {
      surface.removeEventListener('pointerdown', onPointerDown);
      surface.removeEventListener('pointermove', onPointerMove);
      surface.removeEventListener('pointerup', onPointerEnd);
      surface.removeEventListener('pointercancel', onPointerEnd);
      surface.removeEventListener('lostpointercapture', onPointerEnd);
    }
    shell.removeEventListener('click', onControl);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('keyup',onKeyUp);
    win?.removeEventListener?.('blur',endAim);
    doc.removeEventListener?.('visibilitychange', onVisibilityWake);
    shell.remove();
  }

  const onVisibilityWake = () => {
    if (doc.hidden) endAim();
    else if (!dead) render();
  };
  doc.addEventListener?.('visibilitychange', onVisibilityWake);

  render();
  timer = setInterval(() => {
    if (!dead && !doc.hidden) render();
  }, 180);
  if (timer && typeof timer.unref === 'function') timer.unref();

  return {render, destroy, canvas, hudCanvas, overlayRoot, panelRoot, menuRoot,paintSupply:supplySignals.paint};

  function text(key, vars) {
    try {
      if (typeof api.t === 'function') {
        const value = api.t(key, vars);
        if (typeof value === 'string' && value !== key) return value;
      }
    } catch { /* fallback */ }
    return translate(languageOf(readProfile()), key, vars);
  }
  function readState() { try { return api.getState?.() || null; } catch { return null; } }
  function readProfile() { try { return api.getProfile?.() || null; } catch { return null; } }
  function readUI() { try { return api.getUI?.() || null; } catch { return null; } }

  function releaseHold() {
    api.act('resume');
    const st = readState();
    if (st && (st.hiddenPaused === true || st.paused === true)) api.act('resume');
  }

  function messageText(value, lang) {
    if (!value) return '';
    if (typeof value === 'string') return text(value);
    if (typeof value === 'object' && value.key) return text(value.key, value.vars);
    return localize(value, lang);
  }
}

function scanBattleEnemies(enemies) {
  let aliveCount = 0;
  let activeBoss = null;
  if (Array.isArray(enemies)) {
    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      if (!e || e.dead || !(e.hp > 0)) continue;
      aliveCount += 1;
      if (!activeBoss && (e.isBoss || (typeof e.kind === 'string' && e.kind.startsWith('boss_')))) {
        activeBoss = e;
      }
    }
  }
  return {aliveCount, activeBoss};
}

function findHeroSlotIndex(state) {
  if (!Array.isArray(state?.slots)) return -1;
  return state.slots.findIndex((s) => s?.unit && (s.unit.kind === 'hero' || s.unit.type === 'hero'));
}

function controlButton(doc, testid, action) {
  return el(doc, 'button', {
    class: 'btn',
    type: 'button',
    'data-testid': testid,
    'data-action': action,
    'data-shell-control': 'true',
  });
}

function el(doc, tag, attrs, children) {
  const node = doc.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'hidden') {
        node.hidden = true;
        node.setAttribute('hidden', '');
      } else node.setAttribute(k, String(v));
    }
  }
  if (children) {
    for (const c of children) {
      if (c == null || c === false) continue;
      node.append(typeof c === 'string' || typeof c === 'number' ? doc.createTextNode(String(c)) : c);
    }
  }
  return node;
}

function setText(node, value) {
  const next = value == null ? '' : String(value);
  if (node && node.textContent !== next) node.textContent = next;
}

function setScaleX(node, pct) {
  const next = `scaleX(${clamp01(pct).toFixed(4)})`;
  if (node && node.style && node.style.transform !== next) {
    node.style.transform = next;
  }
}

function languageOf(profile) {
  return (profile?.settings?.language || profile?.language) === 'zh' ? 'zh' : 'en';
}

function screenName(ui, state) {
  const name = ui?.screen;
  if (typeof name === 'string' && SCREEN_NAMES.includes(name)) return name;
  return state ? 'battle' : 'menu';
}

function clamp01(n) { return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0)); }

function isTypingTarget(target) {
  if (!target) return false;
  const tag = String(target.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable === true;
}

function digitFromCode(code) {
  if (typeof code !== 'string') return null;
  if (code.startsWith('Digit')) return Number(code.slice(5));
  if (code.startsWith('Numpad')) return Number(code.slice(6));
  return null;
}

function menuStructuralKey(state, profile, ui, screen) {
  const lang = languageOf(profile);
  const sound = profile?.settings?.sound ? 1 : 0;
  const reduced = profile?.settings?.reducedMotion ? 1 : 0;
  const renderer = profile?.settings?.renderer === 'canvas2d' ? '2d' : 'gl';
  const cur = profile?.currencies || {};
  const liveRun = state && state.phase !== 'victory' && state.phase !== 'defeat' && state.phase !== 'abandon' ? 1 : 0;
  const eq = profile?.gear?.equipped ? Object.values(profile.gear.equipped).join(',') : '';
  const sl = profile?.gear?.slotLevels ? Object.values(profile.gear.slotLevels).join(',') : '';
  const sk = profile?.skills ? Object.values(profile.skills).join(',') : '';
  const activeGemPageIdx = Number(profile?.gems?.activePageIndex) || 0;
  const activeGemPage = Array.isArray(profile?.gems?.pages) ? profile.gems.pages[activeGemPageIdx] : null;
  const pageSocks = activeGemPage?.sockets
    ? Object.values(activeGemPage.sockets).map((arr) => (Array.isArray(arr) ? arr.join('.') : '')).join(';')
    : '';
  const sock = profile?.gems?.sockets
    ? Object.values(profile.gems.sockets).map((arr) => (Array.isArray(arr) ? arr.join('.') : '')).join(';')
    : '';
  return [
    screen,
    lang,
    sound,
    profile?.settings?.autoSupply?1:0,
    reduced,
    renderer,
    liveRun,
    profile?.commander?.level ?? 1,
    profile?.commander?.exp ?? 0,
    cur.coins ?? profile?.currency ?? 0,
    cur.blueprints ?? 0,
    cur.manuals ?? 0,
    cur.forgingStones ?? 0,
    cur.washSolvent ?? 0,
    cur.wallMats ?? 0,
    cur.keys ?? 0,
    cur.diamonds ?? 0,
    profile?.unlimitedDiamonds ? 1 : 0,
    profile?.accountCode || '',
    profile?.bastion?.level ?? 1,
    profile?.doctrines?.active || '',
    profile?.doctrines?.routes?.[profile?.doctrines?.active]?.picks?.join('') || '',
    profile?.gear?.bag?.length ?? 0,
    eq,
    sl,
    profile?.gems?.bag?.length ?? 0,
    activeGemPageIdx,
    pageSocks,
    sock,
    sk,
    profile?.campaign?.highestCleared ?? 0,
    Object.keys(profile?.campaign?.claimedChapterChests || {}).length,
    Object.keys(profile?.campaign?.claimedStageKeys || {}).length,
    profile?.patrol?.sweepsToday ?? 0,
    profile?.patrol?.lastClaimMs ?? 0,
    profile?.starterClaimed ? 1 : 0,
    Object.keys(profile?.claimedMissions || {}).length,
  ].join('|');
}

function battleCriticalKey(state, profile, ui, boss) {
  const lang = languageOf(profile);
  const sound = profile?.settings?.sound ? 1 : 0;
  const reduced = profile?.settings?.reducedMotion ? 1 : 0;
  const wave = typeof state?.wave === 'object' ? `${state.wave.current}/${state.wave.total}` : String(state?.wave ?? '');
  const fenceHp = Number.isFinite(state?.fence?.hp) ? state.fence.hp : 0;
  const fenceMax = Number.isFinite(state?.fence?.maxHp) && state.fence.maxHp > 0 ? state.fence.maxHp : 1;
  const fencePct = fenceHp / fenceMax;
  const fenceBand = fencePct <= 0.25 ? 0 : fencePct <= 0.30 ? 1 : fencePct <= 0.60 ? 2 : 3;
  const od = state?.overdrive;
  const odMax = Number.isFinite(od?.maxCharge) && od.maxCharge > 0 ? od.maxCharge : 100;
  const odMode = (Number(od?.activeTimer) || 0) > 0 ? 2 : (Number(od?.charge) || 0) >= odMax ? 1 : 0;
  const bossEnraged = boss ? (boss.hp / Math.max(1, boss.maxHp) <= 0.35 ? 1 : 0) : -1;
  return [
    state?.runId || '',
    ui?.selectedSlot ?? -1,
    ui?.message || '',
    ui?.saveIssue || '',
    lang,
    sound,
    profile?.settings?.autoSupply?1:0,
    reduced,
    state?.phase || '',
    state?.paused ? 1 : 0,
    state?.hiddenPaused ? 1 : 0,
    state?.speed ?? 1,
    ui?.entryPacing ? 1 : 0,
    state?.stageNum ?? state?.stageNumber ?? '',
    wave,
    state?.level ?? state?.draftLevel ?? 0,
    fenceBand,
    state?.fence?.immunityHits ?? state?.wallImmunity ?? 0,
    state?.gun?.reloadTimer > 0 ? 1 : 0,
    state?.gun?.element || '',
    state?.manualAim?.active ? 1 : 0,
    (state?.learnedSkills || []).join(','),
    Object.keys(state?.upgrades || {}).length,
    state?.eliteRoulette?.id || '',
    state?.systems?.supplyRecap?.boxes||0,
    state?.systems?.rematch?.picks?.length??'',
    state?.systems?.rematch?.active?.wave??'',
    state?.systems?.rematch?.active?.firstIndex??'',
    odMode,
    boss ? `${boss.kind}:${bossEnraged}` : '',
  ].join('|');
}

function battleFastKey(state, scan) {
  const od = state?.overdrive;
  const odActiveTick = od && od.activeTimer > 0 ? Math.ceil(od.activeTimer * 10) : 0;
  const boss = scan.activeBoss;
  return [
    scan.aliveCount,
    state?.director?.queue?.length ?? 0,
    state?.kills ?? 0,
    Math.ceil(state?.fence?.hp ?? 0),
    Math.floor(state?.xp ?? 0),
    state?.gun?.mag ?? 0,
    Math.floor(od?.charge ?? 0),
    odActiveTick,
    state?.combo?.count ?? 0,
    state?.combo?.best ?? 0,
    state?.stats?.reactions ?? 0,
    boss ? Math.ceil(boss.hp) : 0,
  ].join('|');
}
