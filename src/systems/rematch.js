import { ARENA, STEP, clamp, emit } from '../shared.js';
import { REMATCH_ITEMS, REMATCH_WAVES, getRematchSpec, isRematchUnlocked } from '../data/rematch.js';
export { REMATCH_ITEMS, REMATCH_WAVES, getRematchSpec, isRematchUnlocked };
const items = Object.keys(REMATCH_ITEMS);
const target = 3;
const total = REMATCH_WAVES.length;
const windowOf = kind => kind === 'gate' || kind === 'link' ? 7.2 : 5.6;
const holdTime = kind => kind === 'link' ? .4 : .6;
// Keep the tutorial and already running saves on the original rotation.
// From chapter 3 each side carries only two types. Each of the six layouts
// admits eight perfect paths out of sixteen, including five single switches.
// Any tie between still-missing types can be resolved either way.
const layouts = [
  [[0, 1], [1, 2], [0, 1], [0, 2]],
  [[0, 2], [0, 1], [1, 2], [0, 1]],
  [[0, 2], [0, 1], [1, 2], [0, 2]],
  [[0, 2], [1, 2], [0, 1], [0, 2]],
  [[0, 2], [1, 2], [0, 1], [1, 2]],
  [[1, 2], [0, 1], [1, 2], [0, 2]],
];
function itemAt(r, i, side) {
  const chapter = r.stage / 10;
  const offset = r.pattern === 2 ? layouts[(chapter - 3) % layouts.length][i][side] : i + side;
  return items[(chapter + offset) % items.length];
}
function radiusOf(kind, r) {
  if (kind === 'sweep' && r.pattern === 2) return 34;
  return kind === 'sweep' || kind === 'tag' ? 42 : 60;
}
const sweep = (r, dt) => r.pattern === 2 ? 56 * Math.sin(dt * 2.4) : 42 * Math.sin(dt * 1.25);
const now = (s, a) => Math.max(0, s.time - a.at);
const phase = (s, a) => Math.floor((now(s, a) + 1e-8) / 1.8) % 2;
const ready = (kind, s, a, i) => kind === 'gate' ? i === phase(s, a) : kind !== 'link' || a.firstIndex !== i;

export function beginRematch(s) {
  if (!s?.systems || s.endless || s.trial || s.tick !== 0 || s.time !== 0 || s.systems.rematch
      || !isRematchUnlocked(s.profileSnapshot, s.stageNumber)) return false;
  s.systems.rematch = {
    ...(s.stageNumber >= 30 ? { pattern: 2 } : {}),
    stage: s.stageNumber, runId: s.runId, seed: s.seed, picks: [], active: null, last: null, tick: 0,
  };
  return true;
}

function spawn(s, wave) {
  const r = s.systems.rematch;
  return {
    ...(r.pattern === 2 ? { ids: [itemAt(r, r.picks.length, 0), itemAt(r, r.picks.length, 1)] } : {}),
    wave, at: s.time, tick: s.tick, startUses: s.overdrive?.uses || 0, firstIndex: null, hold: [0, 0],
    tags: [{ x: 84, y: 185, enemyId: null }, { x: 276, y: 185, enemyId: null }],
  };
}

function position(s, a, kind) {
  if (kind === 'sweep') {
    const offset = sweep(s.systems.rematch, now(s, a));
    a.tags[0].x = 84 + offset;
    a.tags[1].x = 276 - offset;
  }
  if (kind !== 'tag') return;
  for (const [i, t] of a.tags.entries()) {
    const enemy = s.enemies.find(e => e && !e.dead && !e.burrowed && e.hp > 0 && e.y >= 10
      && (t.enemyId ? e.id === t.enemyId : i === Number(e.x >= ARENA.heroX)));
    if (!enemy) continue;
    t.enemyId = enemy.id;
    t.x = clamp(enemy.x, i ? 224 : 42, i ? 318 : 136);
    t.y = clamp(enemy.y, 40, ARENA.fenceY - 12);
  }
}

function aimIndex(s, a, kind) {
  const aim = s.manualAim;
  if (!aim?.active) return null;
  const left = Math.abs(aim.x - a.tags[0].x);
  const right = Math.abs(aim.x - a.tags[1].x);
  const index = left <= right ? 0 : 1;
  if (Math.min(left, right) > radiusOf(kind, s.systems.rematch) || !ready(kind, s, a, index)) return null;
  return index;
}

function boostIndex(s, a, kind) {
  return a.firstIndex ?? aimIndex(s, a, kind) ?? (kind === 'gate' ? phase(s, a) : 0);
}

function reward(s, id) {
  const effect = { ammo: 0, charge: 0, cooldown: 0, skills: 0, heal: 0, blocks: 0 };
  const od = s.overdrive;
  const charge = ratio => {
    const before = od.charge;
    od.charge = Math.min(od.maxCharge, before + od.maxCharge * ratio);
    effect.charge = od.charge - before;
  };
  if (id === 'ammo') {
    const gun = s.gun;
    effect.ammo = Math.max(0, gun.maxMag - gun.mag);
    gun.mag = gun.maxMag;
    gun.reloadTimer = 0;
    gun.idleTimer = 0;
    charge(.3);
  } else if (id === 'tech') {
    for (const skill of s.learnedSkills) {
      const previous = s.skillCooldowns[skill] || 0;
      if (!(previous > 0)) continue;
      s.skillCooldowns[skill] = Math.max(0, previous - 2.5);
      effect.cooldown += previous - s.skillCooldowns[skill];
      ++effect.skills;
    }
    if (!effect.skills) charge(.2);
  } else {
    const wall = s.fence;
    effect.heal = Math.max(0, Math.min(wall.maxHp - wall.hp, Math.round(wall.maxHp * .08)));
    wall.hp += effect.heal;
    if (wall.immunityHits < 1000) {
      ++wall.immunityHits;
      effect.blocks = 1;
    }
  }
  return effect;
}

function finish(s, r, index, via) {
  const a = r.active;
  const id = index === null ? null : itemAt(r, r.picks.length, index);
  const effect = id ? reward(s, id) : null;
  if (id) emit(s, 'equip');
  const point = a.tags[index ?? 0];
  r.last = { result: id ? 'taken' : 'missed', id, via, x: point.x, y: point.y, at: s.time, effect };
  r.picks.push({
    ...(r.pattern === 2 ? { id } : {}),
    index: index ?? -1, via, from: a.tick, to: s.tick, uses: a.startUses,
  });
  r.active = null;
}

export function updateRematch(s, dt = STEP) {
  const r = s?.systems?.rematch;
  if (!r || s.phase !== 'playing' || s.endless || s.trial || s.paused || s.hiddenPaused || s.eliteRoulette
      || r.picks.length === total) return;
  const spec = getRematchSpec(s.stageNumber);
  if (!spec) return;
  const { kind } = spec;
  const active = r.active;
  // A boost may be used between ticks. Handle the live signal immediately,
  // and never spend it a second time on a later signal.
  if (active && s.overdrive?.uses > active.startUses) {
    finish(s, r, boostIndex(s, active, kind), 'overdrive');
    return;
  }
  if (!(dt > 0) || s.tick <= r.tick) return;
  r.tick = s.tick;
  const sequence = r.picks.length;
  const wave = REMATCH_WAVES[sequence];
  if (s.wave.current < wave) return;
  const a = r.active ||= spawn(s, wave);
  position(s, a, kind);
  const index = aimIndex(s, a, kind);
  for (let i = 0; i < 2; ++i) {
    a.hold[i] = Math.max(0, a.hold[i] + (index === i ? dt : -dt));
  }
  if (index !== null && a.hold[index] + 1e-8 >= holdTime(kind)) {
    if (kind === 'link' && a.firstIndex === null) {
      a.firstIndex = index;
      a.hold.fill(0);
    } else {
      finish(s, r, a.firstIndex ?? index, 'aim');
      return;
    }
  }
  if (now(s, a) + 1e-8 >= windowOf(kind)) finish(s, r, null, null);
}

export function getRematchStatus(s) {
  const r = s?.systems?.rematch;
  const spec = r && getRematchSpec(s.stageNumber);
  if (!spec || s.endless || s.trial) return null;
  const counts = { ammo: 0, tech: 0, repair: 0 };
  let saved = 0;
  for (const [n, choice] of r.picks.entries()) {
    const index = choice.index;
    if (index < 0) continue;
    ++counts[itemAt(r, n, index)];
    ++saved;
  }
  const kind = spec.kind;
  const a = r.active;
  const pos = r.picks.length;
  const active = !a ? null : {
    wave: a.wave, index: pos, firstIndex: a.firstIndex,
    overdriveIndex: boostIndex(s, a, kind),
    duration: windowOf(kind), timeLeft: Math.max(0, windowOf(kind) - now(s, a)),
    holdTime: holdTime(kind),
    offers: a.tags.map((t, index) => {
      const id = itemAt(r, pos, index);
      const needed = counts[id] === 0;
      let lastChance = needed;
      for (let i = pos + 1; lastChance && i < total; ++i) {
        lastChance = itemAt(r, i, 0) !== id && itemAt(r, i, 1) !== id;
      }
      return {
        ...t, id, needed, lastChance, radius: radiusOf(kind, r),
        ready: ready(kind, s, a, index), progress: Math.min(1, a.hold[index] / holdTime(kind)),
      };
    }),
  };
  if (active) {
    let best = 0;
    active.suggestedIndex = null;
    for (const [i, offer] of active.offers.entries()) {
      const score = offer.needed ? 1 + 2 * Number(offer.lastChance) + Number(offer.ready) : 0;
      if (score > best) {
        active.suggestedIndex = i;
        best = score;
      }
    }
    if (a.firstIndex !== null) active.suggestedIndex = 1 - a.firstIndex;
  }
  const last = r.last ? { ...r.last, effect: r.last.effect ? { ...r.last.effect } : null } : null;
  const varied = Object.values(counts).every(n => n > 0);
  return {
    stage: spec.stage, kind, total, target, saved, counts, varied, active, last,
    pattern: r.pattern || 1, missing: items.filter(id => !counts[id]),
    nextWave: REMATCH_WAVES[pos + Number(!!a)] ?? null,
    met: saved >= target, perfect: saved === total && varied,
  };
}

// Claims never trust a displayed count. Four short decision records bind
// the chosen sides to this run, its waves, ticks and real Overdrive uses.
const number = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
const integer = (x, lo, hi) => Number.isSafeInteger(x) && x >= lo && x <= hi;
const record = (x, keys) => !!x && typeof x === 'object' && !Array.isArray(x)
  && Object.keys(x).length === keys.length && keys.every(key => Object.hasOwn(x, key));
const close = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < 0.0001;
const validSide = index => index === 0 || index === 1;

function validTag(t, side, kind, dt, next, r) {
  if (!record(t, ['x', 'y', 'enemyId'])) return false;
  if (kind === 'tag') {
    if (!number(t.x, side ? 224 : 42, side ? 318 : 136) || !number(t.y, 40, ARENA.fenceY - 12)) return false;
    if (t.enemyId !== null) return typeof t.enemyId === 'string' && /^e[1-9][0-9]{0,14}$/.test(t.enemyId)
      && Number(t.enemyId.slice(1)) < next;
  }
  const offset = kind === 'sweep' ? sweep(r, dt) : 0;
  return t.enemyId === null && t.y === 185 && close(t.x, side ? 276 - offset : 84 + offset);
}

function validEvent(r, s) {
  const event = r.last;
  const item = r.picks.at(-1);
  if (!item) return event === null;
  if (!record(event, ['result', 'id', 'via', 'x', 'y', 'at', 'effect']) || !number(event.x, 0, ARENA.width)
    || !number(event.y, 0, ARENA.fenceY) || !close(event.at, item.to * STEP) || event.via !== item.via) return false;
  if (item.index < 0) return event.result === 'missed' && event.id === null && event.effect === null;
  if (event.id !== itemAt(r, r.picks.length - 1, item.index) || event.result !== 'taken') return false;
  const e = event.effect;
  if (!record(e, ['ammo', 'charge', 'cooldown', 'skills', 'heal', 'blocks'])
      || !integer(e.ammo, 0, 10000) || !number(e.charge, 0, (s.overdrive?.maxCharge || 100) * .3 + 1e-6)
      || !integer(e.skills, 0, 6) || !number(e.cooldown, 0, 2.5 * e.skills + 1e-6)
      || !number(e.heal, 0, Math.round((s.fence?.maxHp || 0) * .08)) || !integer(e.blocks, 0, 1)) return false;
  if (event.id === 'repair') return !e.ammo && !e.charge && !e.skills;
  return !e.heal && !e.blocks && (event.id === 'tech' ? !e.ammo : !e.skills);
}

export function validateRematchState(r, s) {
  if (r === undefined) return true;
  const cross = r?.pattern === 2;
  const keys = ['stage', 'runId', 'seed', 'picks', 'active', 'last', 'tick'];
  if (cross) keys.push('pattern');
  if (!record(r, keys) || (cross && r.stage < 30)
      || s?.trial || s?.endless || r.stage !== s?.stageNumber || s.runId !== r.runId || s.seed !== r.seed
      || !isRematchUnlocked(s.profileSnapshot, r.stage)
      || !integer(r.tick, 0, s.tick) || !Array.isArray(r.picks) || r.picks.length > total) return false;
  const wave = s.wave?.current;
  if (!integer(wave, 0, 20) || (wave > 1 && s.director?.nextWave !== wave)
      || (s.phase === 'victory' && (wave !== 20 || s.wave?.cleared !== 20
        || s.director?.done !== true || s.director?.queue?.length !== 0))) return false;
  const { kind } = getRematchSpec(r.stage);
  const duration = windowOf(kind);
  const hold = holdTime(kind);
  const uses = s.overdrive?.uses ?? 0;
  if (!integer(uses, 0, 1e12)) return false;
  let priorTick = 0, priorUses = 0;
  const pickKeys = ['index', 'from', 'to', 'uses', 'via'];
  if (cross) pickKeys.push('id');
  for (let i = 0; i < r.picks.length; i++) {
    const p = r.picks[i];
    if (!record(p, pickKeys) || wave < REMATCH_WAVES[i]
      || !integer(p.from, priorTick + 1, r.tick) || !integer(p.to, p.from, r.tick)
      || !integer(p.uses, priorUses, uses)) return false;
    const dt = (p.to - p.from) * STEP;
    if (dt > duration + STEP + 1e-8) return false;
    if (p.via === null) {
      if (p.index !== -1 || dt + 1e-8 < duration) return false;
    } else {
      if (!validSide(p.index) || (p.via !== 'aim' && p.via !== 'overdrive')) return false;
      if (p.via === 'aim' && dt + STEP + 1e-8 < (kind === 'link' ? hold * 2 : hold)) return false;
      if (kind === 'gate' && Math.floor((dt + 1e-8) / 1.8) % 2 !== p.index) return false;
    }
    if (cross && p.id !== (p.index < 0 ? null : itemAt(r, i, p.index))) return false;
    priorTick = p.to;
    priorUses = p.uses + Number(p.via === 'overdrive');
    if (priorUses > uses) return false;
  }
  if (!validEvent(r, s)) return false;
  const a = r.active;
  if (a === null) return true;
  const activeKeys = ['wave', 'at', 'tick', 'startUses', 'firstIndex', 'hold', 'tags'];
  if (cross) activeKeys.push('ids');
  if (!record(a, activeKeys)
      || r.picks.length === total || a.wave !== REMATCH_WAVES[r.picks.length] || a.wave > wave
      || !integer(a.tick, priorTick + 1, r.tick) || !close(a.at, a.tick * STEP)
      || !integer(a.startUses, priorUses, uses) || a.startUses !== uses
      || !Array.isArray(a.hold) || a.hold.length !== 2 || !a.hold.every(v => number(v, 0, hold))
      || (a.firstIndex !== null && (kind !== 'link' || !validSide(a.firstIndex)))
      || !Array.isArray(a.tags) || a.tags.length !== 2) return false;
  if (cross && (!Array.isArray(a.ids) || a.ids.length !== 2
      || a.ids[0] !== itemAt(r, r.picks.length, 0) || a.ids[1] !== itemAt(r, r.picks.length, 1))) return false;
  const dt = (r.tick - a.tick) * STEP;
  if (dt >= duration || a.hold[0] + a.hold[1] > dt + STEP + 1e-8
      || (a.firstIndex !== null && (dt + STEP + 1e-8 < hold || a.hold[a.firstIndex] > 0))) return false;
  return a.tags.every((t, i) => validTag(t, i, kind, dt, s.nextId, r));
}
