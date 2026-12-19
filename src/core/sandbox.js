/* =============================================================================
   SANDBOX: shared Web Worker runner with blob URLs, generation guard, timeout,
   keep-alive handoff (for live canvas tools), and unavailable/error callbacks.
   Workers may ask DevHub for things through 'host-call' messages (secrets,
   the network); the time budget pauses while such a call is pending. A
   'partial' message is a result to show before the final one.
   ============================================================================= */

/**
 * Answers one 'host-call' message from a worker. hostCall(method, args) returns a promise;
 * onStart/onEnd let the caller pause and resume its time budget.
 */
export function answerHostCall(w, data, hostCall, { onStart, onEnd, isCurrent = () => true } = {}) {
  onStart?.();
  Promise.resolve()
    .then(() => {
      if (typeof hostCall !== 'function') throw new Error('This tool cannot call DevHub here');
      return hostCall(String(data.method || ''), Array.isArray(data.args) ? data.args : []);
    })
    .then(
      value => ({ type: 'host-result', id: data.id, ok: true, value }),
      err => ({ type: 'host-result', id: data.id, ok: false, error: (err && err.message) || String(err) }),
    )
    .then(msg => {
      onEnd?.();
      if (!isCurrent()) return;
      try {
        w.postMessage(msg);
      } catch (e) {
        // The answer could not be cloned (a value a worker can't receive): report it instead.
        try {
          w.postMessage({
            type: 'host-result',
            id: data.id,
            ok: false,
            error: 'DevHub returned a value the script cannot receive',
          });
        } catch (_) {}
      }
    });
}

export function createSandbox({ source = '', timeoutMs = 1500, reuseUrl = false, workerFactory } = {}) {
  let activeWorker = null;
  let activeUrl = null;
  let cachedUrl = null;
  let timer = null;
  let gen = 0;

  const stopTimer = () => {
    clearTimeout(timer);
    timer = null;
  };

  const cleanup = () => {
    stopTimer();
    if (activeWorker) {
      try {
        activeWorker.onmessage = null;
        activeWorker.onerror = null;
        activeWorker.terminate();
      } catch (e) {}
      activeWorker = null;
    }
    if (activeUrl && activeUrl !== cachedUrl) {
      try {
        URL.revokeObjectURL(activeUrl);
      } catch (e) {}
    }
    activeUrl = null;
  };

  return {
    cancel() {
      gen++;
      cleanup();
    },
    dispose() {
      gen++;
      cleanup();
      if (cachedUrl) {
        try {
          URL.revokeObjectURL(cachedUrl);
        } catch (e) {}
        cachedUrl = null;
      }
    },
    run(payload, opts = {}) {
      const {
        source: runSource = source,
        timeoutMs: runTimeoutMs = timeoutMs,
        onMessage,
        onError,
        onTimeout,
        onUnavailable,
        keepAlive,
        onHostCall,
        onPartial,
      } = opts;
      const my = ++gen;
      cleanup();
      let budget = runTimeoutMs;
      let startedAt = 0;
      let pendingCalls = 0;
      const startTimer = () => {
        stopTimer();
        startedAt = Date.now();
        timer = setTimeout(
          () => {
            if (my !== gen) return;
            cleanup();
            onTimeout?.();
          },
          Math.max(0, budget),
        );
      };
      const pause = () => {
        if (pendingCalls++ === 0 && timer) {
          budget -= Date.now() - startedAt;
          stopTimer();
        }
      };
      const resume = () => {
        if (--pendingCalls === 0 && my === gen && activeWorker) startTimer();
      };

      if (!workerFactory && (typeof Worker === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL)) {
        onUnavailable?.();
        return;
      }

      let w;
      try {
        if (workerFactory) {
          w = workerFactory(runSource);
        } else {
          if (reuseUrl) {
            cachedUrl = cachedUrl || URL.createObjectURL(new Blob([runSource], { type: 'text/javascript' }));
            activeUrl = cachedUrl;
          } else {
            activeUrl = URL.createObjectURL(new Blob([runSource], { type: 'text/javascript' }));
          }
          w = new Worker(activeUrl);
        }
      } catch (e) {
        cleanup();
        onError?.(e);
        return;
      }

      if (!w) {
        cleanup();
        onUnavailable?.();
        return;
      }

      activeWorker = w;
      w.onmessage = ev => {
        if (my !== gen) return;
        const data = ev && ev.data !== undefined ? ev.data : {};
        if (data && data.type === 'host-call') {
          answerHostCall(w, data, onHostCall, { onStart: pause, onEnd: resume, isCurrent: () => my === gen });
          return;
        }
        // A result to show while the script keeps running (helpers.show).
        if (data && data.type === 'partial') {
          onPartial?.(data.res);
          return;
        }
        if (keepAlive && keepAlive(data, { worker: w, isCurrent: () => my === gen, stop: cleanup })) {
          stopTimer();
          return;
        }
        cleanup();
        onMessage?.(data);
      };
      w.onerror = ev => {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (my !== gen) return;
        cleanup();
        onError?.(ev);
      };
      startTimer();

      try {
        w.postMessage(payload);
      } catch (e) {
        if (my !== gen) return;
        cleanup();
        onError?.(e);
      }
    },
  };
}
