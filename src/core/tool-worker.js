/* =============================================================================
   TOOL WORKER: CSP-safe sandboxed `blob:` Web Worker runner for custom script
   tools. Embeds user code in an ephemeral Blob (no eval/new Function so
   strict CSP without 'unsafe-eval' stays intact) and enforces a hard timeout.
   ============================================================================= */

export const SCRIPT_TIMEOUT_MS = 2000;
export const MAX_SCRIPT_INPUT_CHARS = 2000000;
// Live (animated) script tools: each frame must come back within this budget or the worker is stopped.
export const LIVE_FRAME_TIMEOUT_MS = 1000;
export const MAX_CANVAS_PX = 2048;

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
  canvas: (w, h) => {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('OffscreenCanvas is not available in this browser');
    const c = (n, d) => Math.max(1, Math.min(${MAX_CANVAS_PX}, Math.round(Number(n) || d)));
    return new OffscreenCanvas(c(w, 320), c(h, 200));
  },
};
const __runUser = function(input, params, helpers) {
`;

const SANDBOX_SUFFIX = `
};
const __isCanvas = v => typeof OffscreenCanvas !== 'undefined' && v instanceof OffscreenCanvas;
const __clampDim = (n, d) => Math.max(16, Math.min(${MAX_CANVAS_PX}, Math.round(Number(n) || d)));
let __live = null;
let __liveCtx = null;
// Live results may hand back an OffscreenCanvas or a Blob to save, copy or keep; DevHub only ever sees a Blob.
const __toBlob = async (v, type) => {
  if (typeof Blob !== 'undefined' && v instanceof Blob) return v;
  if (__isCanvas(v)) {
    const t = ['image/png', 'image/jpeg', 'image/webp'].includes(type) ? type : 'image/png';
    return v.convertToBlob({ type: t, quality: 0.92 });
  }
  return null;
};
// Fonts a Style Pack bundles arrive as base64 bytes; add them to this worker's own font set.
const __addFonts = async list => {
  if (!Array.isArray(list) || typeof FontFace === 'undefined' || !self.fonts) return;
  await Promise.all(list.map(async f => {
    try {
      const bin = atob(String(f.data || ''));
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const face = new FontFace(String(f.family), u.buffer, { weight: String(f.weight || 'normal'), style: String(f.style || 'normal') });
      await face.load();
      self.fonts.add(face);
    } catch (_) {}
  }));
};
const __errMsg = err => (err && err.message ? err.message : String(err));
self.onmessage = async function(ev) {
  const msg = ev.data || {};
  if (msg.type === 'attach') {
    try {
      __liveCtx = msg.canvas.getContext(__live.context === 'webgl' || __live.context === 'webgl2' ? __live.context : '2d');
      if (!__liveCtx) throw new Error('Could not create a ' + (__live.context || '2d') + ' context');
      if (msg.info && msg.info.fonts) await __addFonts(msg.info.fonts);
      if (typeof __live.setup === 'function') await __live.setup(__liveCtx, msg.info || {});
      self.postMessage({ type: 'attached' });
    } catch (err) {
      self.postMessage({ type: 'live-error', error: __errMsg(err) });
    }
    return;
  }
  if (msg.type === 'frame') {
    try {
      if (msg.info && msg.info.fonts) await __addFonts(msg.info.fonts);
      const r = await __live.frame(__liveCtx, msg.info || {});
      const hud = typeof r === 'string' ? r : r && r.hud != null ? String(r.hud) : '';
      const done = { type: 'frame-done', hud: hud.slice(0, 300), stop: Boolean(r && r.stop) };
      if (r && typeof r === 'object') {
        if (typeof r.cursor === 'string') done.cursor = r.cursor.slice(0, 40);
        if (r.download && typeof r.download === 'object') {
          const blob = await __toBlob(r.download.blob || r.download.canvas, r.download.type);
          if (blob) done.download = { name: String(r.download.name || ''), blob };
        }
        if (r.copy) {
          const blob = await __toBlob(r.copy.blob || r.copy.canvas || r.copy, 'image/png');
          if (blob) done.copy = blob;
        }
        if (r.keep !== undefined) done.keep = r.keep === null ? null : (await __toBlob(r.keep, 'image/png')) || null;
      }
      self.postMessage(done);
    } catch (err) {
      self.postMessage({ type: 'live-error', error: __errMsg(err) });
    }
    return;
  }
  const { input, params } = msg;
  try {
    let res = await __runUser(input, params || {}, __helpers);
    if (__isCanvas(res)) res = { canvas: res };
    if (res && typeof res === 'object' && __isCanvas(res.canvas)) {
      const bitmap = res.canvas.transferToImageBitmap();
      self.postMessage(
        { ok: true, res: { image: bitmap, caption: res.caption != null ? String(res.caption) : '', pixelated: Boolean(res.pixelated) } },
        [bitmap],
      );
      return;
    }
    if (res && typeof res === 'object' && res.live && typeof res.live === 'object' && typeof res.live.frame === 'function') {
      __live = res.live;
      self.postMessage({
        ok: true,
        res: {
          live: {
            width: __clampDim(__live.width, 480),
            height: __clampDim(__live.height, 300),
            fps: Math.max(1, Math.min(60, Math.round(Number(__live.fps) || 60))),
            pixelated: Boolean(__live.pixelated),
            wide: Boolean(__live.wide),
            caption: __live.caption != null ? String(__live.caption).slice(0, 300) : '',
          },
        },
      });
      return;
    }
    self.postMessage({ ok: true, res });
  } catch (err) {
    self.postMessage({ ok: false, error: __errMsg(err) });
  }
};
`;

export function normalizeScriptResult(res) {
  if (res === undefined || res === null) return { kind: 'text', output: '' };
  if (typeof res === 'string' || typeof res === 'number' || typeof res === 'boolean') {
    return { kind: 'text', output: String(res) };
  }
  if (typeof res === 'object' && !Array.isArray(res)) {
    if (res.image && typeof res.image === 'object') {
      return { kind: 'image', image: res.image, caption: String(res.caption ?? ''), pixelated: Boolean(res.pixelated) };
    }
    if (res.live && typeof res.live === 'object' && Number(res.live.width) > 0 && Number(res.live.height) > 0) {
      const { width, height, fps, pixelated, wide, caption } = res.live;
      return {
        kind: 'live',
        live: {
          width: +width,
          height: +height,
          fps: +fps || 60,
          pixelated: Boolean(pixelated),
          wide: Boolean(wide),
          caption: String(caption ?? ''),
        },
      };
    }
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

const isBlob = v => typeof Blob !== 'undefined' && v instanceof Blob;

// Drives a live script tool: attach a transferred OffscreenCanvas, then ask for one frame at a time.
// Only one request is in flight; a frame that overruns its budget stops the worker.
export function createLiveSession(w, isCurrent, stopWorker, frameTimeoutMs = LIVE_FRAME_TIMEOUT_MS) {
  let pending = null;
  let dead = false;
  let watchdog = null;
  const settle = (fn, val) => {
    clearTimeout(watchdog);
    watchdog = null;
    const p = pending;
    pending = null;
    if (p) p[fn](val);
  };
  const fail = msg => {
    if (dead) return;
    dead = true;
    stopWorker();
    settle('reject', new Error(msg));
  };
  const request = (message, transfer, kind) => {
    if (dead) return Promise.reject(new Error('Live session has stopped'));
    if (pending) return Promise.reject(new Error('A frame is already in flight'));
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      watchdog = setTimeout(
        () =>
          fail(
            kind === 'attach'
              ? `Live setup took longer than ${SCRIPT_TIMEOUT_MS} ms`
              : `A frame took longer than ${frameTimeoutMs} ms, so the script was stopped`,
          ),
        kind === 'attach' ? SCRIPT_TIMEOUT_MS : frameTimeoutMs,
      );
      try {
        w.postMessage(message, transfer || []);
      } catch (e) {
        fail(e && e.message ? e.message : 'Could not reach the script worker');
      }
    });
  };
  w.onmessage = ev => {
    if (!isCurrent() || dead) return;
    const data = (ev && ev.data) || {};
    if (data.type === 'live-error') fail(data.error || 'Live script failed');
    else if (data.type === 'attached') settle('resolve', {});
    else if (data.type === 'frame-done') {
      const out = { hud: data.hud || '', stop: Boolean(data.stop) };
      if (typeof data.cursor === 'string') out.cursor = data.cursor;
      if (data.download && isBlob(data.download.blob)) out.download = data.download;
      if (isBlob(data.copy)) out.copy = data.copy;
      if (data.keep === null || isBlob(data.keep)) out.keep = data.keep;
      settle('resolve', out);
    }
  };
  w.onerror = ev => {
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    fail((ev && ev.message) || 'Live script error');
  };
  return {
    attach: (canvas, info = {}) => request({ type: 'attach', canvas, info }, [canvas], 'attach'),
    frame: info => request({ type: 'frame', info }, null, 'frame'),
    get busy() {
      return Boolean(pending);
    },
    get stopped() {
      return dead;
    },
    stop() {
      if (dead) return;
      dead = true;
      settle('reject', new Error('Live session has stopped'));
      if (isCurrent()) stopWorker();
    },
  };
}

export function createScriptRunner({
  timeoutMs = SCRIPT_TIMEOUT_MS,
  frameTimeoutMs = LIVE_FRAME_TIMEOUT_MS,
  workerFactory,
} = {}) {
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
        const data = ev && ev.data ? ev.data : {};
        if (data.ok && data.res && data.res.live) {
          // Live tool: keep this worker running and hand the caller a session that drives its frames.
          clearTimeout(timer);
          timer = null;
          const res = normalizeScriptResult(data.res);
          if (res.kind === 'live') {
            done({ ...res, session: createLiveSession(w, () => my === gen, cleanup, frameTimeoutMs), ms });
            return;
          }
        }
        cleanup();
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
