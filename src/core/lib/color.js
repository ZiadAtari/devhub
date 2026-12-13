/* =============================================================================
   SHARED PERCEPTUAL COLOUR ENGINE (OKLab / OKLCH / Hex, zero DOM imports)
   ============================================================================= */
import { clamp } from './guards.js';

export const clamp01 = v => clamp(v, 0, 1);

export function parseHex(hex) {
  const s = String(hex || '')
    .trim()
    .replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return [parseInt(s[0] + s[0], 16), parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16)];
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  return null;
}

export function hexToRgb(hex) {
  return parseHex(hex);
}

export function rgbToHex(r, g, b) {
  const f = v =>
    Math.round(clamp01(v / 255) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}

export function rgbaString(hex, alpha) {
  const rgb = parseHex(hex);
  if (!rgb) return `rgba(128,128,128,${alpha})`;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Number(alpha.toFixed(3))})`;
}

export const srgbToLinear = c => {
  const u = c / 255;
  return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
};

export const linearToSrgb = c => {
  const u = clamp01(c);
  return 255 * (u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(u, 1 / 2.4) - 0.055);
};

export function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return [
    clamp01(0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLinearRgbRaw(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const inGamut = rgb => rgb.every(v => v >= -1e-4 && v <= 1 + 1e-4);

export function oklabToRgb(L, a, b) {
  const clampedL = clamp01(L);
  if (clampedL <= 0) return [0, 0, 0];
  if (clampedL >= 1) return [255, 255, 255];

  let rgb = oklabToLinearRgbRaw(clampedL, a, b);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) * 0.5;
      const cand = oklabToLinearRgbRaw(clampedL, a * mid, b * mid);
      if (inGamut(cand)) {
        lo = mid;
        rgb = cand;
      } else {
        hi = mid;
      }
    }
    rgb = oklabToLinearRgbRaw(clampedL, a * lo, b * lo);
  }
  return [Math.round(linearToSrgb(rgb[0])), Math.round(linearToSrgb(rgb[1])), Math.round(linearToSrgb(rgb[2]))];
}

export function rgbToOklch(r, g, b) {
  const [L, a, bOk] = rgbToOklab(r, g, b);
  const C = Math.hypot(a, bOk);
  let H = (Math.atan2(bOk, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H: C < 1e-5 ? 0 : H };
}

export function oklchToRgb(L, C, H) {
  const rad = (H * Math.PI) / 180;
  const c = Math.max(0, C);
  return oklabToRgb(L, c * Math.cos(rad), c * Math.sin(rad));
}

export function hexToOklch(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return { L: 0.5, C: 0, H: 0 };
  return rgbToOklch(rgb[0], rgb[1], rgb[2]);
}

export function oklchToHex(L, C, H) {
  const [r, g, b] = oklchToRgb(L, C, H);
  return rgbToHex(r, g, b);
}

/** Mix two hex colours in OKLab (matching CSS `color-mix(in oklab, hexA pctA%, hexB)`). */
export function mixOklabHex(hexA, hexB, pctA = 50) {
  const ra = parseHex(hexA);
  const rb = parseHex(hexB);
  if (!ra || !rb) return null;
  const t = clamp(Number(pctA), 0, 100) / 100;
  const [La, aa, ba] = rgbToOklab(ra[0], ra[1], ra[2]);
  const [Lb, ab, bb] = rgbToOklab(rb[0], rb[1], rb[2]);
  const [r, g, b] = oklabToRgb(La * t + Lb * (1 - t), aa * t + ab * (1 - t), ba * t + bb * (1 - t));
  return rgbToHex(r, g, b);
}
