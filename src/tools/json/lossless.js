/* Lossless JSON formatting. JSON.parse + JSON.stringify round numbers to doubles
   (12345678901234567890 becomes 12345678901234567000, 1e999 becomes null) and drop
   duplicate keys. This keeps every number and string exactly as written and only
   changes whitespace (and key order, when sorting). Call it on text that
   JSON.parse has already accepted. */

// Parse into { t: 'o', e: [[rawKey, key, node]] } | { t: 'a', e: [node] } | { t: 'v', raw }.
export function parseLossless(text) {
  let i = 0;
  const ws = () => {
    while (i < text.length && ' \t\n\r'.includes(text[i])) i++;
  };
  const str = () => {
    const s = i++;
    while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return text.slice(s, i);
  };
  const val = () => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      const e = [];
      ws();
      if (text[i] === '}') {
        i++;
        return { t: 'o', e };
      }
      for (;;) {
        ws();
        const raw = str();
        ws();
        i++; // ':'
        e.push([raw, JSON.parse(raw), val()]);
        ws();
        if (text[i++] === '}') return { t: 'o', e };
      }
    }
    if (c === '[') {
      i++;
      const e = [];
      ws();
      if (text[i] === ']') {
        i++;
        return { t: 'a', e };
      }
      for (;;) {
        e.push(val());
        ws();
        if (text[i++] === ']') return { t: 'a', e };
      }
    }
    if (c === '"') return { t: 'v', raw: str() };
    const s = i;
    while (i < text.length && !',]} \t\n\r'.includes(text[i])) i++;
    return { t: 'v', raw: text.slice(s, i) };
  };
  return val();
}

export function sortLossless(n) {
  if (n.t === 'a') return { t: 'a', e: n.e.map(sortLossless) };
  if (n.t === 'o')
    return {
      t: 'o',
      e: n.e.map(([r, k, v]) => [r, k, sortLossless(v)]).sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)),
    };
  return n;
}

// indent: a number of spaces, '\t', or 0 / '' for minified output.
export function stringifyLossless(n, indent) {
  const unit = typeof indent === 'number' ? ' '.repeat(indent) : indent || '';
  const out = [];
  const walk = (n, pad) => {
    if (n.t === 'v') {
      out.push(n.raw);
      return;
    }
    const [open, close] = n.t === 'o' ? ['{', '}'] : ['[', ']'];
    if (!n.e.length) {
      out.push(open + close);
      return;
    }
    const inner = pad + unit,
      nl = unit ? '\n' : '';
    out.push(open);
    n.e.forEach((x, k) => {
      if (k) out.push(',');
      out.push(nl + inner);
      if (n.t === 'o') {
        out.push(x[0] + (unit ? ': ' : ':'));
        walk(x[2], inner);
      } else walk(x, inner);
    });
    out.push(nl + pad + close);
  };
  walk(n, '');
  return out.join('');
}

// Numbers JSON.parse can't represent exactly: integers beyond ±2^53, and values that overflow to Infinity.
export function inexactNumbers(text) {
  const found = [];
  const re = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  for (const [m] of text.matchAll(re)) {
    if (m[0] === '"') continue;
    const n = Number(m);
    if (!Number.isFinite(n) || (/^-?\d+$/.test(m) && !Number.isSafeInteger(n))) found.push(m);
    if (found.length >= 20) break;
  }
  return found;
}
