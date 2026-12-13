/* =============================================================================
   CONNECTION: runtime policy inspection, Offline/Online guard & sync adapters.
   Build-time CSP enforces the outer boundary; runtime Offline mode blocks all
   outbound network APIs in JavaScript until the user switches Online.
   ============================================================================= */
import { BUILD } from './version.js';
import { store, idb, data, parseDataFile } from './storage.js';
import { mergeDocs } from './merge.js';
import { toast } from './ui.js';

const ACTIVE_KEY = 'sync-adapter';
const OFFLINE_KEY = 'network-offline';
const adapters = new Map();
const listeners = new Set();
let pushTimer = null;
let initialized = false;
let guardActive = false;

const hasWin = typeof window !== 'undefined';
const origFetch = hasWin && typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
const origXhrOpen = typeof XMLHttpRequest !== 'undefined' ? XMLHttpRequest.prototype.open : null;
const origSendBeacon =
  typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
    ? navigator.sendBeacon.bind(navigator)
    : null;
const origWebSocket = hasWin && typeof window.WebSocket === 'function' ? window.WebSocket : null;
const origEventSource = hasWin && typeof window.EventSource === 'function' ? window.EventSource : null;

const OFFLINE_ERR = 'DevHub is in Offline mode. Switch to Online to allow network requests.';

function isLocalUrl(raw) {
  const u = typeof raw === 'string' ? raw : raw && (raw.url || raw.href) ? raw.url || raw.href : '';
  const s = String(u).trim().toLowerCase();
  return s.startsWith('blob:') || s.startsWith('data:');
}

function setProp(obj, key, val) {
  if (!obj) return;
  try {
    obj[key] = val;
  } catch (e) {
    try {
      Object.defineProperty(obj, key, { value: val, configurable: true, writable: true });
    } catch (_) {}
  }
}

function applyNetworkGuard(offline) {
  if (offline) {
    if (origFetch) {
      setProp(window, 'fetch', function guardedFetch(input, init) {
        if (isLocalUrl(input)) return origFetch(input, init);
        return Promise.reject(new TypeError(OFFLINE_ERR));
      });
    }
    if (origXhrOpen) {
      XMLHttpRequest.prototype.open = function guardedXhrOpen(method, url, ...rest) {
        if (isLocalUrl(url)) return origXhrOpen.call(this, method, url, ...rest);
        throw new Error(OFFLINE_ERR);
      };
    }
    if (typeof navigator !== 'undefined' && origSendBeacon) {
      setProp(navigator, 'sendBeacon', () => false);
    }
    if (origWebSocket) {
      setProp(window, 'WebSocket', function GuardedWebSocket() {
        throw new Error(OFFLINE_ERR);
      });
    }
    if (origEventSource) {
      setProp(window, 'EventSource', function GuardedEventSource() {
        throw new Error(OFFLINE_ERR);
      });
    }
    guardActive = true;
  } else {
    if (origFetch) setProp(window, 'fetch', origFetch);
    if (origXhrOpen) XMLHttpRequest.prototype.open = origXhrOpen;
    if (typeof navigator !== 'undefined' && origSendBeacon) setProp(navigator, 'sendBeacon', origSendBeacon);
    if (origWebSocket) setProp(window, 'WebSocket', origWebSocket);
    if (origEventSource) setProp(window, 'EventSource', origEventSource);
    guardActive = false;
  }
}

function policy() {
  const c = (BUILD && BUILD.connection) || {};
  return {
    mode: c.mode || 'offline',
    allowedHosts: Array.isArray(c.allowedHosts) ? c.allowedHosts : [],
    adapters: Array.isArray(c.adapters) ? c.adapters : ['file'],
  };
}

function matchHostRule(urlObj, rule) {
  let r;
  try {
    r = new URL(rule.replace('*.', 'wildcard-sub.'));
  } catch (e) {
    return false;
  }
  if (r.protocol !== urlObj.protocol) return false;
  if (r.port && r.port !== urlObj.port) return false;
  if (!r.port && urlObj.port) {
    const def = urlObj.protocol === 'https:' ? '443' : '80';
    if (urlObj.port !== def) return false;
  }
  if (rule.includes('://*.')) {
    const base = r.hostname.replace(/^wildcard-sub\./, '');
    return urlObj.hostname === base || urlObj.hostname.endsWith('.' + base);
  }
  return urlObj.hostname === r.hostname;
}

function emit() {
  listeners.forEach(fn => {
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
  });
}

async function getRemoteBase(adapterId) {
  try {
    return (await idb.get('remoteBase:' + adapterId)) || null;
  } catch (e) {
    return null;
  }
}

async function setRemoteBase(adapterId, doc) {
  try {
    const copy = JSON.parse(JSON.stringify({ savedAt: doc.savedAt || 0, items: doc.items || {} }));
    await idb.set('remoteBase:' + adapterId, copy);
  } catch (e) {}
}

export const connection = {
  policy,
  buildMode() {
    return policy().mode;
  },
  isHardOffline() {
    return policy().mode === 'offline';
  },
  isOffline() {
    return this.isHardOffline() || store.get(OFFLINE_KEY, true) !== false;
  },
  canToggleOnline() {
    return !this.isHardOffline();
  },
  isNetworkGuarded() {
    return guardActive;
  },
  mode() {
    return this.isOffline() ? 'offline' : policy().mode;
  },
  allowedHosts() {
    return policy().allowedHosts.slice();
  },

  setOffline(nextOffline, announce = true) {
    if (!nextOffline && this.isHardOffline()) return false;
    store.set(OFFLINE_KEY, !!nextOffline);
    const nowOffline = this.isOffline();
    applyNetworkGuard(nowOffline);
    if (nowOffline) {
      clearTimeout(pushTimer);
      pushTimer = null;
    }
    emit();
    if (announce) {
      toast(nowOffline ? 'Offline mode on — outbound network calls blocked' : 'Online mode on — cloud sync allowed');
    }
    return true;
  },

  toggleOffline(announce = true) {
    return this.setOffline(!this.isOffline(), announce);
  },

  isHostAllowed(rawUrl) {
    if (this.isOffline()) {
      return {
        ok: false,
        reason: this.isHardOffline()
          ? "This build is locked to strict offline mode (connect-src 'none')."
          : 'Offline mode is on. Switch to Online to sync.',
      };
    }
    const p = policy();
    let u;
    try {
      u = new URL(rawUrl);
    } catch (e) {
      return { ok: false, reason: 'Invalid URL' };
    }
    if (p.mode === 'online') {
      const ok =
        u.protocol === 'https:' ||
        (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'));
      return ok
        ? { ok: true }
        : { ok: false, reason: 'Online CSP only permits https:// or http://localhost / 127.0.0.1.' };
    }
    const ok = p.allowedHosts.some(rule => matchHostRule(u, rule));
    return ok ? { ok: true } : { ok: false, reason: `Host "${u.origin}" is not in this build's allowedHosts list.` };
  },

  registerAdapter(adapter) {
    if (!adapter || !adapter.id) throw new Error('Sync adapter requires an id');
    if (adapter.requiresNetwork && policy().mode === 'offline') {
      console.warn(`DevHub: skipping network adapter "${adapter.id}" in offline mode`);
      return false;
    }
    adapters.set(adapter.id, adapter);
    emit();
    return true;
  },

  listAdapters() {
    return [...adapters.values()];
  },
  getAdapter(id) {
    return adapters.get(id) || null;
  },

  activeAdapterId() {
    const saved = store.get(ACTIVE_KEY, 'file');
    if (adapters.has(saved)) return saved;
    if (adapters.has('file')) return 'file';
    const first = adapters.keys().next();
    return first.done ? null : first.value;
  },

  activeAdapter() {
    const id = this.activeAdapterId();
    return id ? adapters.get(id) || null : null;
  },

  setActiveAdapter(id) {
    if (!adapters.has(id)) return false;
    store.set(ACTIVE_KEY, id);
    emit();
    return true;
  },

  getBadgeInfo() {
    const p = policy();
    if (this.isHardOffline()) {
      return {
        mode: 'offline',
        offline: true,
        hardOffline: true,
        label: 'Offline · locked',
        icon: 'shield',
        cls: 'offline',
        title: 'Locked to offline mode — browser policy blocks all network requests. Click for sync settings.',
      };
    }
    if (this.isOffline()) {
      return {
        mode: 'offline',
        offline: true,
        hardOffline: false,
        label: 'Offline · private',
        icon: 'shield',
        cls: 'offline',
        title: 'Offline mode is ON — outbound network calls are blocked. Click to switch Online.',
      };
    }
    const active = this.activeAdapter();
    const label =
      active && active.kind === 'remote' && active.status() === 'connected'
        ? 'Online · ' + (active.shortName || active.name)
        : 'Online';
    return {
      mode: p.mode,
      offline: false,
      hardOffline: false,
      label,
      icon: p.mode === 'allowlist' ? 'wifi' : 'cloud',
      cls: 'offline conn ' + (p.mode === 'allowlist' ? 'allowlist' : 'online'),
      title: 'Online mode is ON — cloud sync is allowed (tool inputs stay local). Click to switch back to Offline.',
    };
  },

  async syncNow(announce = true) {
    const a = this.activeAdapter();
    if (!a) return false;
    if (typeof a.sync === 'function') {
      await a.sync(announce);
      emit();
      return true;
    }
    if (a.kind === 'remote' && this.isOffline()) {
      if (announce) toast('Offline mode is on — switch to Online to sync');
      return false;
    }
    if (a.kind !== 'remote' || (a.status() !== 'connected' && a.status() !== 'error')) return false;
    try {
      const text = await a.pull();
      const incoming = text ? parseDataFile(text) : null;
      const ours = data.doc;
      if (!incoming) {
        if (!data.isEmpty()) {
          const payload = data.serialize();
          await a.push(payload);
          await setRemoteBase(a.id, parseDataFile(payload));
          if (announce) toast('Synced data to ' + a.name);
        }
        emit();
        return true;
      }
      if (incoming.savedAt === (ours.savedAt || 0)) {
        if (announce) toast(a.name + ' is up to date');
        emit();
        return true;
      }
      const base = await getRemoteBase(a.id);
      const remoteChanged = !base || incoming.savedAt !== base.savedAt;
      const oursChanged = !base || (ours.savedAt || 0) !== base.savedAt;
      if (base && remoteChanged && oursChanged) {
        const m = mergeDocs(base, ours, incoming);
        data.replace({ savedAt: m.savedAt, items: m.items });
        const payload = data.serialize();
        await a.push(payload);
        await setRemoteBase(a.id, parseDataFile(payload));
        if (announce || m.notes.length) {
          toast(
            `Merged changes from ${a.name} with changes made here` + (m.notes.length ? '. ' + m.notes.join('. ') : ''),
          );
        }
      } else if (incoming.savedAt > (ours.savedAt || 0) || (base && remoteChanged)) {
        data.replace(incoming, false);
        await setRemoteBase(a.id, incoming);
        if (announce) toast('Loaded newer data from ' + a.name);
      } else if (!data.isEmpty()) {
        const payload = data.serialize();
        await a.push(payload);
        await setRemoteBase(a.id, parseDataFile(payload));
        if (announce) toast('Synced data to ' + a.name);
      }
      emit();
      return true;
    } catch (e) {
      if (announce) toast(`${a.name} sync failed: ${e.message}`, 'error');
      emit();
      return false;
    }
  },

  async pushNow(silent = false) {
    clearTimeout(pushTimer);
    pushTimer = null;
    const a = this.activeAdapter();
    if (!a || a.kind !== 'remote' || (a.status() !== 'connected' && a.status() !== 'error') || this.isOffline())
      return false;
    try {
      const payload = data.serialize();
      await a.push(payload);
      await setRemoteBase(a.id, parseDataFile(payload));
      emit();
      return true;
    } catch (e) {
      if (!silent) toast(`${a.name} save failed: ${e.message}`, 'error');
      emit();
      return false;
    }
  },

  queueRemotePush() {
    const a = this.activeAdapter();
    if (!a || a.kind !== 'remote' || (a.status() !== 'connected' && a.status() !== 'error') || this.isOffline()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => this.pushNow(true), 800);
  },

  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  notify() {
    emit();
  },

  init() {
    applyNetworkGuard(this.isOffline());
    if (initialized) return;
    initialized = true;
    data.on('*', ({ external }) => {
      if (!external) this.queueRemotePush();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        const a = this.activeAdapter();
        if (a && a.kind === 'remote' && (a.status() === 'connected' || a.status() === 'error') && !this.isOffline())
          this.syncNow(true);
      } else if (pushTimer) {
        this.pushNow(true);
      }
    });
  },
};
