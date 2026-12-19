import { describe, it, expect, vi, afterEach } from 'vitest';
import { fitDock, initDockFit } from '../../src/core/dock-fit.js';

// happy-dom has no layout, so the row's widths are stubbed from the dock's current step.
function makeDock(widths) {
  const dock = document.createElement('div');
  dock.className = 'sidebar-dock';
  dock.innerHTML = '<div class="sidebar-foot"></div>';
  const row = dock.querySelector('.sidebar-foot');
  Object.defineProperty(row, 'clientWidth', { get: () => 200 });
  Object.defineProperty(row, 'scrollWidth', { get: () => widths[dock.dataset.fit || ''] });
  return dock;
}

describe('sidebar dock fit', () => {
  it('keeps full labels when they fit', () => {
    const dock = makeDock({ '': 190, conn: 150, 'conn storage': 90 });
    expect(fitDock(dock)).toBe('');
    expect(dock.dataset.fit).toBeUndefined();
  });

  it('turns the connection badge into an icon first', () => {
    const dock = makeDock({ '': 240, conn: 180, 'conn storage': 90 });
    expect(fitDock(dock)).toBe('conn');
    expect(dock.dataset.fit).toBe('conn');
  });

  it('turns both into icons when needed, and steps back up when there is room again', () => {
    const widths = { '': 320, conn: 260, 'conn storage': 90 };
    const dock = makeDock(widths);
    expect(fitDock(dock)).toBe('conn storage');
    widths[''] = 150;
    expect(fitDock(dock)).toBe('');
    expect(dock.dataset.fit).toBeUndefined();
  });
});

describe('sidebar dock fit scheduling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    for (const a of ['data-active-tool', 'data-switching', 'data-theme']) document.documentElement.removeAttribute(a);
  });

  it('re-measures on theme changes but not on per-switch <html> attributes', async () => {
    document.body.innerHTML = '<div class="sidebar-dock"><div class="sidebar-foot"></div></div>';
    let frames = 0;
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(cb => {
      frames++;
      setTimeout(() => cb(0), 0);
      return frames;
    });
    const stop = initDockFit(document);
    const tick = () => new Promise(r => setTimeout(r, 5));
    await tick();
    frames = 0;

    const root = document.documentElement;
    root.dataset.activeTool = 'json';
    root.dataset.switching = '';
    await tick();
    expect(frames).toBe(0);

    root.dataset.theme = 'light';
    await tick();
    expect(frames).toBe(1);

    frames = 0;
    root.dataset.theme = 'light'; // same value again: nothing to re-measure
    await tick();
    expect(frames).toBe(0);
    stop();
  });
});
