/* Pure Schema v1 theme validator (no DOM dependencies, safe for Node CLI/tests). */
export const THEME_SCHEMA_VERSION = 1;

export const ALLOWED_TOKENS = [
  '--bg',
  '--bg2',
  '--panel',
  '--panel2',
  '--hover',
  '--border',
  '--border2',
  '--text',
  '--muted',
  '--faint',
  '--accent',
  '--accent2',
  '--accent-weak',
  '--on-accent',
  '--ok',
  '--ok-weak',
  '--warn',
  '--warn-weak',
  '--err',
  '--err-weak',
  '--p1',
  '--p2',
  '--p3',
  '--p4',
  '--j-k',
  '--j-s',
  '--j-n',
  '--j-l',
  '--radius',
  '--mono',
  '--sans',
  '--shadow',
];

const ALLOWED_SET = new Set(ALLOWED_TOKENS);
const ID_RE = /^[a-z0-9-]+$/;
const UNSAFE_CSS_RE = /[;{}<>]|url\s*\(|expression\s*\(|@import/i;

export function validateTheme(raw) {
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: 'Theme is not valid JSON: ' + e.message };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, error: 'Theme must be a JSON object' };
  }
  if (obj.schemaVersion !== THEME_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported theme schemaVersion (expected ${THEME_SCHEMA_VERSION})` };
  }
  if (typeof obj.id !== 'string' || !ID_RE.test(obj.id)) {
    return { ok: false, error: 'Theme id must match /^[a-z0-9-]+$/' };
  }
  if (typeof obj.name !== 'string' || !obj.name.trim()) {
    return { ok: false, error: 'Theme requires a non-empty name' };
  }
  if (obj.colorScheme !== 'dark' && obj.colorScheme !== 'light') {
    return { ok: false, error: 'Theme colorScheme must be "dark" or "light"' };
  }
  if (!obj.tokens || typeof obj.tokens !== 'object' || Array.isArray(obj.tokens)) {
    return { ok: false, error: 'Theme requires a tokens object' };
  }
  const cleanTokens = {};
  for (const [k, v] of Object.entries(obj.tokens)) {
    if (!ALLOWED_SET.has(k)) {
      return { ok: false, error: `Disallowed CSS token "${k}"` };
    }
    if (typeof v !== 'string' || !v.trim() || v.length > 300 || UNSAFE_CSS_RE.test(v)) {
      return { ok: false, error: `Unsafe or invalid value for token "${k}"` };
    }
    cleanTokens[k] = v.trim();
  }
  return {
    ok: true,
    theme: {
      schemaVersion: THEME_SCHEMA_VERSION,
      id: obj.id,
      name: obj.name.trim(),
      colorScheme: obj.colorScheme,
      tokens: cleanTokens,
    },
  };
}
