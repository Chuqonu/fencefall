// Synthetic profiles only. No browser storage or account access.
import { createProfile, chooseDraft, rerollDraft } from '../src/engine.js';
import { GEAR_SLOTS, SKILL_IDS, TOTAL_STAGES } from '../src/shared.js';
import {
  claimStarterPack,
  createGearItem,
  equipGearItem,
  createGemItem,
  equipGem,
  reinforceGearSlot,
  upgradeSkill,
  upgradeBastion,
  openSupplyCrate,
} from '../src/systems/progression.js';
export function buildProfile(spec) {
  if (spec.kind === 'fresh') {
    return createProfile();
  }
  if (spec.kind === 'starter_raw') {
    const p = createProfile();
    claimStarterPack(p);
    return p;
  }
  if (spec.kind === 'starter_spent') {
    const p = createProfile();
    claimStarterPack(p);
    // Spend all starter pack resources realistically before attempting higher stages
    for (const slot of GEAR_SLOTS) reinforceGearSlot(p, slot);
    upgradeSkill(p, 'gun');
    upgradeSkill(p, 'thermobaric');
    upgradeBastion(p);
    openSupplyCrate(p, 'ordinary', 1, { currency: 'keys' });
    openSupplyCrate(p, 'ordinary', 1, { currency: 'keys' });
    const used = Object.fromEntries(GEAR_SLOTS.map((s) => [s, 0]));
    for (const g of p.gems.bag) {
      if (used[g.slot] < 5) {
        const res = equipGem(p, g.slot, used[g.slot], g.id);
        if (res.ok) used[g.slot] += 1;
      }
    }
    return p;
  }
  // Era-progressed profile built strictly via authentic progression APIs
  const p = createProfile();
  p.commander.level = spec.cmdLv;
  p.bastion.level = spec.bastionLv;
  for (const slot of GEAR_SLOTS) {
    p.gear.slotLevels[slot] = spec.slotLv;
    const item = createGearItem(p, { slot, tier: spec.gearTier, rarity: spec.rarity });
    equipGearItem(p, item.id);
  }
  for (const id of SKILL_IDS) {
    p.skills[id] = id === 'gun' ? Math.min(30, spec.gunLv ?? spec.skillLv) : spec.skillLv;
  }
  if (spec.extraSkills) {
    for (const [id, lv] of Object.entries(spec.extraSkills)) {
      p.skills[id] = lv;
    }
  }
  const used = Object.fromEntries(GEAR_SLOTS.map((s) => [s, 0]));
  for (const [slot, affixId, rarity] of spec.gems || []) {
    const gem = createGemItem(p, { slot, rarity, affixId });
    if (gem && used[slot] < 5) {
      const res = equipGem(p, slot, used[slot], gem.id);
      if (res.ok) used[slot] += 1;
    }
  }
  return p;
}

export const PROFILES = {
  fresh: { kind: 'fresh' },
  starter_raw: { kind: 'starter_raw' },
  starter_spent: { kind: 'starter_spent' },
  era1_s5: {
    kind: 'era',
    cmdLv: 5, slotLv: 5, gearTier: 1, rarity: 'fine', skillLv: 3, bastionLv: 5,
    gems: [['helmet', 'crit_rate', 'rare'], ['armor', 'wall_immunity', 'fine'], ['gloves', 'elem_fire_dmg', 'fine']],
  },
  era1_s10: {
    kind: 'era',
    cmdLv: 10, slotLv: 10, gearTier: 1, rarity: 'rare', skillLv: 6, bastionLv: 10,
    gems: [['helmet', 'crit_rate', 'rare'], ['armor', 'gun_volley', 'rare'], ['gloves', 'gun_pierce', 'rare'], ['boots', 'wall_immunity', 'rare']],
  },
  era1_s15: {
    kind: 'era',
    cmdLv: 15, slotLv: 15, gearTier: 2, rarity: 'rare', skillLv: 8, bastionLv: 15,
    gems: [['helmet', 'crit_rate', 'epic'], ['armor', 'gun_volley', 'rare'], ['gloves', 'gun_pierce', 'rare'], ['boots', 'wall_immunity', 'rare']],
  },
  era1_s20: {
    kind: 'era',
    cmdLv: 20, slotLv: 20, gearTier: 2, rarity: 'epic', skillLv: 10, bastionLv: 20,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s35: {
    kind: 'era',
    cmdLv: 28, slotLv: 28, gearTier: 4, rarity: 'epic', skillLv: 14, bastionLv: 30,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_ice_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s35_phys: {
    // Same Era-2 power, Gun Lv.10 (<14 so no elemental bullet bypass) for pure-physical trap check
    kind: 'era',
    cmdLv: 28, slotLv: 28, gearTier: 4, rarity: 'epic', skillLv: 14, gunLv: 10, bastionLv: 30,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_phys_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s40: {
    kind: 'era',
    cmdLv: 32, slotLv: 32, gearTier: 4, rarity: 'epic', skillLv: 14, bastionLv: 34,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_phys_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s45: {
    kind: 'era',
    cmdLv: 38, slotLv: 38, gearTier: 5, rarity: 'epic', skillLv: 16, bastionLv: 38,
    gems: [
      ['helmet', 'crit_rate', 'epic'],
      ['armor', 'gun_volley', 'epic'],
      ['gloves', 'gun_pierce', 'epic'],
      ['bracer', 'elite_boss_dmg', 'epic'],
      ['pants', 'elem_elec_dmg', 'epic'],
      ['boots', 'wall_immunity', 'epic'],
    ],
  },
  era2_s50: {
    kind: 'era',
    cmdLv: 44, slotLv: 44, gearTier: 5, rarity: 'legendary', skillLv: 18, bastionLv: 44,
    gems: [
      ['helmet', 'crit_rate', 'legendary'],
      ['armor', 'gun_volley', 'legendary'],
      ['gloves', 'gun_pierce', 'legendary'],
      ['bracer', 'elite_boss_dmg', 'legendary'],
      ['pants', 'elem_fire_dmg', 'legendary'],
      ['boots', 'wall_immunity', 'legendary'],
    ],
  },
  era3_s100: {
    kind: 'era',
    cmdLv: 96, slotLv: 96, gearTier: 10, rarity: 'mythic', skillLv: 24, bastionLv: 80,
    gems: [
      ['helmet', 'crit_rate', 'mythic'], ['helmet', 'opening_draft', 'mythic'], ['helmet', 'wall_immunity', 'mythic'],
      ['armor', 'gun_volley', 'mythic'], ['armor', 'per_skill_dmg', 'mythic'], ['armor', 'skill_cdr', 'mythic'],
      ['gloves', 'gun_pierce', 'mythic'], ['gloves', 'crit_max_hp', 'mythic'], ['gloves', 'crit_rate', 'mythic'],
      ['bracer', 'elite_boss_dmg', 'mythic'], ['bracer', 'ignore_resist', 'mythic'], ['bracer', 'crit_max_hp', 'mythic'],
      ['pants', 'instakill', 'mythic'], ['pants', 'wind_pct_burn', 'mythic'], ['pants', 'crit_max_hp', 'mythic'],
      ['boots', 'teleport', 'mythic'], ['boots', 'wall_immunity', 'mythic'], ['boots', 'wave_heal', 'mythic'],
    ],
  },
  era4_s150: {
    kind: 'era',
    cmdLv: 125, slotLv: 125, gearTier: 15, rarity: 'supreme', skillLv: 28, bastionLv: 105,
    gems: [
      ['helmet', 'hit_max_hp', 'supreme'], ['helmet', 'crit_rate', 'supreme'], ['helmet', 'opening_draft', 'supreme'], ['helmet', 'skill_cdr', 'supreme'], ['helmet', 'wall_immunity', 'supreme'],
      ['armor', 'gun_volley', 'supreme'], ['armor', 'elec_pct_burn', 'supreme'], ['armor', 'skill_cdr', 'supreme'], ['armor', 'freeze_burn_stacks', 'supreme'], ['armor', 'wall_immunity', 'supreme'],
      ['gloves', 'thermo_pct_burn', 'supreme'], ['gloves', 'crit_max_hp', 'supreme'], ['gloves', 'gun_pierce', 'supreme'], ['gloves', 'crit_rate', 'supreme'], ['gloves', 'wall_immunity', 'supreme'],
      ['bracer', 'ignore_resist', 'supreme'], ['bracer', 'crit_max_hp', 'supreme'], ['bracer', 'crit_rate', 'supreme'], ['bracer', 'debuff_duration', 'supreme'], ['bracer', 'wall_immunity', 'supreme'],
      ['pants', 'instakill', 'supreme'], ['pants', 'wind_pct_burn', 'supreme'], ['pants', 'crit_max_hp', 'supreme'], ['pants', 'crit_rate', 'supreme'], ['pants', 'wall_immunity', 'supreme'],
      ['boots', 'teleport', 'supreme'], ['boots', 'wall_immunity', 'supreme'], ['boots', 'wave_heal', 'supreme'], ['boots', 'skill_cdr', 'supreme'], ['boots', 'thermo_burn_zone', 'supreme'],
    ],
  },
  era5_s200: {
    kind: 'era',
    cmdLv: 150, slotLv: 150, gearTier: 20, rarity: 'supreme', skillLv: 31, gunLv: 30, bastionLv: 120,
    gems: [
      ['helmet', 'hit_max_hp', 'supreme'], ['helmet', 'crit_rate', 'supreme'], ['helmet', 'opening_draft', 'supreme'], ['helmet', 'skill_cdr', 'supreme'], ['helmet', 'wall_immunity', 'supreme'],
      ['armor', 'gun_volley', 'supreme'], ['armor', 'elec_pct_burn', 'supreme'], ['armor', 'skill_cdr', 'supreme'], ['armor', 'freeze_burn_stacks', 'supreme'], ['armor', 'wall_immunity', 'supreme'],
      ['gloves', 'thermo_pct_burn', 'supreme'], ['gloves', 'crit_max_hp', 'supreme'], ['gloves', 'gun_pierce', 'supreme'], ['gloves', 'crit_rate', 'supreme'], ['gloves', 'wall_immunity', 'supreme'],
      ['bracer', 'ignore_resist', 'supreme'], ['bracer', 'crit_max_hp', 'supreme'], ['bracer', 'crit_rate', 'supreme'], ['bracer', 'debuff_duration', 'supreme'], ['bracer', 'wall_immunity', 'supreme'],
      ['pants', 'instakill', 'supreme'], ['pants', 'wind_pct_burn', 'supreme'], ['pants', 'crit_max_hp', 'supreme'], ['pants', 'crit_rate', 'supreme'], ['pants', 'wall_immunity', 'supreme'],
      ['boots', 'teleport', 'supreme'], ['boots', 'wall_immunity', 'supreme'], ['boots', 'wave_heal', 'supreme'], ['boots', 'skill_cdr', 'supreme'], ['boots', 'thermo_burn_zone', 'supreme'],
    ],
  },
};

export function scoreCard(card, policy) {
  const {
    prefSkills = ['thermobaric', 'dry_ice', 'electro_pierce', 'high_energy_ray'],
    avoidSkills = [],
    gunElem = null,
    preferGun = true,
    truePctPriority = false,
  } = policy;

  if (avoidSkills.includes(card.skillId)) return -500;
  const wantElem = (el) => (Array.isArray(gunElem) ? gunElem.includes(el) : gunElem === el);
  if (card.id === 'gun_fire_bullet') return wantElem('fire') ? 240 : -300;
  if (card.id === 'gun_electro_bullet') return wantElem('electric') ? 240 : -300;
  if (card.id === 'gun_cryo_bullet') return wantElem('ice') ? 240 : -300;

  if (card.kind === 'learn') {
    const idx = prefSkills.indexOf(card.skillId);
    if (idx >= 0) return (truePctPriority ? 300 : 195) - idx * 15;
    return -80;
  }

  if (card.skillId === 'gun') {
    if (!preferGun) return -120;
    const gunWeights = {
      gun_volley: 145,
      gun_burst: 140,
      gun_split_4: 136,
      gun_split_2: 130,
      gun_pierce: 126,
      gun_split_blast: 124,
      gun_explosive: 120,
      gun_dmg_amp: 116,
      gun_rapid_fire: 114,
      gun_cryo_shards: 118,
      gun_pierce_bounce: 112,
      gun_ricochet: 108,
      gun_sub_amp: 104,
      gun_explosive_amp: 104,
    };
    return gunWeights[card.id] ?? 80;
  }

  const idx = prefSkills.indexOf(card.skillId);
  const base = idx >= 0 ? (truePctPriority ? 165 : 125) - idx * 8 : -20;
  return base + (card.tier || 1) * 20;
}

export function chooseBestDraft(state, policy = {}) {
  const pick = () => {
    let bestIdx = 0;
    let bestScore = -1e9;
    const opts = state.draft?.options || [];
    for (let i = 0; i < opts.length; i += 1) {
      const sc = scoreCard(opts[i], policy);
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    return { bestIdx, bestScore };
  };

  let { bestIdx, bestScore } = pick();
  const rerollFloor = policy.truePctPriority ? 200 : 60;
  while (
    bestScore < rerollFloor
    && (!policy.truePctPriority || state.learnedSkills.length < 2)
    && state.rerollsLeft > 0
  ) {
    if (!rerollDraft(state).ok) break;
    ({ bestIdx, bestScore } = pick());
  }
  const chosen = chooseDraft(state, bestIdx);
  if (!chosen.ok) {
    throw new Error(`Invalid draft pick on stage ${state.stageNumber}: ${chosen.reason}`);
  }
  return chosen;
}

/**
 * A V14-shaped fixture with the selected stage already available. For 201
 * default to an old 200 clear with its selection left on the original finale.
 * Set options.highest and options.selected to model other saved positions.
 */
export function buildLegacyProfile(stage = 200, options = {}) {
  const n = Math.min(TOTAL_STAGES, Math.max(1, Math.floor(stage)));
  const baseKey = n <= 1 ? 'fresh' : n <= 5 ? 'era1_s5' : n <= 10 ? 'era1_s10'
    : n <= 20 ? 'era1_s20' : n <= 50 ? 'era2_s50' : n <= 100 ? 'era3_s100'
    : n <= 150 ? 'era4_s150' : 'era5_s200';
  const p = buildProfile(PROFILES[options.key || baseKey]);
  const highest = options.highest ?? Math.min(200, n);
  const selected = options.selected ?? Math.min(highest + 1, n, 200);
  delete p.doctrines;
  p.campaign.selectedStage = selected;
  p.campaign.highestCleared = highest;
  p.settings.expedition = 'stage_' + selected;
  p.language = p.settings.language = options.lang || 'zh';
  p.settings.renderer = options.renderer || 'webgl2';
  p.patrol.lastClaimMs = options.nowMs ?? 1750000000000;
  p.patrol.lastSweepDay = new Date(p.patrol.lastClaimMs).toISOString().slice(0,10);
  p.starterClaimed = highest > 0;
  p.totalRuns = highest;
  p.totalKills = highest * 345;
  for (let s = 1; s <= highest; ++s) {
    p.campaign.stars['stage_' + s] = options.stars || 2;
    p.campaign.firstCleared['stage_' + s] = true;
  }
  return p;
}
