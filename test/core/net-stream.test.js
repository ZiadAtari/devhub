import { describe, it, expect } from 'vitest';
import { makeStreamReader } from '../../src/core/net-stream.js';

// A reader over fixed pieces; records whether cancel() was called.
function reader(pieces) {
  const queue = pieces.slice();
  const state = { cancelled: false };
  const r = makeStreamReader(
    async () => (queue.length ? { text: queue.shift(), done: queue.length === 0 } : { text: '', done: true }),
    async () => void (state.cancelled = true),
  );
  return Object.assign(r, { state });
}
const all = async it => {
  const out = [];
  for await (const x of it) out.push(x);
  return out;
};

describe('makeStreamReader', () => {
  it('reads text and chunks', async () => {
    expect(await reader(['a', 'b', 'c']).text()).toBe('abc');
    expect(await all(reader(['a', 'b']).chunks())).toEqual(['a', 'b']);
  });

  it('splits lines across pieces and line endings', async () => {
    expect(await all(reader(['one\r', '\ntwo\nthr', 'ee\rfour']).lines())).toEqual(['one', 'two', 'three', 'four']);
  });

  it('parses server-sent events', async () => {
    const src = [
      ': comment\n',
      'event: delta\ndata: {"a":',
      '1}\nid: 7\n\n',
      'data: line 1\ndata:line 2\n\n',
      'data: [DONE]',
    ];
    expect(await all(reader(src).events())).toEqual([
      { event: 'delta', data: '{"a":1}', id: '7' },
      // The last event id carries over, as in EventSource.
      { event: 'message', data: 'line 1\nline 2', id: '7' },
      { event: 'message', data: '[DONE]', id: '7' },
    ]);
  });

  it('cancels the download when the reader stops early, and reads only once', async () => {
    const r = reader(['a', 'b', 'c']);
    for await (const piece of r.chunks()) if (piece === 'a') break;
    expect(r.state.cancelled).toBe(true);
    await expect(r.text()).rejects.toThrow(/already/);
    const done = reader(['x']);
    await done.text();
    await done.cancel();
    expect(done.state.cancelled).toBe(false);
  });
});
