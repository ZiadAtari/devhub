/* =============================================================================
   STYLE PACK v3 EXPRESSIONS: tokens, color expressions, palette validation,
   shadows, and gradients. Pure (no DOM, never imports pack-v3.js).
   ============================================================================= */
import { HEX3_OR_6_RE, HEX_ANY_RE, clamp, isObj, round } from './lib/guards.js';
import { mixOklabHex, parseHex, rgbToHex } from './lib/color.js';

/* ---------- Shared helpers ---------- */

export const NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;
export const VAR_RE = /^var\(\s*(--[a-z0-9-]{1,40})\s*\)$/;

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

export function splitArgs(text) {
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

export function parsePercent(v) {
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
export function checkColor(v, palette, warn, label) {
  if (typeof v !== 'string' || !compileColor(v, palette)) {
    warn(`${label}: "${String(v).slice(0, 60)}" is not a valid colour or colour expression`);
    return null;
  }
  return v.trim();
}

/* ---------- Lengths, shadows, gradients ---------- */

export function px(v, lo, hi) {
  if (typeof v === 'number' && Number.isFinite(v)) return clamp(round(v), lo, hi);
  if (typeof v === 'string') {
    const m = /^(-?\d*\.?\d+)\s*(px)?$/.exec(v.trim());
    if (m) return clamp(round(Number(m[1])), lo, hi);
  }
  return null;
}

const SHADOW_RE =
  /^(inset\s+)?(-?\d*\.?\d+)(?:px)?\s+(-?\d*\.?\d+)(?:px)?(?:\s+(\d*\.?\d+)(?:px)?)?(?:\s+(-?\d*\.?\d+)(?:px)?)?\s+(.+)$/s;

export function validateShadows(raw, palette, warn, label, { text = false } = {}) {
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

export function compileShadows(list, palette) {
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
export function validPosition(v) {
  if (typeof v !== 'string') return false;
  const parts = v.trim().split(/\s+/);
  return parts.length <= 2 && parts.every(p => POSITION_WORDS.includes(p) || /^-?\d{1,4}(px|%)$/.test(p));
}

export function parseGradientString(s) {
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

export function validateGradient(raw, palette, warn, label) {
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

export function compileGradient(g, palette, opacity = 1) {
  const fade = c => (opacity < 1 ? `color-mix(in srgb, ${c} ${round(opacity * 100, 1)}%, transparent)` : c);
  const stops = g.stops.map(st => `${fade(compileColor(st.color, palette))}${st.pos ? ' ' + st.pos : ''}`).join(', ');
  const rep = g.repeating ? 'repeating-' : '';
  if (g.type === 'linear') return `${rep}linear-gradient(${g.angle ?? 180}deg, ${stops})`;
  if (g.type === 'radial') return `${rep}radial-gradient(${g.shape || 'ellipse'} at ${g.at || 'center'}, ${stops})`;
  return `${rep}conic-gradient(from ${g.angle ?? 0}deg at ${g.at || 'center'}, ${stops})`;
}
