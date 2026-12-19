import { describe, it, expect, afterEach } from 'vitest';
import {
  bendFromDepth,
  buildFilterMarkup,
  computeDisplacementMap,
  pickGlassMode,
  refractBackdrop,
  sdRoundedBox,
  selectRefractParts,
  startLiquidGlass,
  stopLiquidGlass,
  updateLiquidGlass,
} from '../../src/core/liquid-glass.js';
import { buildV3Css, partQueryList } from '../../src/core/pack-v3.js';
import { validatePack } from '../../src/core/theme-schema.js';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

const pack = glass => ({
  schemaVersion: 3,
  id: 'glass-test',
  name: 'Glass Test',
  colorScheme: 'dark',
  tokens: { '--bg': '#101418', '--text': '#e8eaed', '--accent': '#6b8cff' },
  effects: { glass },
});

describe('liquid glass maths', () => {
  it('signed distance is negative inside, positive outside', () => {
    expect(sdRoundedBox(0, 0, 50, 20, 10)).toBeLessThan(0);
    expect(sdRoundedBox(60, 0, 50, 20, 10)).toBeCloseTo(10);
    expect(sdRoundedBox(0, -20, 50, 20, 10)).toBeCloseTo(0);
  });

  it('bends most near the rim and not at all on the flat top', () => {
    expect(bendFromDepth(1)).toBe(0);
    expect(bendFromDepth(0.05)).toBeGreaterThan(bendFromDepth(0.6));
  });

  it('builds a map that is neutral in the middle, bends inward at the rim and masks the corners', () => {
    const { data, width } = computeDisplacementMap({ width: 200, height: 80, radius: 40, bevel: 16 });
    const px = (x, y) => Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 4));
    expect(px(100, 40)).toEqual([128, 128, 0, 255]);
    expect(px(100, 2)[1]).toBeGreaterThan(128); // top rim samples downward (inward)
    expect(px(100, 77)[1]).toBeLessThan(128); // bottom rim samples upward
    expect(px(0, 0)[3]).toBe(0); // outside the rounded corner
    expect(px(100, 2)[2]).toBeGreaterThan(px(100, 77)[2]); // light from the top: brighter top rim
  });

  it('writes a filter with aberration channels, frost and specular', () => {
    const f = buildFilterMarkup({
      id: 'dh-lg-1',
      mapUrl: 'blob:x',
      width: 300,
      height: 120,
      scale: 48,
      aberration: 6,
      frost: 2,
      specular: 0.6,
    });
    expect(f).toContain('<filter id="dh-lg-1"');
    expect(f.match(/feDisplacementMap/g)).toHaveLength(3);
    expect(f).toContain('scale="54"');
    expect(f).toContain('scale="42"');
    expect(f).toContain('stdDeviation="2"');
    expect(f).toContain('operator="over"');
    const plain = buildFilterMarkup({
      id: 'a',
      mapUrl: 'x',
      width: 10,
      height: 10,
      scale: 8,
      aberration: 0,
      frost: 0,
      specular: 0,
    });
    expect(plain.match(/feDisplacementMap/g)).toHaveLength(1);
    expect(plain).not.toContain('feComposite');
  });

  it('picks refraction only in Chromium with url() backdrop support', () => {
    expect(pickGlassMode({ userAgent: CHROME, supportsUrl: true })).toBe('refract');
    expect(pickGlassMode({ userAgent: CHROME, supportsUrl: false })).toBe('frost');
    expect(pickGlassMode({ userAgent: FIREFOX, supportsUrl: true })).toBe('frost');
    expect(pickGlassMode({ userAgent: SAFARI, supportsUrl: true })).toBe('frost');
    expect(pickGlassMode({ userAgent: CHROME, supportsUrl: true, reducedTransparency: true })).toBe('opaque');
    expect(refractBackdrop('x', { saturate: 1.5, brightness: 1 })).toBe('url(#x) saturate(1.5)');
  });
});

describe('effects.glass in packs', () => {
  it('validates, clamps and keeps per-part overrides', () => {
    const r = validatePack(
      pack({
        targets: ['panel', 'modal', 'nope'],
        refraction: 500,
        frost: 2,
        opaque: '#12142a',
        parts: { modal: { frost: 9, junk: 1 }, sidebar: { frost: 1 } },
      }),
      { lenient: true },
    );
    expect(r.ok).toBe(true);
    const g = r.pack.effects.glass;
    expect(g.targets).toEqual(['panel', 'modal']);
    expect(g.refraction).toBe(120);
    expect(g.parts).toEqual({ modal: { frost: 9 } });
    expect(r.warnings.join('\n')).toMatch(/unknown target "nope"/);
    expect(r.warnings.join('\n')).toMatch(/parts.modal.junk/);
    expect(r.warnings.join('\n')).toMatch(/parts.sidebar/);
  });

  it('emits frosted fallback, a solid reduced-transparency rule and a clear overlay for modals in @layer effects', () => {
    const r = validatePack(pack({ targets: ['panel', 'modal'], fallbackBlur: 18, saturate: 1.6, opaque: '#12142a' }));
    const css = buildV3Css({ palette: {}, effects: r.pack.effects });
    expect(css).toContain('@layer effects');
    expect(css).toContain('.panel, .modal{backdrop-filter:blur(18px) saturate(1.6)');
    expect(css).toMatch(
      /prefers-reduced-transparency: reduce\)\{[^}]*\.panel[^}]*backdrop-filter:none;[^}]*background-color:#12142a/,
    );
    expect(css).toContain('.overlay{backdrop-filter:none');
  });

  it('keeps component gradients when a stored pack is validated again', () => {
    const r = validatePack(pack({ targets: ['panel'] }), {});
    const raw = { ...r.pack, components: { panel: { background: 'linear(180deg, #ffffff, #000000 40%)' } } };
    const once = validatePack(raw).pack;
    const twice = validatePack(JSON.parse(JSON.stringify(once)), { externalAssets: true });
    expect(twice.warnings).toEqual([]);
    expect(twice.pack.components.panel.background[0].gradient.stops).toHaveLength(2);
  });

  it('maps parts to selectors in order', () => {
    expect(partQueryList(['modal', 'button.primary', 'bogus'])).toEqual([
      { part: 'modal', sel: '.modal' },
      { part: 'button.primary', sel: '.btn.primary' },
    ]);
  });
});

describe('liquid glass runtime', () => {
  afterEach(() => stopLiquidGlass());

  it('marks the document with the mode and cleans up', () => {
    const mode = startLiquidGlass({ refraction: 40 }, [{ part: 'panel', sel: '.panel' }], {
      env: { userAgent: FIREFOX, supportsUrl: true },
    });
    expect(mode).toBe('frost');
    expect(document.documentElement.dataset.glass).toBe('frost');
    stopLiquidGlass();
    expect(document.documentElement.dataset.glass).toBeUndefined();
  });

  it('does nothing in safe mode', () => {
    expect(startLiquidGlass({}, [{ part: 'panel', sel: '.panel' }], { safeMode: true })).toBe('off');
  });

  it('defaults refraction budget to overlays and validates effects.glass.refract', () => {
    const parts = [
      { part: 'sidebar', sel: '#sidebar' },
      { part: 'panel', sel: '.panel' },
      { part: 'modal', sel: '.modal' },
      { part: 'menu', sel: '.menu' },
    ];
    expect(selectRefractParts({}, parts).map(p => p.part)).toEqual(['modal', 'menu']);
    expect(selectRefractParts({ refract: ['modal', 'panel'] }, parts).map(p => p.part)).toEqual(['modal', 'panel']);
    expect(selectRefractParts({ refract: 'all' }, parts).map(p => p.part)).toEqual([
      'modal',
      'menu',
      'sidebar',
      'panel',
    ]);

    const r = validatePack(pack({ targets: ['panel', 'modal'], refract: ['panel', 'bogus'] }), { lenient: true });
    expect(r.ok).toBe(true);
    expect(r.pack.effects.glass.refract).toEqual(['panel']);
    expect(r.warnings.join('\n')).toMatch(/unknown target "bogus"/);
  });

  it('keeps state and lenses intact when updateLiquidGlass receives identical config', () => {
    const cfg = { refraction: 40, aberration: 6, bevel: 18, frost: 1, saturate: 1.5, brightness: 1.02, specular: 0.5 };
    const parts = [{ part: 'modal', sel: '.modal' }];
    const env = { userAgent: CHROME, supportsUrl: true };
    const prevRo = globalThis.ResizeObserver;
    const prevMo = globalThis.MutationObserver;
    let roCalls = 0;
    let moCalls = 0;
    globalThis.ResizeObserver = class {
      constructor() {
        roCalls++;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    globalThis.MutationObserver = class {
      constructor() {
        moCalls++;
      }
      observe() {}
      disconnect() {}
    };
    try {
      expect(updateLiquidGlass(cfg, parts, { env })).toBe('refract');
      expect(updateLiquidGlass({ ...cfg }, [...parts], { env })).toBe('refract');
      expect(roCalls).toBe(1);
      expect(moCalls).toBe(1);
    } finally {
      globalThis.ResizeObserver = prevRo;
      globalThis.MutationObserver = prevMo;
    }
  });

  it('gives lenses only to on-screen surfaces, overlays first, up to the budget', async () => {
    const env = { userAgent: CHROME, supportsUrl: true };
    const prev = {
      ro: globalThis.ResizeObserver,
      mo: globalThis.MutationObserver,
      io: globalThis.IntersectionObserver,
      raf: globalThis.requestAnimationFrame,
    };
    const roSeen = new Set();
    let io = null;
    globalThis.ResizeObserver = class {
      observe(el) {
        roSeen.add(el);
      }
      unobserve(el) {
        roSeen.delete(el);
      }
      disconnect() {
        roSeen.clear();
      }
    };
    globalThis.MutationObserver = class {
      observe() {}
      disconnect() {}
    };
    globalThis.IntersectionObserver = class {
      constructor(cb) {
        this.cb = cb;
        this.els = new Set();
        io = this;
      }
      observe(el) {
        this.els.add(el);
      }
      unobserve(el) {
        this.els.delete(el);
      }
      disconnect() {
        this.els.clear();
      }
      show(els, on = true) {
        this.cb(els.map(target => ({ target, isIntersecting: on })));
      }
    };
    globalThis.requestAnimationFrame = cb => setTimeout(cb, 0);
    const host = document.createElement('div');
    host.innerHTML = '<div class="modal"></div>' + '<div class="tool-card"></div>'.repeat(60);
    document.body.appendChild(host);
    const frame = () => new Promise(r => setTimeout(r, 5));
    try {
      const parts = [
        { part: 'card', sel: '.tool-card' },
        { part: 'modal', sel: '.modal' },
      ];
      expect(startLiquidGlass({ refract: 'all', refraction: 40 }, parts, { env })).toBe('refract');
      // Nothing is on screen yet: no lenses.
      expect(roSeen.size).toBe(0);
      expect(io.els.size).toBe(61);
      const cards = [...host.querySelectorAll('.tool-card')];
      const modal = host.querySelector('.modal');
      io.show(cards.slice(0, 10));
      await frame();
      expect(roSeen.size).toBe(10);
      // More on screen than the budget: overlays win, then DOM order, capped at 48.
      io.show([modal, ...cards]);
      await frame();
      expect(roSeen.size).toBe(48);
      expect(roSeen.has(modal)).toBe(true);
      expect(roSeen.has(cards[46])).toBe(true);
      expect(roSeen.has(cards[47])).toBe(false);
      // An open dialog: the page behind it keeps frost, the dialog's glass still refracts.
      const ov = document.createElement('div');
      ov.className = 'overlay';
      document.body.appendChild(ov);
      startLiquidGlass({ refract: 'all', refraction: 40 }, parts, { env });
      io.show([modal, ...cards]);
      await frame();
      expect([...roSeen]).toEqual([modal]);
      ov.remove();
      startLiquidGlass({ refract: 'all', refraction: 40 }, parts, { env });
      io.show([modal, ...cards]);
      await frame();
      expect(roSeen.size).toBe(48);
      // Scrolled away: the lens is released and the surface keeps its frost rule.
      io.show(cards.slice(0, 40), false);
      await frame();
      expect(roSeen.size).toBe(21);
      expect(roSeen.has(cards[0])).toBe(false);
    } finally {
      host.remove();
      stopLiquidGlass();
      globalThis.ResizeObserver = prev.ro;
      globalThis.MutationObserver = prev.mo;
      globalThis.IntersectionObserver = prev.io;
      globalThis.requestAnimationFrame = prev.raf;
    }
  });
});
