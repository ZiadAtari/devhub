import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHmac, webcrypto } from 'node:crypto';
import { vault } from '../../src/core/vault.js';
import {
  base32Decode,
  hmacFromValue,
  parseTotpSecret,
  signJwtFromValue,
  toolSecretHost,
  totpFromValue,
} from '../../src/core/secret-ops.js';
import { normalizePermissions, secretPatternMatches } from '../../src/core/permissions.js';
import { trustStore } from '../../src/core/capabilities.js';

const RFC_SEED = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"

describe('TOTP (RFC 6238)', () => {
  it('decodes base32 seeds with spaces, lowercase and padding', () => {
    expect(new TextDecoder().decode(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq'))).toBe(
      '12345678901234567890',
    );
    expect(() => base32Decode('not base32!')).toThrow(/base32/);
  });

  it('matches the RFC test vectors (SHA-1, 8 digits)', async () => {
    const uri = `otpauth://totp/Example:me?secret=${RFC_SEED}&digits=8&issuer=Example`;
    for (const [t, code] of [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1234567890, '89005924'],
    ]) {
      expect((await totpFromValue(uri, { now: t * 1000 })).code).toBe(code);
    }
  });

  it('defaults a bare seed to 6 digits every 30 s and reports time left', async () => {
    const r = await totpFromValue(RFC_SEED, { now: 59000 });
    expect(r).toMatchObject({ code: '287082', period: 30, digits: 6, remaining: 1 });
  });

  it('reads issuer, algorithm and period from otpauth links', () => {
    const t = parseTotpSecret(`otpauth://totp/ACME:me?secret=${RFC_SEED}&algorithm=SHA256&period=60`);
    expect(t).toMatchObject({ hash: 'SHA-256', period: 60, digits: 6, issuer: 'ACME' });
    expect(() => parseTotpSecret(`otpauth://hotp/x?secret=${RFC_SEED}`)).toThrow(/time-based/);
  });
});

describe('signing', () => {
  it('computes HMACs like Node', async () => {
    const want = createHmac('sha256', 'k3y').update('hello').digest('hex');
    expect(await hmacFromValue('k3y', { alg: 'HMAC-SHA256', data: 'hello' })).toBe(want);
    const b64 = createHmac('sha512', 'k3y').update('hello').digest('base64');
    expect(await hmacFromValue('k3y', { alg: 'hmac-sha512', data: 'hello', encoding: 'base64' })).toBe(b64);
    await expect(hmacFromValue('k', { alg: 'MD5' })).rejects.toThrow(/Unsupported/);
  });

  it('signs HS256 JWTs (jwt.io vector)', async () => {
    const jwt = await signJwtFromValue('your-256-bit-secret', {
      alg: 'HS256',
      payload: { sub: '1234567890', name: 'John Doe', iat: 1516239022 },
    });
    expect(jwt.split('.')[2]).toBe('SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
  });

  it('signs ES256 JWTs with a PKCS#8 PEM key', async () => {
    const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const der = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
    const pem = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----`;
    const jwt = await signJwtFromValue(pem, { alg: 'ES256', payload: { a: 1 } });
    const [h, p, s] = jwt.split('.');
    const ok = await webcrypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.publicKey,
      Buffer.from(s, 'base64url'),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });
});

describe('secret names', () => {
  it('matches families and never reaches DevHub reserved secrets', () => {
    expect(secretPatternMatches('totp-*', 'totp-github')).toBe(true);
    expect(secretPatternMatches('totp-*', 'totp-')).toBe(false);
    expect(secretPatternMatches('d*', 'devhub-gist-token')).toBe(false);
    for (const id of ['devhub-gist-token', 'devhub-*', 'd*', 'dev*']) {
      const r = normalizePermissions({ secrets: [{ id, label: 'x', kind: 'api-key' }] }, { allowNetwork: true });
      expect(r.ok, id).toBe(false);
    }
  });
});

describe('the secrets gate for a custom tool', () => {
  const mem = () => {
    let v;
    return { get: async () => v, set: async x => void (v = x) };
  };
  const tool = {
    schemaVersion: 1,
    id: 'auth',
    name: 'Auth',
    mode: 'script',
    code: 'return 1;',
    permissions: normalizePermissions(
      {
        secrets: [
          { id: 'totp-*', label: '2FA seeds', kind: 'totp' },
          { id: 'hook-key', label: 'Webhook key', kind: 'signing-key' },
        ],
      },
      { allowNetwork: true },
    ).permissions,
  };

  beforeEach(async () => {
    localStorage.clear();
    vault._useBackend(mem(), { pbkdf2Iterations: 1000 });
    await vault.save({ id: 'totp-gh', label: 'GitHub', kind: 'totp', value: RFC_SEED });
    await vault.save({ id: 'other', label: 'Other', kind: 'api-key', value: 'nope' });
    await vault.save({ id: 'devhub-gist-token', label: 'Gist', kind: 'bearer', value: 'ghp_x' });
  });
  afterEach(() => vault._useBackend(null));

  it('refuses everything until the user grants the secret', async () => {
    const host = toolSecretHost(tool);
    await expect(host.call('secrets.totp', ['totp-gh'])).rejects.toThrow(/not allowed/);
    expect(await host.call('secrets.list')).toEqual([]);
  });

  it('serves granted, declared secrets of the right kind only', async () => {
    trustStore.grant('tool', tool, { secrets: ['totp-*'] });
    const host = toolSecretHost(tool);
    expect(await host.call('secrets.list')).toEqual([{ id: 'totp-gh', label: 'GitHub', kind: 'totp' }]);
    const r = await host.call('secrets.totp', ['totp-gh', {}]);
    expect(r.code).toMatch(/^\d{6}$/);
    expect(r).not.toHaveProperty('value');
    await expect(host.call('secrets.totp', ['other'])).rejects.toThrow(/did not ask/);
    await expect(host.call('secrets.totp', ['devhub-gist-token'])).rejects.toThrow(/did not ask/);
    await expect(host.call('secrets.sign', [{ id: 'hook-key' }])).rejects.toThrow(/not allowed/);
    await expect(host.call('secrets.peek', [])).rejects.toThrow(/Unknown/);
  });

  it('offers to set up a declared secret that is not saved yet', async () => {
    trustStore.grant('tool', tool, { secrets: ['totp-*', 'hook-key'] });
    let opened = null;
    const host = toolSecretHost(tool, { openSetup: p => (opened = p) });
    expect(await host.call('secrets.has', ['hook-key'])).toBe(false);
    const err = await host.call('secrets.sign', [{ id: 'hook-key', data: 'x' }]).catch(e => e);
    expect(err.name).toBe('MissingSecretError');
    expect(err.secret).toMatchObject({ id: 'hook-key', kind: 'signing-key' });
    await host.call('secrets.setup', ['totp-*']);
    expect(opened).toMatchObject({ id: '', idPrefix: 'totp-', kind: 'totp' });
  });
});
