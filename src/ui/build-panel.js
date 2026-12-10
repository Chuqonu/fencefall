/**
 * Fencefall v9 — Bottom Tactical Draft Drawer, Compact Elite Roulette & In-Place Gunner Inspector.
 *
 * 1. Bottom ~42% 3-Pick Roguelike Draft Drawer (`state.phase === 'draft'`):
 *    - Anchored at bottom so dimmed live/0.1× battlefield stays clearly visible above.
 *    - Displays queued picks badge (`draft-queue-badge`) when `queuedPicks > 0` / `pendingDrafts > 0`.
 *    - Unified color semantics: Card border = Tier/Rarity (`is-tier-1/2/3`, `is-evo`, `is-combo`);
 *      Corner badge = Element (`is-el-*`).
 *    - Bold primary stat delta headline (`>= 13px`) + collapsible full description via compact `i` toggle.
 *    - Synergy highlight pulse (`.is-synergy-lit`) on matching learned skill chips, ZERO emoji (pure SVG).
 *    - Fly-to-slot choreography (`flyIconToTarget`) launching picked skill icon to `[data-testid="hud-skill-slot-*"]`.
 * 2. Compact Elite Supply Crate Roulette Modal (`state.eliteRoulette`):
 *    - Sleek, less obstructive 3-reel showcase with stacked awards, zero emoji, pure i18n.
 * 3. In-Place Gunner Inspector Bottom Sheet (updates mag/kills/targeting in-place without DOM teardown).
 */
import {MAX_ACTIVE_SKILLS, TARGET_MODES} from '../shared.js';
import {DRAFT_CARDS, SKILLS, getCard, getSkillMetaPerks, isCardEligible} from '../data/skills.js';
import {getStageSpec} from '../data/expeditions.js';
import {ENEMIES, canHitLayer, resolveElementResist} from '../data/enemies.js';
import {formatNum, localize, t as translate} from '../i18n.js';
import { getGunStats } from '../systems/hero.js';
import {catalogIcon, navIcon} from './icons.js';
import {flyIconToTarget, readCssPalette, triggerHaptic} from '../motion.js';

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

const SKILL_OUTCOMES = {
  thermobaric: ['Blast clustered enemies back', '炸退成群敌人'],
  dry_ice: ['Pierce enemies and scatter freezing shards', '冰锥穿透并散出冰冻碎片'],
  electro_pierce: ['Paralyze a target with lightning', '落雷麻痹目标'],
  armored_car: ['Crush a lane of ground enemies', '碾过一列地面敌人'],
  high_energy_ray: ['Burn through a column of enemies', '光束贯穿一列敌人'],
  fuel_bomb: ['Leave a pool of burning fuel', '在敌群脚下留下火海'],
  guided_laser: ['Focus a beam on one priority target', '激光追击高威胁目标'],
  cyclone: ['Draw enemies into a moving vortex', '用移动旋风聚怪'],
  ice_storm: ['Freeze a cluster in place', '冰冻一片敌群'],
  arc_electron: ['Chain lightning between targets', '闪电在多个目标间弹跳'],
  air_blade: ['Push enemies back with piercing blades', '穿透风刃击退敌人'],
  airstrike: ['Delay, then bomb and stun a cluster', '延时轰炸并眩晕敌群'],
  drone: ['Mark enemies to take extra damage', '无人机冲击使目标易伤'],
};

const DELTA_LABELS = Object.freeze({
  zh: Object.freeze({
    dmg: '伤害',
    volley: '齐射',
    burst: '连发',
    pierce: '穿透',
    bounce: '弹射',
    split: '分裂',
    splitBlast: '分裂爆炸',
    blast: '爆炸',
    blastDmg: '爆伤',
    subDmg: '次弹',
    shards: '冰片',
    rof: '射速',
    cd: '冷却',
    shots: '连发',
    casts: '波次',
    cars: '车队',
    slashes: '气刃',
    count: '数量',
    targets: '目标',
    beams: '折射',
    orbs: '电球',
    hits: '段数',
    aoe: '范围',
    width: '宽度',
    dur: '持续',
    freeze: '冰冻',
    paralyze: '麻痹',
    stun: '眩晕',
    slow: '减速',
    burn: '灼烧',
    field: '力场',
    bolt: '落雷',
    shock: '电爆',
    vortex: '旋风',
    speed: '移速',
  }),
  en: Object.freeze({
    dmg: 'DMG',
    volley: 'Volley',
    burst: 'Burst',
    pierce: 'Pierce',
    bounce: 'Bounce',
    split: 'Split',
    splitBlast: 'Split Blast',
    blast: 'Blast',
    blastDmg: 'Blast',
    subDmg: 'Split',
    shards: 'Shards',
    rof: 'Fire Rate',
    cd: 'CD',
    shots: 'Shots',
    casts: 'Casts',
    cars: 'Cars',
    slashes: 'Slashes',
    count: 'Count',
    targets: 'Targets',
    beams: 'Beams',
    orbs: 'Orbs',
    hits: 'Hits',
    aoe: 'AoE',
    width: 'Width',
    dur: 'Dur',
    freeze: 'Freeze',
    paralyze: 'Paralyze',
    stun: 'Stun',
    slow: 'Slow',
    burn: 'Burn',
    field: 'Field',
    bolt: 'Bolt',
    shock: 'Shock',
    vortex: 'Vortex',
    speed: 'Speed',
  }),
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

function setText(node, value) {
  const next = value == null ? '' : String(value);
  if (node && node.textContent !== next) node.textContent = next;
}

function toggleClass(node, token, force) {
  if (!node) return false;
  if (node.classList && typeof node.classList.toggle === 'function') {
    return node.classList.toggle(token, force);
  }
  const set = new Set(String(node.className || '').split(/\s+/).filter(Boolean));
  const next = force === undefined ? !set.has(token) : Boolean(force);
  if (next) set.add(token);
  else set.delete(token);
  node.className = [...set].join(' ');
  return next;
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

function pctNum(v) {
  return Math.round(Number(v) * 100);
}

function trimSec(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function extractPrimaryStatDelta(info, lang, tr) {
  const fx = info.card?.effects || {};
  const L = DELTA_LABELS[lang === 'zh' ? 'zh' : 'en'];

  if (info.kind === 'learn' || fx.learnSkill) {
    return SKILL_OUTCOMES[info.skillId]?.[lang === 'zh' ? 1 : 0] || tr('deltaUnlockSkill');
  }
  if (fx.convertElement) {
    const elemLbl = tr(`elem.${fx.convertElement}`);
    const bonus = Number(fx.gunDmgPct) || 0;
    return bonus > 0 ? `${elemLbl} +${pctNum(bonus)}%` : elemLbl;
  }
  if (fx.splitExplosive) return L.splitBlast;
  if (Number(fx.volleyAdd) > 0) return `${L.volley} +${fx.volleyAdd}`;
  if (Number(fx.burstAdd) > 0) return `${L.burst} +${fx.burstAdd}`;
  if (Number(fx.splitCount) > 0) return `${L.split} ×${fx.splitCount}`;
  if (Number(fx.cryoShardCount) > 0) return `${L.shards} ×${fx.cryoShardCount}`;

  // Major evolutions / combos with huge damage amplification (>= +50%)
  const dmgPct = Number(fx.gunDmgPct) || Number(fx.dmgPct) || Number(fx.mainTargetDmgPct)
    || Number(fx.centerDmgPct) || 0;
  if (dmgPct >= 0.80) return `${L.dmg} +${pctNum(dmgPct)}%`;

  // Cooldown reductions on elemental resonance combos
  const cdrPct = Number(fx.iceCdrPct) || Number(fx.electricCdrPct) || Number(fx.energyCdrPct) || 0;
  if (cdrPct > 0) return `${L.cd} -${pctNum(cdrPct)}%`;

  if (Number(fx.pierceAdd) > 0) return `${L.pierce} +${fx.pierceAdd}`;
  if (Number(fx.wallBounceAdd) > 0) return `${L.bounce} +${fx.wallBounceAdd}`;
  if (Number(fx.explosiveDmgRatio) > 0) return `${L.blast} ${pctNum(fx.explosiveDmgRatio)}%`;
  if (Number(fx.explosiveDmgBonus) > 0) return `${L.blastDmg} +${pctNum(fx.explosiveDmgBonus)}%`;
  if (Number(fx.splitDmgBonus) > 0) return `${L.subDmg} +${pctNum(fx.splitDmgBonus)}%`;
  if (Number(fx.fireRatePct) > 0) return `${L.rof} +${pctNum(fx.fireRatePct)}%`;

  if (Number(fx.shotsAdd) > 0) return `${L.shots} +${fx.shotsAdd}`;
  if (Number(fx.castsAdd) > 0) return `${L.casts} +${fx.castsAdd}`;
  if (Number(fx.passesAdd) > 0) return `${L.casts} +${fx.passesAdd}`;
  if (Number(fx.carsAdd) > 0) return `${L.cars} +${fx.carsAdd}`;
  if (Number(fx.slashesAdd) > 0) return `${L.slashes} +${fx.slashesAdd}`;
  if (Number(fx.boltsAdd) > 0) return `${L.targets} +${fx.boltsAdd}`;
  if (Number(fx.initialTargetsAdd) > 0) return `${L.targets} +${fx.initialTargetsAdd}`;
  if (Number(fx.subBeamsAdd) > 0) return `${L.beams} +${fx.subBeamsAdd}`;
  if (Number(fx.countAdd) > 0) return `${L.count} +${fx.countAdd}`;
  if (Number(fx.bouncesAdd) > 0) return `${L.bounce} +${fx.bouncesAdd}`;
  if (Number(fx.fissionOrbs) > 0) return `${L.orbs} ×${fx.fissionOrbs}`;
  if (Number(fx.hitsMult) > 1) return `${L.hits} ×${fx.hitsMult}`;

  if (dmgPct > 0) return `${L.dmg} +${pctNum(dmgPct)}%`;
  const elemDmgPct = Number(fx.energyDmgPct) || Number(fx.iceDmgPct) || Number(fx.electricDmgPct) || 0;
  if (elemDmgPct > 0) return `${L.dmg} +${pctNum(elemDmgPct)}%`;

  if (Number(fx.radiusPct) > 0) return `${L.aoe} +${pctNum(fx.radiusPct)}%`;
  if (Number(fx.widthPct) > 0) return `${L.width} +${pctNum(fx.widthPct)}%`;
  if (Number(fx.durationAdd) > 0) return `${L.dur} +${trimSec(fx.durationAdd)}s`;
  if (Number(fx.durationPct) > 0) return `${L.dur} +${pctNum(fx.durationPct)}%`;
  if (Number(fx.centerFreezeDuration) > 0) return `${L.freeze} ${trimSec(fx.centerFreezeDuration)}s`;
  if (Number(fx.freezeDuration) > 0) return `${L.freeze} +${trimSec(fx.freezeDuration)}s`;
  if (Number(fx.paralyzeDuration) > 0) return `${L.paralyze} +${trimSec(fx.paralyzeDuration)}s`;
  if (Number(fx.stunDuration) > 0) return `${L.stun} +${trimSec(fx.stunDuration)}s`;
  if (Number(fx.slowFactor) > 0 && Number(fx.slowFactor) < 1) {
    return `${L.slow} ${Math.round((1 - Number(fx.slowFactor)) * 100)}%`;
  }
  if (Number(fx.fieldDuration) > 0) return `${L.field} ${trimSec(fx.fieldDuration)}s`;
  if (Number(fx.trailDuration) > 0 || Number(fx.burnDuration) > 0) {
    return `${L.burn} ${trimSec(fx.trailDuration || fx.burnDuration)}s`;
  }
  if (Number(fx.tickElectroChance) > 0) return `${L.bolt} ${pctNum(fx.tickElectroChance)}%`;
  if (Number(fx.bounceBlastRatio) > 0) return `${L.shock} ${pctNum(fx.bounceBlastRatio)}%`;
  if (Number(fx.explodeCoeff) > 0) return `${L.blast} ×${trimSec(fx.explodeCoeff)}`;
  if (Number(fx.blastCoeff) > 0) return `${L.blast} ×${trimSec(fx.blastCoeff)}`;
  if (Number(fx.miniCycloneDuration) > 0) return `${L.vortex} ${trimSec(fx.miniCycloneDuration)}s`;
  if (Number(fx.speedPct) > 0) return `${L.speed} +${pctNum(fx.speedPct)}%`;

  return info.kind === 'combo'
    ? tr('tierCombo')
    : info.kind === 'evolution'
      ? tr('tierEvolution')
      : tr('tierBranch');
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

// Show the primary hit against a named enemy. Secondary explosions and status
// ticks can use different damage types and are kept out of this comparison.
function attackProfile(info, state) {
  const fx = info.card?.effects || {};
  const sk = info.skill;
  const isGun = info.skillId === 'gun';
  const isBlast = ['gun_explosive', 'gun_explosive_amp', 'gun_split_blast'].includes(info.id);
  const isShard = info.id === 'gun_cryo_shards';
  const gunElement = isGun ? getGunStats(state)?.element || 'physical' : null;
  const type = isBlast ? 'physical' : isShard ? 'ice' : fx.convertElement || gunElement || sk.damageType;
  const hitsAir = sk.hitsAir || Boolean(getSkillMetaPerks(info.skillId, state.metaStats?.skillLevels?.[info.skillId]).scorchLowAir);
  return {type, hitsAir, ballistic: Boolean(sk.isBallistic && !isBlast)};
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

function collectOwnedPartnerSkills(card, learnedSet) {
  const matched = new Set();
  if (!card) return matched;
  if (card.skillId === 'gun' || learnedSet.has(card.skillId)) {
    matched.add(card.skillId);
  }
  for (const sid of card.requiresSkills || []) {
    if (sid === 'gun' || learnedSet.has(sid)) matched.add(sid);
  }
  for (const sid of card.requiresAnySkills || []) {
    if (sid === 'gun' || learnedSet.has(sid)) matched.add(sid);
  }
  return matched;
}

function computeSynergyHint(info, state, lang, tr, paths) {
  const curUpgrades = state?.upgrades || {};
  const learned = Array.isArray(state?.learnedSkills) ? state.learnedSkills : [];
  const curLearnedSet = new Set(learned);

  const nextUpgrades = {
    ...curUpgrades,
    [info.id]: (Number(curUpgrades[info.id]) || 0) + 1,
  };
  const nextLearnedSet = new Set(curLearnedSet);
  if (info.kind === 'learn' && info.skillId && info.skillId !== 'gun') {
    nextLearnedSet.add(info.skillId);
  }

  const projected = {...state, upgrades: nextUpgrades, learnedSkills: [...nextLearnedSet]};
  let best = null;
  for (const {card: target, route} of paths) {
    if (target.id === info.id || !route.next.includes(info.id)) continue;
    const isEvo = target.kind === 'evolution' || target.tier >= 3;
    const isCombo = target.kind === 'combo';
    const isKeyBranch = KEY_BRANCH_IDS.has(target.id);
    const completedNow = isCardEligible(target, projected);
    let score = completedNow ? 140 : 75;
    if (isCombo) score += completedNow ? 35 : 12;
    if (isEvo) score += 20;
    if (target.skillId !== info.skillId) score += 15;
    if (isKeyBranch) score += 18;

    if (!best || score > best.score) {
      best = {target, score, completedNow, isCombo};
    }
  }

  if (best) {
    const targetName = stripLearnPrefix(loc(best.target.name, lang) || best.target.id);
    const partners = collectOwnedPartnerSkills(best.target, curLearnedSet);
    if (info.skillId === 'gun' || curLearnedSet.has(info.skillId)) partners.add(info.skillId);
    if (best.isCombo && best.completedNow) {
      return {
        kind: 'synergy',
        text: `${tr('tagSynergy')}: ${targetName}`,
        partnerSkills: [...partners],
      };
    }
    return {
      kind: 'unlock',
      text: best.completedNow ? tr('tagUnlocks', {name: targetName}) : (lang === 'zh' ? `迈向 ${targetName}` : `Toward ${targetName}`),
      partnerSkills: [...partners],
    };
  }

  if (info.kind === 'combo') {
    const partners = collectOwnedPartnerSkills(info.card, curLearnedSet);
    return {
      kind: 'synergy',
      text: tr('tagSynergy'),
      partnerSkills: [...partners],
    };
  }

  // Fallback elemental reaction synergy for active skill learns paired with an owned skill
  if (info.kind === 'learn' && info.skill?.damageType && learned.length > 0) {
    const partners = REACTION_PARTNERS[info.skill.damageType];
    if (partners) {
      const matchedOwned = learned.filter((sid) => partners.includes(SKILLS[sid]?.damageType));
      if (matchedOwned.length > 0) {
        return {
          kind: 'synergy',
          text: tr('tagSynergy'),
          partnerSkills: matchedOwned,
        };
      }
    }
  }

  return null;
}

export function draftMatchup(info, state, stageCtx, lang) {
  if (!stageCtx) return null;
  const {type, ballistic, hitsAir} = attackProfile(info, state);
  const zh = lang === 'zh';
  const matches = stageCtx.defs.map(def => {
    const reachable = canHitLayer(def, hitsAir);
    const mult = reachable ? resolveElementResist(def, type, ballistic) : 0;
    return {def, reachable, mult};
  });
  const boss = matches.find(m => m.def.isBoss);
  const weakness = matches.filter(m => m.mult > 1).sort((a, b) => b.mult - a.mult)[0];
  const match = boss && (boss.mult !== 1 || (type === 'ice' && boss.def.healOnFreeze)) ? boss
    : weakness || matches.find(m => m.mult < 1);
  if (!match) return null;
  const name = loc(match.def.name, lang);
  let status;
  if (!match.reachable) status = zh ? '无法对空' : 'Ground only';
  else if (type === 'ice' && match.def.healOnFreeze) status = zh ? '冰冻使其回血' : 'Freeze heals it';
  else if (match.mult === 0) status = zh ? '免疫直接命中' : 'Immune to direct hits';
  else {
    const pct = Math.round((match.mult - 1) * 100);
    status = (zh ? '直接命中 ' : 'Direct hit ') + (pct > 0 ? '+' : '') + pct + '%';
  }
  return {warn: match.mult < 1 || Boolean(type === 'ice' && match.def.healOnFreeze), text: name + ' · ' + status};
}

function computeExclusivityHint(info, state, tr) {
  const upgrades = state?.upgrades || {};
  const hasElemBullet = [...ELEMENTAL_BULLET_IDS].some((cid) => (Number(upgrades[cid]) || 0) > 0);
  const hasSplit = (Number(upgrades.gun_split_2) || 0) > 0;
  if (info.id === 'gun_split_2' && !hasElemBullet) {
    return tr('tagExcludesElem');
  }
  if (ELEMENTAL_BULLET_IDS.has(info.id) && !hasSplit) {
    return tr('tagExcludesElem');
  }
  return null;
}

function availableBuilds(state) {
  return DRAFT_CARDS.filter(card => card.tier >= 3 || card.kind === 'combo' || KEY_BRANCH_IDS.has(card.id))
    .map(card => ({card, route: buildRoute(state, card)}))
    .filter(({route}) => route.next.length);
}

function computeBuildPathPreview(state, lang) {
  const paths = [];
  for (const {card, route} of availableBuilds(state)) {
    const ready = route.next.includes(card.id);
    const targetName = loc(card.name, lang);
    const nextName = stripLearnPrefix(loc(getCard(route.next[0]).name, lang));
    paths.push({
      id: card.id, ready,
      tracked: state.trackedBuildCard === card.id,
      text: ready ? targetName : nextName + ' → ' + targetName,
    });
  }
  paths.sort((a, b) => Number(b.tracked) - Number(a.tracked) || Number(b.ready) - Number(a.ready));
  return paths.slice(0, 3);
}

// Walk the selected branch back to cards that can actually appear this run.
export function buildRoute(state, target) {
  const owned = (state.upgrades?.[target.id] || 0) > 0;
  if (owned) return {acquired: true, next: []};
  const metaLevels = state.metaStats?.skillLevels || {};
  // Immutable projections allow alternative prerequisite groups to be tried
  // without consuming skill slots or leaving a half-completed route behind.
  function take(card, rank, plan, ancestors) {
    if (!card || !plan || ancestors.has(card.id)) return null;
    if ((plan.upgrades[card.id] || 0) >= rank
        || (card.kind === 'learn' && plan.learnedSkills.includes(card.skillId))) return plan;
    const path = new Set([...ancestors, card.id]);
    const levels = Number(metaLevels[card.skillId]) || 1;
    if (levels < card.minMetaLevel || isCardExcluded(card, plan.upgrades, metaLevels)) return null;
    if (card.kind !== 'learn') {
      const needSkill = (sid, p) => sid === 'gun' ? p : take(getCard('learn_' + sid), 1, p, path);
      plan = needSkill(card.skillId, plan);
      if (!card.bypassPrereqAtMetaLevel || levels < card.bypassPrereqAtMetaLevel) {
        for (const sid of card.requiresSkills) plan = needSkill(sid, plan);
        if (card.requiresAnySkills.length) {
          plan = card.requiresAnySkills.map(sid => needSkill(sid, plan)).filter(Boolean)
            .sort((a,b) => a.steps.length - b.steps.length)[0];
        }
        for (const id of card.requiresCards) plan = take(getCard(id), card.requiresCardRanks?.[id] || 1, plan, path);
        if (card.requiresAnyCards.length) {
          plan = card.requiresAnyCards.map(group => group.reduce((p, id) => take(getCard(id), 1, p, path), plan))
            .filter(Boolean).sort((a,b) => a.steps.length - b.steps.length)[0];
        }
      }
    }
    if (!plan) return null;
    while ((plan.upgrades[card.id] || 0) < rank) {
      if (!isCardEligible(card, plan)) return null;
      plan = {...plan, upgrades: {...plan.upgrades, [card.id]: (plan.upgrades[card.id] || 0) + 1},
        learnedSkills: card.kind === 'learn' ? [...plan.learnedSkills, card.skillId] : plan.learnedSkills,
        steps: [...plan.steps, card.id]};
    }
    return plan;
  }
  const start = {...state, learnedSkills: state.learnedSkills || [], upgrades: state.upgrades || {}, steps: []};
  const route = take(target, 1, start, new Set());
  return {acquired: false, next: [...new Set(route?.steps || [])].filter(id => isCardEligible(id, state))};
}

function renderBuildTracker(state, lang, route, paths) {
  const zh = lang === 'zh';
  const tracked = getCard(state.trackedBuildCard);
  const label = zh ? '追踪构筑' : 'Track a build';
  const select = el('select', {'data-intent': 'trackBuild', 'aria-label': label, 'data-testid': 'build-track-select'});
  select.append(el('option', {value: '', text: zh ? '不追踪' : 'No build selected'}));
  const choices = paths.map(path => path.card);
  if (tracked && !choices.some(card => card.id === tracked.id)) choices.push(tracked);
  for (const card of choices) select.append(el('option', {value: card.id, text: loc(card.name, lang)}));
  select.value = tracked?.id || '';
  const tracker = el('div', {class: 'ff-build-tracker'}, [el('label', {}, [
    el('span', {text: label}), select,
  ])]);
  if (tracked && route) {
    const nextNames = route.next.map(id => stripLearnPrefix(loc(getCard(id).name, lang)));
    let message = zh ? '本局已获得' : 'Acquired this run';
    if (!route.acquired) {
      message = nextNames.length
        ? (zh ? '下次留意：' : 'Look for ') + nextNames.join(zh ? '、' : ' / ')
        : (zh ? '当前构筑无法取得，可更换追踪目标' : 'Unavailable with this loadout. Choose another build.');
    }
    tracker.append(el('span', {class: 'ff-route-next', 'data-testid': 'build-track-next', text: message}));
  }
  return el('details', {class: 'ff-track-disclosure'}, [
    el('summary', {'data-testid': 'build-track-toggle', text: tracked ? loc(tracked.name, lang) : label}),
    tracker,
  ]);
}

function renderShotPreview(kind, lang) {
  if (kind !== 'gun_burst' && kind !== 'gun_volley') return null;
  const burst = kind === 'gun_burst';
  const label = lang === 'zh' ? (burst ? '同一路径先后射击' : '多路并行同时射击')
    : (burst ? 'Sequential shots' : 'Parallel shots');
  return el('span', {class: 'ff-pattern-preview'}, [
    el('span', {class: 'ff-pattern ' + (burst ? 'is-burst' : 'is-volley'), 'aria-hidden': 'true'}, [
      el('i'), el('i'), el('i'),
    ]),
    el('span', {class: 'ff-pattern-full', text: label}),
    el('span', {class: 'ff-pattern-short', text: lang === 'zh'
      ? (burst ? '先后射击' : '同时并射') : (burst ? 'In sequence' : 'In parallel')}),
  ]);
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
  const isCombo = info.kind === 'combo';
  const isEvo = info.kind === 'evolution' || (!isCombo && info.tier >= 3);
  const tierCls = `is-tier-${info.tier}${isEvo ? ' is-evo' : ''}${isCombo ? ' is-combo' : ''}`;
  if (isCombo) return {tierCls, label: tr('tierCombo'), isTier3: true};
  if (isEvo) return {tierCls, label: tr('tierEvolution'), isTier3: true};
  if (info.kind === 'learn') return {tierCls, label: tr('tierLearn'), isTier3: false};
  if (info.tier === 2) return {tierCls, label: tr('tierBranch'), isTier3: false};
  return {tierCls, label: tr('tierGun'), isTier3: false};
}

// =========================================================================
// 1. BOTTOM HALF-HEIGHT 3-PICK TACTICAL DRAFT DRAWER
// =========================================================================
function renderDraft(state, lang, tr) {
  const doc = currentDoc;
  const palette = readCssPalette(doc);
  const isOpening = state.draft?.openingDrop === true;
  const rerollsLeft = Number.isFinite(state.rerollsLeft) ? Math.max(0, Math.floor(state.rerollsLeft)) : 0;
  const learned = Array.isArray(state.learnedSkills) ? state.learnedSkills : [];
  const runLv = Math.max(1, Number(state.level) || ((Number(state.draftLevel) || 0) + 1));
  const queued = Math.max(0, Math.floor(Number(state.draft?.queuedPicks ?? state.pendingDrafts ?? 0) || 0));
  const stageCtx = getStageEnemyContext(state);
  const paths = availableBuilds(state);
  const trackCard = getCard(state.trackedBuildCard);
  const route = trackCard ? buildRoute(state, trackCard) : null;
  const options = Array.isArray(state.draft?.options) ? state.draft.options : [];

  // Pre-compute card option analyses so matching learned skill chips pulse with `.is-synergy-lit`
  const synergySkillIds = new Set();
  const analyzed = options.map((option) => {
    const info = resolveCardOption(option, state);
    const tInfo = tierTagInfo(info, tr);
    const synergy = computeSynergyHint(info, state, lang, tr, paths);
    const counter = draftMatchup(info, state, stageCtx, lang);
    const warn = computeExclusivityHint(info, state, tr);
    if (synergy?.partnerSkills) {
      for (const sid of synergy.partnerSkills) synergySkillIds.add(sid);
    }
    return {info, tInfo, synergy, counter, warn};
  });

  const drawer = el('section', {
    class: `ff-draft-drawer${isOpening ? ' is-opening' : ''}`,
    'data-testid': 'build-draft',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': isOpening ? tr('openingDropTitle') : tr('chooseOneOfThree'),
  });

  // Compact Tactical Drawer Header + Queued Picks Badge
  const headRow = el('div', {class: 'ff-draft-head-row'}, [
    el('span', {
      class: 'ff-draft-eyebrow',
      text: isOpening
        ? tr('openingDropEyebrow')
        : `LV.${runLv} · ${tr('slotsCount', {cur: learned.length, max: MAX_ACTIVE_SKILLS})}`,
    }),
    queued > 0
      ? el('span', {
          class: 'ff-draft-queue-pill',
          'data-testid': 'draft-queue-badge',
        }, [
          navIcon(doc, 'bolt', 11),
          el('span', {text: tr('draftQueueBadge', {n: queued})}),
        ])
      : null,
  ]);

  const head = el('div', {class: 'ff-draft-head'}, [
    headRow,
    el('h2', {
      class: 'ff-draft-title',
      'data-testid': 'draft-title',
      text: isOpening ? tr('openingDropTitle') : tr('chooseOneOfThree'),
    }),
  ]);
  drawer.append(head);

  // Active Learned Skill Loadout Strip (1 Gun + 4 Active Slots) with Synergy Pulse
  const slotBar = el('div', {class: 'ff-draft-slots'});
  const gunLit = synergySkillIds.has('gun');
  slotBar.append(el('span', {
    class: `ff-draft-slot-chip is-gun${gunLit ? ' is-synergy-lit' : ''}`,
    'data-skill-id': 'gun',
  }, [
    catalogIcon(doc, 'gun', 16),
    el('span', {text: loc(SKILLS.gun.shortName, lang)}),
    gunLit ? navIcon(doc, 'synergy', 10) : null,
  ]));

  for (let i = 0; i < MAX_ACTIVE_SKILLS; i += 1) {
    const sid = learned[i];
    if (sid && SKILLS[sid]) {
      const isLit = synergySkillIds.has(sid);
      slotBar.append(el('span', {
        class: `ff-draft-slot-chip is-filled${isLit ? ' is-synergy-lit' : ''}`,
        'data-skill-id': sid,
      }, [
        catalogIcon(doc, sid, 16),
        el('span', {text: loc(SKILLS[sid].shortName, lang)}),
        isLit ? navIcon(doc, 'synergy', 10) : null,
      ]));
    } else {
      slotBar.append(el('span', {class: 'ff-draft-slot-chip is-empty', text: '+'}));
    }
  }
  drawer.append(slotBar);

  // 3-Column Tactical Skill Cards
  const list = el('ol', {
    class: 'ff-draft-list',
    'data-testid': 'draft-list',
    'data-count': String(options.length),
  });

  const detailPanels = [];
  analyzed.forEach(({info, tInfo, synergy, counter, warn}, index) => {
    const rawName = loc(info.card.name, lang) || info.id;
    const cardName = info.kind === 'learn' ? stripLearnPrefix(rawName) : rawName;
    const cardDesc = loc(info.card.description, lang) || '';
    const primaryDelta = extractPrimaryStatDelta(info, lang, tr);
    const attack = attackProfile(info, state);
    const elemType = attack.type;
    const rankLabel = info.kind === 'learn'
      ? ''
      : info.curRank <= 0
        ? (tInfo.isTier3 && info.maxRank === 1 ? 'MAX' : `Lv.${info.nextRank}`)
        : info.maxRank > 1
          ? `Lv.${info.curRank}→${info.nextRank}`
          : (tInfo.isTier3 ? 'MAX' : `Lv.${info.nextRank}`);

    // Unified color semantics: Card border = Tier/Rarity ONLY (`is-tier-*`, `is-evo`, `is-combo`)
    const cardBtn = btn({
      class: `ff-choice ${tInfo.tierCls}${tInfo.isTier3 ? ' is-tier3-glow' : ''}`,
      style: `--choice-accent:var(--cvd-el-${elemType}, ${info.skill.color || palette.gold});--card-delay:${index * 55}ms`,
      'data-action': 'chooseDraft',
      'data-index': String(index),
      'data-card-id': info.id,
      'data-skill-id': info.skillId,
      'data-tier': String(info.tier),
      'data-testid': `draft-choice-${index}`,
      'aria-label': `${rawName}. ${tInfo.label}. ${primaryDelta}. ${cardDesc}`,
    });

    // Top Tier Ribbon Banner (Tier + Element pill + Rank, keeping icon artwork unobstructed)
    const ribbon = el('span', {class: `ff-choice-ribbon ${tInfo.tierCls}`}, [
      el('span', {class: 'ff-choice-tag-txt', 'data-testid': `draft-choice-${index}-tag`, text: tInfo.label}),
      el('span', {class: 'ff-choice-ribbon-meta'}, [
        el('span', {
          class: `ff-choice-el is-el-${elemType}`,
          text: tr(`elemShort.${elemType}`),
        }),
        rankLabel ? el('span', {class: 'ff-choice-rank', text: rankLabel}) : null,
      ]),
    ]);

    // Centered Hero Skill Icon (clean, zero corner badge overlap)
    const iconStage = el('span', {class: 'ff-choice-icon-stage', 'aria-hidden': 'true'}, [
      el('span', {class: 'ff-choice-halo'}),
      el('span', {class: 'ff-choice-icon'}, [
        catalogIcon(doc, info.skillId, 42),
      ]),
    ]);

    // Compact SVG Tactical Hints (zero emoji, max 2-3 crisp pills)
    const subTags = [];
    if (info.kind === 'combo' && Array.isArray(info.card.requiresSkills) && info.card.requiresSkills.length > 1) {
      const pairText = info.card.requiresSkills.map((s) => loc(SKILLS[s]?.shortName, lang) || s).join('+');
      subTags.push(el('span', {class: 'ff-choice-combo-pill'}, [
        navIcon(doc, 'synergy', 10),
        el('span', {text: pairText}),
      ]));
    }
    if (warn) {
      subTags.push(el('span', {
        class: 'ff-choice-warn',
        'data-hint': 'warn',
      }, [
        navIcon(doc, 'warn', 11),
        el('span', {text: warn}),
      ]));
    }
    if (synergy) {
      subTags.push(el('span', {
        class: 'ff-choice-synergy',
        'data-hint': 'synergy',
      }, [
        navIcon(doc, synergy.kind === 'unlock' ? 'bolt' : 'synergy', 11),
        el('span', {text: synergy.text}),
      ]));
    }
    if (counter) {
      subTags.push(el('span', {
        class: `ff-choice-counter${counter.warn ? ' ff-choice-warn' : ''}`,
        'data-hint': 'counter',
      }, [
        navIcon(doc, counter.warn ? 'warn' : 'counter', 11),
        el('span', {text: counter.text}),
      ]));
    }
    if (info.kind === 'learn' && subTags.length < 3) {
      const airHighlight = Boolean(stageCtx?.hasAir && attack.hitsAir);
      subTags.push(el('span', {
        class: `ff-choice-layer ${attack.hitsAir ? 'is-air' : 'is-ground'}${airHighlight ? ' is-stage-air' : ''}`,
      }, [
        navIcon(doc, attack.hitsAir ? 'air' : 'ground', 10),
        el('span', {text: attack.hitsAir ? tr('hitsAir') : tr('groundOnly')}),
      ]));
    }
    const cappedTags = subTags.slice(0, 3);

    const body = el('span', {class: 'ff-choice-body'}, [
      el('strong', {class: 'ff-choice-name', 'data-testid': `draft-choice-${index}-name`, text: cardName}),
      el('strong', {class: 'ff-choice-delta', 'data-testid': `draft-choice-${index}-delta`, text: primaryDelta}),
      cappedTags.length ? el('span', {class: 'ff-choice-subtags ff-choice-hints'}, cappedTags) : null,
      renderShotPreview(info.id, lang),
      info.kind === 'learn' ? el('span', {class: 'ff-compact-layer', text: attack.hitsAir ? tr('hitsAir') : tr('groundOnly')}) : null,
      route?.next.includes(info.id)
        ? el('span', {class: 'ff-route-match', text: lang === 'zh' ? '追踪路线所需' : 'Tracked build pick'})
        : null,
    ]);

    const pickBar = el('span', {
      class: `ff-choice-pick ${tInfo.tierCls}`,
      'aria-hidden': 'true',
      text: tr('draftPickBtn'),
    });

    cardBtn.append(ribbon, iconStage, body, pickBar);

    // Sibling compact `i` toggle button (avoids invalid nested <button> inside <button>)
    const infoBtn = cardDesc
      ? btn({
          class: 'ff-choice-info-btn',
          'data-intent': 'toggleDraftInfo',
          'data-index': String(index),
          'data-testid': `draft-choice-${index}-info`,
          'aria-expanded': 'false',
          'aria-controls': `draft-desc-${index}`,
          'aria-label': `${tr('draftDetailsBtn')}: ${cardName}`,
          title: tr('draftDetailsHint'),
        }, [navIcon(doc, 'info', 13)])
      : null;

    // The disclosure spans the whole drawer so long skill descriptions stay
    // readable without widening one card or pushing the other cards away.
    const detailPanel = el('section', {
      id: `draft-desc-${index}`, class: 'ff-draft-detail', hidden: true,
      'aria-label': cardName,
    }, [
      el('strong', {text: cardName}),
      el('p', {'data-testid': `draft-choice-${index}-effect`, text: cardDesc}),
      el('div', {class: 'ff-detail-tags'}, [
        warn ? el('span', {text: warn}) : null,
        counter ? el('span', {text: counter.text}) : null,
        synergy ? el('span', {text: synergy.text}) : null,
        info.kind === 'learn' ? el('span', {text: attack.hitsAir ? tr('hitsAir') : tr('groundOnly')}) : null,
        renderShotPreview(info.id, lang),
      ]),
    ]);
    detailPanels.push(detailPanel);
    const item = el('li', {
      class: 'ff-draft-item',
      'data-testid': `draft-card-${index}`,
    }, [cardBtn, infoBtn]);
    item.detailPanel = detailPanel;
    item.detailButton = infoBtn;
    list.append(item);
  });

  // Compact Footer: Reroll Pill ONLY (removed redundant "点击任意卡片立即生效" footer text)
  const rerollBtn = btn({
    class: 'ff-reroll-btn',
    'data-action': 'rerollDraft',
    'data-testid': 'reroll-draft',
    disabled: rerollsLeft <= 0,
  }, [
    navIcon(doc, 'reroll', 15),
    el('span', {text: `${tr('reroll')} (${rerollsLeft})`}),
  ]);

  drawer.append(list, ...detailPanels, el('div', {class: 'ff-draft-footer'}, [
    rerollBtn, renderBuildTracker(state, lang, route, paths),
  ]));
  return drawer;
}

// =========================================================================
// 2. SLEEK ELITE SUPPLY CRATE ROULETTE MODAL
// =========================================================================
function renderEliteRoulette(state, lang, tr) {
  const doc = currentDoc;
  const palette = readCssPalette(doc);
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
      skill: SKILLS[merged?.skillId || entry?.skillId || 'gun'] || SKILLS.gun,
      tier: merged?.tier || entry?.tier || 2,
      kind: merged?.kind || entry?.kind || 'upgrade',
      count,
    };
  });

  // Collapse duplicate rolled cards into stacked entries with ×2/×3 badges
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
    class: `ff-roulette-modal is-compact ${tierCls}`,
    'data-testid': 'elite-roulette-modal',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': tr(headlineKey),
  });

  const marquee = el('div', {class: 'ff-marquee-lights', 'aria-hidden': 'true'},
    Array.from({length: 7}, (_, i) => el('span', {class: `ff-bulb${i % 2 === 0 ? ' is-even' : ''}`}))
  );

  modal.append(
    marquee,
    el('div', {class: 'ff-roulette-head'}, [
      el('span', {class: 'ff-roulette-eyebrow', text: tr('rouletteEyebrow', {wave: r.wave || state.wave?.current || 5})}),
      el('h2', {class: 'ff-roulette-title', 'data-testid': 'roulette-title', text: tr(headlineKey)}),
      el('p', {class: 'ff-roulette-sub', text: tr('rouletteSub', {rolls})}),
    ])
  );

  // Compact 3-Reel Slot Showcase
  const reelIcons = [
    stacked[0]?.skillId || cards[0]?.skillId || 'thermobaric',
    stacked[1]?.skillId || cards[1]?.skillId || stacked[0]?.skillId || 'electro_pierce',
    stacked[2]?.skillId || cards[2]?.skillId || stacked[0]?.skillId || 'dry_ice',
  ];
  const reels = el('div', {class: 'ff-roulette-reels', 'data-testid': 'roulette-reels'}, [
    el('div', {class: 'ff-reel is-r1 is-spin-1'}, [catalogIcon(doc, reelIcons[0], 36)]),
    el('div', {class: 'ff-reel is-r2 is-spin-2'}, [catalogIcon(doc, reelIcons[1], 36)]),
    el('div', {class: 'ff-reel is-r3 is-spin-3 is-mult'}, [
      el('strong', {class: 'ff-reel-mult', text: `×${rolls}`}),
    ]),
  ]);
  modal.append(reels);

  // Stacked Awarded Cards List
  const awardList = el('ul', {
    class: 'ff-roulette-awards',
    'data-testid': 'roulette-awards',
    'data-total': String(claimTotal),
  });
  stacked.forEach((item, idx) => {
    const sk = item.skill || SKILLS.gun;
    const tInfo = tierTagInfo(item, tr);
    const rawAwardName = loc(item.card.name, lang) || item.id;
    const cleanAwardName = item.kind === 'learn' ? stripLearnPrefix(rawAwardName) : rawAwardName;
    const delta = extractPrimaryStatDelta(item, lang, tr);
    awardList.append(el('li', {
      class: `ff-roulette-item ${tInfo.tierCls}`,
      style: `--delay:${idx * 55}ms;--choice-accent:var(--cvd-el-${sk.damageType}, ${sk.color || palette.gold})`,
      'data-testid': `roulette-award-${idx}`,
      'data-card-id': item.id,
      'data-count': String(item.count),
    }, [
      catalogIcon(doc, item.skillId, 34),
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
          el('span', {class: `ff-choice-tag ${tInfo.tierCls}`, text: delta}),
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
    text: tr('rouletteClaimAll', {n: claimTotal}),
  });
  modal.append(claimBtn);
  return modal;
}

// =========================================================================
// 3. IN-PLACE GUNNER & IN-RUN BUILD INSPECTOR BOTTOM SHEET
// =========================================================================
function fillBuildPathChips(doc, host, buildPaths, lang) {
  const nodes = buildPaths.map((p) => btn({
    'data-intent': 'pinBuild',
    'aria-pressed': p.tracked ? 'true' : 'false',
    'aria-label': (lang === 'zh' ? '追踪构筑 ' : 'Track build ') + p.text,
    class: `ff-build-path-chip${p.ready ? ' is-ready' : ''}${p.tracked ? ' is-tracked' : ''}`,
    'data-target-card': p.id,
  }, [
    p.ready ? navIcon(doc, 'bolt', 11) : null,
    el('span', {text: p.text}),
  ]));
  host.replaceChildren(...nodes);
}

function fillUpgradeChips(host, upgEntries, lang) {
  const nodes = [];
  for (const [cid, lv] of upgEntries.slice(0, 14)) {
    const card = getCard(cid);
    const isT3 = card && (card.tier >= 3 || card.kind === 'evolution' || card.kind === 'combo');
    const rawChipName = loc(card?.name, lang) || cid;
    const cleanChipName = stripLearnPrefix(rawChipName);
    nodes.push(el('span', {
      class: `ff-mod-chip${isT3 ? ' is-super' : ''}`,
      text: `${cleanChipName}${lv > 1 ? ` ×${lv}` : ''}`,
    }));
  }
  host.replaceChildren(...nodes);
}

function createGunInspectorView(state, idx, lang, tr) {
  const doc = currentDoc;
  const sheet = el('section', {
    class: 'ff-sheet',
    'data-testid': 'build-details',
    role: 'region',
    'aria-label': tr('gunnerTitle'),
  });

  const magPill = el('span', {class: 'ff-rank-pill', 'data-testid': 'unit-mag-pill'});
  const head = el('div', {class: 'ff-sheet-head'}, [
    el('div', {class: 'ff-sheet-id'}, [
      el('span', {class: 'ff-sheet-icon'}, [catalogIcon(doc, 'hero', 38)]),
      el('div', {class: 'ff-sheet-titles'}, [
        el('div', {class: 'ff-sheet-name-row'}, [
          el('h3', {'data-testid': 'unit-name', text: tr('gunnerTitle')}),
          magPill,
        ]),
        el('span', {class: 'ff-sheet-sub', text: tr('swapHint')}),
      ]),
    ]),
    btn({
      class: 'ff-sheet-close',
      'data-intent': 'dismiss',
      'data-testid': 'unit-close',
      'aria-label': tr('close'),
      text: '×',
    }),
  ]);
  sheet.append(head);

  // 4-Mode Auto-Targeting Priority Bar
  const modeBtns = el('div', {class: 'ff-target-pills'});
  const modeMap = new Map();
  for (const mode of TARGET_MODES) {
    const mBtn = btn({
      class: 'ff-target-pill',
      'data-action': 'setTargeting',
      'data-index': String(idx),
      'data-mode': mode,
      'data-testid': `target-mode-${mode}`,
      'aria-pressed': 'false',
      text: tr(mode),
    });
    modeBtns.append(mBtn);
    modeMap.set(mode, mBtn);
  }
  sheet.append(el('div', {class: 'ff-target-row', role: 'group', 'data-testid': 'unit-targeting'}, [
    el('span', {class: 'ff-target-label', text: tr('targeting')}),
    modeBtns,
  ]));

  // Live Stat Strip (updated in-place without rebuilding DOM)
  const statAtk = el('strong', {class: 'ff-stat-v'});
  const statCritRate = el('strong', {class: 'ff-stat-v'});
  const statCritDmg = el('strong', {class: 'ff-stat-v'});
  const statKills = el('strong', {class: 'ff-stat-v'});
  const statStrip = el('div', {class: 'ff-stat-strip', 'data-testid': 'unit-stats'}, [
    el('div', {class: 'ff-stat-chip'}, [el('span', {class: 'ff-stat-k', text: tr('baseAtk')}), statAtk]),
    el('div', {class: 'ff-stat-chip'}, [el('span', {class: 'ff-stat-k', text: tr('critRate')}), statCritRate]),
    el('div', {class: 'ff-stat-chip'}, [el('span', {class: 'ff-stat-k', text: tr('critDmg')}), statCritDmg]),
    el('div', {class: 'ff-stat-chip'}, [el('span', {class: 'ff-stat-k', text: tr('kills')}), statKills]),
  ]);
  sheet.append(statStrip);

  const buildPathChips = el('div', {class: 'ff-build-path-chips'});
  const buildPathWrap = el('div', {class: 'ff-build-path', 'data-testid': 'build-path-preview'}, [
    el('span', {class: 'ff-build-path-label', text: tr('tagBuildPath')}),
    buildPathChips,
  ]);

  const modsWrap = el('div', {class: 'ff-mod-chips', 'data-testid': 'hero-upgrades'});

  return {
    sheet,
    idx,
    lang,
    magPill,
    modeMap,
    statAtk,
    statCritRate,
    statCritDmg,
    statKills,
    buildPathWrap,
    buildPathChips,
    modsWrap,
    lastTarget: '',
    lastUpgKey: '',
    buildPathMounted: false,
    modsMounted: false,
  };
}

function renderGunInspector(container, state, ui, lang, tr) {
  const idx = ui?.selectedSlot;
  if (!Number.isInteger(idx) || idx < 0 || idx >= 10) {
    container.__ffInspector = null;
    container.replaceChildren();
    return;
  }
  const unit = state.slots?.[idx]?.unit;
  if (!unit) {
    container.__ffInspector = null;
    container.replaceChildren();
    return;
  }

  const doc = currentDoc;
  const cached = container.__ffInspector;
  const mounted = Boolean(
    cached
    && cached.idx === idx
    && cached.lang === lang
    && (container.firstElementChild === cached.sheet || container.children?.[0] === cached.sheet)
  );
  const view = mounted ? cached : createGunInspectorView(state, idx, lang, tr);
  if (!mounted) {
    container.__ffInspector = view;
    container.replaceChildren(view.sheet);
  }

  // Update dynamic mag/element/stats cleanly in-place using live drafted & manual-aim stats!
  const meta = state.metaStats || {};
  const gun = state.gun || {};
  const liveGun = getGunStats(state);
  const elem = liveGun?.element || gun.element || 'physical';
  const curMag = Math.max(0, Math.floor(Number(gun.mag ?? liveGun?.maxMag ?? 30)));
  const maxMag = Math.max(1, Math.floor(Number(gun.maxMag ?? liveGun?.maxMag ?? 30)));
  setText(view.magPill, `${tr(`elem.${elem}`)} · ${curMag}/${maxMag}`);

  const baseAtk = liveGun ? liveGun.baseAtk : (meta.baseAtk || 60);
  const elemPct = Number(meta.elemDmg?.[elem]) || 0;
  const metaDmgBonus = Math.max(0.2, 1 + (Number(meta.gunDmgPct) || 0) + elemPct);
  const liveAtkVal = liveGun
    ? Math.round(baseAtk * (liveGun.metaMult || 1) * metaDmgBonus * (liveGun.inRunTotalMult || 1))
    : baseAtk;
  const aimCritBonus = state.manualAim?.active ? 0.15 : 0;
  const liveCritChance = Math.min(1, (liveGun ? liveGun.critChance : (meta.critChance || 0.05)) + aimCritBonus);
  const liveCritDmg = liveGun ? liveGun.critDamage : (meta.critDamage || 1.5);

  setText(view.statAtk, formatNum(liveAtkVal, lang));
  setText(view.statCritRate, `${Math.round(liveCritChance * 100)}%`);
  setText(view.statCritDmg, `${Math.round(liveCritDmg * 100)}%`);
  setText(view.statKills, formatNum(state.kills || 0, lang));

  const curTarget = state.hero?.targeting || unit.targeting || 'foremost';
  if (view.lastTarget !== curTarget) {
    view.lastTarget = curTarget;
    for (const [mode, mBtn] of view.modeMap) {
      const active = mode === curTarget;
      toggleClass(mBtn, 'is-active', active);
      mBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  const upgEntries = Object.entries(state.upgrades || {}).filter(([, lv]) => Number(lv) > 0);
  const learned = Array.isArray(state.learnedSkills) ? state.learnedSkills : [];
  const upgKey = `${state.trackedBuildCard || ''}|${learned.join(',')}|${upgEntries.map(([k, v]) => `${k}:${v}`).join(',')}`;
  if (view.lastUpgKey !== upgKey) {
    view.lastUpgKey = upgKey;
    const buildPaths = computeBuildPathPreview(state, lang);
    if (buildPaths.length > 0) {
      fillBuildPathChips(doc, view.buildPathChips, buildPaths, lang);
      if (!view.buildPathMounted) {
        view.sheet.append(view.buildPathWrap);
        view.buildPathMounted = true;
      }
    } else if (view.buildPathMounted) {
      view.buildPathWrap.remove?.();
      view.buildPathMounted = false;
    }

    if (upgEntries.length > 0) {
      fillUpgradeChips(view.modsWrap, upgEntries, lang);
      if (!view.modsMounted) {
        view.sheet.append(view.modsWrap);
        view.modsMounted = true;
      }
    } else if (view.modsMounted) {
      view.modsWrap.remove?.();
      view.modsMounted = false;
    }
  }
}

// =========================================================================
// FLY-TO-SLOT CHOREOGRAPHY ON DRAFT CARD PICK
// =========================================================================
function launchDraftPickFlight(container, cardBtn, api) {
  const doc = container.ownerDocument || globalThis.document;
  if (!doc) return;
  const state = api?.getState?.() || null;
  const profile = api?.getProfile?.() || null;
  const reduced = profile?.settings?.reducedMotion === true;
  const skillId = cardBtn.getAttribute('data-skill-id') || 'gun';

  let targetSlot = 0;
  if (skillId !== 'gun') {
    const learned = Array.isArray(state?.learnedSkills) ? state.learnedSkills : [];
    const existingIdx = learned.indexOf(skillId);
    targetSlot = existingIdx >= 0
      ? existingIdx + 1
      : Math.min(MAX_ACTIVE_SKILLS, learned.length + 1);
  }

  triggerHaptic(10, reduced);

  const slotSelector = `[data-testid="hud-skill-slot-${targetSlot}"]`;
  const targetEl = typeof doc.querySelector === 'function' ? doc.querySelector(slotSelector) : null;
  const sourceEl = typeof cardBtn.querySelector === 'function'
    ? (cardBtn.querySelector('.ff-choice-icon') || cardBtn)
    : cardBtn;

  const sourceRect = typeof sourceEl?.getBoundingClientRect === 'function'
    ? sourceEl.getBoundingClientRect()
    : null;
  const targetRect = typeof targetEl?.getBoundingClientRect === 'function'
    ? targetEl.getBoundingClientRect()
    : null;

  const palette = readCssPalette(doc);
  const color = SKILLS[skillId]?.color || palette.cyan;

  flyIconToTarget(doc, sourceRect, targetRect, {
    iconNode: catalogIcon(doc, skillId, 34),
    color,
    duration: 350,
    reduced,
    onLand() {
      const landed = typeof doc.querySelector === 'function'
        ? (doc.querySelector(slotSelector) || targetEl)
        : targetEl;
      if (!landed) return;
      toggleClass(landed, 'is-slot-landed', false);
      toggleClass(landed, 'is-slot-landed', true);
      const tid = setTimeout(() => {
        toggleClass(landed, 'is-slot-landed', false);
      }, 380);
      if (tid && typeof tid.unref === 'function') tid.unref();
    },
  });
}

function bind(container) {
  if (container.__ffBound) return;
  container.__ffBound = true;
  container.addEventListener('change', event => {
    const select = event.target;
    if (select?.getAttribute?.('data-intent') !== 'trackBuild') return;
    const api = container.__ffApi;
    if (api?.act?.('trackBuildCard', {id: select.value || null})?.ok) {
      renderBuildPanel(container, api.getState(), api);
      const disclosure = container.querySelector?.('.ff-track-disclosure');
      if (disclosure) disclosure.open = true;
      container.querySelector?.('[data-intent="trackBuild"]')?.focus?.({preventScroll: true});
    }
  });
  container.addEventListener('click', (event) => {
    const control = event.target?.closest?.('button[data-action], button[data-intent]');
    if (!control || !container.contains(control) || control.disabled) return;
    const intent = control.getAttribute('data-intent');
    if (intent === 'toggleDraftInfo') {
      event.stopPropagation?.();
      const item = control.parentNode || control.closest?.('.ff-draft-item');
      if (item) {
        const open = control.getAttribute('aria-expanded') !== 'true';
        for (const sibling of item.parentNode?.children || []) {
          if (!sibling.detailPanel) continue;
          const expanded = sibling === item && open;
          toggleClass(sibling, 'is-desc-open', expanded);
          sibling.detailButton?.setAttribute('aria-expanded', String(expanded));
          sibling.detailPanel.hidden = !expanded;
        }
      }
      return;
    }
    const api = container.__ffApi;
    if (!api || typeof api.act !== 'function') return;
    if (intent === 'pinBuild') {
      const id = control.getAttribute('data-target-card');
      const selected = control.getAttribute('aria-pressed') === 'true';
      if (api.act('trackBuildCard', {id: selected ? null : id})?.ok) renderBuildPanel(container, api.getState(), api);
      return;
    }
    if (intent === 'dismiss') {
      api.act('selectSlot', {index: -1});
      return;
    }
    const action = control.getAttribute('data-action');
    if (action === 'chooseDraft') {
      const index = Number(control.getAttribute('data-index'));
      if (Number.isInteger(index)) {
        launchDraftPickFlight(container, control, api);
        api.act('chooseDraft', {index});
      }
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

function draftSignature(state, lang) {
  const opts = Array.isArray(state.draft?.options) ? state.draft.options : [];
  const optIds = opts.map((o) => `${o?.cardId || o?.id || ''}:${o?.nextRank || ''}`).join(',');
  const learned = Array.isArray(state.learnedSkills) ? state.learnedSkills.join(',') : '';
  const queued = Math.max(0, Math.floor(Number(state.draft?.queuedPicks ?? state.pendingDrafts ?? 0) || 0));
  return [
    lang,
    state.trackedBuildCard || '',
    state.draft?.openingDrop ? 1 : 0,
    state.level ?? state.draftLevel ?? 1,
    state.rerollsLeft ?? 0,
    queued,
    learned,
    optIds,
  ].join('|');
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
    container.__ffInspector = null;
    container.__ffDraftSig = '';
    toggleClass(container, 'is-draft-drawer', false);
    toggleClass(container, 'is-roulette', false);
    container.replaceChildren();
    return;
  }

  const role = container.getAttribute?.('data-ui') || '';
  const lang = langOf(state, api);
  const tr = trFn(api, lang);
  const hasRoulette = Boolean(state.eliteRoulette && !state.eliteRoulette.resolved) || state.phase === 'roulette';
  const hasDraft = state.phase === 'draft' && !hasRoulette;

  if (hasRoulette) {
    container.__ffInspector = null;
    container.__ffDraftSig = '';
    if (role === 'panel') {
      container.replaceChildren();
      return;
    }
    toggleClass(container, 'is-draft-drawer', false);
    toggleClass(container, 'is-roulette', true);
    container.replaceChildren(renderEliteRoulette(state, lang, tr));
    return;
  }

  if (hasDraft) {
    container.__ffInspector = null;
    if (role === 'panel') {
      container.replaceChildren();
      return;
    }
    toggleClass(container, 'is-draft-drawer', true);
    toggleClass(container, 'is-roulette', false);
    const sig = draftSignature(state, lang);
    const existingDraft = container.firstElementChild || container.children?.[0];
    if (existingDraft?.getAttribute?.('data-testid') === 'build-draft' && container.__ffDraftSig === sig) {
      return;
    }
    container.__ffDraftSig = sig;
    container.replaceChildren(renderDraft(state, lang, tr));
    return;
  }

  container.__ffDraftSig = '';
  toggleClass(container, 'is-draft-drawer', false);
  toggleClass(container, 'is-roulette', false);

  if (role === 'overlay') {
    container.__ffInspector = null;
    container.replaceChildren();
    return;
  }

  renderGunInspector(container, state, ui, lang, tr);
}
