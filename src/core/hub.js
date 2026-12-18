/* =============================================================================
   HUB: tool registry, router, sidebar, themes, connection policy, command
   palette, profiles, and keyboard. Platform API v1.
   ============================================================================= */
import * as util from './util.js';
import { icon, ICONS, registerIcon, registerIcons } from './icons.js';
import { toast, copy, download, pickFile, modal, modalStack, confirmDialog, visibleFocusables } from './ui.js';
import { store, idb, data, dataFile } from './storage.js';
import { VERSION, API_VERSION, BUILD } from './version.js';
import { detect, registerDetector, unregisterDetectorsByTool } from './detect.js';
import { themes, validateTheme } from './themes.js';
import { setSafeStyleMode } from './pack-engine.js';
import { assetUrl } from './pack-v3.js';
import { registerPaintHook } from './painter.js';
import { isLowGraphics, setGraphicsMode } from './graphics.js';
import { connection } from './connection.js';
import { isOfflineOnly, normalizePermissions } from './permissions.js';
import { appearance, homeLayout } from './appearance.js';
import { workbench } from './workbench.js';
import { initDockFit } from './dock-fit.js';

const { $, $$, esc, isMac, isTyping } = util;

let booted = false;
let visBound = false;
const REMOVED_TOOLS_KEY = 'removed-builtin-tools';
const builtinArchive = new Map();

function readRemovedBuiltinToolIds() {
  const arr = store.get(REMOVED_TOOLS_KEY, []);
  return Array.isArray(arr) ? [...new Set(arr.filter(id => typeof id === 'string' && id && id !== 'home'))] : [];
}

function writeRemovedBuiltinToolIds(ids) {
  store.set(REMOVED_TOOLS_KEY, [...new Set((ids || []).filter(id => typeof id === 'string' && id && id !== 'home'))]);
}

const homeWidgets = [];
function registerHomeWidget(w) {
  if (!w || !w.id || typeof w.render !== 'function') throw new Error('Home widget needs { id, render(el, ctx) }');
  const idx = homeWidgets.findIndex(x => x.id === w.id);
  const entry = { order: 50, ...w };
  if (idx >= 0) homeWidgets[idx] = entry;
  else homeWidgets.push(entry);
  homeWidgets.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
}

/* ---- registry + router ---- */
const Hub = {
  apiVersion: API_VERSION,
  build: BUILD,
  tools: [],
  byId: {},
  keyHandler: null,
  version: VERSION,
  themes,
  connection,
  appearance,
  homeLayout,
  workbench,
  homeWidgets,
  openStyleStudio: null,
  settingsSections: [],
  registerSettingsSection(sec) {
    if (!sec || !sec.id || !sec.label || typeof sec.render !== 'function') {
      throw new Error('Settings section needs { id, label, render(el, ctx) }');
    }
    const idx = this.settingsSections.findIndex(x => x.id === sec.id);
    const entry = { order: 50, icon: 'sliders', ...sec };
    if (idx >= 0) this.settingsSections[idx] = entry;
    else this.settingsSections.push(entry);
    this.settingsSections.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  },
  has(id) {
    return !!this.byId[id];
  },
  registerIcon,
  registerIcons,
  registerDetector,
  registerHomeWidget,
  // A tool object: { id, name, group, icon, desc, keywords, order, kit?, icons?, detect?, palette?, homeWidget?,
  //   permissions? (see permissions.js, e.g. { network: 'never' }), render(el, ctx), onArg? }
  register(t, opts = {}) {
    if (!t || !t.id || typeof t.render !== 'function')
      throw new Error('A tool needs at least an id and a render(el, ctx) function');
    if (t.permissions != null) {
      const perm = normalizePermissions(t.permissions);
      if (!perm.ok) throw new Error(`Tool "${t.id}": ${perm.error}`);
      t = { ...t, permissions: perm.permissions || undefined };
    }
    const isHome = t.id === 'home';
    const isBuiltin = isHome ? true : t.builtin !== undefined ? Boolean(t.builtin) : !t.custom && !booted;
    const isCustom = isHome ? false : Boolean(t.custom || !isBuiltin);
    if (isBuiltin && !isHome) {
      builtinArchive.set(t.id, { ...t, builtin: true, custom: false });
      if (!opts.ignoreRemoved && readRemovedBuiltinToolIds().includes(t.id)) {
        return builtinArchive.get(t.id);
      }
    }
    if (this.byId[t.id]) {
      if (opts.replace && !this.byId[t.id].builtin && !isHome) {
        this.unregister(t.id, { silent: true });
      } else {
        throw new Error('Duplicate tool id ' + t.id);
      }
    }
    if (t.icons) registerIcons(t.icons);
    if (t.icon && !ICONS[t.icon] && !String(t.icon).trimStart().startsWith('<'))
      console.warn(`DevHub: tool "${t.id}" uses unknown icon "${t.icon}"`);
    const entry = { ...t, builtin: isBuiltin, custom: isCustom };
    this.tools.push(entry);
    this.byId[t.id] = entry;
    if (t.detect) {
      const list = Array.isArray(t.detect) ? t.detect : [t.detect];
      list.forEach((d, idx) =>
        registerDetector({
          id: d.id || `${t.id}-${idx}`,
          tool: d.tool || t.id,
          owner: t.id,
          priority: d.priority,
          test: d.test,
        }),
      );
    }
    if (typeof t.palette === 'function') {
      this.paletteSources.push({ toolId: t.id, fn: q => (isHidden(t.id) ? [] : t.palette(q)) });
    }
    if (t.homeWidget) registerHomeWidget({ id: t.id, toolId: t.id, ...t.homeWidget });
    if (Array.isArray(t.homeWidgets)) {
      t.homeWidgets.forEach(w => registerHomeWidget({ toolId: t.id, ...w }));
    }
    if (booted) {
      this.tools.sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.name.localeCompare(b.name));
      refreshNav();
      if (current === 'home' || current === t.id) Hub.reload();
    }
    return entry;
  },
  unregister(id, opts = {}) {
    if (!id || id === 'home' || !this.byId[id] || this.byId[id].builtin) return false;
    return this._teardownTool(id, opts);
  },
  _teardownTool(id, opts = {}) {
    const idx = this.tools.findIndex(x => x.id === id);
    if (idx >= 0) this.tools.splice(idx, 1);
    delete this.byId[id];
    unregisterDetectorsByTool(id);
    for (let i = this.paletteSources.length - 1; i >= 0; i--) {
      const s = this.paletteSources[i];
      if (s && typeof s === 'object' && s.toolId === id) this.paletteSources.splice(i, 1);
    }
    for (let i = homeWidgets.length - 1; i >= 0; i--) {
      const w = homeWidgets[i];
      if (w.toolId === id || w.id === id) homeWidgets.splice(i, 1);
    }
    if (workbench.splitId(this) === id) workbench.closeSplit(current, this);
    workbench.closeTab(id, current, this);
    if (!opts.silent) {
      if (current === id) go('home');
      refreshNav();
      if (current === 'home') Hub.reload();
    }
    return true;
  },
  isBuiltinId(id) {
    return id === 'home' || builtinArchive.has(id);
  },
  removedBuiltinTools() {
    const removed = new Set(readRemovedBuiltinToolIds());
    return [...builtinArchive.values()]
      .filter(t => removed.has(t.id))
      .sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.name.localeCompare(b.name));
  },
  removeBuiltinTool(id, opts = {}) {
    if (!id || id === 'home' || !this.byId[id] || !this.byId[id].builtin) return false;
    writeRemovedBuiltinToolIds([...readRemovedBuiltinToolIds(), id]);
    const pinList = store.get('pins', []);
    if (Array.isArray(pinList) && pinList.includes(id)) {
      store.set(
        'pins',
        pinList.filter(x => x !== id),
      );
    }
    const hidList = store.get('hidden-tools', []);
    if (Array.isArray(hidList) && hidList.includes(id)) {
      store.set(
        'hidden-tools',
        hidList.filter(x => x !== id),
      );
    }
    return this._teardownTool(id, opts);
  },
  // Re-add a deleted built-in tool (used when its tool JSON is imported).
  readdBuiltinTool(id) {
    if (!id || !builtinArchive.has(id)) return false;
    writeRemovedBuiltinToolIds(readRemovedBuiltinToolIds().filter(x => x !== id));
    if (!this.byId[id]) this.register(builtinArchive.get(id), { ignoreRemoved: true });
    return true;
  },
  syncBuiltinTools() {
    const removed = new Set(readRemovedBuiltinToolIds());
    let changed = false;
    for (const id of removed) {
      if (this.byId[id]?.builtin) {
        this._teardownTool(id, { silent: true });
        changed = true;
      }
    }
    for (const [id, spec] of builtinArchive.entries()) {
      if (!removed.has(id) && !this.byId[id]) {
        this.register(spec, { ignoreRemoved: true });
        changed = true;
      }
    }
    if (changed && booted) {
      this.tools.sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.name.localeCompare(b.name));
      refreshNav();
      if (current && !this.byId[current]) openTool('home');
      else if (current === 'home') Hub.reload();
    }
  },
  go,
  send,
  toast,
  copy,
  store,
  idb,
  data,
  dataFile,
  modal,
  download,
  pickFile,
  icon,
  ...util,
  hooks: { navCounts: [] },
};
window.DevHub = Hub; // handy in the browser console

const brandName = () => (BUILD && BUILD.name) || 'DevHub';

registerPaintHook('brand', (design, { safeMode } = {}) => {
  if (typeof document === 'undefined') return;
  const ch = design.chrome || {};
  const logoEl = document.querySelector('.brand .logo');
  let wantLogoText = '';
  if (logoEl) {
    if (!logoEl.dataset.defaultLogo) logoEl.dataset.defaultLogo = logoEl.textContent || '</>';
    wantLogoText = ch.brandLogo ? ch.brandLogo : logoEl.dataset.defaultLogo;
  }
  const brand = design.brand || {};
  const nameEl = document.querySelector('.brand > span');
  if (nameEl) {
    if (nameEl.dataset.defaultName === undefined) nameEl.dataset.defaultName = nameEl.textContent || brandName();
    const wantName = brand.name || nameEl.dataset.defaultName;
    const wantHidden = Boolean(brand.hideName);
    if (nameEl.textContent !== wantName) nameEl.textContent = wantName;
    if (nameEl.hidden !== wantHidden) nameEl.hidden = wantHidden;
  }
  if (logoEl) {
    const assetId = typeof brand.logo === 'string' && brand.logo.startsWith('asset:') ? brand.logo.slice(6) : '';
    const uri = assetId && !safeMode ? design.assets?.[assetId] : '';
    if (uri) {
      const bgVal = assetUrl(uri);
      if (logoEl.textContent !== '') logoEl.textContent = '';
      if (logoEl.style.backgroundImage !== bgVal) logoEl.style.backgroundImage = bgVal;
      if (logoEl.dataset.imageLogo !== 'true') logoEl.dataset.imageLogo = 'true';
    } else {
      if (logoEl.style.backgroundImage) logoEl.style.removeProperty('background-image');
      if ('imageLogo' in logoEl.dataset) delete logoEl.dataset.imageLogo;
      if (brand.logo && !assetId) wantLogoText = brand.logo;
      if (logoEl.textContent !== wantLogoText) logoEl.textContent = wantLogoText;
    }
  }
});

let mobileNavOpener = null;
function setMobileNav(open) {
  if (typeof document === 'undefined') return;
  const on = Boolean(open);
  const wasOpen = document.documentElement.dataset.mobileNav === 'open';
  const mainEl = $('main');
  if (on) {
    if (!wasOpen) mobileNavOpener = document.activeElement;
    document.documentElement.dataset.mobileNav = 'open';
    if (mainEl) mainEl.inert = true;
    const scrim = $('#nav-scrim');
    if (scrim) scrim.hidden = false;
    $$('#mob-nav-btn, #wb-mob-nav').forEach(b => b.setAttribute('aria-expanded', 'true'));
    const sb = $('#sidebar');
    const first = (sb && ($('#mob-nav-close', sb) || $('#jump', sb) || visibleFocusables(sb)[0])) || null;
    if (first && typeof first.focus === 'function') {
      try {
        first.focus({ preventScroll: true });
      } catch (e) {}
    }
  } else {
    delete document.documentElement.dataset.mobileNav;
    if (mainEl) mainEl.inert = false;
    const scrim = $('#nav-scrim');
    if (scrim) scrim.hidden = true;
    $$('#mob-nav-btn, #wb-mob-nav').forEach(b => b.setAttribute('aria-expanded', 'false'));
    const opener = mobileNavOpener;
    mobileNavOpener = null;
    const sb = $('#sidebar');
    if (
      wasOpen &&
      opener &&
      opener !== document.body &&
      document.contains(opener) &&
      (!sb || !sb.contains(opener)) &&
      !modalStack.length
    ) {
      try {
        opener.focus({ preventScroll: true });
      } catch (e) {}
    }
  }
}
Hub.setMobileNav = setMobileNav;
Hub.toggleMobileNav = () => setMobileNav(document.documentElement.dataset.mobileNav !== 'open');

Hub.confirmGoOnline = (onOnline, opts) => {
  if (!connection.canToggleOnline()) {
    if (Hub.openCustomize) Hub.openCustomize('connection');
    return false;
  }
  if (!connection.isOffline()) {
    onOnline?.();
    return true;
  }
  confirmDialog({
    title: opts?.title || 'Switch to Online mode?',
    message:
      opts?.message ||
      'Outbound network requests will be allowed for cloud sync adapters. Sensitive tool inputs stay local and are never sent automatically.',
    confirmLabel: opts?.confirmLabel || 'Go Online',
    onConfirm: () => {
      connection.setOffline(false, opts?.notify !== false);
      onOnline?.();
    },
  });
  return true;
};

Hub.toggleOnlineWithConfirm = onDone => {
  if (!connection.canToggleOnline()) {
    if (Hub.openCustomize) Hub.openCustomize('connection');
    return false;
  }
  if (connection.isOffline()) {
    return Hub.confirmGoOnline(() => onDone?.(true));
  }
  connection.setOffline(true, true);
  onDone?.(false);
  return true;
};

let current = null,
  cleanup = null,
  inbox = null;
// Hand text to another tool: DevHub.send('json', text) opens JSON with that text loaded (ctx.input).
function send(id, text) {
  if (!Hub.byId[id]) {
    toast(`Tool "${id}" is not included in this build`, 'error');
    return false;
  }
  inbox = { id, text: String(text) };
  go(id);
  if (current === id && inbox) openTool(id);
  return true;
}
// Lets the highlight/focus changes of a tool switch jump instead of animating (see `[data-switching]`
// in base.css). Cleared two frames later, once the new tool has painted.
let switchingFrame = 0;
function markSwitching() {
  const root = document.documentElement;
  if (typeof requestAnimationFrame !== 'function') return;
  root.dataset.switching = '';
  const token = ++switchingFrame;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (token === switchingFrame) delete root.dataset.switching;
    }),
  );
}
function openTool(id, arg) {
  markSwitching();
  setMobileNav(false);
  const t = Hub.byId[id] || Hub.byId[String(id).toLowerCase()] || Hub.byId.home;
  if (t.id !== id) {
    try {
      history.replaceState(null, '', '#/' + t.id);
    } catch (e) {}
    if (id && id !== 'home' && !Hub.byId[String(id).toLowerCase()])
      setTimeout(() => toast(`No tool called "${id}"`), 0);
  }
  if (cleanup) {
    try {
      cleanup();
    } catch (e) {
      console.error(e);
    }
    cleanup = null;
  }
  Hub.keyHandler = null;
  const prev = current;
  workbench.ensureNoCollision(t.id, prev, Hub);
  current = t.id;
  document.documentElement.dataset.activeTool = t.id;
  document.documentElement.dataset.activeKit = t.kit || '';
  workbench.openTab(t.id, Hub);
  $('#tb-title').textContent = t.name;
  $('#tb-sub').textContent = t.desc || '';
  const offBadge = $('#tb-offline');
  if (offBadge) offBadge.hidden = !isOfflineOnly(t.permissions);
  const actions = $('#tb-actions');
  actions.innerHTML = '';
  const pin = $('#tb-pin');
  pin.hidden = t.id === 'home';
  pin.classList.toggle('on', isPinned(t.id));
  pin.innerHTML = icon(isPinned(t.id) ? 'star-fill' : 'star', 15);
  setPinState(pin, isPinned(t.id));
  const input = inbox && inbox.id === t.id ? inbox.text : undefined;
  inbox = null;
  // Swap in a fresh #view so listeners a tool added to it don't pile up across visits.
  const old = $('#view'),
    view = old.cloneNode(false);
  old.replaceWith(view);
  view.dataset.tool = t.id;
  try {
    const r = t.render(view, {
      arg,
      input,
      actions,
      net: Hub.toolNet(t),
      onKey: fn => {
        Hub.keyHandler = fn;
      },
    });
    if (typeof r === 'function') cleanup = r;
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="msg err">This tool failed to load: ${esc(e.message)}</div>`;
  }
  const fold = store.get('nav-collapsed', []);
  if (t.group && fold.includes(t.group) && !isPinned(t.id)) {
    store.set(
      'nav-collapsed',
      fold.filter(x => x !== t.group),
    );
    buildNav();
  }
  $$('.nav-item').forEach(n => {
    n.classList.toggle('active', n.dataset.id === t.id);
    if (n.dataset.id === t.id) n.setAttribute('aria-current', 'page');
    else n.removeAttribute('aria-current');
  });
  document.title = (t.id === 'home' ? '' : t.name + ' · ') + brandName();
  store.set('last', t.id);
  if (t.id !== 'home') {
    const prevRec = store.get('recent-tools', []);
    const nextRec = [t.id, ...(Array.isArray(prevRec) ? prevRec.filter(x => x !== t.id) : [])].slice(0, 12);
    store.set('recent-tools', nextRec);
  }
  workbench.renderTabBar(t.id, Hub);
  if (workbench.splitId(Hub)) workbench.mountSplit(t.id, Hub);
}
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  // A malformed escape (#/url/100%) must not throw: keep that part as typed.
  const dec = p => {
    try {
      return decodeURIComponent(p);
    } catch (e) {
      return p;
    }
  };
  return { id: parts[0] || 'home', arg: parts.slice(1).map(dec).join('/') };
}
function onHash() {
  const { id, arg } = parseHash();
  if (id === current && Hub.byId[id] && Hub.byId[id].onArg) {
    Hub.byId[id].onArg(arg);
    return;
  }
  openTool(id, arg);
}
function go(id, arg) {
  const h = '#/' + id + (arg ? '/' + encodeURIComponent(arg) : '');
  if (location.hash === h) onHash();
  else location.hash = h;
}
Hub.current = () => current;
// ctx.net for built-in tools. Builds that let tools use the network replace this (net-ui.js).
Hub.toolNet = () => ({ available: () => false, request: () => Promise.reject(new Error('No network in this build')) });
// Re-render the open tool (used when data changes underneath it, e.g. a newer data file was loaded).
Hub.detect = t => detect(t);
Hub.reload = () => {
  if (current && !modalStack.length) openTool(current, parseHash().arg);
};
Hub.clearArg = () => {
  try {
    history.replaceState(null, '', '#/' + current);
  } catch (e) {}
};

/* ---- hidden tools + runtime profiles ---- */
const hiddenTools = () => {
  const arr = store.get('hidden-tools', []);
  return Array.isArray(arr) ? arr.filter(id => id !== 'home') : [];
};
const isHidden = id => id !== 'home' && hiddenTools().includes(id);
function setHidden(id, hide) {
  if (!id || id === 'home' || !Hub.byId[id]) return;
  const cur = hiddenTools();
  const next = hide ? [...new Set(cur.concat(id))] : cur.filter(x => x !== id);
  store.set('hidden-tools', next);
  refreshNav();
  if (current === 'home') Hub.reload();
}
function setManyHidden(ids, hide) {
  const valid = [...new Set((ids || []).filter(id => id && id !== 'home' && Hub.byId[id]))];
  if (!valid.length) return 0;
  const cur = new Set(hiddenTools());
  let changed = 0;
  for (const id of valid) {
    if (hide && !cur.has(id)) {
      cur.add(id);
      changed++;
    } else if (!hide && cur.has(id)) {
      cur.delete(id);
      changed++;
    }
  }
  store.set('hidden-tools', [...cur]);
  refreshNav();
  if (current === 'home') Hub.reload();
  return changed;
}
function setVisibleOnly(visibleIds) {
  const keep = new Set((visibleIds || []).filter(id => typeof id === 'string' && Hub.byId[id]));
  keep.add('home');
  const nextHidden = Hub.tools.filter(t => t.id !== 'home' && !keep.has(t.id)).map(t => t.id);
  store.set('hidden-tools', nextHidden);
  refreshNav();
  if (current === 'home') Hub.reload();
}
Hub.hiddenTools = hiddenTools;
Hub.isHidden = isHidden;
Hub.setHidden = setHidden;
Hub.setManyHidden = setManyHidden;
Hub.setVisibleOnly = setVisibleOnly;
Hub.visibleTools = () => Hub.tools.filter(t => !isHidden(t.id));

Hub.exportProfile = () =>
  JSON.stringify(
    {
      schemaVersion: 1,
      kind: 'devhub-profile',
      exportedAt: new Date().toISOString(),
      theme: themes.activePref(),
      themePair: { dark: themes.preferredFor('dark').id, light: themes.preferredFor('light').id },
      appearance: appearance.get(),
      homeLayout: homeLayout.get(),
      customThemes: store.get('custom-themes', []),
      customPresets: store.get('custom-presets', []),
      pins: pins(),
      hiddenTools: hiddenTools(),
      removedBuiltinTools: readRemovedBuiltinToolIds(),
      removedBuiltinThemes: themes.removedBuiltinIds(),
      navCollapsed: store.get('nav-collapsed', []),
    },
    null,
    2,
  );

Hub.importProfile = raw => {
  let obj;
  try {
    obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) {
    throw new Error('Profile is not valid JSON');
  }
  if (!obj || obj.schemaVersion !== 1) throw new Error('Unsupported profile schemaVersion (expected 1)');
  if (Array.isArray(obj.customThemes)) {
    const valid = [];
    for (const t of obj.customThemes) {
      const r = validateTheme(t);
      if (r.ok && !themes.get(r.theme.id)?.builtin) valid.push(r.theme);
    }
    store.set('custom-themes', valid);
  }
  if (Array.isArray(obj.customPresets)) {
    const validPresets = obj.customPresets
      .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.tools))
      .map(p => ({ id: p.id, name: p.name, tools: p.tools.filter(id => typeof id === 'string') }));
    store.set('custom-presets', validPresets);
  }
  if (obj.themePair && typeof obj.themePair === 'object') {
    if (typeof obj.themePair.dark === 'string') themes.setPreferred('dark', obj.themePair.dark);
    if (typeof obj.themePair.light === 'string') themes.setPreferred('light', obj.themePair.light);
  }
  if (Array.isArray(obj.pins))
    store.set(
      'pins',
      obj.pins.filter(id => typeof id === 'string'),
    );
  if (Array.isArray(obj.hiddenTools))
    store.set(
      'hidden-tools',
      obj.hiddenTools.filter(id => typeof id === 'string' && id !== 'home'),
    );
  if (Array.isArray(obj.removedBuiltinTools)) writeRemovedBuiltinToolIds(obj.removedBuiltinTools);
  if (Array.isArray(obj.removedBuiltinThemes)) themes.setRemovedBuiltins(obj.removedBuiltinThemes);
  Hub.syncBuiltinTools();
  if (Array.isArray(obj.navCollapsed))
    store.set(
      'nav-collapsed',
      obj.navCollapsed.filter(g => typeof g === 'string'),
    );
  if (typeof obj.theme === 'string') themes.apply(obj.theme, true);
  if (obj.appearance && typeof obj.appearance === 'object') appearance.set(obj.appearance, true);
  if (obj.homeLayout && typeof obj.homeLayout === 'object') homeLayout.set(obj.homeLayout);
  refreshNav();
  if (current === 'home') Hub.reload();
};

Hub.exportBuildConfig = () => {
  const builtinThemes = themes
    .list()
    .filter(t => t.builtin)
    .map(t => t.id);
  const pref = themes.activePref();
  const defaultTheme = pref === 'system' || builtinThemes.includes(pref) ? pref : 'system';
  return JSON.stringify(
    {
      schemaVersion: 1,
      name: brandName(),
      kits: [],
      tools: Hub.visibleTools()
        .filter(t => t.id !== 'home' && !t.custom)
        .map(t => t.id),
      themes: builtinThemes,
      defaultTheme,
      connection: {
        mode: connection.buildMode(),
        adapters: connection.policy().adapters,
        allowedHosts: connection.allowedHosts(),
      },
      output: { filename: 'DevHub.html' },
    },
    null,
    2,
  );
};

/* ---- pinned tools + collapsible sidebar groups ---- */
const pins = () => store.get('pins', []).filter(id => Hub.byId[id] && !isHidden(id));
const isPinned = id => store.get('pins', []).includes(id);
const refreshNav = () => {
  buildNav();
  Hub.hooks.navCounts.forEach(f => {
    try {
      f();
    } catch (e) {
      console.error(e);
    }
  });
};
Hub.refreshNav = refreshNav;
function togglePin(id) {
  id = id || current;
  if (!id || id === 'home' || !Hub.byId[id]) return;
  const p = store.get('pins', []),
    on = p.includes(id);
  store.set('pins', on ? p.filter(x => x !== id) : p.concat(id));
  refreshNav();
  if (id === current) setPinState($('#tb-pin'), !on);
  toast((on ? 'Unpinned ' : 'Pinned ') + Hub.byId[id].name);
}
Hub.togglePin = togglePin;
function setPinState(b, on) {
  b.classList.toggle('on', on);
  b.innerHTML = icon(on ? 'star-fill' : 'star', 15);
  b.title = (on ? 'Unpin from' : 'Pin to the top of') + ' the sidebar (P)';
  b.setAttribute('aria-label', b.title);
  b.setAttribute('aria-pressed', String(on));
}
function buildNav() {
  const groups = [],
    collapsed = store.get('nav-collapsed', []),
    p = pins();
  if (p.length) groups.push({ name: 'Pinned', tools: p.map(id => Hub.byId[id]), pinned: true });
  Hub.visibleTools().forEach(t => {
    if (p.includes(t.id)) return;
    let g = groups.find(x => x.name === t.group && !x.pinned);
    if (!g) groups.push((g = { name: t.group, tools: [] }));
    g.tools.push(t);
  });
  const navEl = $('#nav');
  if (!navEl) return;
  navEl.innerHTML = groups
    .map(g => {
      const closed = g.name && !g.pinned && collapsed.includes(g.name);
      return `<div class="nav-group${closed ? ' closed' : ''}">${g.name ? `<button class="nav-label" ${g.pinned ? 'disabled' : `data-group="${esc(g.name)}" title="Show or hide (Alt+click: all groups)" aria-expanded="${!closed}"`}><span>${esc(g.name)}</span>${g.pinned ? '' : `<i>${g.tools.length}</i>`}</button>` : ''}<div class="nav-items">${g.tools
        .map(
          t =>
            `<a class="nav-item${t.id === current ? ' active' : ''}"${t.id === current ? ' aria-current="page"' : ''} href="#/${t.id}" data-id="${t.id}" title="${esc(t.name)}">${icon(t.icon)}<span>${esc(t.name)}</span><b class="nav-count" data-count="${t.id}" hidden></b></a>`,
        )
        .join('')}</div></div>`;
    })
    .join('');
}
function navGroupNames() {
  return [...$$('#nav [data-group]')].map(b => b.dataset.group);
}
/** Collapse (or expand) every tool group in the sidebar at once. */
function setAllGroups(closed) {
  store.set('nav-collapsed', closed ? navGroupNames() : []);
  refreshNav();
}
Hub.setAllNavGroups = setAllGroups;
function toggleGroup(name, all = false) {
  if (all) {
    // Alt/Shift-click: the clicked group's next state applies to every group.
    return setAllGroups(!store.get('nav-collapsed', []).includes(name));
  }
  const c = store.get('nav-collapsed', []);
  store.set('nav-collapsed', c.includes(name) ? c.filter(x => x !== name) : c.concat(name));
  const hadFocus =
    document.activeElement && document.activeElement.dataset && document.activeElement.dataset.group === name;
  refreshNav();
  if (hadFocus) {
    const b = [...$$('[data-group]')].find(x => x.dataset.group === name);
    if (b) b.focus();
  }
}
Hub.setNavCount = (id, n) => {
  $$(`[data-count="${id}"]`).forEach(el => {
    el.hidden = !n;
    el.textContent = n;
  });
};

/* ---- theme ---- */
function toggleTheme() {
  themes.toggleLightDark();
}
Hub.toggleTheme = toggleTheme;

/* ---- command palette ---- */
Hub.paletteSources = []; // tools can push fn(query) => [{label, hint, icon, run, section}]
const paletteBase = () => [
  ...Hub.tools
    .filter(t => !isHidden(t.id))
    .map(t => ({
      section: 'Tools',
      label: t.name,
      hint: t.group,
      icon: t.icon,
      tool: t.id,
      kw: (t.keywords || '') + ' ' + (t.desc || ''),
      run: () => go(t.id),
    })),
  {
    section: 'Actions',
    label: 'Toggle light / dark theme',
    hint: (() => {
      const cur = themes.resolvedTheme();
      const next = themes.preferredFor(cur.colorScheme === 'dark' ? 'light' : 'dark');
      return next && next.id !== cur.id ? '→ ' + next.name : '';
    })(),
    icon: 'sun',
    kw: 'theme dark light mode',
    run: toggleTheme,
  },
  {
    section: 'Actions',
    label: isLowGraphics() ? 'Turn low graphics off' : 'Turn on low graphics (for slower computers)',
    icon: 'zap',
    kw: 'performance graphics low slow lag stutter animation motion effects',
    run: () => {
      const low = !isLowGraphics();
      setGraphicsMode(low ? 'low' : 'full');
      themes.repaint();
      toast(low ? 'Low graphics on' : 'Full graphics on');
    },
  },
  ...(current && current !== 'home'
    ? [
        {
          section: 'Actions',
          label: (isPinned(current) ? 'Unpin ' : 'Pin ') + Hub.byId[current].name,
          icon: 'star',
          kw: 'pin favorite star sidebar',
          run: () => togglePin(current),
        },
      ]
    : []),
  ...(() => {
    const names = navGroupNames();
    if (names.length < 2) return [];
    const closed = store.get('nav-collapsed', []).filter(n => names.includes(n)).length;
    return [
      closed < names.length && {
        section: 'Actions',
        label: 'Collapse all tool groups',
        icon: 'panel-left',
        kw: 'sidebar groups collapse fold close all nav sections',
        run: () => setAllGroups(true),
      },
      closed > 0 && {
        section: 'Actions',
        label: 'Expand all tool groups',
        icon: 'panel-left',
        kw: 'sidebar groups expand unfold open all nav sections',
        run: () => setAllGroups(false),
      },
    ].filter(Boolean);
  })(),
  {
    section: 'Actions',
    label: appearance.get().sidebar === 'collapsed' ? 'Expand sidebar' : 'Collapse sidebar',
    icon: 'panel-left',
    kw: 'sidebar rail collapse expand nav',
    run: () => appearance.toggleSidebar(),
  },
  {
    section: 'Actions',
    label: workbench.splitId(Hub) ? 'Close split pane' : 'Open split pane',
    icon: 'columns',
    kw: 'split pane side by side workbench dual',
    run: () => {
      if (workbench.splitId(Hub)) workbench.closeSplit(current, Hub);
      else workbench.openSplit(null, current, Hub);
    },
  },
  ...(workbench.splitId(Hub)
    ? [
        {
          section: 'Actions',
          label: 'Swap split panes',
          icon: 'swap',
          kw: 'swap split panes left right',
          run: () => workbench.swapPanes(current, Hub),
        },
      ]
    : []),
  ...appearance.listShells().map(s => ({
    section: 'Layout & Skins',
    label: `Shell: ${s.name}`,
    hint: s.desc,
    icon: 'layout',
    kw: `shell layout ${s.id} ${s.name}`,
    run: () => appearance.setShell(s.id),
  })),
  ...appearance.listSkins().map(s => ({
    section: 'Layout & Skins',
    label: `Skin: ${s.name}`,
    hint: s.desc,
    icon: 'palette',
    kw: `skin theme ${s.id} ${s.name}`,
    run: () => appearance.setSkin(s.id),
  })),
  ...(workbench.tabs(Hub).length >= 2
    ? [
        {
          section: 'Actions',
          label: 'Close all tabs',
          icon: 'x',
          kw: 'close all tabs workbench clear',
          run: () => workbench.closeAllWithUndo(current, Hub),
        },
      ]
    : []),
  {
    section: 'Actions',
    label: 'Keyboard shortcuts',
    icon: 'keyboard',
    kw: 'help keys shortcuts hotkeys',
    run: showKeys,
  },
];

/**
 * One search for every search box (Command Palette and the Home box): tools, actions, layout,
 * tool-registered sources (tickets, snippets...) and, for pasted data, "Looks like ..." suggestions.
 * Hidden tools never show up, neither as a result nor through their search sources or detectors.
 * `typed` is the visible query; `raw` is the full text when a multi-line paste was flattened.
 */
function searchAll(typed, raw = typed) {
  const q = String(typed || '')
      .trim()
      .toLowerCase(),
    words = q.split(/\s+/).filter(Boolean);
  let all = paletteBase();
  Hub.paletteSources.forEach(src => {
    try {
      const res = typeof src === 'function' ? src(q) : src && typeof src.fn === 'function' ? src.fn(q) : [];
      all = all.concat(res || []);
    } catch (e) {
      console.error(e);
    }
  });
  // Rank: a label that starts with the query, then one that contains every word, then keyword-only matches.
  // Sorting by rank keeps sections together, because tools and actions come first in `all`.
  const rank = it => {
    const l = it.label.toLowerCase();
    return l.startsWith(q) ? 0 : words.every(w => l.includes(w)) ? 1 : 2;
  };
  let matches = all.filter(it =>
    !words.length
      ? !it.searchOnly
      : words.every(w => (it.label + ' ' + (it.kw || '') + ' ' + (it.hint || '')).toLowerCase().includes(w)),
  );
  if (words.length)
    matches = matches
      .map((it, i) => [rank(it), i, it])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map(x => x[2]);
  // Pasted something recognisable (a JWT, a stack trace, a curl command...)? Offer the right tool first.
  // The catch-all "some text" suggestions only count for pasted multi-line text, not for a typed search,
  // and a typed query that names a tool or action keeps that match on top.
  const text = String(raw || '').trim();
  let found = [];
  if (text.length > 6)
    found = detect(text)
      .filter(d => Hub.byId[d.tool] && !isHidden(d.tool) && (/\n/.test(text) || !/^(some )?text$/.test(d.what)))
      .map(d => ({
        section: 'Looks like ' + d.what,
        label: d.label,
        icon: Hub.byId[d.tool].icon,
        hint: Hub.byId[d.tool].name,
        tool: d.tool,
        detected: true,
        run: () => send(d.tool, text),
      }));
  const named = matches.length && rank(matches[0]) < 2;
  return named ? matches.concat(found) : found.concat(matches);
}
Hub.search = searchAll;
function openPalette() {
  if ($('.modal.palette')) return;
  const m = modal({ cls: 'palette', label: 'Jump to a tool' });
  const hasTasks = Boolean(Hub.byId.tasks && !isHidden('tasks'));
  const palHint = hasTasks ? 'Jump to a tool, run an action, or find a ticket' : 'Jump to a tool or run an action';
  m.box.innerHTML = `<div class="pal-in">${icon('search', 18)}<input placeholder="${palHint}…" aria-label="${palHint}" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list"></div><div class="pal-list" id="pal-list" role="listbox" aria-label="Results"></div><div class="pal-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> move</span><span><span class="kbd">↵</span> open</span><span><span class="kbd">esc</span> close</span><button type="button" class="pal-keys-btn" id="pal-keys-btn" title="All keyboard shortcuts"><span class="kbd">?</span> shortcuts</button></div>`;
  const inp = $('input', m.box),
    list = $('.pal-list', m.box);
  let items = [],
    sel = 0;
  function render() {
    // <input> drops line breaks, so keep the full pasted text (stack traces, logs) while the box still shows it.
    items = searchAll(inp.value, full && inp.value === flat ? full : inp.value).slice(0, 60);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    if (!items.length) {
      list.innerHTML = `<div class="pal-empty" role="option" aria-disabled="true">No matches</div>`;
      inp.setAttribute('aria-activedescendant', '');
      return;
    }
    let lastSec = null,
      html = '';
    items.forEach((it, i) => {
      if (it.section !== lastSec) {
        html += `<div class="pal-sec" role="presentation">${esc(it.section)}</div>`;
        lastSec = it.section;
      }
      html += `<div class="pal-item ${i === sel ? 'sel' : ''}" id="pal-opt-${i}" role="option" aria-selected="${i === sel}" data-i="${i}">${icon(it.icon || 'arrow')}<span>${esc(it.label)}</span><span class="hint">${esc(it.hint || '')}</span></div>`;
    });
    list.innerHTML = html;
    const s = $('.pal-item.sel', list);
    if (s) s.scrollIntoView({ block: 'nearest' });
    inp.setAttribute('aria-activedescendant', 'pal-opt-' + sel);
  }
  function run(i) {
    const it = items[i];
    if (!it) return;
    m.close();
    setTimeout(it.run, 0);
  }
  let full = '',
    flat = '';
  inp.setFull = t => {
    full = t;
    inp.value = t;
    flat = inp.value;
  };
  inp.addEventListener('paste', e => {
    const t = e.clipboardData && e.clipboardData.getData('text');
    if (t && /\n/.test(t) && !inp.value) {
      e.preventDefault();
      inp.setFull(t);
      sel = 0;
      render();
    }
  });
  inp.addEventListener('input', () => {
    sel = 0;
    render();
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      sel = Math.min(items.length - 1, sel + 1);
      render();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      sel = Math.max(0, sel - 1);
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(sel);
    }
  });
  list.addEventListener('mousemove', e => {
    const it = e.target.closest('.pal-item');
    if (it && +it.dataset.i !== sel) {
      sel = +it.dataset.i;
      $$('.pal-item', list).forEach(x => {
        const on = +x.dataset.i === sel;
        x.classList.toggle('sel', on);
        x.setAttribute('aria-selected', on);
      });
      inp.setAttribute('aria-activedescendant', 'pal-opt-' + sel);
    }
  });
  list.addEventListener('click', e => {
    const it = e.target.closest('.pal-item');
    if (it) run(+it.dataset.i);
  });
  render();
  $('#pal-keys-btn', m.box)?.addEventListener('click', () => {
    m.close();
    showKeys();
  });
  inp.focus();
}
Hub.openPalette = openPalette;
// Open the palette already filled in (used by "paste anywhere").
Hub.openPaletteWith = text => {
  openPalette();
  const i = $('.modal.palette input');
  if (i) {
    i.setFull(text);
    i.dispatchEvent(new Event('input'));
  }
};

/* ---- shortcuts help ---- */
function showKeys() {
  if ($('.modal.keys-dlg')) return;
  const m = modal({ cls: 'keys-dlg data-dlg', label: 'Keyboard shortcuts' }),
    mod = isMac ? '⌘' : 'Ctrl';
  const rows = [
    [mod + ' K', 'Command palette (jump, run action, or paste data)'],
    [mod + ' V', 'Paste anywhere to auto-detect and open the right tool'],
    ['[', 'Collapse or expand sidebar'],
    ['Alt S', 'Toggle split pane'],
    ['Alt W', 'Close active workbench tab'],
    ['G  H', 'Go home'],
    ['P', 'Pin or unpin current tool'],
    ['?', 'Keyboard shortcuts'],
    ['Esc', 'Close dialog'],
    [mod + ' Enter', 'Run or format in tools'],
    ['N', 'New ticket (Tasks) or snippet (Snippets)'],
    [mod + ' Shift Alt R', 'Restore safe style mode'],
  ];
  m.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>Keyboard shortcuts</b><div class="spacer"></div><button class="btn ghost sm icon" data-close title="Close" aria-label="Close">${icon('x')}</button></div>
    <div class="kv" style="grid-template-columns:90px 1fr;gap:10px 14px">${rows.map(([k, v]) => `<div><span class="kbd">${esc(k)}</span></div><div>${esc(v)}</div>`).join('')}</div></div>`;
}
Hub.showKeys = showKeys;

/* ---- global keys ---- */
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.altKey && e.key.toLowerCase() === 'r') {
    e.preventDefault();
    setSafeStyleMode(true);
    appearance.updateDraft('customCss', '', { recordUndo: false });
    appearance.apply();
    toast('Safe style mode restored');
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openPalette();
    return;
  }
  if (e.key === 'Escape' && modalStack.length) {
    e.preventDefault();
    modalStack[modalStack.length - 1].close();
    return;
  }
  if (document.documentElement.dataset.mobileNav === 'open' && !modalStack.length) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setMobileNav(false);
      return;
    }
    if (e.key === 'Tab') {
      const sb = $('#sidebar');
      const list = sb ? visibleFocusables(sb) : [];
      if (list.length) {
        const first = list[0];
        const last = list[list.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || active === sb || (sb && !sb.contains(active))) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || (sb && !sb.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }
  }
  if (modalStack.length || isTyping(e.target)) return;
  if (e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (workbench.splitId(Hub)) workbench.closeSplit(current, Hub);
      else workbench.openSplit(null, current, Hub);
      return;
    }
    if (e.key.toLowerCase() === 'w' && current && current !== 'home') {
      e.preventDefault();
      const next = workbench.closeTab(current, current, Hub);
      go(next);
      return;
    }
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (workbench.activePane() === 'split' && workbench.splitId(Hub)) {
    workbench.dispatchKey(e);
    if (e.defaultPrevented) return;
  } else if (Hub.keyHandler) {
    Hub.keyHandler(e);
    if (e.defaultPrevented) return;
  }
  if (e.key === '[') {
    e.preventDefault();
    appearance.toggleSidebar();
  } else if (e.key === '?') {
    e.preventDefault();
    showKeys();
  } else if (e.key === 'p' || e.key === 'P') {
    if (current !== 'home') {
      e.preventDefault();
      togglePin();
    }
  } else if (e.key === 'g') {
    gPressed = Date.now();
  } else if (e.key === 'h' && Date.now() - gPressed < 900) {
    e.preventDefault();
    go('home');
  }
});
let gPressed = 0;
// Paste outside any text box: detect what it is and offer the matching tools.
document.addEventListener('paste', e => {
  if (modalStack.length || isTyping(e.target) || isTyping(document.activeElement)) return;
  const t = (e.clipboardData && e.clipboardData.getData('text')) || '';
  if (!t.trim()) return;
  e.preventDefault();
  Hub.openPaletteWith(t);
});

function paintConnectionBadge() {
  const b = $('#conn-badge');
  if (!b) return;
  const info = connection.getBadgeInfo();
  b.className = info.cls;
  b.title = info.title;
  b.setAttribute('aria-pressed', String(!info.offline));
  b.setAttribute('aria-label', info.label + ' — ' + info.title);
  b.innerHTML = `${icon(info.icon, 14)}<span>${esc(info.label)}</span>`;
}

/* ---- boot (runs after all tool modules have registered) ---- */
Hub.boot = function () {
  Hub.syncBuiltinTools();
  // Sidebar and palette order: by `order`, then by name. Groups appear in the order of their first tool.
  Hub.tools.sort((a, b) => (a.order ?? 1000) - (b.order ?? 1000) || a.name.localeCompare(b.name));
  const brand = $('.brand span');
  if (brand) brand.textContent = brandName();
  appearance.prepare();
  themes.init((BUILD && BUILD.defaultTheme) || 'system');
  appearance.init();
  if (!visBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    visBound = true;
    const syncVisibility = () => {
      if (document.hidden) document.documentElement.dataset.pageHidden = 'true';
      else delete document.documentElement.dataset.pageHidden;
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
  }
  const syncSidebarBtn = app => {
    const curApp = app || appearance.get();
    const sbBtn = $('#sidebar-toggle');
    if (sbBtn) {
      const isCol = curApp.sidebar === 'collapsed';
      sbBtn.setAttribute('aria-pressed', String(isCol));
      sbBtn.title = isCol ? 'Expand sidebar ([)' : 'Collapse sidebar ([)';
      sbBtn.setAttribute('aria-label', sbBtn.title);
    }
    if (current) workbench.renderTabBar(current, Hub);
  };
  syncSidebarBtn();
  appearance.onChange(syncSidebarBtn);
  const sbBtn = $('#sidebar-toggle');
  if (sbBtn) sbBtn.addEventListener('click', () => appearance.toggleSidebar());
  $('#mob-nav-btn')?.addEventListener('click', () => Hub.toggleMobileNav());
  $('#mob-nav-close')?.addEventListener('click', () => setMobileNav(false));
  $('#nav-scrim')?.addEventListener('click', () => setMobileNav(false));
  workbench.initResizer();
  $('#tb-split-btn')?.addEventListener('click', () => {
    if (workbench.splitId(Hub)) workbench.closeSplit(current, Hub);
    else workbench.openSplit(null, current, Hub);
  });
  $('#tb-shell-btn')?.addEventListener('click', () => appearance.cycleShell());
  connection.init();
  paintConnectionBadge();
  connection.onChange(paintConnectionBadge);
  initDockFit();
  const badge = $('#conn-badge');
  if (badge) {
    badge.addEventListener('click', () => Hub.toggleOnlineWithConfirm());
  }
  $('#jump-kbd').textContent = isMac ? '⌘K' : 'Ctrl K';
  $('#jump').addEventListener('click', openPalette);
  $('#keys-btn')?.addEventListener('click', showKeys);
  $('#theme').addEventListener('click', toggleTheme);
  $('#tb-pin').addEventListener('click', () => togglePin());
  $('#nav').addEventListener('click', e => {
    const b = e.target.closest('[data-group]');
    if (b) toggleGroup(b.dataset.group, e.altKey || e.shiftKey);
  });
  buildNav();
  Hub.hooks.navCounts.forEach(f => {
    try {
      f();
    } catch (e) {
      console.error(e);
    }
  });
  window.addEventListener('hashchange', onHash);
  if (!location.hash) {
    try {
      history.replaceState(null, '', '#/' + store.get('last', 'home'));
    } catch (e) {}
  }
  booted = true;
  onHash();
};

export default Hub;
