import { describe, it, expect, beforeAll, vi } from 'vitest';
import { detect } from '../../src/core/detect.js';
import { TOOLS } from '../../src/kits/catalog.js';
import { parseCron, nextRuns, describe as describeCron } from '../../src/tools/cron/index.js';
import { fit } from '../../src/tools/clock/zones.js';
import { readScripts } from '../../src/tools/npm-scripts/index.js';
import { store } from '../../src/core/storage.js';

beforeAll(async () => {
  await import('../../src/core/hub.js');
  for (const tool of Object.values(TOOLS)) await import(`../../src/tools/${tool.id}/index.js`);
});

const first = s => (detect(s)[0] || {}).tool;

describe('paste detection', () => {
  it.each([
    ['# Release notes\n\n- fixed the login\n- see [the docs](https://example.com)', 'markdown'],
    ['ERROR: could not connect\nINFO: retrying', 'logs'],
    ['404 Not Found', 'codes'],
    ['HTTP/1.1 503 Service Unavailable', 'codes'],
    ['/^\\d{3}-[a-z]+$/i', 'regex'],
    ['name: web\nreplicas: 3\nports:\n  - 80', 'convert'],
  ])('%j goes to %s first', (input, tool) => expect(first(input)).toBe(tool));

  it.each([
    '# Database\n\nDB_HOST=localhost\nDB_PORT=5432',
    '# install deps\n\nimport os\nprint(os.getcwd())',
    '/**\n * **required** field\n */',
  ])('does not call %j Markdown', input => expect(first(input)).not.toBe('markdown'));

  it.each([
    'LOG_LEVEL=debug\nDEBUG=true',
    'level: info\ndebug: false',
    'I saw an error yesterday.\nSend me the debug steps?',
  ])('does not call %j a log', input => expect(first(input)).not.toBe('logs'));

  it('does not take a path or a plain number and words for a pattern or a status', () => {
    expect(first('/usr/local/bin/')).not.toBe('regex');
    expect(first('200 Main Street')).not.toBe('codes');
  });
});

describe('cron day fields', () => {
  const from = new Date(2026, 0, 1);
  const days = expr => nextRuns(parseCron(expr), from, 4).map(d => d.getDate());

  it('runs every day when a restricted day of month lists every day', () => {
    expect(days('0 0 1-31 * 1')).toEqual([2, 3, 4, 5]);
    expect(describeCron(parseCron('0 0 1-31 * 1'))).not.toContain('Monday');
  });

  it('describes ordinary expressions without the weekday', () => {
    for (const expr of ['0 0 * * *', '*/5 * * * *', '@daily'])
      expect(describeCron(parseCron(expr))).not.toMatch(/Sunday|undefined/);
    expect(describeCron(parseCron('0 0 0 15 * 1-7'))).toContain('15');
  });

  it('keeps a plain star meaning only the other field counts', () => {
    expect(days('0 0 * * 1')).toEqual([5, 12, 19, 26]);
  });
});

describe('working hours past midnight', () => {
  it('marks the whole night shift', () => {
    expect([22, 23, 0, 5].map(h => fit(h, 22, 6))).toEqual(['work', 'work', 'work', 'work']);
    expect([21, 6, 12].map(h => fit(h, 22, 6))).toEqual(['edge', 'edge', 'off']);
  });
});

describe('npm scripts', () => {
  it('does not list package fields as scripts', () => {
    expect(() => readScripts('{"name":"a","version":"1.0.0"}')).toThrow('No scripts found');
  });
  it('still reads a bare list of scripts', () => {
    expect(Object.keys(readScripts('{"build":"vite build"}').scripts)).toEqual(['build']);
  });
});

describe('full browser storage', () => {
  it('tracks what is unsaved until a write succeeds', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(store.set('audit-key', 'x')).toBe(false);
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    spy.mockRestore();
    expect(store.set('audit-key', 'x')).toBe(true);
    expect(store.unsaved.size).toBe(0);
  });
});
