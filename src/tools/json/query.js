/* =============================================================================
   JSON query: a JSONPath subset that also reads the jq paths people type.
   Works on the lossless nodes from lossless.js, so matches keep their numbers
   exactly as written.

     $  or  .            the whole document
     .key  ['key']  ["key"]   a key (.key needs a plain identifier)
     [0]  [-1]           an array item, counting from the end when negative
     [1:3]  [:2]  [-2:]  a slice
     [*]  []  .*         every item or value
     ..key  ..*          that key (or everything) at any depth
     [?(@.age > 30)]     items where a condition holds: == != > < >= <= =~ (regex),
     [?(@.tags)]         or just "exists and is truthy". jq style [?@.age > 30] also works.
     | length  | keys    after a path: count, or the keys of an object

   query(node, path) → { nodes: [node], multi: boolean, paths: [[key|index]] }
   Pure: no DOM.
   ============================================================================= */

const value = n => (n.t === 'v' ? JSON.parse(n.raw) : n.t === 'a' ? n.e.map(value) : obj(n));
const obj = n => {
  const o = {};
  n.e.forEach(([, k, v]) => Object.defineProperty(o, k, { value: value(v), enumerable: true, writable: true }));
  return o;
};
export const toValue = value;

// --- tokenizer ---------------------------------------------------------------
function parse(src) {
  let s = src.trim(),
    pipe = null;
  const pm = /\|\s*(length|keys)\s*$/.exec(s);
  if (pm) {
    pipe = pm[1];
    s = s.slice(0, pm.index).trim();
  }
  let i = 0;
  if (s[0] === '$') i = 1;
  const steps = [];
  const err = m => {
    throw new Error(`${m} at position ${i + 1}`);
  };
  const ident = () => {
    const m = /^[A-Za-z_$][\w$-]*/.exec(s.slice(i));
    if (!m) err('Expected a key name');
    i += m[0].length;
    return m[0];
  };
  while (i < s.length) {
    if (s.startsWith('..', i)) {
      i += 2;
      if (s[i] === '*') {
        i++;
        steps.push({ k: 'deep', key: null });
      } else if (s[i] === '[') steps.push({ k: 'deep', key: null, bracket: true });
      else steps.push({ k: 'deep', key: ident() });
      continue;
    }
    if (s[i] === '.') {
      i++;
      if (i >= s.length) break; // "." alone is the whole document
      if (s[i] === '*') {
        i++;
        steps.push({ k: 'all' });
      } else if (s[i] === '[') continue;
      else steps.push({ k: 'key', key: ident() });
      continue;
    }
    if (s[i] === '[') {
      const close = findClose(s, i);
      if (close < 0) err('Missing "]"');
      const inner = s.slice(i + 1, close).trim();
      i = close + 1;
      steps.push(bracket(inner, err));
      continue;
    }
    if (/\s/.test(s[i])) {
      i++;
      continue;
    }
    if (!steps.length && /[A-Za-z_]/.test(s[i])) {
      steps.push({ k: 'key', key: ident() }); // "items[0]" without the leading dot
      continue;
    }
    err(`Unexpected "${s[i]}"`);
  }
  // "..[0]" style: a deep step followed by a bracket applies the bracket at every depth
  for (let j = 0; j < steps.length; j++)
    if (steps[j].bracket) {
      steps[j] = { k: 'deep', key: null, then: steps[j + 1] };
      steps.splice(j + 1, 1);
    }
  return { steps, pipe };
}
function findClose(s, i) {
  let depth = 0,
    q = null;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (q) {
      if (c === '\\') j++;
      else if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) return j;
  }
  return -1;
}
function bracket(inner, err) {
  if (inner === '' || inner === '*') return { k: 'all' };
  if (/^-?\d+$/.test(inner)) return { k: 'index', n: +inner };
  const sl = /^(-?\d*)\s*:\s*(-?\d*)$/.exec(inner);
  if (sl) return { k: 'slice', a: sl[1] === '' ? null : +sl[1], b: sl[2] === '' ? null : +sl[2] };
  const q = /^(['"])((?:\\.|(?!\1).)*)\1$/.exec(inner);
  if (q) return { k: 'key', key: q[1] === '"' ? JSON.parse('"' + q[2] + '"') : q[2].replace(/\\(.)/g, '$1') };
  if (inner[0] === '?') {
    let f = inner.slice(1).trim();
    if (f[0] === '(' && f[f.length - 1] === ')') f = f.slice(1, -1).trim();
    return { k: 'filter', test: condition(f, err) };
  }
  // ['a','b'] or [0,2]: several keys / indexes
  if (inner.includes(',')) return { k: 'union', parts: inner.split(',').map(p => bracket(p.trim(), err)) };
  err(`Can't read "[${inner}]"`);
}
function condition(f, err) {
  const m = /^@((?:\.[A-Za-z_$][\w$-]*|\[[^\]]+\])*)\s*(?:(==|!=|>=|<=|>|<|=~)\s*(.+))?$/.exec(f);
  if (!m) err(`Can't read the filter "${f}". Try ?(@.price > 10)`);
  const sub = parse('$' + m[1]).steps,
    op = m[2];
  let rhs = m[3] && m[3].trim();
  if (op === '=~') {
    const rm = /^\/(.*)\/([a-z]*)$/.exec(rhs);
    rhs = rm ? new RegExp(rm[1], rm[2]) : new RegExp(rhs.replace(/^["']|["']$/g, ''));
  } else if (rhs != null) {
    if (/^'.*'$/.test(rhs)) rhs = rhs.slice(1, -1);
    else
      try {
        rhs = JSON.parse(rhs);
      } catch (e) {
        err(`The value "${rhs}" should be a number, true/false/null or a "quoted string"`);
      }
  }
  return node => {
    const hits = run(node, sub);
    if (!hits.length) return op === '!=';
    const v = value(hits[0].n);
    switch (op) {
      case undefined:
        return !!v && !(Array.isArray(v) && !v.length);
      case '==':
        return JSON.stringify(v) === JSON.stringify(rhs);
      case '!=':
        return JSON.stringify(v) !== JSON.stringify(rhs);
      case '>':
        return v > rhs;
      case '<':
        return v < rhs;
      case '>=':
        return v >= rhs;
      case '<=':
        return v <= rhs;
      case '=~':
        return typeof v === 'string' && rhs.test(v);
    }
    return false;
  };
}

// --- evaluation ---------------------------------------------------------------
const kids = n => (n.t === 'o' ? n.e.map(([, k, v]) => [k, v]) : n.t === 'a' ? n.e.map((v, i) => [i, v]) : []);
function step(cur, st) {
  const out = [];
  for (const { n, p } of cur) {
    const add = (k, v) => out.push({ n: v, p: p.concat(k) });
    switch (st.k) {
      case 'key':
        if (n.t === 'o') {
          // the last of duplicate keys wins, like JSON.parse
          for (let j = n.e.length - 1; j >= 0; j--)
            if (n.e[j][1] === st.key) {
              add(st.key, n.e[j][2]);
              break;
            }
        }
        break;
      case 'index':
        if (n.t === 'a') {
          const j = st.n < 0 ? n.e.length + st.n : st.n;
          if (n.e[j]) add(j, n.e[j]);
        }
        break;
      case 'slice':
        if (n.t === 'a') {
          const L = n.e.length,
            norm = x => (x < 0 ? Math.max(0, L + x) : Math.min(L, x));
          for (let j = st.a == null ? 0 : norm(st.a), b = st.b == null ? L : norm(st.b); j < b; j++) add(j, n.e[j]);
        }
        break;
      case 'all':
        kids(n).forEach(([k, v]) => add(k, v));
        break;
      case 'union':
        st.parts.forEach(part => out.push(...step([{ n, p }], part)));
        break;
      case 'filter':
        kids(n).forEach(([k, v]) => st.test(v) && add(k, v));
        break;
      case 'deep': {
        const walk = (x, path) => {
          const here = [{ n: x, p: path }];
          if (st.then) out.push(...step(here, st.then));
          else if (st.key == null) kids(x).forEach(([k, v]) => out.push({ n: v, p: path.concat(k) }));
          else out.push(...step(here, { k: 'key', key: st.key }));
          kids(x).forEach(([k, v]) => walk(v, path.concat(k)));
        };
        walk(n, p);
        break;
      }
    }
  }
  return out;
}
function run(root, steps) {
  let cur = [{ n: root, p: [] }];
  for (const st of steps) cur = step(cur, st);
  return cur;
}

export function query(root, src) {
  const { steps, pipe } = parse(src || '$');
  const multi = steps.some(s => s.k !== 'key' && s.k !== 'index');
  let hits = run(root, steps);
  const paths = hits.map(h => h.p);
  let nodes = hits.map(h => h.n);
  if (pipe) {
    const one = n =>
      pipe === 'length'
        ? { t: 'v', raw: String(n.t === 'v' ? (typeof value(n) === 'string' ? value(n).length : 0) : n.e.length) }
        : {
            t: 'a',
            e:
              n.t === 'o'
                ? n.e.map(([raw]) => ({ t: 'v', raw }))
                : n.t === 'a'
                  ? n.e.map((_, i) => ({ t: 'v', raw: String(i) }))
                  : [],
          };
    nodes = nodes.map(one);
  }
  return { nodes, multi, paths };
}

// --- paths ---------------------------------------------------------------------
const IDENT = /^[A-Za-z_$][\w$]*$/;
/** A path as JSONPath ($.a[0]), jq (.a[0]) or JavaScript (data.a[0]). */
export function formatPath(p, style = 'jsonpath') {
  const root = style === 'jq' ? '' : style === 'js' ? 'data' : '$';
  const s = p
    .map(k =>
      typeof k === 'number'
        ? `[${k}]`
        : IDENT.test(k)
          ? '.' + k
          : style === 'jsonpath'
            ? `['${k.replace(/['\\]/g, '\\$&')}']`
            : `[${JSON.stringify(k)}]`,
    )
    .join('');
  return root + s || '.';
}
