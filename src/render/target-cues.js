import { ARENA, clamp } from '../shared.js';
import { CAMERA_3D, projectPoint } from './camera3d.js';
import { enemyAltitude, enemySize } from './enemies.js';

function screenBody(enemy) {
  const size = enemySize(enemy);
  const footY = clamp(enemy.y + (enemy.radius || 12), CAMERA_3D.worldMinY, ARENA.fenceY);
  const foot = projectPoint(enemy.x, footY, enemyAltitude(enemy) * 1.15);
  return {
    x: foot.sx, y: foot.sy - size.height * foot.scale * 0.5,
    radius: Math.max(10, size.width * foot.scale * 0.56),
  };
}

export function tappedEnemy(enemies, x, y) {
  let best = null;
  let nearest = Infinity;
  for (const enemy of enemies || []) {
    if (enemy.dead || !(enemy.hp > 0) || enemy.burrowed || enemy.y < 0) continue;
    const body = screenBody(enemy);
    const distance = Math.hypot(x - body.x, y - body.y);
    if (distance <= Math.max(17, body.radius + 4) && distance < nearest) {
      best = enemy;
      nearest = distance;
    }
  }
  return best;
}

// This pass runs above both battle renderers. Threats retain a shape cue with motion disabled.
export function drawTargetCues(ctx, state, lang) {
  let urgent = null;
  for (const enemy of state.enemies || []) {
    if (!enemy.throwWinding || !enemy.attacking || enemy.dead || enemy.hp <= 0) continue;
    if (!urgent || enemy.attackTimer < urgent.attackTimer) urgent = enemy;
  }
  const lockId = state.gunLock?.until > state.time ? state.gunLock.targetId : null;
  if (!urgent && !lockId) return;
  ctx.save();
  for (const enemy of state.enemies) {
    if (enemy.dead || enemy.hp <= 0 || enemy.burrowed) continue;
    const locked = enemy.id === lockId;
    const winding = enemy.throwWinding && enemy.attacking;
    if (!winding && !locked) continue;
    const body = screenBody(enemy);
    ctx.strokeStyle = winding ? '#ffce66' : '#82edff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const r = body.radius + 4;
    if (winding) {
      const frac = 1 - clamp(enemy.attackTimer / (enemy.telegraphDuration || 1), 0, 1);
      ctx.arc(body.x, body.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * (0.15 + frac * 1.85));
    } else {
      ctx.rect(body.x - r, body.y - r, 2 * r, 2 * r);
    }
    ctx.stroke();
    if (enemy !== urgent && !locked) continue;
    const label = winding ? (lang === 'zh' ? '投篮蓄力 · 点按拦截' : 'WINDUP · TAP TO STOP')
      : (lang === 'zh' ? '锁定' : 'LOCKED');
    ctx.font = 'bold 10px sans-serif';
    const width = ctx.measureText(label).width + 8;
    const x = clamp(body.x, width / 2 + 2, ARENA.width - width / 2 - 2);
    const y = Math.max(16, body.y - r - 9);
    ctx.fillStyle = '#122435';
    ctx.fillRect(x - width / 2, y - 7, width, 14);
    ctx.fillStyle = winding ? '#ffdc88' : '#aff4ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y);
  }
  ctx.restore();
}
