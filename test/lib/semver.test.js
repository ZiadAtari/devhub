import { describe, it, expect } from 'vitest';
import * as semver from '../../src/lib/semver.js';

describe('semver (npm rules)', () => {
  it.each([
    ['1.2.3', '^1.0.0', true],
    ['2.0.0', '^1.0.0', false],
    ['0.2.5', '^0.2.0', true],
    ['0.3.0', '^0.2.0', false],
    ['1.2.9', '~1.2.0', true],
    ['1.3.0', '~1.2.0', false],
    ['1.5.0', '1.x', true],
    ['1.5.0', '>=1.2.0 <2.0.0', true],
    ['3.0.0', '1.x || >=3', true],
    ['1.2.3-beta.1', '^1.0.0', false],
    ['1.2.3-beta.1', '^1.2.3-beta.0', true],
    ['1.2.3', '1.2.0 - 1.3.0', true],
  ])('%s satisfies %s: %s', (v, range, ok) => {
    expect(semver.satisfies(v, range)).toBe(ok);
  });

  it('sorts by precedence, prereleases first', () => {
    expect(semver.sort(['1.0.0', '1.0.0-rc.1', '0.9.0', '1.0.0-alpha']).map(String)).toEqual([
      '0.9.0',
      '1.0.0-alpha',
      '1.0.0-rc.1',
      '1.0.0',
    ]);
  });

  it('rejects leading zeros like node-semver', () => {
    expect(semver.valid('01.2.3')).toBe(false);
    expect(semver.valid('1.2.3')).toBe(true);
  });

  it('picks the highest matching version', () => {
    expect(semver.maxSatisfying(['1.0.0', '1.4.2', '2.0.0'], '^1.0.0')).toBe('1.4.2');
  });

  it.each([
    ['1.2.3', 'patch', '1.2.4'],
    ['1.2.3', 'minor', '1.3.0'],
    ['1.2.3', 'major', '2.0.0'],
    ['1.2.3-rc.1', 'patch', '1.2.3'],
    ['1.2.3', 'prerelease', '1.2.4-0'],
  ])('inc(%s, %s) is %s, like npm version', (v, what, out) => {
    expect(String(semver.inc(v, what))).toBe(out);
  });

  it('flags ranges with no upper bound', () => {
    expect(semver.unbounded('>=1.0.0')).toBe(true);
    expect(semver.unbounded('^1.0.0')).toBe(false);
  });
});
