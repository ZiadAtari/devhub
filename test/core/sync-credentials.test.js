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
});
