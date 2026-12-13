/* =============================================================================
   SANDBOX: shared Web Worker runner with blob URLs, generation guard, timeout,
   keep-alive handoff (for live canvas tools), and unavailable/error callbacks.
   ============================================================================= */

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
      } = opts;
      const my = ++gen;
      cleanup();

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
      timer = setTimeout(() => {
        if (my !== gen) return;
        cleanup();
        onTimeout?.();
      }, runTimeoutMs);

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
