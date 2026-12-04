/**
 * Fencefall — Sharp Cel-Shaded Vector Zombies & Bosses (All 18 Regular + mini_rusher + 11 Bosses + Legacy).
 *
 * - Bottom-center anchor (x, y) grounds each zombie's feet and contact shadow.
 * - Air units (`layer === 'air'`: crow, wasp, boss_wasp_queen) render with elevated altitude offset,
 *   animated flapping wings, subtle Air Wing badge, and a ground-projected shadow (`drawAirShadow`).
 * - Special mechanics: Riot Shield, Armored orbiting blue hit-shield pips, Bandage healing cross pulse,
 *   Frost Beast icy tortoise shell, Berserker chainsaw + red invuln aura, Burrower moving dirt mound,
 *   Splitter glowing toxic pods, and Elite golden crown + aura ring.
 * - Status overlays (`drawEnemyStatusOverlays`): translucent crystalline ice cube (freeze), crackling
 *   yellow arcs (paralyze), rising flames (burn), purple cracked crosshair (vulnerable), frosted rim
 *   (frostbite), chill ring (slow), orbiting gold stars (stun), and toxin bubbles (poison).
 */

const INK = '#12181e';
export const AIR_ALTITUDE = 24;

const SIZES = Object.freeze({
  // 18 New Regular Zombies + mini_rusher
  walker: Object.freeze({ width: 24, height: 30 }),
  hyena: Object.freeze({ width: 24, height: 22 }),
  heavy: Object.freeze({ width: 36, height: 42 }),
  twohead: Object.freeze({ width: 28, height: 34 }),
  crow: Object.freeze({ width: 26, height: 22 }),
  wasp: Object.freeze({ width: 26, height: 24 }),
  basketball: Object.freeze({ width: 26, height: 32 }),
  tennis: Object.freeze({ width: 26, height: 32 }),
  antenna: Object.freeze({ width: 26, height: 36 }),
  shield: Object.freeze({ width: 30, height: 34 }),
  armored: Object.freeze({ width: 28, height: 34 }),
  bandage: Object.freeze({ width: 26, height: 32 }),
  flame: Object.freeze({ width: 28, height: 34 }),
  lizard: Object.freeze({ width: 26, height: 26 }),
  frostbeast: Object.freeze({ width: 38, height: 34 }),
  berserker: Object.freeze({ width: 30, height: 36 }),
  splitter: Object.freeze({ width: 28, height: 28 }),
  burrower: Object.freeze({ width: 24, height: 24 }),
  mini_rusher: Object.freeze({ width: 16, height: 16 }),

  // 11 Iconic Bosses
  boss_corpse_ball: Object.freeze({ width: 58, height: 58 }),
  boss_glutton: Object.freeze({ width: 60, height: 62 }),
  boss_abyssal: Object.freeze({ width: 62, height: 64 }),
  boss_troll: Object.freeze({ width: 58, height: 62 }),
  boss_harvester: Object.freeze({ width: 62, height: 64 }),
  boss_elem_breaker: Object.freeze({ width: 60, height: 62 }),
  boss_flame_overlord: Object.freeze({ width: 64, height: 66 }),
  boss_storm_vanguard: Object.freeze({ width: 58, height: 60 }),
  boss_warden: Object.freeze({ width: 62, height: 64 }),
  boss_chaos_maker: Object.freeze({ width: 64, height: 66 }),
  boss_wasp_queen: Object.freeze({ width: 60, height: 56 }),

  // Legacy Species (backwards compatibility)
  shambler: Object.freeze({ width: 24, height: 30 }),
  runner: Object.freeze({ width: 18, height: 24 }),
  brute: Object.freeze({ width: 38, height: 44 }),
  spitter: Object.freeze({ width: 26, height: 30 }),
  swarm: Object.freeze({ width: 16, height: 18 }),
  boss: Object.freeze({ width: 56, height: 62 }),
  leaper: Object.freeze({ width: 24, height: 30 }),
  mender: Object.freeze({ width: 26, height: 32 }),
  shade: Object.freeze({ width: 22, height: 32 }),
  banner: Object.freeze({ width: 30, height: 38 }),
  warden: Object.freeze({ width: 28, height: 34 }),
  charge: Object.freeze({ width: 24, height: 30 }),
  hush: Object.freeze({ width: 24, height: 32 }),
});

const AIR_KINDS = new Set(['crow', 'wasp', 'boss_wasp_queen']);

export function isAirEnemy(enemy) {
  if (!enemy || typeof enemy !== 'object') return false;
  if (enemy.layer === 'air') return true;
  return AIR_KINDS.has(enemy.kind);
}

export function enemyAltitude(enemy) {
  if (!isAirEnemy(enemy)) return 0;
  return enemy.kind === 'boss_wasp_queen' ? 28 : AIR_ALTITUDE;
}

export function enemySize(enemy) {
  const kind = enemy && typeof enemy.kind === 'string' ? enemy.kind : 'walker';
  return SIZES[kind] || SIZES.walker;
}

function isRichCtx(ctx) {
  return Boolean(
    ctx
    && typeof ctx.beginPath === 'function'
    && typeof ctx.arc === 'function'
    && typeof ctx.ellipse === 'function'
    && typeof ctx.createLinearGradient === 'function'
  );
}

function seedFrom(enemy) {
  if (Number.isFinite(enemy?.driftPhase)) return enemy.driftPhase * 3.1;
  const id = String(enemy?.id || '0');
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return (Math.abs(h) % 628) / 100;
}

function rRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** Unified reader supporting BOTH #13 object-map `enemy.statuses` and legacy array `enemy.statuses`. */
export function getEnemyStatusValue(enemy, key) {
  const st = enemy?.statuses;
  if (!st) return 0;
  if (Array.isArray(st)) {
    for (let i = 0; i < st.length; i++) {
      const s = st[i];
      if (!s || s.type !== key) continue;
      if (Number.isFinite(s.remaining)) return s.remaining > 0 ? s.remaining : 0;
      return 1;
    }
    return 0;
  }
  const entry = st[key];
  if (typeof entry === 'number') return entry > 0 ? entry : 0;
  if (entry && typeof entry === 'object') {
    const rem = entry.remaining ?? entry.timer ?? entry.duration ?? entry.stacks ?? 0;
    return Number.isFinite(rem) && rem > 0 ? rem : 0;
  }
  return entry === true ? 1 : 0;
}

export function getEnemyStatusStacks(enemy, key) {
  const st = enemy?.statuses;
  if (!st) return 0;
  if (Array.isArray(st)) {
    for (let i = 0; i < st.length; i++) {
      if (st[i]?.type === key) return Math.max(1, Number(st[i].stacks) || 1);
    }
    return 0;
  }
  const entry = st[key];
  if (entry && typeof entry === 'object' && Number.isFinite(entry.stacks)) return entry.stacks;
  return getEnemyStatusValue(enemy, key) > 0 ? 1 : 0;
}

function drawShadow(ctx, rx, ry, lift = 0) {
  ctx.fillStyle = 'rgba(8, 12, 16, 0.44)';
  ctx.beginPath();
  ctx.ellipse(0, -1.5, Math.max(3, rx - lift * 0.2), Math.max(1.5, ry - lift * 0.1), 0, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Ground-projected elliptical shadow drawn far beneath flying enemies (`layer === 'air'`).
 * Drawn on the ground layer before flying bodies so ground skills visibly pass under them!
 */
export function drawAirShadow(ctx, enemy, x, y, options = {}) {
  if (!ctx || !enemy || !isAirEnemy(enemy)) return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const sz = enemySize(enemy);
  const rx = Math.max(8, sz.width * 0.34);
  const ry = Math.max(3.5, sz.width * 0.13);
  const time = Number.isFinite(options.time) ? options.time : 0;
  const pulse = options.reducedMotion ? 1 : (0.92 + 0.08 * Math.sin(time * 4.5 + seedFrom(enemy)));

  if (!isRichCtx(ctx)) {
    ctx.fillStyle = 'rgba(8, 12, 16, 0.45)';
    ctx.fillRect?.(Math.round(x - rx), Math.round(y - ry), Math.round(rx * 2), Math.round(ry * 2));
    return;
  }

  ctx.save();
  ctx.fillStyle = 'rgba(6, 10, 16, 0.48)';
  ctx.beginPath();
  ctx.ellipse(x, y - 1, rx * pulse, ry * pulse, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(130, 224, 255, 0.22)';
  ctx.lineWidth = 1.0;
  ctx.setLineDash?.([3, 3]);
  ctx.stroke();
  ctx.setLineDash?.([]);
  ctx.restore();
}

function drawAirWingBadge(ctx, cx, cy) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(10, 26, 40, 0.85)';
  ctx.beginPath();
  ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#7ce8ff';
  ctx.lineWidth = 1.0;
  ctx.stroke();
  // Tiny wing silhouette
  ctx.fillStyle = '#c8f8ff';
  ctx.beginPath();
  ctx.moveTo(-3.2, 1.4);
  ctx.quadraticCurveTo(-1.2, -3.2, 3.4, -2.0);
  ctx.quadraticCurveTo(1.2, 0.2, 2.2, 1.8);
  ctx.quadraticCurveTo(-0.5, 0.8, -3.2, 1.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawZombieFace(ctx, hx, hy, r, opts = {}) {
  const eyeColor = opts.eyeColor || '#fff7b8';
  const pupilColor = opts.pupilColor || '#151218';
  const bigLeft = opts.asymmetric !== false;
  const angry = opts.angry === true;
  const biting = opts.biting === true;
  const eyeSpread = r * 0.42;
  const ey = hy + r * 0.02;
  const rL = r * (bigLeft ? 0.3 : 0.25);
  const rR = r * 0.24;

  for (const [ex, er] of [[hx - eyeSpread, rL], [hx + eyeSpread, rR]]) {
    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(ex, ey, er, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.1, r * 0.14);
    ctx.stroke();

    ctx.fillStyle = pupilColor;
    ctx.beginPath();
    ctx.arc(ex, ey + er * 0.22, Math.max(0.9, er * 0.42), 0, Math.PI * 2);
    ctx.fill();
  }

  if (angry || biting) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(1.4, r * 0.2);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx - eyeSpread - rL, ey - rL * 0.9);
    ctx.lineTo(hx - 1, ey - rL * 0.25);
    ctx.moveTo(hx + eyeSpread + rR, ey - rR * 0.9);
    ctx.lineTo(hx + 1, ey - rR * 0.25);
    ctx.stroke();
  }

  const my = hy + r * 0.5;
  const mw = r * (biting ? 0.72 : 0.56);
  const mh = r * (biting ? 0.42 : 0.22);
  ctx.fillStyle = '#3c141c';
  ctx.beginPath();
  ctx.ellipse(hx, my, mw, mh, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.fillStyle = '#fff5d6';
  const teeth = biting ? 3 : 2;
  for (let i = 0; i < teeth; i++) {
    const tx = hx - mw * 0.55 + (mw * 1.1 * i) / Math.max(1, teeth - 1);
    ctx.fillRect(tx - 1.1, my - mh * 0.8, 2.2, Math.max(1.6, mh * 0.85));
  }
}

function drawHumanoidZombie(ctx, cfg) {
  const {
    stride, bob, lean, attacking,
    skinLight, skinDark, coatLight, coatDark, pantsColor,
    tieColor, headR = 7.5, torsoW = 12, torsoH = 11, armLen = 9, legH = 7.5,
    eyeColor, pupilColor, angry, hatFn, propBackFn, propFrontFn, headOffsetY = 0, skipShadow = false,
  } = cfg;

  const biteSwing = attacking ? Math.sin(stride * 2.1) * 3.5 : 0;
  const footL = Math.sin(stride) * 3.2;
  const footR = -Math.sin(stride) * 3.2;

  if (!skipShadow) drawShadow(ctx, torsoW * 0.72, 4.2);
  if (propBackFn) propBackFn();

  // Legs
  for (const [side, fy] of [[-1, footL], [1, footR]]) {
    const lx = side * (torsoW * 0.27);
    ctx.fillStyle = pantsColor;
    rRect(ctx, lx - 2.6, -legH - 1.5 + Math.min(0, fy * 0.5), 5.2, legH + 1, 2.2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#242220';
    ctx.beginPath();
    ctx.ellipse(lx + side * 0.6, -2.0 + Math.min(0, fy * 0.45), 3.3, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(lean, bob + (attacking ? Math.abs(biteSwing) * 0.45 : 0));

  const ty = -legH - torsoH + 1;
  const coatGrad = ctx.createLinearGradient(-torsoW / 2, ty, torsoW / 2, ty + torsoH);
  coatGrad.addColorStop(0, coatLight);
  coatGrad.addColorStop(1, coatDark);
  rRect(ctx, -torsoW / 2, ty, torsoW, torsoH, 4.2);
  ctx.fillStyle = coatGrad;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  if (tieColor) {
    ctx.fillStyle = '#d9d4c4';
    ctx.beginPath();
    ctx.moveTo(-2.6, ty + 1);
    ctx.lineTo(2.6, ty + 1);
    ctx.lineTo(0, ty + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tieColor;
    ctx.beginPath();
    ctx.moveTo(-1.3, ty + 2);
    ctx.lineTo(1.3, ty + 2);
    ctx.lineTo(1.7, ty + 8.5);
    ctx.lineTo(0, ty + 10.5);
    ctx.lineTo(-1.7, ty + 8.5);
    ctx.closePath();
    ctx.fill();
  }

  for (const side of [-1, 1]) {
    const ax = side * (torsoW * 0.52);
    const ay = ty + 3.2;
    const armBob = attacking ? biteSwing * side : Math.sin(stride + side * 1.1) * 2.2;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(side * 0.28 + armBob * 0.08);
    rRect(ctx, -2.2, -1, 4.4, armLen * 0.62, 2);
    ctx.fillStyle = coatLight;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = skinLight;
    ctx.beginPath();
    ctx.arc(0, armLen * 0.68, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  const hy = ty - headR * 0.78 + headOffsetY + (attacking ? Math.abs(biteSwing) * 0.35 : 0);
  const headGrad = ctx.createRadialGradient(-headR * 0.3, hy - headR * 0.35, 1.5, 0, hy, headR * 1.15);
  headGrad.addColorStop(0, skinLight);
  headGrad.addColorStop(1, skinDark);
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(0, hy, headR * 0.96, headR * 1.04, lean * 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  ctx.fillStyle = 'rgba(240, 255, 224, 0.42)';
  ctx.beginPath();
  ctx.ellipse(-headR * 0.38, hy - headR * 0.45, headR * 0.32, headR * 0.16, -0.5, 0, Math.PI * 2);
  ctx.fill();

  drawZombieFace(ctx, 0, hy, headR, { eyeColor, pupilColor, angry, biting: attacking });

  if (hatFn) hatFn(0, hy, headR);
  if (propFrontFn) propFrontFn(ty, hy, headR);

  ctx.restore();
}

// =========================================================================
// 18 ICONIC REGULAR ZOMBIES + mini_rusher
// =========================================================================

// 1. Walker (also Shambler)
function drawWalker(ctx, t, attacking) {
  const stride = t * 5.2;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.8, lean: Math.sin(stride) * 1.2, attacking,
    skinLight: '#9fd078', skinDark: '#5b8a44',
    coatLight: '#6b5748', coatDark: '#3f322a', pantsColor: '#364454', tieColor: '#d93d3d',
    headR: 7.4, torsoW: 12.5, torsoH: 10.5, armLen: 9.5, legH: 7.5,
    hatFn: (hx, hy, r) => {
      ctx.strokeStyle = '#2b2420';
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx - 2, hy - r); ctx.lineTo(hx - 4, hy - r - 3);
      ctx.moveTo(hx + 1, hy - r); ctx.lineTo(hx + 3, hy - r - 3.5);
      ctx.stroke();
    },
  });
}

// 2. Swift Hyena (feral quadruped zombie hound)
function drawHyena(ctx, t, attacking) {
  const gallop = t * 12;
  const bounce = Math.abs(Math.sin(gallop)) * -3.0;
  drawShadow(ctx, 11, 3.8, -bounce);
  ctx.save();
  ctx.translate(0, bounce);

  // Scrawny sprinting legs
  for (const [lx, ph] of [[-7, 0], [-2, 1.4], [3, 3.1], [7, 4.5]]) {
    const sy = Math.sin(gallop + ph) * 3.0;
    ctx.strokeStyle = '#5c4638';
    ctx.lineWidth = 3.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lx, -8);
    ctx.lineTo(lx + sy * 0.4, -2);
    ctx.stroke();
  }

  // Hunched spotted hyena body
  const bg = ctx.createLinearGradient(-10, -14, 10, -4);
  bg.addColorStop(0, '#c69a68');
  bg.addColorStop(0.55, '#8c6444');
  bg.addColorStop(1, '#4c3224');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, -10.5, 10.5, 6.2, 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Dark feral hyena spots & bristled dorsal mane
  ctx.fillStyle = '#3b2418';
  for (const [sx, sy] of [[-4, -12], [2, -13], [5, -9], [-1, -8.5]]) {
    ctx.beginPath(); ctx.arc(sx, sy, 1.5, 0, Math.PI * 2); ctx.fill();
  }

  // Snarling feral head leaning forward/down
  const hy = -13 + (attacking ? 2.5 : 0);
  // Pointed notched ears
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#9a6e4a';
    ctx.beginPath();
    ctx.moveTo(s * 3.5, hy - 3);
    ctx.lineTo(s * 6.8, hy - 9.5);
    ctx.lineTo(s * 1.2, hy - 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  ctx.fillStyle = '#b48658';
  ctx.beginPath();
  ctx.ellipse(0, hy + 1.5, 6.8, 5.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  drawZombieFace(ctx, 0, hy + 1.5, 5.6, { eyeColor: '#ffea54', pupilColor: '#c01818', angry: true, biting: attacking });
  ctx.restore();
}

// 3. Heavy Zombie (knockback-immune bruiser)
function drawHeavy(ctx, t, attacking) {
  const stride = t * 3.6;
  const stomp = Math.abs(Math.sin(stride)) * -2.0;
  const slam = attacking ? Math.sin(t * 7.5) * 6 : 0;
  drawShadow(ctx, 15.5, 6.0);

  for (const s of [-1, 1]) {
    const stepY = s * Math.sin(stride) * 2.5;
    ctx.fillStyle = '#343b42';
    rRect(ctx, s * 6.5 - 4.4, -12 + Math.min(0, stepY), 8.8, 10.5, 3);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.1, stomp);

  const tg = ctx.createRadialGradient(-5, -25, 3, 0, -21, 17);
  tg.addColorStop(0, '#8ca87a');
  tg.addColorStop(0.55, '#546b4c');
  tg.addColorStop(1, '#2b3a2c');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.ellipse(0, -21, 14.5, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Riveted iron shoulder brace & chain
  ctx.fillStyle = '#7b8c98';
  rRect(ctx, -14, -30, 10, 8, 3);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#9aa8b4';
  ctx.lineWidth = 2.6;
  ctx.beginPath(); ctx.moveTo(-10, -29); ctx.lineTo(10, -12); ctx.stroke();

  for (const s of [-1, 1]) {
    const fy = -17 + (s < 0 ? slam : -slam * 0.4);
    ctx.fillStyle = '#6c845e';
    ctx.beginPath();
    ctx.ellipse(s * 15.5, fy, 5.2, 6.4, s * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.stroke();
  }

  const hy = -33;
  ctx.fillStyle = '#8eb278';
  ctx.beginPath();
  ctx.arc(0, hy, 7.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  drawZombieFace(ctx, 0, hy, 7.0, { eyeColor: '#ffea78', angry: true, biting: attacking });
  ctx.restore();
}

// 4. Twin-Head Zombie (two snapping heads!)
function drawTwoHead(ctx, t, attacking) {
  const stride = t * 5.6;
  const bob = Math.abs(Math.sin(stride)) * -1.8;
  drawShadow(ctx, 12, 4.4);

  for (const [side, fy] of [[-1, Math.sin(stride) * 3], [1, -Math.sin(stride) * 3]]) {
    ctx.fillStyle = '#363244';
    rRect(ctx, side * 4.5 - 2.8, -8.5 + Math.min(0, fy * 0.5), 5.6, 8, 2.2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.0, bob);

  const tg = ctx.createLinearGradient(-9, -20, 9, -7);
  tg.addColorStop(0, '#7c4c58');
  tg.addColorStop(1, '#442430');
  rRect(ctx, -9, -20, 18, 12.5, 4.5);
  ctx.fillStyle = tg;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  // Slashing outstretched arms
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#8ec46c';
    ctx.beginPath();
    ctx.ellipse(s * 11.2, -12 + Math.sin(t * 9 + s) * 2.5, 3.2, 5.2, s * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Two distinct snarling heads side-by-side!
  for (const [side, phase] of [[-1, 0], [1, 1.8]]) {
    const hx = side * 6.2;
    const hy = -26.2 + Math.sin(t * 7 + phase) * 1.4;
    const hg = ctx.createRadialGradient(hx - 2, hy - 2, 1, hx, hy, 7);
    hg.addColorStop(0, side < 0 ? '#a8da78' : '#96c872');
    hg.addColorStop(1, '#54823c');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(hx, hy, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    drawZombieFace(ctx, hx, hy, 5.6, { eyeColor: '#fff082', angry: true, biting: attacking || Math.sin(t * 8 + phase) > 0.3 });
  }
  ctx.restore();
}

// 5. Carrion Crow (AIRBORNE — flapping wings!)
function drawCrow(ctx, t, attacking) {
  const flap = Math.sin(t * 16);
  const wingLift = flap * 8.5;
  ctx.save();
  ctx.translate(0, -10);

  // Flapping tattered crow wings
  for (const s of [-1, 1]) {
    const wg = ctx.createLinearGradient(0, -2, s * 16, wingLift);
    wg.addColorStop(0, '#443c58');
    wg.addColorStop(1, '#1c1828');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.moveTo(s * 3, -1);
    ctx.quadraticCurveTo(s * 11, -7 + wingLift * 0.6, s * 16.5, -2 + wingLift);
    ctx.lineTo(s * 13, 2.5 + wingLift * 0.7);
    ctx.lineTo(s * 9.5, 1 + wingLift * 0.4);
    ctx.lineTo(s * 4, 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }

  // Tail feathers
  ctx.fillStyle = '#2a2438';
  ctx.beginPath();
  ctx.moveTo(-4, -5); ctx.lineTo(4, -5); ctx.lineTo(0, -11.5); ctx.closePath();
  ctx.fill(); ctx.stroke();

  // Body + Head
  const bg = ctx.createRadialGradient(-2, -2, 1, 0, 0, 8.5);
  bg.addColorStop(0, '#5a4e72');
  bg.addColorStop(1, '#201a2e');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, 0, 6.2, 7.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Sharp hooked ivory beak pointing down toward wall
  ctx.fillStyle = '#e8d48c';
  ctx.beginPath();
  ctx.moveTo(-2.8, 5);
  ctx.lineTo(2.8, 5);
  ctx.lineTo(0, 11.2 + (attacking ? 2 : 0));
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing crimson zombie-crow eyes
  ctx.fillStyle = '#ff4438';
  ctx.beginPath();
  ctx.arc(-2.5, 1.5, 1.8, 0, Math.PI * 2);
  ctx.arc(2.5, 1.5, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 6. Mutant Wasp (AIRBORNE + RANGED — buzzing translucent wings + venom stinger)
function drawWasp(ctx, t, attacking) {
  const buzz = Math.sin(t * 34);
  ctx.save();
  ctx.translate(0, -11);

  // Rapidly buzzing translucent iridescent wings
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.rotate(s * (0.28 + buzz * 0.22));
    ctx.fillStyle = 'rgba(186, 246, 255, 0.52)';
    ctx.strokeStyle = '#307488';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(s * 10.5, -3.5, 7.8, 3.8, s * -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Yellow-black striped wasp abdomen & stinger
  const abGrad = ctx.createLinearGradient(0, -9, 0, 8);
  abGrad.addColorStop(0, '#ffe044');
  abGrad.addColorStop(1, '#d49014');
  ctx.fillStyle = abGrad;
  ctx.beginPath();
  ctx.ellipse(0, -2, 6.5, 8.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Black stripes
  ctx.fillStyle = '#181410';
  ctx.fillRect(-5.6, -5.5, 11.2, 2.3);
  ctx.fillRect(-5.8, -0.8, 11.6, 2.3);

  // Venom-glowing stinger tip
  ctx.fillStyle = attacking ? '#b8ff38' : '#8ce032';
  ctx.beginPath();
  ctx.moveTo(-2.5, 5.5);
  ctx.lineTo(2.5, 5.5);
  ctx.lineTo(0, 11.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Compound crimson eyes
  ctx.fillStyle = '#ff3838';
  ctx.beginPath();
  ctx.ellipse(-3.2, 2.2, 2.2, 2.6, -0.2, 0, Math.PI * 2);
  ctx.ellipse(3.2, 2.2, 2.2, 2.6, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

// 7. Basketball Zombie (Ranged — red jersey + orange basketball!)
function drawBasketball(ctx, t, attacking) {
  const stride = t * 5.4;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.8, lean: Math.sin(stride) * 1.1, attacking,
    skinLight: '#98ca74', skinDark: '#528040',
    coatLight: '#e03e36', coatDark: '#941c1c', pantsColor: '#222630',
    headR: 7.2, torsoW: 12.5, torsoH: 11, angry: true,
    hatFn: (hx, hy, r) => {
      // White/red sports sweatband
      ctx.fillStyle = '#f8f8f4';
      rRect(ctx, hx - r * 0.94, hy - r * 0.62, r * 1.88, 3.0, 1.2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    },
    propFrontFn: (ty, hy) => {
      // Jersey trim stripe
      ctx.fillStyle = '#fff5d8';
      ctx.fillRect(-2.8, ty + 3, 5.6, 4.5);
      // Vivid orange basketball held aloft when throwing!
      const bx = attacking ? 0 : 9.5;
      const by = attacking ? hy - 11.5 : ty + 4 + Math.abs(Math.sin(t * 7)) * 4;
      const bg = ctx.createRadialGradient(bx - 1.5, by - 1.5, 1, bx, by, 5.6);
      bg.addColorStop(0, '#ffa844');
      bg.addColorStop(1, '#d84c14');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx - 5, by); ctx.lineTo(bx + 5, by);
      ctx.moveTo(bx, by - 5); ctx.lineTo(bx, by + 5);
      ctx.stroke();
    },
  });
}

// 8. Tennis Zombie (Anti-Gun Ranged — white polo, green visor, tennis racket!)
function drawTennis(ctx, t, attacking) {
  const stride = t * 6.0;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.8, lean: Math.sin(stride) * 1.0, attacking,
    skinLight: '#9cd07c', skinDark: '#568644',
    coatLight: '#eef2f6', coatDark: '#b2c0cc', pantsColor: '#2c5a44',
    headR: 7.0, torsoW: 12, torsoH: 10.5, angry: true,
    hatFn: (hx, hy, r) => {
      // Emerald sports visor
      ctx.fillStyle = '#32b864';
      ctx.beginPath();
      ctx.ellipse(hx, hy - r * 0.45, r * 1.15, 3.0, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    },
    propFrontFn: (ty) => {
      // Tennis racket swinging on serve!
      const swing = attacking ? Math.sin(t * 16) * 0.7 : 0.25;
      ctx.save();
      ctx.translate(9, ty + 4);
      ctx.rotate(swing);
      ctx.strokeStyle = '#344048';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(0, 4); ctx.lineTo(0, -6); ctx.stroke();
      ctx.fillStyle = 'rgba(216, 255, 118, 0.45)';
      ctx.strokeStyle = '#24b468';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, -11, 4.8, 6.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Glowing yellow tennis ball
      ctx.fillStyle = '#e8ff44';
      ctx.beginPath();
      ctx.arc(-5, -10, 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.0;
      ctx.stroke();
      ctx.restore();
    },
  });
}

// 9. Antenna Zombie (Long-Range Electric Zapper — crackling Tesla antenna!)
function drawAntenna(ctx, t, attacking) {
  const stride = t * 4.8;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 0.8, attacking,
    skinLight: '#8cc69c', skinDark: '#44765e',
    coatLight: '#4e5d74', coatDark: '#263042', pantsColor: '#222836',
    headR: 7.2, torsoW: 12.5, torsoH: 11, eyeColor: '#78f2ff', angry: true,
    hatFn: (hx, hy, r) => {
      // Tall crackling copper/steel Tesla antenna coil!
      ctx.strokeStyle = '#a8b8c8';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(hx, hy - r);
      ctx.lineTo(hx, hy - r - 12);
      ctx.stroke();
      // Horizontal dish rings
      ctx.strokeStyle = '#ffe252';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(hx - 5, hy - r - 5); ctx.lineTo(hx + 5, hy - r - 5);
      ctx.moveTo(hx - 3.5, hy - r - 8.5); ctx.lineTo(hx + 3.5, hy - r - 8.5);
      ctx.stroke();
      // Glowing electric orb tip
      const pulse = 3.0 + (attacking ? 1.8 : 0.7) * Math.sin(t * 20);
      ctx.fillStyle = '#78f4ff';
      ctx.beginPath();
      ctx.arc(hx, hy - r - 12.5, pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffe852';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    },
  });
}

// 10. Riot Shield Zombie (Front metallic riot shield!)
function drawShieldZombie(ctx, t, attacking) {
  const stride = t * 4.2;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.3, lean: Math.sin(stride) * 0.6, attacking,
    skinLight: '#8cb678', skinDark: '#4a6e44',
    coatLight: '#36485e', coatDark: '#1c2836', pantsColor: '#1c2430',
    headR: 7.2, torsoW: 13.5, torsoH: 11.5, angry: true,
    hatFn: (hx, hy, r) => {
      // SWAT dark helmet
      ctx.fillStyle = '#2d3d4e';
      ctx.beginPath();
      ctx.arc(hx, hy - 1.5, r * 1.08, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    },
    propFrontFn: (ty) => {
      // HUGE wide front metallic Riot Shield spanning across front of zombie!
      const sx = -12.5;
      const sy = ty - 2;
      const sw = 25;
      const sh = 17.5;
      const sg = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
      sg.addColorStop(0, '#d8e6f0');
      sg.addColorStop(0.45, '#7a90a2');
      sg.addColorStop(1, '#344452');
      rRect(ctx, sx, sy, sw, sh, 3.8);
      ctx.fillStyle = sg;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Reinforced armored glass viewport slit
      rRect(ctx, sx + 5, sy + 3.2, sw - 10, 4.2, 1.4);
      ctx.fillStyle = '#182c3a';
      ctx.fill();
      ctx.fillStyle = 'rgba(138, 232, 255, 0.72)';
      ctx.fillRect(sx + 6.5, sy + 4.2, sw - 13, 2.2);

      // Steel rivets & diagonal metallic highlight
      ctx.fillStyle = '#e8f4fc';
      for (const [rx, ry] of [[sx + 3, sy + 3], [sx + sw - 3, sy + 3], [sx + 3, sy + sh - 3], [sx + sw - 3, sy + sh - 3]]) {
        ctx.beginPath(); ctx.arc(rx, ry, 1.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#f2c64b';
      ctx.fillRect(sx + 4, sy + sh - 5.2, sw - 8, 2.2);
    },
  });
}

// 11. Armored Zombie (Steel bucket-helm vanguard; orbiting blue hit-shield pips drawn in overlay)
function drawArmored(ctx, t, attacking) {
  const stride = t * 4.4;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 0.8, attacking,
    skinLight: '#8eb872', skinDark: '#4f7442',
    coatLight: '#7b8c9a', coatDark: '#3f4c58', pantsColor: '#36424c',
    headR: 8.0, torsoW: 15, torsoH: 12, armLen: 10, legH: 8,
    eyeColor: '#88e8ff', angry: true,
    hatFn: (hx, hy, r) => {
      const bg = ctx.createLinearGradient(hx - r, hy - r, hx + r, hy + r * 0.3);
      bg.addColorStop(0, '#eef6fc');
      bg.addColorStop(0.45, '#9cb0be');
      bg.addColorStop(1, '#4c5e6c');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.92, hy - r * 1.15);
      ctx.lineTo(hx + r * 0.92, hy - r * 1.15);
      ctx.lineTo(hx + r * 1.12, hy + r * 0.25);
      ctx.lineTo(hx - r * 1.12, hy + r * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.0;
      ctx.stroke();

      ctx.fillStyle = '#dce8f0';
      ctx.beginPath();
      ctx.ellipse(hx, hy - r * 1.15, r * 0.92, 2.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      rRect(ctx, hx - 5.2, hy - 2.2, 10.4, 3.4, 1.4);
      ctx.fillStyle = '#121a20';
      ctx.fill();
      ctx.fillStyle = attacking ? '#ffe878' : '#7ae8ff';
      ctx.fillRect(hx - 3.6, hy - 1.1, 2.6, 1.4);
      ctx.fillRect(hx + 1.0, hy - 1.1, 2.6, 1.4);
    },
    propFrontFn: (ty) => {
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#b4c6d4';
        ctx.beginPath();
        ctx.ellipse(s * 8.6, ty + 3, 4.2, 4.8, s * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.7;
        ctx.stroke();
      }
    },
  });
}

// 12. Bandage Medic (Mummy wraps + pulsing green healing cross aura!)
function drawBandage(ctx, t, attacking) {
  const stride = t * 4.6;
  const pulse = 0.55 + 0.45 * Math.sin(t * 5.2);

  // Pulsing emerald healing aura ring on ground
  ctx.save();
  ctx.strokeStyle = `rgba(88, 240, 146, ${(0.45 * pulse).toFixed(3)})`;
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.ellipse(0, -2, 14 + pulse * 4, 5.5 + pulse * 1.5, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.4, lean: Math.sin(stride) * 0.8, attacking,
    skinLight: '#d8e4c8', skinDark: '#96a88c',
    coatLight: '#ebe8dc', coatDark: '#b2ad9e', pantsColor: '#8c887c',
    headR: 7.2, torsoW: 12.5, torsoH: 11.5, eyeColor: '#76ffaa',
    hatFn: (hx, hy, r) => {
      // Gauze wrap stripes across head
      ctx.strokeStyle = '#7a786c';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.85, hy - 3.5); ctx.lineTo(hx + r * 0.85, hy - 1.5);
      ctx.moveTo(hx - r * 0.75, hy - 6.0); ctx.lineTo(hx + r * 0.75, hy - 4.5);
      ctx.stroke();
      // Fluttering loose bandage tail
      const wave = Math.sin(t * 8) * 3;
      ctx.strokeStyle = '#f2efe4';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(hx + r * 0.8, hy - 2);
      ctx.quadraticCurveTo(hx + r + 5, hy - 1 + wave, hx + r + 8, hy + 4 + wave);
      ctx.stroke();
    },
    propFrontFn: (ty, hy) => {
      // Bright emerald healing cross on chest + floating pulsing cross above!
      ctx.fillStyle = '#2ee07a';
      ctx.fillRect(-1.5, ty + 2, 3, 7);
      ctx.fillRect(-3.5, ty + 4, 7, 3);

      const fy = hy - 13 - pulse * 2.5;
      ctx.save();
      ctx.globalAlpha = 0.65 + 0.35 * pulse;
      ctx.fillStyle = '#62ff9e';
      ctx.strokeStyle = '#0e4c28';
      ctx.lineWidth = 1.0;
      ctx.fillRect(-1.5, fy - 4, 3, 8);
      ctx.fillRect(-4, fy - 1.5, 8, 3);
      ctx.restore();
    },
  });
}

// 13. Flame Zombie (Charred volcanic body + blazing fire crown!)
function drawFlameZombie(ctx, t, attacking) {
  const stride = t * 5.6;
  const flick = Math.sin(t * 18) * 1.8;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.7, lean: Math.sin(stride) * 1.1, attacking,
    skinLight: '#ff9648', skinDark: '#8c2814',
    coatLight: '#4e2620', coatDark: '#24100e', pantsColor: '#1e1414',
    headR: 7.4, torsoW: 13, torsoH: 11, eyeColor: '#fff682', pupilColor: '#ff2800', angry: true,
    hatFn: (hx, hy, r) => {
      // Roaring blazing fire mane crown
      ctx.fillStyle = '#ff5416';
      ctx.beginPath();
      ctx.moveTo(hx - r * 0.9, hy - r * 0.3);
      ctx.quadraticCurveTo(hx - 6, hy - r - 7, hx - 3 + flick * 0.4, hy - r - 9);
      ctx.quadraticCurveTo(hx, hy - r - 3, hx + flick * 0.6, hy - r - 12);
      ctx.quadraticCurveTo(hx + 3, hy - r - 4, hx + 5 - flick * 0.4, hy - r - 8);
      ctx.quadraticCurveTo(hx + r, hy - r * 0.5, hx + r * 0.9, hy - r * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffe868';
      ctx.beginPath();
      ctx.moveTo(hx - 4, hy - r * 0.5);
      ctx.lineTo(hx + flick * 0.4, hy - r - 7);
      ctx.lineTo(hx + 4, hy - r * 0.5);
      ctx.closePath();
      ctx.fill();
    },
    propFrontFn: (ty) => {
      // Molten glowing chest crack
      ctx.fillStyle = '#ff8828';
      ctx.beginPath();
      ctx.ellipse(0, ty + 5.5, 3.2, 4.2, 0, 0, Math.PI * 2);
      ctx.fill();
    },
  });
}

// 14. Thunder Lizard (Rapid multi-hit electric reptile!)
function drawLizard(ctx, t, attacking) {
  const dash = t * 11;
  const bob = Math.abs(Math.sin(dash)) * -2.2;
  drawShadow(ctx, 11.5, 4.0);
  ctx.save();
  ctx.translate(0, bob);

  // Whipping crackling tail behind
  const tailSway = Math.sin(t * 14) * 4;
  ctx.strokeStyle = '#246c8c';
  ctx.lineWidth = 3.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.quadraticCurveTo(tailSway, -21, -tailSway * 0.8, -25);
  ctx.stroke();

  // Electric dorsal crest spikes
  ctx.fillStyle = '#ffe852';
  for (const sy of [-18, -14, -10]) {
    ctx.beginPath();
    ctx.moveTo(-2, sy); ctx.lineTo(2, sy); ctx.lineTo(0, sy - 4.5); ctx.closePath();
    ctx.fill();
  }

  // Agile hunched reptile body
  const bg = ctx.createRadialGradient(-2, -12, 2, 0, -11, 11);
  bg.addColorStop(0, '#58c8e8');
  bg.addColorStop(1, '#1d4c72');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, -11, 8.8, 7.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Rapid slashing claws
  for (const s of [-1, 1]) {
    const slash = attacking ? Math.sin(t * 24 + s * 2) * 3.5 : 0;
    ctx.fillStyle = '#8ef4ff';
    ctx.beginPath();
    ctx.ellipse(s * 9.5, -7 + slash, 3.2, 4.5, s * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Snouted reptilian head
  ctx.fillStyle = '#48b6da';
  ctx.beginPath();
  ctx.ellipse(0, -13.5, 6.8, 6.0, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  drawZombieFace(ctx, 0, -13.5, 5.8, { eyeColor: '#ffe848', pupilColor: '#102030', angry: true, biting: attacking });

  // Crackling static spark around snout
  if (Math.floor(t * 14) % 2 === 0) {
    ctx.strokeStyle = '#fff078';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-8, -15); ctx.lineTo(-5, -18); ctx.lineTo(-2, -16);
    ctx.stroke();
  }
  ctx.restore();
}

// 15. Frost Beast (Iconic icy armored tortoise — blocks pierce, +200% Fire!)
function drawFrostBeast(ctx, t, attacking) {
  const stride = t * 3.0;
  const stomp = Math.abs(Math.sin(stride)) * -1.4;
  drawShadow(ctx, 18.5, 7.2);

  // Heavy stubby frosted tortoise legs
  for (const s of [-1, 1]) {
    const sy = s * Math.sin(stride) * 2;
    ctx.fillStyle = '#386c8e';
    rRect(ctx, s * 11 - 4.2, -9 + Math.min(0, sy), 8.4, 8, 3);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.stroke();
  }

  ctx.save();
  ctx.translate(0, stomp);

  // Massive faceted crystalline ice tortoise shell dome!
  const sg = ctx.createRadialGradient(-5, -22, 3, 0, -17, 19);
  sg.addColorStop(0, '#e8fcff');
  sg.addColorStop(0.45, '#72d4f4');
  sg.addColorStop(0.85, '#2c78a8');
  sg.addColorStop(1, '#163e60');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.ellipse(0, -17.5, 17.5, 13.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Hexagonal ice plate facets & jutting glacier spikes
  ctx.strokeStyle = 'rgba(232, 252, 255, 0.72)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-7, -23); ctx.lineTo(0, -27); ctx.lineTo(7, -23);
  ctx.lineTo(7, -14); ctx.lineTo(0, -10); ctx.lineTo(-7, -14);
  ctx.closePath();
  ctx.stroke();

  // Jutting glacier ice spikes on rim
  ctx.fillStyle = '#c8f8ff';
  ctx.strokeStyle = '#184e70';
  ctx.lineWidth = 1.3;
  for (const [sx, sy, ang] of [[-12, -24, -0.6], [0, -30, 0], [12, -24, 0.6]]) {
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(-3.2, 3); ctx.lineTo(0, -6.5); ctx.lineTo(3.2, 3); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // Heavy frosty beast head protruding below shell rim
  const hy = -6.5 + (attacking ? 2.5 : 0);
  ctx.fillStyle = '#5ca8cc';
  ctx.beginPath();
  ctx.ellipse(0, hy, 8.2, 6.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();
  drawZombieFace(ctx, 0, hy, 6.2, { eyeColor: '#c6fbff', pupilColor: '#0e2840', angry: true, biting: attacking });
  ctx.restore();
}

// 16. Chainsaw Berserker (Spinning chainsaw + glowing crimson invuln rage aura!)
function drawBerserker(ctx, t, attacking, enemy) {
  const raging = Boolean(enemy?.enraged || (enemy?.invulnTimer > 0));
  const stride = t * (raging ? 11 : 6.2);

  // Fierce crimson invulnerability aura & speed streaks when enraged!
  if (raging) {
    const pulse = 0.7 + 0.3 * Math.sin(t * 18);
    ctx.save();
    const aura = ctx.createRadialGradient(0, -18, 4, 0, -18, 22);
    aura.addColorStop(0, `rgba(255, 62, 42, ${(0.45 * pulse).toFixed(3)})`);
    aura.addColorStop(0.7, `rgba(255, 32, 24, ${(0.25 * pulse).toFixed(3)})`);
    aura.addColorStop(1, 'rgba(255, 24, 18, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -18, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = `rgba(255, 118, 72, ${(0.9 * pulse).toFixed(3)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, -18, 17, 20, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Upward crimson speed lines
    ctx.strokeStyle = 'rgba(255, 198, 92, 0.75)';
    ctx.lineWidth = 1.5;
    for (const lx of [-13, 0, 13]) {
      ctx.beginPath();
      ctx.moveTo(lx, -34); ctx.lineTo(lx, -44);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -2.2, lean: Math.sin(stride) * 1.5,
    attacking: attacking || raging,
    skinLight: raging ? '#e87862' : '#a8c878', skinDark: raging ? '#8e2824' : '#5c7c40',
    coatLight: '#c8342e', coatDark: '#6e1616', pantsColor: '#282c36',
    headR: 7.4, torsoW: 14, torsoH: 12,
    eyeColor: raging ? '#ffffff' : '#ffea58', pupilColor: '#d81010', angry: true,
    hatFn: (hx, hy, r) => {
      // Hockey/welder scarred mask band
      ctx.fillStyle = '#e8dfd0';
      ctx.beginPath();
      ctx.arc(hx, hy - 1, r * 0.85, Math.PI * 1.1, Math.PI * 1.9);
      ctx.fill();
    },
    propFrontFn: (ty) => {
      // Spinning toothed Chainsaw held forward!
      const vib = Math.sin(t * 42) * 1.1;
      ctx.save();
      ctx.translate(7.5 + vib * 0.5, ty + 5 + vib);
      // Red motor housing
      rRect(ctx, -4, -4, 9, 7, 2);
      ctx.fillStyle = '#e63c28';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // Long metallic saw bar pointing down-forward
      rRect(ctx, -1.5, 2, 5.2, 13, 2.2);
      ctx.fillStyle = '#cfdce6';
      ctx.fill();
      ctx.stroke();
      // Animated chain teeth
      const shift = (t * 28) % 3;
      ctx.fillStyle = raging ? '#ffe654' : '#303840';
      for (let cy = 3 + shift; cy < 13.5; cy += 3) {
        ctx.fillRect(-2.6, cy, 1.4, 1.6);
        ctx.fillRect(3.4, cy, 1.4, 1.6);
      }
      ctx.restore();
    },
  });
}

// 17. Parasite Splitter (Bulbous body covered in glowing pulsing toxic pods!)
function drawSplitter(ctx, t, attacking) {
  const wobble = Math.sin(t * 5.8) * 1.4;
  const pulse = 1 + Math.sin(t * 7.2) * 0.06;
  drawShadow(ctx, 12.5, 4.8);
  ctx.save();
  ctx.translate(wobble, -Math.abs(Math.sin(t * 5.8)) * 1.5);
  ctx.scale(pulse, 2 - pulse);

  const g = ctx.createRadialGradient(-4, -15, 2, 0, -13, 14);
  g.addColorStop(0, '#c88ce0');
  g.addColorStop(0.55, '#7e4898');
  g.addColorStop(1, '#3e1e52');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, -13, 12.8, 11.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.0;
  ctx.stroke();

  // Glowing pulsing toxic spore pods ready to hatch 3 mini_rushers!
  const podGlow = 0.78 + 0.22 * Math.sin(t * 10);
  for (const [px, py, pr] of [[-9.5, -18, 3.8], [9.5, -18, 3.8], [0, -23.5, 4.2]]) {
    ctx.fillStyle = '#8ef03c';
    ctx.beginPath();
    ctx.arc(px, py, pr * podGlow, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#204810';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#f2ffba';
    ctx.beginPath();
    ctx.arc(px - 1, py - 1, pr * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = attacking ? '#ffe872' : '#b2ff58';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(0, -22); ctx.lineTo(-2.5, -16); ctx.lineTo(2.4, -10.5); ctx.lineTo(-1.0, -3.5);
  ctx.stroke();

  drawZombieFace(ctx, -5.2, -12.5, 3.9, { eyeColor: '#e4ff78', asymmetric: false, biting: attacking });
  drawZombieFace(ctx, 5.2, -12.5, 3.9, { eyeColor: '#e4ff78', asymmetric: false, biting: attacking });
  ctx.restore();
}

// 18. Tunnel Burrower (Animated dirt mound while burrowed, digging mole-zombie when surfaced!)
function drawBurrower(ctx, t, attacking, enemy) {
  const burrowed = enemy?.burrowed === true;
  if (burrowed) {
    // Subterranean moving dirt mound + kicked-up soil pebbles + tremor rings!
    const rumble = Math.sin(t * 22) * 1.4;
    ctx.save();
    ctx.translate(rumble, 0);
    // Tremor ring
    ctx.strokeStyle = 'rgba(186, 142, 92, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, -3, 13 + (t * 14) % 5, 5.5 + (t * 5) % 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Cracked dirt mound dome
    const dg = ctx.createLinearGradient(0, -13, 0, 0);
    dg.addColorStop(0, '#9a724a');
    dg.addColorStop(0.55, '#66482e');
    dg.addColorStop(1, '#362418');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(-12.5, -1);
    ctx.quadraticCurveTo(-8, -13, 0, -14 + Math.sin(t * 16) * 1.2);
    ctx.quadraticCurveTo(8, -13, 12.5, -1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // Kicked-up soil pebbles
    ctx.fillStyle = '#c49868';
    for (let k = 0; k < 3; k++) {
      const cyc = (t * 3.8 + k * 0.33) % 1;
      const px = (k - 1) * 7 + Math.sin(t * 8 + k) * 2;
      const py = -8 - Math.sin(cyc * Math.PI) * 9;
      ctx.beginPath();
      ctx.arc(px, py, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Surfaced Burrower: armored mole-zombie with giant iron digging claws!
  const stride = t * 7.8;
  drawShadow(ctx, 11.5, 4.4);
  ctx.save();
  ctx.translate(Math.sin(stride) * 1.0, Math.abs(Math.sin(stride)) * -1.6);

  // Dirt ring collar at base
  ctx.fillStyle = '#6c4e32';
  ctx.beginPath();
  ctx.ellipse(0, -2.5, 11, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();

  const bg = ctx.createRadialGradient(-2, -13, 2, 0, -12, 11);
  bg.addColorStop(0, '#a6845c');
  bg.addColorStop(1, '#543c28');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, -12.5, 9.5, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.9;
  ctx.stroke();

  // Giant curved steel digging claws!
  for (const s of [-1, 1]) {
    const dig = attacking ? Math.sin(t * 16) * 3 : 0;
    ctx.fillStyle = '#d4e2ec';
    ctx.beginPath();
    ctx.moveTo(s * 8, -14 + dig);
    ctx.lineTo(s * 14, -9 + dig);
    ctx.lineTo(s * 11, -3 + dig);
    ctx.lineTo(s * 7, -8 + dig);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Goggles + snarling snout
  drawZombieFace(ctx, 0, -15, 6.4, { eyeColor: '#ffdc62', angry: true, biting: attacking });
  ctx.restore();
}

// 19. Mini Rusher (Parasite spawn / swarm imp)
function drawMiniRusher(ctx, t, attacking) {
  const hop = Math.abs(Math.sin(t * 11.5)) * 3.2;
  drawShadow(ctx, 6.0, 2.6, hop);
  ctx.save();
  ctx.translate(0, -hop);
  const g = ctx.createRadialGradient(-2, -8, 1, 0, -7.5, 7.5);
  g.addColorStop(0, '#c2f068');
  g.addColorStop(1, '#548e2a');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, -8, 6.2, 5.8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#88c448';
    ctx.beginPath();
    ctx.moveTo(s * 5, -9.5); ctx.lineTo(s * 8.2, -12.2); ctx.lineTo(s * 5.5, -6.2); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  drawZombieFace(ctx, 0, -8.5, 5.0, { eyeColor: '#fff682', angry: true, biting: attacking });
  ctx.restore();
}

// =========================================================================
// 11 ICONIC BOSS DESIGNS (UNIQUE SILHOUETTE, PALETTE & ATTACK TELEGRAPH)
// =========================================================================

function drawBossAuraBase(ctx, t, color, enraged, radius = 27) {
  drawShadow(ctx, radius - 2, radius * 0.36);
  ctx.save();
  const pulse = 0.28 + 0.16 * Math.sin(t * (enraged ? 10 : 4.5));
  ctx.strokeStyle = color;
  ctx.globalAlpha = Math.min(1, pulse + (enraged ? 0.24 : 0.08));
  ctx.lineWidth = enraged ? 3.6 : 2.4;
  ctx.beginPath();
  ctx.ellipse(0, -2, radius, radius * 0.38, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Boss 1: Corpse Ball Overlord (Rolling stitched mountain of corpses & rebar!)
function drawBossCorpseBall(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  const roll = t * (enraged ? 4.4 : 2.6);
  drawBossAuraBase(ctx, t, enraged ? '#ff4a28' : '#d8684c', enraged, 27);

  ctx.save();
  ctx.translate(0, -28 + Math.abs(Math.sin(roll * 2)) * -2.8 + (attacking ? Math.sin(t * 10) * 4 : 0));

  // Rotating colossal corpse-mass sphere
  ctx.save();
  ctx.rotate(roll);
  const bg = ctx.createRadialGradient(-7, -7, 4, 0, 0, 27);
  bg.addColorStop(0, enraged ? '#c45848' : '#96a874');
  bg.addColorStop(0.55, enraged ? '#722624' : '#586844');
  bg.addColorStop(1, '#242a1e');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(0, 0, 25.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Amalgamated protruding zombie skulls & rusted rebar spikes around rim
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    const sx = Math.cos(a) * 19;
    const sy = Math.sin(a) * 19;
    ctx.fillStyle = i % 2 === 0 ? '#a4c478' : '#d4ccb8';
    ctx.beginPath();
    ctx.arc(sx, sy, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Rebar spike
    ctx.strokeStyle = '#6c7880';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a + 0.5) * 20, Math.sin(a + 0.5) * 20);
    ctx.lineTo(Math.cos(a + 0.5) * 29, Math.sin(a + 0.5) * 29);
    ctx.stroke();
  }
  ctx.restore();

  // Central monstrous glowing face embedded in rolling ball
  drawZombieFace(ctx, 0, 1, 11.5, { eyeColor: enraged ? '#ffea48' : '#ffe878', pupilColor: '#980c0c', angry: true, biting: true });
  ctx.restore();
}

// Boss 2: The Glutton (Towering bloated purple-ochre titan with gaping belly-maw!)
function drawBossGlutton(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  const stride = t * 3.0;
  const stomp = Math.abs(Math.sin(stride)) * -2.6;
  drawBossAuraBase(ctx, t, '#a864d8', enraged, 28);

  for (const s of [-1, 1]) {
    ctx.fillStyle = '#48344c';
    rRect(ctx, s * 11 - 6.5, -14 + Math.min(0, s * Math.sin(stride) * 3), 13, 12, 4);
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.3; ctx.stroke();
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.4, stomp);

  // Massive bloated torso
  const bg = ctx.createRadialGradient(-6, -32, 4, 0, -28, 28);
  bg.addColorStop(0, '#c89e78');
  bg.addColorStop(0.55, '#865a6e');
  bg.addColorStop(1, '#3e2038');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, -28, 24.5, 20.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Giant gaping toothed BELLY MAW!
  const mawOpen = 7.5 + (attacking ? Math.abs(Math.sin(t * 10)) * 5 : Math.sin(t * 4) * 1.5);
  ctx.fillStyle = '#380c18';
  ctx.beginPath();
  ctx.ellipse(0, -23, 14.5, mawOpen, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.0;
  ctx.stroke();
  ctx.fillStyle = '#fff2c8';
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 3.6 - 1.6, -23 - mawOpen + 1);
    ctx.lineTo(i * 3.6 + 1.6, -23 - mawOpen + 1);
    ctx.lineTo(i * 3.6, -23 - mawOpen + 5.5);
    ctx.closePath();
    ctx.fill();
  }

  // Cleaver arms
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#9a7074';
    ctx.beginPath();
    ctx.ellipse(s * 24, -26 + (attacking ? Math.sin(t * 9) * 6 : 0), 6.8, 9.2, s * 0.2, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }

  // Small furious glutton head
  ctx.fillStyle = '#b48a72';
  ctx.beginPath(); ctx.arc(0, -48, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  drawZombieFace(ctx, 0, -47.5, 8.8, { eyeColor: '#d4ff68', angry: true, biting: attacking });
  ctx.restore();
}

// Boss 3: Abyssal Leviathan (Kraken sea titan — bioluminescent teal + 4 waving tentacles!)
function drawBossAbyssal(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  drawBossAuraBase(ctx, t, '#32d8f0', enraged, 29);

  ctx.save();
  ctx.translate(0, Math.sin(t * 3.6) * 2.2);

  // 4 undulating abyssal tentacles
  for (const [side, idx] of [[-1, 0], [-1, 1], [1, 2], [1, 3]]) {
    const wave = Math.sin(t * 5.2 + idx * 1.4) * 6;
    const baseY = -20 - (idx % 2) * 12;
    ctx.strokeStyle = '#185468';
    ctx.lineWidth = 6.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(side * 12, baseY);
    ctx.quadraticCurveTo(side * 24, baseY + wave, side * 28, baseY + 14 - wave * 0.5);
    ctx.stroke();
    ctx.strokeStyle = '#48c8d8';
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  // Kraken mantle body
  const bg = ctx.createRadialGradient(-5, -36, 4, 0, -30, 26);
  bg.addColorStop(0, '#58dce0');
  bg.addColorStop(0.55, '#1d7690');
  bg.addColorStop(1, '#0b2c44');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(0, -60);
  ctx.bezierCurveTo(22, -52, 24, -22, 16, -8);
  ctx.quadraticCurveTo(0, -3, -16, -8);
  ctx.bezierCurveTo(-24, -22, -22, -52, 0, -60);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Bioluminescent coral crest & 3 ranged charge orbs telegraph!
  ctx.fillStyle = '#92fff4';
  for (const [ox, oy] of [[-9, -44], [0, -49], [9, -44]]) {
    ctx.beginPath(); ctx.arc(ox, oy, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  if (attacking) {
    for (const sx of [-12, 0, 12]) {
      ctx.fillStyle = '#7effea';
      ctx.beginPath(); ctx.arc(sx, -12, 4.2 + Math.sin(t * 14) * 1.1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0e5868'; ctx.lineWidth = 1.4; ctx.stroke();
    }
  }

  drawZombieFace(ctx, 0, -29, 11.5, { eyeColor: '#ffe458', pupilColor: '#062030', angry: true, biting: attacking });
  ctx.restore();
}

// Boss 4: Regenerating Troll (Mossy-emerald giant + bone tusks + pulsing regen spores!)
function drawBossTroll(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  const stride = t * 3.4;
  drawBossAuraBase(ctx, t, '#4ef07c', enraged, 28);

  for (const s of [-1, 1]) {
    ctx.fillStyle = '#24482e';
    rRect(ctx, s * 10 - 5.8, -15 + Math.min(0, s * Math.sin(stride) * 3.2), 11.6, 13.5, 4);
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.3; ctx.stroke();
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.4, Math.abs(Math.sin(stride)) * -2.6);

  const bg = ctx.createRadialGradient(-6, -34, 4, 0, -28, 25);
  bg.addColorStop(0, '#6ce078');
  bg.addColorStop(0.55, '#2e8c48');
  bg.addColorStop(1, '#143c22');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.ellipse(0, -29, 21, 17.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Pulsing emerald regeneration veins & floating heal motes
  const glow = 0.6 + 0.4 * Math.sin(t * 7);
  ctx.strokeStyle = `rgba(146, 255, 168, ${glow.toFixed(3)})`;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-12, -36); ctx.lineTo(-4, -26); ctx.lineTo(5, -34); ctx.lineTo(13, -24);
  ctx.stroke();

  // Massive spiked bone club in right arm
  ctx.save();
  ctx.translate(22, -24);
  ctx.rotate(attacking ? Math.sin(t * 11) * 0.65 : 0.25);
  rRect(ctx, -4.5, -4, 9, 26, 4);
  ctx.fillStyle = '#704e32';
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.0; ctx.stroke();
  ctx.fillStyle = '#eef4ec';
  ctx.beginPath(); ctx.moveTo(-4, 16); ctx.lineTo(-9, 18); ctx.lineTo(-4, 20); ctx.fill();
  ctx.beginPath(); ctx.moveTo(4, 12); ctx.lineTo(9, 14); ctx.lineTo(4, 16); ctx.fill();
  ctx.restore();

  // Troll head + upturned ivory tusks
  ctx.fillStyle = '#58c468';
  ctx.beginPath(); ctx.ellipse(0, -47, 11.5, 10, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  drawZombieFace(ctx, 0, -47, 9.8, { eyeColor: '#fff682', angry: true, biting: attacking });
  ctx.fillStyle = '#fff5dc';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 6, -40); ctx.lineTo(s * 9.5, -47); ctx.lineTo(s * 3.5, -41.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// Boss 5: Harvester Drill (100% PHYSICAL IMMUNE — yellow-steel mech juggernaut + spinning drill!)
function drawBossHarvester(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  drawBossAuraBase(ctx, t, '#f6c442', enraged, 29);

  ctx.save();
  ctx.translate(0, Math.sin(t * 14) * 0.8);

  // Heavy industrial caterpillar tracks
  for (const s of [-1, 1]) {
    rRect(ctx, s * 22 - 5, -36, 10, 32, 3);
    ctx.fillStyle = '#20262c';
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.fillStyle = '#687886';
    const shift = (t * 36) % 6;
    for (let ty = -34 + shift; ty < -6; ty += 6) ctx.fillRect(s * 22 - 3.5, ty, 7, 2.2);
  }

  // Industrial yellow-steel armored chassis
  const bg = ctx.createLinearGradient(-18, -56, 18, -14);
  bg.addColorStop(0, '#ffe066');
  bg.addColorStop(0.5, '#d49022');
  bg.addColorStop(1, '#5c3c12');
  rRect(ctx, -19, -52, 38, 34, 7);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Twin rear exhaust smokestacks
  for (const s of [-1, 1]) {
    rRect(ctx, s * 14 - 3, -63, 6, 13, 2);
    ctx.fillStyle = '#566470';
    ctx.fill(); ctx.stroke();
  }

  // Glowing crimson mech visor slit
  rRect(ctx, -11, -44, 22, 7, 3);
  ctx.fillStyle = '#141a20'; ctx.fill();
  ctx.fillStyle = '#ff4830';
  ctx.fillRect(-8, -42, 16, 3);

  // MASSIVE SPINNING CONICAL FRONT DRILL pointing downward toward wall!
  const drillY = -18 + (attacking ? Math.sin(t * 24) * 3 : 0);
  const dg = ctx.createLinearGradient(-16, drillY, 16, drillY + 24);
  dg.addColorStop(0, '#eef6fc');
  dg.addColorStop(0.5, '#96aab8');
  dg.addColorStop(1, '#445460');
  ctx.fillStyle = dg;
  ctx.beginPath();
  ctx.moveTo(-16, drillY);
  ctx.lineTo(16, drillY);
  ctx.lineTo(0, drillY + 25);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.3;
  ctx.stroke();

  // Animated spiral flutes on drill bit
  const fluteShift = (t * 28) % 6;
  ctx.strokeStyle = '#2c3842';
  ctx.lineWidth = 1.8;
  for (let fy = 3 + fluteShift; fy < 21; fy += 6) {
    const hw = 15 * (1 - fy / 25);
    ctx.beginPath();
    ctx.moveTo(-hw, drillY + fy);
    ctx.lineTo(hw, drillY + fy - 2.5);
    ctx.stroke();
  }
  ctx.restore();
}

// Boss 6: Element Breaker (100% ELEMENTAL IMMUNE — obsidian chrome sentinel + prismatic null rings!)
function drawBossElemBreaker(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  drawBossAuraBase(ctx, t, '#e0e8ff', enraged, 28);

  ctx.save();
  ctx.translate(0, Math.sin(t * 4.2) * 2.5);

  // Orbiting prismatic anti-element nullifier rings!
  ctx.save();
  ctx.translate(0, -32);
  ctx.rotate(t * 1.8);
  ctx.strokeStyle = 'rgba(220, 232, 255, 0.78)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 29, 10, 0.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.rotate(-t * 3.2);
  ctx.strokeStyle = 'rgba(182, 146, 255, 0.78)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 27, 9, -0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Sleek obsidian-chrome angular armor body
  const bg = ctx.createLinearGradient(-18, -54, 18, -8);
  bg.addColorStop(0, '#dfe8f4');
  bg.addColorStop(0.4, '#444c62');
  bg.addColorStop(1, '#141622');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(0, -58);
  ctx.lineTo(18, -42);
  ctx.lineTo(14, -10);
  ctx.lineTo(0, -4);
  ctx.lineTo(-14, -10);
  ctx.lineTo(-18, -42);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Fractured iridescent null-prism core in chest
  const coreCols = ['#ff6440', '#6ceeff', '#ffe44c', '#63e2a0', '#d26bff'];
  const coreCol = coreCols[Math.floor(t * 5) % coreCols.length];
  ctx.fillStyle = coreCol;
  ctx.beginPath();
  ctx.moveTo(0, -38); ctx.lineTo(8, -28); ctx.lineTo(0, -18); ctx.lineTo(-8, -28); ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Sharp chrome mask eyes
  ctx.fillStyle = attacking ? '#ffffff' : '#c8f0ff';
  ctx.beginPath();
  ctx.moveTo(-9, -46); ctx.lineTo(-2, -43); ctx.lineTo(-7, -41); ctx.closePath();
  ctx.moveTo(9, -46); ctx.lineTo(2, -43); ctx.lineTo(7, -41); ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Boss 7: Flame Overlord ("火爹" — 100% FIRE & ICE IMMUNE magma warlord!)
function drawBossFlameOverlord(ctx, t, attacking, enemy) {
  const enraged = true; // Always radiates blazing intensity!
  const stride = t * 3.8;
  const stomp = Math.abs(Math.sin(stride)) * -3.0;
  const slam = attacking ? Math.sin(t * 9) * 8 : 0;
  drawBossAuraBase(ctx, t, '#ff4818', enraged, 31);

  // Roaring back fire mantle halo
  ctx.save();
  const halo = ctx.createRadialGradient(0, -36, 8, 0, -36, 36);
  halo.addColorStop(0, 'rgba(255, 224, 96, 0.55)');
  halo.addColorStop(0.5, 'rgba(255, 86, 20, 0.35)');
  halo.addColorStop(1, 'rgba(255, 40, 10, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, -36, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Obsidian magma-cracked legs
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#2e1214';
    rRect(ctx, s * 10.5 - 6, -16 + Math.min(0, s * Math.sin(stride) * 3.5), 12, 14, 4);
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#ff7220';
    ctx.fillRect(s * 10.5 - 3, -12, 6, 3);
  }

  ctx.save();
  ctx.translate(Math.sin(stride) * 1.4, stomp);

  // Colossal volcanic obsidian torso
  const bg = ctx.createRadialGradient(-5, -36, 4, 0, -30, 28);
  bg.addColorStop(0, '#ff8028');
  bg.addColorStop(0.45, '#8c1c18');
  bg.addColorStop(1, '#260a0e');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-22, -42); ctx.quadraticCurveTo(0, -49, 22, -42);
  ctx.lineTo(18, -14); ctx.quadraticCurveTo(0, -9, -18, -14);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Incandescent furnace chest core
  const cg = ctx.createRadialGradient(0, -28, 1, 0, -28, 10);
  cg.addColorStop(0, '#ffffff');
  cg.addColorStop(0.5, '#ffe84c');
  cg.addColorStop(1, '#ff3410');
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.ellipse(0, -28, 8.5, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Blazing magma gauntlet fists
  for (const s of [-1, 1]) {
    const fy = -24 + (s < 0 ? slam : -slam * 0.5);
    ctx.fillStyle = '#ff5a18';
    ctx.beginPath();
    ctx.ellipse(s * 24, fy, 8, 10, s * 0.2, 0, Math.PI * 2);
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.fillStyle = '#fff082';
    ctx.beginPath(); ctx.arc(s * 24, fy + 2, 3.6, 0, Math.PI * 2); ctx.fill();
  }

  // Twin sweeping flaming horns + horned crown head
  const hy = -48;
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#ff6818';
    ctx.beginPath();
    ctx.moveTo(s * 9, hy - 3);
    ctx.quadraticCurveTo(s * 25, hy - 9, s * 22, hy - 23);
    ctx.quadraticCurveTo(s * 14, hy - 14, s * 6, hy - 10);
    ctx.closePath();
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.stroke();
  }
  ctx.fillStyle = '#4a1214';
  ctx.beginPath(); ctx.ellipse(0, hy, 12, 10.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  drawZombieFace(ctx, 0, hy + 1, 10.5, { eyeColor: '#fff88a', pupilColor: '#ff2400', angry: true, biting: true });
  ctx.restore();
}

// Boss 8: Storm Vanguard (100% ELECTRIC & ENERGY IMMUNE — winged cyclone spear knight!)
function drawBossStormVanguard(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  drawBossAuraBase(ctx, t, '#63e2a0', enraged, 27);

  // Swirling cyclone wind ribbons wrapping base
  ctx.save();
  ctx.strokeStyle = 'rgba(130, 248, 206, 0.72)';
  ctx.lineWidth = 2.2;
  for (let k = 0; k < 2; k++) {
    const rot = t * 5 + k * Math.PI;
    ctx.beginPath();
    ctx.ellipse(0, -16 - k * 14, 24 - k * 3, 6.5, 0, rot, rot + Math.PI * 1.2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(0, Math.sin(t * 6) * 2.5);

  // Aerodynamic storm armor
  const bg = ctx.createLinearGradient(-16, -50, 16, -10);
  bg.addColorStop(0, '#8cf4d8');
  bg.addColorStop(0.5, '#2c7e86');
  bg.addColorStop(1, '#123044');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-17, -42); ctx.lineTo(17, -42); ctx.lineTo(12, -10); ctx.lineTo(0, -4); ctx.lineTo(-12, -10);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Long storm lance spear pointing down!
  ctx.save();
  ctx.translate(18, -26 + (attacking ? 6 : 0));
  ctx.strokeStyle = '#d4f6ff';
  ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, 22); ctx.stroke();
  ctx.fillStyle = '#ffe858';
  ctx.beginPath(); ctx.moveTo(-5, 16); ctx.lineTo(5, 16); ctx.lineTo(0, 28); ctx.closePath();
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.restore();

  // Winged storm helm
  const hy = -47;
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#ffe468';
    ctx.beginPath();
    ctx.moveTo(s * 8, hy - 2); ctx.lineTo(s * 20, hy - 14); ctx.lineTo(s * 14, hy + 2); ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = '#3896a4';
  ctx.beginPath(); ctx.arc(0, hy, 10.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  drawZombieFace(ctx, 0, hy + 1, 9.2, { eyeColor: '#fff682', angry: true, biting: attacking });
  ctx.restore();
}

// Boss 9: Iron Warden (-90% BALLISTIC DMG — twin massive interlocking fortress tower shields!)
function drawBossWarden(ctx, t, attacking, enemy) {
  const enraged = enemy?.enraged === true;
  const stride = t * 2.6;
  drawBossAuraBase(ctx, t, '#8ab4d8', enraged, 29);

  ctx.save();
  ctx.translate(0, Math.abs(Math.sin(stride)) * -1.8);

  // Heavy fortress bastion torso & shoulder turrets
  const bg = ctx.createLinearGradient(-20, -56, 20, -10);
  bg.addColorStop(0, '#c8d8e6');
  bg.addColorStop(0.5, '#5c7286');
  bg.addColorStop(1, '#26323e');
  rRect(ctx, -22, -52, 44, 42, 6);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Twin massive interlocking steel tower shields in front!
  const spread = attacking ? 4 : 0;
  for (const s of [-1, 1]) {
    const sx = s < 0 ? -28 - spread : 4 + spread;
    const sg = ctx.createLinearGradient(sx, -42, sx + 24, -4);
    sg.addColorStop(0, '#e6f2fa');
    sg.addColorStop(0.5, '#7e96aa');
    sg.addColorStop(1, '#344654');
    rRect(ctx, sx, -42, 24, 38, 4);
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.fillStyle = '#f2c852';
    ctx.fillRect(sx + 4, -26, 16, 4);
  }

  // Armored fortress visor head peering over shields
  rRect(ctx, -11, -59, 22, 16, 5);
  ctx.fillStyle = '#708698';
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#141e26';
  ctx.fillRect(-8, -53, 16, 4.5);
  ctx.fillStyle = '#78f2ff';
  ctx.fillRect(-6, -51.8, 4.5, 2.2);
  ctx.fillRect(1.5, -51.8, 4.5, 2.2);
  ctx.restore();
}

// Boss 10: Chaos Maker (Apex S+ Boss — obsidian-violet eldritch warlord + orbiting chaos runes!)
function drawBossChaosMaker(ctx, t, attacking, enemy) {
  const enraged = true;
  drawBossAuraBase(ctx, t, '#d25cff', enraged, 32);

  // Swirling void vortex halo behind boss
  ctx.save();
  const vg = ctx.createRadialGradient(0, -36, 4, 0, -36, 36);
  vg.addColorStop(0, 'rgba(255, 212, 92, 0.45)');
  vg.addColorStop(0.5, 'rgba(186, 62, 255, 0.36)');
  vg.addColorStop(1, 'rgba(92, 18, 148, 0)');
  ctx.fillStyle = vg;
  ctx.beginPath();
  ctx.arc(0, -36, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(0, Math.sin(t * 3.4) * 3.0);

  // Eldritch void robe & armored gold-obsidian shoulders
  const bg = ctx.createRadialGradient(0, -36, 3, 0, -28, 28);
  bg.addColorStop(0, '#a44ce8');
  bg.addColorStop(0.55, '#481872');
  bg.addColorStop(1, '#140624');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(-22, -46); ctx.quadraticCurveTo(0, -54, 22, -46);
  ctx.lineTo(18, -8); ctx.lineTo(8, -14); ctx.lineTo(0, -4); ctx.lineTo(-8, -14); ctx.lineTo(-18, -8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Floating obsidian & gold eldritch crown
  ctx.fillStyle = '#ffd24c';
  ctx.beginPath();
  ctx.moveTo(-13, -55); ctx.lineTo(-15, -66); ctx.lineTo(-6, -59);
  ctx.lineTo(0, -70); ctx.lineTo(6, -59); ctx.lineTo(15, -66); ctx.lineTo(13, -55);
  ctx.closePath();
  ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke();

  // Multi-eyed cosmic visage
  ctx.fillStyle = '#260c3c';
  ctx.beginPath(); ctx.ellipse(0, -47, 12.5, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  for (const [ex, ey, er] of [[-5, -48, 2.6], [5, -48, 2.6], [0, -52, 2.2], [-3.5, -43.5, 1.8], [3.5, -43.5, 1.8]]) {
    ctx.fillStyle = attacking ? '#ffffff' : '#ffe258';
    ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
  }

  // 4 Orbiting glowing violet-gold Chaos Runes!
  for (let i = 0; i < 4; i++) {
    const a = t * 2.4 + (i * Math.PI) / 2;
    const rx = Math.cos(a) * 28;
    const ry = -32 + Math.sin(a) * 11;
    ctx.fillStyle = i % 2 === 0 ? '#ffd854' : '#e072ff';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(rx, ry - 4.5); ctx.lineTo(rx + 4, ry); ctx.lineTo(rx, ry + 4.5); ctx.lineTo(rx - 4, ry);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}

// Boss 11: Mutant Wasp Queen (AIRBORNE + RANGED Boss — 4 massive beating wings & royal crimson crest!)
function drawBossWaspQueen(ctx, t, attacking, enemy) {
  const buzz = Math.sin(t * 28);
  const enraged = enemy?.enraged === true;
  ctx.save();
  ctx.translate(0, -24);

  // 4 huge beating iridescent wasp wings
  for (const s of [-1, 1]) {
    for (const [wy, scaleW, phase] of [[-12, 1.0, 0], [-2, 0.78, 0.6]]) {
      ctx.save();
      ctx.rotate(s * (0.24 + Math.sin(t * 28 + phase) * 0.2));
      ctx.fillStyle = 'rgba(202, 248, 255, 0.56)';
      ctx.strokeStyle = '#36788e';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(s * 24 * scaleW, wy, 17 * scaleW, 7.5 * scaleW, s * -0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Royal golden-black armored wasp abdomen
  const abGrad = ctx.createLinearGradient(0, -26, 0, 18);
  abGrad.addColorStop(0, '#ffe44c');
  abGrad.addColorStop(0.5, '#d88c14');
  abGrad.addColorStop(1, '#582c08');
  ctx.fillStyle = abGrad;
  ctx.beginPath();
  ctx.ellipse(0, -4, 15.5, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Heavy royal black armor bands
  ctx.fillStyle = '#181410';
  ctx.fillRect(-14, -14, 28, 4.2);
  ctx.fillRect(-15, -4, 30, 4.2);
  ctx.fillRect(-12, 6, 24, 3.8);

  // Twin venomous stinger cannons on flanks
  for (const s of [-1, 1]) {
    ctx.fillStyle = attacking ? '#c4ff38' : '#7ee034';
    ctx.beginPath();
    ctx.moveTo(s * 10 - 3, 12); ctx.lineTo(s * 10 + 3, 12); ctx.lineTo(s * 10, 23 + (attacking ? 3 : 0));
    ctx.closePath();
    ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.6; ctx.stroke();
  }

  // Royal Crimson Crown Crest + Menacing Compound Eyes
  ctx.fillStyle = enraged ? '#ff3830' : '#d82838';
  ctx.beginPath();
  ctx.moveTo(-10, -22); ctx.lineTo(-12, -31); ctx.lineTo(-4, -25);
  ctx.lineTo(0, -34); ctx.lineTo(4, -25); ctx.lineTo(12, -31); ctx.lineTo(10, -22);
  ctx.closePath();
  ctx.fill(); ctx.stroke();

  ctx.fillStyle = '#ff3838';
  ctx.beginPath();
  ctx.ellipse(-6.5, -1, 4.6, 5.8, -0.2, 0, Math.PI * 2);
  ctx.ellipse(6.5, -1, 4.6, 5.8, 0.2, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

// =========================================================================
// LEGACY PAINTERS (BACKWARD COMPATIBILITY WITH EXISTING TESTS)
// =========================================================================
function drawRunner(ctx, t, attacking) {
  const stride = t * 11.5;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -2.6, lean: Math.sin(stride) * 1.8, attacking,
    skinLight: '#b4dc78', skinDark: '#6c9240', coatLight: '#f07c2e', coatDark: '#a63e14', pantsColor: '#2a2e38',
    headR: 6.2, torsoW: 10, torsoH: 8.8, armLen: 8.2, legH: 6.8, eyeColor: '#fff699', angry: true,
  });
}

function drawSpitter(ctx, t, attacking) {
  const stride = t * 5.0;
  drawHumanoidZombie(ctx, {
    stride, bob: Math.abs(Math.sin(stride)) * -1.6, lean: Math.sin(stride) * 1.0, attacking,
    skinLight: '#82cc64', skinDark: '#3c7a36', coatLight: '#36583e', coatDark: '#1d3424', pantsColor: '#243028',
    headR: 7.4, torsoW: 13.5, torsoH: 10.5, eyeColor: '#d8ff64', angry: true,
  });
}

function drawShade(ctx, t, attacking) {
  const floatY = Math.sin(t * 4.8) * 3.0;
  drawShadow(ctx, 7.5, 3.0, 4 + floatY);
  ctx.save();
  ctx.translate(Math.cos(t * 3.6) * 2.0, -4 + floatY);
  const g = ctx.createLinearGradient(0, -26, 0, 2);
  g.addColorStop(0, '#96f2ff'); g.addColorStop(0.55, '#4688b4'); g.addColorStop(1, 'rgba(34, 58, 92, 0.25)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -26); ctx.bezierCurveTo(10, -24, 11, -10, 9, -1); ctx.lineTo(0, 1); ctx.lineTo(-9, -1);
  ctx.bezierCurveTo(-11, -10, -10, -24, 0, -26);
  ctx.closePath();
  ctx.fill(); ctx.strokeStyle = '#142636'; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = attacking ? '#ffffff' : '#c8ffff';
  ctx.beginPath(); ctx.ellipse(-3.2, -16, 2.2, 2.8, 0, 0, Math.PI * 2); ctx.ellipse(3.2, -16, 2.2, 2.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

const PAINTERS = {
  // 18 Regular Zombies + mini_rusher
  walker: drawWalker,
  hyena: drawHyena,
  heavy: drawHeavy,
  twohead: drawTwoHead,
  crow: drawCrow,
  wasp: drawWasp,
  basketball: drawBasketball,
  tennis: drawTennis,
  antenna: drawAntenna,
  shield: drawShieldZombie,
  armored: drawArmored,
  bandage: drawBandage,
  flame: drawFlameZombie,
  lizard: drawLizard,
  frostbeast: drawFrostBeast,
  berserker: drawBerserker,
  splitter: drawSplitter,
  burrower: drawBurrower,
  mini_rusher: drawMiniRusher,

  // 11 Iconic Bosses
  boss_corpse_ball: drawBossCorpseBall,
  boss_glutton: drawBossGlutton,
  boss_abyssal: drawBossAbyssal,
  boss_troll: drawBossTroll,
  boss_harvester: drawBossHarvester,
  boss_elem_breaker: drawBossElemBreaker,
  boss_flame_overlord: drawBossFlameOverlord,
  boss_storm_vanguard: drawBossStormVanguard,
  boss_warden: drawBossWarden,
  boss_chaos_maker: drawBossChaosMaker,
  boss_wasp_queen: drawBossWaspQueen,

  // Legacy Species Aliases
  shambler: drawWalker,
  runner: drawRunner,
  brute: drawHeavy,
  spitter: drawSpitter,
  swarm: drawMiniRusher,
  boss: drawBossFlameOverlord,
  leaper: drawRunner,
  mender: drawBandage,
  shade: drawShade,
  banner: drawWalker,
  warden: drawShieldZombie,
  charge: drawFlameZombie,
  hush: drawShade,
};

// =========================================================================
// ELITE CROWN, ARMORED HIT-SHIELD PIPS & STATUS OVERLAYS
// =========================================================================

function drawEliteCrownAndAura(ctx, enemy, sz, t) {
  if (!enemy?.isElite || enemy?.isBoss) return;
  const pulse = 0.72 + 0.28 * Math.sin(t * 5.2);

  // Golden base aura ring
  ctx.save();
  ctx.strokeStyle = `rgba(255, 214, 72, ${(0.82 * pulse).toFixed(3)})`;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, -2, sz.width * 0.58, 6.2, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Floating Golden Elite Crown above head
  const cy = -sz.height - 6 + Math.sin(t * 4.5) * 1.5;
  ctx.fillStyle = '#ffd84c';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(-6, cy + 2);
  ctx.lineTo(-7, cy - 4.5);
  ctx.lineTo(-2.5, cy - 1);
  ctx.lineTo(0, cy - 6);
  ctx.lineTo(2.5, cy - 1);
  ctx.lineTo(7, cy - 4.5);
  ctx.lineTo(6, cy + 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawHitShieldPips(ctx, enemy, sz, t) {
  const hits = Number.isFinite(enemy?.hitShield) ? Math.floor(enemy.hitShield) : 0;
  if (!(hits > 0)) return;
  const maxHits = Math.max(hits, Number.isFinite(enemy?.maxHitShield) ? Math.floor(enemy.maxHitShield) : 6);
  const cx = 0;
  const cy = -sz.height * 0.52;
  const rx = sz.width * 0.62;
  const ry = sz.height * 0.52;

  ctx.save();
  // Translucent blue hex shield barrier shell
  ctx.strokeStyle = 'rgba(104, 224, 255, 0.75)';
  ctx.fillStyle = 'rgba(72, 186, 255, 0.14)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Orbiting glowing blue hit-shield pips (up to maxHits / 6)
  const shown = Math.min(10, hits);
  for (let i = 0; i < shown; i++) {
    const a = t * 2.6 + (i * Math.PI * 2) / Math.max(shown, maxHits > 6 ? shown : 6);
    const px = cx + Math.cos(a) * (rx + 2);
    const py = cy + Math.sin(a) * (ry * 0.65);
    ctx.fillStyle = '#56d8ff';
    ctx.strokeStyle = '#0c2838';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e6fbff';
    ctx.beginPath();
    ctx.arc(px - 0.6, py - 0.6, 1.0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws crisp diegetic status overlays on top of an enemy at its rendered body anchor (x, y).
 * Supports both `#13` object-map statuses and legacy array statuses.
 */
export function drawEnemyStatusOverlays(ctx, enemy, x, y, options = {}) {
  if (!ctx || !enemy || enemy.dead || !isRichCtx(ctx)) return;
  const time = Number.isFinite(options.time) ? options.time : 0;
  const reduced = Boolean(options.reducedMotion);
  const sz = enemySize(enemy);
  const lift = enemyAltitude(enemy);
  const baseY = y - lift;

  const isFreeze = getEnemyStatusValue(enemy, 'freeze') > 0;
  const isParalyze = getEnemyStatusValue(enemy, 'paralyze') > 0;
  const isBurn = getEnemyStatusValue(enemy, 'burn') > 0;
  const isVuln = getEnemyStatusValue(enemy, 'vulnerable') > 0;
  const isFrostbite = getEnemyStatusValue(enemy, 'frostbite') > 0;
  const isSlow = getEnemyStatusValue(enemy, 'slow') > 0;
  const isStun = getEnemyStatusValue(enemy, 'stun') > 0;
  const isPoison = getEnemyStatusValue(enemy, 'poison') > 0;

  if (!isFreeze && !isParalyze && !isBurn && !isVuln && !isFrostbite && !isSlow && !isStun && !isPoison) return;

  const cx = x;
  const cy = baseY - sz.height * 0.48;
  const rx = sz.width * 0.56;
  const ry = sz.height * 0.50;

  ctx.save();

  // 1. Slow chill ring at feet
  if (isSlow && !isFreeze) {
    ctx.fillStyle = 'rgba(116, 232, 255, 0.22)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY - 2, rx * 0.95, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(184, 248, 255, 0.78)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  // 2. Frostbite frosted icy rim & crystal shards
  if (isFrostbite) {
    ctx.strokeStyle = 'rgba(130, 236, 255, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash?.([4, 3]);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash?.([]);
  }

  // 3. Freeze — translucent crystalline ICE CUBE encasing the zombie!
  if (isFreeze) {
    const cw = sz.width * 0.96;
    const ch = sz.height * 0.96;
    const left = cx - cw / 2;
    const top = baseY - ch;
    const iceGrad = ctx.createLinearGradient(left, top, left + cw, top + ch);
    iceGrad.addColorStop(0, 'rgba(210, 252, 255, 0.58)');
    iceGrad.addColorStop(0.5, 'rgba(98, 218, 255, 0.44)');
    iceGrad.addColorStop(1, 'rgba(34, 134, 200, 0.52)');
    rRect(ctx, left, top, cw, ch, 4.5);
    ctx.fillStyle = iceGrad;
    ctx.fill();
    ctx.strokeStyle = '#d8fbff';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    // Diagonal crystal glint reflection
    ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.beginPath();
    ctx.moveTo(left + 3, top + 2);
    ctx.lineTo(left + cw * 0.45, top + 2);
    ctx.lineTo(left + 3, top + ch * 0.45);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Burn — rising orange-yellow flames!
  if (isBurn) {
    const pulse = reduced ? 0.85 : 0.72 + 0.28 * Math.sin(time * 16 + cx);
    ctx.fillStyle = `rgba(255, 114, 38, ${(0.22 * pulse).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.82, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 3; k++) {
      const fx = cx + (k - 1) * rx * 0.46;
      const rise = reduced ? 4 : ((time * 28 + k * 5 + cx) % 12);
      ctx.fillStyle = '#ff6820';
      ctx.beginPath();
      ctx.moveTo(fx - 2.8, cy + 5 - rise);
      ctx.quadraticCurveTo(fx, cy - 3 - rise, fx + 2.8, cy + 5 - rise);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff082';
      ctx.beginPath();
      ctx.arc(fx, cy + 3.5 - rise, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 5. Paralyze — crackling yellow-blue electric arcs snapping across body!
  if (isParalyze) {
    const jag = reduced ? 0 : Math.sin(time * 42 + cx) * 3.5;
    ctx.strokeStyle = '#ffe84c';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.8, cy - ry * 0.5);
    ctx.lineTo(cx - rx * 0.15, cy - ry * 0.1 + jag);
    ctx.lineTo(cx + rx * 0.25, cy - ry * 0.4 - jag);
    ctx.lineTo(cx + rx * 0.8, cy + ry * 0.2);
    ctx.stroke();

    ctx.strokeStyle = '#90f2ff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.65, cy + ry * 0.35);
    ctx.lineTo(cx, cy - jag);
    ctx.lineTo(cx + rx * 0.65, cy + ry * 0.1);
    ctx.stroke();
  }

  // 6. Vulnerable (Drone debuff) — purple cracked crosshair!
  if (isVuln) {
    const vr = Math.max(8, sz.width * 0.34);
    const pulse = reduced ? 1 : 0.92 + 0.1 * Math.sin(time * 9);
    ctx.strokeStyle = '#d86eff';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(cx, cy, vr * pulse, 0, Math.PI * 2);
    ctx.stroke();
    // Crosshair ticks + diagonal fracture crack
    ctx.beginPath();
    ctx.moveTo(cx - vr - 3, cy); ctx.lineTo(cx - vr + 3, cy);
    ctx.moveTo(cx + vr - 3, cy); ctx.lineTo(cx + vr + 3, cy);
    ctx.moveTo(cx, cy - vr - 3); ctx.lineTo(cx, cy - vr + 3);
    ctx.moveTo(cx, cy + vr - 3); ctx.lineTo(cx, cy + vr + 3);
    ctx.stroke();
    ctx.strokeStyle = '#f8c8ff';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 4, cy - 4); ctx.lineTo(cx + 1, cy); ctx.lineTo(cx - 2, cy + 2); ctx.lineTo(cx + 4, cy + 5);
    ctx.stroke();
  }

  // 7. Poison — bubbling green droplets
  if (isPoison) {
    for (let k = 0; k < 2; k++) {
      const px = cx + (k === 0 ? -rx * 0.35 : rx * 0.38);
      const rise = reduced ? 2 : ((time * 18 + k * 5 + cy) % 9);
      ctx.fillStyle = '#84e84c';
      ctx.beginPath();
      ctx.arc(px, cy + 3 - rise, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 8. Stun — orbiting PvZ2 cartoon gold stars above head
  if (isStun) {
    const headY = baseY - sz.height - 2;
    const orbitRx = Math.max(8, sz.width * 0.36);
    const orbitRy = 3.2;
    ctx.strokeStyle = 'rgba(255, 224, 96, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, headY, orbitRx, orbitRy, 0, 0, Math.PI * 2);
    ctx.stroke();
    for (let k = 0; k < 3; k++) {
      const ang = (reduced ? 0 : time * 5.2) + (k * Math.PI * 2) / 3;
      const sx = cx + Math.cos(ang) * orbitRx;
      const sy = headY + Math.sin(ang) * orbitRy;
      ctx.fillStyle = '#ffe658';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let p = 0; p < 8; p++) {
        const rr = p % 2 === 0 ? 3.2 : 1.3;
        const a = (p * Math.PI) / 4;
        const vx = sx + Math.cos(a) * rr;
        const vy = sy + Math.sin(a) * rr;
        if (p === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
}

/** Bounded fallback for minimal Node mock contexts that only expose fillRect. */
function drawMinimalFallback(ctx, enemy, x, y, time, scale) {
  const sz = enemySize(enemy);
  const w = Math.max(4, Math.round(sz.width * scale));
  const h = Math.max(4, Math.round(sz.height * scale));
  const left = Math.round(x - w / 2);
  const top = Math.round(y - h);
  const step = Math.floor((Number.isFinite(time) ? time : 0) * 6) % 2;
  const atk = enemy?.attacking === true;
  ctx.save?.();
  ctx.fillStyle = enemy?.enraged ? '#ff4422' : (isAirEnemy(enemy) ? '#68c8ff' : '#86b86a');
  ctx.fillRect(left + 1, top + 1, Math.max(2, w - 2), Math.max(2, h - 5));
  const legOff = atk ? 2 : (step ? 1 : 3);
  ctx.fillRect(left + legOff, top + h - 4, 3, 4);
  ctx.fillRect(left + Math.max(legOff, w - legOff - 3), top + h - 4, 3, 4);
  if (atk) ctx.fillRect(left + Math.floor(w / 2) - 1, top, 2, 2);
  ctx.restore?.();
}

export function drawEnemy(ctx, enemy, x, y, options = {}) {
  if (!ctx || !enemy || typeof enemy !== 'object') return;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const opts = options || {};
  const time = Number.isFinite(opts.time) ? opts.time : 0;
  const sc = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 1;
  const fl = Number.isFinite(opts.flash) && opts.flash > 0
    ? Math.min(1, opts.flash)
    : (Number.isFinite(enemy.flashTimer) && enemy.flashTimer > 0 ? Math.min(1, enemy.flashTimer * 6) : 0);

  if (!isRichCtx(ctx)) {
    drawMinimalFallback(ctx, enemy, x, y, time, sc);
    return;
  }

  const kind = typeof enemy.kind === 'string' && PAINTERS[enemy.kind] ? enemy.kind : 'walker';
  const frozen = getEnemyStatusValue(enemy, 'freeze') > 0;
  const t = (frozen ? 0 : time) + seedFrom(enemy);
  const attacking = enemy.attacking === true;
  const air = isAirEnemy(enemy);
  const altitude = enemyAltitude(enemy);
  const hoverBob = air && !opts.reducedMotion && !frozen ? Math.sin(t * 4.5) * 3.0 : 0;
  const sz = enemySize(enemy);

  // If drawn standalone without renderer's dedicated air-shadow pass, render the ground shadow!
  if (air && opts.skipShadow !== true) {
    drawAirShadow(ctx, enemy, x, y, opts);
  }

  // Impact squash-and-stretch on hit!
  const sx = sc * (1 + fl * 0.14);
  const sy = sc * (1 - fl * 0.12);

  ctx.save();
  try {
    ctx.translate(x, y - altitude + hoverBob);
    ctx.scale(sx, sy);

    // Elite golden base aura + crown (skip while burrowed underground)
    if (!enemy.burrowed) drawEliteCrownAndAura(ctx, enemy, sz, t);

    PAINTERS[kind](ctx, t, attacking, enemy);

    // Armored / Fortified orbiting blue hit-shield pips!
    if (!enemy.burrowed && enemy.hitShield > 0) {
      drawHitShieldPips(ctx, enemy, sz, t);
    }

    // Subtle Air Wing badge so players immediately recognize airborne ground-immune threats!
    if (air && !enemy.dead) {
      drawAirWingBadge(ctx, sz.width * 0.44, -sz.height * 0.78);
    }

    // Soft radial impact flash gleam
    if (fl > 0.05) {
      const rad = Math.max(sz.width, sz.height) * 0.56;
      const gleam = ctx.createRadialGradient(0, -sz.height * 0.52, 1, 0, -sz.height * 0.52, rad);
      gleam.addColorStop(0, `rgba(255, 255, 255, ${(fl * 0.48).toFixed(3)})`);
      gleam.addColorStop(0.65, `rgba(255, 246, 214, ${(fl * 0.16).toFixed(3)})`);
      gleam.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = gleam;
      ctx.beginPath();
      ctx.arc(0, -sz.height * 0.52, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}
