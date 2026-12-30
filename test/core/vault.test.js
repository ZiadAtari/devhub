import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { vault } from '../../src/core/vault.js';

// An in-memory stand-in for IndexedDB (values are kept by reference, CryptoKeys included).
const memoryBackend = () => {
  let v;
  return { get: async () => v, set: async x => void (v = x), peek: () => v };
};

let mem;
beforeEach(() => {
  mem = memoryBackend();
  vault._useBackend(mem, { pbkdf2Iterations: 1000 });
  vault.setUnlockPrompt(null);
});
afterEach(() => vault._useBackend(null));

describe('vault recovery key', () => {
  const PASS = 'correct horse';
  const setup = async () => {
    await vault.save({ id: 'a', value: 'one' });
    const code = await vault.enablePassphrase(PASS);
    vault.lock();
    return code;
  };

  it('sets a new passphrase and keeps the secrets', async () => {
    const code = await setup();
    expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    await vault.recover(` ${code.toLowerCase().replace(/-/g, ' ')} `, 'new passphrase');
    expect(await vault.reveal('a')).toBe('one');
    vault.lock();
    expect(await vault.unlock(PASS)).toBe(false);
    expect(await vault.unlock('new passphrase')).toBe(true);
  });

  it('does not store the recovery key', async () => {
    const code = await setup();
    const text = JSON.stringify(mem.peek());
    expect(text).not.toContain(code);
    expect(text).not.toContain(code.replace(/-/g, ''));
  });

  it('refuses a wrong key and changes nothing', async () => {
    await setup();
    const salt = String(mem.peek().salt);
    await expect(vault.recover('0000-0000', 'new passphrase')).rejects.toThrow('Wrong recovery key');
    expect(String(mem.peek().salt)).toBe(salt);
    expect(vault.isLocked()).toBe(true);
    expect(await vault.unlock(PASS)).toBe(true);
  });

  it('still works after a passphrase change and after a recovery', async () => {
    const code = await setup();
    await vault.unlock(PASS);
    await vault.changePassphrase('second passphrase');
    vault.lock();
    await vault.recover(code, 'third passphrase');
    vault.lock();
    await vault.recover(code, 'fourth passphrase');
    expect(await vault.reveal('a')).toBe('one');
  });

  it('adds a key to a passphrase vault without one, and replaces a lost key', async () => {
    await setup();
    delete mem.peek().recovery; // a vault from an earlier DevHub
    vault._reset();
    expect((await vault.load()).recovery).toBe(false);
    await expect(vault.recover('x', 'new passphrase')).rejects.toThrow(/no recovery key/);
    await expect(vault.createRecoveryKey('wrong one!')).rejects.toThrow('Wrong passphrase');
    const first = await vault.createRecoveryKey(PASS);
    const second = await vault.createRecoveryKey(PASS);
    vault.lock();
    await expect(vault.recover(first, 'new passphrase')).rejects.toThrow('Wrong recovery key');
    await vault.recover(second, 'new passphrase');
    expect(await vault.reveal('a')).toBe('one');
  });

  it('ignores a key that an older DevHub left behind after a passphrase change', async () => {
    await setup();
    mem.peek().salt = new Uint8Array(16).fill(7);
    vault._reset();
    expect((await vault.load()).recovery).toBe(false);
  });

  it('is removed with the passphrase', async () => {
    await setup();
    await vault.disablePassphrase(PASS);
    expect(mem.peek().recovery).toBeUndefined();
    expect((await vault.load()).recovery).toBe(false);
  });
});

describe('vault (device mode)', () => {
  it('saves, lists without values and reveals', async () => {
    const meta = await vault.save({ id: 'gh-token', label: 'GitHub', kind: 'bearer', value: 'ghp_abcdefghijkl1234' });
    expect(meta).toMatchObject({ id: 'gh-token', label: 'GitHub', kind: 'bearer', last4: '1234' });
    expect(JSON.stringify(await vault.list())).not.toContain('ghp_');
    expect(await vault.reveal('gh-token')).toBe('ghp_abcdefghijkl1234');
    expect((await vault.get('gh-token')).lastUsed).toBeGreaterThan(0);
  });

  it('never stores the value in clear', async () => {
    await vault.save({ id: 'k', value: 'super-secret-value' });
    const rec = mem.peek();
    expect(rec.mode).toBe('device');
    expect(JSON.stringify(rec.items)).not.toContain('super-secret-value');
    expect(rec.items.k.box.ct).toBeInstanceOf(Uint8Array);
  });

  it('hides the last 4 characters of short values', async () => {
    expect((await vault.save({ id: 'pin', value: '123456' })).last4).toBe('');
    expect((await vault.save({ id: 'seed', kind: 'totp', value: 'otpauth://totp/x?secret=ABCDEFGH' })).last4).toBe('');
  });

  it('validates names, kinds, values and hosts', async () => {
    await expect(vault.save({ id: 'Bad Name', value: 'x' })).rejects.toThrow(/lowercase/);
    await expect(vault.save({ id: 'a', kind: 'nope', value: 'x' })).rejects.toThrow(/kind/);
    await expect(vault.save({ id: 'a' })).rejects.toThrow(/value/);
    await expect(vault.save({ id: 'a', value: 'x', hosts: ['http://example.com'] })).rejects.toThrow(/host/);
    const m = await vault.save({ id: 'a', value: 'x', hosts: ['https://API.example.com/', 'https://api.example.com'] });
    expect(m.hosts).toEqual(['https://api.example.com']);
  });

  it('keeps the stored value when an edit leaves it empty', async () => {
    await vault.save({ id: 'a', label: 'Old', value: 'one' });
    await vault.save({ id: 'a', label: 'New', value: '' });
    expect((await vault.get('a')).label).toBe('New');
    expect(await vault.reveal('a')).toBe('one');
  });

  it('removes secrets', async () => {
    await vault.save({ id: 'a', value: 'x' });
    expect(await vault.remove('a')).toBe(true);
    expect(await vault.has('a')).toBe(false);
    await expect(vault.reveal('a')).rejects.toThrow(/No saved secret/);
  });
});

describe('vault (passphrase mode)', () => {
  it('re-encrypts, locks, unlocks and goes back to device mode', async () => {
    await vault.save({ id: 'a', value: 'alpha' });
    await expect(vault.enablePassphrase('short')).rejects.toThrow(/8 characters/);
    await vault.enablePassphrase('correct horse');
    expect(mem.peek().deviceKey).toBeUndefined();
    expect(vault.state()).toMatchObject({ mode: 'passphrase', locked: false });
    expect(await vault.reveal('a')).toBe('alpha');

    vault.lock();
    expect(vault.isLocked()).toBe(true);
    await expect(vault.reveal('a', { prompt: false })).rejects.toThrow(/locked/);
    expect(await vault.unlock('wrong pass')).toBe(false);
    expect(await vault.unlock('correct horse')).toBe(true);
    expect(await vault.reveal('a')).toBe('alpha');

    // a fresh load (new page) starts locked
    vault._reset();
    await vault.load();
    expect(vault.isLocked()).toBe(true);
    await vault.disablePassphrase('correct horse');
    expect(vault.state().mode).toBe('device');
    expect(await vault.reveal('a')).toBe('alpha');
  });

  it('asks the registered prompt to unlock', async () => {
    await vault.save({ id: 'a', value: 'alpha' });
    await vault.enablePassphrase('correct horse');
    vault.lock();
    let asked = 0;
    vault.setUnlockPrompt(async () => {
      asked++;
      return vault.unlock('correct horse');
    });
    expect(await vault.reveal('a')).toBe('alpha');
    expect(asked).toBe(1);
  });

  it('changes passphrase and resets the vault cleanly', async () => {
    await vault.save({ id: 'a', value: 'alpha' });
    await vault.enablePassphrase('correct horse');
    await vault.changePassphrase('new battery staple', { idleMinutes: 60 });
    expect(vault.state().idleMinutes).toBe(60);
    vault.lock();
    expect(await vault.unlock('correct horse')).toBe(false);
    expect(await vault.unlock('new battery staple')).toBe(true);
    expect(await vault.reveal('a')).toBe('alpha');

    await vault.reset();
    expect(vault.state()).toMatchObject({ mode: 'device', locked: false });
    expect(await vault.list()).toEqual([]);
  });
});

describe('two tabs on one vault', () => {
  it('keeps a secret another tab added', async () => {
    await vault.save({ id: 'mine', value: 'one' });
    const rec = mem.peek();
    await mem.set({ ...rec, items: { ...rec.items, theirs: { ...rec.items.mine, id: 'theirs' } } });
    await vault.save({ id: 'mine-too', value: 'two' });
    expect(Object.keys(mem.peek().items).sort()).toEqual(['mine', 'mine-too', 'theirs']);
  });
  it('locks when another tab set a passphrase, and keeps that passphrase', async () => {
    await vault.save({ id: 'mine', value: 'one' });
    const rec = mem.peek();
    await mem.set({ ...rec, mode: 'passphrase', salt: new Uint8Array(16), check: rec.items.mine.box });
    await vault.remove('mine');
    expect(mem.peek().mode).toBe('passphrase');
    expect((await vault.load()).locked).toBe(true);
  });
});
