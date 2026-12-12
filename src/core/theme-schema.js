/* Pure Schema v1, v2 & v3 Style Pack validator & CSS sanitizer (no DOM dependencies, safe for Node CLI/tests). */
import {
  V3_TOKENS,
  compileColor,
  evalHex,
  isColorExpr,
  validateAssets,
  validateBackgrounds,
  validateBrand,
  validateComponents,
  validateEffects,
  validateKitAccents,
  validateMotion,
  validatePalette,
} from './pack-v3.js';

export const THEME_SCHEMA_VERSION = 3;

export const ALLOWED_TOKENS = [
  '--bg',
  '--bg2',
  '--rail-bg',
  '--rail-border',
  '--rail-text',
  '--rail-muted',
  '--panel',
  '--panel2',
  '--slot-bg',
  '--hover',
  '--border',
  '--border2',
  '--track-tick',
  '--text',
  '--muted',
  '--faint',
  '--accent',
  '--accent2',
  '--accent-weak',
  '--on-accent',
  '--focus-ring',
  '--ok',
  '--ok-weak',
  '--warn',
  '--warn-weak',
  '--err',
  '--err-weak',
  '--p1',
  '--p2',
  '--p3',
  '--p4',
  '--j-k',
  '--j-s',
  '--j-n',
  '--j-l',
  '--radius',
  '--radius-sm',
  '--radius-lg',
  '--border-w',
  '--sidebar-w',
  '--control-h',
  '--control-h-sm',
  '--panel-pad',
  '--grid-gap',
  '--view-pad-y',
  '--view-pad-x',
  '--font-size',
  '--code-font-size',
  '--label-tracking',
  '--display-font',
  '--btn-bg',
  '--btn-border',
  '--btn-text',
  '--input-bg',
  '--slot-head-bg',
  '--tabbar-bg',
  '--accent-1',
  '--accent-2',
  '--accent-3',
  '--accent-4',
  '--bevel-hi',
  '--bevel-lo',
  '--well-shadow',
  '--grille-color',
  '--depth',
  '--panel-shadow',
  '--card-shadow',
  '--mono',
  '--sans',
  '--shadow',
  ...V3_TOKENS,
];

export const APPEARANCE_OPTIONS = {
  density: ['compact', 'comfortable', 'spacious'],
  surface: ['clean', 'bordered', 'elevated', 'soft'],
  radius: ['sharp', 'rounded', 'soft'],
  sidebar: ['expanded', 'compact', 'collapsed'],
  fontScale: ['sm', 'md', 'lg'],
  skin: ['minimal', 'glass', 'bento'],
  shell: ['workbench', 'sidebar'],
};

export const MATERIAL_OPTIONS = {
  enclosure: ['flat', 'hairline', 'elevated', 'beveled', 'frosted', 'inset-tray', 'wireframe', 'hard-offset'],
  controls: ['flat', 'keycap', 'outlined', 'pill', 'hard-press'],
  iconButtons: ['match', 'square', 'rounded', 'circle'],
  wells: ['flat', 'recessed', 'underlined', 'terminal'],
  tabs: ['folder', 'rocker', 'pill', 'underline'],
  borders: ['none', 'hairline', 'crisp', 'bold'],
  indicator: ['notch', 'led', 'tri-led', 'bar', 'none'],
  motion: ['snappy', 'tactile', 'smooth', 'instant'],
};

export const TEXTURE_OPTIONS = {
  zone: ['rail-top', 'rail-bg', 'tabbar', 'canvas', 'slot-head'],
  pattern: ['none', 'speaker-grille', 'micro-grid', 'dot-paper', 'brushed', 'scanlines', 'diagonal-hatch'],
};

export const TYPOGRAPHY_OPTIONS = {
  labelStyle: ['normal', 'uppercase', 'mono-stencil'],
  brandStyle: ['normal', 'uppercase', 'mono'],
  clockStyle: ['inline', 'digital-readout', 'pill', 'hidden'],
};

export const CHROME_OPTIONS = {
  brandMark: ['bar-bottom', 'solid', 'outline', 'dot', 'hidden'],
  sidebarPosition: ['left', 'right', 'top'],
  toolCards: ['tile', 'list', 'matrix'],
};

export const DYNAMIC_OPTIONS = {
  focusDimming: ['none', 'subtle', 'deep'],
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_SET = new Set(ALLOWED_TOKENS);
const ID_RE = /^[a-z0-9-]+$/;
const UNSAFE_CSS_RE = /[;{}<>]|url\s*\(|expression\s*\(|@import/i;
const FONT_FAMILY_RE = /^[a-zA-Z0-9 _-]{1,48}$/;
const WOFF2_URI_RE = /^data:font\/woff2;base64,([A-Za-z0-9+/=]+)$/;
const LOGO_SAFE_RE = /^[^<>]{1,6}$/;
const FONT_WEIGHT_RE = /^([1-9]\d{0,2}|1000)(?:\s+([1-9]\d{0,2}|1000))?$/;
/** One bundled font per role: sans, mono and display. */
export const MAX_PACK_FONTS = 3;
const clampNum = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return n < min ? min : n > max ? max : n;
};

class PackError extends Error {}

/** Validation context: strict mode throws on the first problem; lenient mode collects warnings. */
function makeCtx(lenient) {
  const warnings = [];
  return {
    lenient,
    warnings,
    warn(msg) {
      if (!lenient) throw new PackError(msg);
      warnings.push(msg);
    },
    note(msg) {
      warnings.push(msg);
    },
  };
}
const strictly = fn => {
  try {
    return fn(makeCtx(false));
  } catch (e) {
    if (e instanceof PackError) return { ok: false, error: e.message };
    throw e;
  }
};
const isObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function pickEnums(raw, options, label, ctx, out = {}) {
  for (const [key, allowed] of Object.entries(options)) {
    if (raw[key] === undefined) continue;
    if (typeof raw[key] !== 'string' || !allowed.includes(raw[key])) {
      ctx.warn(`Invalid ${label}.${key} "${raw[key]}" (expected ${allowed.join(', ')})`);
      continue;
    }
    out[key] = raw[key];
  }
  return out;
}

function appearanceBlock(raw, ctx, palette) {
  if (!isObj(raw)) {
    ctx.warn('Theme appearance must be a JSON object');
    return undefined;
  }
  const clean = pickEnums(raw, APPEARANCE_OPTIONS, 'appearance', ctx);
  if (raw.accent !== undefined) {
    if (isObj(raw.accent) && palette) {
      const acc = {};
      for (const s of ['dark', 'light']) {
        if (raw.accent[s] === undefined) continue;
        if (evalHex(String(raw.accent[s]), palette)) acc[s] = String(raw.accent[s]).trim();
        else ctx.warn(`appearance.accent.${s} must be a hex colour or palette colour`);
      }
      if (Object.keys(acc).length) clean.accent = acc;
    } else if (typeof raw.accent !== 'string' || (raw.accent !== '' && !HEX_COLOR_RE.test(raw.accent.trim()))) {
      ctx.warn('appearance.accent must be empty or a 6-digit hex color (#rrggbb)');
    } else {
      clean.accent = raw.accent.trim();
    }
  }
  return clean;
}

export function validateAppearance(raw) {
  return strictly(ctx => ({ ok: true, appearance: appearanceBlock(raw, ctx) }));
}

export function sanitizeCustomCss(rawCss) {
  if (rawCss == null || rawCss === '') return { ok: true, css: '', warnings: [] };
  if (typeof rawCss !== 'string') return { ok: false, css: '', warnings: ['Custom CSS must be a string'] };
  const warnings = [];
  let css = rawCss.slice(0, 16384);
  if (rawCss.length > 16384) warnings.push('Custom CSS truncated to 16 KB');

  const rules = [
    [/@import\b[^;]*;?/gi, 'Removed @import rule'],
    [/@charset\b[^;]*;?/gi, 'Removed @charset rule'],
    [/@namespace\b[^;]*;?/gi, 'Removed @namespace rule'],
    [/url\s*\([^)]*\)/gi, 'Removed url(...) reference'],
    [/expression\s*\([^)]*\)/gi, 'Removed expression(...)'],
    [/behavior\s*:[^;}]*/gi, 'Removed behavior property'],
    [/-moz-binding\s*:[^;}]*/gi, 'Removed -moz-binding property'],
    [/javascript\s*:/gi, 'Removed javascript: protocol'],
    [/<\/?style[^>]*>/gi, 'Removed <style> tag'],
    [/[<>]/g, 'Removed angle brackets'],
  ];
  for (const [re, msg] of rules) {
    if (re.test(css)) {
      warnings.push(msg);
      css = css.replace(re, '');
    }
  }
  return { ok: true, css: css.trim(), warnings };
}

export function validateFontEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return { ok: false, error: 'Font entry must be an object' };
  }
  if (!['sans', 'mono', 'display'].includes(entry.role)) {
    return { ok: false, error: 'Font role must be "sans", "mono", or "display"' };
  }
  if (typeof entry.family !== 'string' || !FONT_FAMILY_RE.test(entry.family.trim())) {
    return { ok: false, error: 'Font family must be 1–48 alphanumeric/space/-/_ characters' };
  }
  if (typeof entry.dataUri !== 'string' || entry.dataUri.length > 350000) {
    return { ok: false, error: 'Font dataUri exceeds 250 KB limit' };
  }
  const m = WOFF2_URI_RE.exec(entry.dataUri.trim());
  if (!m) {
    return { ok: false, error: 'Font must be a base64 data:font/woff2 URI' };
  }
  // Verify WOFF2 magic bytes ('wOF2' -> base64 starts with 'd09G' + [M-P])
  if (!/^d09G[MNOP]/.test(m[1])) {
    return { ok: false, error: 'Invalid WOFF2 font header' };
  }
  const font = {
    role: entry.role,
    family: entry.family.trim(),
    dataUri: entry.dataUri.trim(),
  };
  // Optional @font-face descriptors. A variable font needs its weight range ("100 900"),
  // otherwise the browser treats it as a single 400 face and fakes bold.
  if (entry.weight !== undefined && entry.weight !== '') {
    const m2 = FONT_WEIGHT_RE.exec(String(entry.weight).trim());
    if (!m2) return { ok: false, error: 'Font weight must be 1–1000 or a range like "100 900"' };
    const lo = Number(m2[1]);
    const hi = m2[2] ? Number(m2[2]) : lo;
    font.weight = lo === hi ? String(lo) : `${Math.min(lo, hi)} ${Math.max(lo, hi)}`;
  }
  if (entry.style !== undefined && entry.style !== '') {
    if (entry.style !== 'normal' && entry.style !== 'italic') {
      return { ok: false, error: 'Font style must be "normal" or "italic"' };
    }
    font.style = entry.style;
  }
  return { ok: true, font };
}

function tokenMap(rawMap, label, ctx, palette) {
  if (!isObj(rawMap)) {
    ctx.warn(`Theme ${label} must be an object`);
    return undefined;
  }
  const clean = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (!ALLOWED_SET.has(k)) {
      ctx.warn(`Disallowed CSS token "${k}"`);
      continue;
    }
    if (typeof v === 'string' && isColorExpr(v) && v.length <= 300) {
      if (compileColor(v, palette)) clean[k] = v.trim();
      else ctx.warn(`Token "${k}": "${v.slice(0, 60)}" is not a valid colour expression`);
      continue;
    }
    if (typeof v !== 'string' || !v.trim() || v.length > 300 || UNSAFE_CSS_RE.test(v)) {
      ctx.warn(`Unsafe or invalid value for token "${k}"`);
      continue;
    }
    clean[k] = v.trim();
  }
  return clean;
}

function seedBlock(rawSeed, ctx, palette) {
  if (!isObj(rawSeed)) {
    ctx.warn('Scheme seed must be an object');
    return undefined;
  }
  const clean = {};
  for (const k of ['canvas', 'rail', 'panel', 'ink', 'accent', 'accent2']) {
    if (rawSeed[k] === undefined || rawSeed[k] === '') continue;
    const v = rawSeed[k];
    if (typeof v === 'string' && HEX_COLOR_RE.test(v.trim())) clean[k] = v.trim().toLowerCase();
    else if (typeof v === 'string' && isColorExpr(v) && evalHex(v, palette)) clean[k] = v.trim();
    else ctx.warn(`seed.${k} must be a 6-digit hex color (#rrggbb) or a palette colour`);
  }
  if (rawSeed.accents !== undefined) {
    if (!Array.isArray(rawSeed.accents)) ctx.warn('seed.accents must be an array');
    else {
      clean.accents = [];
      for (const hex of rawSeed.accents.slice(0, 4)) {
        if (typeof hex === 'string' && HEX_COLOR_RE.test(hex.trim())) clean.accents.push(hex.trim().toLowerCase());
        else if (typeof hex === 'string' && isColorExpr(hex) && evalHex(hex, palette)) clean.accents.push(hex.trim());
        else ctx.warn('seed.accents entries must be 6-digit hex colors');
      }
    }
  }
  return clean;
}

function materialsBlock(raw, ctx) {
  if (!isObj(raw)) {
    ctx.warn('materials must be an object');
    return undefined;
  }
  const clean = {};
  for (const [k, allowed] of Object.entries(MATERIAL_OPTIONS)) {
    if (raw[k] === undefined) continue;
    if (typeof raw[k] !== 'string' || !allowed.includes(raw[k])) {
      ctx.warn(`Invalid materials.${k} "${raw[k]}"`);
      continue;
    }
    clean[k] = raw[k];
  }
  if (raw.radius !== undefined) {
    if (typeof raw.radius === 'string' && ['sharp', 'rounded', 'soft'].includes(raw.radius)) {
      clean.radius = raw.radius;
    } else if (isObj(raw.radius)) {
      clean.radius = {
        sm: Math.round(clampNum(raw.radius.sm, 0, 16, 4)),
        md: Math.round(clampNum(raw.radius.md, 0, 20, 6)),
        lg: Math.round(clampNum(raw.radius.lg, 0, 24, 8)),
      };
    } else {
      ctx.warn('materials.radius must be sharp/rounded/soft or { sm, md, lg }');
    }
  }
  if (raw.depth !== undefined) {
    clean.depth = Number(clampNum(raw.depth, 0, 1, 0.5).toFixed(2));
  }
  return clean;
}

function texturesBlock(raw, ctx) {
  if (!Array.isArray(raw)) {
    ctx.warn('textures must be an array');
    return undefined;
  }
  const clean = [];
  for (const item of raw.slice(0, 5)) {
    if (!isObj(item)) {
      ctx.warn('Texture entry must be an object');
      continue;
    }
    if (!TEXTURE_OPTIONS.zone.includes(item.zone)) {
      ctx.warn(`Invalid texture zone "${item.zone}"`);
      continue;
    }
    if (!TEXTURE_OPTIONS.pattern.includes(item.pattern)) {
      ctx.warn(`Invalid texture pattern "${item.pattern}"`);
      continue;
    }
    const entry = {
      zone: item.zone,
      pattern: item.pattern,
      pitch: Math.round(clampNum(item.pitch, 3, 48, 6)),
      opacity: Number(clampNum(item.opacity, 0, 0.45, 0.16).toFixed(2)),
    };
    if (item.height !== undefined) entry.height = Math.round(clampNum(item.height, 4, 32, 12));
    if (item.color !== undefined && item.color !== '') {
      if (typeof item.color !== 'string' || !HEX_COLOR_RE.test(item.color.trim())) {
        ctx.warn('Texture color must be a 6-digit hex color');
        continue;
      }
      entry.color = item.color.trim();
    }
    clean.push(entry);
  }
  return clean;
}

function typographyBlock(raw, ctx) {
  if (!isObj(raw)) {
    ctx.warn('typography must be an object');
    return undefined;
  }
  const clean = {};
  for (const k of ['sans', 'mono', 'display']) {
    if (raw[k] === undefined) continue;
    if (typeof raw[k] !== 'string' || raw[k].length > 240 || UNSAFE_CSS_RE.test(raw[k])) {
      ctx.warn(`Invalid typography.${k}`);
      continue;
    }
    if (raw[k].trim()) clean[k] = raw[k].trim();
  }
  pickEnums(raw, TYPOGRAPHY_OPTIONS, 'typography', ctx, clean);
  if (raw.baseSize !== undefined) clean.baseSize = Math.round(clampNum(raw.baseSize, 12, 17, 14));
  if (raw.codeSize !== undefined) clean.codeSize = Math.round(clampNum(raw.codeSize, 11, 16, 13));
  if (raw.labelTracking !== undefined)
    clean.labelTracking = Number(clampNum(raw.labelTracking, 0, 0.2, 0.08).toFixed(3));
  return clean;
}

function chromeBlock(raw, ctx) {
  if (!isObj(raw)) {
    ctx.warn('chrome must be an object');
    return undefined;
  }
  const clean = pickEnums(raw, CHROME_OPTIONS, 'chrome', ctx);
  if (raw.sidebarWidth !== undefined) clean.sidebarWidth = Math.round(clampNum(raw.sidebarWidth, 180, 320, 232));
  if (raw.density !== undefined) {
    if (!APPEARANCE_OPTIONS.density.includes(raw.density)) ctx.warn(`Invalid chrome.density "${raw.density}"`);
    else clean.density = raw.density;
  }
  if (raw.showToolDescriptions !== undefined) clean.showToolDescriptions = Boolean(raw.showToolDescriptions);
  if (raw.compactHomeHeader !== undefined) clean.compactHomeHeader = Boolean(raw.compactHomeHeader);
  if (raw.brandLogo !== undefined) {
    if (typeof raw.brandLogo !== 'string') ctx.warn('chrome.brandLogo must be a string');
    else {
      const trimmed = raw.brandLogo.trim();
      if (trimmed && !LOGO_SAFE_RE.test(trimmed)) ctx.warn('chrome.brandLogo must be 1–6 safe characters');
      else clean.brandLogo = trimmed;
    }
  }
  return clean;
}

function workspaceBlock(raw, ctx) {
  if (!isObj(raw)) {
    ctx.warn('workspace must be an object');
    return undefined;
  }
  const clean = {};
  if (raw.shell !== undefined) {
    if (!APPEARANCE_OPTIONS.shell.includes(raw.shell)) ctx.warn('Invalid workspace.shell');
    else clean.shell = raw.shell;
  }
  if (raw.sidebar !== undefined) {
    if (!APPEARANCE_OPTIONS.sidebar.includes(raw.sidebar)) ctx.warn('Invalid workspace.sidebar');
    else clean.sidebar = raw.sidebar;
  }
  if (isObj(raw.homeSlots)) {
    const slots = {};
    const validSpans = ['auto', 'full', 'wide', 'half', 'mid', 'third', 'narrow'];
    for (const [id, cfg] of Object.entries(raw.homeSlots)) {
      if (!ID_RE.test(id) || !cfg || typeof cfg !== 'object') continue;
      const entry = {};
      if (cfg.span && validSpans.includes(cfg.span)) entry.span = cfg.span;
      if (typeof cfg.hidden === 'boolean') entry.hidden = cfg.hidden;
      if (Object.keys(entry).length) slots[id] = entry;
    }
    clean.homeSlots = slots;
  }
  return clean;
}

function dynamicBlock(raw, ctx, palette) {
  if (!isObj(raw)) {
    ctx.warn('dynamic must be an object');
    return undefined;
  }
  const clean = {};
  if (raw.kitAccents !== undefined) {
    const ka = validateKitAccents(raw.kitAccents, palette, m => ctx.warn(m));
    if (ka !== undefined) clean.kitAccents = ka;
  }
  if (raw.focusDimming !== undefined) {
    if (!DYNAMIC_OPTIONS.focusDimming.includes(raw.focusDimming)) {
      ctx.warn(`Invalid dynamic.focusDimming "${raw.focusDimming}"`);
    } else clean.focusDimming = raw.focusDimming;
  }
  return clean;
}

function customCssBlock(raw, ctx, label = 'customCss') {
  const sr = sanitizeCustomCss(raw);
  if (!sr.ok) {
    ctx.warn(sr.warnings[0] || `Invalid ${label}`);
    return undefined;
  }
  for (const w of sr.warnings) ctx.note(`${label}: ${w}`);
  return sr.css || undefined;
}

/** Blocks that a v3 pack may also set per scheme (schemes.dark / schemes.light). */
export const SCHEME_LAYER_KEYS = [
  'materials',
  'textures',
  'typography',
  'chrome',
  'dynamic',
  'components',
  'backgrounds',
  'effects',
  'motion',
  'brand',
  'customCss',
];

/** Shared validation for blocks allowed at the top level and inside a scheme. */
function layerBlocks(src, out, ctx, palette, assets, prefix = '') {
  const w = () => m => ctx.warn(m);
  const set = (key, val) => {
    if (val !== undefined) out[key] = val;
  };
  if (src.materials !== undefined) set('materials', materialsBlock(src.materials, ctx));
  if (src.textures !== undefined) set('textures', texturesBlock(src.textures, ctx));
  if (src.typography !== undefined) set('typography', typographyBlock(src.typography, ctx));
  if (src.chrome !== undefined) set('chrome', chromeBlock(src.chrome, ctx));
  if (src.dynamic !== undefined) set('dynamic', dynamicBlock(src.dynamic, ctx, palette));
  if (src.components !== undefined) {
    set('components', validateComponents(src.components, palette, w('components'), assets, `${prefix}components`));
  }
  if (src.backgrounds !== undefined) {
    set('backgrounds', validateBackgrounds(src.backgrounds, palette, w('backgrounds'), assets, `${prefix}backgrounds`));
  }
  if (src.effects !== undefined)
    set('effects', validateEffects(src.effects, palette, w('effects'), `${prefix}effects`));
  if (src.motion !== undefined) set('motion', validateMotion(src.motion, w('motion'), `${prefix}motion`));
  if (src.brand !== undefined) set('brand', validateBrand(src.brand, w('brand'), assets, `${prefix}brand`));
  if (src.customCss !== undefined) set('customCss', customCssBlock(src.customCss, ctx, `${prefix}customCss`));
}

function schemeDef(rawScheme, name, ctx, palette, assets) {
  if (!isObj(rawScheme)) {
    ctx.warn(`schemes.${name} must be an object`);
    return undefined;
  }
  const out = {};
  if (rawScheme.palette !== undefined) {
    const p = validatePalette(rawScheme.palette, m => ctx.warn(m), `schemes.${name}.palette`);
    if (p) out.palette = p;
  }
  if (rawScheme.seed !== undefined) {
    const sd = seedBlock(rawScheme.seed, ctx, palette);
    if (sd) out.seed = sd;
  }
  if (rawScheme.tokens !== undefined) {
    const t = tokenMap(rawScheme.tokens, `schemes.${name}.tokens`, ctx, palette);
    if (t) out.tokens = t;
  }
  if (rawScheme.overrides !== undefined) {
    const o = tokenMap(rawScheme.overrides, `schemes.${name}.overrides`, ctx, palette);
    if (o) out.overrides = o;
  }
  if (rawScheme.accent !== undefined) {
    if (typeof rawScheme.accent === 'string' && evalHex(rawScheme.accent, palette))
      out.accent = rawScheme.accent.trim();
    else ctx.warn(`schemes.${name}.accent must be a hex colour or palette colour`);
  }
  layerBlocks(rawScheme, out, ctx, palette, assets, `schemes.${name}.`);
  if (!Object.keys(out).length) {
    ctx.warn(`schemes.${name} needs seed, tokens, or overrides`);
    return undefined;
  }
  return out;
}

const KNOWN_TOP_KEYS = new Set([
  '$schema',
  'schemaVersion',
  'id',
  'name',
  'colorScheme',
  'pairWith',
  'extends',
  'meta',
  'tokens',
  'schemes',
  'appearance',
  'workspace',
  'fonts',
  'palette',
  'assets',
  ...SCHEME_LAYER_KEYS,
]);

function packBody(obj, ctx, opts = {}) {
  if (obj.schemaVersion !== 1 && obj.schemaVersion !== 2 && obj.schemaVersion !== 3) {
    return { ok: false, error: `Unsupported theme schemaVersion "${obj.schemaVersion}" (expected 1, 2 or 3)` };
  }
  if (typeof obj.id !== 'string' || !ID_RE.test(obj.id)) {
    return { ok: false, error: 'Theme id must match /^[a-z0-9-]+$/' };
  }
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    return { ok: false, error: 'Theme requires a non-empty name' };
  }

  const pack = {
    schemaVersion: obj.schemaVersion,
    id: obj.id,
    name: obj.name.trim(),
  };
  for (const k of Object.keys(obj)) {
    if (!KNOWN_TOP_KEYS.has(k)) ctx.note(`Unknown field "${k}" was ignored`);
  }

  if (obj.pairWith !== undefined && obj.pairWith !== null) {
    if (typeof obj.pairWith !== 'string' || !ID_RE.test(obj.pairWith)) ctx.warn('pairWith must match /^[a-z0-9-]+$/');
    else pack.pairWith = obj.pairWith;
  }
  if (obj.extends !== undefined && obj.extends !== null) {
    if (typeof obj.extends !== 'string' || !ID_RE.test(obj.extends)) ctx.warn('extends must match /^[a-z0-9-]+$/');
    else pack.extends = obj.extends;
  }
  if (isObj(obj.meta)) {
    const meta = {};
    if (typeof obj.meta.author === 'string') meta.author = obj.meta.author.trim().slice(0, 64);
    if (typeof obj.meta.version === 'string') meta.version = obj.meta.version.trim().slice(0, 24);
    if (typeof obj.meta.description === 'string') meta.description = obj.meta.description.trim().slice(0, 240);
    if (Array.isArray(obj.meta.tags)) {
      meta.tags = obj.meta.tags
        .filter(t => typeof t === 'string' && t.trim())
        .map(t => t.trim().slice(0, 24))
        .slice(0, 8);
    }
    pack.meta = meta;
  }

  // Palette (v3): validated first so tokens, seeds and blocks can reference it. Checks use the union
  // of the shared and per-scheme palettes; each scheme resolves its own merge at paint time.
  const isV3 = obj.schemaVersion === 3;
  let palette = {};
  if (obj.palette !== undefined) {
    const p = validatePalette(obj.palette, m => ctx.warn(m));
    if (p) palette = pack.palette = p;
  }
  const anyPalette = { ...palette };
  if (isObj(obj.schemes)) {
    for (const sName of ['dark', 'light']) {
      if (isObj(obj.schemes[sName]?.palette)) {
        for (const [k, v] of Object.entries(obj.schemes[sName].palette)) {
          if (typeof v === 'string' && !(k in anyPalette)) anyPalette[k] = v;
        }
      }
    }
  }
  // A pack that extends another may point at the parent's assets, and stored packs keep their images in
  // IndexedDB ({ externalAssets: true }), so only standalone imports check asset refs.
  let assets = pack.extends || opts.externalAssets ? undefined : {};
  if (obj.assets !== undefined) {
    assets = validateAssets(obj.assets, m => ctx.warn(m)) || assets;
    if (assets && Object.keys(assets).length) pack.assets = assets;
  }

  if (obj.schemaVersion === 1) {
    if (obj.colorScheme !== 'dark' && obj.colorScheme !== 'light') {
      return { ok: false, error: 'Theme colorScheme must be "dark" or "light"' };
    }
    const rt = tokenMap(obj.tokens, 'tokens', ctx, anyPalette);
    if (!rt) return { ok: false, error: 'Theme tokens must be an object' };
    pack.colorScheme = obj.colorScheme;
    pack.tokens = rt;
    pack.schemes = { [obj.colorScheme]: { tokens: rt } };
  } else if (obj.schemes !== undefined) {
    if (!isObj(obj.schemes)) return { ok: false, error: `v${obj.schemaVersion} pack schemes must be an object` };
    const cleanSchemes = {};
    for (const sName of ['dark', 'light']) {
      if (obj.schemes[sName] === undefined) continue;
      const scope = { ...palette, ...(isObj(obj.schemes[sName].palette) ? obj.schemes[sName].palette : {}) };
      const sc = schemeDef(obj.schemes[sName], sName, ctx, isV3 ? scope : anyPalette, assets);
      if (sc) cleanSchemes[sName] = sc;
    }
    if (!cleanSchemes.dark && !cleanSchemes.light) {
      return { ok: false, error: `v${obj.schemaVersion} pack schemes must define at least dark or light` };
    }
    pack.schemes = cleanSchemes;
    if (cleanSchemes.dark && cleanSchemes.light) {
      pack.colorScheme = obj.colorScheme === 'light' || obj.colorScheme === 'dark' ? obj.colorScheme : 'dual';
    } else {
      pack.colorScheme = cleanSchemes.dark ? 'dark' : 'light';
    }
    const primary =
      cleanSchemes[pack.colorScheme === 'light' ? 'light' : 'dark'] || cleanSchemes.light || cleanSchemes.dark;
    pack.tokens = { ...(primary.tokens || {}), ...(primary.overrides || {}) };
  } else {
    if (obj.colorScheme !== 'dark' && obj.colorScheme !== 'light') {
      return { ok: false, error: 'Theme colorScheme must be "dark" or "light"' };
    }
    const rt = tokenMap(obj.tokens, 'tokens', ctx, anyPalette);
    if (!rt) return { ok: false, error: 'Theme tokens must be an object' };
    pack.colorScheme = obj.colorScheme;
    pack.tokens = rt;
    pack.schemes = { [obj.colorScheme]: { tokens: rt } };
  }

  if (obj.appearance !== undefined) {
    const app = appearanceBlock(obj.appearance, ctx, anyPalette);
    if (app) {
      // A per-scheme accent object becomes each scheme's accent; the user-level accent stays a single hex.
      if (isObj(app.accent)) {
        for (const [s, v] of Object.entries(app.accent)) {
          if (!pack.schemes[s]) ctx.warn(`appearance.accent.${s} ignored: the pack has no ${s} scheme`);
          else if (pack.schemes[s].accent === undefined) pack.schemes[s].accent = v;
        }
        delete app.accent;
      }
      pack.appearance = app;
    }
  }
  layerBlocks(obj, pack, ctx, anyPalette, assets);
  if (obj.workspace !== undefined) {
    const ws = workspaceBlock(obj.workspace, ctx);
    if (ws) pack.workspace = ws;
  }
  if (obj.fonts !== undefined) {
    if (!Array.isArray(obj.fonts)) ctx.warn('fonts must be an array');
    else {
      const cleanFonts = [];
      for (const f of obj.fonts.slice(0, MAX_PACK_FONTS)) {
        const fr = validateFontEntry(f);
        if (!fr.ok) {
          ctx.warn(fr.error);
          continue;
        }
        // Last entry per role wins, matching how the font CSS resolves roles.
        const dup = cleanFonts.findIndex(x => x.role === fr.font.role);
        if (dup >= 0) cleanFonts.splice(dup, 1);
        cleanFonts.push(fr.font);
      }
      pack.fonts = cleanFonts;
    }
  }
  return { ok: true, theme: pack, pack, warnings: ctx.warnings };
}

/**
 * Validate a pack. Strict by default (first problem rejects the pack, used for built-ins and
 * stored packs). With { lenient: true } bad or unknown entries are dropped and listed in
 * `warnings`; only a missing id/name/schemes or an unsupported schemaVersion rejects the pack.
 * { externalAssets: true } skips the asset-ref check for stored packs whose images live in IndexedDB.
 */
export function validatePack(raw, opts = {}) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: 'Theme is not valid JSON: ' + e.message };
    }
  }
  if (!isObj(obj)) {
    return { ok: false, error: 'Theme must be a JSON object' };
  }
  const ctx = makeCtx(Boolean(opts.lenient));
  try {
    return packBody(obj, ctx, opts);
  } catch (e) {
    if (e instanceof PackError) return { ok: false, error: e.message };
    throw e;
  }
}

export const validateTheme = validatePack;
