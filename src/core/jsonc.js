/* =============================================================================
   JSONC: JSON with comments and trailing commas (tsconfig, VS Code settings),
   plus a duplicate-key finder (JSON.parse silently keeps the last one).
   ============================================================================= */

/** Remove // and /* *\/ comments and trailing commas, keeping strings and line numbers intact. */
export function stripJsonc(text) {
  let out = '',
    i = 0,
    inStr = false;
  const s = String(text).replace(/^﻿/, '');
  while (i < s.length) {
    const c = s[i],
      n = s[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\') {
        out += n || '';
        i += 2;
        continue;
      }
      if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      i++;
      continue;
    }
    if (c === '/' && n === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) {
        if (s[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  // trailing commas before } or ], outside strings only ("a,]" is a value, not a trailing comma)
  let res = '';
  inStr = false;
  for (let j = 0; j < out.length; j++) {
    const c = out[j];
    if (inStr) {
      res += c;
      if (c === '\\') {
        res += out[++j] || '';
      } else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === ',') {
      let k = j + 1;
      while (/\s/.test(out[k] || '')) k++;
      if (out[k] === '}' || out[k] === ']') continue;
    }
    res += c;
  }
  return res;
}
export function parseJsonc(text) {
  return JSON.parse(stripJsonc(text));
}

/** Line and column of a JSON.parse error, when the engine reports a position. */
export function errorPos(text, err) {
  const m = /position (\d+)/.exec((err && err.message) || ''),
    lc = /line (\d+) column (\d+)/.exec((err && err.message) || '');
  if (lc) return { line: +lc[1], col: +lc[2] };
  if (!m) return null;
  const before = String(text).slice(0, +m[1]).split('\n');
  return { line: before.length, col: before[before.length - 1].length + 1 };
}

/** Keys that appear twice in the same object: [{ path, key, line }]. Works on plain JSON (strip JSONC first). */
export function duplicateKeys(text) {
  const s = String(text),
    dups = [],
    stack = [];
  let i = 0,
    line = 1,
    pendingKey = null;
  const top = () => stack[stack.length - 1];
  while (i < s.length) {
    const c = s[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === '"') {
      let j = i + 1,
        str = '';
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\') {
          str += s[j] + s[j + 1];
          j += 2;
          continue;
        }
        if (s[j] === '\n') line++;
        str += s[j++];
      }
      let k = j + 1;
      while (/\s/.test(s[k] || '')) {
        if (s[k] === '\n') line++;
        k++;
      }
      const t = top();
      if (s[k] === ':' && t && t.type === '{') {
        let key;
        try {
          key = JSON.parse('"' + str + '"');
        } catch (e) {
          key = str;
        }
        if (t.keys.has(key)) dups.push({ path: t.path.join('.'), key, line });
        t.keys.add(key);
        pendingKey = key;
      }
      i = k;
      continue;
    }
    if (c === '{' || c === '[') {
      const t = top(),
        name = t ? (t.type === '{' ? pendingKey : '[]') : null;
      stack.push({ type: c, keys: new Set(), path: t ? t.path.concat(name == null ? [] : [name]) : [] });
      pendingKey = null;
    } else if (c === '}' || c === ']') stack.pop();
    i++;
  }
  return dups;
}
