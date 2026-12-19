/* =============================================================================
   TOOL SCHEMA v1: pure validator, sanitizer, template/pipeline runners, and
   synchronous SHA-256 helper for runtime custom tools. Zero DOM imports.
   ============================================================================= */

import { HEX6_RE as HEX_COLOR_RE, isObj, isSafeSvgFragment } from './lib/guards.js';
import { normalizePermissions } from './permissions.js';

// Live script tools are whole little apps (Paint, Neon Lab), so their source gets real room.
export const MAX_SCRIPT_CODE_CHARS = 262144;
export const TOOL_SCHEMA_VERSION = 1;
export const CUSTOM_TOOL_MODES = ['template', 'reference', 'pipeline', 'script'];
export const FIELD_TYPES = ['text', 'textarea', 'select', 'checkbox', 'number', 'range', 'color'];
const FIELD_TYPE_SET = new Set(FIELD_TYPES);
const ALLOWED_SVG_TAGS = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);
const SAFE_FLAGS_RE = /^[imsu]*$/;
const GLOBAL_SAFE_FLAGS_RE = /^[gimsu]*$/;
const TOOL_ID_RE = /^[a-z][a-z0-9-]{1,39}$/;
const FIELD_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,39}$/;

export const PIPELINE_OPS = {
  trim: { label: 'Trim whitespace' },
  lower: { label: 'lowercase' },
  upper: { label: 'UPPERCASE' },
  title: { label: 'Title Case' },
  kebab: { label: 'kebab-case' },
  camel: { label: 'camelCase' },
  snake: { label: 'snake_case' },
  sort: { label: 'Sort lines A→Z' },
  'sort-desc': { label: 'Sort lines Z→A' },
  dedupe: { label: 'Dedupe lines' },
  'reverse-lines': { label: 'Reverse lines' },
  'strip-blank': { label: 'Remove blank lines' },
  'number-lines': { label: 'Number lines' },
  'prefix-suffix': { label: 'Prefix / Suffix lines', params: ['prefix', 'suffix'] },
  replace: { label: 'Find & replace', params: ['find', 'replace', 'regex', 'flags'] },
  'filter-lines': { label: 'Filter lines', params: ['pattern', 'invert', 'regex', 'flags'] },
  extract: { label: 'Extract regex matches', params: ['pattern', 'flags', 'join'] },
  'base64-encode': { label: 'Base64 encode' },
  'base64-decode': { label: 'Base64 decode' },
  'url-encode': { label: 'URL encode' },
  'url-decode': { label: 'URL decode' },
  'json-pretty': { label: 'JSON pretty print' },
  'json-minify': { label: 'JSON minify' },
  'split-join': { label: 'Split & join', params: ['sep', 'join'] },
};

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder('utf-8', { fatal: true });

function utf8ToB64(str) {
  const bytes = utf8Enc.encode(String(str));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function b64ToUtf8(b64) {
  const clean = String(b64).replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return utf8Dec.decode(bytes);
}

const wordsOf = s =>
  String(s)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);

const toKebab = s =>
  wordsOf(s)
    .map(w => w.toLowerCase())
    .join('-');
const toSnake = s =>
  wordsOf(s)
    .map(w => w.toLowerCase())
    .join('_');
const toCamel = s =>
  wordsOf(s)
    .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
const toTitle = s => String(s).replace(/\b([a-zA-Z])([a-zA-Z]*)/g, (_, a, b) => a.toUpperCase() + b.toLowerCase());

export const TEMPLATE_FILTERS = {
  trim: v => String(v).trim(),
  lower: v => String(v).toLowerCase(),
  upper: v => String(v).toUpperCase(),
  kebab: v => toKebab(v),
  camel: v => toCamel(v),
  snake: v => toSnake(v),
  url: v => encodeURIComponent(String(v)),
  base64: v => utf8ToB64(String(v)),
  json: v => JSON.stringify(String(v)),
};

/* ---- pure synchronous SHA-256 (works on file://, https://, and happy-dom) ---- */
const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
];
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export function sha256Hex(str) {
  const bytes = utf8Enc.encode(String(str ?? ''));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA_K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

export function sanitizeIconValue(rawIcon, knownIcons = null) {
  if (rawIcon == null || rawIcon === '') return { ok: true, icon: 'bolt' };
  const s = String(rawIcon).trim();
  if (!s) return { ok: true, icon: 'bolt' };
  if (s.startsWith('<')) {
    const svgRes = isSafeSvgFragment(s, ALLOWED_SVG_TAGS);
    return svgRes.ok ? { ok: true, icon: s } : svgRes;
  }
  if (!/^[a-z0-9-]+$/.test(s)) return { ok: false, error: `Invalid icon key "${s}"` };
  if (knownIcons && !knownIcons[s]) return { ok: true, icon: 'bolt' };
  return { ok: true, icon: s };
}

export function slugifyToolId(name) {
  let s = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!s) return 'custom-tool';
  if (!/^[a-z]/.test(s)) s = 't-' + s;
  return s.slice(0, 40).replace(/-+$/, '') || 'custom-tool';
}

function validateFields(rawFields, maxCount, label = 'fields') {
  if (rawFields == null) return { ok: true, fields: [] };
  if (!Array.isArray(rawFields)) return { ok: false, error: `${label} must be an array` };
  if (rawFields.length > maxCount) return { ok: false, error: `${label} cannot exceed ${maxCount} items` };
  const seen = new Set();
  const fields = [];
  for (let i = 0; i < rawFields.length; i++) {
    const f = rawFields[i];
    if (!isObj(f)) {
      return { ok: false, error: `${label}[${i}] must be an object` };
    }
    const key = String(f.key || '').trim();
    if (!FIELD_KEY_RE.test(key)) {
      return { ok: false, error: `${label}[${i}].key "${key}" must start with a letter/_ and use letters/digits/-/_` };
    }
    if (seen.has(key)) return { ok: false, error: `Duplicate field key "${key}"` };
    seen.add(key);
    const type = f.type || 'text';
    if (!FIELD_TYPE_SET.has(type)) return { ok: false, error: `Unsupported field type "${type}" on "${key}"` };
    const options = Array.isArray(f.options)
      ? f.options
          .map(o => String(o))
          .filter(Boolean)
          .slice(0, 100)
      : [];
    const numAttr = n => (n === '' || n == null || !Number.isFinite(Number(n)) ? null : Number(n));
    const bounds = {};
    if (type === 'number' || type === 'range') {
      for (const k of ['min', 'max', 'step']) {
        const v = numAttr(f[k]);
        if (v !== null) bounds[k] = v;
      }
      if (type === 'range') {
        if (bounds.min === undefined) bounds.min = 0;
        if (bounds.max === undefined) bounds.max = 100;
        if (bounds.max <= bounds.min) return { ok: false, error: `Range field "${key}" needs max greater than min` };
      }
      if (bounds.step !== undefined && bounds.step <= 0) delete bounds.step;
    }
    let def = type === 'checkbox' ? Boolean(f.default) : String(f.default ?? '').slice(0, 4000);
    if (type === 'color' && !HEX_COLOR_RE.test(def)) def = '#000000';
    if (type === 'range' && numAttr(def) === null) def = String(bounds.min);
    fields.push({
      key,
      label:
        String(f.label || key)
          .trim()
          .slice(0, 60) || key,
      type,
      default: def,
      ...bounds,
      placeholder: String(f.placeholder ?? '').slice(0, 120),
      options,
    });
  }
  return { ok: true, fields };
}

function normalizeDetect(rawDetect) {
  if (rawDetect == null) return { ok: true, detect: null };
  if (typeof rawDetect !== 'object' || Array.isArray(rawDetect)) {
    return { ok: false, error: 'detect must be an object' };
  }
  const pattern = String(rawDetect.pattern || '').trim();
  if (!pattern) return { ok: true, detect: null };
  if (pattern.length > 300) return { ok: false, error: 'detect.pattern exceeds 300 characters' };
  const flags = String(rawDetect.flags || '').trim();
  if (!SAFE_FLAGS_RE.test(flags)) return { ok: false, error: 'detect.flags may only contain i, m, s, u' };
  try {
    new RegExp(pattern, flags);
  } catch (e) {
    return { ok: false, error: `Invalid detect regex: ${e.message}` };
  }
  const what = String(rawDetect.what || '')
    .trim()
    .slice(0, 60);
  const label = String(rawDetect.label || '')
    .trim()
    .slice(0, 80);
  if (!what || !label) return { ok: false, error: 'detect requires both "what" and "label" when pattern is set' };
  const pr = Number(rawDetect.priority);
  const priority = Number.isFinite(pr) ? Math.min(100, Math.max(1, Math.round(pr))) : 45;
  return { ok: true, detect: { pattern, flags, what, label, priority } };
}

export function validateCustomTool(raw, opts = {}) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: 'Tool JSON is not valid JSON' };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Tool definition must be a JSON object' };
  }
  if (obj.schemaVersion !== TOOL_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported tool schemaVersion "${obj.schemaVersion}" (expected 1)` };
  }
  const id = String(obj.id || '').trim();
  if (!TOOL_ID_RE.test(id)) {
    return { ok: false, error: 'Tool id must be 2–40 lowercase letters, digits, or dashes starting with a letter' };
  }
  if (id === 'home' || (opts.reservedIds && opts.reservedIds.has(id))) {
    return { ok: false, error: `Tool id "${id}" is reserved by a built-in tool` };
  }
  const name = String(obj.name || '').trim();
  if (!name || name.length > 60) {
    return { ok: false, error: 'Tool name is required (1–60 characters)' };
  }
  const mode = String(obj.mode || '').trim();
  if (!CUSTOM_TOOL_MODES.includes(mode)) {
    return { ok: false, error: `Unsupported tool mode "${mode}" (expected ${CUSTOM_TOOL_MODES.join(', ')})` };
  }
  const iconRes = sanitizeIconValue(obj.icon, opts.knownIcons);
  if (!iconRes.ok) return iconRes;

  const detectRes = normalizeDetect(obj.detect);
  if (!detectRes.ok) return detectRes;

  // Only script tools run code, so only they may ask for hosts or secrets. Any mode may declare network: 'never'.
  const permRes = normalizePermissions(obj.permissions, { allowNetwork: mode === 'script' });
  if (!permRes.ok) return permRes;

  const base = {
    schemaVersion: TOOL_SCHEMA_VERSION,
    id,
    name,
    group:
      String(obj.group || 'Custom')
        .trim()
        .slice(0, 40) || 'Custom',
    icon: iconRes.icon,
    desc: String(obj.desc || '')
      .trim()
      .slice(0, 200),
    keywords: String(obj.keywords || '')
      .trim()
      .slice(0, 200),
    mode,
    updated: Number.isFinite(+obj.updated) ? +obj.updated : Date.now(),
    ...(detectRes.detect ? { detect: detectRes.detect } : {}),
    ...(permRes.permissions ? { permissions: permRes.permissions } : {}),
  };

  if (mode === 'template') {
    const fRes = validateFields(obj.fields, 30, 'fields');
    if (!fRes.ok) return fRes;
    const rawOutputs = Array.isArray(obj.outputs)
      ? obj.outputs
      : typeof obj.template === 'string'
        ? [{ label: 'Output', template: obj.template }]
        : [];
    if (!rawOutputs.length) return { ok: false, error: 'Template tool needs at least one output template' };
    if (rawOutputs.length > 10) return { ok: false, error: 'Template tool supports at most 10 output tabs' };
    const outputs = rawOutputs.map((o, idx) => ({
      label:
        String(o?.label || `Output ${idx + 1}`)
          .trim()
          .slice(0, 40) || `Output ${idx + 1}`,
      template: String(o?.template ?? ''),
    }));
    if (outputs.every(o => !o.template.trim())) {
      return { ok: false, error: 'Template output cannot be empty' };
    }
    return { ok: true, tool: { ...base, fields: fRes.fields, outputs } };
  }

  if (mode === 'reference') {
    if (!Array.isArray(obj.sections) || !obj.sections.length) {
      return { ok: false, error: 'Reference tool needs at least one section' };
    }
    const sections = [];
    for (let i = 0; i < obj.sections.length; i++) {
      const sec = obj.sections[i];
      if (!sec || typeof sec !== 'object') return { ok: false, error: `sections[${i}] must be an object` };
      const secName = String(sec.name || '')
        .trim()
        .slice(0, 50);
      if (!secName) return { ok: false, error: `sections[${i}].name is required` };
      if (!Array.isArray(sec.rows) || !sec.rows.length) {
        return { ok: false, error: `Section "${secName}" needs at least one row` };
      }
      const rows = [];
      for (let j = 0; j < sec.rows.length; j++) {
        const r = sec.rows[j];
        const title = String(r?.title || '')
          .trim()
          .slice(0, 120);
        const command = String(r?.command ?? r?.value ?? '')
          .trim()
          .slice(0, 2000);
        const note = String(r?.note || '')
          .trim()
          .slice(0, 240);
        if (!title || !command) {
          return { ok: false, error: `Section "${secName}" row ${j + 1} needs both title and command/value` };
        }
        rows.push({ title, command, ...(note ? { note } : {}) });
      }
      const secId = slugifyToolId(sec.id || secName);
      sections.push({ id: secId, name: secName, rows });
    }
    return { ok: true, tool: { ...base, sections } };
  }

  if (mode === 'pipeline') {
    if (!Array.isArray(obj.steps) || !obj.steps.length) {
      return { ok: false, error: 'Pipeline tool needs at least one step' };
    }
    if (obj.steps.length > 30) return { ok: false, error: 'Pipeline tool supports at most 30 steps' };
    const steps = [];
    for (let i = 0; i < obj.steps.length; i++) {
      const st = obj.steps[i];
      if (!st || typeof st !== 'object') return { ok: false, error: `steps[${i}] must be an object` };
      const op = String(st.op || '').trim();
      if (!PIPELINE_OPS[op]) return { ok: false, error: `Unknown pipeline operation "${op}"` };
      if ((op === 'replace' || op === 'filter-lines' || op === 'extract') && (st.regex || op === 'extract')) {
        const pat = String(op === 'replace' ? st.find || '' : st.pattern || '');
        const rawFl = String(st.flags || '');
        const fl = op === 'filter-lines' ? rawFl.replace(/g/g, '') : rawFl;
        if (!GLOBAL_SAFE_FLAGS_RE.test(fl))
          return { ok: false, error: `Invalid regex flags "${rawFl}" in step ${i + 1}` };
        if (pat) {
          try {
            new RegExp(pat, fl);
          } catch (e) {
            return { ok: false, error: `Invalid regex in step ${i + 1}: ${e.message}` };
          }
        }
      }
      const nextStep =
        op === 'filter-lines' && st.flags !== undefined
          ? { ...st, op, flags: String(st.flags).replace(/g/g, ''), enabled: st.enabled !== false }
          : { ...st, op, enabled: st.enabled !== false };
      steps.push(nextStep);
    }
    return {
      ok: true,
      tool: {
        ...base,
        steps,
        sampleInput: typeof obj.sampleInput === 'string' ? obj.sampleInput.slice(0, 50000) : '',
      },
    };
  }

  if (mode === 'script') {
    const code = typeof obj.code === 'string' ? obj.code : '';
    if (!code.trim()) return { ok: false, error: 'Script tool code cannot be empty' };
    if (code.length > MAX_SCRIPT_CODE_CHARS) return { ok: false, error: 'Script code exceeds 256 KB limit' };
    const pRes = validateFields(obj.params, 20, 'params');
    if (!pRes.ok) return pRes;
    const wRes = normalizeWidget(obj.widget);
    if (!wRes.ok) return wRes;
    return {
      ok: true,
      tool: {
        ...base,
        code,
        params: pRes.fields,
        ...(wRes.widget ? { widget: wRes.widget } : {}),
        sampleInput: typeof obj.sampleInput === 'string' ? obj.sampleInput.slice(0, 50000) : '',
      },
    };
  }

  return { ok: false, error: 'Invalid tool definition' };
}

// A Home slot that shows the tool's latest result: true, or { span }.
export const WIDGET_SPANS = ['third', 'half', 'full'];
function normalizeWidget(raw) {
  if (raw == null || raw === false) return { ok: true, widget: null };
  if (raw === true) return { ok: true, widget: { span: 'third' } };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'widget must be true or { span }' };
  const span = raw.span == null ? 'third' : String(raw.span);
  if (!WIDGET_SPANS.includes(span))
    return { ok: false, error: `widget.span must be one of ${WIDGET_SPANS.join(', ')}` };
  return { ok: true, widget: { span } };
}

export function validateToolPack(raw, opts = {}) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: 'File is not valid JSON' };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Tool pack must be a JSON object' };
  }
  if (obj.schemaVersion !== TOOL_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported schemaVersion "${obj.schemaVersion}" (expected 1)` };
  }
  if (obj.kind === 'devhub-tool-pack' || Array.isArray(obj.tools)) {
    if (!Array.isArray(obj.tools) || !obj.tools.length) {
      return { ok: false, error: 'Tool pack contains no tools' };
    }
    if (obj.tools.length > 50) return { ok: false, error: 'Tool pack cannot exceed 50 tools' };
    const tools = [];
    const seen = new Set();
    for (let i = 0; i < obj.tools.length; i++) {
      const res = validateCustomTool(obj.tools[i], opts);
      if (!res.ok) return { ok: false, error: `Tool #${i + 1}: ${res.error}` };
      if (seen.has(res.tool.id)) return { ok: false, error: `Duplicate tool id "${res.tool.id}" in pack` };
      seen.add(res.tool.id);
      tools.push(res.tool);
    }
    return { ok: true, tools };
  }
  const single = validateCustomTool(obj, opts);
  if (!single.ok) return single;
  return { ok: true, tools: [single.tool] };
}

/* ---- pure execution engines (zero eval) ---- */
export function renderTemplate(templateStr, values = {}) {
  return String(templateStr ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, expr) => {
    const parts = expr.split('|').map(p => p.trim());
    const head = parts.shift() || '';
    const eqIdx = head.indexOf('=');
    const key = (eqIdx >= 0 ? head.slice(0, eqIdx) : head).trim();
    const defVal = eqIdx >= 0 ? head.slice(eqIdx + 1).trim() : '';
    const rawVal = values[key];
    let val = rawVal === undefined || rawVal === null || rawVal === '' ? defVal : String(rawVal);
    for (const f of parts) {
      const fn = TEMPLATE_FILTERS[f.toLowerCase()];
      if (fn) {
        try {
          val = fn(val);
        } catch (e) {}
      }
    }
    return val;
  });
}

function applyPipelineStep(text, step) {
  const op = step.op;
  switch (op) {
    case 'trim':
      return text.trim();
    case 'lower':
      return text.toLowerCase();
    case 'upper':
      return text.toUpperCase();
    case 'title':
      return toTitle(text);
    case 'kebab':
      return toKebab(text);
    case 'camel':
      return toCamel(text);
    case 'snake':
      return toSnake(text);
    case 'sort':
      return text
        .split(/\r?\n/)
        .sort((a, b) => a.localeCompare(b))
        .join('\n');
    case 'sort-desc':
      return text
        .split(/\r?\n/)
        .sort((a, b) => b.localeCompare(a))
        .join('\n');
    case 'dedupe':
      return [...new Set(text.split(/\r?\n/))].join('\n');
    case 'reverse-lines':
      return text.split(/\r?\n/).reverse().join('\n');
    case 'strip-blank':
      return text
        .split(/\r?\n/)
        .filter(l => l.trim() !== '')
        .join('\n');
    case 'number-lines':
      return text
        .split(/\r?\n/)
        .map((l, i) => `${i + 1}. ${l}`)
        .join('\n');
    case 'prefix-suffix': {
      const p = String(step.prefix ?? ''),
        s = String(step.suffix ?? '');
      return text
        .split(/\r?\n/)
        .map(l => p + l + s)
        .join('\n');
    }
    case 'replace': {
      const find = String(step.find ?? '');
      const repl = String(step.replace ?? '');
      if (!find) return text;
      if (step.regex) {
        const fl = String(step.flags ?? 'g');
        const re = new RegExp(find, fl.includes('g') ? fl : fl + 'g');
        return text.replace(re, repl);
      }
      return text.split(find).join(repl);
    }
    case 'filter-lines': {
      const pat = String(step.pattern ?? '');
      if (!pat) return text;
      const invert = Boolean(step.invert);
      const flags = String(step.flags || '').replace(/g/g, '');
      const re = step.regex ? new RegExp(pat, flags) : null;
      return text
        .split(/\r?\n/)
        .filter(l => {
          const hit = re ? re.test(l) : l.includes(pat);
          return invert ? !hit : hit;
        })
        .join('\n');
    }
    case 'extract': {
      const pat = String(step.pattern ?? '');
      if (!pat) return '';
      const fl = String(step.flags ?? 'g');
      const re = new RegExp(pat, fl.includes('g') ? fl : fl + 'g');
      const joiner = step.join != null ? String(step.join) : '\n';
      const matches = [];
      let m;
      let guard = 0;
      while ((m = re.exec(text)) && guard++ < 10000) {
        matches.push(m[1] !== undefined ? m[1] : m[0]);
        if (m[0] === '') re.lastIndex++;
      }
      return matches.join(joiner);
    }
    case 'base64-encode':
      return utf8ToB64(text);
    case 'base64-decode':
      return b64ToUtf8(text);
    case 'url-encode':
      return encodeURIComponent(text);
    case 'url-decode':
      return decodeURIComponent(text);
    case 'json-pretty':
      return JSON.stringify(JSON.parse(text), null, 2);
    case 'json-minify':
      return JSON.stringify(JSON.parse(text));
    case 'split-join': {
      const sep = step.sep != null ? String(step.sep) : ',';
      const joiner = step.join != null ? String(step.join) : '\n';
      return (sep === '' ? [...text] : text.split(sep)).join(joiner);
    }
    default:
      throw new Error(`Unsupported step "${op}"`);
  }
}

export function runPipeline(input, steps = []) {
  let cur = String(input ?? '');
  const stepResults = [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (!st || st.enabled === false) continue;
    try {
      cur = applyPipelineStep(cur, st);
      stepResults.push({ index: i, op: st.op, length: cur.length });
    } catch (e) {
      return { ok: false, error: e.message || String(e), failedStep: i };
    }
  }
  return { ok: true, output: cur, stepResults };
}
