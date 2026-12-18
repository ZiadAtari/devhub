import { describe, it, expect } from 'vitest';
import * as F from '../../src/lib/formats.js';

describe('convert formats', () => {
  it('parses CSV with quotes, commas and newlines in fields', () => {
    const rows = F.parseCSV('name,note\n"Smith, J","said ""hi""\nthen left"\n');
    expect(rows).toEqual([{ name: 'Smith, J', note: 'said "hi"\nthen left' }]);
  });
  it('keeps CSV values like 1.10 and 007 as written', () => {
    const [r] = F.parseCSV('v,w\n1.10,007\n');
    expect(String(r.v)).toBe('1.10');
    expect(String(r.w)).toBe('007');
  });
  it('round-trips CSV', () => {
    const d = [{ a: 'x,y', b: 'he said "no"' }];
    expect(F.parseCSV(F.writeCSV(d))).toEqual(d);
  });
  it('parses .env with quotes, comments and export', () => {
    const d = F.parseEnv('# c\nexport A=1\nB="two words"\nC=x # trailing\n');
    expect(d.A).toBe('1');
    expect(d.B).toBe('two words');
    expect(d.C).toBe('x');
  });
  it('keeps repeated query keys', () => {
    expect(F.parseQuery('a=1&a=2&b=x%20y')).toEqual({ a: ['1', '2'], b: 'x y' });
  });
  it('writes SQL INSERTs with escaped quotes and empty strings', () => {
    const sql = F.writeSQL([{ name: "O'Brien", note: '' }], 'people');
    expect(sql).toContain("'O''Brien'");
    expect(sql).toContain("''");
    expect(sql).toMatch(/INSERT INTO/i);
  });
  it('keeps big integers when parsing JSON', () => {
    const d = F.parseJSON('{"id":12345678901234567890}');
    expect(String(d.id)).toBe('12345678901234567890');
  });
  it('guesses formats', () => {
    expect(F.guess('{"a":1}')).toBe('json');
    expect(F.guess('<a><b>1</b></a>')).toBe('xml');
    expect(F.guess('a,b\n1,2\n3,4')).toBe('csv');
  });

  describe('YAML (js-yaml 5)', () => {
    const { parse, write } = F.FORMATS.yaml;
    it('treats empty and comment-only YAML as no value instead of an error', () => {
      expect(parse('')).toBeUndefined();
      expect(parse('# just a comment\n')).toBeUndefined();
    });
    it('rejects a stream with more than one document', () => {
      expect(() => parse('a: 1\n---\nb: 2\n')).toThrow(/single document/);
    });
    it('resolves merge keys and keeps dates and yes/no as strings', () => {
      expect(parse('base: &b {x: 1}\nitem:\n  <<: *b\n  y: 2\nday: 2026-01-01\nok: yes\n')).toEqual({
        base: { x: 1 },
        item: { x: 1, y: 2 },
        day: '2026-01-01',
        ok: 'yes',
      });
    });
    it('writes big numbers with their original digits, unquoted', () => {
      const data = F.FORMATS.json.parse('{"id": 12345678901234567890123, "list": [9007199254740993], "n": 1}');
      const out = write(data, { indent: 2 });
      expect(out).toContain('id: 12345678901234567890123\n');
      expect(out).toContain('- 9007199254740993\n');
      expect(out).not.toContain('devhub_bignum_');
    });
    it('quotes strings other YAML parsers would read as booleans', () => {
      expect(write({ a: 'yes', b: 'on' }, { indent: 2 })).toBe("a: 'yes'\nb: 'on'\n");
    });
  });
});
