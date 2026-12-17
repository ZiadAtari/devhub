import { describe, it, expect } from 'vitest';
import { parseLossless, stringifyLossless, sortLossless, inexactNumbers } from '../../src/tools/json/lossless.js';
import { stripJsonc, parseJsonc, duplicateKeys } from '../../src/lib/jsonc.js';

const fmt = (t, indent = 2) => stringifyLossless(parseLossless(t), indent);

describe('lossless JSON', () => {
  it('keeps big integers and 1e999 exactly as written', () => {
    const out = fmt('{"id":12345678901234567890,"x":1e999,"f":1.10}');
    expect(out).toContain('12345678901234567890');
    expect(out).toContain('1e999');
    expect(out).toContain('1.10');
  });
  it('keeps duplicate keys', () => {
    expect(fmt('{"a":1,"a":2}').match(/"a"/g)).toHaveLength(2);
  });
  it('minifies with indent 0', () => {
    expect(stringifyLossless(parseLossless('{ "a" : [1, 2] }'), 0)).toBe('{"a":[1,2]}');
  });
  it('sorts keys recursively', () => {
    const out = stringifyLossless(sortLossless(parseLossless('{"b":1,"a":{"d":1,"c":2}}')), 0);
    expect(out).toBe('{"a":{"c":2,"d":1},"b":1}');
  });
  it('formats moderately deep input', () => {
    const deep = '['.repeat(500) + ']'.repeat(500);
    expect(fmt(deep, 0)).toBe(deep);
  });
  it('lists numbers JavaScript cannot hold, ignoring strings', () => {
    expect(inexactNumbers('{"a":9007199254740993,"b":"123456789012345678901","c":1}')).toEqual(['9007199254740993']);
  });
});

describe('JSONC', () => {
  it('strips comments and trailing commas but not inside strings', () => {
    const t = '{\n // c\n "url": "http://x/*y*/", /* b */ "a": [1,2,],\n}';
    expect(JSON.parse(stripJsonc(t))).toEqual({ url: 'http://x/*y*/', a: [1, 2] });
    expect(parseJsonc(t).url).toBe('http://x/*y*/');
  });
  it('finds duplicate keys', () => {
    const d = duplicateKeys('{"a":1,"b":{"c":1,"c":2},"a":3}');
    expect(d.map(x => x.key || x)).toEqual(expect.arrayContaining(['a', 'c']));
  });
});
