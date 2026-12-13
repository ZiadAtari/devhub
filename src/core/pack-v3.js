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

/* ---------- Shared helpers ---------- */

const NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const VAR_RE = /^var\(\s*(--[a-z0-9-]{1,40})\s*\)$/;
const isObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const clamp = (n, lo, hi) => (n < lo ? lo : n > hi ? hi : n);
const round = (n, d = 2) => Number(Number(n).toFixed(d));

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
  if (HEX_RE.test(s)) return s.toLowerCase();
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

function hexToRgbArr(hex) {
  let h = hex.slice(1);
  if (h.length === 3) h = h.replace(/./g, c => c + c);
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
const rgbArrToHex = rgb => '#' + rgb.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

/** Evaluate an expression to a 6-digit hex (for seeds), or null. Supports hex, {refs}, mix/lighten/darken. */
export function evalHex(expr, palette = {}, depth = 0) {
  if (depth > 8 || typeof expr !== 'string') return null;
  const s = expr.trim();
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s)) return rgbArrToHex(hexToRgbArr(s.toLowerCase()));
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
  const ra = hexToRgbArr(a);
  const rb = hexToRgbArr(b);
  return rgbArrToHex(ra.map((v, i) => (v * p + rb[i] * (100 - p)) / 100));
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

/** SVG used as a CSS background never runs scripts, but reject active content anyway. */
export function isSafeSvg(text) {
  if (typeof text !== 'string' || !/<svg[\s>]/i.test(text)) return false;
  if (/<script|<foreignObject|<iframe|<object|<embed|javascript:|\bon[a-z]+\s*=|@import/i.test(text)) return false;
  const refs = text.match(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi) || [];
  for (const r of refs) {
    const v = r.replace(/^[^=]*=\s*["']|["']$/g, '');
    if (!v.startsWith('#') && !/^data:image\/(png|jpeg|webp|avif|gif);base64,/.test(v)) return false;
  }
  const urls = text.match(/url\(\s*['"]?([^)'"]*)/gi) || [];
  return urls.every(u => /url\(\s*['"]?#/.test(u));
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
    if (!isSafeSvg(text)) return { ok: false, error: 'SVG contains scripts, event handlers or external references' };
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

/** Part name -> selector(s) and the class that marks its "on"/selected state. */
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
  chip: { sel: '.chip' },
  segment: { sel: '.seg button', on: '.on' },
  kbd: { sel: '.kbd' },
  modal: { sel: '.modal' },
  menu: { sel: '.menu' },
  toast: { sel: '.toast' },
};
export const COMPONENT_STATES = ['hover', 'active', 'focus', 'on', 'disabled'];
const STATE_SUFFIX = { hover: ':hover', active: ':active', focus: ':focus-visible', disabled: ':disabled' };

export const ANIMATIONS = ['pulse', 'breathe', 'glow-pulse', 'blink', 'float', 'rise', 'sweep'];
const CASES = { upper: 'uppercase', lower: 'lowercase', capitalize: 'capitalize', none: 'none' };
const BORDER_RE = /^(\d*\.?\d+)(?:px)?\s+(solid|dashed|dotted|double|none)\s+(.+)$/s;
const BLENDS = [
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
  const push = (img, l, blend) => {
    imgs.push(img);
    sizes.push(l.size === undefined ? 'auto' : typeof l.size === 'number' ? `${l.size}px` : l.size);
    poss.push(l.position || '0 0');
    reps.push(l.repeat || (l.image || l.pattern ? 'repeat' : 'no-repeat'));
    blends.push(blend || 'normal');
    atts.push(l.attachment || 'scroll');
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
      const col = compileColor(l.patternColor || 'var(--track-tick)', palette);
      const g = patternLayer(
        l.pattern,
        l.pitch,
        op < 1 ? `color-mix(in srgb, ${col} ${round(op * 100, 1)}%, transparent)` : col,
      );
      if (g)
        push(g.image, { ...l, size: g.size, position: l.position || g.pos, repeat: l.repeat || 'repeat' }, l.blend);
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

export const TEXTURE_PATTERNS = [
  'none',
  'speaker-grille',
  'micro-grid',
  'dot-paper',
  'brushed',
  'scanlines',
  'diagonal-hatch',
];

export function patternLayer(pattern, pitch, colorCss) {
  const p = clamp(Number(pitch) || 6, 3, 64);
  const half = Math.max(1, round(p * 0.5));
  switch (pattern) {
    case 'speaker-grille':
      return {
        image: `radial-gradient(circle, ${colorCss} 1.15px, transparent 1.25px)`,
        size: `${p}px ${Math.max(4, p - 1)}px`,
        pos: '1px 1px',
      };
    case 'micro-grid':
      return {
        image: `linear-gradient(to right, ${colorCss} 1px, transparent 1px), linear-gradient(to bottom, ${colorCss} 1px, transparent 1px)`,
        size: `${p}px ${p}px`,
        pos: '0 0',
        double: true,
      };
    case 'dot-paper':
      return {
        image: `radial-gradient(circle, ${colorCss} 1px, transparent 1.1px)`,
        size: `${p}px ${p}px`,
        pos: `${half}px ${half}px`,
      };
    case 'brushed':
      return {
        image: `repeating-linear-gradient(90deg, ${colorCss} 0px, ${colorCss} 1px, transparent 1px, transparent ${Math.max(3, Math.round(p / 2))}px)`,
        size: 'auto',
        pos: '0 0',
      };
    case 'scanlines':
      return {
        image: `repeating-linear-gradient(0deg, ${colorCss} 0px, ${colorCss} 1px, transparent 1px, transparent ${p}px)`,
        size: 'auto',
        pos: '0 0',
      };
    case 'diagonal-hatch':
      return {
        image: `repeating-linear-gradient(-45deg, ${colorCss} 0px, ${colorCss} 1px, transparent 1px, transparent ${p}px)`,
        size: 'auto',
        pos: '0 0',
      };
    default:
      return null;
  }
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
    if (!isObj(props) || key.includes(':')) {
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
    const [part, state, ...rest] = key.split(':');
    if (!COMPONENT_PARTS[part] || rest.length) {
      warn(`${label}: unknown part "${key}" (parts: ${Object.keys(COMPONENT_PARTS).join(', ')})`);
      continue;
    }
    if (state !== undefined && !COMPONENT_STATES.includes(state)) {
      warn(`${label}: unknown state "${state}" in "${key}" (states: ${COMPONENT_STATES.join(', ')})`);
      continue;
    }
    if (state === 'on' && !COMPONENT_PARTS[part].on) {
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

const PART_LIST = () => Object.keys(COMPONENT_PARTS);
function validateTargets(v, warn, label, allowed = PART_LIST()) {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
  const out = [];
  for (const t of list.slice(0, 16)) {
    if (allowed.includes(t)) out.push(t);
    else warn(`${label}: unknown target "${t}"`);
  }
  return out;
}

export function validateEffects(raw, palette, warn, label = 'effects') {
  if (!isObj(raw)) {
    warn(`${label} must be an object`);
    return undefined;
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const l = `${label}.${k}`;
    if (!isObj(v)) {
      warn(`${l} must be an object`);
      continue;
    }
    if (k === 'glow' || k === 'bloom') {
      const e = { radius: px(v.radius ?? 12, 0, 48) ?? 12, targets: validateTargets(v.targets, warn, `${l}.targets`) };
      if (v.color !== undefined && checkColor(v.color, palette, warn, `${l}.color`)) e.color = v.color.trim();
      if (v.strength !== undefined) e.strength = round(clamp(Number(v.strength) || 0, 0, 1));
      if (e.targets.length) out[k] = e;
      else warn(`${l} needs at least one target`);
    } else if (k === 'grain') {
      const zones = validateTargets(v.zones ?? ['canvas'], warn, `${l}.zones`, Object.keys(BACKGROUND_ZONES));
      if (!zones.length) continue;
      out.grain = {
        opacity: round(clamp(Number(v.opacity ?? 0.08) || 0, 0, 0.4)),
        size: clamp(Math.round(Number(v.size) || 180), 64, 512),
        frequency: round(clamp(Number(v.frequency ?? 0.8) || 0.8, 0.2, 2)),
        zones,
      };
      if (v.blend !== undefined && BLENDS.includes(v.blend)) out.grain.blend = v.blend;
    } else if (k === 'vignette') {
      const e = {
        opacity: round(clamp(Number(v.opacity ?? 0.35) || 0, 0, 0.9)),
        zones: validateTargets(v.zones ?? ['canvas'], warn, `${l}.zones`, Object.keys(BACKGROUND_ZONES)),
      };
      if (v.color !== undefined && checkColor(v.color, palette, warn, `${l}.color`)) e.color = v.color.trim();
      if (e.zones.length) out.vignette = e;
    } else if (k === 'backdrop') {
      const e = {
        blur: px(v.blur ?? 12, 0, 40) ?? 12,
        targets: validateTargets(v.targets ?? ['modal', 'menu'], warn, `${l}.targets`),
      };
      if (v.saturate !== undefined) e.saturate = round(clamp(Number(v.saturate) || 1, 0.5, 2));
      if (e.targets.length) out.backdrop = e;
    } else if (k === 'glass') {
      const targets = validateTargets(v.targets ?? ['modal', 'menu'], warn, `${l}.targets`);
      if (!targets.length) {
        warn(`${l} needs at least one target`);
        continue;
      }
      const n = (key, def, lo, hi, d = 2) => {
        if (v[key] === undefined) return def;
        const x = Number(v[key]);
        if (!Number.isFinite(x)) {
          warn(`${l}.${key} must be a number (${lo}–${hi})`);
          return def;
        }
        return round(clamp(x, lo, hi), d);
      };
      const e = {
        targets,
        refraction: n('refraction', 48, 0, 120, 1),
        aberration: n('aberration', 6, 0, 24, 1),
        bevel: n('bevel', 18, 2, 64, 1),
        frost: n('frost', 0.5, 0, 12),
        saturate: n('saturate', 1.8, 0.5, 3),
        brightness: n('brightness', 1.02, 0.5, 1.5),
        specular: n('specular', 0.5, 0, 1),
        fallbackBlur: n('fallbackBlur', 20, 0, 40, 1),
      };
      if (v.opaque !== undefined && checkColor(v.opaque, palette, warn, `${l}.opaque`)) e.opaque = v.opaque.trim();
      if (v.scrim !== undefined && checkColor(v.scrim, palette, warn, `${l}.scrim`)) e.scrim = v.scrim.trim();
      if (v.parts !== undefined) {
        // Per-part lens overrides, e.g. heavier frost on modals that sit over busy content.
        if (!isObj(v.parts))
          warn(`${l}.parts must be an object of part: { refraction, aberration, bevel, frost, specular }`);
        else {
          const parts = {};
          for (const [part, o] of Object.entries(v.parts)) {
            if (!targets.includes(part) || !isObj(o)) {
              warn(`${l}.parts.${part}: not one of the glass targets`);
              continue;
            }
            const sub = {};
            const lim = { refraction: [0, 120], aberration: [0, 24], bevel: [2, 64], frost: [0, 12], specular: [0, 1] };
            for (const [key, val] of Object.entries(o)) {
              const x = Number(val);
              if (!lim[key] || !Number.isFinite(x)) warn(`${l}.parts.${part}.${key} is not allowed`);
              else sub[key] = round(clamp(x, lim[key][0], lim[key][1]));
            }
            if (Object.keys(sub).length) parts[part] = sub;
          }
          if (Object.keys(parts).length) e.parts = parts;
        }
      }
      out.glass = e;
    } else {
      warn(`${label}: unknown effect "${k}" (effects: glow, bloom, grain, vignette, backdrop, glass)`);
    }
  }
  return out;
}

function grainUri(e) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${e.size}' height='${e.size}'><filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${e.frequency}' numOctaves='3' stitchTiles='stitch'/><feColorMatrix type='saturate' values='0'/></filter><rect width='100%' height='100%' filter='url(%23g)' opacity='${e.opacity}'/></svg>`;
  return `url("data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/"/g, '%22')}")`;
}

/* ---------- Motion ---------- */

const EASINGS = {
  linear: 'linear',
  ease: 'ease',
  'ease-out': 'cubic-bezier(.2,.7,.2,1)',
  'ease-in-out': 'cubic-bezier(.65,0,.35,1)',
  spring: 'cubic-bezier(.34,1.56,.64,1)',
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
        if (!isObj(a) || !COMPONENT_PARTS[a.target]) {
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

/** Specificity boost so typed component rules beat built-in material rules without !important. */
export const BOOST = ':root:not(#dh-pk-a):not(#dh-pk-b)';

function partSelector(part, state) {
  const def = COMPONENT_PARTS[part];
  const suffix = state === 'on' ? def.on : state ? STATE_SUFFIX[state] : '';
  return def.sel
    .split(',')
    .map(s => `${BOOST} ${s.trim()}${suffix}`)
    .join(', ');
}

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
        d.push(animationDecl(v));
        break;
    }
  }
  const box = fx.find(f => f[0] === 'box');
  if (box) d.push(`box-shadow:${box[1]}`);
  if (fx.some(f => f[0] === 'glow'))
    d.push('filter:drop-shadow(0 0 var(--fx-glow-radius, 12px) var(--fx-glow-color, var(--accent)))');
  return d;
}

function animationDecl(a) {
  const dur = a.duration ?? (a.name === 'rise' || a.name === 'sweep' ? 420 : 2400);
  const it = a.iterations ?? (a.name === 'rise' || a.name === 'sweep' ? 1 : 'infinite');
  return `animation:dh-${a.name} ${dur}ms var(--fx-ease, ease-in-out) ${a.delay ?? 0}ms ${it} both`;
}

const KEYFRAMES = {
  pulse: '0%,100%{opacity:1}50%{opacity:.55}',
  breathe: '0%,100%{transform:scale(1)}50%{transform:scale(1.035)}',
  'glow-pulse':
    '0%,100%{filter:drop-shadow(0 0 0 transparent)}50%{filter:drop-shadow(0 0 var(--fx-glow-radius, 12px) var(--fx-glow-color, var(--accent)))}',
  blink: '0%,49%{opacity:1}50%,100%{opacity:.15}',
  float: '0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}',
  rise: 'from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}',
  sweep: 'from{opacity:0;clip-path:inset(0 100% 0 0)}to{opacity:1;clip-path:inset(0 0 0 0)}',
};

const motionWrap = css => (css ? `@media (prefers-reduced-motion: no-preference){\n${css}\n}` : '');

/**
 * Build the generated stylesheet for the v3 blocks of a compiled pack.
 * c: { palette, assets, components, backgrounds, effects, motion, textures? }
 */
export function buildV3Css(c, opts = {}) {
  const palette = c.palette || {};
  const assets = c.assets || {};
  const rules = [];
  const motionRules = [];
  const used = new Set();
  const ctx = { animations: [] };

  // Effects -> custom properties consumed by component rules and keyframes.
  const fx = c.effects || {};
  const vars = [];
  if (fx.glow) {
    vars.push(`--fx-glow-radius:${fx.glow.radius}px`);
    if (fx.glow.color) vars.push(`--fx-glow-color:${compileColor(fx.glow.color, palette)}`);
  }
  if (fx.bloom) {
    vars.push(`--fx-bloom-radius:${fx.bloom.radius}px`);
    if (fx.bloom.color) vars.push(`--fx-bloom-color:${compileColor(fx.bloom.color, palette)}`);
  }
  const mo = c.motion || {};
  if (mo.easing)
    vars.push(`--fx-ease:${Array.isArray(mo.easing) ? `cubic-bezier(${mo.easing.join(',')})` : EASINGS[mo.easing]}`);
  if (vars.length) rules.push(`:root{${vars.join(';')}}`);

  // Zone backgrounds (+ grain and vignette layers, + legacy textures handed in as layers).
  const zoneLayers = {};
  for (const [zone, layers] of Object.entries(c.backgrounds || {})) zoneLayers[zone] = [...layers];
  if (fx.vignette) {
    const col = fx.vignette.color || '#000000';
    for (const z of fx.vignette.zones) {
      (zoneLayers[z] ||= []).unshift({
        gradient: {
          type: 'radial',
          shape: 'ellipse',
          at: 'center',
          stops: [{ color: 'transparent', pos: '55%' }, { color: col }],
        },
        opacity: fx.vignette.opacity,
        attachment: z === 'canvas' ? 'local' : undefined,
      });
    }
  }
  if (fx.grain) {
    // Procedural grain: an SVG noise tile generated here (no user content), as the top layer.
    for (const z of fx.grain.zones) {
      (zoneLayers[z] ||= []).unshift({
        raw: grainUri(fx.grain),
        size: fx.grain.size,
        repeat: 'repeat',
        blend: fx.grain.blend || 'overlay',
      });
    }
  }
  for (const [zone, layers] of Object.entries(zoneLayers)) {
    const def = BACKGROUND_ZONES[zone];
    const decl = compilePaint(layers, palette, assets, def.base);
    if (decl.length) rules.push(`${BOOST} ${def.sel}{${decl.join(';')}}`);
  }

  // Components.
  for (const [key, props] of Object.entries(c.components || {})) {
    const [part, state] = key.split(':');
    const decl = compileProps(props, palette, assets, ctx);
    for (const a of ctx.animations.splice(0)) used.add(a.name);
    const animDecl = decl.filter(x => x.startsWith('animation:'));
    const rest = decl.filter(x => !x.startsWith('animation:'));
    if (rest.length) rules.push(`${partSelector(part, state)}{${rest.join(';')}}`);
    if (animDecl.length) motionRules.push(`${partSelector(part, state)}{${animDecl.join(';')}}`);
  }

  // Effects that target parts.
  if (fx.glow) {
    for (const t of fx.glow.targets) {
      rules.push(
        `${partSelector(t)}{filter:drop-shadow(0 0 var(--fx-glow-radius) var(--fx-glow-color, var(--accent)))}`,
      );
    }
  }
  if (fx.bloom) {
    for (const t of fx.bloom.targets) {
      rules.push(`${partSelector(t)}{text-shadow:0 0 var(--fx-bloom-radius) var(--fx-bloom-color, var(--accent))}`);
    }
  }
  if (fx.backdrop) {
    const f = `blur(${fx.backdrop.blur}px)${fx.backdrop.saturate ? ` saturate(${fx.backdrop.saturate})` : ''}`;
    for (const t of fx.backdrop.targets)
      rules.push(`${partSelector(t)}{backdrop-filter:${f};-webkit-backdrop-filter:${f}}`);
  }

  if (fx.glass) {
    // Frosted glass everywhere; Chromium upgrades it to refraction at runtime (liquid-glass.js).
    const g = fx.glass;
    const f = `blur(${g.fallbackBlur}px) saturate(${g.saturate})`;
    const sel = g.targets.map(t => partSelector(t)).join(', ');
    rules.push(`${sel}{backdrop-filter:${f};-webkit-backdrop-filter:${f}}`);
    if (g.targets.includes('modal')) {
      // The overlay's own blur would make it the modal's backdrop root, so the glass would only
      // see a flat scrim. Drop it and lighten the scrim: the modal bends the page itself.
      rules.push(
        `${BOOST} .overlay{backdrop-filter:none;-webkit-backdrop-filter:none;background:${g.scrim ? compileColor(g.scrim, palette) : 'rgba(6, 8, 16, 0.4)'}}`,
      );
    }
    const solid = g.opaque ? compileColor(g.opaque, palette) : 'var(--panel)';
    rules.push(
      `@media (prefers-reduced-transparency: reduce){${sel}{backdrop-filter:none;-webkit-backdrop-filter:none;background-color:${solid}}}`,
    );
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
    '.hm-slot-card',
  ];
  if (mo.duration !== undefined || mo.easing) {
    const parts = [];
    if (mo.duration !== undefined) parts.push(`transition-duration:${mo.duration}ms`);
    if (mo.easing) parts.push('transition-timing-function:var(--fx-ease)');
    rules.push(`${interactive.map(s => `${BOOST} ${s}`).join(', ')}{${parts.join(';')}}`);
  }
  if (mo.hoverLift) {
    motionRules.push(
      `${BOOST} .tool-card:hover, ${BOOST} .btn:not(.ghost):hover, ${BOOST} .hm-launch-chip:hover{transform:translateY(-${mo.hoverLift}px)}`,
    );
  }
  if (mo.pressDepth)
    motionRules.push(`${BOOST} .btn:active, ${BOOST} .tool-card:active{transform:translateY(${mo.pressDepth}px)}`);
  for (const a of mo.animations || []) {
    used.add(a.name);
    motionRules.push(`${partSelector(a.target)}{${animationDecl(a)}}`);
  }
  for (const name of used) motionRules.unshift(`@keyframes dh-${name}{${KEYFRAMES[name]}}`);

  if (opts.safeMode) return '';
  return [...rules, motionWrap(motionRules.join('\n'))].filter(Boolean).join('\n');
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

/** Plain (unboosted) selectors for a list of parts, for runtime effects that query the DOM. */
export function partQuerySelectors(parts = []) {
  return parts.flatMap(p => (COMPONENT_PARTS[p] ? COMPONENT_PARTS[p].sel.split(',').map(s => s.trim()) : []));
}

/** [{ part, sel }] for each part, in order (first match wins at runtime). */
export function partQueryList(parts = []) {
  return parts.filter(p => COMPONENT_PARTS[p]).map(part => ({ part, sel: partQuerySelectors([part]).join(', ') }));
}
