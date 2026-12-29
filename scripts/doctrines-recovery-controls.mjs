// Input policy for earned-profile replays. Use visible scene markers, sample
// at 5 Hz of simulation time and allow at least 400ms to react to a new
// signal. No direct modification of a wave, enemy or encounter counter.
import { setManualAim, setTargeting, triggerOverdrive } from '../src/engine.js';
import {
  readRescue, readRefraction, readSluice, readAirlift, readSalvage, readFortress,
} from '../src/data/frontier-restart-signals.js';
import { largestChain } from '../src/systems/frontier-salvage.js';

function group(s, pod) {
  const actors = s.enemies.filter(e => e.hp > 0 && !e.dead && !e.burrowed && e.y >= 0);
  let best = null, score = -1;
  for (const actor of actors) {
    let count = 0;
    for (const other of actors) {
      if ((other.x - actor.x) ** 2 + (other.y - actor.y) ** 2 < pod.blastRadius ** 2) ++count;
    }
    // Prefer the cluster closest to the wall on ties.
    if (count > score || (count === score && actor.y > best.y)) {
      score = count;
      best = actor;
    }
  }
  return best;
}

function intent(s) {
  const f = s.systems.frontier;
  const time = s.time;
  switch (f?.rule) {
    case 'rescue': {
      const marker = readRescue(s);
      const target = marker?.target || marker?.hazard;
      if (!target) return;
      const saveForClaw = s.trial && f.wave >= 16 && !marker.hook?.crab;
      return { key: target.id, target, boost: !saveForClaw };
    }
    case 'refraction': {
      const light = readRefraction(s);
      if (!light?.lens) return;
      const { lens, crystal, target } = light;
      return {
        key: lens.at, target: (lens.chargeAt ? target : crystal) || crystal || target || lens,
        boost: !lens.strong,
      };
    }
    case 'sluice': {
      const gate = readSluice(s);
      if (!gate || gate.mine.locked) return;
      const boost = s.overdrive.uses < 2 && gate.remaining < 1 && Math.abs(gate.mine.x - gate.gateX) > gate.radius;
      return { key: gate.mine.at, target: { x: gate.gateX, y: gate.gateY }, boost };
    }
    case 'airlift': {
      const { pod, carrier } = readAirlift(s) || {};
      if (!pod) return;
      if (pod.phase === 'lift') return { key: pod.id, target: carrier || pod };
      const target = pod.armed ? group(s, pod) : pod;
      return { key: pod.id, target, boost: !pod.armed };
    }
    case 'salvage': {
      const metal = readSalvage(s);
      if (!metal?.magnet || !metal.scraps.length) return;
      const { scraps, magnet } = metal;
      const chain = largestChain(scraps);
      const members = scraps.filter((q, i) => chain & (1 << i));
      const remaining = magnet.until - time;
      return {
        key: magnet.at, target: members.length >= 3 || remaining < 1.8 ? members[0] : null,
        boost: remaining < .85 && members.length < 3,
      };
    }
    case 'fortress': {
      const scene = readFortress(s);
      if (!scene) return;
      if (!f.turnout?.choice && scene.switches.length) {
        const role = f.turnout.wave % 10 ? 'ram' : 'gun';
        return { key: f.turnout.at, target: scene.switches.find(x => x.role === role) };
      }
      const link = scene.links.find(x => x.active);
      if (link) return { key: link.id, target: link, boost: scene.train.until - time < 1.8 };
      return;
    }
  }
}

export function signalController() {
  let key, since = 0;
  return s => {
    if (s.tick % 12) return;
    const action = intent(s);
    if (action?.key !== key) {
      key = action?.key;
      since = s.time;
    }
    const reacted = s.time - since + 1e-8 >= .4;
    const target = reacted && action?.target;
    if (target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      setManualAim(s, true, target.x, target.y);
    } else {
      setManualAim(s, false);
      setTargeting(s, 'priority');
    }
    const od = s.overdrive;
    if (reacted && action?.boost && od.charge >= od.maxCharge && od.activeTimer <= 0) {
      if (!triggerOverdrive(s).ok) throw Error('Rejected boost at ' + s.stageNumber + '/' + s.tick);
    }
  };
}
