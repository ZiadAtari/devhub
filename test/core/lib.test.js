import { describe, it, expect } from 'vitest';
import {
  HEX6_RE,
  HEX3_OR_6_RE,
  HEX_ANY_RE,
  clamp,
  clampNum,
  isObj,
  isSafeCssValue,
  isSafeSvgDocument,
  isSafeSvgFragment,
  round,
} from '../../src/core/lib/guards.js';
import { TEXTURE_PATTERNS, buildPatternLayer } from '../../src/core/lib/patterns.js';
import {
  hexToOklch,
  hexToRgb,
  mixOklabHex,
  oklabToRgb,
  oklchToHex,
  oklchToRgb,
  parseHex,
  rgbToHex,
  rgbToOklab,
  rgbToOklch,
  rgbaString,
} from '../../src/core/lib/color.js';

describe('shared lib/guards primitives', () => {
  it('checks objects, numeric clamping, rounding, and hex regexes', () => {
    expect(isObj({ a: 1 })).toBe(true);
    expect(isObj(null)).toBe(false);
    expect(isObj([1])).toBe(false);

    expect(clamp(15, 0, 10)).toBe(10);
    expect(clamp(-2, 0, 10)).toBe(0);
    expect(clampNum('bad', 0, 10, 5)).toBe(5);
    expect(clampNum('42', 0, 10, 5)).toBe(10);
    expect(round(1.23456, 2)).toBe(1.23);

    expect(HEX6_RE.test('#a1b2c3')).toBe(true);
    expect(HEX6_RE.test('#abc')).toBe(false);
    expect(HEX3_OR_6_RE.test('#abc')).toBe(true);
    expect(HEX_ANY_RE.test('#a1b2c3ff')).toBe(true);
  });

  it('rejects unsafe CSS values and unsafe SVG documents or fragments', () => {
    expect(isSafeCssValue('#112233')).toBe(true);
    expect(isSafeCssValue('red; background:url(x)')).toBe(false);
    expect(isSafeCssValue('url(https://evil.com)')).toBe(false);
    expect(isSafeCssValue('@import "x"')).toBe(false);
    expect(isSafeCssValue('expression(alert(1))')).toBe(false);
    expect(isSafeCssValue('{color:red}')).toBe(false);

    expect(isSafeSvgDocument('<svg viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>')).toBe(true);
    expect(isSafeSvgDocument('<svg><script>alert(1)</script></svg>')).toBe(false);
    expect(isSafeSvgDocument('<svg onclick="alert(1)"></svg>')).toBe(false);
    expect(isSafeSvgDocument('<svg><use href="javascript:alert(1)"/></svg>')).toBe(false);
    expect(isSafeSvgDocument('<svg><image href="https://evil.com/x.png"/></svg>')).toBe(false);

    expect(isSafeSvgFragment('<path d="M0 0L10 10"/>').ok).toBe(true);
    expect(isSafeSvgFragment('<script>alert(1)</script>').ok).toBe(false);
    expect(isSafeSvgFragment('<path onclick="x()" d="M0 0"/>').ok).toBe(false);
  });
});

describe('shared lib/patterns primitives', () => {
  it('clamps pitch to 3..64, sets double on micro-grid, and returns null for unknown patterns', () => {
    expect(TEXTURE_PATTERNS).toContain('micro-grid');
    const grid = buildPatternLayer('micro-grid', 200, '#fff');
    expect(grid.double).toBe(true);
    expect(grid.size).toBe('64px 64px');

    const dots = buildPatternLayer('dot-paper', 1, 'rgba(0,0,0,0.5)');
    expect(dots.size).toBe('3px 3px');

    expect(buildPatternLayer('none', 8, '#fff')).toBeNull();
    expect(buildPatternLayer('unknown-pattern', 8, '#fff')).toBeNull();
  });
});

describe('shared lib/color OKLab & OKLCH math', () => {
  it('round-trips hex <-> rgb <-> OKLab / OKLCH cleanly', () => {
    expect(parseHex('#0f8')).toEqual([0, 255, 136]);
    expect(hexToRgb('#38bdf8')).toEqual([56, 189, 248]);
    expect(rgbToHex(56, 189, 248)).toBe('#38bdf8');
    expect(rgbaString('#ffffff', 0.25)).toBe('rgba(255,255,255,0.25)');

    const lab = rgbToOklab(56, 189, 248);
    const back = oklabToRgb(...lab);
    expect(Math.abs(back[0] - 56)).toBeLessThanOrEqual(1);
    expect(Math.abs(back[1] - 189)).toBeLessThanOrEqual(1);
    expect(Math.abs(back[2] - 248)).toBeLessThanOrEqual(1);

    const lch = rgbToOklch(255, 100, 40);
    const backLch = oklchToRgb(lch.L, lch.C, lch.H);
    expect(Math.abs(backLch[0] - 255)).toBeLessThanOrEqual(1);
    expect(hexToOklch('#38bdf8').L).toBeCloseTo(lab[0], 4);
    expect(oklchToHex(0.7, 0.1, 200)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('mixes hex colours in OKLab (midpoint of black and white is #636363, not sRGB #808080)', () => {
    expect(mixOklabHex('#000000', '#ffffff', 50)).toBe('#636363');
    expect(mixOklabHex('#ff0000', '#0000ff', 100)).toBe('#ff0000');
    expect(mixOklabHex('#ff0000', '#0000ff', 0)).toBe('#0000ff');
    expect(mixOklabHex('not-hex', '#ffffff', 50)).toBeNull();
  });
});
