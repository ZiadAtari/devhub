/* =============================================================================
   TOOL WORKER: CSP-safe sandboxed `blob:` Web Worker runner for custom script
   tools. Embeds user code in an ephemeral Blob (no eval/new Function so
   strict CSP without 'unsafe-eval' stays intact) and enforces a hard timeout.
   ============================================================================= */

export const SCRIPT_TIMEOUT_MS = 2000;
export const MAX_SCRIPT_INPUT_CHARS = 2000000;

const SANDBOX_PREFIX = `'use strict';
for (const __k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'navigator']) {
  try {
    Object.defineProperty(self, __k, {
      value: () => { throw new Error(__k + ' is disabled in DevHub script sandbox'); },
      configurable: false,
      writable: false,
    });
  } catch (_) {}
}
const __helpers = {
  lines: s => String(s ?? '').split(/\\r?\\n/),
  parseJson: s => JSON.parse(String(s ?? '')),
  prettyJson: v => JSON.stringify(v, null, 2),
  urlEncode: s => encodeURIComponent(String(s ?? '')),
  urlDecode: s => decodeURIComponent(String(s ?? '')),
  b64Encode: s => {
    const b = new TextEncoder().encode(String(s ?? ''));
    let o = '';
    for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(o);
  },
  b64Decode: s => {
    const c = String(s ?? '').replace(/\\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(c + '='.repeat((4 - (c.length % 4)) % 4));
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  },
};
const __runUser = function(input, params, helpers) {
`;

const SANDBOX_SUFFIX = `
};
self.onmessage = async function(ev) {
  const { input, params } = ev.data || {};
  try {
    const res = await __runUser(input, params || {}, __helpers);
    self.postMessage({ ok: true, res });
  } catch (err) {
    self.postMessage({ ok: false, error: err && err.message ? err.message : String(err) });
  }
};
`;

export function normalizeScriptResult(res) {
  if (res === undefined || res === null) return { kind: 'text', output: '' };
  if (typeof res === 'string' || typeof res === 'number' || typeof res === 'boolean') {
    return { kind: 'text', output: String(res) };
  }
  if (typeof res === 'object' && !Array.isArray(res)) {
    if (typeof res.error === 'string' && res.error) {
      return { kind: 'error', error: res.error };
    }
    if (Array.isArray(res.kv)) {
      return {
        kind: 'kv',
        kv: res.kv
          .filter(pair => Array.isArray(pair) && pair.length >= 2)
          .map(([k, v]) => [String(k), String(v ?? '')]),
      };
    }
    if (res.table && Array.isArray(res.table.cols) && Array.isArray(res.table.rows)) {
      return {
        kind: 'table',
        table: {
          cols: res.table.cols.map(c => String(c)),
          rows: res.table.rows.map(r => (Array.isArray(r) ? r.map(c => String(c ?? '')) : [String(r ?? '')])),
        },
      };
    }
    if (Array.isArray(res.findings)) {
      return {
        kind: 'findings',
        findings: res.findings.map(f => ({
          level: ['err', 'warn', 'ok', 'info'].includes(f?.level) ? f.level : 'info',
          msg: String(f?.msg ?? f ?? ''),
        })),
      };
    }
    if ('output' in res) {
      const out = typeof res.output === 'string' ? res.output : JSON.stringify(res.output, null, 2);
      return { kind: res.lang === 'json' ? 'json' : 'text', output: out };
    }
  }
  try {
    return { kind: 'json', output: JSON.stringify(res, null, 2) };
  } catch (e) {
    return { kind: 'text', output: String(res) };
  }
}

export function buildWorkerSource(code) {
  return `${SANDBOX_PREFIX}\n${String(code || '')}\n${SANDBOX_SUFFIX}`;
}

export function createScriptRunner({ timeoutMs = SCRIPT_TIMEOUT_MS, workerFactory } = {}) {
  let activeWorker = null;
  let activeUrl = null;
  let timer = null;
  let gen = 0;

  const cleanup = () => {
    clearTimeout(timer);
    timer = null;
    if (activeWorker) {
      try {
        activeWorker.terminate();
      } catch (e) {}
      activeWorker = null;
    }
    if (activeUrl) {
      try {
        URL.revokeObjectURL(activeUrl);
      } catch (e) {}
      activeUrl = null;
    }
  };

  return {
    cancel() {
      gen++;
      cleanup();
    },
    run({ code, input, params }, done) {
      const my = ++gen;
      cleanup();

      const text = String(input ?? '');
      if (text.length > MAX_SCRIPT_INPUT_CHARS) {
        done({
          kind: 'error',
          error: `Input exceeds ${MAX_SCRIPT_INPUT_CHARS.toLocaleString()} character limit`,
          ms: 0,
        });
        return;
      }
      if (!workerFactory && (typeof Worker === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL)) {
        done({ kind: 'error', error: 'Web Workers are unavailable in this environment', ms: 0 });
        return;
      }

      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = () =>
        Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));

      let w;
      try {
        if (workerFactory) {
          w = workerFactory(buildWorkerSource(code));
        } else {
          const blob = new Blob([buildWorkerSource(code)], { type: 'text/javascript' });
          activeUrl = URL.createObjectURL(blob);
          w = new Worker(activeUrl);
        }
      } catch (e) {
        cleanup();
        done({ kind: 'error', error: e && e.message ? e.message : 'Failed to start sandboxed worker', ms: elapsed() });
        return;
      }

      activeWorker = w;
      w.onmessage = ev => {
        if (my !== gen) return;
        const ms = elapsed();
        cleanup();
        const data = ev && ev.data ? ev.data : {};
        if (!data.ok) {
          done({ kind: 'error', error: data.error || 'Script failed', ms });
          return;
        }
        done({ ...normalizeScriptResult(data.res), ms });
      };
      w.onerror = ev => {
        if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
        if (my !== gen) return;
        const ms = elapsed();
        cleanup();
        done({ kind: 'error', error: (ev && ev.message) || 'Script syntax or runtime error', ms });
      };
      timer = setTimeout(() => {
        if (my !== gen) return;
        const ms = elapsed();
        cleanup();
        done({ kind: 'error', timeout: true, error: `Script timed out after ${timeoutMs} ms`, ms });
      }, timeoutMs);

      try {
        w.postMessage({ input: text, params: params || {} });
      } catch (e) {
        if (my !== gen) return;
        const ms = elapsed();
        cleanup();
        done({ kind: 'error', error: e && e.message ? e.message : 'Failed to post input to worker', ms });
      }
    },
  };
}
