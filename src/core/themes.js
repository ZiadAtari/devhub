/* =============================================================================
   THEMES: runtime JSON theme engine (built-in + user-imported Schema v1 themes).
   ============================================================================= */
import { $ } from './util.js';
import { icon } from './icons.js';
import { store } from './storage.js';
import { THEME_SCHEMA_VERSION, ALLOWED_TOKENS, validateTheme } from './theme-schema.js';

export { THEME_SCHEMA_VERSION, ALLOWED_TOKENS, validateTheme };

const CUSTOM_KEY = 'custom-themes';
const builtins = new Map();
const listeners = new Set();
let activePref = 'system';
let appliedThemeId = 'dark';
let mediaBound = false;

function readCustom() {
  const arr = store.get(CUSTOM_KEY, []);
  if (!Array.isArray(arr)) return [];
  return arr
    .map(t => validateTheme(t))
    .filter(r => r.ok)
    .map(r => r.theme);
}
function writeCustom(list) {
  store.set(CUSTOM_KEY, list);
}
function systemScheme() {
  return window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
function allThemes() {
  const map = new Map();
  for (const t of builtins.values()) map.set(t.id, { ...t, builtin: true });
  for (const t of readCustom()) map.set(t.id, { ...t, builtin: false });
  return [...map.values()];
}
function preferredFor(scheme) {
  const want = scheme === 'light' ? 'light' : 'dark';
  const saved = store.get('theme-last-' + want, '');
  const all = allThemes();
  return (
    (saved && all.find(t => t.id === saved && t.colorScheme === want)) ||
    all.find(t => t.id === want) ||
    all.find(t => t.colorScheme === want) ||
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
    all.find(t => t.colorScheme === (idOrSystem === 'light' ? 'light' : 'dark')) ||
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
function paintTheme(t) {
  const root = document.documentElement;
  for (const k of ALLOWED_TOKENS) root.style.removeProperty(k);
  root.dataset.theme = t.colorScheme;
  root.dataset.themeId = t.id;
  root.style.colorScheme = t.colorScheme;
  for (const [k, v] of Object.entries(t.tokens || {})) {
    if (ALLOWED_TOKENS.includes(k)) root.style.setProperty(k, v);
  }
  appliedThemeId = t.id;
  const btn = $('#theme');
  if (btn) {
    btn.innerHTML = icon(t.colorScheme === 'dark' ? 'sun' : 'moon');
    const otherScheme = t.colorScheme === 'dark' ? 'light' : 'dark';
    const other = preferredFor(otherScheme);
    const label = other && other.id !== t.id ? `Switch to ${other.name} (${other.colorScheme})` : 'Toggle theme';
    btn.title = label;
    btn.setAttribute('aria-label', label);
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
    const r = validateTheme(themeObj);
    if (!r.ok) {
      console.warn('DevHub: invalid built-in theme skipped:', r.error);
      return false;
    }
    builtins.set(r.theme.id, r.theme);
    return true;
  },
  list() {
    return allThemes();
  },
  get(id) {
    return allThemes().find(t => t.id === id) || null;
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
    return { pref: activePref, id: appliedThemeId, theme: resolveThemeObj(activePref) };
  },
  preferredFor(scheme) {
    return preferredFor(scheme);
  },
  pair() {
    return { dark: preferredFor('dark'), light: preferredFor('light') };
  },
  setPreferred(scheme, id) {
    const want = scheme === 'light' ? 'light' : 'dark';
    const found = allThemes().find(t => t.id === id && t.colorScheme === want);
    if (!found) return null;
    store.set('theme-last-' + want, found.id);
    paintTheme(resolveThemeObj(activePref));
    emit();
    return found;
  },
  apply(idOrSystem, persist = true) {
    activePref = idOrSystem || 'system';
    if (persist) store.set('theme', activePref);
    const t = resolveThemeObj(activePref);
    if (persist && activePref !== 'system' && t && t.id && (t.colorScheme === 'dark' || t.colorScheme === 'light')) {
      store.set('theme-last-' + t.colorScheme, t.id);
    }
    paintTheme(t);
    emit();
    return t;
  },
  toggleLightDark() {
    const cur = resolveThemeObj(activePref);
    const wantScheme = cur.colorScheme === 'dark' ? 'light' : 'dark';
    store.set('theme-last-' + cur.colorScheme, cur.id);
    const pick = preferredFor(wantScheme);
    return this.apply(pick.id, true);
  },
  importTheme(jsonText, applyAfter = true) {
    const r = validateTheme(jsonText);
    if (!r.ok) throw new Error(r.error);
    if (builtins.has(r.theme.id)) {
      throw new Error(`Theme id "${r.theme.id}" is reserved by a built-in theme; rename its id to import`);
    }
    const list = readCustom().filter(t => t.id !== r.theme.id);
    list.push(r.theme);
    writeCustom(list);
    if (applyAfter) this.apply(r.theme.id, true);
    else emit();
    return r.theme;
  },
  removeCustom(id) {
    const list = readCustom().filter(t => t.id !== id);
    writeCustom(list);
    if (store.get('theme-last-dark', '') === id) store.set('theme-last-dark', '');
    if (store.get('theme-last-light', '') === id) store.set('theme-last-light', '');
    if (activePref === id) this.apply('system', true);
    else {
      paintTheme(resolveThemeObj(activePref));
      emit();
    }
  },
  exportTheme(id) {
    const t = this.get(id || appliedThemeId);
    if (!t) return '';
    return JSON.stringify(
      {
        schemaVersion: THEME_SCHEMA_VERSION,
        id: t.id,
        name: t.name,
        colorScheme: t.colorScheme,
        tokens: t.tokens,
      },
      null,
      2,
    );
  },
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  init(defaultTheme = 'system') {
    const saved = store.get('theme', null);
    this.apply(saved || defaultTheme || 'system', false);
    if (!mediaBound && window.matchMedia) {
      mediaBound = true;
      const mq = matchMedia('(prefers-color-scheme: light)');
      const onChange = () => {
        if (activePref === 'system') this.apply('system', false);
      };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
    }
  },
};
