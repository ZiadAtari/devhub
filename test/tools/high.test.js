import { describe, it, expect } from 'vitest';
import { parseEnv, writeEnv, parseCSV, parseLoose } from '../../src/lib/formats.js';
import { diffArrays } from '../../src/lib/diff.js';
import { replaceText } from '../../src/lib/textarea.js';
import { parseCurl, GEN } from '../../src/tools/curl/index.js';
import { extractRoutes } from '../../src/tools/routes/index.js';
import { portRepl } from '../../src/tools/regex/index.js';
import { impossibleDate } from '../../src/tools/time/index.js';
import { plainText } from '../../src/tools/markdown/index.js';

describe('format conversion', () => {
  it('keeps backslashes in .env values', () => {
    const v = 'c:\\new "x"\nline';
    expect(parseEnv(writeEnv({ E: v })).E).toBe(v);
  });
  it('keeps every CSV column when headers repeat', () => {
    expect(parseCSV('a,a,a_2\n1,2,3')).toEqual([{ a: 1, a_3: 2, a_2: 3 }]);
  });
  it('reads -Infinity in a JavaScript object', () => {
    expect(JSON.stringify(parseLoose('{a: -Infinity, b: NaN, c: -1}'))).toContain('-1');
  });
});

describe('diff', () => {
  it('says when it gives up', () => {
    const a = Array.from({ length: 30 }, (_, i) => 'a' + i);
    const b = Array.from({ length: 30 }, (_, i) => 'b' + i);
    expect(diffArrays(a, b, 5).gaveUp).toBe(true);
    expect(diffArrays(a, a, 5).gaveUp).toBeUndefined();
  });
});

describe('dates and replacements', () => {
  it('rejects days that the month does not have', () => {
    for (const s of ['2026-02-30', '2025-02-29', '4/31/2026', '30 Feb 2026', 'February 30, 2026'])
      expect(impossibleDate(s), s).toBe(true);
    for (const s of ['2024-02-29', '2026-12-31', '31 Dec 2026', 'Tue, 15 Nov 1994 12:45:26 GMT'])
      expect(impossibleDate(s), s).toBe(false);
  });
  it('writes $& and $$ the way each language reads them', () => {
    expect(portRepl('py', '$&$$$1', 1)).toBe('\\g<0>$\\g<1>');
    expect(portRepl('java', '$&$$$<n>', 1)).toBe('$0\\$${n}');
    expect(portRepl('cs', '$&$$', 0)).toBe('$0$$');
    expect(portRepl('go', '$&$$$12', 1)).toBe('${0}$$${1}2');
  });
});

describe('curl', () => {
  const langs = ['fetch', 'axios', 'python', 'go', 'csharp', 'java', 'powershell', 'httpie'];
  it('keeps file uploads in every language', () => {
    const r = parseCurl("curl https://x.test/u -F 'doc=@a.pdf' -F 'name=Ann'");
    for (const k of langs) {
      const out = GEN[k].gen(r);
      expect(out, k).toContain('a.pdf');
      expect(out, k).toContain('Ann');
    }
  });
  it('adds the form content type that -d sends', () => {
    expect(parseCurl('curl https://x.test -d a=1').headers).toEqual([
      ['Content-Type', 'application/x-www-form-urlencoded'],
    ]);
  });
  it('handles --data-urlencode, -T, repeated headers, $ escapes and empty headers', () => {
    expect(parseCurl("curl x.test --data-urlencode '=a b'").body).toBe('a%20b');
    const up = parseCurl('curl -T f.bin x.test');
    expect([up.method, up.bodyFile]).toEqual(['PUT', 'f.bin']);
    const h = parseCurl("curl x.test -H 'Cookie: a=1' -b b=2 -H 'X-E;' -H 'Accept:' -H $'X: \\x41\\xc3\\xa9' y.test");
    expect(h.headers).toEqual([
      ['Cookie', 'a=1; b=2'],
      ['X-E', ''],
      ['X', 'Aé'],
    ]);
    expect(h.extraUrls).toEqual(['y.test']);
    expect(GEN['curl-bash'].gen(h)).toContain("-H 'X-E;'");
  });
});

describe('route mapper', () => {
  it('skips commented-out and quoted routes', () => {
    const { routes } = extractRoutes(`
      // app.get('/old', h)
      /* app.post('/older', h) */
      const help = "app.get('/doc', h)";
      const re = /\\/*/;
      app.get('/live', h); // don't list app.get('/x', h)
    `);
    expect(routes.map(r => r.path)).toEqual(['/live']);
    expect(routes[0].line).toBe(6);
  });
});

describe('editors', () => {
  it('copies Markdown as plain text without damaging code and names', () => {
    const html =
      '<h1>T</h1><p>snake_case * 2 &lt;stdio.h&gt;</p><ul><li>a</li><li>b</li></ul><pre><code>x_y = 1\n  z</code></pre>';
    expect(plainText(html)).toBe('T\n\nsnake_case * 2 <stdio.h>\n\n- a\n- b\n\nx_y = 1\n  z');
  });
  it('replaces the text of a textarea and reports the change', () => {
    const t = document.createElement('textarea');
    document.body.append(t);
    let changed = 0;
    t.addEventListener('input', () => changed++);
    t.value = 'a';
    replaceText(t, 'b\r\nc');
    expect([t.value, changed > 0]).toEqual(['b\nc', true]);
  });
});
