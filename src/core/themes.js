/* =============================================================================
   THEMES: runtime Style Pack v1, v2 & v3 engine (built-in + user-imported packs,
   dual Light/Dark schemes, inheritance, IDB font hydration, safe export).
   ============================================================================= */
import { $ } from './util.js';
import { icon } from './icons.js';
import { store } from './storage.js';
import { THEME_SCHEMA_VERSION, ALLOWED_TOKENS, validatePack, validateTheme } from './theme-schema.js';
import {
  compilePack,
  paintCompiled,
  savePackFonts,
  loadPackFonts,
  deletePackFonts,
  savePackAssets,
  loadPackAssets,
  deletePackAssets,
  isCustomCssConsented,
  setCustomCssConsent,
  isSafeStyleMode,
} from './pack-engine.js';

export { THEME_SCHEMA_VERSION, ALLOWED_TOKENS, validatePack, validateTheme };

const CUSTOM_KEY = 'custom-themes';
const REMOVED_BUILTIN_KEY = 'removed-builtin-themes';
const SCHEME_KEY = 'theme-scheme';
const builtins = new Map();
const listeners = new Set();
const hydratedFonts = new Map();
const hydratedAssets = new Map();
let activePref = 'system';
let activeScheme = '';
let appliedThemeId = 'dark';
let mediaBound = false;
let overrideProvider = null;
let lastCompiled = null;

function readCustom() {
  const arr = store.get(CUSTOM_KEY, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .map(t => validatePack(t, { lenient: true, externalAssets: true }))
    .filter(r => r.ok)
    .map(r => r.pack);
}
function writeCustom(list) {
  store.set(CUSTOM_KEY, list);
}
function readRemovedBuiltins() {
  const arr = store.get(REMOVED_BUILTIN_KEY, []);
  return Array.isArray(arr) ? [...new Set(arr.filter(id => typeof id === 'string' && id))] : [];
}
function writeRemovedBuiltins(ids) {
  store.set(REMOVED_BUILTIN_KEY, [...new Set((ids || []).filter(id => typeof id === 'string' && id))]);
}
function systemScheme() {
  return typeof window !== 'undefined' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}
function allThemes() {
  const removed = new Set(readRemovedBuiltins());
  const map = new Map();
  for (const t of builtins.values()) {
    if (!removed.has(t.id)) map.set(t.id, { ...t, builtin: true });
  }
  for (const t of readCustom()) map.set(t.id, { ...t, builtin: false });
  return [...map.values()];
}
function supportsScheme(t, want) {
  if (!t) return false;
  if (t.schemes && (t.schemes.dark || t.schemes.light)) {
    return Boolean(t.schemes[want]);
  }
  return t.colorScheme === want || t.colorScheme === 'dual';
}
function preferredFor(scheme) {
  const want = scheme === 'light' ? 'light' : 'dark';
  const saved = store.get('theme-last-' + want, '');
  const all = allThemes();
  return (
    (saved && all.find(t => t.id === saved && supportsScheme(t, want))) ||
    all.find(t => t.id === want) ||
    all.find(t => supportsScheme(t, want)) ||
    all[0] || {
      schemaVersion: 1,
      id: want,
      name: want === 'light' ? 'Light' : 'Dark',
      colorScheme: want,
      tokens: {},
      builtin: true,
    }
  );
}
function resolveThemeObj(idOrSystem) {
  if (!idOrSystem || idOrSystem === 'system') return preferredFor(systemScheme());
  const all = allThemes();
  return (
    all.find(t => t.id === idOrSystem) ||
    all.find(t => supportsScheme(t, idOrSystem === 'light' ? 'light' : 'dark')) ||
    all[0] || {
      schemaVersion: 1,
      id: idOrSystem === 'light' ? 'light' : 'dark',
      name: idOrSystem === 'light' ? 'Light' : 'Dark',
      colorScheme: idOrSystem === 'light' ? 'light' : 'dark',
      tokens: {},
      builtin: true,
    }
  );
}
function resolveEffectiveScheme(t, pref) {
  if (!t) return 'dark';
  if (t.schemes && t.schemes.dark && t.schemes.light) {
    if (pref === 'system') return systemScheme();
    if (activeScheme === 'light' || activeScheme === 'dark') return activeScheme;
    if (t.colorScheme === 'light' || t.colorScheme === 'dark') return t.colorScheme;
    return systemScheme();
  }
  if (t.schemes?.light && !t.schemes?.dark) return 'light';
  if (t.schemes?.dark && !t.schemes?.light) return 'dark';
  return t.colorScheme === 'light' ? 'light' : 'dark';
}
function lookupTheme(id) {
  return allThemes().find(t => t.id === id) || null;
}
function lookupPackChainTheme(id) {
  return lookupTheme(id) || (builtins.has(id) ? { ...builtins.get(id), builtin: true } : null);
}
function updateThemeButton(t, scheme) {
  const btn = $('#theme');
  if (!btn) return;
  btn.innerHTML = icon(scheme === 'dark' ? 'sun' : 'moon');
  const otherScheme = scheme === 'dark' ? 'light' : 'dark';
  const isDual = Boolean(t?.schemes?.dark && t?.schemes?.light);
  const other = isDual ? t : preferredFor(otherScheme);
  const label = isDual
    ? `Switch ${t.name} to ${otherScheme}`
    : other && other.id !== t.id
      ? `Switch to ${other.name} (${otherScheme})`
      : 'Toggle theme';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}
function paintTheme(t, wantScheme) {
  const scheme = wantScheme || resolveEffectiveScheme(t, activePref);
  const ext = typeof overrideProvider === 'function' ? overrideProvider() || {} : {};
  let packWithHydratedFonts =
    (!t.fonts || !t.fonts.length) && hydratedFonts.has(t.id) ? { ...t, fonts: hydratedFonts.get(t.id) } : t;
  if (!t.assets && hydratedAssets.get(t.id) && Object.keys(hydratedAssets.get(t.id)).length) {
    packWithHydratedFonts = { ...packWithHydratedFonts, assets: hydratedAssets.get(t.id) };
  }
  const compiled = compilePack(packWithHydratedFonts, scheme, {
    lookup: lookupPackChainTheme,
    overrides: ext.overrides,
    liveTokens: ext.liveTokens,
    accentOverride: ext.accentOverride,
  });
  lastCompiled = compiled;
  paintCompiled(compiled, {
    allowCustomCss: Boolean(t.builtin || isCustomCssConsented(t.id) || ext.allowDraftCustomCss),
    safeMode: isSafeStyleMode(),
    sidebarCollapsed: Boolean(ext.sidebarCollapsed),
  });
  appliedThemeId = t.id;
  updateThemeButton(t, compiled.scheme);

  // Hydrate any image assets persisted in IndexedDB for custom v3 packs asynchronously
  if (!t.builtin && !t.assets && !hydratedAssets.has(t.id)) {
    hydratedAssets.set(t.id, {});
    loadPackAssets(t.id).then(assets => {
      if (Object.keys(assets).length) {
        hydratedAssets.set(t.id, assets);
        if (appliedThemeId === t.id) paintTheme(t, scheme);
      }
    });
  }

  // Hydrate any fonts persisted in IndexedDB for custom packs asynchronously
  if (!t.builtin && !hydratedFonts.has(t.id) && (!t.fonts || !t.fonts.length)) {
    loadPackFonts(t.id).then(fonts => {
      if (fonts.length && appliedThemeId === t.id) {
        hydratedFonts.set(t.id, fonts);
        paintTheme(t, scheme);
      }
    });
  }
}
function emit() {
  listeners.forEach(fn => {
    try {
      fn(themes.status());
    } catch (e) {
      console.error(e);
    }
  });
}

export const themes = {
  register(themeObj) {
    const r = validatePack(themeObj);
    if (!r.ok) {
      console.warn('DevHub: invalid built-in theme skipped:', r.error);
      return false;
    }
    builtins.set(r.pack.id, r.pack);
    return true;
  },
  setOverrideProvider(fn) {
    overrideProvider = typeof fn === 'function' ? fn : null;
  },
  repaint(wantScheme) {
    const t = resolveThemeObj(activePref);
    paintTheme(t, wantScheme);
    return lastCompiled;
  },
  compiled() {
    return lastCompiled;
  },
  activeScheme() {
    return lastCompiled ? lastCompiled.scheme : resolveEffectiveScheme(resolveThemeObj(activePref), activePref);
  },
  list() {
    return allThemes();
  },
  get(id) {
    return lookupTheme(id);
  },
  lookupPack(id) {
    return lookupPackChainTheme(id);
  },
  activePref() {
    return activePref;
  },
  activeId() {
    return appliedThemeId;
  },
  resolvedTheme() {
    return resolveThemeObj(activePref);
  },
  status() {
    return {
      pref: activePref,
      id: appliedThemeId,
      scheme: this.activeScheme(),
      theme: resolveThemeObj(activePref),
      compiled: lastCompiled,
    };
  },
  preferredFor(scheme) {
    return preferredFor(scheme);
  },
  pair() {
    return { dark: preferredFor('dark'), light: preferredFor('light') };
  },
  setPreferred(scheme, id) {
    const want = scheme === 'light' ? 'light' : 'dark';
    const found = allThemes().find(t => t.id === id && supportsScheme(t, want));
    if (!found) return null;
    store.set('theme-last-' + want, found.id);
    paintTheme(resolveThemeObj(activePref));
    emit();
    return found;
  },
  apply(idOrSystem, persist = true, schemeOverride = '') {
    activePref = idOrSystem || 'system';
    if (schemeOverride === 'dark' || schemeOverride === 'light') {
      activeScheme = schemeOverride;
      if (persist) store.set(SCHEME_KEY, activeScheme);
    }
    if (persist) store.set('theme', activePref);
    const t = resolveThemeObj(activePref);
    const effScheme = resolveEffectiveScheme(t, activePref);
    if (persist && activePref !== 'system' && t && t.id) {
      if (t.schemes?.dark && t.schemes?.light) {
        store.set('theme-last-dark', t.id);
        store.set('theme-last-light', t.id);
        activeScheme = effScheme;
        store.set(SCHEME_KEY, effScheme);
      } else if (effScheme === 'dark' || effScheme === 'light') {
        store.set('theme-last-' + effScheme, t.id);
      }
    }
    paintTheme(t, effScheme);
    emit();
    return t;
  },
  toggleLightDark() {
    const cur = resolveThemeObj(activePref);
    const curScheme = lastCompiled?.scheme || resolveEffectiveScheme(cur, activePref);
    const wantScheme = curScheme === 'dark' ? 'light' : 'dark';
    if (cur.schemes?.dark && cur.schemes?.light) {
      return this.apply(cur.id, true, wantScheme);
    }
    store.set('theme-last-' + curScheme, cur.id);
    const pick = preferredFor(wantScheme);
    return this.apply(pick.id, true, wantScheme);
  },
  importTheme(jsonText, applyAfter = true, opts = {}) {
    const r = validatePack(jsonText, { lenient: true });
    if (!r.ok) throw new Error(r.error);
    if (builtins.has(r.pack.id)) {
      // Re-importing a deleted default pack's JSON brings that default back.
      const removed = readRemovedBuiltins();
      if (!removed.includes(r.pack.id)) {
        throw new Error(`Theme id "${r.pack.id}" is reserved by a built-in theme; rename its id to import`);
      }
      writeRemovedBuiltins(removed.filter(x => x !== r.pack.id));
      if (applyAfter) this.apply(r.pack.id, true, opts.scheme || '');
      else {
        paintTheme(resolveThemeObj(activePref));
        emit();
      }
      return { ...builtins.get(r.pack.id), builtin: true };
    }
    const pack = { ...r.pack };
    if (pack.fonts && pack.fonts.length) {
      hydratedFonts.set(pack.id, pack.fonts);
      savePackFonts(pack.id, pack.fonts);
      // Keep localStorage lean by storing font metadata only in localStorage and binaries in IndexedDB
      pack.fonts = [];
    }
    if (pack.assets && Object.keys(pack.assets).length) {
      // Images live in IndexedDB like fonts, keeping localStorage small.
      hydratedAssets.set(pack.id, pack.assets);
      savePackAssets(pack.id, pack.assets);
      delete pack.assets;
    }
    const warnings = r.warnings || [];
    if (opts.stripCustomCss) delete pack.customCss;
    if (opts.trustCustomCss && pack.customCss) setCustomCssConsent(pack.id, true);

    const list = readCustom().filter(t => t.id !== pack.id);
    list.push(pack);
    writeCustom(list);
    if (applyAfter) this.apply(pack.id, true, opts.scheme || '');
    else emit();
    return Object.defineProperty({ ...pack }, 'warnings', { value: warnings, enumerable: false });
  },
  /** Image assets of a pack (stored in IndexedDB once imported). */
  assetsFor(id) {
    const t = this.get(id);
    return t?.assets || hydratedAssets.get(id) || {};
  },
  removeCustom(id) {
    if (!id || builtins.has(id)) return false;
    const prev = readCustom();
    const list = prev.filter(t => t.id !== id);
    if (list.length === prev.length) return false;
    writeCustom(list);
    hydratedFonts.delete(id);
    deletePackFonts(id);
    hydratedAssets.delete(id);
    deletePackAssets(id);
    setCustomCssConsent(id, false);
    if (store.get('theme-last-dark', '') === id) store.set('theme-last-dark', '');
    if (store.get('theme-last-light', '') === id) store.set('theme-last-light', '');
    if (activePref === id) this.apply('system', true);
    else {
      paintTheme(resolveThemeObj(activePref));
      emit();
    }
    return true;
  },
  removedBuiltinIds() {
    return readRemovedBuiltins().filter(id => builtins.has(id));
  },
  // Why a pack can't be deleted, or '' when it can. At least one dark-capable
  // and one light-capable pack must always remain (dual packs count for both).
  deleteBlockedReason(id) {
    const list = allThemes();
    const t = list.find(x => x.id === id);
    if (!t) return '';
    const rest = list.filter(x => x.id !== id);
    for (const want of ['dark', 'light']) {
      if (supportsScheme(t, want) && !rest.some(x => supportsScheme(x, want))) {
        return `${t.name || id} is your last ${want} theme. DevHub needs at least one dark and one light theme, so import or create another ${want} theme before deleting it.`;
      }
    }
    return '';
  },
  removeTheme(id) {
    if (!id || this.deleteBlockedReason(id)) return false;
    if (!builtins.has(id)) return this.removeCustom(id);
    const removed = readRemovedBuiltins();
    if (removed.includes(id)) return false;
    writeRemovedBuiltins([...removed, id]);
    if (store.get('theme-last-dark', '') === id) store.set('theme-last-dark', '');
    if (store.get('theme-last-light', '') === id) store.set('theme-last-light', '');
    if (activePref === id || appliedThemeId === id) this.apply('system', true);
    else {
      paintTheme(resolveThemeObj(activePref));
      emit();
    }
    return true;
  },
  setRemovedBuiltins(ids) {
    const want = new Set((ids || []).filter(id => typeof id === 'string' && builtins.has(id)));
    // Never let a profile import leave the app without a dark or a light theme.
    const custom = readCustom();
    for (const scheme of ['dark', 'light']) {
      const kept = [...builtins.values()].filter(t => !want.has(t.id));
      if ([...kept, ...custom].some(t => supportsScheme(t, scheme))) continue;
      const keep = [...builtins.values()].find(t => supportsScheme(t, scheme));
      if (keep) want.delete(keep.id);
    }
    writeRemovedBuiltins([...want]);
    paintTheme(resolveThemeObj(activePref));
    emit();
  },
  exportTheme(id) {
    return this.exportPack(id);
  },
  exportPack(id, appearanceStateOrOpts) {
    const t = this.get(id || appliedThemeId);
    if (!t) return '';
    const isPlainAppearance =
      appearanceStateOrOpts &&
      typeof appearanceStateOrOpts === 'object' &&
      ('density' in appearanceStateOrOpts || 'skin' in appearanceStateOrOpts || 'shell' in appearanceStateOrOpts) &&
      !('paired' in appearanceStateOrOpts);

    const opts = isPlainAppearance ? { appearanceState: appearanceStateOrOpts } : appearanceStateOrOpts || {};
    const compiled = compilePack(t, this.activeScheme(), { lookup: lookupPackChainTheme });

    if (t.schemaVersion === 1 && !opts.v2 && !opts.paired) {
      const out = {
        schemaVersion: 1,
        id: t.id,
        name: t.name,
        colorScheme: t.colorScheme,
        tokens: t.tokens,
      };
      if (opts.appearanceState) {
        const clean = {};
        for (const k of ['density', 'surface', 'radius', 'fontScale', 'accent', 'skin', 'shell']) {
          if (opts.appearanceState[k] !== undefined) clean[k] = opts.appearanceState[k];
        }
        out.appearance = clean;
      } else if (t.appearance) {
        out.appearance = t.appearance;
      }
      return JSON.stringify(out, null, 2);
    }

    const out = {
      schemaVersion: 2,
      id: t.id,
      name: t.name,
      colorScheme: t.colorScheme,
      ...(t.pairWith ? { pairWith: t.pairWith } : {}),
      ...(t.meta ? { meta: t.meta } : {}),
      schemes: t.schemes ? structuredClone(t.schemes) : { [t.colorScheme]: { tokens: t.tokens } },
      materials: t.materials || compiled.materials,
      textures: t.textures || compiled.textures,
      typography: t.typography || compiled.typography,
      chrome: t.chrome || compiled.chrome,
      ...(t.dynamic ? { dynamic: t.dynamic } : {}),
      ...(t.customCss ? { customCss: t.customCss } : {}),
      ...(t.workspace ? { workspace: t.workspace } : {}),
    };
    // Schema v3 design blocks.
    const assets = this.assetsFor(t.id);
    for (const k of ['palette', 'components', 'backgrounds', 'effects', 'motion', 'brand']) {
      if (t[k] && Object.keys(t[k]).length) out[k] = structuredClone(t[k]);
    }
    if (opts.includeAssets !== false && Object.keys(assets).length) out.assets = assets;
    const v3Scheme = Object.values(out.schemes || {}).some(sc =>
      [
        'palette',
        'accent',
        'components',
        'backgrounds',
        'effects',
        'motion',
        'brand',
        'materials',
        'textures',
        'typography',
        'chrome',
        'dynamic',
        'customCss',
      ].some(k => sc[k] !== undefined),
    );
    if (
      v3Scheme ||
      ['palette', 'components', 'backgrounds', 'effects', 'motion', 'brand', 'assets'].some(k => out[k])
    ) {
      out.schemaVersion = 3;
    }
    if (opts.paired && t.pairWith) {
      const mate = this.get(t.pairWith);
      if (mate) {
        const mateSchemes = mate.schemes || { [mate.colorScheme]: { tokens: mate.tokens } };
        out.schemes = { ...mateSchemes, ...out.schemes };
        out.colorScheme = 'dual';
        delete out.pairWith;
      }
    }
    if (opts.includeFonts !== false) {
      const fonts = hydratedFonts.get(t.id) || t.fonts;
      if (fonts && fonts.length) out.fonts = fonts;
    }
    if (opts.appearanceState) {
      const clean = {};
      for (const k of ['density', 'surface', 'radius', 'fontScale', 'accent', 'skin', 'shell']) {
        if (opts.appearanceState[k] !== undefined) clean[k] = opts.appearanceState[k];
      }
      out.appearance = clean;
    } else if (t.appearance) {
      out.appearance = t.appearance;
    }
    return JSON.stringify(out, null, 2);
  },
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  init(defaultTheme = 'system') {
    const saved = store.get('theme', null);
    activeScheme = store.get(SCHEME_KEY, '');
    this.apply(saved || defaultTheme || 'system', false);
    if (!mediaBound && typeof window !== 'undefined' && window.matchMedia) {
      mediaBound = true;
      const mq = matchMedia('(prefers-color-scheme: light)');
      const onChange = () => {
        if (activePref === 'system') this.apply('system', false);
      };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
    }
  },
};
