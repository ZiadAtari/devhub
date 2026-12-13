/* =============================================================================
   SHARED GUARDS & VALIDATION PRIMITIVES (Pure, zero DOM imports)
   ============================================================================= */

export const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
export const HEX3_OR_6_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
export const HEX_ANY_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
export const UNSAFE_CSS_VALUE_RE = /[;{}<>]|url\s*\(|expression\s*\(|@import/i;

export const isObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const clamp = (n, lo, hi) => (n < lo ? lo : n > hi ? hi : n);
export const round = (n, d = 2) => Number(Number(n).toFixed(d));

export const clampNum = (v, min, max, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
};

export function isSafeCssValue(v, maxLen = 300) {
  const s = typeof v === 'string' ? v.trim() : '';
  return Boolean(s) && s.length <= maxLen && !UNSAFE_CSS_VALUE_RE.test(s);
}

/** Validate a full `<svg>` asset document (no scripts, event handlers, or external refs). */
export function isSafeSvgDocument(text) {
  if (typeof text !== 'string' || !/<svg[\s>]/i.test(text)) return false;
  if (/<script|<foreignObject|<iframe|<object|<embed|javascript:|\bon[a-z]+\s*=|@import/i.test(text)) return false;
  const refs = text.match(/(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi) || [];
  for (const r of refs) {
    const v = r.replace(/^[^=]*=\s*["']|["']$/g, '');
    if (!v.startsWith('#') && !/^data:image\/(png|jpeg|webp|avif|gif);base64,/.test(v)) return false;
  }
  const urls = text.match(/url\(\s*['"]?([^)'"]*)/gi) || [];
  return urls.every(u => /url\(\s*['"]?#/.test(u));
}

const DEFAULT_SVG_ICON_TAGS = new Set(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse']);

/** Validate inline SVG shape markup for tool icons. */
export function isSafeSvgFragment(text, allowedTags = DEFAULT_SVG_ICON_TAGS, maxLen = 4096) {
  if (typeof text !== 'string') return { ok: false, error: 'Custom SVG icon must be a string' };
  if (text.length > maxLen) return { ok: false, error: 'Custom SVG icon exceeds 4 KB limit' };
  if (/<!--|on[a-z]+\s*=|javascript:|data:|style\s*=|href\s*=|xlink:href\s*=/i.test(text)) {
    return { ok: false, error: 'Unsafe attributes or scripts are not allowed in custom SVG icons' };
  }
  const tags = [...text.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9:-]*)/g)].map(m => m[1].toLowerCase());
  if (!tags.length || tags.some(t => !allowedTags.has(t))) {
    return {
      ok: false,
      error: 'Custom SVG icons may only contain basic shape tags (<path>, <circle>, <rect>, etc.)',
    };
  }
  return { ok: true };
}
