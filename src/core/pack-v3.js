/* =============================================================================
   STYLE PACK v3: typed, offline-safe design primitives for packs.
   - palette + colour expressions ({name}, mix(), alpha(), lighten(), darken())
   - components: whitelisted UI parts x whitelisted properties and states
   - assets (data: images) + layered zone backgrounds
   - effects (glow, bloom, grain, vignette, backdrop blur, liquid glass refraction)
   - motion (durations, easing, hover lift, press depth, named animations)
   - brand (app name + image/text logo) and per-kit accent colours
   Pure: no DOM access, safe for Node tests. Validators collect warnings and drop
   bad entries; builders turn validated values into CSS for a given scheme.
   ============================================================================= */

import { HEX3_OR_6_RE, HEX_ANY_RE, clamp, isObj, isSafeSvgDocument, round } from './lib/guards.js';
import { TEXTURE_PATTERNS, buildPatternLayer } from './lib/patterns.js';
import { mixOklabHex, parseHex, rgbToHex, rgbaString } from './lib/color.js';
import { buildEffectsCss, collectEffectZoneLayers, validateRegisteredEffects } from './effects.js';

export { TEXTURE_PATTERNS, buildPatternLayer as patternLayer, isSafeSvgDocument as isSafeSvg };

/* ---------- Shared helpers ---------- */

const NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;
const VAR_RE = /^var\(\s*(--[a-z0-9-]{1,40})\s*\)$/;

export const KIT_IDS = ['work', 'debug', 'transform', 'inspect', 'web', 'generate', 'reference', 'node'];

/** Extra tokens a v3 pack (or any pack) may set; all are wired into the app CSS. */
export const V3_TOKENS = [
  '--selection-bg',
  '--selection-text',
  '--scrollbar-thumb',
  '--syn-keyword',
  '--syn-string',
  '--syn-number',
  '--syn-comment',
  '--syn-function',
  '--diff-ins-bg',
  '--diff-del-bg',
  '--diff-ins-mark',
  '--diff-del-mark',
  ...KIT_IDS.map(k => `--kit-${k}`),
];

function splitArgs(text) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      out.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(text.slice(start).trim());
  return out;
}

function parsePercent(v) {
  const s = String(v).trim();
  const m = /^(-?\d*\.?\d+)(%)?$/.exec(s);
  if (!m) return null;
  let n = Number(m[1]);
  if (!m[2] && n <= 1) n *= 100;
  return clamp(round(n, 1), 0, 100);
}

/* ---------- Colour expressions ---------- */

/**
 * Compile a colour expression to a CSS colour.
 * palette: { name: expr } (already merged for the scheme). Returns null when invalid.
 */
export function compileColor(expr, palette = {}, depth = 0) {
  if (depth > 8 || typeof expr !== 'string') return null;
  const s = expr.trim();
  if (!s || s.length > 200) return null;
  if (HEX_ANY_RE.test(s)) return s.toLowerCase();
  if (s === 'transparent' || s === 'currentColor' || s === 'white' || s === 'black') return s;
  const vm = VAR_RE.exec(s);
  if (vm) return `var(${vm[1]})`;
  const ref = /^\{([a-z][a-z0-9-]{0,31})\}$/.exec(s);
  if (ref) {
    if (!Object.prototype.hasOwnProperty.call(palette, ref[1])) return null;
    return compileColor(palette[ref[1]], palette, depth + 1);
  }
  const rgb = /^rgba?\(\s*([\d.\s,/%]+)\)$/.exec(s);
  if (rgb) return /^[\d.\s,/%]+$/.test(rgb[1]) ? s.replace(/\s+/g, ' ') : null;
  const fn = /^(mix|alpha|lighten|darken)\((.*)\)$/s.exec(s);
  if (!fn) return null;
  const args = splitArgs(fn[2]);
  if (fn[1] === 'mix') {
    if (args.length < 2 || args.length > 3) return null;
    const a = compileColor(args[0], palette, depth + 1);
    const b = compileColor(args[1], palette, depth + 1);
    const p = args[2] !== undefined ? parsePercent(args[2]) : 50;
    if (!a || !b || p === null) return null;
    return `color-mix(in oklab, ${a} ${p}%, ${b})`;
  }
  if (args.length !== 2) return null;
  const a = compileColor(args[0], palette, depth + 1);
  const p = parsePercent(args[1]);
  if (!a || p === null) return null;
  if (fn[1] === 'alpha') return `color-mix(in srgb, ${a} ${p}%, transparent)`;
  if (fn[1] === 'lighten') return `color-mix(in oklab, ${a} ${round(100 - p, 1)}%, #ffffff)`;
  return `color-mix(in oklab, ${a} ${round(100 - p, 1)}%, #000000)`;
}

/** Evaluate an expression to a 6-digit hex (for seeds), or null. Supports hex, {refs}, mix/lighten/darken (in OKLab). */
export function evalHex(expr, palette = {}, depth = 0) {
  if (depth > 8 || typeof expr !== 'string') return null;
  const s = expr.trim();
  if (HEX3_OR_6_RE.test(s)) {
    const rgb = parseHex(s);
    return rgb ? rgbToHex(...rgb) : null;
  }
  if (s === 'white') return '#ffffff';
  if (s === 'black') return '#000000';
  const ref = /^\{([a-z][a-z0-9-]{0,31})\}$/.exec(s);
  if (ref)
    return Object.prototype.hasOwnProperty.call(palette, ref[1]) ? evalHex(palette[ref[1]], palette, depth + 1) : null;
  const fn = /^(mix|lighten|darken)\((.*)\)$/s.exec(s);
  if (!fn) return null;
  const args = splitArgs(fn[2]);
  const a = evalHex(args[0], palette, depth + 1);
  if (!a) return null;
  let b;
  let p;
  if (fn[1] === 'mix') {
    b = evalHex(args[1] || '', palette, depth + 1);
    p = args[2] !== undefined ? parsePercent(args[2]) : 50;
  } else {
    b = fn[1] === 'lighten' ? '#ffffff' : '#000000';
    const amt = parsePercent(args[1] ?? '');
    p = amt === null ? null : 100 - amt;
  }
  if (!b || p === null) return null;
  return mixOklabHex(a, b, p);
}

/** True when a string should be treated as a colour expression rather than raw CSS. */
export const isColorExpr = v => typeof v === 'string' && /\{[a-z]|^(mix|alpha|lighten|darken)\(/.test(v.trim());

/* ---------- Palette ---------- */

export function validatePalette(raw, warn, label = 'palette') {
  if (!isObj(raw)) {
    warn(`${label} must be an object of name: colour`);
    return undefined;
  }
  const out = {};
  for (const [k, v] of Object.entries(raw).slice(0, 64)) {
    if (!NAME_RE.test(k)) {
      warn(`${label}: invalid colour name "${k}" (use lowercase letters, digits and -)`);
      continue;
    }
    if (typeof v !== 'string' || v.length > 200) {
      warn(`${label}.${k} must be a colour string`);
      continue;
    }
    out[k] = v.trim();
  }
  return out;
}

/** Check that an expression compiles against any palette the pack could provide. */
function checkColor(v, palette, warn, label) {
  if (typeof v !== 'string' || !compileColor(v, palette)) {
    warn(`${label}: "${String(v).slice(0, 60)}" is not a valid colour or colour expression`);
    return null;
  }
  return v.trim();
}

/* ---------- Lengths, shadows, gradients ---------- */

function px(v, lo, hi) {
  if (typeof v === 'number' && Number.isFinite(v)) return clamp(round(v), lo, hi);
  if (typeof v === 'string') {
    const m = /^(-?\d*\.?\d+)\s*(px)?$/.exec(v.trim());
    if (m) return clamp(round(Number(m[1])), lo, hi);
  }
  return null;
}

const SHADOW_RE =
  /^(inset\s+)?(-?\d*\.?\d+)(?:px)?\s+(-?\d*\.?\d+)(?:px)?(?:\s+(\d*\.?\d+)(?:px)?)?(?:\s+(-?\d*\.?\d+)(?:px)?)?\s+(.+)$/s;

function validateShadows(raw, palette, warn, label, { text = false } = {}) {
  if (raw === 'none') return 'none';
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : null;
  if (!list) {
    warn(`${label} must be a shadow string or a list of them`);
    return null;
  }
  const out = [];
  for (const raw of list.slice(0, 6)) {
    // Accept `inset` at either end, as CSS does.
    const item = typeof raw === 'string' ? raw.trim().replace(/^(.*?)\s+inset$/s, 'inset $1') : raw;
    const m = typeof item === 'string' ? SHADOW_RE.exec(item) : null;
    if (!m || (text && (m[1] || m[5] !== undefined)) || !compileColor(m[6], palette)) {
      warn(`${label}: "${String(item).slice(0, 60)}" is not a valid ${text ? 'text ' : ''}shadow`);
      continue;
    }
    out.push(item.trim());
  }
  return out.length ? out : null;
}

function compileShadows(list, palette) {
  if (list === 'none') return 'none';
  return list
    .map(item => {
      const m = SHADOW_RE.exec(item);
      const n = (v, lo, hi) => `${clamp(Number(v), lo, hi)}px`;
      const parts = [m[1] ? 'inset' : '', n(m[2], -64, 64), n(m[3], -64, 64)];
      if (m[4] !== undefined) parts.push(n(m[4], 0, 96));
      if (m[5] !== undefined) parts.push(n(m[5], -48, 48));
      parts.push(compileColor(m[6], palette));
      return parts.filter(Boolean).join(' ');
    })
    .join(', ');
}

const POSITION_WORDS = ['center', 'top', 'bottom', 'left', 'right'];
function validPosition(v) {
  if (typeof v !== 'string') return false;
  const parts = v.trim().split(/\s+/);
  return parts.length <= 2 && parts.every(p => POSITION_WORDS.includes(p) || /^-?\d{1,4}(px|%)$/.test(p));
}

function parseGradientString(s) {
  const m = /^(linear|radial|conic)\((.*)\)$/s.exec(s.trim());
  if (!m) return null;
  const args = splitArgs(m[2]);
  const g = { type: m[1], stops: [] };
  if (m[1] === 'linear' && /^-?\d+(\.\d+)?deg$/.test(args[0])) g.angle = parseFloat(args.shift());
  if (m[1] === 'conic' && /^-?\d+(\.\d+)?deg$/.test(args[0])) g.angle = parseFloat(args.shift());
  if (m[1] !== 'linear' && /^at\s+/.test(args[0] || '')) g.at = args.shift().replace(/^at\s+/, '');
  g.stops = args;
  return g;
}

function validateGradient(raw, palette, warn, label) {
  const g = typeof raw === 'string' ? parseGradientString(raw) : isObj(raw) ? raw : null;
  if (!g || !['linear', 'radial', 'conic'].includes(g.type) || !Array.isArray(g.stops)) {
    warn(`${label}: gradient needs a type (linear, radial or conic) and stops`);
    return null;
  }
  const out = { type: g.type, stops: [] };
  if (g.angle !== undefined) {
    const a = Number(g.angle);
    if (Number.isFinite(a)) out.angle = round(((a % 360) + 360) % 360, 1);
  }
  if (g.at !== undefined) {
    if (validPosition(g.at)) out.at = g.at.trim();
    else warn(`${label}: gradient position "${g.at}" is not allowed`);
  }
  if (g.shape === 'circle' || g.shape === 'ellipse') out.shape = g.shape;
  if (g.repeating === true) out.repeating = true;
  for (const st of g.stops.slice(0, 10)) {
    let color = st;
    let pos;
    if (Array.isArray(st)) [color, pos] = st;
    // Already-normalised stops ({ color, pos }), e.g. a stored pack being validated again on load.
    else if (isObj(st)) [color, pos] = [st.color, st.pos];
    else if (typeof st === 'string') {
      const pm = /^(.*?)\s+(-?\d*\.?\d+(?:%|px|deg))$/s.exec(st.trim());
      if (pm && compileColor(pm[1], palette)) [color, pos] = [pm[1], pm[2]];
    }
    if (!compileColor(color, palette)) {
      warn(`${label}: gradient stop "${String(color).slice(0, 40)}" is not a valid colour`);
      continue;
    }
    const stop = { color: color.trim() };
    if (pos !== undefined) {
      if (typeof pos === 'number') stop.pos = `${clamp(pos, -100, 200)}%`;
      else if (/^-?\d*\.?\d+(%|px|deg)$/.test(String(pos))) stop.pos = String(pos);
    }
    out.stops.push(stop);
  }
  if (out.stops.length < 2) {
    warn(`${label}: a gradient needs at least 2 valid stops`);
    return null;
  }
  return out;
}

function compileGradient(g, palette, opacity = 1) {
  const fade = c => (opacity < 1 ? `color-mix(in srgb, ${c} ${round(opacity * 100, 1)}%, transparent)` : c);
  const stops = g.stops.map(st => `${fade(compileColor(st.color, palette))}${st.pos ? ' ' + st.pos : ''}`).join(', ');
  const rep = g.repeating ? 'repeating-' : '';
  if (g.type === 'linear') return `${rep}linear-gradient(${g.angle ?? 180}deg, ${stops})`;
  if (g.type === 'radial') return `${rep}radial-gradient(${g.shape || 'ellipse'} at ${g.at || 'center'}, ${stops})`;
  return `${rep}conic-gradient(from ${g.angle ?? 0}deg at ${g.at || 'center'}, ${stops})`;
}

/* ---------- Assets ---------- */

const ASSET_MIME = ['png', 'jpeg', 'webp', 'avif', 'gif', 'svg+xml'];
const ASSET_RE = /^data:image\/(png|jpeg|webp|avif|gif|svg\+xml)(;base64)?,(.+)$/s;
export const ASSET_LIMITS = { count: 12, each: 720000, total: 2900000 };

function b64head(b64, n = 16) {
  try {
    const bin = atob(b64.slice(0, 24));
    return bin.slice(0, n);
  } catch (e) {
    return '';
  }
}

function decodeSvg(isB64, body) {
  try {
    if (isB64) {
      return atob(body);
    }
    return decodeURIComponent(body);
  } catch (e) {
    return null;
  }
}

export function validateAsset(uri) {
  if (typeof uri !== 'string') return { ok: false, error: 'must be a data: image URI' };
  const s = uri.trim();
  if (s.length > ASSET_LIMITS.each)
    return { ok: false, error: `is larger than ${Math.round((ASSET_LIMITS.each * 0.75) / 1024)} KB` };
  const m = ASSET_RE.exec(s);
  if (!m || !ASSET_MIME.includes(m[1]))
    return { ok: false, error: 'must be a data:image/(png|jpeg|webp|avif|gif|svg+xml) URI' };
  if (m[1] === 'svg+xml') {
    const text = decodeSvg(Boolean(m[2]), m[3]);
    if (!isSafeSvgDocument(text))
      return { ok: false, error: 'SVG contains scripts, event handlers or external references' };
    return { ok: true, uri: s };
  }
  if (!m[2] || !/^[A-Za-z0-9+/=]+$/.test(m[3])) return { ok: false, error: 'raster images must be base64 encoded' };
  const head = b64head(m[3]);
  const magic = {
    png: head.startsWith('\x89PNG'),
    jpeg: head.startsWith('\xff\xd8\xff'),
    gif: head.startsWith('GIF8'),
    webp: head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP',
    avif: head.slice(4, 8) === 'ftyp',
  };
  if (!magic[m[1]]) return { ok: false, error: `does not look like a ${m[1]} file` };
  return { ok: true, uri: s };
}

export function validateAssets(raw, warn) {
  if (!isObj(raw)) {
    warn('assets must be an object of name: data URI');
    return undefined;
  }
  const out = {};
  let total = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (Object.keys(out).length >= ASSET_LIMITS.count) {
      warn(`assets: only ${ASSET_LIMITS.count} assets are kept`);
      break;
    }
    if (!NAME_RE.test(k)) {
      warn(`assets: invalid asset name "${k}"`);
      continue;
    }
    const r = validateAsset(v);
    if (!r.ok) {
      warn(`assets.${k} ${r.error}`);
      continue;
    }
    if (total + r.uri.length > ASSET_LIMITS.total) {
      warn(`assets.${k} skipped: assets are limited to about 2 MB per pack`);
      continue;
    }
    total += r.uri.length;
    out[k] = r.uri;
  }
  return out;
}

const cssUrl = uri => `url("${uri.replace(/"/g, '%22')}")`;

/* ---------- Components ---------- */

/* Tone classes (`.err`, `.warn`, ...) carry meaning, so a pack's background/colour for a part
   leaves toned elements alone while radius, border, font etc. still apply. */
const TONES = ['err', 'warn', 'ok', 'info', 'acc'];
const BORDER_PROPS = ['border', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft'];
const SHAPE_PROPS = ['radius', ...BORDER_PROPS, 'font', 'weight', 'case', 'tracking', 'italic', 'underline'];
const TONE_PROPS = new Set(['background', 'color', 'textShadow']);

/**
 * Part name -> selector(s), the class that marks its "on"/selected state, optional per-state
 * selector suffixes, tone classes, and the part it inherits from when a pack does not style it.
 */
export const COMPONENT_PARTS = {
  app: { sel: '#app' },
  sidebar: { sel: '#sidebar' },
  brand: { sel: '#sidebar .brand' },
  'brand.logo': { sel: '#sidebar .brand .logo' },
  'brand.name': { sel: '#sidebar .brand > span' },
  'nav.group': { sel: '#sidebar .nav-label' },
  'nav.item': { sel: '#sidebar .nav-item', on: '.active' },
  tabbar: { sel: '#tabbar' },
  tab: { sel: '.wb-tab', on: '.on' },
  topbar: { sel: '.topbar' },
  canvas: { sel: '#view' },
  panel: { sel: '.panel' },
  card: { sel: '.tool-card' },
  slot: { sel: '.hm-slot-card' },
  'slot.head': { sel: '.hm-slot-head' },
  'slot.title': { sel: '.hm-slot-title' },
  'slot.notch': { sel: '.hm-slot-notch' },
  'stage.title': { sel: '.hm-stage-date h2' },
  clock: { sel: '.hm-clock' },
  'smart-input': { sel: '.hsmart' },
  button: { sel: '.btn' },
  'button.primary': { sel: '.btn.primary' },
  'button.ghost': { sel: '.btn.ghost' },
  'button.danger': { sel: '.btn.danger' },
  input: { sel: '.input' },
  code: { sel: 'pre.code, .code-out' },
  chip: { sel: '.chip', tones: TONES },
  segment: { sel: '.seg button', on: '.on' },
  kbd: { sel: '.kbd' },
  modal: { sel: '.modal' },
  menu: { sel: '.menu, .dh-sug' },
  'menu.item': { sel: '.menu button, .dh-select-opt', on: '.is-selected' },
  select: {
    sel: 'select.input, .dh-select-trigger.input',
    on: '.is-open',
    inherit: { from: 'input', props: [...SHAPE_PROPS, 'background', 'shadow', 'color'] },
  },
  toast: { sel: '.toast', tones: ['error'] }, // error toasts keep their red
  // Shared tool parts. Each one follows a broader part (`inherit.from`) until the pack styles it itself,
  // so packs written before these parts existed still reach every tool.
  badge: { sel: '.badge', tones: TONES, inherit: { from: 'chip', props: SHAPE_PROPS } },
  alert: { sel: '.alert, .msg, .banner', tones: TONES, inherit: { from: 'panel', props: ['radius', ...BORDER_PROPS] } },
  stat: {
    sel: '.stat, .mini',
    on: '.on',
    tones: TONES,
    inherit: { from: 'card', props: [...SHAPE_PROPS, 'background', 'shadow'] },
  },
  editor: {
    sel: '.rx',
    states: { focus: '.is-focused' },
    inherit: { from: 'input', props: [...SHAPE_PROPS, 'background', 'shadow', 'color'] },
  },
  ticket: { sel: '.board .card', inherit: { from: 'card' } },
  'segment.group': { sel: '.seg', inherit: { from: 'input', props: ['radius', ...BORDER_PROPS] } },
  'table.head': { sel: '.tbl th, table.list th' },
};
export const COMPONENT_STATES = ['hover', 'active', 'focus', 'on', 'disabled'];
const STATE_SUFFIX = { hover: ':hover', active: ':active', focus: ':focus-visible', disabled: ':disabled' };
const TOOL_PART_RE = /^tool:([a-z][a-z0-9-]{0,31})$/;
const customComponentParts = new Map();

export function registerComponentPart(name, def) {
  if (!name || typeof name !== 'string' || !def || typeof def.sel !== 'string') {
    throw new Error('Component part needs name and { sel }');
  }
  customComponentParts.set(name, { ...def });
}

export function resolveComponentPart(name) {
  if (!name || typeof name !== 'string') return null;
  if (COMPONENT_PARTS[name]) return COMPONENT_PARTS[name];
  if (customComponentParts.has(name)) return customComponentParts.get(name);
  const tm = TOOL_PART_RE.exec(name);
  if (tm) return { sel: `[data-tool="${tm[1]}"]` };
  return null;
}

function parseComponentKey(key) {
  if (key.startsWith('tool:')) {
    const last = key.lastIndexOf(':');
    if (last > 4) return { part: key.slice(0, last), state: key.slice(last + 1) };
    return { part: key, state: undefined };
  }
  const first = key.indexOf(':');
  if (first >= 0) return { part: key.slice(0, first), state: key.slice(first + 1) };
  return { part: key, state: undefined };
}

export const ANIMATIONS = ['pulse', 'breathe', 'glow-pulse', 'blink', 'float', 'rise', 'sweep'];
const CASES = { upper: 'uppercase', lower: 'lowercase', capitalize: 'capitalize', none: 'none' };
const BORDER_RE = /^(\d*\.?\d+)(?:px)?\s+(solid|dashed|dotted|double|none)\s+(.+)$/s;
export const BLENDS = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'soft-light',
  'hard-light',
  'color-dodge',
  'color-burn',
  'difference',
  'luminosity',
];

function validateBorderValue(v, palette, warn, label) {
  if (v === 'none') return 'none';
  const m = typeof v === 'string' ? BORDER_RE.exec(v.trim()) : null;
  if (!m || !compileColor(m[3], palette)) {
    warn(`${label}: border must look like "1px solid <colour>"`);
    return null;
  }
  return v.trim();
}
function compileBorderValue(v, palette) {
  if (v === 'none') return 'none';
  const m = BORDER_RE.exec(v);
  return `${clamp(Number(m[1]), 0, 12)}px ${m[2]} ${compileColor(m[3], palette)}`;
}

function validatePaint(raw, palette, warn, label, assets) {
  const layers = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (const [i, layer] of layers.slice(0, 4).entries()) {
    const l = `${label}[${i}]`;
    if (typeof layer === 'string') {
      if (/^(linear|radial|conic)\(/.test(layer.trim())) {
        const g = validateGradient(layer, palette, warn, l);
        if (g) out.push({ gradient: g });
      } else if (checkColor(layer, palette, warn, l)) {
        out.push({ color: layer.trim() });
      }
      continue;
    }
    if (!isObj(layer)) {
      warn(`${l}: expected a colour, gradient or layer object`);
      continue;
    }
    const entry = {};
    if (layer.color !== undefined) {
      if (checkColor(layer.color, palette, warn, `${l}.color`)) entry.color = layer.color.trim();
    } else if (layer.gradient !== undefined || layer.type) {
      const g = validateGradient(layer.gradient ?? layer, palette, warn, `${l}.gradient`);
      if (g) entry.gradient = g;
    } else if (layer.image !== undefined) {
      if (typeof layer.image === 'string' && (!assets || assets[layer.image])) entry.image = layer.image;
      else warn(`${l}.image: no asset named "${layer.image}"`);
    } else if (layer.pattern !== undefined) {
      if (TEXTURE_PATTERNS.includes(layer.pattern) && layer.pattern !== 'none') {
        entry.pattern = layer.pattern;
        entry.pitch = clamp(Math.round(Number(layer.pitch) || 8), 3, 64);
        if (layer.patternColor !== undefined && checkColor(layer.patternColor, palette, warn, `${l}.patternColor`)) {
          entry.patternColor = layer.patternColor.trim();
        }
      } else warn(`${l}.pattern "${layer.pattern}" is not a known pattern`);
    }
    if (!entry.color && !entry.gradient && !entry.image && !entry.pattern) continue;
    if (layer.opacity !== undefined) entry.opacity = round(clamp(Number(layer.opacity) || 0, 0, 1));
    if (layer.size !== undefined) {
      if (['cover', 'contain', 'auto'].includes(layer.size)) entry.size = layer.size;
      else if (px(layer.size, 1, 2048) !== null) entry.size = px(layer.size, 1, 2048);
      else warn(`${l}.size must be cover, contain, auto or a pixel size`);
    }
    if (layer.position !== undefined) {
      if (validPosition(layer.position)) entry.position = layer.position.trim();
      else warn(`${l}.position "${layer.position}" is not allowed`);
    }
    if (layer.repeat !== undefined) {
      if (['repeat', 'no-repeat', 'repeat-x', 'repeat-y', 'space', 'round'].includes(layer.repeat))
        entry.repeat = layer.repeat;
      else warn(`${l}.repeat "${layer.repeat}" is not allowed`);
    }
    if (layer.blend !== undefined) {
      if (BLENDS.includes(layer.blend)) entry.blend = layer.blend;
      else warn(`${l}.blend "${layer.blend}" is not a blend mode`);
    }
    if (layer.attachment === 'fixed' || layer.attachment === 'scroll' || layer.attachment === 'local') {
      entry.attachment = layer.attachment;
    }
    out.push(entry);
  }
  return out.length ? out : null;
}

/** Turn validated paint layers into background-* declarations. */
function compilePaint(layers, palette, assets, baseVar) {
  const imgs = [];
  const sizes = [];
  const poss = [];
  const reps = [];
  const blends = [];
  const atts = [];
  let color = '';
  const push = (img, l, blend, layerCount = 1) => {
    imgs.push(img);
    const sz = l.size === undefined ? 'auto' : typeof l.size === 'number' ? `${l.size}px` : l.size;
    const pos = l.position || '0 0';
    const rep = l.repeat || (l.image || l.pattern ? 'repeat' : 'no-repeat');
    const bl = blend || 'normal';
    const att = l.attachment || 'scroll';
    for (let n = 0; n < layerCount; n++) {
      sizes.push(sz);
      poss.push(pos);
      reps.push(rep);
      blends.push(bl);
      atts.push(att);
    }
  };
  for (const l of layers) {
    const op = l.opacity ?? 1;
    if (l.color) {
      const c = compileColor(l.color, palette);
      const cc = op < 1 ? `color-mix(in srgb, ${c} ${round(op * 100, 1)}%, transparent)` : c;
      if (l === layers[layers.length - 1] && !l.blend) color = cc;
      else push(`linear-gradient(${cc}, ${cc})`, { ...l, size: 'auto' }, l.blend);
    } else if (l.gradient) {
      push(compileGradient(l.gradient, palette, op), { size: 'auto', ...l }, l.blend);
    } else if (l.pattern) {
      const col = compileColor(l.patternColor || 'var(--track-tick)', palette) || 'var(--track-tick)';
      const g = buildPatternLayer(
        l.pattern,
        l.pitch,
        op < 1 ? `color-mix(in srgb, ${col} ${round(op * 100, 1)}%, transparent)` : col,
      );
      if (g)
        push(
          g.image,
          { ...l, size: g.size, position: l.position || g.pos, repeat: l.repeat || 'repeat' },
          l.blend,
          g.double ? 2 : 1,
        );
    } else if (l.raw) {
      push(l.raw, l, l.blend);
    } else if (l.image && assets?.[l.image]) {
      if (op < 1 && baseVar) {
        // Fade an image towards the zone's own surface colour: a veil layer above it.
        const veil = `color-mix(in srgb, var(${baseVar}) ${round((1 - op) * 100, 1)}%, transparent)`;
        push(
          `linear-gradient(${veil}, ${veil})`,
          { size: 'auto', repeat: 'no-repeat', attachment: l.attachment },
          'normal',
        );
      }
      push(cssUrl(assets[l.image]), l, l.blend);
    }
  }
  const decl = [];
  if (imgs.length) {
    decl.push(`background-image:${imgs.join(', ')}`);
    decl.push(`background-size:${sizes.join(', ')}`);
    decl.push(`background-position:${poss.join(', ')}`);
    decl.push(`background-repeat:${reps.join(', ')}`);
    if (blends.some(b => b !== 'normal')) decl.push(`background-blend-mode:${blends.join(', ')}`);
    if (atts.some(a => a !== 'scroll')) decl.push(`background-attachment:${atts.join(', ')}`);
  }
  if (color) decl.push(`background-color:${color}`);
  return decl;
}

const COMPONENT_PROPS = {
  background: 'paint',
  color: 'color',
  border: 'border',
  borderTop: 'border',
  borderRight: 'border',
  borderBottom: 'border',
  borderLeft: 'border',
  radius: 'radius',
  shadow: 'shadow',
  textShadow: 'textShadow',
  font: 'font',
  weight: 'weight',
  size: 'size',
  case: 'case',
  tracking: 'tracking',
  italic: 'bool',
  underline: 'bool',
  padding: 'padding',
  height: 'height',
  opacity: 'opacity',
  blur: 'blur',
  lift: 'lift',
  effect: 'effect',
  animation: 'animation',
};
export const COMPONENT_PROP_NAMES = Object.keys(COMPONENT_PROPS);

function validateProps(raw, palette, warn, label, assets) {
  if (!isObj(raw)) {
    warn(`${label} must be an object of style properties`);
    return null;
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const kind = COMPONENT_PROPS[k];
    const l = `${label}.${k}`;
    if (!kind) {
      warn(`${l}: unknown property (allowed: ${COMPONENT_PROP_NAMES.join(', ')})`);
      continue;
    }
    let val = null;
    switch (kind) {
      case 'paint':
        val = validatePaint(v, palette, warn, l, assets);
        break;
      case 'color':
        val = checkColor(v, palette, warn, l);
        break;
      case 'border':
        val = validateBorderValue(v, palette, warn, l);
        break;
      case 'radius': {
        const list = Array.isArray(v) ? v : [v];
        const nums = list.slice(0, 4).map(x => px(x, 0, 999));
        if (nums.length && nums.every(n => n !== null)) val = nums;
        else warn(`${l} must be a number or a list of up to 4 numbers`);
        break;
      }
      case 'shadow':
        val = validateShadows(v, palette, warn, l);
        break;
      case 'textShadow':
        val = validateShadows(v, palette, warn, l, { text: true });
        break;
      case 'font':
        if (['sans', 'mono', 'display'].includes(v)) val = v;
        else warn(`${l} must be sans, mono or display`);
        break;
      case 'weight': {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 100 && n <= 900) val = Math.round(n / 50) * 50;
        else warn(`${l} must be 100–900`);
        break;
      }
      case 'size':
        val = px(v, 8, 64);
        if (val === null) warn(`${l} must be a pixel size`);
        break;
      case 'case':
        if (CASES[v]) val = v;
        else warn(`${l} must be upper, lower, capitalize or none`);
        break;
      case 'tracking': {
        const n = Number(v);
        if (Number.isFinite(n)) val = round(clamp(n, -0.1, 0.4), 3);
        else warn(`${l} must be a number of em`);
        break;
      }
      case 'bool':
        val = Boolean(v);
        break;
      case 'padding': {
        const list = Array.isArray(v) ? v : [v];
        const nums = list.slice(0, 4).map(x => px(x, 0, 64));
        if (nums.length && nums.every(n => n !== null)) val = nums;
        else warn(`${l} must be a number or a list of up to 4 numbers`);
        break;
      }
      case 'height':
        val = px(v, 12, 160);
        if (val === null) warn(`${l} must be a pixel size`);
        break;
      case 'opacity':
        if (Number.isFinite(Number(v))) val = round(clamp(Number(v), 0, 1));
        else warn(`${l} must be 0–1`);
        break;
      case 'blur':
        val = px(v, 0, 40);
        if (val === null) warn(`${l} must be 0–40 (px)`);
        break;
      case 'lift':
        val = px(v, -12, 12);
        if (val === null) warn(`${l} must be -12–12 (px)`);
        break;
      case 'effect':
        if (['glow', 'bloom', 'none'].includes(v)) val = v;
        else warn(`${l} must be glow, bloom or none`);
        break;
      case 'animation':
        val = validateAnimationRef(v, warn, l);
        break;
    }
    if (val !== null && val !== undefined) out[k] = val;
  }
  return Object.keys(out).length ? out : null;
}

function validateAnimationRef(v, warn, l) {
  const a = typeof v === 'string' ? { name: v } : isObj(v) ? v : null;
  if (!a || !ANIMATIONS.includes(a.name)) {
    warn(`${l}: animation must be one of ${ANIMATIONS.join(', ')}`);
    return null;
  }
  const out = { name: a.name };
  if (a.duration !== undefined) out.duration = clamp(Math.round(Number(a.duration) || 0), 100, 20000);
  if (a.delay !== undefined) out.delay = clamp(Math.round(Number(a.delay) || 0), 0, 10000);
  if (a.iterations !== undefined) {
    out.iterations = a.iterations === 'infinite' ? 'infinite' : clamp(Math.round(Number(a.iterations) || 1), 1, 50);
  }
  return out;
}

export function validateComponents(raw, palette, warn, assets, label = 'components') {
  if (!isObj(raw)) {
    warn(`${label} must be an object of "part" or "part:state" keys`);
    return undefined;
  }
  // Nested states ({ "tab": { "hover": {...} } }) are the same as "tab:hover" keys.
  const flat = {};
  for (const [key, props] of Object.entries(raw)) {
    const parsed = parseComponentKey(key);
    if (!isObj(props) || parsed.state !== undefined) {
      flat[key] = props;
      continue;
    }
    const own = {};
    for (const [k, v] of Object.entries(props)) {
      if (COMPONENT_STATES.includes(k) && isObj(v)) flat[`${key}:${k}`] = { ...(raw[`${key}:${k}`] || {}), ...v };
      else own[k] = v;
    }
    flat[key] = own;
  }
  const out = {};
  for (const [key, props] of Object.entries(flat)) {
    const { part, state } = parseComponentKey(key);
    const def = resolveComponentPart(part);
    if (!def || (state && state.includes(':'))) {
      warn(`${label}: unknown part "${key}" (parts: ${Object.keys(COMPONENT_PARTS).join(', ')}, or tool:<id>)`);
      continue;
    }
    if (state !== undefined && !COMPONENT_STATES.includes(state)) {
      warn(`${label}: unknown state "${state}" in "${key}" (states: ${COMPONENT_STATES.join(', ')})`);
      continue;
    }
    if (state === 'on' && !def.on) {
      warn(`${label}: "${part}" has no on state`);
      continue;
    }
    const p = validateProps(props, palette, warn, `${label}["${key}"]`, assets);
    if (p) out[key] = p;
  }
  return out;
}

/* ---------- Backgrounds ---------- */

export const BACKGROUND_ZONES = {
  canvas: { sel: '#view', base: '--bg' },
  sidebar: { sel: '#sidebar', base: '--rail-bg' },
  tabbar: { sel: '#tabbar', base: '--bg2' },
  topbar: { sel: '.topbar', base: '--bg' },
  stage: { sel: '.hm-stage', base: '--bg' },
  panel: { sel: '.panel', base: '--panel' },
  slot: { sel: '.hm-slot-card', base: '--slot-bg' },
  'slot-head': { sel: '.hm-slot-head', base: '--slot-head-bg' },
  card: { sel: '.tool-card', base: '--slot-bg' },
  modal: { sel: '.modal', base: '--panel' },
};

export function validateBackgrounds(raw, palette, warn, assets, label = 'backgrounds') {
  if (!isObj(raw)) {
    warn(`${label} must be an object of zone: layers`);
    return undefined;
  }
  const out = {};
  for (const [zone, layers] of Object.entries(raw)) {
    if (!BACKGROUND_ZONES[zone]) {
      warn(`${label}: unknown zone "${zone}" (zones: ${Object.keys(BACKGROUND_ZONES).join(', ')})`);
      continue;
    }
    const v = validatePaint(layers, palette, warn, `${label}.${zone}`, assets);
    if (v) out[zone] = v;
  }
  return out;
}

/* ---------- Effects ---------- */

function validateTargets(v, warn, label, allowed = null) {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
  const out = [];
  for (const t of list.slice(0, 16)) {
    const ok = allowed ? allowed.includes(t) : Boolean(resolveComponentPart(t));
    if (ok) out.push(t);
    else warn(`${label}: unknown target "${t}"`);
  }
  return out;
}

export function validateEffects(raw, palette, warn, label = 'effects') {
  return validateRegisteredEffects(raw, {
    palette,
    warn,
    label,
    checkColor,
    px,
    validateTargets,
    BACKGROUND_ZONES,
    BLENDS,
  });
}

/* ---------- Motion ---------- */

const EASINGS = {
  linear: 'linear',
  ease: 'ease',
  'ease-out': 'cubic-bezier(.2,.7,.2,1)',
  'ease-in-out': 'cubic-bezier(.65,0,.35,1)',
  spring: 'cubic-bezier(0.22, 1, 0.36, 1)',
  snap: 'cubic-bezier(.2,.9,.1,1)',
};

export function validateMotion(raw, warn, label = 'motion') {
  if (!isObj(raw)) {
    warn(`${label} must be an object`);
    return undefined;
  }
  const out = {};
  if (raw.duration !== undefined) {
    const n = Number(raw.duration);
    if (Number.isFinite(n)) out.duration = clamp(Math.round(n), 0, 800);
    else warn(`${label}.duration must be milliseconds`);
  }
  if (raw.easing !== undefined) {
    if (EASINGS[raw.easing]) out.easing = raw.easing;
    else if (
      Array.isArray(raw.easing) &&
      raw.easing.length === 4 &&
      raw.easing.every(n => Number.isFinite(Number(n)))
    ) {
      out.easing = raw.easing.map((n, i) => round(i % 2 ? clamp(Number(n), -2, 3) : clamp(Number(n), 0, 1), 3));
    } else warn(`${label}.easing must be ${Object.keys(EASINGS).join(', ')} or [x1, y1, x2, y2]`);
  }
  if (raw.hoverLift !== undefined) out.hoverLift = px(raw.hoverLift, 0, 8) ?? 0;
  if (raw.pressDepth !== undefined) out.pressDepth = px(raw.pressDepth, 0, 6) ?? 0;
  if (raw.animations !== undefined) {
    // Also accept a map: { "slot.notch": "pulse" } or { "slot.notch": { name, duration } }.
    const list = isObj(raw.animations)
      ? Object.entries(raw.animations).map(([target, a]) => (isObj(a) ? { ...a, target } : { target, name: a }))
      : raw.animations;
    if (!Array.isArray(list)) warn(`${label}.animations must be a list or a map of part to animation`);
    else {
      out.animations = [];
      for (const [i, a] of list.slice(0, 12).entries()) {
        if (!isObj(a) || !resolveComponentPart(a.target)) {
          warn(`${label}.animations[${i}] needs a target part`);
          continue;
        }
        const ref = validateAnimationRef(a, warn, `${label}.animations[${i}]`);
        if (ref) out.animations.push({ target: a.target, ...ref });
      }
    }
  }
  return out;
}

/* ---------- Brand & kit accents ---------- */

export function validateBrand(raw, warn, assets, label = 'brand') {
  if (!isObj(raw)) {
    warn(`${label} must be an object`);
    return undefined;
  }
  const out = {};
  if (raw.name !== undefined) {
    if (typeof raw.name === 'string' && /^[^<>]{0,24}$/.test(raw.name.trim())) out.name = raw.name.trim();
    else warn(`${label}.name must be up to 24 characters`);
  }
  if (raw.logo !== undefined) {
    if (typeof raw.logo === 'string' && raw.logo.startsWith('asset:')) {
      const id = raw.logo.slice(6);
      if (!assets || assets[id]) out.logo = raw.logo;
      else warn(`${label}.logo: no asset named "${id}"`);
    } else if (typeof raw.logo === 'string' && /^[^<>]{1,6}$/.test(raw.logo.trim())) out.logo = raw.logo.trim();
    else warn(`${label}.logo must be 1–6 characters or "asset:<name>"`);
  }
  if (raw.hideName !== undefined) out.hideName = Boolean(raw.hideName);
  return out;
}

export function validateKitAccents(raw, palette, warn, label = 'dynamic.kitAccents') {
  if (typeof raw === 'boolean') return raw;
  if (!isObj(raw)) {
    warn(`${label} must be true/false or an object of kit: colour`);
    return undefined;
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!KIT_IDS.includes(k)) {
      warn(`${label}: unknown kit "${k}" (kits: ${KIT_IDS.join(', ')})`);
      continue;
    }
    if (checkColor(v, palette, warn, `${label}.${k}`)) out[k] = v.trim();
  }
  return out;
}

/* ---------- CSS builders ---------- */

function stateSuffix(def, state) {
  if (!state) return '';
  if (state === 'on') return def.on || '';
  return def.states?.[state] ?? STATE_SUFFIX[state] ?? '';
}

/** Selector for a part (and state). `untoned` skips elements that carry one of the part's tone classes. */
export function partSelector(part, state, { untoned = false } = {}) {
  const def = resolveComponentPart(part);
  if (!def) return '';
  const notTone = untoned && def.tones ? def.tones.map(t => `:not(.${t})`).join('') : '';
  const suffix = stateSuffix(def, state);
  return def.sel
    .split(',')
    .map(s => `${s.trim()}${notTone}${suffix}`)
    .join(', ');
}

/**
 * Pack components plus the entries that inheriting parts (badge, alert, editor...) pick up from
 * their parent part, for every state the pack styled on the parent and not on the child.
 */
export function expandInheritedComponents(components = {}) {
  const out = [];
  const keys = Object.keys(components);
  for (const [child, def] of Object.entries(COMPONENT_PARTS)) {
    if (!def.inherit) continue;
    const { from, props } = def.inherit;
    for (const key of keys) {
      const { part, state } = parseComponentKey(key);
      if (part !== from) continue;
      if (state === 'on' && !def.on) continue;
      const childKey = state ? `${child}:${state}` : child;
      if (components[childKey]) continue;
      const picked = {};
      for (const [k, v] of Object.entries(components[key])) {
        if (INHERIT_SKIP.has(k)) continue;
        if (props && !props.includes(k)) continue;
        picked[k] = v;
      }
      if (Object.keys(picked).length) out.push([childKey, picked]);
    }
  }
  return [...out, ...Object.entries(components)];
}
const INHERIT_SKIP = new Set(['animation', 'effect', 'height', 'padding', 'size', 'opacity']);

function compileProps(props, palette, assets, ctx) {
  const d = [];
  const fx = [];
  for (const [k, v] of Object.entries(props)) {
    switch (k) {
      case 'background':
        d.push(...compilePaint(v, palette, assets, ''));
        if (!v.some(l => l.color)) d.push('background-color:transparent');
        break;
      case 'color':
        d.push(`color:${compileColor(v, palette)}`);
        break;
      case 'border':
        d.push(`border:${compileBorderValue(v, palette)}`);
        break;
      case 'borderTop':
      case 'borderRight':
      case 'borderBottom':
      case 'borderLeft':
        d.push(`border-${k.slice(6).toLowerCase()}:${compileBorderValue(v, palette)}`);
        break;
      case 'radius':
        d.push(`border-radius:${v.map(n => `${n}px`).join(' ')}`);
        break;
      case 'shadow':
        fx.push(['box', compileShadows(v, palette)]);
        break;
      case 'textShadow':
        d.push(`text-shadow:${compileShadows(v, palette)}`);
        break;
      case 'font':
        d.push(`font-family:${v === 'display' ? 'var(--display-font, var(--sans))' : `var(--${v})`}`);
        break;
      case 'weight':
        d.push(`font-weight:${v}`);
        break;
      case 'size':
        d.push(`font-size:${v}px`);
        break;
      case 'case':
        d.push(`text-transform:${CASES[v]}`);
        break;
      case 'tracking':
        d.push(`letter-spacing:${v}em`);
        break;
      case 'italic':
        d.push(`font-style:${v ? 'italic' : 'normal'}`);
        break;
      case 'underline':
        d.push(`text-decoration:${v ? 'underline' : 'none'}`);
        break;
      case 'padding':
        d.push(`padding:${v.map(n => `${n}px`).join(' ')}`);
        break;
      case 'height':
        d.push(`height:${v}px`, `min-height:${v}px`);
        break;
      case 'opacity':
        d.push(`opacity:${v}`);
        break;
      case 'blur':
        d.push(`backdrop-filter:blur(${v}px)`, `-webkit-backdrop-filter:blur(${v}px)`);
        break;
      case 'lift':
        d.push(`transform:translateY(${-v}px)`);
        break;
      case 'effect':
        if (v === 'glow') fx.push(['glow']);
        else if (v === 'bloom')
          d.push(`text-shadow:0 0 var(--fx-bloom-radius, 10px) var(--fx-bloom-color, var(--accent))`);
        else d.push('filter:none');
        break;
      case 'animation':
        ctx.animations.push({ sel: null, ...v });
        if (v.name !== 'glow-pulse') d.push(animationDecl(v));
        break;
    }
  }
  const box = fx.find(f => f[0] === 'box');
  if (box) d.push(`box-shadow:${box[1]}`);
  if (fx.some(f => f[0] === 'glow'))
    d.push('filter:drop-shadow(0 0 var(--fx-glow-radius, 12px) var(--fx-glow-color, var(--accent)))');
  return d;
}

function partPseudoSelector(part, state, pseudo) {
  const def = resolveComponentPart(part);
  if (!def) return '';
  const suffix = stateSuffix(def, state);
  return def.sel
    .split(',')
    .map(s => `${s.trim()}${suffix}${pseudo}`)
    .join(', ');
}

function animationDecl(a) {
  const dur = a.duration ?? (a.name === 'rise' || a.name === 'sweep' ? 420 : 2400);
  const it = a.iterations ?? (a.name === 'rise' || a.name === 'sweep' ? 1 : 'infinite');
  return `animation:dh-${a.name} ${dur}ms var(--fx-ease, ease-in-out) ${a.delay ?? 0}ms ${it} both`;
}

const KEYFRAMES = {
  pulse: '0%,100%{opacity:1}50%{opacity:.55}',
  breathe: '0%,100%{transform:scale(1)}50%{transform:scale(1.035)}',
  'glow-pulse': '0%,100%{opacity:0}50%{opacity:1}',
  blink: '0%,49%{opacity:1}50%,100%{opacity:.15}',
  float: '0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}',
  rise: 'from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}',
  sweep: 'from{opacity:0;clip-path:inset(0 100% 0 0)}to{opacity:1;clip-path:inset(0 0 0 0)}',
};

const motionWrap = css => (css ? `@media (prefers-reduced-motion: no-preference){\n${css}\n}` : '');

function buildRailTopTextureCss(t) {
  if (!t || t.pattern === 'none') return '';
  const op = Math.max(0, Math.min(0.45, Number(t.opacity ?? 0.16)));
  if (op <= 0) return '';
  const col =
    t.color && parseHex(t.color)
      ? rgbaString(t.color, op)
      : `color-mix(in srgb, var(--rail-text, #f1f0ec) ${Math.round(op * 100)}%, transparent)`;
  const grad = buildPatternLayer(t.pattern, Math.min(48, Number(t.pitch) || 6), col);
  if (!grad) return '';
  const h = Math.max(4, Math.min(32, Number(t.height || 12)));
  return (
    `#sidebar::before{content:'';display:block;width:100%;height:${h}px;margin:-2px 0 8px;flex:none;background-image:${grad.image};background-size:${grad.size};background-position:${grad.pos};border-bottom:1px solid var(--rail-border,var(--border));padding-bottom:4px;background-clip:content-box;}` +
    `[data-sidebar='collapsed'] #sidebar::before{height:8px;}@media(max-width:900px){#sidebar::before{height:8px;}}`
  );
}

/**
 * Build the `@layer pack` stylesheet for zones, components and motion (effects live in `effects.js`).
 */
export function buildDesignPackCss(c, opts = {}) {
  if (opts.safeMode) return '';
  const palette = c.palette || {};
  const assets = c.assets || {};
  const rules = [];
  const motionRules = [];
  const used = new Set();
  const ctx = { animations: [] };

  const mo = c.motion || {};
  if (mo.easing) {
    const e = Array.isArray(mo.easing) ? `cubic-bezier(${mo.easing.join(',')})` : EASINGS[mo.easing];
    rules.push(`:root{--fx-ease:${e}}`);
  }
  if (mo.duration !== undefined) {
    rules.push(`:root{--dh-menu-dur:${Math.max(0, Math.round(mo.duration))}ms}`);
  }

  // Zone backgrounds composed with effect zone layers (grain, vignette, custom effect plugins).
  const zoneLayers = {};
  const baseZones = c.zones || c.backgrounds || {};
  for (const [zone, layers] of Object.entries(baseZones)) {
    if (zone === 'rail-top') {
      const topCss = buildRailTopTextureCss(layers);
      if (topCss) rules.push(topCss);
      continue;
    }
    if (Array.isArray(layers) && layers.length) zoneLayers[zone] = [...layers];
  }
  const fxZones = collectEffectZoneLayers(c.effects, { palette });
  for (const [zone, layers] of Object.entries(fxZones)) {
    zoneLayers[zone] = [...layers, ...(zoneLayers[zone] || [])];
  }
  for (const [zone, layers] of Object.entries(zoneLayers)) {
    const def = BACKGROUND_ZONES[zone];
    if (!def) continue;
    const decl = compilePaint(layers, palette, assets, def.base);
    if (decl.length) rules.push(`${def.sel}{${decl.join(';')}}`);
  }

  const emitGlowPulse = (part, state, anim) => {
    const baseSel = partSelector(part, state);
    const pseudoSel = partPseudoSelector(part, state, '::after');
    if (!baseSel || !pseudoSel) return;
    motionRules.push(`${baseSel}{position:relative}`);
    motionRules.push(
      `${pseudoSel}{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:0 0 var(--fx-glow-radius, 12px) var(--fx-glow-color, var(--accent));will-change:opacity;${animationDecl(anim)}}`,
    );
  };

  // Components.
  for (const [key, allProps] of expandInheritedComponents(c.components || {})) {
    const { part, state } = parseComponentKey(key);
    const sel = partSelector(part, state);
    if (!sel) continue;
    // Toned parts (chip.err, badge.warn...) keep their meaning colours: paint goes to untoned ones only.
    let props = allProps;
    if (resolveComponentPart(part)?.tones) {
      props = {};
      const paint = {};
      for (const [k, v] of Object.entries(allProps)) (TONE_PROPS.has(k) ? paint : props)[k] = v;
      const paintDecl = Object.keys(paint).length ? compileProps(paint, palette, assets, ctx) : [];
      if (paintDecl.length) rules.push(`${partSelector(part, state, { untoned: true })}{${paintDecl.join(';')}}`);
    }
    const decl = compileProps(props, palette, assets, ctx);
    for (const a of ctx.animations.splice(0)) {
      used.add(a.name);
      if (a.name === 'glow-pulse') emitGlowPulse(part, state, a);
    }
    const animDecl = decl.filter(x => x.startsWith('animation:'));
    const rest = decl.filter(x => !x.startsWith('animation:'));
    if (rest.length) rules.push(`${sel}{${rest.join(';')}}`);
    if (animDecl.length) motionRules.push(`${sel}{${animDecl.join(';')}}`);
  }

  // Motion.
  const interactive = [
    '.btn',
    '#sidebar .nav-item',
    '.tool-card',
    '.wb-tab',
    '.chip',
    '.seg button',
    '.input',
    '.dh-select-trigger',
    '.dh-select-chev',
    '.menu button',
    '.hm-slot-card',
  ];
  if (mo.duration !== undefined || mo.easing) {
    const parts = [];
    if (mo.duration !== undefined) parts.push(`transition-duration:${mo.duration}ms`);
    if (mo.easing) parts.push('transition-timing-function:var(--fx-ease)');
    rules.push(`${interactive.join(', ')}{${parts.join(';')}}`);
  }
  if (mo.hoverLift) {
    motionRules.push(
      `.tool-card:hover, .btn:not(.ghost):hover, .hm-launch-chip:hover{transform:translateY(-${mo.hoverLift}px)}`,
    );
  }
  if (mo.pressDepth) motionRules.push(`.btn:active, .tool-card:active{transform:translateY(${mo.pressDepth}px)}`);
  for (const a of mo.animations || []) {
    used.add(a.name);
    if (a.name === 'glow-pulse') emitGlowPulse(a.target, undefined, a);
    else {
      const sel = partSelector(a.target);
      if (sel) motionRules.push(`${sel}{${animationDecl(a)}}`);
    }
  }
  for (const name of used) motionRules.unshift(`@keyframes dh-${name}{${KEYFRAMES[name]}}`);

  const body = [...rules, motionWrap(motionRules.join('\n'))].filter(Boolean).join('\n');
  return body ? `@layer pack {\n${body}\n}` : '';
}

/**
 * Build both `@layer pack` and `@layer effects` CSS for a compiled pack/design object.
 */
export function buildV3Css(c, opts = {}) {
  if (opts.safeMode) return '';
  const palette = c.palette || {};
  const packCss = buildDesignPackCss(c, opts);
  const fxCss = buildEffectsCss(c.effects, { palette, safeMode: opts.safeMode, compileColor, partSelector });
  return [packCss, fxCss].filter(Boolean).join('\n');
}

/** Compile per-kit accent colours to tokens. */
export function kitAccentTokens(kitAccents, palette) {
  if (!isObj(kitAccents)) return {};
  const out = {};
  for (const [k, v] of Object.entries(kitAccents)) {
    const c = compileColor(v, palette);
    if (c) out[`--kit-${k}`] = c;
  }
  return out;
}

export const assetUrl = cssUrl;

/** Selectors for a list of parts, for runtime effects that query the DOM. */
export function partQuerySelectors(parts = []) {
  return parts.flatMap(p => {
    const def = resolveComponentPart(p);
    return def ? def.sel.split(',').map(s => s.trim()) : [];
  });
}

/** [{ part, sel }] for each part, in order (first match wins at runtime). */
export function partQueryList(parts = []) {
  return parts.filter(p => resolveComponentPart(p)).map(part => ({ part, sel: partQuerySelectors([part]).join(', ') }));
}
