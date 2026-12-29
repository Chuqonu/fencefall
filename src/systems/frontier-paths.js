/**
 * Formation movement belongs to world simulation, not rendering. The route
 * follows the unit's forward travel. Stun, knockback, pull and teleport earn
 * no lateral distance. A unit pushed back through a bend never repeats it.
 */
import { ARENA, clamp } from '../shared.js';

const FINISH_Y = { column: 330, pincer: 252, cross: 330, screen: 270, sweep: 300 };
const MAX_SHIFT = 138;
const ease = t => t * t * (3 - 2 * t);

export function planFormation(state, spec, e) {
  if (state.endless || !e._spawnedInWave || e.isElite || e.isBoss || e.kind === 'burrower') return;
  const wave = e.waveNum;
  if (wave < 6 || wave % 5 === 2 || wave % 5 === 4) return;
  const style = spec.frontier.formation;
  const center = ARENA.heroX - e.x;
  // Shift each wing as a group so a convergence keeps the original
  // spacing between squad members instead of collapsing to one point.
  const wing = Math.abs(center) > 53 ? Math.sign(center) : 0;
  let shift;
  switch (style) {
    case 'column':
      // A diagonal queue stays in the gun's line of fire.
      shift = wing * 56;
      break;
    case 'pincer':
      shift = wing * 74;
      break;
    case 'cross':
      shift = wing * 136;
      break;
    case 'screen':
      // The shield wall splits while the rear ranks enter the gap.
      shift = e.kind === spec.enemies[0] ? (center < 0 ? 68 : -68) : wing * 55;
      break;
    case 'sweep':
      shift = (wave + spec.stage) % 2
        ? -Math.min(82, (e.x - ARENA.enemyMinX) * .52)
        : Math.min(82, (ARENA.enemyMaxX - e.x) * .52);
      break;
    default:
      return;
  }
  const amp = e.driftAmp * .32;
  const anchor = e.x - Math.sin(e.driftPhase) * amp;
  const lo = Math.max(-MAX_SHIFT, ARENA.enemyMinX + Math.abs(amp) - anchor);
  const hi = Math.min(MAX_SHIFT, ARENA.enemyMaxX - Math.abs(amp) - anchor);
  shift = clamp(shift, lo, hi);
  if (Math.abs(shift) < 8) return;
  e.driftAmp = amp;
  e.driftAnchor = anchor;
  e.march = { shift, endY: FINISH_Y[style], through: 0 };
}

export function advanceFormation(e, travel, stopY) {
  const path = e.march;
  if (path.through >= path.endY || e.y >= path.endY || e.y + travel <= path.through) {
    return Math.min(stopY, e.y + travel);
  }
  const from = Math.max(e.y, path.through);
  const remaining = travel - (from - e.y);
  // Normalize by the slope at the middle of the step. A diagonal path costs
  // actual travel time. No unannounced speed multiplier at the crossover.
  const mid = Math.min(1, (from + remaining * .5) / path.endY);
  const slope = 6 * mid * (1 - mid) * path.shift / path.endY;
  const y = Math.min(stopY, from + remaining / Math.sqrt(1 + slope * slope));
  const to = Math.min(y, path.endY);
  const dx = path.shift * (ease(to / path.endY) - ease(from / path.endY));
  path.through = to;
  const margin = Math.abs(e.driftAmp);
  e.driftAnchor = clamp(e.driftAnchor + dx, ARENA.enemyMinX + margin, ARENA.enemyMaxX - margin);
  if (!e.driftAmp) e.x = e.driftAnchor;
  return y;
}

export function validFormation(e) {
  const path = e.march;
  if (path === undefined) return true;
  if (!path || typeof path !== 'object' || Array.isArray(path)) return false;
  return !e.isBoss && !e.isElite && e.waveNum >= 6 && e.waveNum <= 20
    && Number.isFinite(path.shift) && Math.abs(path.shift) <= MAX_SHIFT
    && Object.values(FINISH_Y).includes(path.endY)
    && Number.isFinite(path.through) && path.through >= 0 && path.through <= path.endY;
}

