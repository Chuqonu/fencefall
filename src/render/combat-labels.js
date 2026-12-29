// One logical pixel grid shared by both combat HUDs. Keep the near gate,
// skill strip and top notices free of floating numbers.
import { ARENA, clamp } from '../shared.js';

export function overlaySize(view) {
  // The adaptive 3D buffer can be as small as 0.72x when rendering on the
  // CPU. Text needs one physical pixel per CSS pixel even at that setting.
  const dpr = Math.max(1, view.dpr || 1);
  return {
    width: Math.min(4096, Math.max(1, Math.round(view.cssWidth * dpr))),
    height: Math.min(4096, Math.max(1, Math.round(view.cssHeight * dpr))),
  };
}

// Most resistance messages originate at the same boss. Coalesce those in
// the same screen region for one second, while allowing independent lanes.
const DELAYS = Object.freeze({
  immune: 1, resist: 1, wall_immune: 1, deflect: 1, weak: .55, heal: .55,
  frozen: .55, paralyze: .55, teleport: .55,
});

export function admitFeedback(recent, tag, sx, sy, seconds) {
  if (!Object.hasOwn(DELAYS, tag)) return true;
  const interval = DELAYS[tag];
  for (const last of recent) {
    if (last.tag === tag && seconds >= last.at && seconds - last.at < interval
      && Math.abs(sx-last.sx) < 82 && Math.abs(sy-last.sy) < 67) return false;
  }
  if (recent.length >= 32) recent.shift();
  recent.push({tag, sx, sy, at:seconds});
  return true;
}

export function reserveThreat(slots, x, top, bottom, width, boss) {
  if (!boss && slots.length >= 3) return;
  slots.push({
    sx:x, sy:(top+bottom)*.5,
    w:Math.max(14,width*.5)+5, h:Math.max(10,(bottom-top)*.5)+6,
    boss, reserved:true,
  });
}

// Keep the top notices, skill controls and living bosses unobstructed.
// Numbers normally rise where they land. Shift a boss hit to its nearer
// shoulder, or to the other shoulder if obscured by the combo counter.
export function placeNumber(placed, x, y, width, height, combo = false) {
  if (placed.length >= 12 || ![x, y, width, height].every(Number.isFinite)) return null;
  const w = clamp(width * .5 + 2, 6, 74);
  const h = clamp(height * .5 + 1, 6, 14);
  const top = placed.some(p=>p.boss) ? 114 : 74;
  const baseY = clamp(y,top+h,ARENA.fenceY-h);
  const mask = placed.find(p => p.reserved && Math.abs(x-p.sx)<p.w+w && Math.abs(baseY-p.sy)<p.h+h+3);
  const n = mask ? 2 : 1;
  const sign = mask && x<mask.sx ? -1 : 1;
  for (let k=0; k<n; k++) {
    const anchor = mask ? mask.sx + (k ? -1 : 1) * sign * (mask.w+w+2) : x;
    const sx = Math.round(clamp(anchor, (baseY < 354 ? 53 : 3) + w, ARENA.width - 3 - w));
    for (let i = 0; i < 3; i++) {
      const sy = Math.round(baseY + (i === 0 ? 0 : i === 1 ? -1 : 1) * Math.max(16, h * 2));
      if (sy - h < top-.5 || sy + h > ARENA.fenceY) continue;
      if (combo && sx + w > 256 && sy + h > 115 && sy - h < 154) continue;
      if (placed.some(p => Math.abs(p.sx - sx) < p.w + w && Math.abs(p.sy - sy) < p.h + h)) continue;
      const slot = {sx, sy, w, h};
      placed.push(slot);
      return slot;
    }
  }
  return null;
}

// Segments show remaining armour, adapted hits or salvo progress, with
// a distinct crosshair around the enemy currently preparing an attack.
const THREATS = Object.freeze({
  convoy: ['#ffd169', 12], tide: ['#63ffe0', 1], relay: ['#ef9aff', 4],
  siege: ['#ff955c', 12], molten: ['#ffbe4b', 12],
});

export function drawLeaderGauge(ctx, enemy, x, y, width, time, reduced) {
  if (!enemy.frontierPriority && !(enemy.frontierStacks > 0)) return;
  const id = enemy.frontierRule || enemy.frontier;
  const style = THREATS[id];
  if (!style && !enemy.frontierPriority) return;
  const urgent = Number.isFinite(enemy.frontierDue) && enemy.frontierDue > time
    && enemy.frontierDue - time < 1.35;
  const color = urgent ? '#ff6659' : style?.[0] || '#ffb967';
  const max = id === 'convoy' && !enemy.isBoss ? 8 : style?.[1] || 1;
  const count = clamp(Math.ceil(enemy.frontierStacks || 0),0,max);
  const w = Math.max(32,Math.round(width));
  const left = Math.round(x - w/2);
  const top = Math.max(4,Math.round(y));
  ctx.save();
  if (count) {
    ctx.fillStyle = 'rgba(4,8,20,.94)';
    ctx.fillRect(left-1,top-1,w+2,5);
    for(let i=0;i<max;i++) {
      const x0 = Math.round(w*i/max);
      const x1 = Math.round(w*(i+1)/max);
      ctx.fillStyle = i<count ? color : '#41495e';
      ctx.fillRect(left+x0,top,Math.max(1,x1-x0-1),3);
    }
  }
  if (enemy.frontierPriority && typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function') {
    const offset = reduced ? 0 : Math.sin(time * (urgent ? 11 : 6)) * 1.15;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#211724';
    ctx.lineWidth = 1.4;
    for (const side of [-1,1]) {
      const tx = left + (side < 0 ? 0 : w) + side * (4+offset);
      ctx.beginPath();
      ctx.moveTo(tx,top+2);
      ctx.lineTo(tx+side*5.2,top-2.2);
      ctx.lineTo(tx+side*5.2,top+6.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}
