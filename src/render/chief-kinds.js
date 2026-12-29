// Use one identity check for the chapter artwork and its matching 3D silhouette.
// A lieutenant or an endless boss can share a species with a named finale.
export const CHIEFS = Object.freeze({
  convoy:'boss_warden', tide:'boss_abyssal', relay:'boss_elem_breaker',
  siege:'boss_harvester', molten:'boss_flame_overlord', eclipse:'boss_chaos_maker',
  tether:'boss_storm_vanguard', beacon:'boss_wasp_queen', rail:'boss_corpse_ball',
  citadel:'boss_chaos_maker', rescue:'boss_glutton', refraction:'boss_wasp_queen',
  sluice:'boss_abyssal', airlift:'boss_wasp_queen', salvage:'boss_warden',
  fortress:'boss_harvester',
});

const FINALS = Object.freeze({
  210:'convoy',220:'tide',230:'relay',240:'siege',250:'molten',260:'eclipse',
  270:'tether',280:'beacon',290:'rail',300:'citadel',310:'rescue',320:'refraction',
  330:'sluice',340:'airlift',350:'salvage',360:'fortress',
});

export function chiefId(stage,kind) {
  if (!Number.isInteger(stage) || !Object.hasOwn(FINALS,stage)) return null;
  const id=FINALS[stage];
  return CHIEFS[id]===kind ? id : null;
}
