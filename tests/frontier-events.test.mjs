import test from 'node:test';
import assert from 'node:assert/strict';
import { emit } from '../src/shared.js';
import { takeEvents } from '../src/engine.js';

function priorBehavior(events, row) {
  events.push(row);
  if (events.length <= 400) return events;
  const recent = events.slice(-399);
  const signal = events.find(e => e && ['victory', 'defeat', 'draft'].includes(e.type));
  if (signal && signal !== row && !recent.includes(signal)) recent.unshift(signal);
  return recent;
}

test('bounded visual bursts retain the exact previous 399-event tail and earliest phase signal', () => {
  const phase = ['draft', 'defeat', 'victory'];
  const visual = ['hit', 'popup', 'boss_warning', 'wall_hit'];
  for (const seed of [1, 17, 42, 8435, 12344321]) {
    const s = { time: 0, events: [] };
    let expected = [];
    for (let i = 0; i < 1475; i++) {
      const terminal = (seed + i * 41) % 401 === 0;
      const type = terminal ? phase[i % 3] : visual[i % 4];
      s.time = Math.floor(i / 140) / 60;
      emit(s, type, { id: i, time: -1, type: 'ignored' });
      expected = priorBehavior(expected, { id: i, time: s.time, type });
      assert.equal(s.events.length, expected.length);
      assert.ok(s.events.length <= 400);
      if (i % 64 === 0 || i >= 395 && i <= 404) assert.deepEqual(s.events, expected);
    }
    assert.deepEqual(takeEvents(s), expected);
    assert.equal(s.events.length, 0);
    emit(s, 'boss_spawn');
    assert.deepEqual(takeEvents(s), [{ type: 'boss_spawn', time: s.time }]);
  }
});

test('restored oversized event buffers protect the first decision once, even with duplicate references', () => {
  for (const first of ['draft', 'victory', 'defeat']) {
    const entries = Array.from({ length: 710 }, (_, id) => ({ id, type: 'hit', time: 0 }));
    const signal = { type: first, id: 0, time: 0 };
    entries[0] = null;
    entries[17] = signal;
    entries[18] = { type: 'defeat', id: 1, time: 0 };
    for (const repeated of [true, false]) {
      const s = { events: entries.slice(), time: 2 };
      if (repeated) s.events[660] = signal;
      const expected = priorBehavior(s.events.slice(), { type: 'victory', time: 2 });
      emit(s, 'victory');
      assert.equal(s.events.filter(e => e === signal).length, 1);
      assert.deepEqual(s.events, expected);
    }
  }
});
