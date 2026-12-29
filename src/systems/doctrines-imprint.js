// Resonance is a reversible use of one existing sub-affix on each part.
// A native V14 set is intrinsic and never needs a player imprint.
import { freezeDeep } from '../shared.js';
import { GEAR_SETS } from '../data/runes.js';

export const IMPRINT_LIMIT = 18;
export const IMPRINT_GATES = freezeDeep({
  vanguard_ballistics: { stage: 200, trial: 210, catchUp: 265 },
  aegis_bastion: { stage: 210, trial: 220, catchUp: 270 },
  tesla_grid: { stage: 220, trial: 230, catchUp: 275 },
  tempest_recon: { stage: 230, trial: 240, catchUp: 280 },
  cryo_containment: { stage: 240, trial: 250, catchUp: 290 },
  pyroclast_ordnance: { stage: 250, trial: 260, catchUp: 300 },
});

export function getImprintAccess(profile, id) {
  if (typeof id !== 'string' || !Object.hasOwn(IMPRINT_GATES, id)) return null;
  const gate = IMPRINT_GATES[id];
  const highest = profile?.campaign?.highestCleared || 0;
  const counter = Boolean(profile?.campaign?.frontierTrials?.includes(gate.trial)
    && (profile?.campaign?.frontierFeats?.[gate.trial] & 1));
  return {
    ...gate, id, counter, basic: highest >= gate.stage,
    advanced: highest >= gate.catchUp || (highest >= 260 && counter),
  };
}

export function activeGearAffixes(item) {
  const list = Array.isArray(item?.subAffixes) ? item.subAffixes : [];
  return item?.imprint ? list.filter((_, i) => i !== item.imprint.index) : list;
}

export function getImprintCatalog(profile) {
  return Object.keys(IMPRINT_GATES).map((id) => ({ ...GEAR_SETS[id], ...getImprintAccess(profile, id) }));
}

export function validImprintedPart(part, profile = null) {
  if (part?.imprint === undefined) return true;
  const mark = part?.imprint;
  return mark != null && typeof mark === 'object' && !Array.isArray(mark)
    && Object.keys(mark).length === 2 && Object.hasOwn(mark, 'setId') && Object.hasOwn(mark, 'index')
    && typeof mark.setId === 'string' && Object.hasOwn(IMPRINT_GATES, mark.setId)
    && part.setId == null && ['epic', 'legendary', 'mythic', 'supreme'].includes(part.rarity)
    && Array.isArray(part.subAffixes) && Number.isInteger(mark.index)
    && mark.index >= 0 && mark.index < part.subAffixes.length
    && (!profile || getImprintAccess(profile, mark.setId)?.basic);
}
