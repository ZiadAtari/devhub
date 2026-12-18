import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { themes } from '../../src/core/themes.js';
import { store, idb } from '../../src/core/storage.js';
import Hub from '../../src/core/hub.js';

const loadThemeJson = name => JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes', name + '.json'), 'utf8'));

describe('theme pairing & bulk visibility', () => {
  beforeAll(() => {
    for (const id of ['dark', 'light', 'nord', 'catppuccin-mocha', 'solarized-light']) {
      themes.register(loadThemeJson(id));
    }
    if (!Hub.has('home')) Hub.register({ id: 'home', name: 'Home', icon: 'home', render() {} });
    if (!Hub.has('json')) Hub.register({ id: 'json', name: 'JSON', group: 'Transform', icon: 'braces', render() {} });
    if (!Hub.has('diff')) Hub.register({ id: 'diff', name: 'Diff', group: 'Compare', icon: 'diff', render() {} });
    if (!Hub.has('regex')) Hub.register({ id: 'regex', name: 'Regex', group: 'Debug', icon: 'regex', render() {} });
  });

  beforeEach(() => {
    localStorage.clear();
    themes.invalidateCache();
    document.body.innerHTML = '<nav id="nav"></nav><button id="theme"></button><div id="toasts"></div>';
  });

  afterEach(() => {
    vi.restoreAllMocks();
    idb.reset();
    themes.invalidateCache();
  });

  it('persists last dark and light picks and toggles cleanly between the paired themes', () => {
    themes.apply('catppuccin-mocha', true);
    expect(themes.preferredFor('dark').id).toBe('catppuccin-mocha');
    expect(document.querySelector('#theme').title).toBe('Switch to DevHub Light (light)');

    themes.apply('solarized-light', true);
    expect(themes.preferredFor('light').id).toBe('solarized-light');
    expect(document.querySelector('#theme').title).toBe('Switch to Catppuccin Mocha (dark)');

    const toggledDark = themes.toggleLightDark();
    expect(toggledDark.id).toBe('catppuccin-mocha');
    expect(document.documentElement.dataset.themeId).toBe('catppuccin-mocha');
    expect(document.querySelector('#theme').title).toBe('Switch to Solarized Light (light)');

    const toggledLight = themes.toggleLightDark();
    expect(toggledLight.id).toBe('solarized-light');
    expect(document.documentElement.dataset.themeId).toBe('solarized-light');
  });

  it('updates toggle pair via setPreferred and uses pair in system mode', () => {
    themes.apply('solarized-light', true);
    const picked = themes.setPreferred('dark', 'nord');
    expect(picked.id).toBe('nord');
    expect(themes.pair().dark.id).toBe('nord');
    expect(document.querySelector('#theme').title).toBe('Switch to Nord (dark)');
    expect(document.querySelector('#theme').getAttribute('aria-label')).toBe('Switch to Nord (dark)');

    // Follow system resolves to preferredFor(systemScheme()) instead of hardcoded dark/light
    const prevMatchMedia = window.matchMedia;
    window.matchMedia = q => ({
      matches: q.includes('light') ? false : true,
      addEventListener() {},
    });
    try {
      const sysDark = themes.apply('system', true);
      expect(sysDark.id).toBe('nord');
      window.matchMedia = q => ({
        matches: q.includes('light') ? true : false,
        addEventListener() {},
      });
      const sysLight = themes.apply('system', true);
      expect(sysLight.id).toBe('solarized-light');
    } finally {
      window.matchMedia = prevMatchMedia;
    }
  });

  it('bulk hides, shows, and sets visible-only tools without ever hiding home', () => {
    Hub.setManyHidden(['json', 'diff'], true);
    expect(Hub.isHidden('json')).toBe(true);
    expect(Hub.isHidden('diff')).toBe(true);
    expect(Hub.isHidden('regex')).toBe(false);

    Hub.setManyHidden(['json'], false);
    expect(Hub.isHidden('json')).toBe(false);
    expect(Hub.isHidden('diff')).toBe(true);

    Hub.setVisibleOnly(['regex']);
    expect(Hub.isHidden('home')).toBe(false);
    expect(Hub.isHidden('regex')).toBe(false);
    expect(Hub.isHidden('json')).toBe(true);
    expect(Hub.isHidden('diff')).toBe(true);
  });

  it('caches validated custom packs in memory and invalidates on write, remove, and storage events', () => {
    const customJson = JSON.stringify({
      schemaVersion: 1,
      id: 'cached-pack',
      name: 'Cached Pack',
      colorScheme: 'dark',
      tokens: { '--bg': '#101418', '--text': '#e8eaed', '--accent': '#4cc38a' },
    });
    themes.importTheme(customJson, false);

    const getSpy = vi.spyOn(store, 'get');
    expect(themes.list().some(t => t.id === 'cached-pack')).toBe(true);
    const firstCalls = getSpy.mock.calls.filter(([k]) => k === 'custom-themes').length;
    expect(firstCalls).toBe(1);

    // Subsequent lookups hit the in-memory cache without touching store.get for custom-themes
    expect(themes.get('cached-pack')?.name).toBe('Cached Pack');
    expect(themes.status().theme).toBeTruthy();
    expect(themes.list().some(t => t.id === 'cached-pack')).toBe(true);
    const afterCachedCalls = getSpy.mock.calls.filter(([k]) => k === 'custom-themes').length;
    expect(afterCachedCalls).toBe(1);

    // storage event invalidates cache
    window.dispatchEvent(new StorageEvent('storage', { key: store.key('custom-themes') }));
    expect(themes.get('cached-pack')?.name).toBe('Cached Pack');
    const afterEventCalls = getSpy.mock.calls.filter(([k]) => k === 'custom-themes').length;
    expect(afterEventCalls).toBe(2);

    // store.set('custom-themes', ...) invalidates cache
    store.set('custom-themes', []);
    expect(themes.get('cached-pack')).toBeNull();
  });

  it('coalesces font and asset hydration into a single repaint once both IDB reads resolve', async () => {
    const fontUri = 'data:font/woff2;base64,d09GMgABAAAAAA==';
    const assetUri = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==';
    const kv = new Map([
      ['pack-fonts:hyd-pack', [{ role: 'sans', family: 'HydSans', dataUri: fontUri }]],
      ['pack-assets:hyd-pack', { logo: assetUri }],
    ]);
    const prevIdb = globalThis.indexedDB;
    globalThis.indexedDB = {
      open() {
        const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore() {},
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
      store.set('custom-themes', [
        {
          schemaVersion: 3,
          id: 'hyd-pack',
          name: 'Hydrate Pack',
          colorScheme: 'dark',
          tokens: { '--bg': '#101418', '--text': '#e8eaed', '--accent': '#6b8cff' },
          brand: { logo: 'asset:logo' },
        },
      ]);
      store.set('theme', 'hyd-pack');
      themes.invalidateCache();

      let fontTagSets = 0;
      const headObs = new MutationObserver(ms => {
        for (const m of ms) {
          for (const n of m.addedNodes || []) if (n.id === 'dh-pack-fonts') fontTagSets++;
          if (m.target?.id === 'dh-pack-fonts') fontTagSets++;
        }
      });
      headObs.observe(document.head, { childList: true, subtree: true });

      themes.init('dark');
      await new Promise(r => setTimeout(r, 20));
      headObs.disconnect();

      expect(fontTagSets).toBe(1);
      expect(document.getElementById('dh-pack-fonts')?.textContent).toContain('HydSans');
      expect(themes.assetsFor('hyd-pack').logo).toBe(assetUri);
      themes.removeCustom('hyd-pack');
    } finally {
      idb.reset();
      if (prevIdb === undefined) delete globalThis.indexedDB;
      else globalThis.indexedDB = prevIdb;
    }
  });
});
