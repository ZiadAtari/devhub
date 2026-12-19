import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { vault } from '../../src/core/vault.js';
import { store } from '../../src/core/storage.js';
import { credentialSlot } from '../../src/connections/credential.js';

const mem = () => {
  let v;
  return { get: async () => v, set: async x => void (v = x) };
};
const slot = () =>
  credentialSlot({
    cfgKey: 'sync-gist-cfg',
    legacyField: 'token',
    secretId: 'devhub-gist-token',
    label: 'Gist',
    kind: 'bearer',
  });

beforeEach(() => {
  localStorage.clear();
  vault._useBackend(mem(), { pbkdf2Iterations: 1000 });
});
afterEach(() => vault._useBackend(null));

describe('sync credentials in the vault', () => {
  it('moves a token from the old plain config into the vault', async () => {
    store.set('sync-gist-cfg', { token: 'ghp_old', gistId: 'abc' });
    const s = slot();
    expect(await s.migrate({ hostUrl: 'https://api.github.com' })).toBe(true);
    expect(store.get('sync-gist-cfg')).toEqual({ gistId: 'abc', secretRef: 'devhub-gist-token' });
    expect(JSON.stringify(localStorage)).not.toContain('ghp_old');
    expect(await s.value()).toBe('ghp_old');
    expect((await vault.get('devhub-gist-token')).hosts).toEqual(['https://api.github.com']);
  });

  it('leaves the old token alone while a passphrase vault is locked', async () => {
    await vault.save({ id: 'x', value: 'y' });
    await vault.enablePassphrase('correct horse');
    vault.lock();
    store.set('sync-gist-cfg', { token: 'ghp_old' });
    expect(await slot().migrate()).toBe(false);
    expect(store.get('sync-gist-cfg').token).toBe('ghp_old');
  });

  it('saves, re-binds and clears', async () => {
    const s = slot();
    expect(s.has()).toBe(false);
    await s.save('Basic abc', { hostUrl: 'https://dav.example.com/a/devhub.json' });
    expect(s.has()).toBe(true);
    expect((await vault.get('devhub-gist-token')).hosts).toEqual(['https://dav.example.com']);
    await s.rebind('http://192.168.1.5/dav'); // plain http to a LAN host cannot be bound: no host binding
    expect((await vault.get('devhub-gist-token')).hosts).toEqual([]);
    expect(await s.value()).toBe('Basic abc');
    await s.clear();
    expect(await s.value()).toBe('');
  });

  it('routes Offline -> Online sync saves through Hub.confirmGoOnline', async () => {
    const { default: Hub } = await import('../../src/core/hub.js');
    const { connection } = await import('../../src/core/connection.js');
    const { githubGistAdapter } = await import('../../src/connections/github-gist.js');
    const { restAdapter } = await import('../../src/connections/rest.js');
    connection._reset?.();
    connection.setMode?.('online', true);
    connection.setOffline(true, false);
    const prevConfirm = Hub.confirmGoOnline;
    const calls = [];
    Hub.confirmGoOnline = (cb, opts) => {
      calls.push(opts?.title || 'confirm');
      return false;
    };
    try {
      const el = document.createElement('div');
      document.body.appendChild(el);
      githubGistAdapter.configure(el);
      el.querySelector('#gs-tok').value = 'ghp_test123';
      await el.querySelector('#gs-save').onclick();
      expect(connection.isOffline()).toBe(true);
      expect(calls.length).toBe(1);

      restAdapter.configure(el);
      el.querySelector('#rs-url').value = 'https://dav.example.com/devhub.json';
      await el.querySelector('#rs-save').onclick();
      expect(connection.isOffline()).toBe(true);
      expect(calls.length).toBe(2);
    } finally {
      Hub.confirmGoOnline = prevConfirm;
      connection.setOffline(true, false);
    }
  });
});
