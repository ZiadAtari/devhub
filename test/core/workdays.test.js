import { describe, it, expect, beforeEach } from 'vitest';
import { getWorkdays, setWorkdays, weekStart } from '../../src/core/workdays.js';
import { store } from '../../src/core/storage.js';

describe('working days', () => {
  beforeEach(() => localStorage.clear());

  it('keeps the week picked on the old Standup menu until new days are set', () => {
    store.set('standup-week', 'sun-thu');
    expect(getWorkdays()).toEqual([0, 1, 2, 3, 4]);
    setWorkdays([1, 2, 3, 4]);
    expect(getWorkdays()).toEqual([1, 2, 3, 4]);
  });

  it('ignores a saved value with no valid day', () => {
    store.set('workdays', []);
    expect(getWorkdays().length).toBe(5);
  });

  it('starts the week on the first day after the weekend', () => {
    expect(weekStart([0, 1, 2, 3, 4])).toBe(0);
    expect(weekStart([1, 2, 3, 4, 5])).toBe(1);
    expect(weekStart([2, 3, 4, 5, 6])).toBe(2);
    expect(weekStart([0, 1, 2, 3, 4, 5, 6])).toBe(1);
  });
});
