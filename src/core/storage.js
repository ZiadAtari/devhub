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
import { toast, askConfirm } from './ui.js';
import { VERSION } from './version.js';
import { mergeDocs } from './merge.js';
import { reconcile } from './sync.js';
import { MAIN, projectId, inProject, isProjectKey, readProjects, writeProjects } from './project-scope.js';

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
    if (this.scope && isFileScopedKey(k)) return `${this.ns}@${this.scope}:${k}`;
    return this.ns + (isProjectKey(k) ? inProject(k) : k);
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
  keys() {
    return this._tx('readonly', st => st.getAllKeys());
  },
  scopedKey(kind, id) {
    if (store.scope === undefined) store.initScope();
    // What a custom tool saved (results, settings, images) belongs to the project.
    const own = kind === 'tool' ? id.replace(/^[^/]*/, m => inProject(m)) : id;
    return `${store.scope ? `@${store.scope}:` : ''}${kind}/${own}`;
  },
  async getScoped(kind, id, legacyKey) {
    const key = this.scopedKey(kind, id);
    const cur = await this.get(key);
    if (cur !== undefined) return cur;
    // Values saved before keys were scoped belong to the first project.
    if (!legacyKey || legacyKey === key || (kind === 'tool' && projectId() !== MAIN)) return undefined;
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
    if (legacyKey && legacyKey !== key && (kind !== 'tool' || projectId() === MAIN)) await this.del(legacyKey);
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
      ...(obj.project && typeof obj.project.id === 'string' ? { project: obj.project } : {}),
    };
  }
  if (obj && Array.isArray(obj.tasks)) return { savedAt: +obj.savedAt || 0, items: { tasks: obj } };
  throw new Error('That file is not a DevHub data file');
}

const DATA_KEY = 'data';
const PERSIST_DELAY_MS = 250;
// Data that every project shares. It stays in the first project's document, where it has always been.
export const SHARED_DATA = ['custom-tools'];
const isShared = key => projectId() !== MAIN && SHARED_DATA.includes(key);
const mainKey = () => store.ns + DATA_KEY;
const readMain = () => {
  try {
    const d = JSON.parse(localStorage.getItem(mainKey()));
    return d && d.items ? d : null;
  } catch (e) {
    return null;
  }
};
export const data = {
  doc: { savedAt: 0, items: {} },
  synced: '', // the document as this tab last read or wrote it, the base for merging another tab's write
  subs: new Map(),
  load() {
    let d = store.get(DATA_KEY, null);
    // Unreadable saved data would be replaced by the next change. Keep a copy and say so instead.
    let raw = null;
    try {
      raw = localStorage.getItem(store.key(DATA_KEY));
    } catch (e) {}
    // With the data gone (cleared, evicted or unreadable), a remembered sync base would make this empty copy
    // look like a deletion of everything. Forget the bases, so the next sync combines instead.
    this.lost = raw == null;
    if (raw != null && !(d && d.items && typeof d.items === 'object')) {
      const backup = inProject(DATA_KEY) + '-unreadable-' + Date.now();
      this.lost = true;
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
    if (!d && projectId() === MAIN) {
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
    if (isShared(key)) return readMain()?.items[key] ?? fallback;
    return Object.prototype.hasOwnProperty.call(this.doc.items, key) ? this.doc.items[key] : fallback;
  },
  set(key, value) {
    if (this.dead) return;
    if (isShared(key)) {
      const d = readMain() || { savedAt: 0, items: {} };
      d.items[key] = value;
      d.savedAt = Date.now();
      try {
        localStorage.setItem(mainKey(), JSON.stringify(d));
      } catch (e) {
        toast('Could not write to browser storage', 'error');
      }
      this.emit([key], false);
      return;
    }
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
    if (this.dead) return; // the project was deleted: nothing may bring its data back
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
  // extra: packs (backups), shared (include the data all projects share), stamp (mark which project it is).
  serialize(extra = {}) {
    const project = readProjects().find(p => p.id === projectId());
    if (extra.stamp && !project.sid) {
      project.sid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      writeProjects(readProjects().map(p => (p.id === project.id ? project : p)));
    }
    const shared = {};
    if (extra.shared)
      SHARED_DATA.forEach(k => {
        const v = this.get(k);
        if (v !== undefined) shared[k] = v;
      });
    const payload = {
      app: 'devhub',
      format: 2,
      appVersion: VERSION,
      savedAt: this.doc.savedAt,
      exportedAt: new Date().toISOString(),
      // which project this file holds, so two projects are never mixed by mistake
      ...(project.sid ? { project: { id: project.sid, name: project.name } } : {}),
      data: extra.shared ? { ...this.doc.items, ...shared } : this.doc.items,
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
  onSynced: null, // the file brought in changes: the remote copy needs them too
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
        if (this.status === 'linked' || this.status === 'error') this.sync(true);
      } else this.flush();
    });
    window.addEventListener('pagehide', () => this.flush());
    try {
      const h = await idb.get(inProject('dataFile'));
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
      await idb.set(inProject('dataFile'), h);
      await idb.del(inProject('dataBase'));
      this.set(h, 'linked');
      await this.sync(true, true);
      if (this.status === 'linked') toast('Saving every change to ' + h.name);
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
      if (incoming) adoptProject(incoming);
      await idb.set(inProject('dataFile'), h);
      await idb.del(inProject('dataBase'));
      this.set(h, 'linked');
      if (incoming) {
        SHARED_DATA.forEach(k => {
          if (projectId() !== MAIN && incoming.items[k]) data.set(k, incoming.items[k]);
        });
        data.replace(incoming);
        await this.setBase(incoming);
        this.onSynced?.();
      } else await this.sync(false, true);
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
      return (await idb.get(inProject('dataBase'))) || null;
    } catch (e) {
      return null;
    }
  },
  setBase(doc) {
    // a deep copy: tools change their data objects in place
    const copy = JSON.parse(JSON.stringify({ savedAt: doc.savedAt || 0, items: doc.items || {} }));
    return idb.set(inProject('dataBase'), copy).catch(e => console.warn(e));
  },
  // Bring the file and this browser in step (see core/sync.js). A file that cannot be read is left as it is.
  async sync(announce, interactive = false) {
    const h = this.handle;
    if (!h) return;
    try {
      const done = await reconcile({
        data,
        name: h.name,
        ask: interactive ? askConfirm : null,
        read: async () => (await h.getFile()).text(),
        write: async text => {
          const w = await h.createWritable();
          await w.write(text);
          await w.close();
        },
        getBase: () => this.base(),
        setBase: doc => this.setBase(doc),
        parse: parseDataFile,
      });
      if (this.handle !== h) return;
      this.lastError = '';
      if (this.status !== 'linked') this.set(h, 'linked');
      if (done.action === 'pulled' && announce) toast('Loaded newer data from ' + h.name);
      if (done.action === 'merged' && (announce || done.notes.length))
        toast(
          `Merged changes from ${h.name} with changes made here` +
            (done.notes.length ? '. ' + done.notes.join('. ') : ''),
        );
      if (done.action === 'pulled' || done.action === 'merged') this.onSynced?.();
    } catch (e) {
      console.warn(e);
      if (this.handle !== h) return;
      if (e.name === 'NotAllowedError') return this.set(h, 'needs-permission');
      this.lastError = e.name === 'NotFoundError' ? 'The file was moved or deleted' : e.message;
      this.set(h, 'error');
    }
  },
  async unlink() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      await idb.del(inProject('dataFile'));
      await idb.del(inProject('dataBase'));
    } catch (e) {}
    this.set(null, 'none');
    toast('File unlinked. Data stays in this browser.');
  },
  queueWrite() {
    // after an error the next change tries again: the file may have been half written by a sync client
    if (this.status !== 'linked' && this.status !== 'error') return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.write(), 350);
  },
  // Write anything still waiting. The promise resolves when the file has it.
  flush() {
    if (!this.timer) return Promise.resolve();
    clearTimeout(this.timer);
    return this.write();
  },
  // Save to the file. It is read first, so changes made to it elsewhere (another PC, via OneDrive) are kept.
  write() {
    this.timer = null;
    return this.sync(false);
  },
};

// A file or server copy that was opened on purpose decides which project this is.
export function adoptProject(incoming) {
  if (!incoming.project) return;
  const list = readProjects();
  const other = list.find(p => p.id !== projectId() && p.sid === incoming.project.id);
  if (other) throw new Error(`That file belongs to the project "${other.name}". Switch to it to open the file.`);
  writeProjects(list.map(p => (p.id === projectId() ? { ...p, sid: incoming.project.id } : p)));
}

// Keep tabs in sync when DevHub is open twice in the same browser.
window.addEventListener('storage', e => {
  // Another tab changed something all projects share (custom tools live in the first project's document).
  if (projectId() !== MAIN && e.key === mainKey()) return data.emit(SHARED_DATA, true);
  if (e.key !== store.key(DATA_KEY)) return;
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
if (data.lost && typeof indexedDB !== 'undefined')
  data.ready = Promise.all(['dataBase', 'remoteBase:gist', 'remoteBase:rest'].map(k => idb.del(inProject(k)))).catch(
    () => {},
  );
