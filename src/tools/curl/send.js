/* =============================================================================
   HTTP REQUEST BUILDER: environments and Send.

   Environments are named sets of variables ({{baseUrl}}, {{userId}}) that fill
   the URL, headers, body and basic auth. They're plain settings kept in this
   browser (store key 'curl-envs'), so keys and tokens belong in Customize >
   Secrets and are written as {{secret:name}}: DevHub fills those in only when
   it sends, only to the hosts that secret allows, and never shows them here.

   Send goes through DevHub's network broker (ctx.net): DevHub must be Online
   and each new host is approved once.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { parseLossless, stringifyLossless } from '../json/lossless.js';

const { esc, store, bytesToB64, utf8enc } = DevHub;

export const ENVS_KEY = 'curl-envs';
const VAR_NAME = /^[A-Za-z_][\w.-]{0,63}$/;
// {{name}}, but not {{secret:name}}, which the broker fills when it sends.
const VAR_REF = /\{\{\s*([A-Za-z_][\w.-]{0,63})\s*\}\}/g;

/** { active: name | '', list: [{ name, vars: [[key, value], ...] }] } */
export function readEnvs() {
  const raw = store.get(ENVS_KEY, null);
  const list = Array.isArray(raw?.list)
    ? raw.list
        .filter(e => e && typeof e.name === 'string' && e.name.trim())
        .map(e => ({
          name: e.name.trim().slice(0, 40),
          vars: Array.isArray(e.vars)
            ? e.vars.filter(v => Array.isArray(v)).map(([k, v]) => [String(k ?? ''), String(v ?? '')])
            : [],
        }))
    : [];
  const active = list.some(e => e.name === raw?.active) ? raw.active : '';
  return { active, list };
}
export const writeEnvs = envs => store.set(ENVS_KEY, envs);

/** The active environment's variables as an object (later rows win). */
export function activeVars(envs = readEnvs()) {
  const env = envs.list.find(e => e.name === envs.active);
  const vars = {};
  for (const [k, v] of env ? env.vars : []) if (VAR_NAME.test(k.trim())) vars[k.trim()] = v;
  return vars;
}

/** Replaces {{name}} with the variable's value. Unknown names stay as they are and are listed in `missing`. */
export function expandText(text, vars, missing) {
  return String(text ?? '').replace(VAR_REF, (m, name) => {
    if (Object.hasOwn(vars, name)) return vars[name];
    missing?.add(name);
    return m;
  });
}

/** The request with every {{variable}} filled in (two passes, so a variable may use another). */
export function expandRequest(req, vars) {
  const missing = new Set();
  const x = s => expandText(expandText(s, vars), vars, missing);
  const out = {
    ...req,
    url: x(req.url),
    headers: req.headers.map(([k, v]) => [x(k), x(v)]),
    body: x(req.body),
    auth: x(req.auth),
  };
  return { req: out, missing: [...missing] };
}

/** Turns the builder's request into broker options. Throws on what a browser can't send. */
export function toBrokerRequest(r) {
  if (r.bodyFile && !r.body)
    throw new Error(`The body comes from the file ${r.bodyFile}. Paste its content in Body to send it.`);
  if (r.form && r.form.length && !r.body)
    throw new Error('Multipart form uploads (-F) can only be sent from the generated code.');
  const headers = {};
  for (const [k, v] of r.headers) if (k.trim()) headers[k.trim()] = v;
  if (r.auth) {
    if (/\{\{\s*secret:/.test(r.auth)) {
      throw new Error(
        'For basic auth with a saved secret, add a header instead: Authorization: Basic {{secret:name|base64}}',
      );
    }
    if (!Object.keys(headers).some(h => h.toLowerCase() === 'authorization')) {
      headers.Authorization = 'Basic ' + bytesToB64(utf8enc.encode(r.auth));
    }
  }
  return { method: r.method, url: r.url, headers, body: r.body || undefined, responseType: 'text' };
}

const fmtBytes = n =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

/** Response panel: status, time, size, the body (JSON pretty-printed) and the headers the server let the page read. */
export function renderResponse(box, res) {
  const text = typeof res.body === 'string' ? res.body : '';
  let pretty = text;
  let isJson = false;
  if (/json/i.test(res.headers?.['content-type'] || '') || /^\s*[[{]/.test(text)) {
    try {
      pretty = stringifyLossless(parseLossless(text), 2);
      isJson = true;
    } catch (e) {}
  }
  const cls = res.status >= 500 ? 'err' : res.status >= 400 ? 'warn' : 'ok';
  const hdrs = Object.entries(res.headers || {});
  box.innerHTML = `<div class="row cu-res-meta">
      <span class="chip ${cls}">${res.status} ${esc(res.statusText || '')}</span>
      <span class="chip">${res.ms} ms</span>
      <span class="chip">${fmtBytes(utf8enc.encode(text).length)}</span>
      ${res.redirected ? `<span class="faint mono cu-res-url" title="${esc(res.url)}">→ ${esc(res.url)}</span>` : ''}
      <div class="spacer"></div>
      <button type="button" class="btn sm" id="cu-res-copy">Copy body</button>
    </div>
    <pre class="code-out cu-res-body">${isJson ? DevHub.hlJSON(pretty) : esc(pretty) || '<span class="faint">(empty body)</span>'}</pre>
    <details class="cu-res-h"><summary>Response headers (${hdrs.length})</summary>
      <table class="tbl">${hdrs.map(([k, v]) => `<tr><td class="mono">${esc(k)}</td><td class="mono">${esc(v)}</td></tr>`).join('')}</table>
      <div class="faint cu-res-note">A browser only shows the headers the server allows (CORS). Cookies are never sent or shown.</div>
    </details>`;
  box.querySelector('#cu-res-copy').addEventListener('click', () => DevHub.copy(pretty));
}
