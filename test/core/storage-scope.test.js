import { describe, it, expect, afterEach } from 'vitest';
import { store, idb, data, parseDataFile, fileScopeId, isFileScopedKey } from '../../src/core/storage.js';

describe('per-file setup scope', () => {
  afterEach(() => {
    store.scope = '';
    localStorage.clear();
  });

  it('gives each file path its own id and leaves web pages unscoped', () => {
    const a = fileScopeId({ protocol: 'file:', pathname: '/C:/Users/me/Downloads/DevHub.html' });
    const b = fileScopeId({ protocol: 'file:', pathname: '/C:/Users/me/Downloads/DevHub%20(1).html' });
    expect(a).toMatch(/^[0-9a-z]+$/);
    expect(a).not.toBe(b);
    expect(fileScopeId({ protocol: 'file:', pathname: '/C:/Users/me/Downloads/DevHub.html' })).toBe(a);
    expect(fileScopeId({ protocol: 'https:', pathname: '/DevHub.html' })).toBe('');
  });

  it('scopes setup keys only', () => {
    for (const k of [
      'theme',
      'theme-last-dark',
      'removed-builtin-tools',
      'removed-builtin-themes',
      'pins',
      'hidden-tools',
      'custom-themes',
    ])
      expect(isFileScopedKey(k)).toBe(true);
    for (const k of ['data', 'sync-gist-cfg', 'network-offline', 'json-indent', 'tasks'])
      expect(isFileScopedKey(k)).toBe(false);
  });

  it('keeps two files apart and moves pre-existing setup to the first file opened', () => {
    localStorage.setItem('devhub:theme', JSON.stringify('nord'));
    localStorage.setItem('devhub:removed-builtin-tools', JSON.stringify(['json']));
    localStorage.setItem('devhub:json-indent', JSON.stringify(4));

    store.initScope('filea');
    expect(store.get('theme')).toBe('nord');
    expect(store.get('removed-builtin-tools')).toEqual(['json']);
    expect(localStorage.getItem('devhub:theme')).toBeNull();
    expect(store.get('json-indent')).toBe(4);

    store.initScope('fileb');
    expect(store.get('theme', 'system')).toBe('system');
    expect(store.get('removed-builtin-tools', [])).toEqual([]);
    expect(store.get('json-indent')).toBe(4);
    store.set('theme', 'light');

    store.initScope('filea');
    expect(store.get('theme')).toBe('nord');
  });

  it('memoizes the IndexedDB open promise across reads and writes and resets on close', async () => {
    const prevIdb = globalThis.indexedDB;
    const kv = new Map();
    let opens = 0;
    let lastDb = null;
    globalThis.indexedDB = {
      open() {
        opens++;
        const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          onclose: null,
          onversionchange: null,
          close() {},
          transaction() {
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore: () => ({
                get(k) {
                  const q = { result: kv.get(k), onsuccess: null, onerror: null };
                  queueMicrotask(() => q.onsuccess?.());
                  return q;
                },
                put(v, k) {
                  kv.set(k, v);
                  queueMicrotask(() => tx.oncomplete?.());
                },
                delete(k) {
                  kv.delete(k);
                  queueMicrotask(() => tx.oncomplete?.());
                },
              }),
            };
            return tx;
          },
        };
        lastDb = db;
        req.result = db;
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
    };
    try {
      idb.reset();
      await idb.set('a', 1);
      await idb.set('b', 2);
      expect(await idb.get('a')).toBe(1);
      expect(await idb.get('b')).toBe(2);
      expect(opens).toBe(1);

      lastDb.onclose();
      expect(await idb.get('a')).toBe(1);
      expect(opens).toBe(2);
    } finally {
      idb.reset();
      if (prevIdb === undefined) delete globalThis.indexedDB;
      else globalThis.indexedDB = prevIdb;
    }
  });

  it('isolates scoped IndexedDB keys across file scopes, migrates legacy keys once, and round-trips backup packs without secrets', async () => {
    const prevIdb = globalThis.indexedDB;
    const kv = new Map();
    globalThis.indexedDB = {
      open() {
        const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
          onclose: null,
          onversionchange: null,
          close() {},
          transaction() {
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore: () => ({
                get(k) {
                  const q = { result: kv.get(k), onsuccess: null, onerror: null };
                  queueMicrotask(() => q.onsuccess?.());
                  return q;
                },
                put(v, k) {
                  kv.set(k, v);
                  queueMicrotask(() => tx.oncomplete?.());
                },
                delete(k) {
                  kv.delete(k);
                  queueMicrotask(() => tx.oncomplete?.());
                },
              }),
            };
            return tx;
          },
        };
        req.result = db;
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
    };
    try {
      idb.reset();
      store.initScope('scopeA');
      kv.set('pack-fonts:demo', [{ role: 'sans', family: 'Demo', dataUri: 'data:font/woff2;base64,AA==' }]);
      expect(idb.scopedKey('pack', 'demo/fonts')).toBe('@scopeA:pack/demo/fonts');

      const migrated = await idb.getScoped('pack', 'demo/fonts', 'pack-fonts:demo');
      expect(migrated).toHaveLength(1);
      expect(kv.has('@scopeA:pack/demo/fonts')).toBe(true);
      expect(kv.has('pack-fonts:demo')).toBe(false);

      // Different file scope is isolated and does not see scopeA's scoped assets
      store.initScope('scopeB');
      expect(idb.scopedKey('pack', 'demo/fonts')).toBe('@scopeB:pack/demo/fonts');
      expect(await idb.getScoped('pack', 'demo/fonts', 'pack-fonts:demo')).toBeUndefined();

      await idb.setScoped('tool', 'fx/keep', { mime: 'image/png' });
      expect(kv.has('@scopeB:tool/fx/keep')).toBe(true);
      await idb.delScoped('tool', 'fx/keep', 'tool-keep:fx');
      expect(kv.has('@scopeB:tool/fx/keep')).toBe(false);

      // Backup serialization carries custom packs without leaking sync secrets
      store.set('sync-gist-cfg', { token: 'ghp_secret_123', gistId: 'abc' });
      data.doc = { savedAt: 1000, items: { tasks: { tasks: [{ id: '1', title: 'Test' }] } } };
      const rawBackup = data.serialize({
        packs: [{ schemaVersion: 2, id: 'custom-1', name: 'Custom 1', colorScheme: 'dark' }],
      });
      expect(rawBackup).not.toContain('ghp_secret_123');
      const parsed = parseDataFile(rawBackup);
      expect(parsed.items.tasks.tasks).toHaveLength(1);
      expect(parsed.packs).toHaveLength(1);
      expect(parsed.packs[0].id).toBe('custom-1');
    } finally {
      idb.reset();
      if (prevIdb === undefined) delete globalThis.indexedDB;
      else globalThis.indexedDB = prevIdb;
    }
  });
});
