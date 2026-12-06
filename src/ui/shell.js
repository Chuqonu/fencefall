/**
 * Fencefall v6 (1:1 《向僵尸开炮》) — App Shell & In-Battle HUD.
 *
 * - Non-battle screens: Slim Top App Bar (Commander Lv, Power, Coins/Diamonds/Keys,
 *   Sound, ZH/EN, Settings) + Sticky 5-Tab Bottom Navigation (`战斗/装备/技能/防线/图鉴`).
 * - Battle screen:
 *   - Compact Top Bar: Stage #N, Wave X/20, Enemies Remaining, Wall HP + Immunity (`🛡️×N`),
 *     Speed toggle (`1×/2×/3×`), Pause, Menu + Run XP Bar (`Lv.X`).
 *   - Top Boss HP Banner (Wave 20 Boss): Boss icon, Name, Tier, Multi-segment HP bar (`×N`),
 *     and live Weakness / Immunity badges.
 *   - Bottom 5-Slot Live Skill Bar: Slot 0 Gun (mag/reload/element/aim) + 4 Active Skills
 *     with conic-gradient cooldown sweep rings & rank badges.
 *   - Canvas pointer down/move/up Manual Aim (`控枪`) wired directly to `manualAim`.
 */
import {ARENA, MAX_ACTIVE_SKILLS, WAVES_PER_STAGE, slotGeometry} from '../shared.js';
import {CAMERA_3D, unprojectScreen} from '../render/camera3d.js';
import {ENEMIES, getEnemyResists, getEnemyWeaknesses} from '../data/enemies.js';
import {SKILLS, getCard} from '../data/skills.js';
import {getStageSpec, stageNumber} from '../data/expeditions.js';
import {computeMetaStats, getActionableBadges} from '../systems/progression.js';
import {catalogIcon, currencyIcon, navIcon} from './icons.js';
import {formatNum, localize, t as translate} from '../i18n.js';

const CYCLE_SPEEDS = [1, 2, 3];
const SCREEN_NAMES = ['menu', 'battle', 'armory', 'skills', 'bastion', 'codex', 'settings', 'howto', 'results'];

const BOTTOM_TABS = Object.freeze([
  {name: 'menu', icon: 'battle', labelKey: 'tabBattle'},
  {name: 'armory', icon: 'armory', labelKey: 'tabArmory'},
  {name: 'skills', icon: 'skills', labelKey: 'tabSkills'},
  {name: 'bastion', icon: 'bastion', labelKey: 'tabBastion'},
  {name: 'codex', icon: 'codex', labelKey: 'tabCodex'},
]);

const BOSS_BAR_COLORS = Object.freeze([
  '#ef4444', '#f97316', '#f59e0b', '#84cc16', '#10b981', '#06b6d4', '#8b5cf6', '#ec4899',
]);

export function mountShell(root, api) {
  if (!root || typeof root.appendChild !== 'function') {
    throw new Error('mountShell requires a root element');
  }
  if (!api || typeof api.act !== 'function') {
    throw new Error('mountShell requires an api');
  }

  const doc = root.ownerDocument || globalThis.document;
  const shell = el(doc, 'div', {class: 'shell', 'data-testid': 'shell-root'});

  // =========================================================================
  // 1. NON-BATTLE TOP APP BAR
  // =========================================================================
  const topbar = el(doc, 'header', {class: 'topbar', 'data-testid': 'topbar'});
  const cmdLvNode = el(doc, 'span', {class: 'top-cmd-lv', 'data-testid': 'topbar-cmd-lv', text: 'Lv.1'});
  const powerValNode = el(doc, 'strong', {class: 'top-power-val', 'data-testid': 'topbar-power', text: '0'});
  const brand = el(doc, 'div', {class: 'brand'}, [
    el(doc, 'span', {class: 'brand-crest', 'aria-hidden': 'true'}, [catalogIcon(doc, 'hero', 28)]),
    el(doc, 'div', {class: 'brand-copy'}, [
      el(doc, 'h1', {class: 'brand-title', 'data-testid': 'title'}),
      el(doc, 'div', {class: 'brand-sub-row'}, [
        cmdLvNode,
        el(doc, 'span', {class: 'top-power-chip'}, [
          navIcon(doc, 'power', 11),
          powerValNode,
        ]),
      ]),
    ]),
  ]);
  const titleNode = brand.querySelector('[data-testid="title"]');

  const coinVal = el(doc, 'strong', {'data-testid': 'topbar-currency-value'});
  const diaVal = el(doc, 'strong', {'data-testid': 'topbar-diamonds-value'});
  const keyVal = el(doc, 'strong', {'data-testid': 'topbar-keys-value'});

  const diaChip = el(doc, 'span', {class: 'top-chip is-dia', 'data-testid': 'topbar-diamonds'}, [currencyIcon(doc, 'diamonds', 13), diaVal]);
  const currenciesBar = el(doc, 'div', {class: 'top-currencies'}, [
    el(doc, 'span', {class: 'top-chip is-coin', 'data-testid': 'topbar-currency'}, [currencyIcon(doc, 'coins', 13), coinVal]),
    diaChip,
    el(doc, 'span', {class: 'top-chip is-key', 'data-testid': 'topbar-keys'}, [currencyIcon(doc, 'keys', 13), keyVal]),
  ]);

  const langGroup = el(doc, 'div', {class: 'lang-seg', role: 'group'});
  const langZh = controlButton(doc, 'btn-language-zh', 'language');
  langZh.className = 'btn seg-btn';
  langZh.dataset.value = 'zh';
  const langEn = controlButton(doc, 'btn-language-en', 'language');
  langEn.className = 'btn seg-btn';
  langEn.dataset.value = 'en';
  langGroup.append(langZh, langEn);

  const soundButton = controlButton(doc, 'btn-sound', 'sound');
  soundButton.className = 'btn icon-btn';
  const settingsBtn = controlButton(doc, 'btn-topbar-settings', 'screen');
  settingsBtn.className = 'btn icon-btn';
  settingsBtn.dataset.name = 'settings';
  settingsBtn.append(navIcon(doc, 'settings', 16));

  const tools = el(doc, 'div', {class: 'top-tools'}, [currenciesBar, soundButton, langGroup, settingsBtn]);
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
  // 3. IN-BATTLE COMPACT TOP HUD + BOSS HP BANNER
  // =========================================================================
  const hud = el(doc, 'header', {class: 'hud battle-top', 'data-testid': 'hud'});

  const stageChip = el(doc, 'span', {class: 'hud-stage-pill', 'data-testid': 'hud-stage'});
  const waveValue = el(doc, 'strong', {class: 'hud-wave-val', 'data-testid': 'hud-wave-value'});
  const remainValue = el(doc, 'span', {class: 'hud-rem-val', 'data-testid': 'hud-enemies-left'});

  const fenceValue = el(doc, 'strong', {class: 'wall-hp-val', 'data-testid': 'hud-fence-value'});
  const fenceFill = el(doc, 'div', {class: 'meter-fill'});
  const fenceMeter = el(doc, 'div', {class: 'wall-hp-pill', 'data-testid': 'hud-fence'}, [
    el(doc, 'span', {class: 'wall-hp-icon', 'aria-hidden': 'true'}, [navIcon(doc, 'shield', 13)]),
    el(doc, 'div', {class: 'wall-hp-body'}, [
      fenceValue,
      el(doc, 'div', {class: 'meter-track'}, [fenceFill]),
    ]),
  ]);
  const immunityBadge = el(doc, 'span', {class: 'hud-chip hud-aegis-chip', 'data-testid': 'hud-wall-immunity', hidden: true});

  const speedButton = controlButton(doc, 'btn-speed-cycle', 'speedCycle');
  speedButton.className = 'btn hud-ctrl-btn is-speed';
  const pauseButton = controlButton(doc, 'btn-pause', 'pause');
  pauseButton.className = 'btn hud-ctrl-btn is-pause';
  const menuButton = controlButton(doc, 'btn-fight-menu', 'screen');
  menuButton.className = 'btn hud-ctrl-btn is-menu';
  menuButton.dataset.name = 'menu';
  menuButton.append(navIcon(doc, 'menu', 15));

  const hudRow1 = el(doc, 'div', {class: 'hud-row-main'}, [
    el(doc, 'div', {class: 'hud-left'}, [stageChip, waveValue, remainValue]),
    el(doc, 'div', {class: 'hud-center'}, [fenceMeter, immunityBadge]),
    el(doc, 'div', {class: 'hud-right'}, [speedButton, pauseButton, menuButton]),
  ]);

  // Run XP Strip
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

  hud.append(hudRow1, xpStrip, bossBanner, phaseBadgeNode, messageNode, liveNode);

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
  // 4b. FEVER OVERDRIVE TRIGGER BUTTON, FTUE MICRO-COACH & DESKTOP SIDE-WING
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
    button.dataset.name = tab.name;
    const iconWrap = el(doc, 'span', {class: 'tab-icon'}, [navIcon(doc, tab.icon, 21)]);
    const dot = el(doc, 'span', {class: 'tab-dot', hidden: true});
    const countPill = el(doc, 'span', {
      class: 'tab-count',
      'data-testid': `tab-badge-${tab.name}`,
      hidden: true,
    });
    iconWrap.append(dot, countPill);
    const labelNode = el(doc, 'span', {class: 'tab-label'});
    button.append(iconWrap, labelNode);
    bottomNav.append(button);
    screenButtons.set(tab.name, {button, labelNode, dot, countPill, labelKey: tab.labelKey});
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

  shell.append(
    topbar,
    body,
    hud,
    overdriveBtn,
    ftueCoach,
    skillBar,
    desktopSideWing,
    overlayRoot,
    menuRoot,
    bottomNav,
  );
  root.replaceChildren(shell);

  // =========================================================================
  // POINTER MANUAL AIM (控枪) + HERO INSPECTOR TAP + LAYOUT CACHE
  // =========================================================================
  let dead = false;
  let pointerState = null;
  let lastKey = '';
  let lastPaint = 0;
  let lastBossId = '';
  let lastOdPctCss = '';
  let lastDswLang = '';
  let lastDswSkillsKey = '';
  let timer = 0;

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
  let resizeRaf = 0;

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
    const sx = Math.max(0, Math.min(ARENA.width, (clientX - rect.left - offsetX) / fit));
    const sy = Math.max(0, Math.min(ARENA.height, (clientY - rect.top - offsetY) / fit));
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

    // Batch ALL DOM geometry reads before any style writes (zero forced layout thrashing!)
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
      const bLeft = Math.max(0, Math.round(frameBox.left - shellBox.left));
      const bWidth = Math.round(frameBox.width);
      const bTop = Math.max(0, Math.round(frameBox.top - shellBox.top));
      const bHeight = Math.round(frameBox.height);
      if (bLeft !== layoutCache.boardLeft) {
        layoutCache.boardLeft = bLeft;
        shell.style?.setProperty?.('--board-left', `${bLeft}px`);
      }
      if (bWidth !== layoutCache.boardWidth) {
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
  const onWindowResize = () => scheduleLayoutMeasure();
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('resize', onWindowResize, {passive: true});
  }

  let resizeObserver = null;
  if (typeof globalThis.ResizeObserver === 'function') {
    try {
      resizeObserver = new globalThis.ResizeObserver(() => scheduleLayoutMeasure());
      for (const target of [shell, fieldFrame, topbar, hud, bottomNav]) {
        try { resizeObserver.observe(target); } catch { /* ignore stub nodes */ }
      }
    } catch {
      resizeObserver = null;
    }
  }

  function onPointerDown(event) {
    if (dead || (event.button != null && event.button !== 0)) return;
    const state = readState();
    const ui = readUI();
    if (!state || screenName(ui, state) !== 'battle' || isOverlayBlocking(state)) return;
    const pos = clientToArena(event.clientX, event.clientY);
    if (!pos) return;
    const heroDeckY = Number.isFinite(CAMERA_3D.deckHeroY) ? CAMERA_3D.deckHeroY : 604;
    const heroTopY = Math.min(CAMERA_3D.parapetTopY, heroDeckY - 66);
    const heroBotY = Math.min(ARENA.height - 14, heroDeckY + 18);
    const nearHero = pos.sy >= heroTopY && pos.sy <= heroBotY && Math.abs(pos.sx - ARENA.heroX) <= 46;
    pointerState = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      aiming: !nearHero && state.phase === 'playing' && !state.paused,
      nearHero,
    };
    try { canvas.setPointerCapture?.(event.pointerId); } catch { /* ignore */ }
    if (pointerState.aiming) {
      api.act('manualAim', {active: true, x: pos.x, y: pos.y});
      maybeDismissHint();
    }
  }

  function onPointerMove(event) {
    if (dead || !pointerState || pointerState.id !== event.pointerId) return;
    const state = readState();
    if (!state || state.phase !== 'playing' || state.paused || isOverlayBlocking(state)) return;
    const pos = clientToArena(event.clientX, event.clientY);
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
    const wasAiming = pointerState.aiming;
    const wasNearHero = pointerState.nearHero;
    const dist = Math.hypot(event.clientX - pointerState.startX, event.clientY - pointerState.startY);
    pointerState = null;
    try { canvas.releasePointerCapture?.(event.pointerId); } catch { /* ignore */ }

    if (wasAiming) {
      const pos = clientToArena(event.clientX, event.clientY) || {x: ARENA.heroX, y: ARENA.fenceY * 0.5};
      api.act('manualAim', {active: false, x: pos.x, y: pos.y});
    } else if (wasNearHero && dist <= 24) {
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
      const cur = Number(state?.speed) || 1;
      const idx = CYCLE_SPEEDS.indexOf(cur);
      const next = CYCLE_SPEEDS[(idx + 1) % CYCLE_SPEEDS.length];
      api.act('speed', {value: next});
      maybeDismissHint();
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
      api.act('screen', {name: button.dataset.name});
      return;
    }
    if (action === 'resume') releaseHold();
    else if (action === 'pause' || action === 'sound') api.act(action);
  }

  function onKey(event) {
    if (dead || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (isTypingTarget(event.target)) return;
    const state = readState();
    const ui = readUI();
    const screen = screenName(ui, state);

    if (event.code === 'Escape') {
      if (screen !== 'battle' && state && !isTerminalPhase(state.phase)) {
        event.preventDefault();
        api.act('screen', {name: 'battle'});
      } else if (screen === 'battle' && Number(ui?.selectedSlot) >= 0) {
        event.preventDefault();
        api.act('selectSlot', {index: -1});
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
        api.act('chooseDraft', {index: digit - 1});
      }
      return;
    }
    if (!isOverlayBlocking(state) && digit >= 1 && digit <= 3) {
      event.preventDefault();
      api.act('speed', {value: CYCLE_SPEEDS[digit - 1]});
      maybeDismissHint();
    }
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerEnd);
  canvas.addEventListener('pointercancel', onPointerEnd);
  shell.addEventListener('click', onControl);
  doc.addEventListener('keydown', onKey);

  // =========================================================================
  // RENDER & LIVE HUD PAINT LOOP
  // =========================================================================
  function render() {
    if (dead) return;
    const state = readState();
    const profile = readProfile();
    const ui = readUI();
    const key = structuralKey(state, profile, ui);
    const now = globalThis.performance?.now?.() ?? Date.now();
    if (key === lastKey && now - lastPaint < 120) return;
    lastKey = key;
    lastPaint = now;
    paint(state, profile, ui);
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

  function paint(state, profile, ui) {
    const lang = languageOf(profile);
    const screen = screenName(ui, state);
    lastScreen = screen;
    const phaseName = state?.phase || '';
    const paused = Boolean(state?.paused);
    const hiddenPaused = Boolean(state?.hiddenPaused);
    const liveRun = Boolean(state && !isTerminalPhase(state.phase));
    const rouletteOpen = Boolean(state?.eliteRoulette && !state.eliteRoulette.resolved) || phaseName === 'roulette';
    const overlayOpen = screen === 'battle' && (phaseName === 'draft' || rouletteOpen);

    setText(titleNode, text('title'));
    const nextLangAttr = lang === 'zh' ? 'zh-CN' : 'en';
    if (doc.documentElement.lang !== nextLangAttr) {
      doc.documentElement.lang = nextLangAttr;
    }
    const nextDocTitle = `${text('title')} · ${text('subtitle')}`;
    if (doc.title !== nextDocTitle) doc.title = nextDocTitle;

    shell.dataset.screen = screen;
    shell.dataset.phase = phaseName;
    shell.dataset.paused = paused ? 'true' : 'false';
    shell.classList.toggle('is-menu', screen !== 'battle');
    shell.classList.toggle('is-battle', screen === 'battle');
    shell.classList.toggle('is-paused', paused || hiddenPaused);
    shell.classList.toggle('is-draft', overlayOpen);
    shell.classList.toggle('is-victory', phaseName === 'victory');
    shell.classList.toggle('is-defeat', phaseName === 'defeat' || phaseName === 'abandon');
    shell.classList.toggle('is-reduced-motion', profile?.settings?.reducedMotion === true);

    const menuOpen = screen !== 'battle';
    fieldSlot.inert = menuOpen || overlayOpen;
    panelWrap.inert = menuOpen;
    hud.inert = menuOpen;
    skillBar.inert = menuOpen;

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
    const unitOpen = screen === 'battle' && selected >= 0 && Boolean(state?.slots?.[selected]?.unit) && !overlayOpen;
    shell.classList.toggle('is-unit-open', unitOpen);
    overlayRoot.classList.toggle('is-open', overlayOpen);
    overlayRoot.classList.toggle('is-modal', overlayOpen);
    menuRoot.classList.toggle('is-open', menuOpen);

    // --- Non-Battle Topbar & Global Actionable 5-Tab Bottom Nav ---
    // Skip computeMetaStats() & getActionableBadges() completely during battle!
    if (menuOpen) {
      const metaStats = profile ? computeMetaStats(profile) : null;
      const cur = profile?.currencies || {};
      setText(cmdLvNode, `Lv.${profile?.commander?.level || 1}`);
      setText(powerValNode, formatNum(metaStats?.combatPower || 0, lang));
      const unlimitedDia = profile?.unlimitedDiamonds === true;
      diaChip.classList.toggle('is-unlimited', unlimitedDia);
      setText(coinVal, formatNum(cur.coins ?? profile?.currency ?? 0, lang));
      setText(diaVal, unlimitedDia ? '∞' : formatNum(cur.diamonds ?? 0, lang));
      setText(keyVal, formatNum(cur.keys ?? 0, lang));

      const soundOn = profile?.settings?.sound === true;
      setText(langZh, '中');
      setText(langEn, 'EN');
      langZh.classList.toggle('is-active', lang === 'zh');
      langEn.classList.toggle('is-active', lang === 'en');
      langZh.setAttribute('aria-pressed', lang === 'zh' ? 'true' : 'false');
      langEn.setAttribute('aria-pressed', lang === 'en' ? 'true' : 'false');

      const soundIconKey = soundOn ? 'soundOn' : 'soundOff';
      if (soundButton.dataset.iconKey !== soundIconKey) {
        soundButton.dataset.iconKey = soundIconKey;
        soundButton.replaceChildren(navIcon(doc, soundIconKey, 16));
      }
      soundButton.classList.toggle('is-active', soundOn);
      soundButton.setAttribute('aria-label', soundOn ? text('soundOn') : text('soundOff'));
      settingsBtn.classList.toggle('is-active', screen === 'settings');
      settingsBtn.setAttribute('aria-label', text('settings'));

      const badges = profile ? getActionableBadges(profile) : null;
      const badgeCounts = {
        menu: badges?.menu || 0,
        armory: badges?.armory || 0,
        skills: badges?.skills || 0,
        bastion: badges?.bastion || 0,
        codex: 0,
      };
      const activeTab = screen === 'results' ? 'menu' : (screen === 'settings' || screen === 'howto') ? 'codex' : screen;
      for (const [name, entry] of screenButtons) {
        setText(entry.labelNode, text(entry.labelKey));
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
      overdriveBtn.hidden = true;
      overdriveBtn.inert = true;
      ftueCoach.hidden = true;
      ftueCoach.inert = true;
      desktopSideWing.hidden = true;
      desktopSideWing.inert = true;
      return;
    }

    // --- In-Battle HUD ---
    const sNum = state.stageNum || state.stageNumber || stageNumber(state.stageId || state.expedition) || 1;
    const curWave = typeof state.wave === 'object' ? (state.wave.current || 1) : (Number(state.wave) || 1);
    const totalWaves = typeof state.wave === 'object' ? (state.wave.total || WAVES_PER_STAGE) : WAVES_PER_STAGE;
    const aliveCount = Array.isArray(state.enemies) ? state.enemies.filter((e) => e && !e.dead && e.hp > 0).length : 0;
    const queuedCount = Array.isArray(state.director?.queue) ? state.director.queue.length : 0;
    const remCount = aliveCount + queuedCount;
    const stageText = lang === 'zh' ? `第${sNum}关` : `S${sNum}`;

    setText(stageChip, stageText);
    setText(waveValue, lang === 'zh' ? `波 ${curWave}/${totalWaves}` : `W ${curWave}/${totalWaves}`);
    setText(remainValue, text('enemiesLeft', {n: remCount}));

    const fenceHp = Number.isFinite(state.fence?.hp) ? state.fence.hp : 0;
    const fenceMax = Number.isFinite(state.fence?.maxHp) && state.fence.maxHp > 0 ? state.fence.maxHp : 1;
    const fencePct = clamp01(fenceHp / fenceMax);
    setText(fenceValue, `${formatNum(Math.ceil(Math.max(0, fenceHp)), lang)}/${formatNum(Math.ceil(fenceMax), lang)}`);
    const fenceState = fencePct <= 0.3 ? ' is-low' : fencePct <= 0.6 ? ' is-mid' : '';
    fenceFill.className = `meter-fill${fenceState}`;
    fenceMeter.className = `wall-hp-pill${fenceState}`;
    setWidth(fenceFill, fencePct);

    const immHits = Math.max(0, Math.floor(Number(state.fence?.immunityHits ?? state.wallImmunity) || 0));
    immunityBadge.hidden = immHits <= 0;
    if (immHits > 0) setText(immunityBadge, `🛡️×${immHits}`);

    const spd = Number(state.speed) || 1;
    setText(speedButton, `${spd}×`);
    speedButton.disabled = isTerminalPhase(phaseName);

    const held = paused || hiddenPaused;
    pauseButton.disabled = isTerminalPhase(phaseName);
    pauseButton.setAttribute('data-action', held ? 'resume' : 'pause');
    const pKey = held ? 'play' : 'pause';
    if (pauseButton.dataset.iconKey !== pKey) {
      pauseButton.dataset.iconKey = pKey;
      pauseButton.replaceChildren(navIcon(doc, pKey, 15));
    }

    // XP bar & Run Level
    const runLv = Math.max(1, Number(state.level) || ((Number(state.draftLevel) || 0) + 1));
    const xp = Number(state.xp) || 0;
    const nextXp = Math.max(1, Number(state.nextDraftXp) || 20);
    setText(xpLabel, `Lv.${runLv}`);
    setText(xpValue, `${Math.floor(xp)}/${Math.ceil(nextXp)}`);
    setWidth(xpFill, clamp01(xp / nextXp));

    manualAimPill.hidden = !(state.manualAim && state.manualAim.active);
    if (!manualAimPill.hidden) setText(manualAimPill, text('manualAimOn'));

    // Boss HP Banner (multi-segment HP bar + Weakness/Immunity tags)
    const activeBoss = Array.isArray(state.enemies)
      ? state.enemies.find((e) => e && !e.dead && e.hp > 0 && (e.isBoss || String(e.kind || '').startsWith('boss_')))
      : null;
    shell.classList.toggle('has-boss', Boolean(activeBoss));
    if (activeBoss) {
      bossBanner.hidden = false;
      const bDef = ENEMIES[activeBoss.kind] || null;
      const spec = getStageSpec(sNum);
      const bName = (spec?.boss === activeBoss.kind && spec?.bossTitle)
        ? localize(spec.bossTitle, lang)
        : (bDef ? localize(bDef.name, lang) : activeBoss.kind);
      setText(bossNameNode, bName);
      setText(bossTierNode, bDef?.bossTier ? `Tier ${bDef.bossTier}` : 'BOSS');
      const hp = Math.max(0, Number(activeBoss.hp) || 0);
      const maxHp = Math.max(1, Number(activeBoss.maxHp) || 1);
      const totalBars = bDef?.bossTier === 'S+' ? 20 : bDef?.bossTier === 'S' ? 15 : bDef?.bossTier === 'A' ? 12 : 8;
      const perBar = maxHp / totalBars;
      const exactBars = hp / perBar;
      const curBarIdx = Math.min(totalBars - 1, Math.floor(Math.max(0, exactBars - 1e-6)));
      const barFillPct = clamp01(exactBars - curBarIdx);
      const barsLeft = Math.max(1, Math.ceil(exactBars));
      const barCol = BOSS_BAR_COLORS[curBarIdx % BOSS_BAR_COLORS.length];

      setText(bossHpTextNode, `${formatNum(hp, lang)} / ${formatNum(maxHp, lang)}`);
      setText(bossBarsCountNode, `×${barsLeft}`);
      bossBanner.classList.toggle('is-enraged', hp / maxHp <= 0.35);
      bossBanner.style?.setProperty?.('--boss-bar-color', barCol);
      bossTrackFill.style.background = barCol;
      setWidth(bossTrackFill, barFillPct);
      bossTrackUnder.style.background = curBarIdx > 0
        ? BOSS_BAR_COLORS[(curBarIdx - 1) % BOSS_BAR_COLORS.length]
        : 'rgba(15, 23, 32, 0.9)';

      const bossKey = `${activeBoss.kind}:${lang}`;
      if (lastBossId !== bossKey) {
        lastBossId = bossKey;
        bossIconHost.replaceChildren(catalogIcon(doc, activeBoss.kind, 38));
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

    // Interactive Fever Overdrive Button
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
    overdriveBtn.inert = overlayOpen;
    overdriveBtn.className = `btn overdrive-btn ${odIsActive ? 'is-active' : odIsReady ? 'is-ready' : 'is-charging'}`;
    overdriveBtn.disabled = !odIsReady || isTerminalPhase(phaseName) || held || overlayOpen;
    const odPctCss = `${Math.round(odRatio * 100)}%`;
    if (lastOdPctCss !== odPctCss) {
      lastOdPctCss = odPctCss;
      overdriveBtn.style?.setProperty?.('--od-pct', odPctCss);
    }
    setWidth(overdriveFill, odRatio);
    if (odIsActive) {
      const secStr = odActive.toFixed(1);
      setText(overdriveLabel, lang === 'zh' ? '超载狂热' : 'OVERDRIVE');
      setText(overdrivePct, `${secStr}s`);
      overdriveBtn.setAttribute('aria-label', text('overdriveActive', {sec: secStr}));
    } else if (odIsReady) {
      setText(overdriveLabel, text('overdriveReady'));
      setText(overdrivePct, '100%');
      overdriveBtn.setAttribute('aria-label', text('overdriveReady'));
    } else {
      setText(overdriveLabel, lang === 'zh' ? '超载' : 'OVERDRIVE');
      setText(overdrivePct, `${odPctInt}%`);
      overdriveBtn.setAttribute('aria-label', `${lang === 'zh' ? '超载' : 'OVERDRIVE'} ${odPctInt}%`);
    }
    overdriveBtn.setAttribute('title', text('overdriveHint'));

    // In-Battle FTUE Micro-Coach (Waves 1-3 until dismissed or manual-aim/speed used)
    const showFtue = !isTerminalPhase(phaseName)
      && !overlayOpen
      && !unitOpen
      && curWave >= 1
      && curWave <= 3
      && profile?.hintDismissed !== true;
    ftueCoach.hidden = !showFtue;
    ftueCoach.inert = !showFtue;
    if (showFtue) {
      setText(ftueCoachText, text('ftueAimSpeedHint'));
      ftueDismissBtn.setAttribute('aria-label', text('ftueDismiss'));
    }

    // Upper-Left Vertical 5-Slot Live Skill Bar
    const gun = state.gun || {};
    const gunElem = gun.element || 'physical';
    gunElemBadge.className = `sk-elem-badge is-el-${gunElem}`;
    setText(gunElemBadge, text(`elemShort.${gunElem}`));
    const maxMag = Math.max(1, Number(gun.maxMag) || 30);
    const curMag = Math.max(0, Math.floor(Number(gun.mag) ?? maxMag));
    const reloading = Number(gun.reloadTimer) > 0;
    const reloadTotal = Math.max(0.1, Number(gun.reloadTime) || 1.5);
    setText(gunMagText, reloading ? text('reloading') : `${curMag}/${maxMag}`);
    setWidth(gunReloadBar, reloading ? clamp01(1 - gun.reloadTimer / reloadTotal) : clamp01(curMag / maxMag));
    gunSlotBtn.className = `sk-slot is-gun is-el-${gunElem}${reloading ? ' is-reloading' : ''}${state.manualAim?.active ? ' is-aiming' : ''}${unitOpen ? ' is-selected' : ''}`;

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
        slot.slotEl.className = 'sk-slot is-empty';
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
        setText(slot.nameLabel, lang === 'zh' ? '2级解锁' : 'Lv.2+');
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
      slot.slotEl.className = `sk-slot is-filled is-el-${sk.damageType}${onCd ? ' is-cd' : ' is-ready'}`;
      slot.cdSweep.hidden = !onCd;
      slot.cdText.hidden = !onCd;
      if (onCd) {
        slot.cdSweep.style.setProperty('--cd-pct', `${Math.round(pct * 360)}deg`);
        setText(slot.cdPill, `${remCd.toFixed(1)}s`);
      } else {
        setText(slot.cdPill, '');
      }
      const ranks = 1 + (ranksBySkill[sid] || 0);
      slot.rankBadge.hidden = false;
      setText(slot.rankBadge, `Lv.${ranks}`);
      setText(slot.nameLabel, localize(sk.shortName || sk.name, lang));
    }

    // Desktop Wide Side-Wing Tactical Panel (shown via CSS on >= 1080px)
    desktopSideWing.hidden = false;
    desktopSideWing.inert = overlayOpen;
    if (lastDswLang !== lang) {
      lastDswLang = lang;
      setText(dswTitle, lang === 'zh' ? '战地战术终端' : 'TACTICAL TELEMETRY');
      setText(dswStatWaveK, text('wave'));
      setText(dswStatKillsK, text('kills'));
      setText(dswStatComboK, lang === 'zh' ? '连击 / 最高' : 'Combo / Best');
      setText(dswStatOdK, lang === 'zh' ? '超载能量' : 'Overdrive');
      setText(dswStatReactK, text('reactionsStat'));
      setText(dswStatLvK, lang === 'zh' ? '局内等级' : 'Run Lv');
      setText(dswBuildTitle, lang === 'zh' ? '当前构筑' : 'ACTIVE LOADOUT');
      setText(dswHotkeysTitle, text('hotkeysTitle'));
      dswHotkeyList.replaceChildren(
        renderHotkeyItem(text('hotkeyPause')),
        renderHotkeyItem(text('hotkeySpeed')),
        renderHotkeyItem(text('hotkeyOverdrive')),
        renderHotkeyItem(text('hotkeyAim')),
      );
    }
    setText(dswStage, stageText);
    setText(dswStatWaveV, `${curWave}/${totalWaves}`);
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

    const dswSkillsKey = `${lang}|${learned.map((sid) => `${sid}:${1 + (ranksBySkill[sid] || 0)}`).join(',')}`;
    if (dswSkillsKey !== lastDswSkillsKey) {
      lastDswSkillsKey = dswSkillsKey;
      dswSkillsList.replaceChildren();
      const validLearned = learned.filter((sid) => sid && SKILLS[sid]);
      if (validLearned.length === 0) {
        dswSkillsList.append(el(doc, 'span', {
          class: 'dsw-empty-note',
          text: lang === 'zh' ? '升级三选一解锁主动技能' : 'Level up to unlock active skills',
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

    const note = messageText(ui?.message, lang);
    setText(messageNode, note);
    setText(liveNode, [pTxt, note].filter(Boolean).join(' · '));
  }

  function destroy() {
    if (dead) return;
    dead = true;
    clearInterval(timer);
    if (resizeRaf && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(resizeRaf);
      resizeRaf = 0;
    }
    try { resizeObserver?.disconnect?.(); } catch { /* ignore */ }
    resizeObserver = null;
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('resize', onWindowResize);
    }
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerEnd);
    canvas.removeEventListener('pointercancel', onPointerEnd);
    shell.removeEventListener('click', onControl);
    doc.removeEventListener('keydown', onKey);
    shell.remove();
  }

  render();
  timer = setInterval(() => render(), 140);
  if (timer && typeof timer.unref === 'function') timer.unref();

  return {render, destroy, canvas, hudCanvas, overlayRoot, panelRoot, menuRoot};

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

function setWidth(node, pct) {
  const next = `${Math.round(clamp01(pct) * 1000) / 10}%`;
  if (node && node.style.width !== next) node.style.width = next;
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

function structuralKey(state, profile, ui) {
  const screen = screenName(ui, state);
  const lang = languageOf(profile);
  const sound = profile?.settings?.sound ? 1 : 0;
  const reduced = profile?.settings?.reducedMotion ? 1 : 0;
  const renderer = profile?.settings?.renderer === 'canvas2d' ? '2d' : 'gl';

  if (screen !== 'battle') {
    const cur = profile?.currencies || {};
    const liveRun = state && state.phase !== 'victory' && state.phase !== 'defeat' && state.phase !== 'abandon' ? 1 : 0;
    const eq = profile?.gear?.equipped ? Object.values(profile.gear.equipped).join(',') : '';
    const sl = profile?.gear?.slotLevels ? Object.values(profile.gear.slotLevels).join(',') : '';
    const sk = profile?.skills ? Object.values(profile.skills).join(',') : '';
    const sock = profile?.gems?.sockets
      ? Object.values(profile.gems.sockets).map((arr) => (Array.isArray(arr) ? arr.join('.') : '')).join(';')
      : '';
    return [
      screen,
      lang,
      sound,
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
      profile?.gear?.bag?.length ?? 0,
      eq,
      sl,
      profile?.gems?.bag?.length ?? 0,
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

  const wave = typeof state?.wave === 'object' ? `${state.wave.current}/${state.wave.total}` : String(state?.wave ?? '');
  const boss = Array.isArray(state?.enemies)
    ? state.enemies.find((e) => e && !e.dead && e.hp > 0 && (e.isBoss || String(e.kind || '').startsWith('boss_')))
    : null;
  const od = state?.overdrive;
  const odActiveTick = od && od.activeTimer > 0 ? Math.ceil(od.activeTimer * 10) : 0;
  return [
    screen,
    ui?.selectedSlot ?? -1,
    ui?.message || '',
    lang,
    sound,
    reduced,
    profile?.hintDismissed ? 1 : 0,
    state?.phase || '',
    state?.paused ? 1 : 0,
    state?.hiddenPaused ? 1 : 0,
    state?.speed ?? 1,
    state?.stageNum ?? state?.stageNumber ?? '',
    wave,
    state?.enemies?.length ?? 0,
    state?.kills ?? 0,
    Math.ceil(state?.fence?.hp ?? 0),
    state?.fence?.immunityHits ?? 0,
    Math.floor(state?.xp ?? 0),
    state?.level ?? state?.draftLevel ?? 0,
    state?.gun?.mag ?? 0,
    state?.gun?.reloadTimer > 0 ? 1 : 0,
    state?.gun?.element || '',
    state?.manualAim?.active ? 1 : 0,
    (state?.learnedSkills || []).join(','),
    Object.keys(state?.upgrades || {}).length,
    state?.eliteRoulette?.id || '',
    Math.floor(od?.charge ?? 0),
    odActiveTick,
    od?.uses ?? 0,
    state?.combo?.count ?? 0,
    state?.combo?.best ?? 0,
    state?.stats?.reactions ?? 0,
    boss ? `${boss.kind}:${Math.ceil(boss.hp)}` : '',
  ].join('|');
}
