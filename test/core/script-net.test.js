import { describe, it, expect, vi } from 'vitest';
import vm from 'node:vm';
import { buildWorkerSource, createScriptRunner, normalizeScriptResult } from '../../src/core/tool-worker.js';
import { createSandbox } from '../../src/core/sandbox.js';

// Runs a script tool's worker source in a VM context. hostCall answers its DevHub calls; posts are collected.
function runWorker(code, hostCall, input = '') {
  const posts = [];
  let done;
  const finished = new Promise(r => (done = r));
  const self = {
    postMessage(msg) {
      if (msg && msg.type === 'host-call') {
        Promise.resolve()
          .then(() => hostCall(msg.method, msg.args))
          .then(
            value => self.onmessage({ data: { type: 'host-result', id: msg.id, ok: true, value } }),
            err => self.onmessage({ data: { type: 'host-result', id: msg.id, ok: false, error: err.message } }),
          );
        return;
      }
      posts.push(msg);
      if (msg.type !== 'partial') done(msg);
    },
  };
  const ctx = vm.createContext({ self, setTimeout, clearTimeout, TextEncoder, TextDecoder, btoa, atob, console });
  vm.runInContext(buildWorkerSource(code), ctx);
  self.onmessage({ data: { input, params: {} } });
  return { posts, finished };
}

// A DevHub stand-in that answers one streamed request with fixed pieces.
function streamHost(pieces) {
  const queue = pieces.slice();
  const calls = [];
  return {
    calls,
    call: async (method, args) => {
      calls.push(method);
      if (method === 'net.request') return { ok: true, status: 200, headers: {}, body: null, stream: 1 };
      if (method === 'net.read') return { text: queue.shift() || '', done: queue.length === 0 };
      if (method === 'net.cancel') return true;
      throw new Error('unexpected ' + method);
    },
  };
}

describe('helpers.net streams in the script worker', () => {
  it('reads server-sent events through net.read', async () => {
    const host = streamHost(['data: {"t":"Hel', 'lo"}\n\ndata: {"t":" there"}\n\n', 'data: [DONE]\n\n']);
    const { finished } = runWorker(
      `return (async () => {
        const res = await helpers.net.post('https://api.example.com/chat', {}, { stream: true });
        let out = '';
        for await (const ev of res.events()) {
          if (ev.data === '[DONE]') break;
          out += JSON.parse(ev.data).t;
        }
        return out;
      })();`,
      host.call,
    );
    expect((await finished).res).toBe('Hello there');
    expect(host.calls.filter(m => m === 'net.read')).toHaveLength(3);
  });

  it('cancels the stream when the script stops reading early', async () => {
    const host = streamHost(['a', 'b', 'c', 'd']);
    const { finished } = runWorker(
      `return (async () => {
        const res = await helpers.net.get('https://api.example.com/', { stream: true });
        for await (const piece of res.chunks()) return piece;
      })();`,
      host.call,
    );
    expect((await finished).res).toBe('a');
    expect(host.calls).toContain('net.cancel');
  });

  it('shows partial results with helpers.show, then the final one', async () => {
    const host = streamHost(['x', 'y']);
    const { posts, finished } = runWorker(
      `return (async () => {
        helpers.show({ markdown: '…' });
        await new Promise(r => setTimeout(r, 80));
        const res = await helpers.net.get('https://api.example.com/', { stream: true });
        return { markdown: await res.text() };
      })();`,
      host.call,
    );
    expect((await finished).res).toEqual({ markdown: 'xy' });
    expect(posts.filter(p => p.type === 'partial').map(p => p.res)).toEqual([{ markdown: '…' }]);
  });
});

describe('partial results', () => {
  it('normalizes a markdown result', () => {
    expect(normalizeScriptResult({ markdown: '# Hi' })).toEqual({ kind: 'markdown', output: '# Hi' });
  });

  it('sandbox passes partial messages on without ending the run', () => {
    const w = { posted: [], postMessage: m => w.posted.push(m), terminate: vi.fn() };
    const sb = createSandbox({ source: 'x', workerFactory: () => w });
    const onPartial = vi.fn();
    const onMessage = vi.fn();
    sb.run({}, { onPartial, onMessage });
    w.onmessage({ data: { type: 'partial', res: 'half' } });
    expect(onPartial).toHaveBeenCalledWith('half');
    expect(w.terminate).not.toHaveBeenCalled();
    w.onmessage({ data: { ok: true, res: 'all' } });
    expect(onMessage).toHaveBeenCalledWith({ ok: true, res: 'all' });
  });

  it('the script runner hands partial results to its caller, marked as partial', () => {
    const w = { posted: [], postMessage: m => w.posted.push(m), terminate: vi.fn() };
    const runner = createScriptRunner({ workerFactory: () => w });
    const partials = [];
    const done = vi.fn();
    runner.run({ code: 'x', input: '' }, done, r => partials.push(r));
    w.onmessage({ data: { type: 'partial', res: { markdown: 'a' } } });
    w.onmessage({ data: { ok: true, res: { markdown: 'ab' } } });
    expect(partials).toEqual([{ kind: 'markdown', output: 'a', partial: true }]);
    expect(done.mock.calls[0][0]).toMatchObject({ kind: 'markdown', output: 'ab' });
  });
});
