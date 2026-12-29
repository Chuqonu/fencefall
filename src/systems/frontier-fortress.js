/**
 * A real elite or boss tows two regular enemies from its own pending wave.
 * Their IDs, XP, shields, elemental traits and kill rewards remain intact.
 * Moving some engine HP to each car keeps the wave health budget invariant.
 */
import { ARENA, clamp } from '../shared.js';
import { ENEMIES } from '../data/enemies.js';
import {
  TRAIN_WIDTH, TRAIN_DEPTH, COUPLING_RADIUS, SWITCH_XS, SWITCH_Y, SWITCH_RADIUS, switchRole, couplingPoint,
} from '../data/frontier-restart-signals.js';
import { living } from './frontier-artillery.js';
import { launchBarrage } from './frontier-barrage.js';
import { recordResponse } from './frontier-review.js';
import { getSpeedFactor } from './status.js';

export const BRAKE_TIME = .7;
export const SWITCH_TIME = .6;
export const RUSH_TIME = 3.5;
export const COUPLER_FLASH = .58;
export const TRAIN_EXPOSURE = 2.5;
const find = (s, id) => s.enemies.find(e => e.id === id && living(e));
const near = (a, b, radius) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= radius ** 2;
const linked = wing => wing.status === 'linked';
const ease = t => t * t * (3 - 2 * t);

export const weaponWindow = (stage, trial) => trial ? 4.2 : stage <= 353 ? 6.2 : 5.3;
export const hitsNeeded = (stage, trial) => trial ? 10 : stage <= 353 ? 5 : 7;
export function beginFortress(state, f) {
  if (f.trainCount === undefined) {
    Object.assign(f, {
      train: null, trainWave: 0, trainCount: 0, railFlash: null,
      gunStops: 0, ramStops: 0, manualStops: 0, doubleBreaks: 0, aimedTrains: 0, manualRoles: 0,
      turnout: null, preparedStops: 0,
    });
  }
  if (state.stageNumber >= 354 && f.wave % 5 === 4) {
    f.turnout = { wave: f.wave + 1, at: state.time, choice: null, focus: 0, hold: 0 };
  }
}

function switchTrack(state, f, dt) {
  const lever = f.turnout;
  if (f.wave > lever.wave || (f.wave === lever.wave && state.time - f.startedAt > 1)) {
    f.turnout = null;
    return;
  }
  const aim = state.manualAim;
  let side = 0;
  if (aim?.active) {
    for (let i = 0; i < 2; ++i) {
      if (near(aim, { x: SWITCH_XS[i], y: SWITCH_Y }, SWITCH_RADIUS)) side = i ? 1 : -1;
    }
  }
  if (!side || side !== lever.focus) lever.hold = 0;
  lever.focus = side;
  if (side) {
    lever.hold = Math.min(1, lever.hold + dt / SWITCH_TIME);
    if (lever.hold >= 1) lever.choice = switchRole(state.stageNumber, lever.wave, side);
  }
}

function attach(e, role) {
  e.frontier = e.frontierRule = 'fortress';
  e.frontierTrain = role;
  e.frontierCoupled = true;
  e.frontierPriority = false;
  e.frontierStacks = 0;
  // The train's track replaces the formation path while coupled. After
  // release each car keeps its last position rather than snapping to a lane.
  delete e.march;
  e.driftAnchor = e.x;
  e.driftAmp = e.driftVelocity = 0;
}

function available(item, wave) {
  return item.waveNum === wave && !item.isElite && !item.isBoss && ENEMIES[item.kind]?.layer === 'ground'
    && item.kind !== 'burrower';
}

/** Called immediately after spawning the lead. Use two regular tickets from
 * the active wave; no queue extension, extra roulette or synthetic car ID. */
export function formTrain(state, engine, spawn, freeSlots) {
  const f = state.systems?.frontier;
  if (state.endless || f?.id !== 'fortress' || f.train || freeSlots < 2 || !engine._spawnedInWave
      || (!engine.isElite && !engine.isBoss) || engine.layer !== 'ground'
      || engine.waveNum % 5 !== 0 || engine.waveNum <= f.trainWave || engine.waveNum !== f.wave) return 0;
  const queue = state.director.queue;
  const tickets = queue.filter(item => available(item, f.wave));
  if (tickets.length < 2) return 0;
  const ram = tickets.find(item => ['heavy', 'armored', 'shield'].includes(item.kind)) || tickets[0];
  const gun = tickets.find(item => item !== ram && ENEMIES[item.kind].range > 0)
    || tickets.find(item => item !== ram);
  const gunFirst = f.wave === 20 || (state.stageNumber + f.wave / 5) % 2 === 0;
  const side = switchRole(state.stageNumber, f.wave, -1) === 'ram' ? -1 : 1;
  const prepared = f.turnout?.wave === f.wave ? f.turnout.choice : null;
  f.turnout = null;
  if (!engine.isBoss) {
    engine.x = engine.prevX = ARENA.heroX + side * 18;
  }
  attach(engine, 'engine');
  const transfer = Math.floor(engine.maxHp * .22);
  const wing = (ticket, role, dir) => {
    queue.splice(queue.indexOf(ticket), 1);
    const e = spawn(state, ticket.kind, {
      hp: ticket.hp, damage: ticket.damage, speedScale: ticket.speedScale, waveNum: f.wave, _spawnedInWave: true,
      x: engine.x + dir * TRAIN_WIDTH, y: engine.y,
    });
    e.hp += transfer;
    e.maxHp = e.hp;
    attach(e, role);
    return {
      role, id: e.id, side: dir, status: 'linked', hold: 0, hits: 0,
      need: hitsNeeded(state.stageNumber, state.trial), nextHit: 0, aimed: false, preselected: prepared === role,
    };
  };
  const ramCar = wing(ram, 'ram', side);
  const gunCar = wing(gun, 'gun', -side);
  engine.hp -= transfer * 2;
  engine.maxHp = engine.hp;
  f.trainCount++;
  f.trainWave = f.wave;
  f.train = {
    id: engine.id, wave: f.wave, turn: 0, entryAt: 0, action: null, at: 0, until: 0, nextAt: 0, boostUntil: 0,
    wings: gunFirst ? [gunCar, ramCar] : [ramCar, gunCar],
  };
  return 2;
}

/** A brake on any linked axle slows the whole consist. An individual wheel
 * never slides forward under hard control. The weapon timer remains live. */
export function trainSpeed(livingEnemies) {
  let speed = 1;
  for (const e of livingEnemies) if (e.frontierCoupled) speed = Math.min(speed, getSpeedFactor(e));
  return speed;
}

// A locomotive gathers momentum as it crosses the switch, then coasts.
// A slow still reduces speed proportionally; full control always stops it.
export function trackSpeed(stage, e, speed, control) {
  if (stage < 354 || e.y >= 232) return Math.min(speed, 220);
  // The outer car covers almost four times the engine distance at the
  // tightest part of the bend. Keep every axle below four units per tick
  // so both renderers can interpolate the driven motion without streaking.
  const curve = ease(clamp(Math.min((e.y + 12) / 45, (158 - e.y) / 42), 0, 1));
  const limit = 72 - 16 * curve;
  const gain = ease(clamp(Math.min(e.y / 22, (232 - e.y) / 72), 0, 1));
  return Math.min(limit, speed + Math.max(0, 68 * control - speed) * gain);
}

export function trainRush(state, e) {
  if (state.endless || e.frontierRule !== 'fortress' || !(e.frontierRushUntil > state.time)) return 1;
  const left = e.frontierRushUntil - state.time;
  return 1 + 1.45 * clamp(Math.min(left, RUSH_TIME - left) / .35, 0, 1);
}

/** The ellipse passes one car behind the locomotive and the other in front.
 * Track progress is based on engine distance. Reprojection is never used as
 * motion input. Interpolation, bullets and tow lines share these positions. */
export function alignTrain(state, t, turnBlend) {
  const engine = find(state, t.id);
  if (!engine) return;
  const before = state.trial ? -8 : 0;
  const turn = state.stageNumber < 354 ? 0 : clamp((engine.y - before) / (state.trial ? 148 : 159), 0, 1);
  t.turn = Math.max(t.turn, turn);
  const angle = Math.PI * ease(t.turn);
  const dx = TRAIN_WIDTH * Math.cos(angle);
  const dy = clamp(engine.y - 4, 0, TRAIN_DEPTH) * Math.sin(angle);
  for (const wing of t.wings) {
    if (!linked(wing)) continue;
    const e = find(state, wing.id);
    if (!e) continue;
    e.x = e.driftAnchor = engine.x + wing.side * dx;
    e.y = engine.y + wing.side * dy;
    e.attacking = false;
    const movedX = e.x - e.prevX;
    const distance = Math.hypot(movedX, e.y - e.prevY);
    if (distance > 1e-7) {
      e.strideDistance = e.prevStrideDistance + distance;
      e.facingX += (movedX / distance - e.facingX) * turnBlend;
    }
  }
}

function release(e, expose) {
  if (!e) return;
  e.frontierCoupled = e.frontierPriority = false;
  e.frontierStacks = e.frontierDue = 0;
  e.driftAnchor = e.x;
  if (expose) {
    e.frontierExposedUntil = expose;
    e.hitShield = 0;
  }
}

function finishWing(state, f, t, wing, stopped, addProjectile) {
  if (!linked(wing)) return;
  const engine = find(state, t.id);
  const wagon = find(state, wing.id);
  const point = engine && wagon ? couplingPoint(engine, wagon) : engine || wagon || { x: ARENA.heroX, y: 40 };
  const manual = stopped && (wing.aimed || wing.preselected || wing.hold >= 1);
  wing.status = stopped ? 'cut' : 'spent';
  const { role } = wing;
  f.railFlash = {
    x: point.x, y: point.y, role, stopped, manual, at: state.time, until: state.time + COUPLER_FLASH,
  };
  const exposure = state.time + TRAIN_EXPOSURE;
  release(wagon, stopped ? exposure : 0);
  if (stopped) {
    f.interrupts++;
    if (manual) {
      f.manualStops++;
      f.manualRoles |= role === 'ram' ? 1 : 2;
      if (wing.preselected) f.preparedStops++;
    }
    if (role === 'gun') f.gunStops++;
    else f.ramStops++;
    recordResponse(f, role === 'gun' ? 'gunCut' : 'ramCut');
  } else if (role === 'gun') {
    f.volleys++;
    recordResponse(f, 'railFire');
    launchBarrage(state, addProjectile, wagon, 5, state.trial ? .3 : .22);
  } else {
    f.surges++;
    recordResponse(f, 'ramRush');
    t.boostUntil = state.time + RUSH_TIME;
    if (engine) engine.frontierRushUntil = t.boostUntil;
    if (wagon) wagon.frontierRushUntil = t.boostUntil;
  }
  if (t.action === role) {
    t.action = null;
    t.at = t.until = 0;
    t.nextAt = state.time + .45;
  }
  if (!t.wings.some(linked)) {
    if (t.wings.every(w => w.status === 'cut')) f.doubleBreaks++;
    if (t.wings.some(w => w.status === 'cut' && (w.aimed || w.preselected || w.hold >= 1))) f.aimedTrains++;
    release(engine, exposure);
    f.train = null;
  }
}

function finishTrain(state, f) {
  const t = f.train;
  if (!t) return;
  for (const wing of t.wings) if (linked(wing)) finishWing(state, f, t, wing, true);
}

export function finishFortress(state, f) {
  finishTrain(state, f);
}

export function trainDamage(state, f, e, amount, type, skill, dot) {
  if (!e.frontierTrain) return amount;
  const t = f.train;
  if (!t || !e.frontierCoupled) return state.time < e.frontierExposedUntil ? amount * 1.4 : amount;
  if (e.id === t.id) {
    const attached = Number(linked(t.wings[0])) + Number(linked(t.wings[1]));
    const dealt = Math.max(1, amount * (1 - .17 * attached));
    if (dealt >= e.hp) finishTrain(state, f);
    return dealt;
  }
  const wing = t.wings.find(w => w.id === e.id);
  if (!wing || !linked(wing)) return amount;
  if (!dot) {
    const aimed = skill === 'gun' && state.manualAim?.active && near(e, state.manualAim, 64);
    if (aimed) wing.aimed = true;
    if (state.time >= wing.nextHit) {
      const chips = aimed ? 4 : skill === 'gun' || type === 'electric' ? 2 : 1;
      wing.hits = Math.min(wing.need, wing.hits + chips);
      wing.nextHit = state.time + (aimed ? .16 : .32);
      if (t.action === wing.role) e.frontierStacks = wing.need - wing.hits;
    }
  }
  // Combat applies a minimum of one point. Resolve the same lethal hit
  // before cleanup, so a saved active coupling always has two live ends.
  if (Math.max(1, amount) >= e.hp || wing.hits >= wing.need) finishWing(state, f, t, wing, true);
  return amount;
}

function arm(state, t, wing) {
  const wagon = find(state, wing.id);
  const span = weaponWindow(state.stageNumber, state.trial);
  t.action = wing.role;
  t.at = state.time;
  t.until = state.time + span;
  wagon.frontierPriority = true;
  wagon.frontierStacks = wing.need - wing.hits;
  wagon.frontierDue = t.until;
  wagon.frontierWindow = span;
}

export function updateFortress(state, f, dt, overdrive, addProjectile) {
  if (f.turnout) switchTrack(state, f, dt);
  if (f.railFlash?.until <= state.time) f.railFlash = null;
  const t = f.train;
  if (!t) return;
  const engine = find(state, t.id);
  if (!engine) return finishTrain(state, f);
  for (const wing of t.wings) {
    if (linked(wing) && !find(state, wing.id)) finishWing(state, f, t, wing, true);
  }
  if (!f.train || engine.y < 0) return;
  if (!t.entryAt) t.entryAt = state.time;
  // Keep the arriving consist intact during the last short stretch to
  // the lever. An earlier kill still preserves the player's disarm choice.
  if (t.wings.some(w => w.preselected && linked(w)) && engine.y < 48 && state.time < t.entryAt + .78) return;
  for (const wing of t.wings) {
    if (linked(wing) && wing.preselected) finishWing(state, f, t, wing, true);
  }
  if (!f.train) return;
  if (!t.action && state.time >= t.nextAt) arm(state, t, t.wings.find(linked));
  const aim = state.manualAim;
  for (const wing of t.wings) {
    if (!linked(wing)) continue;
    const wagon = find(state, wing.id);
    const pressed = aim?.active && wagon.y >= 0 && near(aim, couplingPoint(engine, wagon), COUPLING_RADIUS);
    wing.hold = pressed ? Math.min(1, wing.hold + dt / BRAKE_TIME) : 0;
    if (wing.hold >= 1 || (overdrive && wing.role === t.action)) {
      finishWing(state, f, t, wing, true);
    } else if (wing.role === t.action && state.time >= t.until) {
      finishWing(state, f, t, wing, false, addProjectile);
    }
  }
}

export function fortressCue(state, f, zh) {
  const tr = (a, b) => zh ? a : b;
  const t = f.train;
  if (t) {
    const held = t.wings.find(w => linked(w) && w.hold > 0);
    if (held) return {
      label: tr('切断联钩', 'Cutting link'), hint: tr('保持瞄准', 'Keep aiming'), ratio: held.hold, tone: 'info',
    };
    if (t.action) {
      const left = Math.max(0, t.until - state.time);
      const title = t.action === 'gun' ? tr('列车炮', 'Cannon') : tr('冲角', 'Ram');
      return {
        label: title + ' ' + left.toFixed(1) + 's', hint: tr('按住车钩或超载', 'Hold link or boost'),
        ratio: clamp(left / (t.until - t.at), 0, 1), tone: 'danger',
      };
    }
    return {
      label: tr('列车进站', 'Train incoming'), hint: tr('看两侧车钩', 'Watch couplings'), ratio: 1, tone: 'info',
    };
  }
  if (f.turnout) {
    const selected = f.turnout.choice;
    const left = switchRole(state.stageNumber, f.turnout.wave, -1);
    const choice = selected === 'gun' ? tr('预拆列车炮', 'Cannon queued') : tr('预拆冲角', 'Ram queued');
    return {
      label: selected ? choice : tr('按住道岔预拆', 'Hold a switch'),
      hint: selected ? tr('进站生效', 'Armed for entry')
        : left === 'gun' ? tr('左炮 · 右冲角', 'L gun · R ram') : tr('左冲角 · 右炮', 'L ram · R gun'),
      ratio: f.turnout.hold || Number(!!selected), tone: selected ? 'success' : 'info',
    };
  }
  const b = f.railFlash;
  if (!b) return null;
  return {
    label: b.stopped ? tr('联钩断开', 'Link cut') : b.role === 'gun' ? tr('列车开火', 'Cannon fired') : tr('冲角突进', 'Ram rush'),
    hint: b.stopped ? tr('集火车头', 'Hit the engine') : tr('下次提前拆钩', 'Break links early'),
    ratio: 1, tone: b.stopped ? 'success' : 'danger',
  };
}
