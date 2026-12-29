/**
 * Reversible loadouts. A medal is a record of a specific clear, never a balance
 * to spend. Chapter rewards and ranks derive from those records, including
 * after the volatile per-run settlement ledger has been trimmed.
 */
import { ARENA, DAMAGE_TYPES, GEAR_SLOTS, RARITIES, STAGES_PER_CHAPTER, TOTAL_STAGES, clamp, emit } from '../shared.js';
import { SKILLS } from '../data/skills.js';
import { DOCTRINES, DOCTRINE_IDS, DOCTRINE_GATES, DOCTRINE_GOALS, EARLY_BREACH_GOALS, FRONTIER_START } from '../data/doctrines.js';
import { GEM_PAGE_COUNT, RARITY_INDEX, getGemAffixValue, getStageFirstClearGemRarity } from '../data/meta-catalog.js';

export { DOCTRINES, DOCTRINE_IDS, DOCTRINE_GATES, FRONTIER_START };

const validId = (id) => DOCTRINE_IDS.includes(id);
const isRecord = (o) => o != null && typeof o === 'object' && !Array.isArray(o);
const validPage = (page) => page === null || (Number.isInteger(page) && page >= 0 && page < GEM_PAGE_COUNT);
const validStage = (s) => Number.isInteger(s) && s >= 1 && s <= TOTAL_STAGES;
const validPicks = (picks) => Array.isArray(picks) && picks.length === DOCTRINE_GATES.length
  && DOCTRINE_GATES.every((_, i) => picks[i] === 0 || picks[i] === 1);
const chapterOf = (stage) => Math.floor((stage - 1) / STAGES_PER_CHAPTER);
const unlocked = (profile) => profile?.campaign?.highestCleared > 0 || profile?.doctrines?.debriefed === true;

function emptyRoute() {
  return { picks: DOCTRINE_GATES.map(() => 0), page: null, stages: [] };
}

export function createDoctrines() {
  return {
    active: null,
    debriefed: false,
    routes: Object.fromEntries(DOCTRINE_IDS.map((id) => [id, emptyRoute()])),
  };
}

function isOpen(gate, stages, highest) {
  if (highest >= gate.unlockStage) return true;
  if (stages.length < gate.required) return false;
  if (!gate.frontierOnly) return true;
  return stages.filter((s) => s >= FRONTIER_START).length >= gate.required;
}

// Build a finite, canonical copy at the save boundary. Reject a partial or
// malformed *new* dossier rather than silently wiping reward history.
export function readDoctrines(raw, highest = 0, gearById = null) {
  if (raw === undefined) return createDoctrines();
  if (!isRecord(raw) || (raw.active !== null && !validId(raw.active))
    || !isRecord(raw.routes) || typeof raw.debriefed !== 'boolean') return null;
  if (raw.active !== null && !raw.debriefed && highest < 1) return null;
  const out = createDoctrines();
  out.active = raw.active;
  out.debriefed = raw.debriefed;
  const knownSlots = new Map();
  for (const id of DOCTRINE_IDS) {
    const record = raw.routes[id];
    if (!isRecord(record) || !validPicks(record.picks) || !validPage(record.page)) return null;
    const stages = record.stages;
    if (!Array.isArray(stages) || stages.length > TOTAL_STAGES) return null;
    const seen = new Set();
    for (const stage of stages) {
      if (!validStage(stage) || stage > highest || seen.has(stage)) return null;
      seen.add(stage);
    }
    for (let i = 0; i < record.picks.length; ++i) {
      if (record.picks[i] && !isOpen(DOCTRINE_GATES[i], stages, highest)) return null;
    }
    out.routes[id] = { picks: record.picks.slice(), page: record.page, stages: stages.slice() };
    const parts = record.gear;
    if (parts == null) continue;
    if ((!out.debriefed && highest < 1) || !isRecord(parts)
        || Object.keys(parts).length !== GEAR_SLOTS.length) return null;
    const gear = {};
    let present = 0;
    for (const slot of GEAR_SLOTS) {
      if (!Object.hasOwn(parts, slot)) return null;
      const part = parts[slot];
      gear[slot] = part;
      if (part === null) continue;
      if (typeof part !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(part)) return null;
      // The same helmet can serve several builds. A missing piece in an
      // older backup remains a visible empty reference, never a free item.
      if ((knownSlots.has(part) && knownSlots.get(part) !== slot)
          || (gearById?.has(part) && gearById.get(part).slot !== slot)) return null;
      knownSlots.set(part, slot);
      present++;
    }
    if (!present) return null;
    out.routes[id].gear = gear;
  }
  return out;
}

export function configureDoctrine(profile, payload) {
  const invalid = { ok: false, reason: 'invalidDoctrine' };
  if (!isRecord(profile) || !isRecord(payload)) return invalid;
  const { id, picks, page } = payload;
  if (id !== null && !validId(id)) return invalid;
  if (id !== null && !unlocked(profile)) return { ok: false, reason: 'doctrineLocked' };
  const highest = profile.campaign?.highestCleared || 0;
  const dossier = readDoctrines(profile.doctrines, highest);
  if (!dossier) return invalid;
  if (id === null) {
    if (picks !== undefined || page !== undefined) return invalid;
  } else {
    const route = dossier.routes[id];
    if (picks !== undefined) {
      if (!validPicks(picks)) return invalid;
      for (let i = 0; i < picks.length; ++i) {
        if (picks[i] && !isOpen(DOCTRINE_GATES[i], route.stages, highest)) {
          return { ok: false, reason: 'doctrineLocked' };
        }
      }
      route.picks = picks.slice();
    }
    if (page !== undefined) {
      if (!validPage(page)) return invalid;
      route.page = page;
    }
    if (route.page !== null) {
      if (!profile.gems?.pages?.[route.page]) return { ok: false, reason: 'invalidPage' };
      profile.gems.activePageIndex = route.page;
    }
  }
  dossier.active = id;
  profile.doctrines = dossier;
  return { ok: true, id, page: profile.gems?.activePageIndex ?? 0 };
}

export function getDoctrineGoal(id, stageNumber) {
  if (!validId(id)) return null;
  const stage = validStage(stageNumber) ? stageNumber : 1;
  // Teach one mechanic, then mix loadout and timing decisions into the
  // rotation. A chapter on the frontier features each of the advanced goals.
  const order = stage <= 20 ? 0
    : stage <= 50 ? stage % 2
    : stage <= 100 ? (stage - 1) % 3
    : stage < FRONTIER_START ? [3, 0, 1, 4, 2, 5][(stage - 101) % 6]
    : 3 + ((stage - FRONTIER_START) % 3);
  if (id === 'breach' && order === 0 && stage <= 50) {
    return EARLY_BREACH_GOALS[stage <= 10 ? 0 : stage <= 20 ? 1 : 2];
  }
  return DOCTRINE_GOALS[id][order];
}

export function getDoctrineView(profile, stageNumber) {
  const highest = profile?.campaign?.highestCleared || 0;
  const stage = validStage(stageNumber) ? stageNumber : (profile?.campaign?.selectedStage || 1);
  const dossier = profile?.doctrines ?? createDoctrines();
  const routes = DOCTRINE_IDS.map((id) => {
    const def = DOCTRINES[id];
    const { stages, picks, page } = dossier.routes[id];
    return {
      ...def,
      ...getDoctrineGoal(id, stage),
      stages: stages.slice(), picks: picks.slice(), page,
      gear: dossier.routes[id].gear ? { ...dossier.routes[id].gear } : null,
      medals: stages.length,
      earned: stages.includes(stage),
      chapterMedals: stages.filter((s) => chapterOf(s) === chapterOf(stage)).length,
      frontierMedals: stages.filter((s) => s >= FRONTIER_START).length,
      totalMedals: TOTAL_STAGES,
      nodes: DOCTRINE_GATES.map((gate, i) => ({
        ...gate, unlocked: isOpen(gate, stages, highest), options: def.nodes[i],
      })),
    };
  });
  return { unlocked: unlocked(profile), stage, active: dossier.active, routes };
}

// Negative choices mean "not unlocked". Never enable a hidden first option.
export function runDoctrine(profile) {
  const id = profile?.doctrines?.active;
  if (!validId(id) || !unlocked(profile)) return null;
  const route = profile.doctrines.routes?.[id];
  if (!validPicks(route?.picks) || !Array.isArray(route.stages)) return null;
  const highest = profile.campaign?.highestCleared || 0;
  const picks = DOCTRINE_GATES.map((gate, i) =>
    isOpen(gate, route.stages, highest) ? route.picks[i] : -1);
  return { id, picks, skills: DOCTRINES[id].skills.slice() };
}

export function applyDoctrineStats(profile, stats) {
  const plan = runDoctrine(profile);
  stats.doctrine = plan;
  if (plan?.id === 'breach') {
    if (plan.picks[3] === 1) stats.gunVolleyBonus += 1;
    else stats.gunPierceBonus += 1;
  }
}

export function doctrineDraft(state, eligible) {
  const plan = state?.metaStats?.doctrine;
  if (!plan || state.phase === 'draft' || state.draftLevel > 0
    || state.draftRerollsUsed > 0 || Object.keys(state.upgrades || {}).length) return null;
  const ids = DOCTRINES[plan.id]?.firstCards || [];
  if (plan.id === 'arc' && plan.picks[3] === 1) {
    const electro = eligible.find((card) => card.id === 'learn_electro_pierce');
    if (electro) return electro;
  }
  for (const id of ids) {
    const found = eligible.find((card) => card.id === id);
    if (found) return found;
  }
  return null;
}

function combatRecord(state) {
  state.systems ??= {};
  state.systems.doctrine ??= { hits: 0, switches: 0, element: null, lastHit: 0, nextProc: 0, shield: 0 };
  return state.systems.doctrine;
}

export function validDoctrineCombat(record, time, wave = 100000) {
  return record === undefined || (isRecord(record)
    && [record.hits, record.switches].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12)
    && (record.element === null || DAMAGE_TYPES.includes(record.element))
    && Number.isFinite(record.lastHit) && record.lastHit >= 0 && record.lastHit <= time
    && Number.isFinite(record.nextProc) && record.nextProc >= 0 && record.nextProc <= time + 0.501
    && Number.isInteger(record.shield) && record.shield >= 0 && record.shield <= 4
    && [record.burstHits ?? 0, record.burstSwitches ?? 0, record.lateUses ?? 0, record.focusHits ?? 0]
      .every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e12)
    && [record.elements ?? 0, record.activeElements ?? 0].every((v) => Number.isInteger(v) && v >= 0 && v < 32)
    && Number.isInteger(record.burstElements ?? 0) && (record.burstElements ?? 0) >= 0 && (record.burstElements ?? 0) <= 5
    && (record.supplyWave === undefined || (Number.isInteger(record.supplyWave) && record.supplyWave >= 5
      && record.supplyWave <= wave && record.supplyWave % 5 === 0))
    && [record.eliteWaves, record.earlyWaves, record.burstWaves, record.chainWaves]
      .every((v) => v === undefined || (Number.isInteger(v) && v >= 0 && v < 16))
    && (record.focusHits || 0) <= record.hits && (record.burstHits || 0) <= record.hits
    && (record.burstSwitches || 0) <= record.switches
    && !(record.earlyWaves & ~record.eliteWaves) && !(record.activeElements & ~record.elements)
    && (record.burstElements || 0) <= countBits(record.elements || 0)
    && countBits(record.burstWaves || 0) <= (record.burstHits || 0)
    && countBits(record.chainWaves || 0) <= (record.burstSwitches || 0));
}

function blocksLeft(state, plan) {
  if (plan?.id !== 'guard' || (!(state.overdrive?.activeTimer > 0) && plan.picks[2] !== 0)) return 0;
  return state.systems?.doctrine?.shield || 0;
}

function countBits(mask) {
  let n = 0;
  while (mask) {
    n += 1;
    mask &= mask - 1;
  }
  return n;
}

function eliteWaveBit(wave) {
  return wave >= 5 && wave <= 20 && wave % 5 === 0 ? 1 << (wave / 5 - 1) : 0;
}

export function getDoctrineProgress(state) {
  const plan = state?.metaStats?.doctrine;
  if (!validId(plan?.id)) return null;
  const { id } = plan;
  const objective = getDoctrineGoal(id, state.stageNumber);
  const { key, target } = objective;
  const rec = state.systems?.doctrine;
  let current = rec?.[key] || 0;
  if (key === 'uses') current = state.overdrive?.uses || 0;
  if (key === 'mods') {
    current = 0;
    for (const mod in state.upgrades) {
      if (mod.startsWith('gun_') && state.upgrades[mod] > 0) current += 1;
    }
  }
  if (key === 'defenders') {
    current = DOCTRINES.guard.skills.filter((skill) => state.learnedSkills?.includes(skill)).length;
  }
  if (key === 'elements' || key.endsWith('Waves')) current = countBits(current);
  return { ...objective, id, current, met: current >= target, shield: blocksLeft(state, plan) };
}

const elementTags = {
  fire: { zh: '补火系', en: 'Add fire' }, ice: { zh: '补冰系', en: 'Add ice' },
  energy: { zh: '补能量', en: 'Add energy' }, wind: { zh: '补风系', en: 'Add wind' },
  electric: { zh: '补电系', en: 'Add shock' },
};

// A card can unlock a way to earn a medal. It never earns credit for future
// hits. Do not recommend a duplicate element just because it has yet to fire.
export function getDoctrineDraftHint(state, card = null) {
  if (!state || state.endless) return null;
  const progress = getDoctrineProgress(state);
  if (!progress || progress.met) return null;
  const { id, key, target, current } = progress;
  if (state.profileSnapshot?.doctrines?.routes?.[id]?.stages?.includes(state.stageNumber)) return null;
  const remaining = target - current;
  let advice = progress.goal;
  let tag = null;
  if (key === 'mods') {
    advice = { zh: '还需 ' + remaining + ' 种新主炮改装，同款升级不计', en: remaining + ' more distinct gun mods. Repeats do not count.' };
    if (card?.id?.startsWith('gun_') && !state.upgrades?.[card.id]) tag = { zh: '新主炮改装', en: 'New gun mod' };
  } else if (key === 'hits' || key === 'burstHits') {
    if (key === 'hits') advice = { zh: '优先连发或极速射击，增加主炮命中机会', en: 'Pick Burst Fire or Rapid Fire to land more gun hits.' };
    if (card?.id === 'gun_burst' || card?.id === 'gun_rapid_fire') tag = { zh: '增加炮击', en: 'More shots' };
  } else if (key === 'defenders') {
    if (card?.kind === 'learn' && DOCTRINES.guard.skills.includes(card.skillId)
      && !state.learnedSkills?.includes(card.skillId)) tag = { zh: '防守技能', en: 'Defender' };
  } else if (key === 'focusHits') {
    advice = { zh: '按住战场瞄准，或点主炮将索敌改为「高危」', en: 'Hold to aim, or tap the gun and choose Specials.' };
  } else if (key === 'earlyWaves' || key === 'eliteWaves') {
    advice = key === 'earlyWaves'
      ? { zh: '为 5、10、15、20 波留好超载，开波 3 秒内使用', en: 'Save Overdrive for the first 3s of waves 5, 10, 15 and 20.' }
      : { zh: '留好超载，在不同精英波启动', en: 'Save Overdrive for separate elite waves.' };
  } else if (id === 'arc') {
    const known = new Set();
    for (const skill of state.learnedSkills || []) {
      const element = SKILLS[skill]?.damageType;
      if (Object.hasOwn(elementTags, element)) known.add(element);
    }
    const mods = state.upgrades;
    if (mods?.gun_fire_bullet) known.add('fire');
    if (mods?.gun_cryo_bullet) known.add('ice');
    if (mods?.gun_electro_bullet) known.add('electric');
    const element = card?.kind === 'learn' ? SKILLS[card.skillId]?.damageType : card?.effects?.convertElement;
    const required = key === 'elements' || key === 'burstElements' ? target : 2;
    if (known.size < required && Object.hasOwn(elementTags, element) && !known.has(element)) tag = elementTags[element];
    if (key === 'elements') {
      advice = { zh: '还需命中 ' + remaining + ' 种新元素，元素弹也有效', en: 'Hit with ' + remaining + ' more elements. Elemental bullets count.' };
    } else if (key === 'burstElements') {
      advice = { zh: '带齐三系，等技能就绪再超载', en: 'Bring 3 elements and boost when skills are ready.' };
    } else if (key === 'switches') {
      advice = { zh: '选不同元素的技能或子弹，交替命中', en: 'Mix elements on skills or bullets to alternate hits.' };
    }
  }
  return { ...progress, remaining, advice, relevant: Boolean(tag), tag };
}

function trimCooldown(state, seconds, longest) {
  let selected;
  for (const skill of state.learnedSkills || []) {
    const time = state.skillCooldowns[skill];
    if (time > 0 && (!selected || (longest ? time > state.skillCooldowns[selected] : time < state.skillCooldowns[selected]))) {
      selected = skill;
    }
  }
  if (selected) state.skillCooldowns[selected] = Math.max(0, state.skillCooldowns[selected] - seconds);
}

// One trigger opportunity for a cluster of simultaneous impacts. A piercing
// split volley plus a blast can hit dozens of enemies in a single frame.
function gunProc(state, rec, period) {
  if (state.time + 1e-8 < rec.nextProc) return false;
  rec.nextProc = state.time + 0.2;
  rec.hits += 1;
  if (state.manualAim?.active || state.hero?.targeting === 'priority') rec.focusHits = (rec.focusHits || 0) + 1;
  if (state.overdrive?.activeTimer > 0) {
    rec.burstHits = (rec.burstHits || 0) + 1;
    rec.burstWaves = (rec.burstWaves || 0) | eliteWaveBit(state.wave?.current);
  }
  return rec.hits % period === 0;
}

function supplyMagazine(gun) {
  gun.mag = Math.min(gun.maxMag, gun.mag + Math.ceil(gun.maxMag / 2));
  gun.reloadTimer = 0;
}

function chargeOverdrive(state) {
  const od = state.overdrive;
  if (!od || od.activeTimer > 0 || od.charge >= od.maxCharge) return;
  od.charge = Math.min(od.maxCharge, od.charge + od.maxCharge * 0.04);
  if (od.charge >= od.maxCharge) {
    emit(state, 'overdrive_ready', { x: ARENA.heroX, y: ARENA.fenceY, charge: od.charge });
  }
}

export function doctrinePierce(state, skillId) {
  return skillId === 'gun' && state.metaStats?.doctrine?.id === 'breach' ? 2 : 1;
}

// Called for direct, non-immune pipeline hits only. No additional RNG rolls,
// new projectiles, recursive damage events or bypass of elemental immunities.
export function doctrineHit(state, enemy, skillId, damageType, hooks) {
  const plan = state.metaStats?.doctrine;
  if (!plan || skillId === 'wall') return 1;
  const { id, picks } = plan;
  const gun = skillId === 'gun';
  const far = enemy.y < ARENA.fenceY / 2;
  const rec = combatRecord(state);

  if (id === 'breach') {
    if (!gun) return 0.9;
    if (gunProc(state, rec, 6)) {
      if (picks[0] === 0 && state.gun.reloadTimer <= 0) state.gun.mag = Math.min(state.gun.maxMag, state.gun.mag + 1);
      if (picks[0] === 1) hooks.applyKnockback(enemy, 24);
    }
    if (picks[2] === 0 && state.manualAim?.active) {
      hooks.applyStatus(state, enemy, { type: 'vulnerable', duration: 2, bonus: 0.18, skillId });
    }
    if (picks[3] === 0 && state.overdrive?.activeTimer > 0 && (enemy.isElite || enemy.isBoss)) {
      hooks.applyStatus(state, enemy, { type: 'slow', duration: 2, factor: 0.7, skillId });
    }
    if (picks[1] === 0 && far) return 1.3;
    if (picks[1] === 1 && enemy.y >= ARENA.fenceY * 2 / 3) return 1.45;
  } else if (id === 'arc') {
    let factor = gun ? 0.88 : 1;
    if (damageType === 'physical' || !DAMAGE_TYPES.includes(damageType)) return factor;
    const elementBit = 1 << (DAMAGE_TYPES.indexOf(damageType) - 1);
    rec.elements = (rec.elements || 0) | elementBit;
    if (state.overdrive?.activeTimer > 0 && !(rec.activeElements & elementBit)) {
      rec.activeElements = (rec.activeElements || 0) | elementBit;
      rec.burstElements = Math.max(rec.burstElements || 0, countBits(rec.activeElements));
    }
    const window = picks[3] === 0 ? 8 : picks[3] === 1 ? 2 : 4;
    const switched = rec.element && rec.element !== damageType && state.time - rec.lastHit <= window;
    rec.element = damageType;
    rec.lastHit = state.time;
    if (!switched || state.time + 1e-8 < rec.nextProc) return factor;
    rec.switches += 1;
    if (state.overdrive?.activeTimer > 0) {
      rec.burstSwitches = (rec.burstSwitches || 0) + 1;
      rec.chainWaves = (rec.chainWaves || 0) | eliteWaveBit(state.wave?.current);
    }
    factor *= picks[3] === 1 ? 1.85 : 1.4;
    if (picks[0] === 0) hooks.applyStatus(state, enemy, { type: 'slow', duration: 2, factor: 0.7, skillId });
    if (picks[0] === 1) {
      hooks.applyStatus(state, enemy, { type: 'burn', duration: 2, dps: state.metaStats.baseAtk * 0.35, skillId });
    }
    rec.nextProc = state.time + 0.5;
    if (picks[1] === 0) chargeOverdrive(state);
    if (picks[1] === 1) trimCooldown(state, 0.7, true);
    return factor;
  } else if (id === 'guard' && gun) {
    if (gunProc(state, rec, 5)) {
      if (picks[1] === 0) hooks.applyStatus(state, enemy, { type: 'slow', duration: 2, factor: 0.65, skillId });
      if (picks[1] === 1) trimCooldown(state, 0.5, false);
    }
    if (picks[3] === 0 && (enemy.y >= ARENA.fenceY * 2 / 3 || state.fence.hp < state.fence.maxHp / 2)) {
      hooks.applyStatus(state, enemy, { type: 'vulnerable', duration: 2, bonus: 0.2, skillId });
    }
    if (picks[3] === 1 && (enemy.isElite || enemy.isBoss)) {
      const wave = state.wave?.current;
      if (wave >= 5 && wave % 5 === 0 && rec.supplyWave !== wave
          && (enemy.waveNum == null || enemy.waveNum === wave)) {
        rec.supplyWave = wave;
        supplyMagazine(state.gun);
      }
    }
    if (far) return 0.9;
  }
  return 1;
}

export function doctrineOverdrive(state, hooks) {
  const plan = state.metaStats?.doctrine;
  if (!plan) return;
  const { id, picks } = plan;
  if (id === 'guard') {
    const rec = combatRecord(state);
    rec.shield = picks[2] === 1 ? 4 : 2;
    const wave = state.wave?.current;
    const bit = eliteWaveBit(wave);
    if (bit) {
      rec.eliteWaves = (rec.eliteWaves || 0) | bit;
      if (state.wave.time <= 3 + 1e-8) rec.earlyWaves = (rec.earlyWaves || 0) | bit;
    }
    if (wave >= 15 && wave <= 20) rec.lateUses = (rec.lateUses || 0) + 1;
    if (picks[0] === 0) hooks.healWall(state, state.fence.maxHp * 0.06, 'field_repair');
  }
  if (id === 'arc') combatRecord(state).activeElements = 0;
  if (id === 'arc' && picks[2] === 1) {
    for (const skill of state.learnedSkills || []) state.skillCooldowns[skill] = 0;
  }
  for (const enemy of state.enemies || []) {
    if (!enemy || enemy.dead || !(enemy.hp > 0) || enemy.burrowed || enemy.y < 0) continue;
    if (id === 'breach' && picks[2] === 1 && (enemy.layer === 'air' || enemy.range > 0)) {
      hooks.applyStatus(state, enemy, { type: 'stun', duration: 1.6, skillId: 'gun' });
    } else if (id === 'arc' && picks[2] === 0) {
      hooks.applyStatus(state, enemy, { type: 'vulnerable', duration: 3, bonus: 0.18, skillId: 'gun' });
    } else if (id === 'guard' && picks[0] === 1 && enemy.y >= ARENA.fenceY / 2) {
      hooks.applyKnockback(enemy, 52);
    }
  }
}

export function doctrineBlock(state, rawDamage, attacker, opts = {}) {
  const plan = state.metaStats?.doctrine;
  if (!plan || !(rawDamage > 0) || opts.ignoreShield || opts.ignoreImmunity || !blocksLeft(state, plan)) return false;
  state.systems.doctrine.shield -= 1;
  state.fence.shieldTimer = 0.25;
  if (plan.picks[3] === 1) supplyMagazine(state.gun);
  emit(state, 'wall_hit', {
    x: Number.isFinite(opts.hitX) ? opts.hitX : (attacker?.x ?? ARENA.heroX),
    y: ARENA.fenceY,
    amount: 0, ratio: clamp(state.fence.hp / Math.max(1, state.fence.maxHp), 0, 1),
    blockedByShield: true, blockedByImmunity: false, deflected: false, doctrine: 'guard',
  });
  return true;
}

// Both the briefing and the settlement use the same rarity floor and
// deterministic affix rotation, with no profile mutation or RNG advancement.
export function getDoctrineRewardPreview(profile, id, stage) {
  if (!validId(id) || !validStage(stage)) return null;
  const stages = profile?.doctrines?.routes?.[id]?.stages || [];
  if (stages.includes(stage)) return null;
  const chapterMedals = 1 + stages.filter((s) => chapterOf(s) === chapterOf(stage)).length;
  const base = getStageFirstClearGemRarity(stage);
  const bonus = chapterMedals === STAGES_PER_CHAPTER ? 2 : chapterMedals === 5 ? 1 : 0;
  const gemRarity = RARITIES[Math.min(RARITIES.length - 1, RARITY_INDEX[base] + bonus)];
  const pool = DOCTRINES[id].affixes.filter((a) => getGemAffixValue(a, gemRarity) !== null);
  return { gemRarity, affixId: pool[(stage - 1) % pool.length], chapterMedals };
}

// Called once, after settlement's paid-run check but before recording a victory.
// All progress is attributed to the loadout that actually fought this battle.
export function settleDoctrine(profile, state, result, stage) {
  if (!profile || state.endless || result === 'abandon') return null;
  profile.doctrines ??= createDoctrines();
  const dossier = profile.doctrines;
  dossier.debriefed = true;
  const progress = getDoctrineProgress(state);
  if (!progress || !validStage(stage)) return null;
  const { id } = progress;
  const route = dossier.routes[id];
  const earned = result === 'victory' && progress.met;
  const reward = earned ? getDoctrineRewardPreview(profile, id, stage) : null;
  const isNew = Boolean(reward);
  const highest = profile.campaign.highestCleared;
  const nextHighest = result === 'victory' ? Math.max(stage, highest) : highest;
  const previous = DOCTRINE_GATES.map((gate) => isOpen(gate, route.stages, highest));
  if (isNew) route.stages.push(stage);
  const chapterMedals = route.stages.filter((s) => chapterOf(s) === chapterOf(stage)).length;
  const unlockedNodes = [];
  for (let i = 0; i < DOCTRINE_GATES.length; ++i) {
    if (!previous[i] && isOpen(DOCTRINE_GATES[i], route.stages, nextHighest)) unlockedNodes.push(i);
  }
  return {
    ...progress, earned, isNew, medals: route.stages.length, chapterMedals,
    chapterComplete: chapterMedals === STAGES_PER_CHAPTER,
    unlockedNodes, gemId: null, gemRarity: reward?.gemRarity ?? null, affixId: reward?.affixId ?? null,
  };
}
