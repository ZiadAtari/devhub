import { describe, it, expect } from 'vitest';
import { GEN } from '../../src/tools/curl/index.js';

describe('curl command generators', () => {
  const req = {
    method: 'POST',
    url: 'https://example.com/api?p=C:\\tmp',
    headers: [['X-Test', 'a\\b"c%d']],
    auth: '',
    body: '{"path":"C:\\\\tmp","msg":"a\\"b"}',
    bodyFile: '',
    form: [],
    insecure: false,
    follow: false,
  };

  it('escapes backslashes before double quotes in curl (cmd)', () => {
    const out = GEN['curl-cmd'].gen(req);
    expect(out).toContain('"https://example.com/api?p=C:\\\\tmp"');
    expect(out).toContain('-H "X-Test: a\\\\b\\"c%%d"');
    expect(out).toContain('--data-raw "{\\"path\\":\\"C:\\\\\\\\tmp\\",\\"msg\\":\\"a\\\\\\"b\\"}"');
  });

  it('escapes backslashes before double quotes in curl.exe (PowerShell)', () => {
    const out = GEN['curl-ps'].gen(req);
    expect(out).toContain('--data-raw \'{\\"path\\":\\"C:\\\\\\\\tmp\\",\\"msg\\":\\"a\\\\\\"b\\"}\'');
  });
});
