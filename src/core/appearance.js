/* Runtime UI appearance, Style Pack v2 craft overrides, Undo/Redo, Before/After compare, layer mixins & Home layout. */
import { store } from './storage.js';
import { toast, confirmDialog } from './ui.js';
import { themes } from './themes.js';
import { ALLOWED_TOKENS, APPEARANCE_OPTIONS, validateAppearance, validatePack } from './theme-schema.js';
import { isSafeCssValue } from './lib/guards.js';
import {
  DEFAULT_CHROME,
  DEFAULT_DYNAMIC,
  DEFAULT_MATERIALS,
  DEFAULT_TYPOGRAPHY,
  SKIN_MATERIAL_PRESETS,
  compilePack,
  extractPackMaterials,
  resolvePackChain,
  savePackFonts,
} from './pack-engine.js';

const APP_KEY = 'appearance';
const DRAFT_KEY = 'style-draft';
const LAYOUT_KEY = 'home-layout';

export const DEFAULT_APPEARANCE = {
  density: 'comfortable',
  surface: 'clean',
  radius: 'rounded',
  sidebar: 'expanded',
  fontScale: 'md',
  accent: '',
  skin: 'minimal',
  shell: 'workbench',
};

const emptyDraft = () => ({
  skinOverride: null,
  mixins: { palette: '', materials: '', typography: '', chrome: '' },
  seeds: {},
  tokens: {},
  materials: null,
  textures: undefined,
  typography: null,
  chrome: null,
  dynamic: null,
  fonts: undefined,
  customCss: undefined,
  design: null,
});

/** v3 design blocks a Studio draft can override (edited as JSON in the Lab tab). */
export const DESIGN_KEYS = ['palette', 'components', 'backgrounds', 'effects', 'motion', 'brand'];

export const SKINS = [
  { id: 'minimal', name: 'Track', desc: 'Anodized hairlines & mounting ticks' },
  { id: 'bento', name: 'Modules', desc: 'Recessed modular trays' },
  { id: 'glass', name: 'Frosted', desc: 'Neutral matte acrylic' },
];

export const SHELLS = [
  { id: 'workbench', name: 'Workbench', desc: 'Side dock + multi-tab bar' },
  { id: 'sidebar', name: 'Side Dock', desc: 'Clean side rail, no tabs' },
];

export const ACCENT_SWATCHES = [
  ['', 'Theme default'],
  ['#c44114', 'Signal (Light)'],
  ['#f0693a', 'Signal (Dark)'],
  ['#2563eb', 'Cobalt'],
  ['#16794f', 'Forest'],
  ['#c98419', 'Ochre'],
  ['#475569', 'Slate'],
  ['#7c3aed', 'Violet'],
  ['#0d9488', 'Teal'],
  ['#c53030', 'Crimson'],
].map(([hex, label]) => ({ id: hex, label, hex }));

const builtinStylePresets = [
  {
    id: 'default',
    name: 'Minimal',
    patch: { skin: 'minimal', density: 'comfortable', surface: 'clean', radius: 'rounded', fontScale: 'md' },
  },
  {
    id: 'glass',
    name: 'Frosted Glass',
    patch: { skin: 'glass', density: 'comfortable', surface: 'clean', radius: 'soft', fontScale: 'md' },
  },
  {
    id: 'bento',
    name: 'Bento Islands',
    patch: { skin: 'bento', density: 'comfortable', surface: 'elevated', radius: 'soft', fontScale: 'md' },
  },
  {
    id: 'studio',
    name: 'Crisp Studio',
    patch: { skin: 'minimal', density: 'compact', surface: 'bordered', radius: 'sharp', fontScale: 'sm' },
  },
];

const customStylePresets = [];
const customSkins = [];
const customShells = [];
const appListeners = new Set();
const layoutListeners = new Set();

let state = { ...DEFAULT_APPEARANCE };
let draft = emptyDraft();
let liveOverrides = {};
let undoStack = [];
let redoStack = [];
let comparing = false;
let initialized = false;
let prepared = false;
let providerBound = false;
let unloadBound = false;
let rafId = 0;
let saveTimer = null;
let pendingApply = false;
let pendingSave = false;

function cancelPendingApply() {
  if (rafId && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  pendingApply = false;
}

function flushDraftSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pendingSave) {
    pendingSave = false;
    store.set(DRAFT_KEY, draft);
  }
}

function scheduleDraftSave(delay = 300) {
  pendingSave = true;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushDraftSave, delay);
}

function syncAppDataset(compiled) {
  if (typeof document === 'undefined') return;
  const d = document.documentElement.dataset;
  const compiledRadius = typeof compiled?.materials?.radius === 'string' ? compiled.materials.radius : '';
  const wantRadius =
    draft.skinOverride && compiledRadius
      ? compiledRadius
      : state.radius !== DEFAULT_APPEARANCE.radius
        ? state.radius
        : compiledRadius || state.radius;
  for (const [k, v] of [
    ['density', state.density],
    ['surface', state.surface],
    ['radius', wantRadius],
    ['sidebar', state.sidebar],
    ['fontScale', state.fontScale],
    ['skin', state.skin],
    ['shell', state.shell],
  ]) {
    if (d[k] !== v) d[k] = v;
  }
}

function bindUnloadFlush() {
  if (unloadBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  unloadBound = true;
  const flush = () => appearance.flushPending();
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
}

const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));

const sanitizeApp = raw => {
  const src = raw && typeof raw === 'object' ? { ...raw } : {};
  if (src.skin === 'linear' || src.skin === 'terminal' || src.skin === 'braun') src.skin = 'minimal';
  if (src.shell === 'dock' || src.shell === 'zen') src.shell = 'workbench';
  if (src.accent !== undefined && typeof src.accent !== 'string') delete src.accent;
  const customSkin = typeof src.skin === 'string' && customSkins.some(s => s.id === src.skin) ? src.skin : '';
  const customShell = typeof src.shell === 'string' && customShells.some(s => s.id === src.shell) ? src.shell : '';
  const probe = { ...src };
  if (customSkin) delete probe.skin;
  if (customShell) delete probe.shell;
  const r = validateAppearance(probe);
  return {
    ...DEFAULT_APPEARANCE,
    ...(r.ok ? r.appearance : {}),
    ...(customSkin ? { skin: customSkin } : {}),
    ...(customShell ? { shell: customShell } : {}),
  };
};

const sanitizeDraft = raw => {
  const d = emptyDraft();
  if (!raw || typeof raw !== 'object') return d;
  if (raw.skinOverride && ['minimal', 'bento', 'glass'].includes(raw.skinOverride)) d.skinOverride = raw.skinOverride;
  if (raw.mixins && typeof raw.mixins === 'object') {
    for (const k of ['palette', 'materials', 'typography', 'chrome']) {
      if (typeof raw.mixins[k] === 'string') d.mixins[k] = raw.mixins[k];
    }
  }
  if (raw.seeds && typeof raw.seeds === 'object') d.seeds = clone(raw.seeds);
  if (raw.tokens && typeof raw.tokens === 'object') d.tokens = clone(raw.tokens);
  if (raw.materials && typeof raw.materials === 'object') d.materials = clone(raw.materials);
  if (Array.isArray(raw.textures)) d.textures = clone(raw.textures);
  if (raw.typography && typeof raw.typography === 'object') d.typography = clone(raw.typography);
  if (raw.chrome && typeof raw.chrome === 'object') d.chrome = clone(raw.chrome);
  if (raw.dynamic && typeof raw.dynamic === 'object') d.dynamic = clone(raw.dynamic);
  if (Array.isArray(raw.fonts)) d.fonts = clone(raw.fonts);
  if (typeof raw.customCss === 'string') d.customCss = raw.customCss;
  if (raw.design && typeof raw.design === 'object' && !Array.isArray(raw.design)) d.design = clone(raw.design);
  return d;
};

const emit = (set, val) =>
  set.forEach(fn => {
    try {
      fn(val);
    } catch (e) {
      console.error(e);
    }
  });

function snapshotState() {
  return clone({ state, draft, liveOverrides });
}

function pushUndo() {
  undoStack.push(snapshotState());
  if (undoStack.length > 30) undoStack.shift();
  redoStack = [];
}

function restoreSnapshot(snap) {
  state = sanitizeApp(snap.state);
  draft = sanitizeDraft(snap.draft);
  liveOverrides = { ...(snap.liveOverrides || {}) };
  store.set(APP_KEY, state);
  store.set(DRAFT_KEY, draft);
}

function resolveChain(pack) {
  if (!pack) return null;
  if (!pack.extends) return pack;
  return resolvePackChain(pack, id => (themes.lookupPack ? themes.lookupPack(id) : themes.get(id)));
}

function buildRenderOverrides() {
  if (comparing) {
    return { overrides: {}, liveTokens: {}, accentOverride: '', sidebarCollapsed: state.sidebar === 'collapsed' };
  }
  const active = resolveChain(themes.resolvedTheme());
  const hasPackMaterials = Boolean(active?.materials);
  const effectiveSkin =
    draft.skinOverride && SKIN_MATERIAL_PRESETS[draft.skinOverride]
      ? SKIN_MATERIAL_PRESETS[draft.skinOverride]
      : !hasPackMaterials && state.skin && SKIN_MATERIAL_PRESETS[state.skin]
        ? SKIN_MATERIAL_PRESETS[state.skin]
        : null;

  const materials = {
    ...(effectiveSkin?.materials || {}),
    ...(draft.materials || {}),
  };
  const textures = draft.textures !== undefined ? draft.textures : effectiveSkin?.textures;
  const typography = {
    ...(effectiveSkin?.typography || {}),
    ...(draft.typography || {}),
  };
  const overrides = {
    seeds: draft.seeds,
    tokens: draft.tokens,
    ...(Object.keys(materials).length ? { materials } : {}),
    ...(textures !== undefined ? { textures } : {}),
    ...(Object.keys(typography).length ? { typography } : {}),
    ...(draft.chrome ? { chrome: draft.chrome } : {}),
    ...(draft.dynamic ? { dynamic: draft.dynamic } : {}),
    ...(draft.fonts !== undefined ? { fonts: draft.fonts } : {}),
    ...(draft.customCss !== undefined ? { customCss: draft.customCss } : {}),
    ...(draft.design || {}),
  };
  return {
    overrides,
    liveTokens: liveOverrides,
    accentOverride: state.accent,
    allowDraftCustomCss: draft.customCss !== undefined,
    sidebarCollapsed: state.sidebar === 'collapsed',
  };
}

function ensureProvider() {
  if (!providerBound) {
    providerBound = true;
    themes.setOverrideProvider(buildRenderOverrides);
  }
}

export const appearance = {
  options: APPEARANCE_OPTIONS,
  get: () => ({ ...state }),
  getDraft: () => clone(draft),
  liveTokens: () => ({ ...liveOverrides }),
  isComparing: () => comparing,
  canUndo: () => undoStack.length > 0,
  /** Remember the draft as it is now, before a run of live edits, so Undo can bring it back. */
  checkpoint: () => pushUndo(),
  canRedo: () => redoStack.length > 0,
  snapshot: () => snapshotState(),
  restore(snap) {
    if (!snap || typeof snap !== 'object') return false;
    this.flushPending();
    restoreSnapshot(snap);
    this.apply();
    emit(appListeners, { ...state });
    return true;
  },
  flushPending() {
    const hadApply = pendingApply;
    cancelPendingApply();
    if (hadApply) {
      this.apply();
      emit(appListeners, { ...state });
    }
    flushDraftSave();
  },
  setComparing(on) {
    this.flushPending();
    comparing = Boolean(on);
    this.apply();
    emit(appListeners, { ...state });
  },
  undo() {
    if (!undoStack.length) return false;
    this.flushPending();
    redoStack.push(snapshotState());
    restoreSnapshot(undoStack.pop());
    this.apply();
    emit(appListeners, { ...state });
    return true;
  },
  redo() {
    if (!redoStack.length) return false;
    this.flushPending();
    undoStack.push(snapshotState());
    restoreSnapshot(redoStack.pop());
    this.apply();
    emit(appListeners, { ...state });
    return true;
  },
  compiled() {
    ensureProvider();
    const t = themes.resolvedTheme();
    const scheme = themes.activeScheme();
    return compilePack(t, scheme, {
      lookup: id => (themes.lookupPack ? themes.lookupPack(id) : themes.get(id)),
      ...buildRenderOverrides(),
    });
  },
  applyAccent() {
    this.apply();
  },
  applyLiveTokens() {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(liveOverrides)) {
      if (ALLOWED_TOKENS.includes(k)) root.style.setProperty(k, v);
    }
  },
  setLiveToken(key, value) {
    if (!ALLOWED_TOKENS.includes(key)) return false;
    const v = String(value || '').trim();
    if (!isSafeCssValue(v)) return false;
    pushUndo();
    liveOverrides[key] = v;
    this.apply();
    emit(appListeners, { ...state });
    return true;
  },
  clearLiveTokens() {
    this.flushPending();
    pushUndo();
    liveOverrides = {};
    draft.tokens = {};
    draft.seeds = {};
    store.set(DRAFT_KEY, draft);
    this.apply();
    emit(appListeners, { ...state });
  },
  updateDraft(section, value, { persist = true, recordUndo = true, live = false } = {}) {
    if (recordUndo) pushUndo();
    if (
      (section === 'materials' || section === 'textures' || section === 'typography') &&
      draft.skinOverride &&
      SKIN_MATERIAL_PRESETS[draft.skinOverride]
    ) {
      const basePreset = SKIN_MATERIAL_PRESETS[draft.skinOverride];
      if (!draft.materials) draft.materials = clone(basePreset.materials);
      if (draft.textures === undefined) draft.textures = clone(basePreset.textures);
      if (!draft.typography) draft.typography = clone(basePreset.typography);
      draft.skinOverride = null;
    }
    if (section === 'reset') {
      draft = emptyDraft();
      liveOverrides = {};
    } else if (section === 'seed') {
      const { scheme, seed } = value;
      draft.mixins = { ...(draft.mixins || {}), palette: '' };
      draft.seeds = { ...(draft.seeds || {}), [scheme]: { ...(draft.seeds?.[scheme] || {}), ...seed } };
    } else if (section === 'schemeToken') {
      const { scheme, key, val } = value;
      if (!ALLOWED_TOKENS.includes(key)) return false;
      draft.mixins = { ...(draft.mixins || {}), palette: '' };
      draft.tokens = { ...(draft.tokens || {}) };
      const nextMap = { ...(draft.tokens[scheme] || {}) };
      if (val == null || val === '') delete nextMap[key];
      else nextMap[key] = String(val).trim();
      draft.tokens[scheme] = nextMap;
    } else if (section === 'design') {
      draft.design = value && Object.keys(value).length ? clone(value) : null;
    } else if (section === 'materials') {
      draft.mixins = { ...(draft.mixins || {}), materials: '' };
      draft.materials = { ...(draft.materials || {}), ...value };
    } else if (section === 'textures') {
      draft.mixins = { ...(draft.mixins || {}), materials: '' };
      draft.textures = clone(value);
    } else if (section === 'typography') {
      draft.mixins = { ...(draft.mixins || {}), typography: '' };
      draft.typography = { ...(draft.typography || {}), ...value };
    } else if (section === 'chrome') {
      draft.mixins = { ...(draft.mixins || {}), chrome: '' };
      draft.chrome = { ...(draft.chrome || {}), ...value };
      if (value.density && APPEARANCE_OPTIONS.density.includes(value.density)) {
        state.density = value.density;
        if (persist) store.set(APP_KEY, state);
      }
    } else if (section === 'dynamic') {
      draft.mixins = { ...(draft.mixins || {}), chrome: '' };
      draft.dynamic = { ...(draft.dynamic || {}), ...value };
    } else if (section === 'fonts') {
      draft.fonts = clone(value);
    } else if (section === 'customCss') {
      draft.customCss = String(value || '');
    }
    if (live) {
      if (persist) scheduleDraftSave(300);
      pendingApply = true;
      if (typeof requestAnimationFrame === 'function') {
        if (!rafId) {
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            if (!pendingApply) return;
            pendingApply = false;
            this.apply();
            emit(appListeners, { ...state });
          });
        }
      } else {
        pendingApply = false;
        this.apply();
        emit(appListeners, { ...state });
      }
      return true;
    }
    cancelPendingApply();
    if (persist) {
      pendingSave = false;
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      store.set(DRAFT_KEY, draft);
    }
    this.apply();
    emit(appListeners, { ...state });
    return true;
  },
  clearDraft(persist = true) {
    cancelPendingApply();
    pendingSave = false;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    draft = emptyDraft();
    liveOverrides = {};
    if (persist) store.set(DRAFT_KEY, draft);
  },
  pruneDeletedPack(id) {
    if (!id || !draft.mixins) return false;
    const scheme = themes.activeScheme();
    let changed = false;
    for (const kind of ['palette', 'materials', 'typography', 'chrome']) {
      if (draft.mixins[kind] !== id) continue;
      changed = true;
      draft.mixins = { ...draft.mixins, [kind]: '' };
      if (kind === 'palette') {
        if (draft.seeds) delete draft.seeds[scheme];
        if (draft.tokens) delete draft.tokens[scheme];
      } else if (kind === 'materials') {
        draft.skinOverride = null;
        draft.materials = null;
        draft.textures = undefined;
      } else if (kind === 'typography') {
        draft.typography = null;
      } else if (kind === 'chrome') {
        draft.chrome = null;
        draft.dynamic = null;
      }
    }
    if (!changed) return false;
    store.set(DRAFT_KEY, draft);
    this.apply();
    emit(appListeners, { ...state });
    return true;
  },
  deleteCustomPack(id, opts) {
    return this.deletePack(id, opts);
  },
  // Delete a theme pack for good (no undo). To get it back, re-import its pack JSON.
  deletePack(id, { onDone } = {}) {
    const pack = themes.get(id);
    if (!pack) return false;
    const blocked = themes.deleteBlockedReason(id);
    if (blocked) {
      toast(blocked, 'error');
      return false;
    }
    const wasActive = themes.activePref() === id || themes.activeId() === id;
    this.pruneDeletedPack(id);
    if (!themes.removeTheme(id)) return false;
    if (wasActive) this.clearDraft(true);
    onDone?.(id);
    toast(`Deleted ${pack.name || id}`);
    return true;
  },
  // Ask first, then delete. Explains instead when the pack is the last dark or light theme.
  confirmDeletePack(id, { onDone } = {}) {
    const pack = themes.get(id);
    if (!pack) return null;
    const name = pack.name || id;
    const blocked = themes.deleteBlockedReason(id);
    if (blocked) return confirmDialog({ title: `Can't delete ${name}`, message: blocked });
    return confirmDialog({
      title: `Delete ${name}?`,
      message: `${name} will be removed from DevHub for good. To use it again later, import its theme pack JSON.`,
      confirmLabel: 'Delete pack',
      onConfirm: () => this.deletePack(id, { onDone }),
    });
  },
  applyLayerMixin(kind, packId) {
    if (!['palette', 'materials', 'typography', 'chrome'].includes(kind)) return false;
    const scheme = themes.activeScheme();
    if (!packId) {
      pushUndo();
      draft.mixins = { ...(draft.mixins || {}), [kind]: '' };
      if (kind === 'palette') {
        if (draft.seeds) delete draft.seeds[scheme];
        if (draft.tokens) delete draft.tokens[scheme];
      } else if (kind === 'materials') {
        draft.skinOverride = null;
        draft.materials = null;
        draft.textures = undefined;
      } else if (kind === 'typography') {
        draft.typography = null;
      } else if (kind === 'chrome') {
        draft.chrome = null;
        draft.dynamic = null;
      }
      store.set(DRAFT_KEY, draft);
      this.apply();
      emit(appListeners, { ...state });
      return true;
    }
    const src = themes.get(packId);
    if (!src) return false;
    pushUndo();
    const compiledSrc = compilePack(src, scheme, { lookup: id => themes.get(id) });
    const traits = extractPackMaterials(src);
    draft.mixins = { ...(draft.mixins || {}), [kind]: packId };
    if (kind === 'palette') {
      const sc = src.schemes?.[scheme];
      if (sc?.seed && !src.schemes?.[scheme]?.tokens) {
        draft.seeds = { ...(draft.seeds || {}), [scheme]: clone(sc.seed) };
        if (draft.tokens) delete draft.tokens[scheme];
      } else {
        if (draft.seeds) delete draft.seeds[scheme];
        draft.tokens = { ...(draft.tokens || {}), [scheme]: clone(compiledSrc.tokens) };
      }
    } else if (kind === 'materials') {
      draft.skinOverride = null;
      draft.materials = clone(traits.materials);
      draft.textures = clone(traits.textures);
    } else if (kind === 'typography') {
      draft.skinOverride = null;
      draft.typography = clone(traits.typography);
    } else if (kind === 'chrome') {
      draft.chrome = clone(traits.chrome);
      draft.dynamic = clone(traits.dynamic);
    }
    store.set(DRAFT_KEY, draft);
    this.apply();
    emit(appListeners, { ...state });
    return true;
  },
  bakeCurrentPack(opts = {}) {
    const cleanName = String(opts.name || '').trim();
    if (!cleanName) throw new Error('Enter a pack name');
    const base = themes.resolvedTheme() || {};
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'pack';
    const id = themes.get(slug)?.builtin ? `${slug}-custom` : slug;
    const curScheme = themes.activeScheme();
    const otherScheme = curScheme === 'dark' ? 'light' : 'dark';

    const buildSchemeBlock = s => {
      const comp = compilePack(base, s, {
        lookup: tid => themes.get(tid),
        ...buildRenderOverrides(),
      });
      const seed = draft.seeds?.[s] || base.schemes?.[s]?.seed;
      const overrides = { ...(draft.tokens?.[s] || {}), ...(s === curScheme ? liveOverrides : {}) };
      return seed ? { seed, tokens: comp.tokens, overrides } : { tokens: comp.tokens };
    };

    const schemes = { [curScheme]: buildSchemeBlock(curScheme) };
    if (opts.includePair !== false) {
      const mate = base.pairWith ? themes.get(base.pairWith) : null;
      if (draft.seeds?.[otherScheme] || base.schemes?.[otherScheme]) {
        schemes[otherScheme] = buildSchemeBlock(otherScheme);
      } else if (mate) {
        const compMate = compilePack(mate, otherScheme, { lookup: tid => themes.get(tid) });
        const mateSeed = mate.schemes?.[otherScheme]?.seed;
        schemes[otherScheme] = mateSeed ? { seed: mateSeed, tokens: compMate.tokens } : { tokens: compMate.tokens };
      }
    }

    const compNow = this.compiled();
    const pack = {
      schemaVersion: 2,
      id,
      name: cleanName,
      colorScheme: schemes.dark && schemes.light ? 'dual' : curScheme,
      meta: {
        author: 'Custom',
        version: '1.0.0',
        ...(opts.description ? { description: String(opts.description).trim() } : {}),
      },
      schemes,
      materials: compNow.materials || DEFAULT_MATERIALS,
      textures: compNow.textures || [],
      typography: compNow.typography || DEFAULT_TYPOGRAPHY,
      chrome: compNow.chrome || DEFAULT_CHROME,
      dynamic: compNow.dynamic || DEFAULT_DYNAMIC,
      appearance: {
        density: state.density,
        surface: state.surface,
        radius: state.radius,
        fontScale: state.fontScale,
        accent: state.accent,
        skin: state.skin,
        shell: state.shell,
      },
    };
    if (opts.includeLayout) {
      const hl = homeLayout.get();
      const homeSlots = {};
      for (const [sid, sp] of Object.entries(hl.spans || {})) homeSlots[sid] = { span: sp };
      for (const sid of hl.hidden || []) homeSlots[sid] = { ...(homeSlots[sid] || {}), hidden: true };
      pack.workspace = { shell: state.shell, sidebar: state.sidebar, homeSlots };
    }
    if (opts.includeFonts !== false && compNow.fonts && compNow.fonts.length) {
      pack.fonts = compNow.fonts;
    }
    if (opts.includeCustomCss !== false && compNow.customCss) {
      pack.customCss = compNow.customCss;
    }
    // Carry the pack's v3 design blocks (shared and per scheme) plus any Studio design draft.
    const chain = { ...(resolveChain(base) || {}) };
    if (!chain.assets || !Object.keys(chain.assets).length) chain.assets = themes.assetsFor?.(base.id) || {};
    for (const k of [...DESIGN_KEYS, 'assets']) {
      const v = draft.design?.[k] !== undefined && k !== 'assets' ? draft.design[k] : chain[k];
      if (v && (typeof v !== 'object' || Object.keys(v).length)) pack[k] = clone(v);
    }
    if (draft.design?.palette && chain.palette) pack.palette = { ...chain.palette, ...draft.design.palette };
    for (const s of Object.keys(schemes)) {
      const src = base.schemes?.[s] || {};
      for (const k of ['palette', 'accent', ...DESIGN_KEYS.filter(x => x !== 'palette')]) {
        if (src[k] !== undefined) schemes[s][k] = clone(src[k]);
      }
    }
    if (Object.keys(pack).some(k => [...DESIGN_KEYS, 'assets'].includes(k))) pack.schemaVersion = 3;
    const validated = validatePack(pack, { lenient: true });
    if (!validated.ok) throw new Error(validated.error);
    return validated.pack;
  },
  saveLivePack(name, opts = {}) {
    this.flushPending();
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Enter a pack name');
    const pack = this.bakeCurrentPack({ ...opts, name: cleanName });
    const saved = themes.importTheme(pack, true, {
      scheme: themes.activeScheme(),
      trustCustomCss: Boolean(pack.customCss),
    });
    if (pack.fonts && pack.fonts.length) savePackFonts(saved.id, pack.fonts);
    draft = emptyDraft();
    liveOverrides = {};
    store.set(DRAFT_KEY, draft);
    this.apply();
    emit(appListeners, { ...state });
    return saved;
  },
  selectPack(idOrSystem, { persist = true, scheme = '', clearDraft = true, applyWorkspace = false } = {}) {
    if (clearDraft) this.clearDraft(persist);
    const pack = themes.apply(idOrSystem, persist, scheme);
    this.applyPackDefaults(pack);
    if (applyWorkspace && pack?.workspace) {
      const ws = pack.workspace;
      if (ws.shell || ws.sidebar) {
        this.set(
          {
            ...(ws.shell ? { shell: ws.shell } : {}),
            ...(ws.sidebar ? { sidebar: ws.sidebar } : {}),
          },
          persist,
        );
      }
      if (ws.homeSlots && typeof ws.homeSlots === 'object') {
        for (const [sid, cfg] of Object.entries(ws.homeSlots)) {
          if (cfg.span) homeLayout.setSpan(sid, cfg.span);
          if (typeof cfg.hidden === 'boolean') homeLayout.setHidden(sid, cfg.hidden);
        }
      }
    }
    return pack;
  },
  editDraft(section, value, opts) {
    return this.updateDraft(section, value, opts);
  },
  commitDraft(name, opts) {
    return this.saveLivePack(name, opts);
  },
  apply() {
    ensureProvider();
    const compiled = themes.repaint();
    syncAppDataset(compiled);
  },
  hasPackSurface() {
    return Boolean(resolveChain(themes.resolvedTheme())?.materials);
  },
  activeSurface() {
    if (draft.materials || draft.textures !== undefined || draft.typography) return 'custom';
    if (draft.skinOverride) return draft.skinOverride;
    if (this.hasPackSurface()) return 'pack';
    return state.skin;
  },
  usePackSurface() {
    pushUndo();
    draft.skinOverride = null;
    draft.materials = null;
    draft.textures = undefined;
    draft.typography = null;
    draft.mixins = { ...(draft.mixins || {}), materials: '', typography: '' };
    store.set(DRAFT_KEY, draft);
    this.apply();
    emit(appListeners, { ...state });
    return { ...state };
  },
  /**
   * Apply the Workspace Look a pack asks for when it is picked or imported: its `appearance`
   * block, plus `chrome.density` as the density default when `appearance.density` is absent.
   */
  applyPackDefaults(pack) {
    if (!pack || typeof pack !== 'object') return { ...state };
    const patch = { ...(pack.appearance || {}) };
    if (!patch.density && pack.chrome?.density) patch.density = pack.chrome.density;
    return Object.keys(patch).length ? this.set(patch, true) : { ...state };
  },
  set(patch, persist = true) {
    state = sanitizeApp({ ...state, ...(patch || {}) });
    if (persist) store.set(APP_KEY, state);
    this.apply();
    emit(appListeners, { ...state });
    return { ...state };
  },
  setSkin(id) {
    pushUndo();
    draft.materials = null;
    draft.textures = undefined;
    draft.typography = null;
    draft.mixins = { ...(draft.mixins || {}), materials: '', typography: '' };
    draft.skinOverride = SKIN_MATERIAL_PRESETS[id] ? id : null;
    store.set(DRAFT_KEY, draft);
    return this.set({ skin: id }, true);
  },
  setShell(id) {
    return this.set({ shell: id }, true);
  },
  cycleShell() {
    return this.set({ shell: state.shell === 'workbench' ? 'sidebar' : 'workbench' }, true);
  },
  reset(persist = true) {
    cancelPendingApply();
    pendingSave = false;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    prepared = false;
    liveOverrides = {};
    draft = emptyDraft();
    comparing = false;
    undoStack = [];
    redoStack = [];
    if (persist) store.set(DRAFT_KEY, draft);
    return this.set(DEFAULT_APPEARANCE, persist);
  },
  toggleSidebar() {
    return this.set({ sidebar: state.sidebar === 'collapsed' ? 'expanded' : 'collapsed' }, true);
  },
  registerStylePreset(p) {
    if (!p || !p.id || !p.name || !p.patch) return;
    const i = customStylePresets.findIndex(x => x.id === p.id);
    if (i >= 0) customStylePresets[i] = p;
    else customStylePresets.push(p);
  },
  listStylePresets: () => [...builtinStylePresets, ...customStylePresets],
  applyStylePreset(id) {
    const p = this.listStylePresets().find(x => x.id === id);
    return p ? this.set(p.patch, true) : null;
  },
  registerSkin(s) {
    if (!s || !s.id || !s.name) return;
    const i = customSkins.findIndex(x => x.id === s.id);
    if (i >= 0) customSkins[i] = s;
    else customSkins.push(s);
  },
  listSkins: () => [...SKINS, ...customSkins],
  registerShell(s) {
    if (!s || !s.id || !s.name) return;
    const i = customShells.findIndex(x => x.id === s.id);
    if (i >= 0) customShells[i] = s;
    else customShells.push(s);
  },
  listShells: () => [...SHELLS, ...customShells],
  onChange: fn => {
    appListeners.add(fn);
    return () => appListeners.delete(fn);
  },
  prepare() {
    ensureProvider();
    bindUnloadFlush();
    state = sanitizeApp(store.get(APP_KEY, DEFAULT_APPEARANCE));
    draft = sanitizeDraft(store.get(DRAFT_KEY, null));
    prepared = true;
  },
  init() {
    const wasPrepared = prepared;
    this.prepare();
    if (!wasPrepared) {
      this.apply();
    } else {
      syncAppDataset(themes.compiled());
    }
    if (!initialized) {
      initialized = true;
      themes.onChange(() => syncAppDataset(themes.compiled()));
    }
  },
};

const ALLOWED_SPANS = ['auto', 'full', 'wide', 'half', 'mid', 'third', 'narrow'];
const sanitizeLayout = raw => {
  const o = raw && typeof raw === 'object' ? raw : {};
  const spans = {};
  if (o.spans && typeof o.spans === 'object' && !Array.isArray(o.spans)) {
    for (const [k, v] of Object.entries(o.spans)) {
      if (typeof k === 'string' && ALLOWED_SPANS.includes(v) && v !== 'auto') spans[k] = v;
    }
  }
  return {
    order: Array.isArray(o.order) ? o.order.filter(x => typeof x === 'string') : [],
    hidden: Array.isArray(o.hidden) ? o.hidden.filter(x => typeof x === 'string') : [],
    spans,
  };
};

export const homeLayout = {
  get: () => sanitizeLayout(store.get(LAYOUT_KEY, { order: [], hidden: [], spans: {} })),
  set(next) {
    const clean = sanitizeLayout(next);
    store.set(LAYOUT_KEY, clean);
    emit(layoutListeners, clean);
    return clean;
  },
  isHidden: id => homeLayout.get().hidden.includes(id),
  setHidden(id, hide) {
    const cur = this.get();
    return this.set({ ...cur, hidden: hide ? [...new Set(cur.hidden.concat(id))] : cur.hidden.filter(x => x !== id) });
  },
  spanOf(id, fallback = 'auto') {
    const s = this.get().spans[id];
    return s || fallback;
  },
  setSpan(id, span) {
    if (!id || !ALLOWED_SPANS.includes(span)) return this.get();
    const cur = this.get();
    const spans = { ...cur.spans };
    if (span === 'auto') delete spans[id];
    else spans[id] = span;
    return this.set({ ...cur, spans });
  },
  move(id, dir, allIds) {
    const cur = this.get();
    const base = [...new Set([...cur.order.filter(x => allIds.includes(x)), ...allIds])];
    const idx = base.indexOf(id);
    const t = idx + dir;
    if (idx < 0 || t < 0 || t >= base.length) return cur;
    base.splice(t, 0, base.splice(idx, 1)[0]);
    return this.set({ ...cur, order: base });
  },
  sort(mods) {
    const pos = new Map(this.get().order.map((id, i) => [id, i]));
    return mods.slice().sort((a, b) => {
      const pa = pos.has(a.id) ? pos.get(a.id) : 1e4 + (a.order ?? 50);
      const pb = pos.has(b.id) ? pos.get(b.id) : 1e4 + (b.order ?? 50);
      return pa - pb || String(a.id).localeCompare(String(b.id));
    });
  },
  reset: () => homeLayout.set({ order: [], hidden: [], spans: {} }),
  onChange: fn => {
    layoutListeners.add(fn);
    return () => layoutListeners.delete(fn);
  },
};
