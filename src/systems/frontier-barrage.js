/**
 * Mid-campaign introduction to interruptible attacks. Each attack travels as
 * a normal projectile so wall skills, deflect, immunity and manual Overdrive
 * remain useful. A boss can still be beaten with a mismatched weapon.
 */
import { ARENA, clamp, emit } from '../shared.js';
import { ENEMIES } from '../data/enemies.js';

const ARMOR_DRILLS = {
  35: ['元素', 'Elemental'],
  40: ['物理', 'Physical'],
  45: ['非冰火', 'Except ice/fire'],
  50: ['冰火风或物理', 'No elec/energy'],
};
const WARNING_SECONDS = 4.5;
const EXPOSURE_SECONDS = 3;

export function launchBarrage(state, addProjectile, origin, shots, fraction, kind = 'chaos_bolt') {
  const damage = Math.max(1, Math.round(state.fence.maxHp * fraction / shots));
  for (let i = 0; i < shots; i++) {
    const side = i - (shots - 1) / 2;
    const x = clamp(origin.x + side * 4, 16, ARENA.width - 16);
    const y = clamp(origin.y, 0, ARENA.fenceY - 8);
    const tx = clamp(origin.x + side * 30, 12, ARENA.width - 12);
    const flight = 0.36 + (ARENA.fenceY - y) / 520 + 0.08 * i;
    addProjectile(state, {
      kind: 'boss_bolt', owner: 'enemy', attackerId: origin.id || 'front',
      projectileKind: kind, x, y, vx: (tx - x) / flight, vy: (ARENA.fenceY - y) / flight,
      radius: 6, damageType: 'energy', damage, life: flight + .25,
    });
  }
}

function drillBoss(state) {
  if (!state.wave?.bossSpawned || state.endless || !Object.hasOwn(ARMOR_DRILLS, state.stageNumber)) return null;
  return state.enemies.find(e => e.isBoss && e.hp > 0 && !e.dead);
}

function disarm(state, e) {
  e.counterUntil = 0;
  e.counterStart = state.time + 5;
  e.counterOpen = state.time + EXPOSURE_SECONDS;
  e.frontierPriority = false;
  emit(state, 'popup', { x: e.x, y: e.y - e.radius, tag: 'shield_break' });
}

export function updateArmorDrill(state, addProjectile) {
  const boss = drillBoss(state);
  if (!boss) return;
  if (!Number.isFinite(boss.counterStart)) boss.counterStart = state.time + 3;
  if (state.time < boss.counterStart) return;
  if (!boss.counterUntil) {
    boss.counterHits = 0;
    boss.counterUntil = state.time + WARNING_SECONDS;
    boss.counterUses = state.overdrive?.uses || 0;
    boss.frontierPriority = true;
    emit(state, 'telegraph', {
      kind: 'barrage', x: boss.x, y: boss.y, targetX: boss.x, targetY: ARENA.fenceY,
      radius: 36, duration: WARNING_SECONDS, bossId: boss.kind,
    });
  } else if (state.overdrive?.uses > boss.counterUses) {
    disarm(state, boss);
  } else if (state.time >= boss.counterUntil) {
    launchBarrage(state, addProjectile, boss, 6, .33);
    boss.counterUntil = 0;
    boss.counterStart = state.time + 4;
    boss.frontierPriority = false;
  }
}

export function armorDrillDamage(state, enemy, damage, type, skillId, isDot) {
  if (enemy.counterUntil > state.time && !isDot && skillId !== 'wall'
      && (ENEMIES[enemy.kind]?.resists?.[type] ?? 1) >= 1) {
    enemy.counterHits = (enemy.counterHits || 0) + 1;
    if (enemy.counterHits >= 3) disarm(state, enemy);
  }
  return state.time < enemy.counterOpen ? damage * 1.25 : damage;
}

export function getArmorDrillCue(state, lang) {
  const boss = drillBoss(state);
  if (!boss) return null;
  const zh = lang === 'zh';
  if (boss.counterOpen > state.time) {
    return {
      label: zh ? '蓄力中断' : 'Interrupted',
      hint: zh ? '首领受伤 +25%' : 'Boss takes +25%',
      tone: 'success', ratio: clamp((boss.counterOpen - state.time) / EXPOSURE_SECONDS, 0, 1),
    };
  }
  if (!(boss.counterUntil > state.time)) return null;
  const seconds = boss.counterUntil - state.time;
  const kind = ARMOR_DRILLS[state.stageNumber][zh ? 0 : 1];
  return {
    label: (zh ? '蓄力炮 ' : 'Barrage ') + seconds.toFixed(1) + 's',
    hint: kind + ' ' + boss.counterHits + (zh ? '/3 或超载' : '/3 or OD'),
    tone: 'danger', ratio: clamp(seconds / WARNING_SECONDS, 0, 1),
  };
}
