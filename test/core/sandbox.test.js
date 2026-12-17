import { describe, it, expect, vi, afterEach } from 'vitest';
import { createSandbox } from '../../src/core/sandbox.js';

function makeFakeWorker() {
  const w = {
    posted: [],
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage(data) {
      w.posted.push(data);
    },
    terminate() {
      w.terminated = true;
    },
    reply(data) {
      w.onmessage?.({ data });
    },
    fail(err) {
      w.onerror?.(err);
    },
  };
  return w;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createSandbox shared worker runner', () => {
  it('delivers one-shot message and terminates the worker afterward', () => {
    const w = makeFakeWorker();
    const sb = createSandbox({ source: 'self.onmessage = () => {}', workerFactory: () => w });
    const onMessage = vi.fn();
    sb.run({ x: 1 }, { onMessage });
    expect(w.posted).toEqual([{ x: 1 }]);
    w.reply({ ok: true, value: 42 });
    expect(onMessage).toHaveBeenCalledWith({ ok: true, value: 42 });
    expect(w.terminated).toBe(true);
  });

  it('terminates stale generation workers and ignores late replies from them', () => {
    const workers = [];
    const sb = createSandbox({
      source: 'x',
      workerFactory: () => {
        const w = makeFakeWorker();
        workers.push(w);
        return w;
      },
    });
    const onMessage = vi.fn();
    sb.run({ run: 1 }, { onMessage });
    sb.run({ run: 2 }, { onMessage });
    expect(workers).toHaveLength(2);
    expect(workers[0].terminated).toBe(true);
    expect(workers[1].terminated).toBe(false);

    // Stale reply from first worker must be dropped
    workers[0].reply({ run: 1 });
    expect(onMessage).not.toHaveBeenCalled();

    workers[1].reply({ run: 2 });
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(onMessage).toHaveBeenCalledWith({ run: 2 });
  });

  it('terminates on timeout and invokes onTimeout cleanly', () => {
    vi.useFakeTimers();
    const w = makeFakeWorker();
    const sb = createSandbox({ source: 'x', timeoutMs: 250, workerFactory: () => w });
    const onMessage = vi.fn();
    const onTimeout = vi.fn();
    sb.run({ slow: true }, { onMessage, onTimeout });
    vi.advanceTimersByTime(251);
    expect(w.terminated).toBe(true);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    w.reply({ late: true });
    expect(onMessage).not.toHaveBeenCalled();
  });

  it('supports keep-alive worker handoff and explicit cancel/dispose', () => {
    vi.useFakeTimers();
    const w = makeFakeWorker();
    const sb = createSandbox({ source: 'x', timeoutMs: 200, workerFactory: () => w });
    let handoff = null;
    const onMessage = vi.fn();
    sb.run(
      { init: true },
      {
        onMessage,
        keepAlive(data, ctx) {
          handoff = { data, ctx };
          return true;
        },
      },
    );
    w.reply({ live: true });
    expect(w.terminated).toBe(false);
    expect(handoff.data).toEqual({ live: true });
    expect(handoff.ctx.isCurrent()).toBe(true);
    // Initial timeout must be cleared when keepAlive takes over
    vi.advanceTimersByTime(500);
    expect(w.terminated).toBe(false);
    expect(onMessage).not.toHaveBeenCalled();

    sb.dispose();
    expect(handoff.ctx.isCurrent()).toBe(false);
    expect(w.terminated).toBe(true);
  });

  it('handles unavailable Worker or factory error without uncaught exceptions', () => {
    const onUnavailable = vi.fn();
    const sbNull = createSandbox({ source: 'x', workerFactory: () => null });
    sbNull.run({ a: 1 }, { onUnavailable });
    expect(onUnavailable).toHaveBeenCalledTimes(1);

    const onError = vi.fn();
    const sbThrow = createSandbox({
      source: 'x',
      workerFactory: () => {
        throw new Error('CSP blocked');
      },
    });
    sbThrow.run({ a: 1 }, { onError });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toBe('CSP blocked');

    const w = makeFakeWorker();
    const onWorkerErr = vi.fn();
    const sbErr = createSandbox({ source: 'x', workerFactory: () => w });
    sbErr.run({ a: 1 }, { onError: onWorkerErr });
    w.fail(new Error('runtime crash'));
    expect(w.terminated).toBe(true);
    expect(onWorkerErr).toHaveBeenCalledTimes(1);
  });
});
