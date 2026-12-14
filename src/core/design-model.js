/* =============================================================================
   DESIGN MODEL: single unified style representation lowered from v1 tokens,
   v2 materials/textures/typography/chrome/skins, v3 blocks, and Studio drafts.
   Pure (zero DOM dependencies).
   ============================================================================= */
import { ALLOWED_TOKENS, SCHEME_LAYER_KEYS } from './theme-schema.js';
import { deriveTokensFromSeed, hexToRgb, parseHex, pickOnColor, rgbaString } from './color-engine.js';
import { compileColor, evalHex, isColorExpr, kitAccentTokens } from './pack-v3.js';

const ALLOWED_TOKEN_SET = new Set(ALLOWED_TOKENS);
const TEXTURE_TO_ZONE = { canvas: 'canvas', 'rail-bg': 'sidebar', tabbar: 'tabbar', 'slot-head': 'slot-head' };
const BORDER_WIDTH_MAP = { none: '0px', hairline: '1px', crisp: '1.5px', bold: '2px' };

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
    const merged = {};
    if (a?.seed || b?.seed) merged.seed = { ...(a?.seed || {}), ...(b?.seed || {}) };
    if (a?.tokens || b?.tokens) merged.tokens = { ...(a?.tokens || {}), ...(b?.tokens || {}) };
    if (a?.overrides || b?.overrides) merged.overrides = { ...(a?.overrides || {}), ...(b?.overrides || {}) };
    if (a?.palette || b?.palette) merged.palette = { ...(a?.palette || {}), ...(b?.palette || {}) };
    if (b?.accent !== undefined) merged.accent = b.accent;
    else if (a?.accent !== undefined) merged.accent = a.accent;
    for (const key of SCHEME_LAYER_KEYS) {
      const m = layerFor(key, a?.[key], b?.[key]);
      if (m !== undefined) merged[key] = m;
    }
    return merged;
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

/** Lower legacy `textures` and v3 `backgrounds` into one canonical `zones` map. */
export function lowerZones(textures = [], backgrounds = {}) {
  const zones = {};
  for (const [zone, layers] of Object.entries(backgrounds || {})) {
    if (Array.isArray(layers) && layers.length) zones[zone] = [...layers];
  }
  for (const t of Array.isArray(textures) ? textures : []) {
    if (!t || t.pattern === 'none') continue;
    if (t.zone === 'rail-top') {
      zones['rail-top'] = { ...t };
      continue;
    }
    const zone = TEXTURE_TO_ZONE[t.zone];
    if (!zone) continue;
    const op = Math.max(0, Math.min(0.45, Number(t.opacity ?? 0.16)));
    if (op <= 0) continue;
    const base = t.zone.startsWith('rail') ? 'var(--rail-text)' : 'var(--track-tick)';
    zones[zone] = [
      ...(zones[zone] || []),
      {
        pattern: t.pattern,
        pitch: Math.min(48, Number(t.pitch) || 6),
        opacity: op,
        patternColor: t.color && parseHex(t.color) ? t.color : base,
      },
    ];
  }
  return zones;
}

/**
 * Lower any Style Pack (v1/v2/v3 + skin/draft overrides) into one canonical Design object.
 */
export function lowerPackToDesign(pack, wantScheme = 'dark', opts = {}) {
  const {
    lookup,
    overrides = {},
    liveTokens = {},
    accentOverride = '',
    sidebarCollapsed = false,
    safeMode = false,
  } = opts;
  const chained = resolvePackChain(pack, lookup) || pack || { id: 'default', name: 'Default', colorScheme: 'dark' };
  const baseScheme = resolveSchemeData(chained, wantScheme);
  const resolved = packForScheme(chained, baseScheme.scheme);
  const traits = extractPackMaterials(resolved);

  const draftSeed = overrides.seeds?.[baseScheme.scheme];
  const seedTokens = draftSeed ? deriveTokensFromSeed(draftSeed, baseScheme.scheme) : {};
  const rawTokens = {
    ...baseScheme.tokens,
    ...seedTokens,
    ...(overrides.tokens?.[baseScheme.scheme] || {}),
    ...(liveTokens || {}),
  };

  if (accentOverride && parseHex(accentOverride)) {
    Object.assign(rawTokens, accentTokens(accentOverride, baseScheme.scheme));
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
  const backgrounds = pick('backgrounds') || {};
  const effects = pick('effects') || {};
  const motion = pick('motion') || {};
  const brand = pick('brand') || {};

  const kitTokens = kitAccentTokens(dynamic.kitAccents, palette);
  for (const [k, v] of Object.entries(kitTokens)) if (rawTokens[k] === undefined) rawTokens[k] = v;

  // Normalize tokens into ALLOWED_TOKEN_SET with explicit pack tokens beating default material/typography values.
  const tokens = {};
  for (const [k, v] of Object.entries(rawTokens)) {
    if (ALLOWED_TOKEN_SET.has(k) && v != null && v !== '') tokens[k] = String(v);
  }
  const setDerived = (key, value, isDefault) => {
    if (isDefault && tokens[key] !== undefined && tokens[key] !== '') return;
    tokens[key] = value;
  };
  if (materials.depth !== undefined) {
    setDerived('--depth', String(materials.depth), materials.depth === DEFAULT_MATERIALS.depth);
  }
  if (materials.radius && typeof materials.radius === 'object') {
    tokens['--radius-sm'] = `${materials.radius.sm}px`;
    tokens['--radius'] = `${materials.radius.md}px`;
    tokens['--radius-lg'] = `${materials.radius.lg}px`;
    // Pills follow the pack: square packs get square pills, anything rounder keeps true pills.
    if (tokens['--radius-pill'] === undefined)
      tokens['--radius-pill'] = materials.radius.lg <= 4 ? `${materials.radius.lg}px` : '999px';
  }
  const borderKey = materials.borders || 'hairline';
  setDerived('--border-w', BORDER_WIDTH_MAP[borderKey] || '1px', borderKey === DEFAULT_MATERIALS.borders);

  if (typography.sans && typography.sans !== DEFAULT_TYPOGRAPHY.sans) tokens['--sans'] = typography.sans;
  if (typography.mono && typography.mono !== DEFAULT_TYPOGRAPHY.mono) tokens['--mono'] = typography.mono;
  if (typography.display && typography.display !== 'inherit') tokens['--display-font'] = typography.display;
  if (typography.baseSize && typography.baseSize !== 14) tokens['--font-size'] = `${typography.baseSize}px`;
  if (typography.codeSize && typography.codeSize !== 13) tokens['--code-font-size'] = `${typography.codeSize}px`;
  if (typography.labelTracking !== undefined) {
    setDerived(
      '--label-tracking',
      `${typography.labelTracking}em`,
      typography.labelTracking === DEFAULT_TYPOGRAPHY.labelTracking,
    );
  }
  if (!sidebarCollapsed && chrome.sidebarPosition !== 'top' && chrome.sidebarWidth && chrome.sidebarWidth !== 232) {
    tokens['--sidebar-w'] = `${chrome.sidebarWidth}px`;
  }

  const attrs = {
    theme: baseScheme.scheme,
    themeId: resolved.id || 'custom',
    matEnclosure: materials.enclosure || 'hairline',
    matControls: materials.controls || 'flat',
    matIconBtn: materials.iconButtons || 'match',
    matWells: materials.wells || 'flat',
    matTabs: materials.tabs || 'folder',
    matBorders: borderKey,
    matIndicator: materials.indicator || 'notch',
    matMotion: materials.motion || 'snappy',
    radius: materials.radius && typeof materials.radius === 'object' ? undefined : materials.radius || 'rounded',
    typeLabel: typography.labelStyle || 'uppercase',
    typeBrand: typography.brandStyle || 'normal',
    typeClock: typography.clockStyle || 'inline',
    chromeMark: chrome.brandMark || 'bar-bottom',
    sidebarPos: chrome.sidebarPosition || 'left',
    toolCards: chrome.toolCards || 'tile',
    hideToolDesc: chrome.showToolDescriptions === false ? 'true' : 'false',
    compactHome: chrome.compactHomeHeader ? 'true' : 'false',
    kitAccents: dynamic.kitAccents ? 'true' : 'false',
    focusDim: dynamic.focusDimming || 'none',
    safeStyle: safeMode ? 'true' : 'false',
  };

  const zones = lowerZones(textures, backgrounds);

  return {
    packId: resolved.id || 'custom',
    packName: resolved.name || 'Custom',
    scheme: baseScheme.scheme,
    seed: draftSeed || baseScheme.seed || null,
    meta: {
      packId: resolved.id || 'custom',
      packName: resolved.name || 'Custom',
      scheme: baseScheme.scheme,
      seed: draftSeed || baseScheme.seed || null,
    },
    tokens,
    palette,
    materials,
    textures,
    typography,
    chrome,
    dynamic,
    zones,
    components,
    backgrounds,
    effects,
    motion,
    brand,
    fonts,
    assets: resolved.assets || {},
    customCss,
    attrs,
  };
}
