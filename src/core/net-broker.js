/* =============================================================================
   NETWORK BROKER: the only way a tool reaches the network.

   Script tools call helpers.net.request() from their sandboxed worker, built-in
   tools call ctx.net.request(). Both land in request() below, which runs every
   check before anything leaves the page:

     1. the tool did not declare network: "never"
     2. DevHub is Online and the build allows the host (connection.isHostAllowed)
     3. the tool holds a grant for the host (or the user approves it now, for
        tools that declare userHosts, and for built-in tools)
     4. every {{secret:id}} is declared, granted, and bound to this host
     5. the tool is under its limits (requests in flight and per minute)

   Then it fills in the secrets, sends the request with no cookies, refuses a
   redirect that would carry a secret or land on a host the tool can't reach,
   caps the response size, and logs the call (method, host, path, status, size,
   time; never headers, query strings or bodies). Nothing here syncs.

   A relay (a forwarder the user runs, for services that send no CORS headers)
   can be set per host: the request then goes to the relay with the real
   address in an X-DevHub-Target header. DevHub ships no relay.
   ============================================================================= */
import { connection } from './connection.js';
import { bytesToB64, utf8enc } from './util.js';
import { store } from './storage.js';
import { trustStore } from './capabilities.js';
import { vault } from './vault.js';
import {
  findDeclaredSecret,
  hostMatches,
  isOfflineOnly,
  matchesAnyHost,
  networkRequest,
  originOf,
  parseHostPattern,
} from './permissions.js';

export const NET_LIMITS = Object.freeze({
  inFlight: 4,
  perMinute: 60,
  timeoutMs: 60000,
  maxTimeoutMs: 120000,
  maxResponseBytes: 10 * 1024 * 1024,
  maxRequestBytes: 10 * 1024 * 1024,
  maxHeaders: 50,
  // A streamed response (stream: true) may run this long in total; timeoutMs is then the longest wait for data.
  maxStreamMs: 10 * 60 * 1000,
});
export const LOG_KEY = 'tool-net-log';
export const RELAY_KEY = 'tool-net-relays';
export const LOG_MAX = 200;
export const RELAY_TARGET_HEADER = 'X-DevHub-Target';

const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
// {{secret:id}} or {{secret:id|base64}} (for Basic auth from a "user:password" secret)
const SECRET_REF = /\{\{\s*secret:([a-z][a-z0-9-]{0,39})(\|base64)?\s*\}\}/g;
const RESPONSE_TYPES = new Set(['auto', 'text', 'json', 'blob']);

export class NetError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'NetError';
    this.code = code;
  }
}

/* ---------- state ---------- */
const inFlight = new Map(); // toolId -> count
const recent = new Map(); // toolId -> timestamps in the last minute
const deniedThisSession = new Set(); // `${toolId} ${origin}` the user said no to
const pendingAsks = new Map(); // same key -> Promise<boolean>
const listeners = new Set();
let approvalPrompt = null; // ({ tool, origin, url }) => Promise<boolean>
let fetchImpl = (...a) => globalThis.fetch(...a);

const emit = () =>
  listeners.forEach(fn => {
    try {
      fn();
    } catch (e) {}
  });

/* ---------- request shape ---------- */
function normalizeRequest(opts) {
  if (typeof opts === 'string') opts = { url: opts };
  if (!opts || typeof opts !== 'object') throw new NetError('request() needs a URL or { url, ... }', 'bad-request');
  let url;
  try {
    url = new URL(String(opts.url || ''));
  } catch (e) {
    throw new NetError(`"${String(opts.url || '').slice(0, 120)}" is not a full http(s) URL`, 'bad-request');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new NetError('Only http(s) URLs', 'bad-request');
  if (url.username || url.password) throw new NetError('Put credentials in a header, not the URL', 'bad-request');
  if (opts.query && typeof opts.query === 'object') {
    for (const [k, v] of Object.entries(opts.query)) if (v != null) url.searchParams.append(k, String(v));
  }
  const method = String(opts.method || 'GET').toUpperCase();
  if (!METHODS.has(method)) throw new NetError(`Method ${method} is not supported`, 'bad-request');
  const headers = {};
  const rawHeaders = opts.headers && typeof opts.headers === 'object' ? Object.entries(opts.headers) : [];
  if (rawHeaders.length > NET_LIMITS.maxHeaders) throw new NetError('Too many headers', 'bad-request');
  for (const [k, v] of rawHeaders) {
    const name = String(k).trim();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) throw new NetError(`Bad header name "${name}"`, 'bad-request');
    if (/^(cookie|cookie2|host|origin|referer|proxy-.*|sec-.*|x-devhub-target)$/i.test(name)) {
      throw new NetError(`The ${name} header can't be set by a tool`, 'bad-request');
    }
    if (v != null) headers[name] = String(v);
  }
  let body;
  if (opts.body != null && method !== 'GET' && method !== 'HEAD') {
    if (typeof opts.body === 'string') body = opts.body;
    else if (opts.body instanceof Blob || opts.body instanceof ArrayBuffer || ArrayBuffer.isView(opts.body))
      body = opts.body;
    else {
      body = JSON.stringify(opts.body);
      if (!Object.keys(headers).some(h => h.toLowerCase() === 'content-type'))
        headers['Content-Type'] = 'application/json';
    }
    const size = typeof body === 'string' ? body.length : (body.size ?? body.byteLength ?? 0);
    if (size > NET_LIMITS.maxRequestBytes) throw new NetError('The request body is larger than 10 MB', 'too-large');
  }
  const responseType = RESPONSE_TYPES.has(opts.responseType) ? opts.responseType : 'auto';
  const timeoutMs = Math.max(1000, Math.min(NET_LIMITS.maxTimeoutMs, Number(opts.timeoutMs) || NET_LIMITS.timeoutMs));
  return { url: url.href, method, headers, body, responseType, timeoutMs, stream: opts.stream === true };
}

/* ---------- relays ---------- */
function readRelays() {
  const m = store.get(RELAY_KEY, {});
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
}
export const relays = {
  list() {
    return Object.entries(readRelays()).map(([host, relay]) => ({ host, relay }));
  },
  /** Sends requests for `host` (an origin pattern) through `relay` (an https or localhost URL). */
  set(host, relay) {
    const h = parseHostPattern(host);
    if (!h) throw new Error(`"${host}" is not a host (use https://host or https://*.host)`);
    let r;
    try {
      r = new URL(String(relay).trim());
    } catch (e) {
      throw new Error('Enter the relay as a full URL, like https://relay.example.workers.dev');
    }
    if (!parseHostPattern(originOf(r.href))) throw new Error('The relay must be https, or http on localhost');
    const m = readRelays();
    m[h.pattern] = r.href;
    store.set(RELAY_KEY, m);
    emit();
    return h.pattern;
  },
  remove(host) {
    const m = readRelays();
    if (!(host in m)) return false;
    delete m[host];
    store.set(RELAY_KEY, m);
    emit();
    return true;
  },
  /** The relay URL for a target URL, or ''. */
  for(url) {
    for (const [host, relay] of Object.entries(readRelays())) if (hostMatches(host, url)) return relay;
    return '';
  },
};

/* ---------- log ---------- */
function readLog() {
  const l = store.get(LOG_KEY, []);
  return Array.isArray(l) ? l : [];
}
function logCall(entry) {
  const l = readLog();
  l.push(entry);
  store.set(LOG_KEY, l.slice(-LOG_MAX));
  emit();
}

/* ---------- checks ---------- */
const askKey = (toolId, origin) => `${toolId} ${origin}`;

async function ensureHost(tool, url, prompt = true, method = 'GET') {
  const toolId = tool.id;
  const perms = tool.permissions || null;
  if (trustStore.isHostGranted(toolId, url)) return;
  const origin = originOf(url);
  const net = networkRequest(perms);
  const declared = matchesAnyHost(net?.hosts, url);
  // Custom tools decided on their declared hosts in the review screen: an unticked host stays refused.
  // Hosts the user types (userHosts), and every host a built-in tool uses, are approved on first use.
  const canAsk = tool.builtin ? declared || net?.userHosts : net?.userHosts;
  if (!canAsk) {
    throw new NetError(
      `${tool.name || toolId} is not allowed to reach ${origin}. Check Customize > Permissions.`,
      'host-not-granted',
    );
  }
  const key = askKey(toolId, origin);
  if (deniedThisSession.has(key))
    throw new NetError(`You didn't allow ${tool.name || toolId} to reach ${origin}`, 'denied');
  if (!approvalPrompt || !prompt) {
    throw new NetError(
      `${tool.name || toolId} needs your OK to reach ${origin}. Open the tool and run it once.`,
      'denied',
    );
  }
  let p = pendingAsks.get(key);
  if (!p) {
    p = Promise.resolve(approvalPrompt({ tool, origin, url, method })).finally(() => pendingAsks.delete(key));
    pendingAsks.set(key, p);
  }
  const answer = await p;
  if (answer !== true) {
    // Only record an explicit refusal for the session; dismissing via Esc/Close lets the user retry.
    if (answer !== 'dismiss') deniedThisSession.add(key);
    throw new NetError(`You didn't allow ${tool.name || toolId} to reach ${origin}`, 'denied');
  }
  if (tool.builtin && !trustStore.get('tool', toolId)) trustStore.grantBuiltin(toolId);
  trustStore.addUserHost(toolId, url);
}

function underLimits(toolId) {
  const now = Date.now();
  const list = (recent.get(toolId) || []).filter(t => now - t < 60000);
  if ((inFlight.get(toolId) || 0) >= NET_LIMITS.inFlight) {
    throw new NetError(`Too many requests at once (limit ${NET_LIMITS.inFlight})`, 'rate-limited');
  }
  if (list.length >= NET_LIMITS.perMinute) {
    throw new NetError(`Too many requests this minute (limit ${NET_LIMITS.perMinute})`, 'rate-limited');
  }
  list.push(now);
  recent.set(toolId, list);
}

/** Replaces {{secret:id}} references after checking each one. Returns { req, used }. */
async function fillSecrets(tool, req, prompt = true) {
  // new URL() percent-encodes the braces, so turn {{secret:...}} in the URL back into plain text first.
  const url = req.url.replace(/%7B%7B.*?%7D%7D/gi, m => {
    try {
      return decodeURIComponent(m);
    } catch (e) {
      return m;
    }
  });
  req = { ...req, url };
  const ids = new Set();
  const scan = s => {
    if (typeof s !== 'string') return;
    for (const m of s.matchAll(SECRET_REF)) ids.add(m[1]);
  };
  scan(req.url);
  Object.values(req.headers).forEach(scan);
  scan(req.body);
  if (!ids.size) return { req, used: [] };
  const values = {};
  for (const id of ids) {
    const decl = findDeclaredSecret(tool.permissions, id);
    if (!decl)
      throw new NetError(`${tool.name || tool.id} did not ask for a secret named "${id}"`, 'secret-not-declared');
    if (!tool.builtin && !trustStore.isSecretGranted(tool.id, decl.id)) {
      throw new NetError(`${tool.name || tool.id} is not allowed to use "${decl.label}"`, 'secret-not-granted');
    }
    if (!decl.savedHosts && (!decl.hosts.length || !matchesAnyHost(decl.hosts, req.url))) {
      throw new NetError(`"${decl.label}" can't be sent to ${originOf(req.url)}`, 'secret-host');
    }
    const meta = await vault.get(id);
    if (!meta) {
      const err = new NetError(
        `Save a secret for "${decl.label}" in Customize > Secrets to use this tool`,
        'secret-missing',
      );
      err.secret = decl;
      throw err;
    }
    // hosts: "saved" declarations go only where the saved secret itself says, so it must say somewhere.
    if (decl.savedHosts && !meta.hosts.length) {
      throw new NetError(
        `Set where "${meta.label}" may be sent ("Sent only to") in Customize > Secrets before using it here`,
        'secret-host',
      );
    }
    if (meta.hosts.length && !matchesAnyHost(meta.hosts, req.url)) {
      throw new NetError(`"${meta.label}" is set to be sent only to ${meta.hosts.join(', ')}`, 'secret-host');
    }
    values[id] = await vault.reveal(id, { prompt });
  }
  const put = (s, wrap = v => v) =>
    typeof s === 'string'
      ? s.replace(SECRET_REF, (_, id, b64) => wrap(b64 ? bytesToB64(utf8enc.encode(String(values[id]))) : values[id]))
      : s;
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = put(v);
  return { req: { ...req, url: put(req.url, encodeURIComponent), headers, body: put(req.body) }, used: [...ids] };
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
}

async function readCapped(res, signal) {
  const len = Number(res.headers.get('content-length'));
  if (len > NET_LIMITS.maxResponseBytes) throw new NetError('The response is larger than 10 MB', 'too-large');
  if (!res.body || !res.body.getReader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > NET_LIMITS.maxResponseBytes)
      throw new NetError('The response is larger than 10 MB', 'too-large');
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    if (signal?.aborted) throw new NetError('Cancelled', 'cancelled');
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > NET_LIMITS.maxResponseBytes) {
      reader.cancel().catch(() => {});
      throw new NetError('The response is larger than 10 MB', 'too-large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

const TEXTY =
  /^(text\/|application\/(json|[\w.+-]*\+json|xml|[\w.+-]*\+xml|javascript|x-www-form-urlencoded|x-ndjson|yaml|toml))/i;

function decodeBody(bytes, type, contentType) {
  if (type === 'blob' || (type === 'auto' && contentType && !TEXTY.test(contentType))) {
    return new Blob([bytes], { type: contentType || 'application/octet-stream' });
  }
  const text = new TextDecoder().decode(bytes);
  if (type === 'json' || (type === 'auto' && /json/i.test(contentType || ''))) {
    try {
      return JSON.parse(text);
    } catch (e) {
      if (type === 'json') throw new NetError('The response is not valid JSON', 'bad-json');
    }
  }
  return text;
}

/**
 * Sends one request for a tool. tool: { id, name, permissions, builtin? }. prompt: false never asks the
 * user about a new host (scheduled runs in the background); such a request is refused instead.
 * Resolves { ok, status, statusText, url, redirected, headers, body, ms }; rejects with a NetError.
 */
export async function request(tool, opts, { signal, prompt = true } = {}) {
  if (!tool || !tool.id) throw new NetError('Unknown tool', 'bad-request');
  if (isOfflineOnly(tool.permissions)) {
    throw new NetError(`${tool.name || tool.id} is an offline-only tool and can't use the network`, 'offline-only');
  }
  if (!tool.builtin && !networkRequest(tool.permissions)) {
    throw new NetError(`${tool.name || tool.id} did not ask for network access`, 'host-not-granted');
  }
  let req = normalizeRequest(opts);
  if (req.stream && !networkRequest(tool.permissions)?.stream) {
    throw new NetError(
      `${tool.name || tool.id} did not ask for streamed responses (permissions.network.stream)`,
      'bad-request',
    );
  }
  const relay = relays.for(req.url);
  const check = connection.isHostAllowed(relay || req.url);
  if (!check.ok) {
    throw new NetError(
      connection.isOffline() ? 'DevHub is Offline. Switch to Online to let tools reach the network.' : check.reason,
      'blocked',
    );
  }
  await ensureHost(tool, req.url, prompt, req.method);
  // Logged as written by the tool, so a secret placed in the path shows as {{secret:id}}, never its value.
  const target = new URL(req.url);
  const filled = await fillSecrets(tool, req, prompt);
  req = filled.req;
  const sendTo = relay || req.url;
  underLimits(tool.id);

  const entry = {
    t: Date.now(),
    tool: tool.id,
    method: req.method,
    host: target.host,
    path: safeDecode(target.pathname).slice(0, 200),
    relay: Boolean(relay),
  };
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  signal?.addEventListener?.('abort', onAbort);
  if (signal?.aborted) ctrl.abort();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, req.timeoutMs);
  inFlight.set(tool.id, (inFlight.get(tool.id) || 0) + 1);
  const started = performance.now();
  let release = () => {
    release = () => {};
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
    inFlight.set(tool.id, Math.max(0, (inFlight.get(tool.id) || 1) - 1));
  };
  let handedOff = false;
  try {
    const headers = { ...req.headers };
    if (relay) headers[RELAY_TARGET_HEADER] = req.url;
    let res;
    try {
      if (ctrl.signal.aborted) throw new NetError('Cancelled', 'cancelled');
      res = await fetchImpl(sendTo, {
        method: req.method,
        headers,
        body: req.body,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        // A redirect could carry a secret to another host, so requests with secrets never follow one.
        redirect: filled.used.length ? 'error' : 'follow',
        signal: ctrl.signal,
      });
    } catch (e) {
      if (e instanceof NetError) throw e;
      if (timedOut) throw new NetError(`No answer from ${target.host} within ${req.timeoutMs / 1000} s`, 'timeout');
      if (ctrl.signal.aborted) throw new NetError('Cancelled', 'cancelled');
      throw new NetError(
        filled.used.length && /redirect/i.test(String(e?.message))
          ? `${target.host} answered with a redirect, which DevHub doesn't follow for requests that carry a secret`
          : `Could not reach ${target.host}. It may be down, or it may not allow requests from a browser (CORS).`,
        'network',
      );
    }
    if (
      !relay &&
      res.redirected &&
      !trustStore.isHostGranted(tool.id, res.url) &&
      !matchesAnyHost([originOf(req.url)], res.url)
    ) {
      throw new NetError(
        `${target.host} redirected to ${new URL(res.url).host}, which the tool can't reach`,
        'redirect',
      );
    }
    const outHeaders = {};
    res.headers.forEach((v, k) => {
      if (k !== 'set-cookie') outHeaders[k] = v;
    });
    const meta = {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      url: relay ? req.url : res.url || req.url,
      redirected: Boolean(res.redirected),
      headers: outHeaders,
    };
    if (req.stream && req.method !== 'HEAD' && res.body?.getReader) {
      // The request stays in flight (and counts against the limits) until the stream ends.
      clearTimeout(timer);
      handedOff = true;
      const stream = openStream(res.body.getReader(), {
        ctrl,
        idleMs: req.timeoutMs,
        host: target.host,
        onEnd(err, bytes) {
          const ms = Math.round(performance.now() - started);
          logCall(err ? { ...entry, error: err.code || 'error', ms } : { ...entry, status: res.status, bytes, ms });
          release();
        },
      });
      return { ...meta, body: null, stream, ms: Math.round(performance.now() - started) };
    }
    const bytes = await readCapped(res, ctrl.signal);
    const contentType = res.headers.get('content-type') || '';
    const body = req.method === 'HEAD' ? '' : decodeBody(bytes, req.responseType, contentType);
    const ms = Math.round(performance.now() - started);
    logCall({ ...entry, status: res.status, bytes: bytes.byteLength, ms });
    return { ...meta, body, ms };
  } catch (e) {
    const err = e instanceof NetError ? e : new NetError(e?.message || String(e), 'network');
    logCall({ ...entry, error: err.code || 'error', ms: Math.round(performance.now() - started) });
    throw err;
  } finally {
    if (!handedOff) release();
  }
}

/**
 * A streamed response body. read() resolves { text, done } with everything that arrived since the last
 * read (waiting for more when nothing has), and rejects once with the error that ended the stream.
 * The stream ends on its own, on cancel(), on the tool's abort signal, after idleMs without data,
 * after NET_LIMITS.maxStreamMs in total, or past NET_LIMITS.maxResponseBytes.
 */
function openStream(reader, { ctrl, idleMs, host, onEnd }) {
  const dec = new TextDecoder();
  let buf = '';
  let bytes = 0;
  let ended = false;
  let error = null;
  let waiter = null;
  let idle = null;
  let closedByTool = false;
  const wake = () => {
    const w = waiter;
    waiter = null;
    w?.();
  };
  const end = err => {
    if (ended) return;
    ended = true;
    error = err || null;
    clearTimeout(idle);
    clearTimeout(cap);
    if (!err) buf += dec.decode();
    else reader.cancel().catch(() => {});
    onEnd(error, bytes);
    wake();
  };
  const stop = err => {
    if (ended) return;
    end(err);
    ctrl.abort();
  };
  const arm = () => {
    clearTimeout(idle);
    idle = setTimeout(() => stop(new NetError(`No data from ${host} for ${idleMs / 1000} s`, 'timeout')), idleMs);
  };
  const cap = setTimeout(
    () =>
      stop(
        new NetError(`The stream from ${host} ran longer than ${NET_LIMITS.maxStreamMs / 60000} minutes`, 'timeout'),
      ),
    NET_LIMITS.maxStreamMs,
  );
  const onAbort = () => end(new NetError('Cancelled', 'cancelled'));
  ctrl.signal.addEventListener('abort', onAbort);
  arm();
  (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > NET_LIMITS.maxResponseBytes) {
          stop(new NetError('The response is larger than 10 MB', 'too-large'));
          return;
        }
        buf += dec.decode(value, { stream: true });
        arm();
        wake();
      }
      end();
    } catch (e) {
      end(
        ctrl.signal.aborted
          ? new NetError('Cancelled', 'cancelled')
          : new NetError(`The stream from ${host} broke off`, 'network'),
      );
    } finally {
      ctrl.signal.removeEventListener('abort', onAbort);
    }
  })();
  return {
    async read() {
      while (!buf && !ended) await new Promise(r => (waiter = r));
      const text = buf;
      buf = '';
      if (!text && error && !closedByTool) throw error;
      return { text, done: ended && (!error || closedByTool) };
    },
    /** The tool is done reading: stop the download. Later reads report the end instead of an error. */
    cancel() {
      if (ended) return;
      closedByTool = true;
      stop(new NetError('Cancelled', 'cancelled'));
    },
    get ended() {
      return ended;
    },
  };
}

/**
 * The network calls of one script tool (helpers.net.*), answered over the worker's host-call channel.
 * A streamed response can't cross into the worker, so it stays here under a number: the worker pulls
 * it with 'net.read' and stops it with 'net.cancel'.
 */
export function toolNetHost(spec, { signal, prompt = true } = {}) {
  const tool = { id: spec?.id, name: spec?.name, permissions: spec?.permissions || null };
  const streams = new Map();
  let seq = 0;
  const streamFor = id => {
    const s = streams.get(Number(id));
    if (!s) throw new NetError('That response has already been read or cancelled', 'bad-request');
    return s;
  };
  const methods = {
    async 'net.request'(opts) {
      const res = await request(tool, opts, { signal: typeof signal === 'function' ? signal() : signal, prompt });
      if (!res.stream) return res;
      const id = ++seq;
      streams.set(id, res.stream);
      return { ...res, stream: id };
    },
    async 'net.read'(id) {
      const s = streamFor(id);
      try {
        const r = await s.read();
        if (r.done) streams.delete(Number(id));
        return r;
      } catch (e) {
        streams.delete(Number(id));
        throw e;
      }
    },
    async 'net.cancel'(id) {
      const s = streams.get(Number(id));
      streams.delete(Number(id));
      s?.cancel();
      return true;
    },
  };
  return {
    handles: method => Object.prototype.hasOwnProperty.call(methods, method),
    call: (method, args = []) => methods[method](...(Array.isArray(args) ? args : [])),
    /** Streams still open (for the Cancel button). */
    openStreams: () => [...streams.values()].filter(s => !s.ended).length,
  };
}

export const netBroker = {
  request,
  relays,
  limits: NET_LIMITS,
  log: () => readLog().slice().reverse(),
  clearLog() {
    store.set(LOG_KEY, []);
    emit();
  },
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  setApprovalPrompt(fn) {
    approvalPrompt = typeof fn === 'function' ? fn : null;
  },
  clearDenied(toolId, origin) {
    if (origin) deniedThisSession.delete(askKey(toolId, origin));
    else this.clearAllDenied(toolId);
  },
  clearAllDenied(toolId) {
    const prefix = `${toolId} `;
    for (const k of [...deniedThisSession]) if (k.startsWith(prefix)) deniedThisSession.delete(k);
  },
  /** Tests only. */
  _reset({ fetch } = {}) {
    inFlight.clear();
    recent.clear();
    deniedThisSession.clear();
    pendingAsks.clear();
    fetchImpl = fetch || ((...a) => globalThis.fetch(...a));
  },
};
