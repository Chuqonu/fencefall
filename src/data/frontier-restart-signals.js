/** Read-only combat data for both renderers. The truck is an ally, never a target. */
export const RESCUE_START_Y = 462;
export const RESCUE_EXIT_Y = 96;
export const RESCUE_FLASH = .32;
export const RESCUE_REPAIR = .6;

export function readRescue(state) {
  const f = state?.systems?.frontier;
  const truck = f?.truck;
  if (state?.endless || f?.rule !== 'rescue' || !truck?.ally) return null;
  const hook = f.hook;
  const target = hook ? state.enemies?.find(e => e.id === hook.id && !e.dead && e.hp > 0) : null;
  const hazard = f.hazard ? state.enemies?.find(e => e.id === f.hazard.id && !e.dead && e.hp > 0) : null;
  return { truck, target: target ?? null, hook: target ? hook : null, hazard: hazard ?? null };
}

/** If the carrier falls, the charged lens remains at its last position. */
export function readRefraction(state) {
  const f = state?.systems?.frontier;
  if (state?.endless || f?.rule !== 'refraction') return null;
  const lens = f.lens;
  const rays = f.rays || [];
  if (!lens && !rays.length) return null;
  const actor = id => id && state.enemies?.find(e => e.id === id && !e.dead && e.hp > 0 && !e.burrowed && e.y >= 0);
  return { lens, crystal: actor(lens?.id) || null, target: actor(lens?.targetId) || null, rays };
}

export const GATE_XS = Object.freeze([72, 288]);
export const GATE_Y = 300;
export const GATE_RADIUS = 45;
export const MINE_START = 70;
export const BACKWASH_SPAN = .85;

export function readSluice(state) {
  const f = state?.systems?.frontier;
  const m = f?.mine;
  if (!m || state.endless || f.rule !== 'sluice') return null;
  return {
    mine: m, side: m.side, flow: f.flow, input: m.input, gateX: GATE_XS[Number(m.side > 0)],
    gateY: GATE_Y, radius: GATE_RADIUS, remaining: Math.max(0, m.until - state.time),
    reversing: m.locked ? 0 : Math.max(0, m.reverseAt - state.time),
    surge: !m.locked && m.reverseAt > 0 && state.time >= m.reverseAt && state.time < m.reverseAt + BACKWASH_SPAN,
  };
}

export function readSluiceSplash(state) {
  const f = state?.systems?.frontier;
  return !state?.endless && f?.rule === 'sluice' && f.splash?.until > state.time ? f.splash : null;
}

export const POD_CAPTURE_TIME = .4;
export const POD_GUIDE_TIME = .18;
export const POD_LOCK_TIME = .48;
export const POD_BLAST_RADIUS = 70;

export function readAirlift(state) {
  const f = state?.systems?.frontier;
  if (state?.endless || f?.rule !== 'airlift') return null;
  const pod = f.pod || null;
  const burst = f.burst?.until > state.time ? f.burst : null;
  if (!pod && !burst) return null;
  const carrier = pod?.phase === 'lift' && state.enemies?.find(e => e.id === pod.carrierId && !e.dead && e.hp > 0);
  return {
    carrier: carrier || null, pod, burst,
    captureRatio: pod?.armed ? 1 : Math.min(1, Math.max(0, pod?.jam || 0) / POD_CAPTURE_TIME),
    guideRatio: Math.min(1, Math.max(0, pod?.guide || 0) / POD_GUIDE_TIME),
    landingLocked: pod?.phase === 'drop' && pod.until - state.time <= POD_LOCK_TIME,
  };
}

export const SCRAP_RANGE = 106;
export const SCRAP_BLAST = 68;

export function readSalvage(state) {
  const f = state?.systems?.frontier;
  if (state?.endless || f?.rule !== 'salvage') return null;
  const scraps = f.scraps || [];
  const magnet = f.magnet || null;
  const flash = f.flash?.until > state.time ? f.flash : null;
  if (!scraps.length && !magnet && !flash) return null;
  const carrier = magnet && state.enemies?.find(e => e.id === magnet.id && !e.dead && e.hp > 0);
  return { scraps, carrier: carrier || null, magnet, flash };
}

export const TRAIN_WIDTH = 104;
export const TRAIN_DEPTH = 96;
export const COUPLING_RADIUS = 37;
export const SWITCH_RADIUS = 42;
export const SWITCH_Y = 286;
export const SWITCH_XS = Object.freeze([72, 288]);

export function switchRole(stage, wave, side) {
  const ramSide = (stage + wave) % 2 ? -1 : 1;
  return side === ramSide ? 'ram' : 'gun';
}

export function readTurnout(state) {
  const f = state?.systems?.frontier;
  const control = f?.turnout;
  if (state?.endless || f?.rule !== 'fortress' || !control) return [];
  return SWITCH_XS.map((x, i) => {
    const side = i ? 1 : -1;
    const role = switchRole(state.stageNumber, control.wave, side);
    return {
      id: 'switch-' + role, x, y: SWITCH_Y, role,
      hold: control.focus === side ? control.hold : 0,
      selected: control.choice === role,
    };
  });
}

export function couplingPoint(engine, wagon) {
  return { x: (engine.x + wagon.x) / 2, y: (engine.y + wagon.y) / 2 };
}

export function readFortress(state) {
  const f = state?.systems?.frontier;
  if (state?.endless || f?.rule !== 'fortress') return null;
  const train = f.train || null;
  const flash = f.railFlash?.until > state.time ? f.railFlash : null;
  if (!train && !flash && !f.turnout) return null;
  const actor = id => state.enemies?.find(e => e.id === id && e.hp > 0 && !e.dead) || null;
  const engine = train && actor(train.id);
  const result = { train, engine, ram: null, gun: null, links: [], switches: readTurnout(state), flash };
  if (engine) for (const module of train.wings || []) {
    if (module.status !== 'linked') continue;
    const wagon = actor(module.id);
    if (!wagon) continue;
    result[module.role] = wagon;
    if (engine.y < 0 || wagon.y < 0) continue;
    result.links.push({
      id: 'coupling-' + wagon.id, role: module.role, ...couplingPoint(engine, wagon),
      prevX: ((engine.prevX ?? engine.x) + (wagon.prevX ?? wagon.x)) / 2,
      prevY: ((engine.prevY ?? engine.y) + (wagon.prevY ?? wagon.y)) / 2,
      active: module.role === train.action, hold: module.hold, progress: module.hits / module.need,
    });
  }
  return result;
}

/** Compact world-space view of the current mission's nonstandard map pins. */
export function getFrontierMarkers(state) {
  const f = state?.systems?.frontier;
  const markers = [];
  if (state?.endless || !f) return markers;
  const add = (actor, kind) => {
    if (!actor || markers.length >= 6) return;
    const { id, x, y } = actor;
    if (!id || !Number.isFinite(x) || !Number.isFinite(y) || y < 0) return;
    if (markers.some(m => m.id === id)) return;
    markers.push({ id, x, y, kind });
  };
  if (f.rule === 'fortress' && (f.train || f.turnout)) {
    const rig = readFortress(state);
    for (const point of rig.switches) add(point, point.selected ? 'ally' : 'objective');
    for (const link of rig.links) add(link, link.active ? 'target' : 'objective');
  }
  if (f.rule === 'salvage') {
    add(f.magnet, 'objective');
    for (const piece of f.scraps || []) add(piece, 'target');
  }
  if (f.rule === 'airlift' && f.pod) {
    const { carrier, pod } = readAirlift(state);
    add(carrier || pod, 'target');
    if (pod.phase === 'drop') add({ id: 'landing-pad', x: pod.targetX, y: pod.targetY }, 'objective');
  }
  if (f.rule === 'sluice' && f.mine) {
    const gate = readSluice(state);
    add(f.mine, 'target');
    add({ id: 'lit-net', x: gate.gateX, y: gate.gateY }, 'objective');
  }
  if (f.rule === 'rescue' && f.truck?.ally && f.truck.hp > 0) add(f.truck, 'ally');
  if (f.rule === 'refraction' && f.lens) {
    const beam = readRefraction(state);
    add(beam.crystal || f.lens, beam.crystal ? 'target' : 'objective');
    add(beam.target, 'objective');
  }
  for (const e of state.enemies || []) {
    if (markers.length >= 6) break;
    if (e?.frontierPriority && !e.dead && !e.burrowed && e.hp > 0) add(e, 'target');
  }
  return markers;
}
