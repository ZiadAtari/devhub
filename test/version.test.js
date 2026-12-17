import { describe, it, expect } from 'vitest';
import { formatVersion } from '../src/core/version.js';

describe('formatVersion', () => {
  it('pads each part to two digits with a lowercase v', () => {
    expect(formatVersion('1.0.0')).toBe('v01.00.00');
    expect(formatVersion('2.5.12')).toBe('v02.05.12');
    expect(formatVersion('10.3.0')).toBe('v10.03.00');
  });
  it('keeps a prerelease suffix and passes non-versions through', () => {
    expect(formatVersion('1.2.3-beta.1')).toBe('v01.02.03-beta.1');
    expect(formatVersion('dev')).toBe('dev');
  });
});
