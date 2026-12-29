/* =============================================================================
   SECRET VAULT: named secrets kept in this browser only, encrypted with
   AES-GCM through Web Crypto. Never in localStorage, DevHub.data, backups,
   Profile exports or sync.

   - Device mode (default): a non-exportable AES key kept in IndexedDB. Zero
     setup. Stops casual copying of the storage, not code running in this
     browser profile.
   - Passphrase mode (opt-in): the key is derived from a passphrase (PBKDF2)
     and held only in memory; the vault locks after an idle time.

   Labels, kinds, hosts and the last 4 characters are stored in clear so the
   UI can list secrets while locked. Values are only ever decrypted here.
   Tools never get values: they go through secret-ops.js.
   ============================================================================= */
import { idb } from './storage.js';
import { parseHostPattern } from './permissions.js';
import { SECRET_KINDS } from './permission-secrets.js';

export const VAULT_VERSION = 1;
export const PBKDF2_ITERATIONS = 600000;
export const DEFAULT_IDLE_MINUTES = 15;
const CHECK_TEXT = 'devhub-vault-check';
const SECRET_ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
const MAX_VALUE_CHARS = 64 * 1024;
const LAST4_KINDS = new Set(['api-key', 'bearer']);

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) throw new Error('Secrets need Web Crypto, which this browser does not offer here');
  return s;
};

// One vault per browser profile, shared by every DevHub file like sync settings (not file-scoped).
const VAULT_KEY = 'vault/main';
const idbBackend = {
  get: () => idb.get(VAULT_KEY),
  set: v => idb.set(VAULT_KEY, v),
};

let backend = idbBackend;
let iterations = PBKDF2_ITERATIONS;
let record = null; // the stored record, cached
let loading = null;
let memKey = null; // passphrase mode: the unlocked key
let idleTimer = null;
let unlockPrompt = null; // UI hook: () => Promise<boolean>
const listeners = new Set();

const emit = () =>
  listeners.forEach(fn => {
    try {
      fn();
    } catch (e) {}
  });

const emptyRecord = () => ({ version: VAULT_VERSION, mode: 'device', idleMinutes: DEFAULT_IDLE_MINUTES, items: {} });

const sameBytes = (a, b) => String(a || '') === String(b || '');

// Read the stored record. Another tab may have changed it since the last time, so it is never cached.
async function load() {
  if (!loading) {
    loading = (async () => {
      let r = null;
      try {
        r = await backend.get();
      } catch (e) {
        if (record) return record;
      }
      const next = r && typeof r === 'object' && r.items ? r : emptyRecord();
      // a passphrase set, changed or removed elsewhere makes the unlocked key useless
      if (record && (record.mode !== next.mode || !sameBytes(record.salt, next.salt))) {
        memKey = null;
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      record = next;
      return record;
    })().finally(() => {
      loading = null;
    });
  }
  return loading;
}

// One change at a time, here and across tabs: change what is stored now, not what this tab read earlier.
let queue = Promise.resolve();
function write(change) {
  const run = async () => {
    const r = await load();
    const out = await change(r);
    await backend.set(r);
    record = r;
    emit();
    return out;
  };
  const locked = () => (globalThis.navigator?.locks ? globalThis.navigator.locks.request('devhub-vault', run) : run());
  const result = queue.then(locked);
  queue = result.catch(() => {});
  return result;
}

async function encryptWith(key, text) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return { iv, ct: new Uint8Array(ct) };
}

async function decryptWith(key, box) {
  const pt = await subtle().decrypt({ name: 'AES-GCM', iv: box.iv }, key, box.ct);
  return dec.decode(pt);
}

async function deriveKey(passphrase, salt) {
  const base = await subtle().importKey('raw', enc.encode(String(passphrase)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const newDeviceKey = () => subtle().generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

function bumpIdle() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (record?.mode !== 'passphrase' || !memKey) return;
  const mins = Math.max(1, Number(record.idleMinutes) || DEFAULT_IDLE_MINUTES);
  idleTimer = setTimeout(() => vault.lock(), mins * 60000);
}

/** The key for the current mode, or null when a passphrase vault is locked. */
async function currentKey({ create = false } = {}) {
  const r = await load();
  if (r.mode === 'passphrase') return memKey;
  if (!r.deviceKey && create) {
    // Under the write lock: two tabs must not each make a key, and nothing saved meanwhile may be lost.
    await write(async now => {
      if (now.mode !== 'passphrase' && !now.deviceKey) now.deviceKey = await newDeviceKey();
    });
    return record.mode === 'passphrase' ? memKey : record.deviceKey;
  }
  return r.deviceKey || null;
}

async function keyOrUnlock(prompt) {
  let key = await currentKey({ create: true });
  if (!key && prompt && unlockPrompt) {
    const ok = await unlockPrompt();
    if (ok) key = await currentKey();
  }
  if (!key) throw new Error('Your secrets are locked. Unlock them in Customize > Secrets.');
  bumpIdle();
  return key;
}

const publicMeta = it => ({
  id: it.id,
  label: it.label,
  kind: it.kind,
  hosts: [...(it.hosts || [])],
  notes: it.notes || '',
  last4: it.last4 || '',
  created: it.created,
  updated: it.updated,
  lastUsed: it.lastUsed || 0,
});

function normalizeHosts(list) {
  const out = [];
  for (const h of Array.isArray(list) ? list : []) {
    const p = parseHostPattern(h);
    if (!p) throw new Error(`"${String(h).slice(0, 80)}" is not an allowed host (use https://host or https://*.host)`);
    if (!out.includes(p.pattern)) out.push(p.pattern);
  }
  return out;
}

export const vault = {
  // ---- setup & state ----
  /** Tests only: swap the IndexedDB backend for { get, set } and lower PBKDF2 rounds. */
  _useBackend(b, { pbkdf2Iterations } = {}) {
    backend = b || idbBackend;
    iterations = pbkdf2Iterations || PBKDF2_ITERATIONS;
    this._reset();
  },
  _reset() {
    record = null;
    loading = null;
    memKey = null;
    clearTimeout(idleTimer);
    idleTimer = null;
  },
  /** The UI registers a prompt that asks for the passphrase and resolves true once unlocked. */
  setUnlockPrompt(fn) {
    unlockPrompt = typeof fn === 'function' ? fn : null;
  },
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  async load() {
    await load();
    return this.state();
  },
  /** Sync snapshot; call load() first. */
  state() {
    const r = record || emptyRecord();
    return {
      mode: r.mode,
      locked: r.mode === 'passphrase' && !memKey,
      idleMinutes: r.idleMinutes || DEFAULT_IDLE_MINUTES,
      count: Object.keys(r.items).length,
    };
  },
  isLocked() {
    return Boolean(record && record.mode === 'passphrase' && !memKey);
  },

  // ---- listing (no values) ----
  async list() {
    const r = await load();
    return Object.values(r.items)
      .map(publicMeta)
      .sort((a, b) => a.label.localeCompare(b.label));
  },
  async get(id) {
    const r = await load();
    return r.items[id] ? publicMeta(r.items[id]) : null;
  },
  async has(id) {
    const r = await load();
    return Boolean(r.items[id]);
  },

  // ---- writing ----
  /**
   * Adds or updates a secret. value is required for a new secret; leave it undefined to keep the
   * stored value while changing the label, hosts or notes.
   */
  async save({ id, label, kind = 'api-key', hosts = [], notes = '', value } = {}) {
    id = String(id || '').trim();
    if (!SECRET_ID_RE.test(id)) {
      throw new Error('Name must be 1-40 lowercase letters, digits or dashes, starting with a letter');
    }
    if (!SECRET_KINDS.includes(kind)) throw new Error(`Unknown secret kind "${kind}"`);
    const current = await load();
    if (!current.items[id] && (value == null || String(value) === '')) throw new Error('Enter the secret value');
    if (value != null && String(value).length > MAX_VALUE_CHARS) throw new Error('That secret is longer than 64 KB');
    const cleanHosts = normalizeHosts(hosts);
    let box = null,
      last4 = '';
    if (value != null && String(value) !== '') {
      const text = String(value);
      box = await encryptWith(await keyOrUnlock(true), text);
      // Only for single tokens: the tail of a link, a PEM block or .env lines says nothing useful.
      last4 = LAST4_KINDS.has(kind) && text.length >= 12 ? text.slice(-4) : '';
    }
    return write(r => {
      const prev = r.items[id];
      const now = Date.now();
      const item = {
        ...(prev || { created: now }),
        id,
        label:
          String(label || id)
            .trim()
            .slice(0, 60) || id,
        kind,
        hosts: cleanHosts,
        notes: String(notes || '').slice(0, 500),
        updated: now,
      };
      if (box) Object.assign(item, { box, last4 });
      if (!item.box) throw new Error('Enter the secret value');
      r.items[id] = item;
      return publicMeta(item);
    });
  },
  async remove(id) {
    if (!(await load()).items[id]) return false;
    return write(r => delete r.items[id]);
  },

  // ---- values: only for DevHub's own code (secret-ops, sync adapters, the Secrets page) ----
  /** Decrypts a secret. opts.prompt: ask to unlock when locked (default true). */
  async reveal(id, { prompt = true } = {}) {
    const r = await load();
    const it = r.items[id];
    if (!it) throw new Error(`No saved secret named "${id}"`);
    const key = await keyOrUnlock(prompt);
    let text;
    try {
      text = await decryptWith(key, it.box);
    } catch (e) {
      throw new Error(`Secret "${id}" could not be decrypted`);
    }
    write(now => {
      if (now.items[id]) now.items[id].lastUsed = Date.now();
    }).catch(() => {});
    return text;
  },

  // ---- passphrase mode ----
  async enablePassphrase(passphrase, { idleMinutes } = {}) {
    if (!passphrase || String(passphrase).trim().length < 8)
      throw new Error('Use a passphrase of at least 8 characters');
    await currentKey({ create: true });
    await write(async r => {
      if (r.mode === 'passphrase') throw new Error('A passphrase is already set');
      const oldKey = r.deviceKey;
      const values = {};
      for (const [id, it] of Object.entries(r.items)) values[id] = await decryptWith(oldKey, it.box);
      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(passphrase, salt);
      for (const [id, it] of Object.entries(r.items)) it.box = await encryptWith(key, values[id]);
      r.mode = 'passphrase';
      r.salt = salt;
      r.check = await encryptWith(key, CHECK_TEXT);
      if (idleMinutes) r.idleMinutes = Math.max(1, Math.min(1440, Number(idleMinutes) || DEFAULT_IDLE_MINUTES));
      delete r.deviceKey;
      memKey = key;
    });
    bumpIdle();
  },
  async unlock(passphrase) {
    const r = await load();
    if (r.mode !== 'passphrase') return true;
    const key = await deriveKey(passphrase, r.salt);
    try {
      if ((await decryptWith(key, r.check)) !== CHECK_TEXT) throw new Error('bad');
    } catch (e) {
      return false;
    }
    memKey = key;
    bumpIdle();
    emit();
    return true;
  },
  lock() {
    if (!memKey) return;
    memKey = null;
    clearTimeout(idleTimer);
    idleTimer = null;
    emit();
  },
  /** Back to device mode. Needs the vault unlocked (or the passphrase). */
  async disablePassphrase(passphrase) {
    if ((await load()).mode !== 'passphrase') return;
    if (!memKey && !(await this.unlock(passphrase))) throw new Error('Wrong passphrase');
    await write(async r => {
      const values = {};
      for (const [id, it] of Object.entries(r.items)) values[id] = await decryptWith(memKey, it.box);
      const key = await newDeviceKey();
      for (const [id, it] of Object.entries(r.items)) it.box = await encryptWith(key, values[id]);
      r.mode = 'device';
      r.deviceKey = key;
      delete r.salt;
      delete r.check;
      memKey = null;
      clearTimeout(idleTimer);
    });
  },
  async setIdleMinutes(mins) {
    await write(r => {
      r.idleMinutes = Math.max(1, Math.min(1440, Number(mins) || DEFAULT_IDLE_MINUTES));
    });
    bumpIdle();
  },
  async changePassphrase(newPassphrase, { idleMinutes } = {}) {
    if (!newPassphrase || String(newPassphrase).trim().length < 8)
      throw new Error('Use a passphrase of at least 8 characters');
    await load();
    await write(async r => {
      if (r.mode !== 'passphrase') throw new Error('No passphrase is set');
      if (!memKey) throw new Error('Unlock the vault first');
      const values = {};
      for (const [id, it] of Object.entries(r.items)) values[id] = await decryptWith(memKey, it.box);
      const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(newPassphrase, salt);
      for (const [id, it] of Object.entries(r.items)) it.box = await encryptWith(key, values[id]);
      r.salt = salt;
      r.check = await encryptWith(key, CHECK_TEXT);
      if (idleMinutes) r.idleMinutes = Math.max(1, Math.min(1440, Number(idleMinutes) || DEFAULT_IDLE_MINUTES));
      memKey = key;
    });
    bumpIdle();
  },
  /** Erases all saved secrets and returns the vault to device mode (recovery for a forgotten passphrase). */
  async reset() {
    clearTimeout(idleTimer);
    idleTimer = null;
    memKey = null;
    await write(r => {
      Object.keys(r).forEach(k => delete r[k]);
      Object.assign(r, emptyRecord());
    });
  },
};
