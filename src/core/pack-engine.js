/* =============================================================================
   PACK ENGINE: Style Pack v2 compiler, inheritance, layer remixing, procedural
   CSS textures, WOFF2 IndexedDB font store, scoped custom CSS, and Safe Mode.
   ============================================================================= */
import { store, idb } from './storage.js';
import {
  ALLOWED_TOKENS,
  MAX_PACK_FONTS,
  SCHEME_LAYER_KEYS,
  sanitizeCustomCss,
  validateFontEntry,
} from './theme-schema.js';
import { deriveTokensFromSeed, hexToRgb, parseHex, pickOnColor, rgbaString } from './color-engine.js';
import { assetUrl, buildV3Css, compileColor, evalHex, isColorExpr, kitAccentTokens, partQueryList } from './pack-v3.js';
import { startLiquidGlass, stopLiquidGlass } from './liquid-glass.js';

const CONSENT_KEY = 'custom-css-consent';
const SAFE_KEY = 'safe-style-mode';
const ALLOWED_TOKEN_SET = new Set(ALLOWED_TOKENS);

export const DEFAULT_MATERIALS = {
  enclosure: 'hairline',
  controls: 'flat',
  iconButtons: 'match',
  wells: 'flat',
  tabs: 'folder',
  borders: 'hairline',
  indicator: 'notch',
  motion: 'snappy',
  radius: 'rounded',
  depth: 0.45,
};

export const DEFAULT_TYPOGRAPHY = {
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: "ui-monospace, 'SF Mono', SFMono-Regular, 'Cascadia Code', 'JetBrains Mono', Menlo, Consolas, 'Liberation Mono', monospace",
  display: 'inherit',
  baseSize: 14,
  codeSize: 13,
  labelStyle: 'uppercase',
  labelTracking: 0.07,
  brandStyle: 'normal',
  clockStyle: 'inline',
};

export const DEFAULT_CHROME = {
  brandMark: 'bar-bottom',
  brandLogo: '',
  sidebarPosition: 'left',
  sidebarWidth: 232,
  density: 'comfortable',
  toolCards: 'tile',
  showToolDescriptions: true,
  compactHomeHeader: false,
};

export const DEFAULT_DYNAMIC = {
  kitAccents: false,
  focusDimming: 'none',
};

export const SKIN_MATERIAL_PRESETS = {
  minimal: {
    materials: { ...DEFAULT_MATERIALS },
    textures: [],
    typography: { labelStyle: 'uppercase', labelTracking: 0.07, brandStyle: 'normal', clockStyle: 'inline' },
  },
  bento: {
    materials: {
      ...DEFAULT_MATERIALS,
      enclosure: 'inset-tray',
      controls: 'flat',
      iconButtons: 'rounded',
      wells: 'flat',
      tabs: 'pill',
      borders: 'hairline',
      indicator: 'notch',
      radius: 'soft',
      depth: 0.35,
    },
    textures: [],
    typography: { labelStyle: 'uppercase', labelTracking: 0.07, brandStyle: 'normal', clockStyle: 'inline' },
  },
  glass: {
    materials: {
      ...DEFAULT_MATERIALS,
      enclosure: 'frosted',
      controls: 'flat',
      iconButtons: 'rounded',
      wells: 'flat',
      tabs: 'pill',
      borders: 'hairline',
      indicator: 'led',
      motion: 'smooth',
      radius: 'soft',
      depth: 0.6,
    },
    textures: [],
    typography: { labelStyle: 'uppercase', labelTracking: 0.07, brandStyle: 'normal', clockStyle: 'inline' },
  },
};

export function isSafeStyleMode() {
  try {
    if (typeof location !== 'undefined' && /[?&]safe-style=1(?:&|$)/.test(location.search || '')) return true;
  } catch (e) {}
  return Boolean(store.get(SAFE_KEY, false));
}

export function setSafeStyleMode(on) {
  store.set(SAFE_KEY, Boolean(on));
}

export function isCustomCssConsented(packId) {
  if (!packId) return false;
  const map = store.get(CONSENT_KEY, {});
  return Boolean(map && typeof map === 'object' && map[packId]);
}

export function setCustomCssConsent(packId, allow) {
  if (!packId) return;
  const map = store.get(CONSENT_KEY, {});
  const next = map && typeof map === 'object' && !Array.isArray(map) ? { ...map } : {};
  if (allow) next[packId] = true;
  else delete next[packId];
  store.set(CONSENT_KEY, next);
}

/* ---- Inheritance resolution ---- */

export function resolvePackChain(pack, lookup, visited = new Set()) {
  if (!pack || typeof pack !== 'object') return null;
  if (!pack.extends || typeof lookup !== 'function' || visited.has(pack.id) || visited.size >= 4) {
    return pack;
  }
  const nextVisited = new Set(visited);
  if (pack.id) nextVisited.add(pack.id);
  const parentRaw = lookup(pack.extends);
  if (!parentRaw) return pack;
  const parent = resolvePackChain(parentRaw, lookup, nextVisited);
  const mergeScheme = name => {
    const a = parent.schemes?.[name];
    const b = pack.schemes?.[name];
    if (!a && !b) return undefined;
    return {
      seed: a?.seed || b?.seed ? { ...(a?.seed || {}), ...(b?.seed || {}) } : undefined,
      tokens: { ...(a?.tokens || {}), ...(b?.tokens || {}) },
      overrides: { ...(a?.overrides || {}), ...(b?.overrides || {}) },
    };
  };
  const mergedSchemes = {};
  for (const sName of ['dark', 'light']) {
    const m = mergeScheme(sName);
    if (m) mergedSchemes[sName] = m;
  }
  return {
    ...parent,
    ...pack,
    schemes: Object.keys(mergedSchemes).length ? mergedSchemes : pack.schemes || parent.schemes,
    materials: { ...(parent.materials || {}), ...(pack.materials || {}) },
    textures: pack.textures !== undefined ? pack.textures : parent.textures,
    typography: { ...(parent.typography || {}), ...(pack.typography || {}) },
    chrome: { ...(parent.chrome || {}), ...(pack.chrome || {}) },
    workspace: { ...(parent.workspace || {}), ...(pack.workspace || {}) },
    dynamic: { ...(parent.dynamic || {}), ...(pack.dynamic || {}) },
    fonts: pack.fonts !== undefined ? pack.fonts : parent.fonts,
    customCss: pack.customCss !== undefined ? pack.customCss : parent.customCss,
    palette: { ...(parent.palette || {}), ...(pack.palette || {}) },
    assets: { ...(parent.assets || {}), ...(pack.assets || {}) },
    components: mergeComponents(parent.components, pack.components),
    backgrounds: { ...(parent.backgrounds || {}), ...(pack.backgrounds || {}) },
    effects: { ...(parent.effects || {}), ...(pack.effects || {}) },
    motion: { ...(parent.motion || {}), ...(pack.motion || {}) },
    brand: { ...(parent.brand || {}), ...(pack.brand || {}) },
  };
}

/** Merge component maps: same part:state keys merge their properties, later wins. */
export function mergeComponents(a, b) {
  if (!a && !b) return undefined;
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) out[k] = { ...(out[k] || {}), ...v };
  return out;
}

/** Combine a pack-level block with the same block set inside the active scheme. */
function layerFor(key, base, over) {
  if (over === undefined) return base;
  if (base === undefined) return over;
  if (key === 'textures') return over;
  if (key === 'customCss') return `${base}\n${over}`;
  if (key === 'components') return mergeComponents(base, over);
  if (key === 'dynamic' && typeof over.kitAccents === 'object' && typeof base.kitAccents === 'object') {
    return { ...base, ...over, kitAccents: { ...base.kitAccents, ...over.kitAccents } };
  }
  return { ...base, ...over };
}

/** The pack as seen from one scheme: per-scheme blocks merged over the shared ones. */
export function packForScheme(pack, scheme) {
  const sc = pack?.schemes?.[scheme];
  if (!sc) return pack;
  const out = { ...pack };
  for (const key of SCHEME_LAYER_KEYS) {
    const merged = layerFor(key, pack[key], sc[key]);
    if (merged !== undefined) out[key] = merged;
  }
  if (sc.palette) out.palette = { ...(pack.palette || {}), ...sc.palette };
  return out;
}

function resolveTokenExprs(tokens, palette) {
  const out = {};
  for (const [k, v] of Object.entries(tokens || {})) {
    if (isColorExpr(v)) {
      const c = compileColor(v, palette);
      if (c) out[k] = c;
    } else out[k] = v;
  }
  return out;
}

function resolveSeedExprs(seed, palette) {
  if (!seed) return seed;
  const out = {};
  for (const [k, v] of Object.entries(seed)) {
    if (k === 'accents') out.accents = v.map(x => evalHex(x, palette)).filter(Boolean);
    else {
      const h = evalHex(v, palette);
      if (h) out[k] = h;
    }
  }
  return out;
}

function accentTokens(hex, scheme) {
  const rgb = hexToRgb(hex);
  return {
    '--accent': hex,
    '--accent-weak': rgbaString(hex, scheme === 'light' ? 0.12 : 0.16),
    '--on-accent': pickOnColor(hex, '#0b0e14', '#ffffff'),
    '--focus-ring': `0 0 0 2px rgba(${rgb.join(',')},0.26)`,
  };
}

function resolveSchemeData(pack, wantScheme) {
  if (!pack) return { scheme: wantScheme === 'light' ? 'light' : 'dark', tokens: {} };
  const s = wantScheme === 'light' ? 'light' : 'dark';
  const sc = pack.schemes?.[s] || pack.schemes?.[s === 'light' ? 'dark' : 'light'];
  const actualScheme = pack.schemes?.[s] ? s : pack.colorScheme === 'light' ? 'light' : 'dark';
  if (!sc) {
    return {
      scheme: actualScheme,
      tokens: { ...(pack.tokens || {}) },
    };
  }
  const palette = { ...(pack.palette || {}), ...(sc.palette || {}) };
  const seed = resolveSeedExprs(sc.seed, palette);
  const derived = seed ? deriveTokensFromSeed(seed, actualScheme) : {};
  const accentHex = sc.accent ? evalHex(sc.accent, palette) : '';
  const tokens = {
    ...derived,
    ...resolveTokenExprs(sc.tokens, palette),
    ...(accentHex ? accentTokens(accentHex, actualScheme) : {}),
    ...resolveTokenExprs(sc.overrides, palette),
  };
  return { scheme: actualScheme, seed, tokens, palette };
}

export function extractPackMaterials(pack) {
  const skinPreset = pack?.appearance?.skin ? SKIN_MATERIAL_PRESETS[pack.appearance.skin] : null;
  const baseMats = {
    ...DEFAULT_MATERIALS,
    ...(skinPreset?.materials || {}),
    ...(pack?.materials || {}),
  };
  if (pack?.appearance?.radius && !pack?.materials?.radius) baseMats.radius = pack.appearance.radius;
  const textures = pack?.textures !== undefined ? pack.textures : skinPreset?.textures ? skinPreset.textures : [];
  const typography = {
    ...DEFAULT_TYPOGRAPHY,
    ...(skinPreset?.typography || {}),
    ...(pack?.typography || {}),
  };
  const chrome = {
    ...DEFAULT_CHROME,
    ...(pack?.appearance?.density ? { density: pack.appearance.density } : {}),
    ...(pack?.chrome || {}),
  };
  const dynamic = {
    ...DEFAULT_DYNAMIC,
    ...(pack?.dynamic || {}),
  };
  return { materials: baseMats, textures, typography, chrome, dynamic };
}

export function compilePack(pack, wantScheme = 'dark', opts = {}) {
  const { lookup, overrides = {}, liveTokens = {}, accentOverride = '' } = opts;
  const chained = resolvePackChain(pack, lookup) || pack || { id: 'default', name: 'Default', colorScheme: 'dark' };
  const baseScheme = resolveSchemeData(chained, wantScheme);
  const resolved = packForScheme(chained, baseScheme.scheme);
  const traits = extractPackMaterials(resolved);

  // Merge user draft/studio overrides cleanly
  const draftSeed = overrides.seeds?.[baseScheme.scheme];
  const seedTokens = draftSeed ? deriveTokensFromSeed(draftSeed, baseScheme.scheme) : {};
  const tokens = {
    ...baseScheme.tokens,
    ...seedTokens,
    ...(overrides.tokens?.[baseScheme.scheme] || {}),
    ...(liveTokens || {}),
  };

  if (accentOverride && parseHex(accentOverride)) {
    Object.assign(tokens, accentTokens(accentOverride, baseScheme.scheme));
  }

  const materials = {
    ...traits.materials,
    ...(overrides.materials || {}),
  };
  const textures = overrides.textures !== undefined ? overrides.textures : traits.textures;
  const typography = {
    ...traits.typography,
    ...(overrides.typography || {}),
  };
  const chrome = {
    ...traits.chrome,
    ...(overrides.chrome || {}),
  };
  const dynamic = {
    ...traits.dynamic,
    ...(overrides.dynamic || {}),
  };
  const fonts = overrides.fonts !== undefined ? overrides.fonts : resolved.fonts || [];
  const customCss = overrides.customCss !== undefined ? overrides.customCss : resolved.customCss || '';
  const palette = { ...(baseScheme.palette || resolved.palette || {}), ...(overrides.palette || {}) };
  const pick = key => (overrides[key] !== undefined ? overrides[key] : resolved[key]);
  const components = (overrides.components !== undefined ? overrides.components : resolved.components) || {};
  const kitTokens = kitAccentTokens(dynamic.kitAccents, palette);
  for (const [k, v] of Object.entries(kitTokens)) if (tokens[k] === undefined) tokens[k] = v;

  return {
    packId: resolved.id || 'custom',
    packName: resolved.name || 'Custom',
    scheme: baseScheme.scheme,
    seed: draftSeed || baseScheme.seed || null,
    tokens,
    materials,
    textures,
    typography,
    chrome,
    dynamic,
    fonts,
    customCss,
    palette,
    assets: resolved.assets || {},
    components,
    backgrounds: pick('backgrounds') || {},
    effects: pick('effects') || {},
    motion: pick('motion') || {},
    brand: pick('brand') || {},
  };
}

/* ---- Procedural Pure-CSS Texture Compiler (Zero url()) ---- */

const ZONE_SELECTOR = {
  'rail-top': '#sidebar::before',
  'rail-bg': '#sidebar',
  tabbar: '#tabbar',
  canvas: '#view',
  'slot-head': '.hm-slot-head',
};

function patternGradient(pattern, pitch, colorCss) {
  const p = Math.max(3, Math.min(48, Number(pitch) || 6));
  const half = Math.max(1, Number((p * 0.5).toFixed(2)));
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

export function buildTextureCss(textures = []) {
  if (!Array.isArray(textures) || !textures.length) return '';
  const rules = [];
  for (const t of textures) {
    if (!t || t.pattern === 'none') continue;
    const sel = ZONE_SELECTOR[t.zone];
    if (!sel) continue;
    const op = Math.max(0, Math.min(0.45, Number(t.opacity ?? 0.16)));
    if (op <= 0) continue;
    const baseVar = t.zone.startsWith('rail') ? 'var(--rail-text, #f1f0ec)' : 'var(--track-tick, var(--border2))';
    const col =
      t.color && parseHex(t.color)
        ? rgbaString(t.color, op)
        : `color-mix(in srgb, ${baseVar} ${Math.round(op * 100)}%, transparent)`;
    const grad = patternGradient(t.pattern, t.pitch, col);
    if (!grad) continue;
    if (t.zone === 'rail-top') {
      const h = Math.max(4, Math.min(32, Number(t.height || 12)));
      rules.push(
        `${sel}{content:'';display:block;width:100%;height:${h}px;margin:-2px 0 8px;flex:none;background-image:${grad.image};background-size:${grad.size};background-position:${grad.pos};border-bottom:1px solid var(--rail-border,var(--border));padding-bottom:4px;background-clip:content-box;}` +
          `[data-sidebar='collapsed'] ${sel}{height:8px;}@media(max-width:900px){${sel}{height:8px;}}`,
      );
    } else {
      rules.push(
        `${sel}{background-image:${grad.image};background-size:${grad.size};background-position:${grad.pos};}`,
      );
    }
  }
  return rules.join('\n');
}

const TEXTURE_TO_BG_ZONE = { canvas: 'canvas', 'rail-bg': 'sidebar', tabbar: 'tabbar', 'slot-head': 'slot-head' };

/**
 * Textures and v3 backgrounds both paint background-image. When a v3 background, grain or vignette
 * claims a zone, that zone's texture joins its layer stack so neither hides the other.
 */
export function splitTexturesForZones(textures = [], backgrounds = {}, effects = {}) {
  const claimed = new Set([
    ...Object.keys(backgrounds || {}),
    ...(effects?.grain?.zones || []),
    ...(effects?.vignette?.zones || []),
  ]);
  const outBg = { ...(backgrounds || {}) };
  const rest = [];
  for (const t of Array.isArray(textures) ? textures : []) {
    const zone = TEXTURE_TO_BG_ZONE[t.zone];
    if (!zone || !claimed.has(zone) || t.pattern === 'none') {
      rest.push(t);
      continue;
    }
    const base = t.zone.startsWith('rail') ? 'var(--rail-text)' : 'var(--track-tick)';
    outBg[zone] = [
      ...(outBg[zone] || []),
      { pattern: t.pattern, pitch: t.pitch, opacity: t.opacity, patternColor: t.color || base },
    ];
  }
  return { textures: rest, backgrounds: outBg };
}

export function buildFontCss(fonts = []) {
  if (!Array.isArray(fonts) || !fonts.length) return { css: '', familyByRole: {} };
  const rules = [];
  const familyByRole = {};
  for (const raw of fonts.slice(0, MAX_PACK_FONTS)) {
    const res = validateFontEntry(raw);
    if (!res.ok) continue;
    const f = res.font;
    const desc = `${f.weight ? `font-weight:${f.weight};` : ''}${f.style ? `font-style:${f.style};` : ''}`;
    rules.push(
      `@font-face{font-family:'${f.family.replace(/'/g, '')}';src:url(${f.dataUri}) format('woff2');${desc}font-display:swap;}`,
    );
    familyByRole[f.role] = `'${f.family.replace(/'/g, '')}'`;
  }
  return { css: rules.join('\n'), familyByRole };
}

const ROOT_HEAD_RE = /^((?::root|html|body)(?:\[[^\]]*\]|:(?!scope\b)[\w-]+(?:\([^)]*\))?|\.[\w-]+|#[\w-]+)*)(.*)$/s;

function splitTopLevel(text, sep) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth = Math.max(0, depth - 1);
    else if (c === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function rescopeSelector(sel) {
  const lead = sel.match(/^\s*/)[0];
  const s = sel.trim();
  if (!s || /:scope\b|&/.test(s)) return sel;
  const m = ROOT_HEAD_RE.exec(s);
  if (!m) return sel;
  const head = m[1];
  const rest = m[2];
  // `:root { --x }` -> set on the scope roots; `:root[data-theme='dark'] .x` -> `... :scope .x`.
  if (!rest.trim()) return `${lead}${head} :scope`;
  if (!/^\s/.test(rest) || /^\s*[>+~]/.test(rest)) return sel;
  return `${lead}${head} :scope ${rest.trim()}`;
}

/**
 * Pack CSS runs inside `@scope (#app, overlays)`, where a plain selector is matched below the
 * scope root. Selectors that start at :root/html/body (e.g. `:root[data-theme='dark'] .x`) would
 * never match there, so they are rewritten to pass through `:scope`.
 */
export function rescopeRootSelectors(css) {
  if (!css) return '';
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let out = '';
  let segStart = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '{') {
      const prelude = src.slice(segStart, i);
      out += prelude.trim().startsWith('@') ? prelude : splitTopLevel(prelude, ',').map(rescopeSelector).join(',');
      out += c;
      segStart = i + 1;
    } else if (c === '}' || c === ';') {
      out += src.slice(segStart, i + 1);
      segStart = i + 1;
    }
  }
  return out + src.slice(segStart);
}

export function buildScopedCustomCss(rawCss) {
  const res = sanitizeCustomCss(rawCss);
  if (!res.ok || !res.css) return { css: '', warnings: res.warnings || [] };
  // Protect toast/safe-mode UI from accidental or adversarial hiding
  return {
    css: `@scope (#app, .overlay:not(.dh-safe-overlay)) {\n${rescopeRootSelectors(res.css)}\n}`,
    warnings: res.warnings,
  };
}

/* ---- IndexedDB Font Blob Store ---- */

export async function savePackFonts(packId, fonts = []) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    if (!fonts || !fonts.length) await idb.del('pack-fonts:' + packId);
    else await idb.set('pack-fonts:' + packId, fonts);
  } catch (e) {}
}

export async function loadPackFonts(packId) {
  if (!packId || typeof indexedDB === 'undefined') return [];
  try {
    const res = await idb.get('pack-fonts:' + packId);
    return Array.isArray(res) ? res : [];
  } catch (e) {
    return [];
  }
}

export async function deletePackFonts(packId) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    await idb.del('pack-fonts:' + packId);
  } catch (e) {}
}

/* ---- IndexedDB Image Asset Store (v3 packs) ---- */

export async function savePackAssets(packId, assets = {}) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    if (!assets || !Object.keys(assets).length) await idb.del('pack-assets:' + packId);
    else await idb.set('pack-assets:' + packId, assets);
  } catch (e) {}
}

export async function loadPackAssets(packId) {
  if (!packId || typeof indexedDB === 'undefined') return {};
  try {
    const res = await idb.get('pack-assets:' + packId);
    return res && typeof res === 'object' && !Array.isArray(res) ? res : {};
  } catch (e) {
    return {};
  }
}

export async function deletePackAssets(packId) {
  if (!packId || typeof indexedDB === 'undefined') return;
  try {
    await idb.del('pack-assets:' + packId);
  } catch (e) {}
}

/* ---- Style Tag Helper & DOM Painter ---- */

function setStyleTag(id, cssText) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById(id);
  if (!cssText) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = id;
    (document.head || document.documentElement).appendChild(el);
  }
  el.textContent = cssText;
}

export function paintCompiled(compiled, opts = {}) {
  if (typeof document === 'undefined' || !compiled) return;
  const root = document.documentElement;
  const d = root.dataset;
  const { allowCustomCss = false, safeMode = isSafeStyleMode(), sidebarCollapsed = false } = opts;

  for (const k of ALLOWED_TOKEN_SET) root.style.removeProperty(k);

  d.theme = compiled.scheme;
  d.themeId = compiled.packId;
  root.style.colorScheme = compiled.scheme;

  for (const [k, v] of Object.entries(compiled.tokens || {})) {
    if (ALLOWED_TOKEN_SET.has(k) && v != null && v !== '') root.style.setProperty(k, String(v));
  }

  const m = compiled.materials || DEFAULT_MATERIALS;
  d.matEnclosure = m.enclosure || 'hairline';
  d.matControls = m.controls || 'flat';
  d.matIconBtn = m.iconButtons || 'match';
  d.matWells = m.wells || 'flat';
  d.matTabs = m.tabs || 'folder';
  d.matBorders = m.borders || 'hairline';
  d.matIndicator = m.indicator || 'notch';
  d.matMotion = m.motion || 'snappy';

  // A token the pack sets explicitly wins over a material/typography value left at its default.
  const packTokens = compiled.tokens || {};
  const setDerived = (key, value, isDefault) => {
    if (isDefault && packTokens[key] != null && packTokens[key] !== '') return;
    root.style.setProperty(key, value);
  };

  if (m.depth !== undefined) setDerived('--depth', String(m.depth), m.depth === DEFAULT_MATERIALS.depth);

  // Numeric or preset corner radius
  if (m.radius && typeof m.radius === 'object') {
    delete d.radius;
    root.style.setProperty('--radius-sm', `${m.radius.sm}px`);
    root.style.setProperty('--radius', `${m.radius.md}px`);
    root.style.setProperty('--radius-lg', `${m.radius.lg}px`);
  } else {
    d.radius = m.radius || 'rounded';
  }

  // Border thickness
  const borderWidthMap = { none: '0px', hairline: '1px', crisp: '1.5px', bold: '2px' };
  setDerived(
    '--border-w',
    borderWidthMap[m.borders || 'hairline'] || '1px',
    (m.borders || 'hairline') === DEFAULT_MATERIALS.borders,
  );

  // Typography
  const ty = compiled.typography || DEFAULT_TYPOGRAPHY;
  const fontRes = safeMode ? { css: '', familyByRole: {} } : buildFontCss(compiled.fonts);
  const sansStack = fontRes.familyByRole.sans
    ? `${fontRes.familyByRole.sans}, ${ty.sans || DEFAULT_TYPOGRAPHY.sans}`
    : ty.sans;
  const monoStack = fontRes.familyByRole.mono
    ? `${fontRes.familyByRole.mono}, ${ty.mono || DEFAULT_TYPOGRAPHY.mono}`
    : ty.mono;
  const dispStack = fontRes.familyByRole.display
    ? `${fontRes.familyByRole.display}, ${sansStack || DEFAULT_TYPOGRAPHY.sans}`
    : ty.display && ty.display !== 'inherit'
      ? ty.display
      : '';

  if (sansStack && sansStack !== DEFAULT_TYPOGRAPHY.sans) root.style.setProperty('--sans', sansStack);
  if (monoStack && monoStack !== DEFAULT_TYPOGRAPHY.mono) root.style.setProperty('--mono', monoStack);
  if (dispStack) root.style.setProperty('--display-font', dispStack);
  if (ty.baseSize && ty.baseSize !== 14) root.style.setProperty('--font-size', `${ty.baseSize}px`);
  if (ty.codeSize && ty.codeSize !== 13) root.style.setProperty('--code-font-size', `${ty.codeSize}px`);
  if (ty.labelTracking !== undefined) {
    setDerived('--label-tracking', `${ty.labelTracking}em`, ty.labelTracking === DEFAULT_TYPOGRAPHY.labelTracking);
  }

  d.typeLabel = ty.labelStyle || 'uppercase';
  d.typeBrand = ty.brandStyle || 'normal';
  d.typeClock = ty.clockStyle || 'inline';

  // Chrome
  const ch = compiled.chrome || DEFAULT_CHROME;
  d.chromeMark = ch.brandMark || 'bar-bottom';
  d.sidebarPos = ch.sidebarPosition || 'left';
  d.toolCards = ch.toolCards || 'tile';
  d.hideToolDesc = ch.showToolDescriptions === false ? 'true' : 'false';
  d.compactHome = ch.compactHomeHeader ? 'true' : 'false';
  if (!sidebarCollapsed && ch.sidebarPosition !== 'top' && ch.sidebarWidth && ch.sidebarWidth !== 232) {
    root.style.setProperty('--sidebar-w', `${ch.sidebarWidth}px`);
  }

  // Brand monogram
  const logoEl = document.querySelector('.brand .logo');
  if (logoEl) {
    if (!logoEl.dataset.defaultLogo) logoEl.dataset.defaultLogo = logoEl.textContent || '</>';
    logoEl.textContent = ch.brandLogo ? ch.brandLogo : logoEl.dataset.defaultLogo;
  }

  // Brand (v3): app name and image or text logo
  const brand = compiled.brand || {};
  const nameEl = document.querySelector('.brand > span');
  if (nameEl) {
    if (nameEl.dataset.defaultName === undefined) nameEl.dataset.defaultName = nameEl.textContent || 'DevHub';
    nameEl.textContent = brand.name || nameEl.dataset.defaultName;
    nameEl.hidden = Boolean(brand.hideName);
  }
  if (logoEl) {
    const assetId = typeof brand.logo === 'string' && brand.logo.startsWith('asset:') ? brand.logo.slice(6) : '';
    const uri = assetId && !safeMode ? compiled.assets?.[assetId] : '';
    if (uri) {
      logoEl.textContent = '';
      logoEl.style.backgroundImage = assetUrl(uri);
      logoEl.dataset.imageLogo = 'true';
    } else {
      logoEl.style.removeProperty('background-image');
      delete logoEl.dataset.imageLogo;
      if (brand.logo && !assetId) logoEl.textContent = brand.logo;
    }
  }

  // Dynamic behaviors
  const dyn = compiled.dynamic || DEFAULT_DYNAMIC;
  d.kitAccents = dyn.kitAccents ? 'true' : 'false';
  d.focusDim = dyn.focusDimming || 'none';
  d.safeStyle = safeMode ? 'true' : 'false';

  // Inject dynamic style layers
  setStyleTag('dh-pack-fonts', fontRes.css);
  const layered = splitTexturesForZones(compiled.textures, compiled.backgrounds, compiled.effects);
  setStyleTag('dh-pack-textures', safeMode ? '' : buildTextureCss(layered.textures));
  setStyleTag(
    'dh-pack-v3',
    safeMode
      ? ''
      : buildV3Css({
          palette: compiled.palette,
          assets: compiled.assets,
          components: compiled.components,
          backgrounds: layered.backgrounds,
          effects: compiled.effects,
          motion: compiled.motion,
        }),
  );
  const customRes =
    !safeMode && allowCustomCss && compiled.customCss ? buildScopedCustomCss(compiled.customCss) : { css: '' };
  setStyleTag('dh-pack-custom-css', customRes.css);

  // Liquid glass refraction (runtime: needs element sizes for its displacement maps).
  const glass = compiled.effects?.glass;
  if (glass && !safeMode) startLiquidGlass(glass, partQueryList(glass.targets), { safeMode });
  else stopLiquidGlass();
}
