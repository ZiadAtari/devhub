import { describe, it, expect, beforeAll } from 'vitest';
import { detect } from '../../src/core/detect.js';
import { TOOLS } from '../../src/kits/catalog.js';

beforeAll(async () => {
  await import('../../src/core/hub.js');
  for (const tool of Object.values(TOOLS)) {
    await import(`../../src/tools/${tool.id}/index.js`);
  }
});

const first = s => (detect(s)[0] || {}).tool;
const tools = s => detect(s).map(h => h.tool);

describe('detect', () => {
  it('returns nothing for empty input', () => {
    expect(detect('')).toEqual([]);
    expect(detect('   ')).toEqual([]);
  });

  it.each([
    ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln', 'jwt'],
    ['curl -sSL https://example.com/api', 'curl'],
    ['-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----', 'cert'],
    ['TypeError: x is not a function\n    at foo (/app/index.js:3:5)\n    at bar (/app/index.js:9:1)', 'errors'],
    ['Traceback (most recent call last):\n  File "a.py", line 1, in <module>\nKeyError: 1', 'errors'],
    ['{"a": 1, "b": [1, 2]}', 'json'],
    ['*/5 * * * *', 'cron'],
    ['550e8400-e29b-41d4-a716-446655440000', 'ids'],
    ['10.0.0.0/24', 'cidr'],
    ['#ff8800', 'color'],
    ['404', 'codes'],
  ])('%j goes to %s first', (input, tool) => {
    expect(first(input)).toBe(tool);
  });

  it('recognises a log', () => {
    const log = [
      '2024-05-01 10:00:00 INFO server started',
      '2024-05-01 10:00:01 WARN slow query',
      '2024-05-01 10:00:02 ERROR boom',
    ].join('\n');
    expect(tools(log)).toContain('logs');
  });

  it('recognises package.json before generic JSON', () => {
    expect(first('{"name":"x","version":"1.0.0","dependencies":{"a":"^1.0.0"}}')).toBe('pkg');
  });

  // Regressions from the 0.8.0 audit: prose and plain numbers were mislabelled.
  it('does not call prose YAML or CSV', () => {
    const t = tools('Hello there, this is a sentence: with a colon, and commas, in it.');
    expect(t).not.toContain('convert');
  });
  it.each(['2024', '<3', '999.999.999.999'])('does not mislabel %j as an IP or CIDR', s => {
    expect(tools(s)).not.toContain('cidr');
  });
  it('treats {GUID} as an id, not broken JSON', () => {
    expect(tools('{550e8400-e29b-41d4-a716-446655440000}')).not.toContain('json');
  });
});
