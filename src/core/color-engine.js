/* =============================================================================
   COLOR ENGINE: OKLCH perceptual conversions, WCAG 2.1 contrast & auto-fix,
   seed-to-ramp palette derivation, and offline <canvas> photo seed extractor.
   Pure JS with zero external dependencies (Node-safe except DOM image decode).
   ============================================================================= */

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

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

const srgbToLinear = c => {
  const u = c / 255;
  return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
};

const linearToSrgb = c => {
  const u = clamp01(c);
  return 255 * (u <= 0.0031308 ? 12.92 * u : 1.055 * Math.pow(u, 1 / 2.4) - 0.055);
};

export function rgbToOklch(r, g, b) {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bOk = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;

  const C = Math.hypot(a, bOk);
  let H = (Math.atan2(bOk, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L: clamp01(L), C, H: C < 1e-5 ? 0 : H };
}

function oklchToLinearRgbRaw(L, C, H) {
  const rad = (H * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);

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

export function oklchToRgb(L, C, H) {
  const clampedL = clamp01(L);
  if (clampedL <= 0) return [0, 0, 0];
  if (clampedL >= 1) return [255, 255, 255];

  let lo = 0;
  let hi = Math.max(0, C);
  let rgb = oklchToLinearRgbRaw(clampedL, hi, H);
  if (!inGamut(rgb)) {
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) * 0.5;
      const cand = oklchToLinearRgbRaw(clampedL, mid, H);
      if (inGamut(cand)) {
        lo = mid;
        rgb = cand;
      } else {
        hi = mid;
      }
    }
    rgb = oklchToLinearRgbRaw(clampedL, lo, H);
  }
  return [Math.round(linearToSrgb(rgb[0])), Math.round(linearToSrgb(rgb[1])), Math.round(linearToSrgb(rgb[2]))];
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

/* ---- WCAG 2.1 contrast ---- */

export function relativeLuminance(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const r = srgbToLinear(rgb[0]);
  const g = srgbToLinear(rgb[1]);
  const b = srgbToLinear(rgb[2]);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function contrastGrade(ratio) {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return 'AA Large';
  return 'Low';
}

export function pickOnColor(bgHex, darkInk = '#111110', lightInk = '#ffffff') {
  return contrastRatio(darkInk, bgHex) >= contrastRatio(lightInk, bgHex) ? darkInk : lightInk;
}

export function ensureContrast(fgHex, bgHex, minRatio = 4.5) {
  if (!parseHex(fgHex) || !parseHex(bgHex)) return fgHex;
  if (contrastRatio(fgHex, bgHex) >= minRatio) return rgbToHex(...parseHex(fgHex));

  const fg = hexToOklch(fgHex);
  const bgLum = relativeLuminance(bgHex);

  const searchDir = goLighter => {
    let lo = fg.L;
    let hi = goLighter ? 1 : 0;
    let best = null;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) * 0.5;
      const cand = oklchToHex(mid, fg.C, fg.H);
      const r = contrastRatio(cand, bgHex);
      if (r >= minRatio) {
        best = cand;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return best;
  };

  // Prefer the direction with more luminance headroom; fall back to the opposite side if needed.
  const primaryLighter = bgLum < 0.18;
  return (
    searchDir(primaryLighter) ||
    searchDir(!primaryLighter) ||
    (contrastRatio('#ffffff', bgHex) >= contrastRatio('#0d0d0d', bgHex) ? '#ffffff' : '#0d0d0d')
  );
}

export function auditPaletteContrast(tokens = {}) {
  const pairs = [
    { id: 'body', label: 'Body text', fg: tokens['--text'], bg: tokens['--panel'], min: 4.5 },
    { id: 'muted', label: 'Muted text', fg: tokens['--muted'], bg: tokens['--panel'], min: 4.5 },
    { id: 'rail', label: 'Rail text', fg: tokens['--rail-text'], bg: tokens['--rail-bg'] || tokens['--bg2'], min: 4.5 },
    {
      id: 'railMuted',
      label: 'Rail muted',
      fg: tokens['--rail-muted'],
      bg: tokens['--rail-bg'] || tokens['--bg2'],
      min: 4.5,
    },
    { id: 'cta', label: 'Primary CTA', fg: tokens['--on-accent'], bg: tokens['--accent'], min: 4.5 },
    { id: 'accent', label: 'Accent on panel', fg: tokens['--accent'], bg: tokens['--panel'], min: 3.0 },
  ];
  return pairs
    .filter(p => parseHex(p.fg) && parseHex(p.bg))
    .map(p => {
      const ratio = Number(contrastRatio(p.fg, p.bg).toFixed(2));
      return { ...p, ratio, grade: contrastGrade(ratio), ok: ratio >= p.min };
    });
}

/* ---- OKLCH Seed-to-Ramp Compiler ---- */

function stepL(base, deltaL, scaleC = 1) {
  return oklchToHex(clamp01(base.L + deltaL), Math.max(0, base.C * scaleC), base.H);
}

export function deriveTokensFromSeed(seed = {}, scheme = 'dark') {
  const isLight = scheme === 'light';
  const rawCanvas = parseHex(seed.canvas) ? rgbToHex(...parseHex(seed.canvas)) : isLight ? '#f2f0ea' : '#131518';
  const canvasOk = hexToOklch(rawCanvas);

  const rawPanel = parseHex(seed.panel)
    ? rgbToHex(...parseHex(seed.panel))
    : stepL(canvasOk, isLight ? 0.035 : 0.045, 0.85);
  const panelOk = hexToOklch(rawPanel);

  const rawRail = parseHex(seed.rail)
    ? rgbToHex(...parseHex(seed.rail))
    : isLight
      ? oklchToHex(0.21, Math.min(0.025, canvasOk.C), canvasOk.H)
      : stepL(canvasOk, -0.05, 0.9);
  const railOk = hexToOklch(rawRail);
  const railIsLight = relativeLuminance(rawRail) > 0.22;

  const rawAccent = parseHex(seed.accent) ? rgbToHex(...parseHex(seed.accent)) : isLight ? '#c84214' : '#ff6b35';
  const accentOk = hexToOklch(rawAccent);
  const accent = ensureContrast(rawAccent, rawPanel, 3.0);

  const rawAccent2 = parseHex(seed.accent2)
    ? rgbToHex(...parseHex(seed.accent2))
    : oklchToHex(isLight ? 0.48 : 0.72, Math.max(0.09, accentOk.C * 0.65), (accentOk.H + 205) % 360);
  const accent2 = ensureContrast(rawAccent2, rawPanel, 4.5);

  const rawInk = parseHex(seed.ink)
    ? rgbToHex(...parseHex(seed.ink))
    : oklchToHex(isLight ? 0.19 : 0.95, Math.min(0.015, canvasOk.C * 0.5), canvasOk.H);
  const text = ensureContrast(rawInk, rawPanel, 10.0);
  const inkOk = hexToOklch(text);

  const muted = ensureContrast(
    oklchToHex(isLight ? Math.min(0.48, inkOk.L + 0.24) : Math.max(0.68, inkOk.L - 0.22), inkOk.C * 0.9, inkOk.H),
    rawPanel,
    5.0,
  );
  const faint = ensureContrast(
    oklchToHex(isLight ? Math.min(0.56, inkOk.L + 0.34) : Math.max(0.58, inkOk.L - 0.32), inkOk.C * 0.8, inkOk.H),
    rawPanel,
    4.5,
  );

  const railText = ensureContrast(
    railIsLight
      ? oklchToHex(0.2, Math.min(0.02, railOk.C), railOk.H)
      : oklchToHex(0.95, Math.min(0.015, railOk.C), railOk.H),
    rawRail,
    10.0,
  );
  const railMuted = ensureContrast(
    railIsLight
      ? oklchToHex(0.45, Math.min(0.02, railOk.C), railOk.H)
      : oklchToHex(0.7, Math.min(0.02, railOk.C), railOk.H),
    rawRail,
    4.8,
  );
  const railBorder = stepL(railOk, railIsLight ? -0.1 : 0.1, 0.9);

  const bg2 = stepL(canvasOk, isLight ? -0.045 : -0.035, 1.0);
  const panel2 = stepL(panelOk, isLight ? -0.055 : 0.045, 0.95);
  const hover = stepL(panelOk, isLight ? -0.08 : 0.085, 0.95);
  const border = stepL(canvasOk, isLight ? -0.12 : 0.09, 0.85);
  const border2 = stepL(canvasOk, isLight ? -0.22 : 0.16, 0.85);
  const trackTick = stepL(canvasOk, isLight ? -0.26 : 0.2, 0.8);

  const onAccent = pickOnColor(accent, '#12110f', '#ffffff');
  const ok = ensureContrast(oklchToHex(isLight ? 0.49 : 0.72, 0.15, 150), rawPanel, 4.5);
  const warn = ensureContrast(oklchToHex(isLight ? 0.55 : 0.78, 0.15, 78), rawPanel, 4.5);
  const err = ensureContrast(oklchToHex(isLight ? 0.52 : 0.68, 0.19, 25), rawPanel, 4.5);
  const jk = ensureContrast(oklchToHex(isLight ? 0.47 : 0.74, 0.11, 245), rawPanel, 4.5);
  const jl = ensureContrast(oklchToHex(isLight ? 0.48 : 0.73, 0.14, 325), rawPanel, 4.5);

  const accentsList = Array.isArray(seed.accents) ? seed.accents.filter(x => parseHex(x)) : [];
  const a1 = accentsList[0] ? rgbToHex(...parseHex(accentsList[0])) : accent;
  const a2 = accentsList[1] ? rgbToHex(...parseHex(accentsList[1])) : warn;
  const a3 = accentsList[2] ? rgbToHex(...parseHex(accentsList[2])) : ok;
  const a4 = accentsList[3] ? rgbToHex(...parseHex(accentsList[3])) : accent2;

  return {
    '--bg': rawCanvas,
    '--bg2': bg2,
    '--rail-bg': rawRail,
    '--rail-border': railBorder,
    '--rail-text': railText,
    '--rail-muted': railMuted,
    '--panel': rawPanel,
    '--panel2': panel2,
    '--slot-bg': rawPanel,
    '--hover': hover,
    '--border': border,
    '--border2': border2,
    '--track-tick': trackTick,
    '--text': text,
    '--muted': muted,
    '--faint': faint,
    '--accent': accent,
    '--accent2': accent2,
    '--accent-weak': rgbaString(accent, isLight ? 0.11 : 0.16),
    '--on-accent': onAccent,
    '--focus-ring': `0 0 0 2px ${rgbaString(accent, isLight ? 0.24 : 0.28)}`,
    '--btn-bg': panel2,
    '--btn-border': border2,
    '--btn-text': text,
    '--input-bg': rawPanel,
    '--slot-head-bg': panel2,
    '--tabbar-bg': bg2,
    '--accent-1': a1,
    '--accent-2': a2,
    '--accent-3': a3,
    '--accent-4': a4,
    '--ok': ok,
    '--ok-weak': rgbaString(ok, isLight ? 0.11 : 0.14),
    '--warn': warn,
    '--warn-weak': rgbaString(warn, isLight ? 0.12 : 0.14),
    '--err': err,
    '--err-weak': rgbaString(err, isLight ? 0.11 : 0.14),
    '--p1': err,
    '--p2': warn,
    '--p3': accent2,
    '--p4': faint,
    '--j-k': jk,
    '--j-s': ok,
    '--j-n': warn,
    '--j-l': jl,
    '--shadow': isLight ? '0 16px 40px rgba(22,24,27,.16)' : '0 18px 48px rgba(0,0,0,.56)',
    '--bevel-hi': isLight ? 'rgba(255,255,255,.72)' : 'rgba(255,250,240,.09)',
    '--bevel-lo': isLight ? 'rgba(24,23,20,.20)' : 'rgba(0,0,0,.48)',
    '--well-shadow': isLight ? 'rgba(24,23,20,.14)' : 'rgba(0,0,0,.48)',
    '--grille-color': railIsLight ? 'rgba(24,23,20,.20)' : 'rgba(244,239,228,.22)',
  };
}

/* ---- Offline Photo Palette Extractor ---- */

export function extractSeedsFromRgbSamples(samples = []) {
  if (!samples.length) {
    return {
      light: {
        canvas: '#f2f0ea',
        rail: '#1b1d21',
        panel: '#faf9f5',
        ink: '#16181b',
        accent: '#c84214',
        accent2: '#294c73',
      },
      dark: {
        canvas: '#131518',
        rail: '#0a0b0d',
        panel: '#1a1d22',
        ink: '#f1f0ec',
        accent: '#ff6b35',
        accent2: '#6b9bd2',
      },
      swatches: ['#131518', '#f2f0ea', '#ff6b35', '#6b9bd2'],
    };
  }
  const buckets = new Map();
  for (const [r, g, b] of samples) {
    const key = `${r >> 4},${g >> 4},${b >> 4}`;
    let entry = buckets.get(key);
    if (!entry) buckets.set(key, (entry = { r: 0, g: 0, b: 0, n: 0 }));
    entry.r += r;
    entry.g += g;
    entry.b += b;
    entry.n++;
  }
  const clusters = [...buckets.values()]
    .map(c => {
      const r = Math.round(c.r / c.n);
      const g = Math.round(c.g / c.n);
      const b = Math.round(c.b / c.n);
      const ok = rgbToOklch(r, g, b);
      return { hex: rgbToHex(r, g, b), n: c.n, ...ok };
    })
    .sort((a, b) => b.n - a.n);

  const neutrals = clusters.filter(c => c.C < 0.06);
  const primaryHue = (clusters.find(c => c.C >= 0.06) || clusters[0]).H;
  const darkBase =
    neutrals.find(c => c.L >= 0.14 && c.L <= 0.27) ||
    clusters.slice().sort((a, b) => Math.abs(a.L - 0.19) - Math.abs(b.L - 0.19))[0];
  const lightBase =
    neutrals.find(c => c.L >= 0.86 && c.L <= 0.96) ||
    clusters.slice().sort((a, b) => Math.abs(a.L - 0.92) - Math.abs(b.L - 0.92))[0];

  const vivid = clusters.filter(c => c.C >= 0.07).sort((a, b) => b.C * Math.log2(b.n + 2) - a.C * Math.log2(a.n + 2));

  const mainVivid = vivid[0] || { L: 0.62, C: 0.17, H: primaryHue };
  const secondVivid = vivid.find(c => {
    const dh = Math.abs(c.H - mainVivid.H);
    return Math.min(dh, 360 - dh) > 45;
  }) || { L: 0.62, C: 0.12, H: (mainVivid.H + 195) % 360 };
  const thirdVivid = vivid.find(c => c !== mainVivid && c !== secondVivid) || {
    L: 0.68,
    C: 0.13,
    H: (mainVivid.H + 90) % 360,
  };

  const lightCanvas = oklchToHex(0.92, Math.min(0.025, lightBase.C || 0.014), darkBase.H || primaryHue);
  const lightPanel = oklchToHex(0.965, Math.min(0.015, lightBase.C || 0.009), darkBase.H || primaryHue);
  const lightRail = oklchToHex(0.2, Math.min(0.03, darkBase.C || 0.018), darkBase.H || mainVivid.H);
  const lightAccent = oklchToHex(
    clamp01(Math.min(0.56, Math.max(0.44, mainVivid.L))),
    Math.max(0.14, mainVivid.C),
    mainVivid.H,
  );
  const lightAccent2 = oklchToHex(0.47, Math.max(0.1, secondVivid.C), secondVivid.H);

  const darkCanvas = oklchToHex(0.18, Math.min(0.03, darkBase.C || 0.016), darkBase.H || mainVivid.H);
  const darkPanel = oklchToHex(0.225, Math.min(0.03, darkBase.C || 0.018), darkBase.H || mainVivid.H);
  const darkRail = oklchToHex(0.135, Math.min(0.025, darkBase.C || 0.014), darkBase.H || mainVivid.H);
  const darkAccent = oklchToHex(
    clamp01(Math.max(0.66, Math.min(0.77, mainVivid.L + 0.08))),
    Math.max(0.14, mainVivid.C),
    mainVivid.H,
  );
  const darkAccent2 = oklchToHex(0.73, Math.max(0.1, secondVivid.C), secondVivid.H);

  const thirdHex = oklchToHex(0.68, Math.max(0.12, thirdVivid.C), thirdVivid.H);
  const swatches = [
    ...new Set([darkRail, lightCanvas, mainVivid.hex, secondVivid.hex || darkAccent2, thirdHex].filter(Boolean)),
  ].slice(0, 6);

  return {
    light: {
      canvas: lightCanvas,
      rail: lightRail,
      panel: lightPanel,
      ink: oklchToHex(0.19, 0.012, darkBase.H || primaryHue),
      accent: lightAccent,
      accent2: lightAccent2,
      accents: [lightAccent, oklchToHex(0.65, 0.14, 80), oklchToHex(0.5, 0.14, 150), lightAccent2],
    },
    dark: {
      canvas: darkCanvas,
      rail: darkRail,
      panel: darkPanel,
      ink: oklchToHex(0.95, 0.01, darkBase.H || primaryHue),
      accent: darkAccent,
      accent2: darkAccent2,
      accents: [darkAccent, oklchToHex(0.78, 0.15, 82), oklchToHex(0.72, 0.15, 150), darkAccent2],
    },
    swatches,
  };
}

export async function extractSeedsFromImage(file) {
  if (!file) throw new Error('Select an image file');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = () => rej(new Error('Could not decode image'));
      el.src = url;
    });
    const maxDim = 96;
    const scale = Math.min(1, maxDim / Math.max(1, img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const samples = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] >= 180) samples.push([data[i], data[i + 1], data[i + 2]]);
    }
    return extractSeedsFromRgbSamples(samples);
  } finally {
    URL.revokeObjectURL(url);
  }
}
