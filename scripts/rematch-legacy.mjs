// Import the earlier layout's archived saves without changing completed
// claims. Live offers are collected through ordinary engine controls.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  prepare, togglePause, step, exportRun, setManualAim, claimEliteRoulette, chooseDraft,
} from '../src/engine.js';
import { getRematchStatus } from '../src/systems/rematch.js';
import { settleRun } from '../src/systems/progression.js';
import { validateRun, importSave } from '../src/storage.js';

const args = Object.fromEntries(process.argv.slice(2).map(s => s.replace(/^--/, '').split('=')));
if (!args.fixtures || !args.out) throw Error('Supply --fixtures=<old saves> and --out=<report folder>');
const out = resolve(args.out);
mkdirSync(out, { recursive: true });
const store = new Map();
const memory = {
  getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k),
};
const rows = [];
for (const file of readdirSync(args.fixtures).filter(name => name.endsWith('.json') && name !== 'index.json')) {
  const bytes = readFileSync(resolve(args.fixtures, file), 'utf8');
  const load = importSave(bytes, memory);
  assert.ok(load.ok, file + ' ' + load.reason);
  const before = getRematchStatus(load.run);
  const entry = { file, stage: load.run?.stageNumber, phase: load.run?.phase, live: !!before?.active };
  if (before) assert.equal(before.pattern, args.layout === '2' && before.stage >= 30 ? 2 : 1);
  if (before?.active) {
    const s = prepare(load.run);
    togglePause(s, false);
    for (let i = 0; i < 600 && getRematchStatus(s).saved === before.saved; ++i) {
      if (s.eliteRoulette && !s.eliteRoulette.resolved) assert.ok(claimEliteRoulette(s).ok);
      if (s.phase === 'draft') {
        assert.ok(chooseDraft(s, 0).ok);
        continue;
      }
      const a = getRematchStatus(s).active;
      assert.ok(a);
      const choice = a.offers[a.suggestedIndex ?? a.offers.findIndex(x => x.ready)];
      setManualAim(s, true, choice.x, choice.y);
      step(s);
    }
    const after = getRematchStatus(s);
    assert.equal(after.saved, before.saved + 1);
    assert.equal(after.pattern, before.pattern);
    if (before.active.firstIndex !== null) assert.equal(after.last.id, before.active.offers[before.active.firstIndex].id);
    assert.ok(validateRun(exportRun(s)).ok);
    entry.taken = after.last.id;
  } else if (load.run?.settlement) {
    const text = JSON.stringify(load.profile);
    const result = settleRun(load.profile, load.run);
    assert.equal(JSON.stringify(load.profile), text);
    assert.ok(result.rematch?.claimed);
    entry.receipt = result.rematch.gemId;
  }
  rows.push(entry);
}
writeFileSync(resolve(out, args.layout === '2' ? 'current.json' : 'legacy.json'), JSON.stringify(rows));
console.log('saves', rows.length, 'resumed', rows.filter(x => x.taken).length, 'duplicate checks', rows.filter(x => x.receipt).length);
