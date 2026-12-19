/* =============================================================================
   TOOL WORKER: CSP-safe sandboxed `blob:` Web Worker runner for custom script
   tools. Embeds user code in an ephemeral Blob (no eval/new Function so
   strict CSP without 'unsafe-eval' stays intact) and enforces a hard timeout.
   ============================================================================= */

import { answerHostCall, createSandbox } from './sandbox.js';
import { makeStreamReader } from './net-stream.js';

export const SCRIPT_TIMEOUT_MS = 2000;
export const MAX_SCRIPT_INPUT_CHARS = 2000000;
// Live (animated) script tools: each frame must come back within this budget or the worker is stopped.
export const LIVE_FRAME_TIMEOUT_MS = 1000;
export const MAX_CANVAS_PX = 2048;

const SANDBOX_PREFIX = `'use strict';
// Every way a worker could reach the network or this page's storage on its own goes: requests go through
// DevHub (helpers.net), which checks the tool's grants. Each name is replaced on the global and on every
// prototype that defines it, so WorkerGlobalScope.prototype.fetch.call(self, ...) can't bring it back.
// A nested Worker would start with a fresh global, IndexedDB holds the secret store, and WebTransport,
// BroadcastChannel and caches reach past the sandbox too.
for (const __k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource',
  'importScripts', 'navigator', 'Worker', 'SharedWorker', 'indexedDB', 'caches', 'BroadcastChannel',
  'webkitRequestFileSystem', 'webkitResolveLocalFileSystemURL']) {
  const __off = () => { throw new Error(__k + ' is disabled in DevHub script sandbox'); };
  for (let __o = self; __o; __o = Object.getPrototypeOf(__o)) {
    if (__o !== self && !Object.prototype.hasOwnProperty.call(__o, __k)) continue;
    try {
      Object.defineProperty(__o, __k, { value: __off, configurable: false, writable: false });
    } catch (_) {}
  }
}
// Calls into DevHub (secrets today, the network broker later). DevHub checks every call against the
// tool's granted permissions and answers with a 'host-result' message.
let __callSeq = 0;
const __calls = new Map();
const __hostCall = (method, args) =>
  new Promise((resolve, reject) => {
    const id = ++__callSeq;
    __calls.set(id, { resolve, reject });
    self.postMessage({ type: 'host-call', id, method, args: args || [] });
  });
// A streamed response stays in DevHub; the worker pulls it piece by piece ('net.read').
const __makeStreamReader = (${makeStreamReader.toString()});
const __netRequest = async opts => {
  const res = await __hostCall('net.request', [opts]);
  if (!res || typeof res.stream !== 'number') return res;
  const id = res.stream;
  delete res.stream;
  return Object.assign(
    res,
    __makeStreamReader(() => __hostCall('net.read', [id]), () => __hostCall('net.cancel', [id])),
  );
};
// helpers.show(result): show a result now and keep running (progress, streamed text). Sent at most
// once per animation frame or so; the last one before the script returns is replaced by its result.
let __showTimer = null;
let __showNext = undefined;
const __show = res => {
  __showNext = res;
  if (__showTimer) return;
  __showTimer = setTimeout(() => {
    __showTimer = null;
    const r = __showNext;
    __showNext = undefined;
    try {
      self.postMessage({ type: 'partial', res: r });
    } catch (e) {}
  }, 50);
};
const __helpers = {
  show: __show,
  secrets: Object.freeze({
    has: id => __hostCall('secrets.has', [id]),
    list: () => __hostCall('secrets.list', []),
    totp: (id, opts) => __hostCall('secrets.totp', [id, opts || {}]),
    sign: opts => __hostCall('secrets.sign', [opts || {}]),
    signJwt: opts => __hostCall('secrets.signJwt', [opts || {}]),
    setup: id => __hostCall('secrets.setup', [id]),
  }),
  net: Object.freeze({
    request: opts => __netRequest(opts),
    get: (url, opts) => __netRequest(Object.assign({}, opts || {}, { url, method: 'GET' })),
    post: (url, body, opts) => __netRequest(Object.assign({}, opts || {}, { url, method: 'POST', body })),
  }),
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
// copy may also be a plain string, which DevHub copies as text.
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
  if (msg.type === 'host-result') {
    const c = __calls.get(msg.id);
    if (c) {
      __calls.delete(msg.id);
      if (msg.ok) c.resolve(msg.value);
      else c.reject(new Error(msg.error || 'DevHub call failed'));
    }
    return;
  }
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
        if (typeof r.copy === 'string') done.copyText = r.copy.slice(0, 1000000);
        else if (r.copy) {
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
    clearTimeout(__showTimer);
    __showTimer = null;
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
    clearTimeout(__showTimer);
    __showTimer = null;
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
        ...(typeof res.caption === 'string' && res.caption ? { caption: res.caption.slice(0, 300) } : {}),
      };
    }
    if (typeof res.markdown === 'string') {
      return { kind: 'markdown', output: res.markdown };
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
export function createLiveSession(w, isCurrent, stopWorker, frameTimeoutMs = LIVE_FRAME_TIMEOUT_MS, hostCall = null) {
  let pending = null;
  let dead = false;
  let watchdog = null;
  let armWatchdog = null; // re-arms the current request's budget after a DevHub call returns
  let hostCalls = 0;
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
      armWatchdog = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(
          () =>
            fail(
              kind === 'attach'
                ? `Live setup took longer than ${SCRIPT_TIMEOUT_MS} ms`
                : `A frame took longer than ${frameTimeoutMs} ms, so the script was stopped`,
            ),
          kind === 'attach' ? SCRIPT_TIMEOUT_MS : frameTimeoutMs,
        );
      };
      if (!hostCalls) armWatchdog();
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
    if (data.type === 'host-call') {
      answerHostCall(w, data, hostCall, {
        isCurrent: () => isCurrent() && !dead,
        onStart: () => {
          hostCalls++;
          clearTimeout(watchdog);
          watchdog = null;
        },
        onEnd: () => {
          if (--hostCalls === 0 && pending && !dead) armWatchdog?.();
        },
      });
      return;
    }
    if (data.type === 'live-error') fail(data.error || 'Live script failed');
    else if (data.type === 'attached') settle('resolve', {});
    else if (data.type === 'frame-done') {
      const out = { hud: data.hud || '', stop: Boolean(data.stop) };
      if (typeof data.cursor === 'string') out.cursor = data.cursor;
      if (data.download && isBlob(data.download.blob)) out.download = data.download;
      if (isBlob(data.copy)) out.copy = data.copy;
      if (typeof data.copyText === 'string') out.copyText = data.copyText;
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
    frame: info => {
      const transfer = (info?.events || [])
        .map(ev => ev && ev.bitmap)
        .filter(
          b => b && (typeof ImageBitmap === 'undefined' ? typeof b.close === 'function' : b instanceof ImageBitmap),
        );
      return request({ type: 'frame', info }, transfer, 'frame');
    },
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
  hostCall = null, // (method, args) => Promise: answers the script's helpers.secrets and helpers.net calls
} = {}) {
  const box = createSandbox({ timeoutMs, workerFactory });

  return {
    cancel: () => box.cancel(),
    // onPartial(result) gets what the script shows with helpers.show() before it finishes.
    run({ code, input, params }, done, onPartial) {
      const text = String(input ?? '');
      if (text.length > MAX_SCRIPT_INPUT_CHARS) {
        done({
          kind: 'error',
          error: `Input exceeds ${MAX_SCRIPT_INPUT_CHARS.toLocaleString()} character limit`,
          ms: 0,
        });
        return;
      }

      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = () =>
        Math.max(0, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0));

      box.run(
        { input: text, params: params || {} },
        {
          source: buildWorkerSource(code),
          timeoutMs,
          onHostCall: hostCall,
          onPartial: res => {
            const r = onPartial ? normalizeScriptResult(res) : null;
            if (r && r.kind !== 'live' && r.kind !== 'image') onPartial({ ...r, partial: true });
          },
          onUnavailable: () => done({ kind: 'error', error: 'Web Workers are unavailable in this environment', ms: 0 }),
          keepAlive: (data, { worker, isCurrent, stop }) => {
            if (!(data && data.ok && data.res && data.res.live)) return false;
            const res = normalizeScriptResult(data.res);
            if (res.kind !== 'live') return false;
            done({
              ...res,
              session: createLiveSession(worker, isCurrent, stop, frameTimeoutMs, hostCall),
              ms: elapsed(),
            });
            return true;
          },
          onMessage: data => {
            const ms = elapsed();
            if (!data.ok) {
              done({ kind: 'error', error: data.error || 'Script failed', ms });
              return;
            }
            done({ ...normalizeScriptResult(data.res), ms });
          },
          onError: ev => {
            done({
              kind: 'error',
              error:
                (ev && ev.message) ||
                (ev && ev.type === 'error' ? 'Script syntax or runtime error' : 'Failed to start sandboxed worker'),
              ms: elapsed(),
            });
          },
          onTimeout: () => {
            done({ kind: 'error', timeout: true, error: `Script timed out after ${timeoutMs} ms`, ms: elapsed() });
          },
        },
      );
    },
  };
}
