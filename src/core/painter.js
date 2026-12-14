/* =============================================================================
   PAINTER: memoised per-section CSS compiler, incremental DOM style/attribute
   diffing, extensible paint hooks, and effect runtime synchronization.
   ============================================================================= */
import { ALLOWED_TOKENS, MAX_PACK_FONTS, sanitizeCustomCss, validateFontEntry } from './theme-schema.js';
import { DEFAULT_TYPOGRAPHY } from './design-model.js';
import { buildDesignPackCss, compileColor, partQueryList, partSelector } from './pack-v3.js';
import { buildEffectsCss, syncEffectRuntimes } from './effects.js';
import { compileMaterialsCss } from './material-presets.js';
import { isLowGraphics } from './graphics.js';

const fontCssCache = new Map();
const paintHooks = new Map();

export function registerPaintHook(id, fn) {
  if (!id || typeof fn !== 'function') throw new Error('Paint hook needs id and function');
  paintHooks.set(id, fn);
}

export function unregisterPaintHook(id) {
  return paintHooks.delete(id);
}

/* ---- Font @font-face compiler ---- */

function fontFingerprint(fonts) {
  return fonts
    .slice(0, MAX_PACK_FONTS)
    .map(f => {
      if (!f || typeof f !== 'object') return '';
      const uri = typeof f.dataUri === 'string' ? f.dataUri : '';
      return `${f.role || ''}|${f.family || ''}|${f.weight ?? ''}|${f.style || ''}|${uri.length}:${uri.slice(0, 32)}:${uri.slice(-24)}`;
    })
    .join(';');
}

export function buildFontCss(fonts = []) {
  if (!Array.isArray(fonts) || !fonts.length) return { css: '', familyByRole: {} };
  const fp = fontFingerprint(fonts);
  const cached = fontCssCache.get(fp);
  if (cached) return { css: cached.css, familyByRole: { ...cached.familyByRole } };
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
  const result = { css: rules.join('\n'), familyByRole };
  if (fontCssCache.size >= 8) fontCssCache.delete(fontCssCache.keys().next().value);
  fontCssCache.set(fp, result);
  return { css: result.css, familyByRole: { ...result.familyByRole } };
}

/* ---- Scoped Custom CSS Compiler (@layer user) ---- */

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
  if (!rest.trim()) return `${lead}${head} :scope`;
  if (!/^\s/.test(rest) || /^\s*[>+~]/.test(rest)) return sel;
  return `${lead}${head} :scope ${rest.trim()}`;
}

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
  const body = `@scope (#app, .overlay:not(.dh-safe-overlay)) {\n${rescopeRootSelectors(res.css)}\n}`;
  return { css: `@layer user {\n${body}\n}`, warnings: res.warnings };
}

/* ---- Memoised Section Compiler ---- */

const sectionCache = new Map();
let lastTokensMap = null;

function memoSection(name, key, build) {
  const prev = sectionCache.get(name);
  if (prev && prev.key === key) return prev.val;
  const val = build();
  sectionCache.set(name, { key, val });
  return val;
}

function buildEffectiveTokens(tokens, typography, familyByRole) {
  const merged = {};
  for (const [k, v] of Object.entries(tokens || {})) {
    if (v != null && v !== '') merged[k] = String(v);
  }
  const ty = typography || DEFAULT_TYPOGRAPHY;
  if (familyByRole.sans) {
    merged['--sans'] = `${familyByRole.sans}, ${ty.sans || DEFAULT_TYPOGRAPHY.sans}`;
  }
  if (familyByRole.mono) {
    merged['--mono'] = `${familyByRole.mono}, ${ty.mono || DEFAULT_TYPOGRAPHY.mono}`;
  }
  if (familyByRole.display) {
    merged['--display-font'] = `${familyByRole.display}, ${merged['--sans'] || ty.sans || DEFAULT_TYPOGRAPHY.sans}`;
  }
  return merged;
}

function formatTokensCss(merged) {
  const decls = [];
  for (const k of ALLOWED_TOKENS) {
    const v = merged[k];
    if (v != null && v !== '') decls.push(`${k}:${v}`);
  }
  const known = new Set(ALLOWED_TOKENS);
  for (const k of Object.keys(merged).sort()) {
    if (!known.has(k) && merged[k] != null && merged[k] !== '') decls.push(`${k}:${merged[k]}`);
  }
  return decls.length ? `@layer pack {\n:root{${decls.join(';')}}\n}` : '';
}

export function compileDesignSections(design, opts = {}) {
  const safeMode = Boolean(opts.safeMode);
  const allowCustomCss = Boolean(opts.allowCustomCss);

  const fontRes = safeMode ? { css: '', familyByRole: {} } : buildFontCss(design.fonts);

  const tokensKey = JSON.stringify([
    design.tokens,
    fontRes.familyByRole,
    design.typography?.sans,
    design.typography?.mono,
    design.typography?.display,
  ]);
  const tokenEntry = memoSection('tokens', tokensKey, () => {
    const map = buildEffectiveTokens(design.tokens, design.typography, fontRes.familyByRole);
    return { map, css: formatTokensCss(map) };
  });

  const materialsKey = JSON.stringify([safeMode, design.materials, design.typography, design.chrome, design.dynamic]);
  const materialsCss = memoSection('materials', materialsKey, () => compileMaterialsCss(design, { safeMode }));

  const packKey = safeMode
    ? 'safe'
    : JSON.stringify([
        design.zones || design.backgrounds,
        design.components,
        design.motion,
        design.palette,
        design.assets,
        design.effects,
      ]);
  const packCss = memoSection('pack', packKey, () => buildDesignPackCss(design, { safeMode }));

  const lowGraphics = !safeMode && Boolean(opts.lowGraphics);
  const effectsKey = safeMode ? 'safe' : JSON.stringify([lowGraphics, design.effects, design.palette]);
  const effectsCss = memoSection('effects', effectsKey, () =>
    buildEffectsCss(design.effects, {
      palette: design.palette || {},
      safeMode,
      lowGraphics,
      compileColor,
      partSelector,
    }),
  );

  const customKey = safeMode || !allowCustomCss || !design.customCss ? 'none' : design.customCss;
  const customCss = memoSection('custom', customKey, () =>
    safeMode || !allowCustomCss || !design.customCss ? '' : buildScopedCustomCss(design.customCss).css,
  );

  return {
    fonts: fontRes.css,
    tokens: tokenEntry.css,
    tokenMap: tokenEntry.map,
    materials: materialsCss,
    pack: packCss,
    effects: effectsCss,
    customCss,
  };
}

/* ---- Incremental DOM Painter ---- */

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
    el.textContent = cssText;
    (document.head || document.documentElement).appendChild(el);
    return;
  }
  if (el.textContent !== cssText) el.textContent = cssText;
}

function syncTokensStyleTag(tokenMap, cssText) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('dh-pack-tokens');
  if (!cssText) {
    if (el) el.remove();
    lastTokensMap = null;
    return;
  }
  if (el && lastTokensMap) {
    try {
      const layerRule = el.sheet?.cssRules?.[0];
      const rootRule = layerRule?.cssRules?.[0];
      if (rootRule && rootRule.selectorText === ':root' && rootRule.style) {
        for (const k of Object.keys(lastTokensMap)) {
          if (!Object.prototype.hasOwnProperty.call(tokenMap, k)) rootRule.style.removeProperty(k);
        }
        for (const [k, v] of Object.entries(tokenMap)) {
          if (lastTokensMap[k] !== v) rootRule.style.setProperty(k, v);
        }
        lastTokensMap = tokenMap;
        return;
      }
    } catch (e) {}
  }
  setStyleTag('dh-pack-tokens', cssText);
  lastTokensMap = tokenMap;
}

function setDataAttr(d, key, value) {
  if (value === undefined || value === null) {
    if (key in d) delete d[key];
    return;
  }
  const s = String(value);
  if (d[key] !== s) d[key] = s;
}

export function paintDesign(design, opts = {}) {
  if (typeof document === 'undefined' || !design) return;
  const root = document.documentElement;
  const d = root.dataset;
  const { allowCustomCss = false, safeMode = false, lowGraphics = isLowGraphics() } = opts;

  const sections = compileDesignSections(design, { safeMode, allowCustomCss, lowGraphics });

  // Sync root attributes (diffed; zero inline `--*` properties written on <html>).
  const attrs = design.attrs || {};
  for (const [k, v] of Object.entries(attrs)) setDataAttr(d, k, v);
  if (!('safeStyle' in attrs)) setDataAttr(d, 'safeStyle', safeMode ? 'true' : 'false');
  else if (safeMode && d.safeStyle !== 'true') d.safeStyle = 'true';
  if (design.scheme && root.style.colorScheme !== design.scheme) root.style.colorScheme = design.scheme;

  // Incremental style tags (skip unchanged writes; diff tokens via CSSOM when live).
  setStyleTag('dh-pack-fonts', sections.fonts);
  syncTokensStyleTag(sections.tokenMap, sections.tokens);
  setStyleTag('dh-pack-materials', sections.materials);
  setStyleTag('dh-pack-v3', sections.pack);
  setStyleTag('dh-pack-effects', sections.effects);
  setStyleTag('dh-pack-custom-css', sections.customCss);

  // Sync runtime effects (e.g. liquid glass lenses) & UI paint hooks (brand logo/name).
  syncEffectRuntimes(design, { safeMode: safeMode || lowGraphics, partQueryList });
  for (const fn of paintHooks.values()) {
    try {
      fn(design, { safeMode, allowCustomCss });
    } catch (e) {
      console.error(e);
    }
  }
}

export function resetPainterState() {
  sectionCache.clear();
  lastTokensMap = null;
  if (typeof document === 'undefined') return;
  for (const id of [
    'dh-pack-fonts',
    'dh-pack-tokens',
    'dh-pack-materials',
    'dh-pack-v3',
    'dh-pack-effects',
    'dh-pack-custom-css',
  ]) {
    document.getElementById(id)?.remove();
  }
}
