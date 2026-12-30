import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv, masked, exampleOf } from '../../src/tools/dotenv/index.js';
import { formatSQL } from '../../src/tools/sql/index.js';
import { clean } from '../../src/tools/chars/index.js';
import { kindOf } from '../../src/tools/cidr/index.js';
import { unifiedPatch } from '../../src/lib/diff.js';

const ENV = [
  'DATABASE_URL=postgres://app:p@ss w0rd@db/x',
  "PRIVATE_KEY='-----BEGIN KEY-----",
  'AAAAbody1',
  "-----END KEY-----'",
  'CERT_KEY=-----BEGIN PRIVATE KEY-----',
  'AAAAbody2',
  '# OLD_PASSWORD=hunter2',
  'SECRET: hunter3',
  'PIN=4321',
  'HOOK=https://hooks.slack.com/services/T0/B0/abcdef',
  'PORT=3000',
].join('\n');
const SECRETS = ['p@ss', 'w0rd', 'AAAAbody1', 'AAAAbody2', 'hunter2', 'hunter3', '4321', 'T0/B0'];

describe('.env sharing copies', () => {
  it('masks every kind of secret line', () => {
    const out = masked(ENV, parseEnv(ENV), 'stars', false);
    SECRETS.forEach(s => expect(out).not.toContain(s));
    expect(out).toContain('PORT=3000');
  });
  it('leaves no values in the example', () => {
    const out = exampleOf(ENV);
    [...SECRETS, '3000'].forEach(s => expect(out).not.toContain(s));
    expect(out).toContain('PRIVATE_KEY=');
  });
});

describe('SQL format', () => {
  it.each(['0x1F', "N'abc'", "x'1F'", 'café', 'données', '日本', '@@version', '1_000', 'a!<b', '?|'])(
    'keeps %s whole',
    token => {
      const out = formatSQL(`select ${token} from t`, { indent: '  ', case: 'upper' });
      expect(out.replace(/a !< b/, 'a!<b')).toContain(token);
    },
  );
});

describe('clean text', () => {
  it('keeps joiners that are part of the text', () => {
    const text = '👨‍👩‍👧 می‌خواهم';
    expect(clean(text, { zw: true })).toBe(text);
    expect(clean('pass‌word a​b', { zw: true })).toBe('password ab');
  });
});

describe('subnet type', () => {
  const ip = s => s.split('.').reduce((n, o) => n * 256 + +o, 0);
  it('looks at the whole block', () => {
    expect(kindOf(ip('10.0.0.0'), ip('10.255.255.255'))).toMatch(/Private/);
    expect(kindOf(ip('10.0.0.0'), ip('11.255.255.255'))).toMatch(/Mixed/);
    expect(kindOf(ip('8.8.8.0'), ip('8.8.8.255'))).toBe('Public');
  });
});

// GNU patch is not on every contributor's machine (Windows); CI has it.
const hasPatch = (() => {
  try {
    execFileSync('patch', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('unified patch', () => {
  const letters = 'abcdefghijkl'.split('').join('\n') + '\n';
  it.runIf(hasPatch).each([
    [letters, letters.replace('b\n', 'B\n').replace('l\n', 'L\n')],
    ['a\nb', 'a\nb\nc'],
    ['a\nb', 'a\nb\n'],
    ['a\nb\n', 'a\nb'],
    ['', 'a\n'],
    ['a\n', ''],
  ])('applies with GNU patch: %j', (a, b) => {
    const dir = mkdtempSync(join(tmpdir(), 'dh-patch-'));
    writeFileSync(join(dir, 'f'), a);
    const eol = s => s === '' || s.endsWith('\n');
    const lines = s => (s === '' ? [] : s.split('\n'));
    const patch = unifiedPatch(lines(a), lines(b), { eolA: eol(a), eolB: eol(b) });
    execFileSync('patch', ['-s', join(dir, 'f')], { input: patch });
    expect(readFileSync(join(dir, 'f'), 'utf8')).toBe(b);
  });
});
