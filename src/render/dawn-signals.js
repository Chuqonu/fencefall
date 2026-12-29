// Tactical data shared by the ground pass, actor materials and the HUD.
// Read the director's live values. A blackout, broken cable or detached
// module must disappear even when the same entities are reused on load.
import { ARENA, clamp } from '../shared.js';
import { BEAM_RADIUS, TRACKS, readEndlessLane } from '../data/frontier-signals.js';

export function beaconBand(state) {
  const f=state?.systems?.frontier;
  if (state?.endless || f?.rule!=='beacon' || !Number.isFinite(f.beamX)) return null;
  const min=f.beamX-BEAM_RADIUS;
  const max=f.beamX+BEAM_RADIUS;
  const x0=Math.max(0,min);
  const x1=Math.min(ARENA.width,max);
  if (x1<=x0) return null;
  // Clip against the street but leave the light source in world space,
  // so the visible beam never shrinks to fit during an edge crossing.
  return {x0,x1,u0:(x0-min)/(2*BEAM_RADIUS),u1:(x1-min)/(2*BEAM_RADIUS)};
}

export function railGates(state) {
  return !state?.endless && state?.systems?.frontier?.rule==='rail' ? TRACKS : null;
}

export function bridgeLink(state) {
  const f=state?.systems?.frontier;
  const l=f?.link;
  if (state?.endless || f?.rule!=='tether' || !l || l.remainingId!=null
    || l.aId==null || l.bId==null || l.aId===l.bId || !Number.isFinite(l.at)
    || !Number.isFinite(l.until) || !Number.isFinite(state.time) || l.at>state.time || l.until<=state.time) return null;
  return l;
}

export function dawnPose(state,e,now,approaching) {
  if (!e.frontier || !state || state.endless) return null;
  const f=state.systems?.frontier;
  const rule=e.frontierRule || e.frontier;
  if (!['tether','beacon','rail','citadel'].includes(rule) || (f && f.rule!==rule)) return null;
  const duration=e.frontierWindow, due=e.frontierDue;
  const active=!approaching && !!e.frontierPriority && Number.isFinite(due) && due>now;
  const charge=active && Number.isFinite(duration) && duration>0
    ? clamp(1-(due-now)/duration,0,1) : 0;
  const pursuing=rule==='tether' && active && e.id!=null && f?.link?.remainingId===e.id;
  const modules=rule==='citadel' && Number.isInteger(f?.modules) ? clamp(f.modules,0,7) : 0;
  const pulse=f?.pulse;
  const firing=active && rule==='citadel' && e.id!=null && pulse?.id===e.id
    && Number.isFinite(pulse.at) && pulse.at<=now && Number.isFinite(pulse.until) && pulse.until>now
    && (pulse.bit===0 || ([1,2,4].includes(pulse.bit) && (pulse.bit&modules)!==0));
  return {
    rule, active, charge, pursuing, modules,
    pulse:firing ? pulse.bit : null,
    cost:rule==='beacon' ? 6 : rule==='rail' ? 3 : rule==='citadel' ? 4
      : pursuing && state.trial && f?.id==='tether' ? 3 : 1,
    concealed:rule==='beacon' && !approaching && e.frontierRevealed===false,
    carrier:rule==='rail' && e.frontierCarrier===true,
    exposed:Number.isFinite(e.frontierExposedUntil) && e.frontierExposedUntil>now,
  };
}

// Endless batteries warn only the currently requested third. Completion,
// cancellation or the next step arrives through the same director contract
// as the HUD. A near-complete hold is still a live target.
export function sideBattery(state) {
  if (!state?.endless || !Number.isFinite(state.wave?.current)) return null;
  const s=state.systems?.waves?.endlessSignal;
  if (!s || !Number.isInteger(s.step) || !Number.isInteger(s.step ? s.second : s.first)
    || !Number.isFinite(s.held) || s.held<0 || !Number.isFinite(s.duration)
    || !Number.isFinite(s.elapsed) || s.elapsed<0 || s.elapsed>=s.duration) return null;
  const lane=readEndlessLane(state);
  if (!lane || ![lane.x,lane.halfWidth,lane.progress,lane.remaining].every(Number.isFinite)
    || lane.x<lane.halfWidth || lane.x+lane.halfWidth>ARENA.width
    || lane.step<1 || lane.step>lane.count || lane.progress>=1) return null;
  return {
    left:lane.x-lane.halfWidth, right:lane.x+lane.halfWidth, center:lane.x,
    urgent:lane.remaining<=1.35, progress:lane.progress,
    front:ARENA.fenceY*(1-lane.progress),
  };
}
