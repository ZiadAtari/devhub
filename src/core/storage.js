/* =============================================================================
   STORAGE
   - store:    small per-browser settings (theme, last tool, tool options).
               Kept in localStorage only. Never written to the data file.
               Setup keys (theme, packs, deleted tools/themes, pins, layout) are
               kept per file when DevHub is opened from disk (see FILE_SCOPED).
   - data:     your real data (tasks, and anything a tool saves with
               DevHub.data.set). Kept in localStorage AND, when linked, mirrored
               to a .json file you choose, so it survives cleared browser data.
   - dataFile: the link to that .json file (File System Access API, Chrome/Edge).
               The file handle is remembered in IndexedDB.
   ============================================================================= */
import { toast } from './ui.js';
import { VERSION } from './version.js';
import { mergeDocs } from './merge.js';

/* ---- persistent settings (namespaced localStorage) ---- */
// Browsers give every page opened from disk (file://) one shared localStorage, so without
// a scope every copy of DevHub.html would show the same theme and deleted tools/themes.
// These setup keys are kept per file (by its path); data, sync settings and tool options stay shared.
const FILE_SCOPED = [
  /^theme/,
  /^custom-themes$/,
  /^custom-presets$/,
  /^removed-builtin-/,
  /^pins$/,
  /^hidden-tools$/,
  /^nav-collapsed$/,
  /^appearance$/,
  /^style-draft$/,
  /^home-layout$/,
  /^home-tools-filter$/,
  /^workbench-/,
  /^capability-trust$/,
  /^safe-style-mode$/,
];
export const isFileScopedKey = k => FILE_SCOPED.some(re => re.test(k));

// Short, stable id for this file's path (FNV-1a), or '' when not opened from disk.
export function fileScopeId(loc = typeof location !== 'undefined' ? location : null) {
  if (!loc || loc.protocol !== 'file:') return '';
  let h = 0x811c9dc5;
  for (const ch of decodeURIComponent(loc.pathname || '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const MIGRATED_KEY = 'setup-scoped';

export const store = {
  ns: 'devhub:',
  scope: undefined,
  _listeners: new Set(),
  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  },
  _emit(k) {
    for (const fn of this._listeners) {
      try {
        fn(k);
      } catch (e) {}
    }
  },
  key(k) {
    if (this.scope === undefined) this.initScope();
    return this.scope && isFileScopedKey(k) ? `${this.ns}@${this.scope}:${k}` : this.ns + k;
  },
  // Set up the per-file scope. Setup saved before scoping existed moves to the first file
  // opened afterwards (normally the one already in use), so later files start clean.
  initScope(scope = fileScopeId()) {
    this.scope = scope;
    this._emit('*');
    if (!scope) return;
    try {
      if (localStorage.getItem(this.ns + MIGRATED_KEY)) return;
      for (const full of Object.keys(localStorage)) {
        if (!full.startsWith(this.ns) || full.startsWith(this.ns + '@')) continue;
        const k = full.slice(this.ns.length);
        if (!isFileScopedKey(k)) continue;
        const to = `${this.ns}@${scope}:${k}`;
        if (localStorage.getItem(to) == null) localStorage.setItem(to, localStorage.getItem(full));
        localStorage.removeItem(full);
      }
      localStorage.setItem(this.ns + MIGRATED_KEY, '1');
    } catch (e) {}
  },
  get(k, d) {
    try {
      const v = localStorage.getItem(this.key(k));
      return v == null ? d : JSON.parse(v);
    } catch (e) {
      return d;
    }
  },
  unsaved: new Map(), // key -> the value that could not be written
  set(k, v) {
    try {
      localStorage.setItem(this.key(k), JSON.stringify(v));
      this.failed = false;
      this.unsaved.delete(k);
      this._retry();
      this._emit(k);
      return true;
    } catch (e) {
      this.unsaved.set(k, v);
      // one warning while anything is unsaved, not one per keystroke
      if (!this._warning?.el.isConnected)
        this._warning = toast(
          'Could not write to browser storage' +
            (e && e.name === 'QuotaExceededError' ? ': it is full.' : '.') +
            ' Your latest changes are only in this tab and are lost if you close it.',
          'error',
          { sticky: true, action: { label: 'OK', run() {} } },
        );
      this.failed = true;
      return false;
    }
  },
  _retry() {
    for (const [k, v] of this.unsaved) {
      try {
        localStorage.setItem(this.key(k), JSON.stringify(v));
        this.unsaved.delete(k);
      } catch (e) {}
    }
    if (!this.unsaved.size) {
      this._warning?.close();
      this._warning = null;
    }
  },
  del(k) {
    this.unsaved.delete(k);
    try {
      localStorage.removeItem(this.key(k));
      this._emit(k);
    } catch (e) {}
  },
};

/* ---- tiny IndexedDB key/value (used to remember a linked data file) ---- */
export const idb = {
  _db: null,
  _dbPromise: null,
  _clear() {
    this._db = null;
    this._dbPromise = null;
  },
  open() {
    if (this._dbPromise) return this._dbPromise;
    this._dbPromise = new Promise((res, rej) => {
      let r;
      try {
        r = indexedDB.open('devhub', 1);
      } catch (e) {
        this._dbPromise = null;
        return rej(e);
      }
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
      };
      r.onsuccess = () => {
        const db = r.result;
        this._db = db;
        const drop = () => {
          if (this._db === db) this._clear();
        };
        db.onclose = drop;
        db.onversionchange = () => {
          try {
            db.close();
          } catch (e) {}
          drop();
        };
        res(db);
      };
      r.onerror = () => {
        this._clear();
        rej(r.error);
      };
      r.onblocked = () => {
        this._clear();
        rej(new Error('IndexedDB open blocked'));
      };
    });
    return this._dbPromise;
  },
  reset() {
    try {
      this._db?.close();
    } catch (e) {}
    this._clear();
  },
  async _tx(mode, fn) {
    const run = db =>
      new Promise((res, rej) => {
        const tx = db.transaction('kv', mode);
        const st = tx.objectStore('kv');
        if (mode === 'readonly') {
          const q = fn(st);
          q.onsuccess = () => res(q.result);
          q.onerror = () => rej(q.error);
        } else {
          fn(st);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        }
      });
    try {
      return await run(await this.open());
    } catch (e) {
      if (e && (e.name === 'InvalidStateError' || e.name === 'TransactionInactiveError')) {
        this._clear();
        return await run(await this.open());
      }
      throw e;
    }
  },
  get(k) {
    return this._tx('readonly', st => st.get(k));
  },
  set(k, v) {
    return this._tx('readwrite', st => st.put(v, k));
  },
  del(k) {
    return this._tx('readwrite', st => st.delete(k));
  },
  scopedKey(kind, id) {
    if (store.scope === undefined) store.initScope();
    return `${store.scope ? `@${store.scope}:` : ''}${kind}/${id}`;
  },
  async getScoped(kind, id, legacyKey) {
    const key = this.scopedKey(kind, id);
    const cur = await this.get(key);
    if (cur !== undefined) return cur;
    if (!legacyKey || legacyKey === key) return undefined;
    const legacy = await this.get(legacyKey);
    if (legacy !== undefined) {
      await this.set(key, legacy).catch(() => {});
      await this.del(legacyKey).catch(() => {});
    }
    return legacy;
  },
  setScoped(kind, id, v) {
    return this.set(this.scopedKey(kind, id), v);
  },
  async delScoped(kind, id, legacyKey) {
    const key = this.scopedKey(kind, id);
    await this.del(key);
    if (legacyKey && legacyKey !== key) await this.del(legacyKey);
  },
};

/* ---- data file format ----
   { app: 'devhub', format: 2, appVersion, savedAt, exportedAt, data: { tasks: {...}, <key>: ... } }
   Older task-only files ({ app, version: 1, tasks: [...] }) are read as { data: { tasks: file } }. */
export function parseDataFile(text) {
  if (!text || !text.trim()) return null; // brand-new empty file
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    throw new Error('That file is not valid JSON');
  }
  if (obj && obj.format === 2 && obj.data && typeof obj.data === 'object') {
    return {
      savedAt: +obj.savedAt || 0,
      items: obj.data,
      ...(Array.isArray(obj.packs) ? { packs: obj.packs } : {}),
    };
  }
  if (obj && Array.isArray(obj.tasks)) return { savedAt: +obj.savedAt || 0, items: { tasks: obj } };
  throw new Error('That file is not a DevHub data file');
}

const DATA_KEY = 'data';
const PERSIST_DELAY_MS = 250;
export const data = {
  doc: { savedAt: 0, items: {} },
  synced: '', // the document as this tab last read or wrote it, the base for merging another tab's write
  subs: new Map(),
  load() {
    let d = store.get(DATA_KEY, null);
    // Unreadable saved data would be replaced by the next change. Keep a copy and say so instead.
    let raw = null;
    try {
      raw = localStorage.getItem(store.ns + DATA_KEY);
    } catch (e) {}
    if (raw != null && !(d && d.items && typeof d.items === 'object')) {
      const backup = DATA_KEY + '-unreadable-' + Date.now();
      try {
        localStorage.setItem(store.ns + backup, raw);
      } catch (e) {}
      setTimeout(
        () =>
          toast(
            `Saved data in this browser could not be read, so DevHub started empty. A copy was kept as localStorage "${store.ns + backup}".`,
            'error',
          ),
        500,
      );
      d = null;
    }
    if (!d) {
      // migrate from the single-file prototype, which kept tasks under devhub:tasks
      const legacy = store.get('tasks', null);
      if (legacy && Array.isArray(legacy.tasks)) {
        d = { savedAt: legacy.savedAt || 0, items: { tasks: legacy } };
        store.set(DATA_KEY, d);
      }
    }
    this.doc = d && d.items ? d : { savedAt: 0, items: {} };
    this.synced = JSON.stringify(this.doc);
  },
  get(key, fallback) {
    return Object.prototype.hasOwnProperty.call(this.doc.items, key) ? this.doc.items[key] : fallback;
  },
  set(key, value) {
    this.doc.items[key] = value;
    this.doc.savedAt = Date.now();
    // Typing in a ticket or note calls this on every keystroke. Writing the whole document to
    // localStorage each time (JSON of every ticket, note and custom tool) stalls slow machines,
    // so coalesce the write and flush it when the page is hidden or closed.
    this.persistSoon();
    dataFile.queueWrite();
    this.emit([key], false);
  },
  _persistTimer: 0,
  persistSoon() {
    if (this._persistTimer) return;
    this._persistTimer = setTimeout(() => this.flush(), PERSIST_DELAY_MS);
  },
  /** Write any pending change to localStorage now. */
  flush() {
    if (this._persistTimer) clearTimeout(this._persistTimer);
    this._persistTimer = 0;
    this.synced = JSON.stringify(this.doc);
    store.set(DATA_KEY, this.doc);
  },
  isEmpty() {
    return !Object.keys(this.doc.items).length;
  },
  // Replace everything (merge = keep keys the incoming doc doesn't have). Tools are told it came from outside.
  replace(incoming, merge) {
    const old = Object.keys(this.doc.items);
    this.doc = {
      savedAt: incoming.savedAt || Date.now(),
      items: merge ? Object.assign({}, this.doc.items, incoming.items) : Object.assign({}, incoming.items),
    };
    this.flush();
    this.emit([...new Set(old.concat(Object.keys(this.doc.items)))], true);
  },
  touch() {
    this.doc.savedAt = Date.now();
    this.flush();
    dataFile.queueWrite();
  },
  // fn({ external }) runs after `key` changes. external = true when the change came from the file, an import or another tab.
  on(key, fn) {
    if (!this.subs.has(key)) this.subs.set(key, new Set());
    this.subs.get(key).add(fn);
    return () => this.subs.get(key).delete(fn);
  },
  emit(keys, external) {
    keys.concat('*').forEach(k =>
      (this.subs.get(k) || []).forEach(fn => {
        try {
          fn({ key: k, external });
        } catch (e) {
          console.error(e);
        }
      }),
    );
  },
  serialize(extra = {}) {
    const payload = {
      app: 'devhub',
      format: 2,
      appVersion: VERSION,
      savedAt: this.doc.savedAt,
      exportedAt: new Date().toISOString(),
      data: this.doc.items,
    };
    if (Array.isArray(extra.packs) && extra.packs.length) payload.packs = extra.packs;
    return JSON.stringify(payload, null, 2);
  },
};

/* ---- mirror every change into a .json file (Chrome / Edge) ---- */
const PICK = { types: [{ description: 'DevHub data', accept: { 'application/json': ['.json'] } }] };
export const dataFile = {
  supported: typeof window.showSaveFilePicker === 'function' && typeof window.showOpenFilePicker === 'function',
  handle: null,
  status: 'none',
  name: '',
  timer: null,
  lastError: '',
  listeners: new Set(),
  // status: none | linked | needs-permission | error
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },
  changed() {
    this.listeners.forEach(f => {
      try {
        f();
      } catch (e) {
        console.error(e);
      }
    });
  },
  set(h, status) {
    this.handle = h;
    this.name = h ? h.name : '';
    this.status = status;
    this.changed();
  },

  async init() {
    if (!this.supported || this._inited) return;
    this._inited = true;
    // Pick up edits made elsewhere (another PC via OneDrive, another browser) when you come back to the tab,
    // and flush pending writes when you leave it. Added before anything can return early, so a file linked
    // later in the session (Create / Open existing data file) is kept in sync too.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        if (this.status === 'linked') this.sync(true);
      } else this.flush();
    });
    window.addEventListener('pagehide', () => this.flush());
    try {
      const h = await idb.get('dataFile');
      if (!h) return;
      const p = await h.queryPermission({ mode: 'readwrite' });
      this.set(h, p === 'granted' ? 'linked' : 'needs-permission');
      if (this.status === 'linked') await this.sync(false);
    } catch (e) {
      console.warn(e);
    }
  },
  // Create a new file and start saving to it.
  async link() {
    try {
      const h = await showSaveFilePicker(Object.assign({ suggestedName: 'devhub-data.json' }, PICK));
      await idb.set('dataFile', h);
      this.set(h, 'linked');
      await this.write();
      toast('Saving every change to ' + h.name);
    } catch (e) {
      if (e.name !== 'AbortError') toast('Could not link file: ' + e.message, 'error');
    }
  },
  // Open a file you already have (e.g. after browser data was cleared, or on a second PC).
  async openExisting() {
    try {
      const [h] = await showOpenFilePicker(PICK);
      const incoming = parseDataFile(await (await h.getFile()).text());
      const p = await h.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') throw new Error('Write permission was not granted');
      if (
        incoming &&
        !data.isEmpty() &&
        JSON.stringify(incoming.items) !== JSON.stringify(data.doc.items) &&
        !confirm(
          `Replace the data in this browser with the data in ${h.name}?\n\nTip: use "Export backup" first if you're unsure.`,
        )
      )
        return;
      await idb.set('dataFile', h);
      this.set(h, 'linked');
      if (incoming) {
        data.replace(incoming);
        await this.setBase(incoming);
      } else await this.write();
      toast('Loaded and linked ' + h.name);
    } catch (e) {
      if (e.name !== 'AbortError') toast(e.message, 'error');
    }
  },
  // Browsers ask again for write access after a restart; this needs a click.
  async reconnect() {
    if (!this.handle) return;
    try {
      const p = await this.handle.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') return toast('Permission not granted', 'error');
      this.set(this.handle, 'linked');
      await this.sync(true);
    } catch (e) {
      this.lastError = e.message;
      this.set(this.handle, 'error');
      toast('Could not open ' + this.name + ': ' + e.message, 'error');
    }
  },
  // The copy of the data last read from or written to the file. Both sides are compared with it, so a
  // change made on another PC and a change made here since then are merged instead of one replacing the other.
  async base() {
    try {
      return (await idb.get('dataBase')) || null;
    } catch (e) {
      return null;
    }
  },
  setBase(doc) {
    // a deep copy: tools change their data objects in place
    const copy = JSON.parse(JSON.stringify({ savedAt: doc.savedAt || 0, items: doc.items || {} }));
    return idb.set('dataBase', copy).catch(e => console.warn(e));
  },
  // Bring the file and this browser in step. One side changed: it wins. Both changed: merge them.
  async sync(announce) {
    if (!this.handle) return;
    let incoming;
    try {
      incoming = parseDataFile(await (await this.handle.getFile()).text());
    } catch (e) {
      if (e.name === 'NotFoundError') {
        this.lastError = 'The file was moved or deleted';
        this.set(this.handle, 'error');
        return;
      }
      if (e.name === 'NotAllowedError') {
        this.set(this.handle, 'needs-permission');
        return;
      }
      console.warn(e);
      incoming = null; // unreadable content: our copy overwrites it below
    }
    if (!incoming) return this.put();
    const ours = data.doc;
    if (incoming.savedAt === (ours.savedAt || 0)) return;
    const base = await this.base();
    const fileChanged = !base || incoming.savedAt !== base.savedAt,
      oursChanged = !base || (ours.savedAt || 0) !== base.savedAt;
    if (base && fileChanged && oursChanged) await this.merge(base, incoming, announce);
    else if (incoming.savedAt > (ours.savedAt || 0) || (base && fileChanged)) {
      data.replace(incoming);
      this.setBase(incoming);
      if (announce) toast('Loaded newer data from ' + this.name);
    } else await this.put();
  },
  // Both the file and this browser changed since the base: combine them and save the result to both.
  async merge(base, incoming, announce) {
    const m = mergeDocs(base, data.doc, incoming);
    data.replace({ savedAt: m.savedAt, items: m.items });
    await this.put();
    if (announce || m.notes.length)
      toast(
        `Merged changes from ${this.name} with changes made here` + (m.notes.length ? '. ' + m.notes.join('. ') : ''),
      );
  },
  async unlink() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      await idb.del('dataFile');
      await idb.del('dataBase');
    } catch (e) {}
    this.set(null, 'none');
    toast('File unlinked. Data stays in this browser.');
  },
  queueWrite() {
    if (this.status !== 'linked') return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.write(), 350);
  },
  flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.write();
    }
  },
  // Save to the file, unless it changed underneath us (another PC, via OneDrive): then merge first.
  async write() {
    this.timer = null;
    if (!this.handle) return;
    try {
      const [incoming, base] = await Promise.all([
        this.handle
          .getFile()
          .then(f => f.text())
          .then(parseDataFile)
          .catch(() => null),
        this.base(),
      ]);
      if (incoming && base && incoming.savedAt !== base.savedAt && incoming.savedAt !== (data.doc.savedAt || 0))
        return await this.merge(base, incoming, true);
    } catch (e) {
      console.warn(e);
    }
    await this.put();
  },
  // Write this browser's data to the file as it is.
  async put() {
    if (!this.handle) return;
    try {
      const w = await this.handle.createWritable();
      const text = data.serialize(); // the base must be exactly what the file holds
      await w.write(text);
      await w.close();
      await this.setBase(parseDataFile(text));
      if (this.status !== 'linked') this.set(this.handle, 'linked');
    } catch (e) {
      console.warn(e);
      this.lastError = e.message;
      this.set(this.handle, e.name === 'NotAllowedError' ? 'needs-permission' : 'error');
    }
  },
};

// Keep tabs in sync when DevHub is open twice in the same browser.
window.addEventListener('storage', e => {
  if (e.key !== store.ns + DATA_KEY) return;
  // Another tab wrote. With nothing waiting to be written here, its document wins. Otherwise merge the two, so
  // that neither tab's change is lost.
  const pending = data._persistTimer && { doc: data.doc, base: data.synced };
  if (data._persistTimer) clearTimeout(data._persistTimer);
  data._persistTimer = 0;
  const keys = Object.keys(data.doc.items);
  data.load();
  if (pending) {
    const { savedAt, items } = mergeDocs(JSON.parse(pending.base), pending.doc, data.doc);
    data.doc = { savedAt, items };
    data.flush();
  }
  data.emit([...new Set(keys.concat(Object.keys(data.doc.items)))], true);
});

// Never lose a coalesced write: flush when the tab is hidden, frozen or closed.
const flushData = () => {
  if (data._persistTimer) data.flush();
};
window.addEventListener('pagehide', flushData);
window.addEventListener('beforeunload', flushData);
// Registered after the flush, so a write that fails while leaving is counted too.
window.addEventListener('beforeunload', e => {
  if (!store.unsaved.size) return;
  e.preventDefault();
  e.returnValue = '';
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushData();
});

// Ask the browser not to evict our storage under disk pressure (best effort; ignored where unsupported).
try {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
} catch (e) {}

data.load();
