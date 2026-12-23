import { describe, it, expect } from 'vitest';
import { GEN, parseCurl } from '../../src/tools/curl/index.js';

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

  it('escapes quotes, backslashes and shell characters in curl (cmd)', () => {
    const nasty = { ...req, body: '{"q":"a&calc>x|y","path":"C:\\\\tmp\\\\"}' };
    const out = GEN['curl-cmd'].gen(nasty);
    // cmd must never see an unescaped quote or operator
    expect(out.replace(/\^[\s\S]/g, '')).not.toMatch(/["&|<>]/);
    const back = parseCurl(out);
    expect(back.url).toBe(req.url);
    expect(back.headers).toContainEqual(['X-Test', 'a\\b"c%d']);
    expect(back.body).toBe(nasty.body);
  });

  it('escapes backslashes before double quotes in curl.exe (PowerShell)', () => {
    const out = GEN['curl-ps'].gen(req);
    expect(out).toContain('--data-raw \'{\\"path\\":\\"C:\\\\\\\\tmp\\",\\"msg\\":\\"a\\\\\\"b\\"}\'');
  });
});
