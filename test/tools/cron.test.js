import { describe, it, expect } from 'vitest';
import { parseCron, nextRuns } from '../../src/tools/cron/index.js';

const runs = (expr, from, n = 3) =>
  nextRuns(parseCron(expr), new Date(from), n, true).map(d => d.toISOString().slice(0, 16));

describe('cron', () => {
  it('lists the next runs of a step expression', () => {
    expect(runs('*/15 * * * *', '2026-01-01T10:07:00Z')).toEqual([
      '2026-01-01T10:15',
      '2026-01-01T10:30',
      '2026-01-01T10:45',
    ]);
  });
  it('treats day-of-month and weekday as OR in Unix cron', () => {
    // 1st of the month OR Monday. 2026-06-01 is a Monday; next is Monday 8th, then 15th.
    expect(runs('0 9 1 * MON', '2026-05-31T00:00:00Z')).toEqual([
      '2026-06-01T09:00',
      '2026-06-08T09:00',
      '2026-06-15T09:00',
    ]);
  });
  it('supports macros and names', () => {
    expect(runs('@daily', '2026-03-10T12:00:00Z', 1)).toEqual(['2026-03-11T00:00']);
    expect(runs('0 0 1 JAN *', '2026-03-10T00:00:00Z', 1)).toEqual(['2027-01-01T00:00']);
  });
  it('reads lists that mix values and steps', () => {
    expect(runs('5,*/20 * * * *', '2026-01-01T10:00:00Z', 4)).toEqual([
      '2026-01-01T10:05',
      '2026-01-01T10:20',
      '2026-01-01T10:40',
      '2026-01-01T11:00',
    ]);
  });
  it.each(['* * *', '61 * * * *', '1,,2 * * * *', '* * * * * * 3000'])('rejects %j', expr => {
    expect(() => parseCron(expr)).toThrow();
  });
});
