import { describe, it, expect, vi, afterEach } from 'vitest';
import { store, data } from '../../src/core/storage.js';

const raw = () => JSON.parse(localStorage.getItem(store.ns + 'data') || 'null');

describe('data.set write coalescing', () => {
  afterEach(() => {
    data.flush();
    vi.useRealTimers();
  });

  it('keeps changes in memory at once and writes localStorage after the burst', () => {
    vi.useFakeTimers();
    data.flush();
    const before = localStorage.getItem(store.ns + 'data');
    for (let i = 0; i < 20; i++) data.set('persist-test', { n: i });
    expect(data.get('persist-test')).toEqual({ n: 19 });
    expect(localStorage.getItem(store.ns + 'data')).toBe(before);
    vi.advanceTimersByTime(300);
    expect(raw().items['persist-test']).toEqual({ n: 19 });
  });

  it('flushes a pending write when the page is hidden or closed', () => {
    vi.useFakeTimers();
    data.set('persist-test', { n: 'before-close' });
    expect(raw()?.items?.['persist-test']).not.toEqual({ n: 'before-close' });
    window.dispatchEvent(new Event('pagehide'));
    expect(raw().items['persist-test']).toEqual({ n: 'before-close' });
  });
});
