import { describe, it, expect } from 'vitest';
import {
  offsetMinutes,
  fmtOffset,
  fmtDiff,
  hoursOfDay,
  wall,
  searchZones,
  cityOf,
  fit,
} from '../../src/tools/clock/zones.js';

describe('zones', () => {
  it('knows offsets, including DST and half hours', () => {
    expect(offsetMinutes('UTC', new Date('2026-07-01T00:00:00Z'))).toBe(0);
    expect(offsetMinutes('Europe/London', new Date('2026-07-01T12:00:00Z'))).toBe(60);
    expect(offsetMinutes('Europe/London', new Date('2026-01-15T12:00:00Z'))).toBe(0);
    expect(offsetMinutes('Asia/Kolkata', new Date('2026-01-15T12:00:00Z'))).toBe(330);
    expect(offsetMinutes('America/New_York', new Date('2026-01-15T12:00:00Z'))).toBe(-300);
  });
  it('formats offsets and differences', () => {
    expect(fmtOffset(330)).toBe('UTC+5:30');
    expect(fmtOffset(-300)).toBe('UTC-5');
    expect(fmtDiff(-420)).toBe('−7h');
    expect(fmtDiff(0)).toBe('same time');
  });
  it('lists the hours of a day, with 23 or 25 on DST changes', () => {
    const h = hoursOfDay('2026-12-09', 'Asia/Amman');
    expect(h).toHaveLength(24);
    expect(wall('Asia/Amman', new Date(h[0]))).toMatchObject({ d: 9, h: 0 });
    expect(wall('Asia/Amman', new Date(h[23]))).toMatchObject({ d: 9, h: 23 });
    expect(hoursOfDay('2026-03-29', 'Europe/London')).toHaveLength(23);
    expect(hoursOfDay('2026-10-25', 'Europe/London')).toHaveLength(25);
  });
  it('finds zones by city', () => {
    expect(searchZones('new york')[0]).toBe('America/New_York');
    expect(searchZones('amman')).toContain('Asia/Amman');
    expect(cityOf('America/Los_Angeles')).toBe('Los Angeles');
  });
  it('rates meeting hours', () => {
    expect([8, 9, 16, 17, 18, 19, 3].map(h => fit(h))).toEqual(['edge', 'work', 'work', 'edge', 'edge', 'off', 'off']);
  });
});
