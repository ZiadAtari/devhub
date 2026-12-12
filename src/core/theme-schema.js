/* Pure Schema v1 & v2 Style Pack validator & CSS sanitizer (no DOM dependencies, safe for Node CLI/tests). */
export const THEME_SCHEMA_VERSION = 2;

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

export function validateAppearance(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Theme appearance must be a JSON object' };
  }
  const clean = {};
  for (const [key, allowed] of Object.entries(APPEARANCE_OPTIONS)) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'string' || !allowed.includes(raw[key])) {
        return { ok: false, error: `Invalid appearance.${key} "${raw[key]}" (expected ${allowed.join(', ')})` };
      }
      clean[key] = raw[key];
    }
  }
  if (raw.accent !== undefined) {
    if (typeof raw.accent !== 'string' || (raw.accent !== '' && !HEX_COLOR_RE.test(raw.accent.trim()))) {
      return { ok: false, error: 'appearance.accent must be empty or a 6-digit hex color (#rrggbb)' };
    }
    clean.accent = raw.accent.trim();
  }
  return { ok: true, appearance: clean };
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

function validateTokenMap(rawMap, label = 'tokens') {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
    return { ok: false, error: `Theme ${label} must be an object` };
  }
  const clean = {};
  for (const [k, v] of Object.entries(rawMap)) {
    if (!ALLOWED_SET.has(k)) {
      return { ok: false, error: `Disallowed CSS token "${k}"` };
    }
    if (typeof v !== 'string' || !v.trim() || v.length > 300 || UNSAFE_CSS_RE.test(v)) {
      return { ok: false, error: `Unsafe or invalid value for token "${k}"` };
    }
    clean[k] = v.trim();
  }
  return { ok: true, tokens: clean };
}

function validateSeed(rawSeed) {
  if (!rawSeed || typeof rawSeed !== 'object' || Array.isArray(rawSeed)) {
    return { ok: false, error: 'Scheme seed must be an object' };
  }
  const clean = {};
  for (const k of ['canvas', 'rail', 'panel', 'ink', 'accent', 'accent2']) {
    if (rawSeed[k] !== undefined && rawSeed[k] !== '') {
      if (typeof rawSeed[k] !== 'string' || !HEX_COLOR_RE.test(rawSeed[k].trim())) {
        return { ok: false, error: `seed.${k} must be a 6-digit hex color (#rrggbb)` };
      }
      clean[k] = rawSeed[k].trim().toLowerCase();
    }
  }
  if (rawSeed.accents !== undefined) {
    if (!Array.isArray(rawSeed.accents)) return { ok: false, error: 'seed.accents must be an array' };
    clean.accents = [];
    for (const hex of rawSeed.accents.slice(0, 4)) {
      if (typeof hex !== 'string' || !HEX_COLOR_RE.test(hex.trim())) {
        return { ok: false, error: 'seed.accents entries must be 6-digit hex colors' };
      }
      clean.accents.push(hex.trim().toLowerCase());
    }
  }
  return { ok: true, seed: clean };
}

function validateSchemeDef(rawScheme, name) {
  if (!rawScheme || typeof rawScheme !== 'object' || Array.isArray(rawScheme)) {
    return { ok: false, error: `schemes.${name} must be an object` };
  }
  const out = {};
  if (rawScheme.seed !== undefined) {
    const rs = validateSeed(rawScheme.seed);
    if (!rs.ok) return rs;
    out.seed = rs.seed;
  }
  if (rawScheme.tokens !== undefined) {
    const rt = validateTokenMap(rawScheme.tokens, `schemes.${name}.tokens`);
    if (!rt.ok) return rt;
    out.tokens = rt.tokens;
  }
  if (rawScheme.overrides !== undefined) {
    const ro = validateTokenMap(rawScheme.overrides, `schemes.${name}.overrides`);
    if (!ro.ok) return ro;
    out.overrides = ro.tokens;
  }
  if (!out.seed && !out.tokens && !out.overrides) {
    return { ok: false, error: `schemes.${name} needs seed, tokens, or overrides` };
  }
  return { ok: true, scheme: out };
}

function validateMaterials(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'materials must be an object' };
  }
  const clean = {};
  for (const [k, allowed] of Object.entries(MATERIAL_OPTIONS)) {
    if (raw[k] !== undefined) {
      if (typeof raw[k] !== 'string' || !allowed.includes(raw[k])) {
        return { ok: false, error: `Invalid materials.${k} "${raw[k]}"` };
      }
      clean[k] = raw[k];
    }
  }
  if (raw.radius !== undefined) {
    if (typeof raw.radius === 'string' && ['sharp', 'rounded', 'soft'].includes(raw.radius)) {
      clean.radius = raw.radius;
    } else if (raw.radius && typeof raw.radius === 'object' && !Array.isArray(raw.radius)) {
      clean.radius = {
        sm: Math.round(clampNum(raw.radius.sm, 0, 16, 4)),
        md: Math.round(clampNum(raw.radius.md, 0, 20, 6)),
        lg: Math.round(clampNum(raw.radius.lg, 0, 24, 8)),
      };
    } else {
      return { ok: false, error: 'materials.radius must be sharp/rounded/soft or { sm, md, lg }' };
    }
  }
  if (raw.depth !== undefined) {
    clean.depth = Number(clampNum(raw.depth, 0, 1, 0.5).toFixed(2));
  }
  return { ok: true, materials: clean };
}

function validateTextures(raw) {
  if (!Array.isArray(raw)) return { ok: false, error: 'textures must be an array' };
  const clean = [];
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Texture entry must be an object' };
    if (!TEXTURE_OPTIONS.zone.includes(item.zone)) {
      return { ok: false, error: `Invalid texture zone "${item.zone}"` };
    }
    if (!TEXTURE_OPTIONS.pattern.includes(item.pattern)) {
      return { ok: false, error: `Invalid texture pattern "${item.pattern}"` };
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
        return { ok: false, error: 'Texture color must be a 6-digit hex color' };
      }
      entry.color = item.color.trim();
    }
    clean.push(entry);
  }
  return { ok: true, textures: clean };
}

function validateTypography(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'typography must be an object' };
  }
  const clean = {};
  for (const k of ['sans', 'mono', 'display']) {
    if (raw[k] !== undefined) {
      if (typeof raw[k] !== 'string' || raw[k].length > 240 || UNSAFE_CSS_RE.test(raw[k])) {
        return { ok: false, error: `Invalid typography.${k}` };
      }
      if (raw[k].trim()) clean[k] = raw[k].trim();
    }
  }
  for (const [k, allowed] of Object.entries(TYPOGRAPHY_OPTIONS)) {
    if (raw[k] !== undefined) {
      if (typeof raw[k] !== 'string' || !allowed.includes(raw[k])) {
        return { ok: false, error: `Invalid typography.${k} "${raw[k]}"` };
      }
      clean[k] = raw[k];
    }
  }
  if (raw.baseSize !== undefined) clean.baseSize = Math.round(clampNum(raw.baseSize, 12, 17, 14));
  if (raw.codeSize !== undefined) clean.codeSize = Math.round(clampNum(raw.codeSize, 11, 16, 13));
  if (raw.labelTracking !== undefined)
    clean.labelTracking = Number(clampNum(raw.labelTracking, 0, 0.2, 0.08).toFixed(3));
  return { ok: true, typography: clean };
}

function validateChrome(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'chrome must be an object' };
  }
  const clean = {};
  for (const [k, allowed] of Object.entries(CHROME_OPTIONS)) {
    if (raw[k] !== undefined) {
      if (typeof raw[k] !== 'string' || !allowed.includes(raw[k])) {
        return { ok: false, error: `Invalid chrome.${k} "${raw[k]}"` };
      }
      clean[k] = raw[k];
    }
  }
  if (raw.sidebarWidth !== undefined) clean.sidebarWidth = Math.round(clampNum(raw.sidebarWidth, 180, 320, 232));
  if (raw.density !== undefined) {
    if (!APPEARANCE_OPTIONS.density.includes(raw.density)) {
      return { ok: false, error: `Invalid chrome.density "${raw.density}"` };
    }
    clean.density = raw.density;
  }
  if (raw.showToolDescriptions !== undefined) clean.showToolDescriptions = Boolean(raw.showToolDescriptions);
  if (raw.compactHomeHeader !== undefined) clean.compactHomeHeader = Boolean(raw.compactHomeHeader);
  if (raw.brandLogo !== undefined) {
    if (typeof raw.brandLogo !== 'string') return { ok: false, error: 'chrome.brandLogo must be a string' };
    const trimmed = raw.brandLogo.trim();
    if (trimmed && !LOGO_SAFE_RE.test(trimmed)) {
      return { ok: false, error: 'chrome.brandLogo must be 1–6 safe characters' };
    }
    clean.brandLogo = trimmed;
  }
  return { ok: true, chrome: clean };
}

function validateWorkspace(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'workspace must be an object' };
  }
  const clean = {};
  if (raw.shell !== undefined) {
    if (!APPEARANCE_OPTIONS.shell.includes(raw.shell)) return { ok: false, error: 'Invalid workspace.shell' };
    clean.shell = raw.shell;
  }
  if (raw.sidebar !== undefined) {
    if (!APPEARANCE_OPTIONS.sidebar.includes(raw.sidebar)) return { ok: false, error: 'Invalid workspace.sidebar' };
    clean.sidebar = raw.sidebar;
  }
  if (raw.homeSlots && typeof raw.homeSlots === 'object' && !Array.isArray(raw.homeSlots)) {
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
  return { ok: true, workspace: clean };
}

function validateDynamic(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'dynamic must be an object' };
  }
  const clean = {};
  if (raw.kitAccents !== undefined) clean.kitAccents = Boolean(raw.kitAccents);
  if (raw.focusDimming !== undefined) {
    if (!DYNAMIC_OPTIONS.focusDimming.includes(raw.focusDimming)) {
      return { ok: false, error: `Invalid dynamic.focusDimming "${raw.focusDimming}"` };
    }
    clean.focusDimming = raw.focusDimming;
  }
  return { ok: true, dynamic: clean };
}

export function validatePack(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: 'Theme is not valid JSON: ' + e.message };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Theme must be a JSON object' };
  }
  if (obj.schemaVersion !== 1 && obj.schemaVersion !== 2) {
    return { ok: false, error: `Unsupported theme schemaVersion "${obj.schemaVersion}" (expected 1 or 2)` };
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

  if (obj.pairWith !== undefined && obj.pairWith !== null) {
    if (typeof obj.pairWith !== 'string' || !ID_RE.test(obj.pairWith)) {
      return { ok: false, error: 'pairWith must match /^[a-z0-9-]+$/' };
    }
    pack.pairWith = obj.pairWith;
  }
  if (obj.extends !== undefined && obj.extends !== null) {
    if (typeof obj.extends !== 'string' || !ID_RE.test(obj.extends)) {
      return { ok: false, error: 'extends must match /^[a-z0-9-]+$/' };
    }
    pack.extends = obj.extends;
  }
  if (obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta)) {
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

  if (obj.schemaVersion === 1) {
    if (obj.colorScheme !== 'dark' && obj.colorScheme !== 'light') {
      return { ok: false, error: 'Theme colorScheme must be "dark" or "light"' };
    }
    const rt = validateTokenMap(obj.tokens);
    if (!rt.ok) return rt;
    pack.colorScheme = obj.colorScheme;
    pack.tokens = rt.tokens;
    pack.schemes = { [obj.colorScheme]: { tokens: rt.tokens } };
  } else {
    // Schema v2: supports dual-scheme `schemes: { light?, dark? }` or single-scheme `tokens` + `colorScheme`
    if (obj.schemes !== undefined) {
      if (!obj.schemes || typeof obj.schemes !== 'object' || Array.isArray(obj.schemes)) {
        return { ok: false, error: 'v2 pack schemes must be an object' };
      }
      const cleanSchemes = {};
      for (const sName of ['dark', 'light']) {
        if (obj.schemes[sName] !== undefined) {
          const rs = validateSchemeDef(obj.schemes[sName], sName);
          if (!rs.ok) return rs;
          cleanSchemes[sName] = rs.scheme;
        }
      }
      if (!cleanSchemes.dark && !cleanSchemes.light) {
        return { ok: false, error: 'v2 pack schemes must define at least dark or light' };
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
      const rt = validateTokenMap(obj.tokens);
      if (!rt.ok) return rt;
      pack.colorScheme = obj.colorScheme;
      pack.tokens = rt.tokens;
      pack.schemes = { [obj.colorScheme]: { tokens: rt.tokens } };
    }
  }

  if (obj.appearance !== undefined) {
    const appRes = validateAppearance(obj.appearance);
    if (!appRes.ok) return appRes;
    pack.appearance = appRes.appearance;
  }
  if (obj.materials !== undefined) {
    const mr = validateMaterials(obj.materials);
    if (!mr.ok) return mr;
    pack.materials = mr.materials;
  }
  if (obj.textures !== undefined) {
    const tr = validateTextures(obj.textures);
    if (!tr.ok) return tr;
    pack.textures = tr.textures;
  }
  if (obj.typography !== undefined) {
    const ty = validateTypography(obj.typography);
    if (!ty.ok) return ty;
    pack.typography = ty.typography;
  }
  if (obj.chrome !== undefined) {
    const cr = validateChrome(obj.chrome);
    if (!cr.ok) return cr;
    pack.chrome = cr.chrome;
  }
  if (obj.workspace !== undefined) {
    const wr = validateWorkspace(obj.workspace);
    if (!wr.ok) return wr;
    pack.workspace = wr.workspace;
  }
  if (obj.dynamic !== undefined) {
    const dr = validateDynamic(obj.dynamic);
    if (!dr.ok) return dr;
    pack.dynamic = dr.dynamic;
  }
  if (obj.fonts !== undefined) {
    if (!Array.isArray(obj.fonts)) return { ok: false, error: 'fonts must be an array' };
    const cleanFonts = [];
    for (const f of obj.fonts.slice(0, MAX_PACK_FONTS)) {
      const fr = validateFontEntry(f);
      if (!fr.ok) return fr;
      // Last entry per role wins, matching how the font CSS resolves roles.
      const dup = cleanFonts.findIndex(x => x.role === fr.font.role);
      if (dup >= 0) cleanFonts.splice(dup, 1);
      cleanFonts.push(fr.font);
    }
    pack.fonts = cleanFonts;
  }
  if (obj.customCss !== undefined) {
    const sr = sanitizeCustomCss(obj.customCss);
    if (!sr.ok) return { ok: false, error: sr.warnings[0] || 'Invalid customCss' };
    if (sr.css) pack.customCss = sr.css;
  }

  return { ok: true, theme: pack, pack };
}

export const validateTheme = validatePack;
