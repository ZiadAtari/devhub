/* =============================================================================
   SEMVER: parse versions and npm ranges, test them, and explain them in words.
   Follows node-semver's rules (the ones npm uses): ^ ~ x-ranges, hyphen ranges,
   || sets, and the prerelease rule. Pure: no DOM. Used by several Node tools.
   ============================================================================= */

const NUM = '0|[1-9]\\d*';
const PRE = '(?:-([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?';
const BUILD = '(?:\\+([0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*))?';
// strict prerelease: numeric identifiers have no leading zeros (1.2.3-01 is invalid), as in node-semver
const PRE_ID = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
const FULL = new RegExp(`^v?(${NUM})\\.(${NUM})\\.(${NUM})(?:-(${PRE_ID}(?:\\.${PRE_ID})*))?${BUILD}$`);
const LOOSE = new RegExp(`^[v=\\s]*(\\d+)\\.(\\d+)\\.(\\d+)${PRE}${BUILD}$`);
// a partial version inside a range: 1, 1.2, 1.2.x, *, 1.2.3-beta
// no leading zeros (01.2.3 is not a version), as in node-semver
const PARTIAL =
  /^v?(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*])(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-.]+)?)?)?$/;

export function parse(v, loose) {
  if (v && typeof v === 'object' && 'major' in v) return v;
  const m = (loose ? LOOSE : FULL).exec(String(v == null ? '' : v).trim());
  if (!m || [m[1], m[2], m[3]].some(n => +n > Number.MAX_SAFE_INTEGER)) return null;
  return {
    major: +m[1],
    minor: +m[2],
    patch: +m[3],
    pre: m[4] ? m[4].split('.') : [],
    build: m[5] || '',
    raw: String(v).trim(),
  };
}
export const valid = v => !!parse(v);
export const fmt = v => `${v.major}.${v.minor}.${v.patch}${v.pre.length ? '-' + v.pre.join('.') : ''}`;
const mk = (major, minor, patch, pre = []) => ({ major, minor, patch, pre, build: '' });

function cmpId(a, b) {
  const an = /^\d+$/.test(a),
    bn = /^\d+$/.test(b);
  if (an && bn) return Math.sign(+a - +b);
  if (an) return -1;
  if (bn) return 1; // numeric identifiers sort before alphanumeric
  return a < b ? -1 : a > b ? 1 : 0;
}
export function compare(a, b) {
  a = parse(a, true);
  b = parse(b, true);
  if (!a || !b) throw new Error('Not a version');
  for (const k of ['major', 'minor', 'patch']) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
  if (!a.pre.length && !b.pre.length) return 0;
  if (!a.pre.length) return 1; // 1.0.0 > 1.0.0-beta
  if (!b.pre.length) return -1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    if (a.pre[i] === undefined) return -1;
    if (b.pre[i] === undefined) return 1;
    const c = cmpId(a.pre[i], b.pre[i]);
    if (c) return c;
  }
  return 0;
}
export const sort = list => list.slice().sort(compare);

/* ---- ranges ---- */
// What a spec in package.json is when it isn't a semver range.
export function specKind(spec) {
  const s = String(spec == null ? '' : spec).trim();
  if (/^npm:/.test(s)) return 'alias';
  if (/^workspace:/.test(s)) return 'workspace';
  if (/^(file|link|portal):/.test(s) || /^\.{0,2}\//.test(s) || /^~\//.test(s)) return 'file';
  if (
    /^(git(\+\w+)?|github|gitlab|bitbucket|gist):/.test(s) ||
    /\.git(#.*)?$/.test(s) ||
    /^[\w.-]+\/[\w.-]+(#.*)?$/.test(s)
  )
    return 'git';
  if (/^https?:\/\//.test(s)) return 'url';
  if (/^catalog:/.test(s)) return 'catalog';
  if (!s || s === '*' || s === 'x' || s === 'X') return 'range';
  if (/^[a-z][\w.-]*$/i.test(s) && !/^v?\d/.test(s) && !/^[xX*]$/.test(s)) return 'tag';
  return parseRange(s) ? 'range' : 'invalid';
}

const isX = p => p === undefined || /^[xX*]$/.test(p);
// One comparator token (">=1.2", "^1.x", "~1.2.3-beta", "1.2", "*") to an array of {op, v}.
function desugar(tok) {
  const m = /^(\^|~>?|>=|<=|>|<|=)?\s*(.*)$/.exec(tok);
  let op = m[1] || '',
    p = PARTIAL.exec(m[2]);
  if (!p) return null;
  const [, a, b, c, pre] = p;
  const M = isX(a) ? null : +a,
    mi = isX(b) ? null : +b,
    pa = isX(c) ? null : +c,
    pr = pre ? pre.split('.') : [];
  const any = [{ op: '>=', v: mk(0, 0, 0), z: 1 }];
  if (op === '~>') op = '~';
  if (op === '^') {
    if (M === null) return any;
    if (mi === null)
      return [
        { op: '>=', v: mk(M, 0, 0), z: 1 },
        { op: '<', v: mk(M + 1, 0, 0, ['0']) },
      ];
    if (pa === null)
      return M === 0
        ? [
            { op: '>=', v: mk(0, mi, 0), z: 1 },
            { op: '<', v: mk(0, mi + 1, 0, ['0']) },
          ]
        : [
            { op: '>=', v: mk(M, mi, 0), z: 1 },
            { op: '<', v: mk(M + 1, 0, 0, ['0']) },
          ];
    const lo = { op: '>=', v: mk(M, mi, pa, pr) };
    if (M > 0) return [lo, { op: '<', v: mk(M + 1, 0, 0, ['0']) }];
    if (mi > 0) return [lo, { op: '<', v: mk(0, mi + 1, 0, ['0']) }];
    return [lo, { op: '<', v: mk(0, 0, pa + 1, ['0']) }];
  }
  if (op === '~') {
    if (M === null) return any;
    if (mi === null)
      return [
        { op: '>=', v: mk(M, 0, 0), z: 1 },
        { op: '<', v: mk(M + 1, 0, 0, ['0']) },
      ];
    return [
      { op: '>=', v: mk(M, mi, pa === null ? 0 : pa, pa === null ? [] : pr), z: pa === null ? 1 : 0 },
      { op: '<', v: mk(M, mi + 1, 0, ['0']) },
    ];
  }
  // plain / = / comparison operators
  if (M === null) return op === '<' || op === '>' ? [{ op: '<', v: mk(0, 0, 0, ['0']) }] : any;
  if (mi === null || pa === null) {
    // partial version
    const lo = mi === null ? mk(M, 0, 0) : mk(M, mi, 0);
    const hi = mi === null ? mk(M + 1, 0, 0, ['0']) : mk(M, mi + 1, 0, ['0']);
    if (op === '' || op === '=')
      return [
        { op: '>=', v: lo, z: 1 },
        { op: '<', v: hi },
      ];
    if (op === '>') return [{ op: '>=', v: mi === null ? mk(M + 1, 0, 0) : mk(M, mi + 1, 0), z: 1 }];
    if (op === '>=') return [{ op: '>=', v: lo, z: 1 }];
    if (op === '<') return [{ op: '<', v: mk(lo.major, lo.minor, 0, ['0']) }];
    if (op === '<=') return [{ op: '<', v: hi }];
  }
  return [{ op: op || '=', v: mk(M, mi, pa, pr) }];
}

// "1.2.3 - 2.x" → comparators
function hyphen(a, b) {
  const lo = desugar(a),
    hp = PARTIAL.exec(b);
  if (!lo || !hp) return null;
  const from = /^[xX*]$/.test(a) ? [] : [{ op: '>=', v: lo[0].v, z: lo[0].v.pre.length ? 0 : 1 }];
  const [, M, mi, pa, pre] = hp;
  let to;
  if (isX(M)) to = [];
  else if (isX(mi)) to = [{ op: '<', v: mk(+M + 1, 0, 0, ['0']) }];
  else if (isX(pa)) to = [{ op: '<', v: mk(+M, +mi + 1, 0, ['0']) }];
  else to = [{ op: '<=', v: mk(+M, +mi, +pa, pre ? pre.split('.') : []) }];
  return from.concat(to);
}

/** Parse a range into OR-sets of AND-comparators. Returns null when it isn't a valid range. */
export function parseRange(range) {
  const sets = [];
  const src = String(range == null ? '' : range).trim();
  for (let part of src.split('||')) {
    part = part.trim().replace(/(\^|~>?|>=|<=|>|<|=)\s+/g, '$1'); // ">= 1.2" → ">=1.2"
    let comps = [];
    const h = /^(\S+)\s+-\s+(\S+)$/.exec(part);
    if (h) {
      comps = hyphen(h[1], h[2]);
      if (!comps) return null;
    } else if (!part) comps = [{ op: '>=', v: mk(0, 0, 0) }];
    else {
      for (const tok of part.split(/\s+/)) {
        const d = desugar(tok);
        if (!d) return null;
        comps.push(...d);
      }
    }
    sets.push(comps.length ? comps : [{ op: '>=', v: mk(0, 0, 0), z: 1 }]);
  }
  // like npm: an "any version" set swallows the others, and "<0.0.0-0" (matches nothing) is dropped
  const isAny = s =>
    s.length === 1 && s[0].op === '>=' && !s[0].v.major && !s[0].v.minor && !s[0].v.patch && !s[0].v.pre.length;
  const isNull = s =>
    s.length === 1 && s[0].op === '<' && !s[0].v.major && !s[0].v.minor && !s[0].v.patch && s[0].v.pre[0] === '0';
  if (sets.length > 1) {
    const kept = sets.filter(s => !isNull(s)),
      any = kept.find(isAny);
    return any ? [any] : kept.length ? kept : [sets[0]];
  }
  return sets.length ? sets : null;
}
export const validRange = r => !!parseRange(r);

function testComp(v, c, includePre) {
  // with includePrerelease, lower bounds that npm wrote as x.y.z-0 also take prereleases of that version
  const x = compare(v, includePre && c.z ? mk(c.v.major, c.v.minor, c.v.patch, ['0']) : c.v);
  switch (c.op) {
    case '=':
      return x === 0;
    case '>':
      return x > 0;
    case '>=':
      return x >= 0;
    case '<':
      return x < 0;
    case '<=':
      return x <= 0;
  }
  return false;
}
function testSet(v, set, includePre) {
  if (!set.every(c => testComp(v, c, includePre))) return false;
  if (v.pre.length && !includePre) {
    // npm only lets a prerelease match if a comparator in the same set names the same major.minor.patch with a prerelease
    return set.some(
      c =>
        c.v.pre.length &&
        !(c.v.pre.length === 1 && c.v.pre[0] === '0' && c.op === '<') &&
        c.v.major === v.major &&
        c.v.minor === v.minor &&
        c.v.patch === v.patch,
    );
  }
  return true;
}
/** Does version v satisfy range? Returns { ok, why } where why explains a prerelease rejection. */
export function check(v, range, includePre) {
  const pv = parse(v, true),
    sets = typeof range === 'string' ? parseRange(range) : range;
  if (!pv || !sets) return { ok: false, why: !pv ? 'not a version' : 'not a range' };
  const ok = sets.some(s => testSet(pv, s, includePre));
  if (!ok && pv.pre.length && !includePre && sets.some(s => s.every(c => testComp(pv, c))))
    return { ok: false, why: 'prerelease' };
  return { ok, why: '' };
}
export const satisfies = (v, range, includePre) => check(v, range, includePre).ok;
export function maxSatisfying(list, range, includePre) {
  return sort(list.filter(v => parse(v, true) && satisfies(v, range, includePre))).pop() || null;
}
export function minVersion(range) {
  const sets = parseRange(range);
  if (!sets) return null;
  let best = null;
  for (const s of sets) {
    const lo = s
      .filter(c => c.op === '>=' || c.op === '=' || c.op === '>')
      .map(c =>
        c.op !== '>'
          ? c.v
          : c.v.pre.length
            ? mk(c.v.major, c.v.minor, c.v.patch, c.v.pre.concat(['0']))
            : mk(c.v.major, c.v.minor, c.v.patch + 1),
      );
    const cand = lo.length ? lo.sort(compare).pop() : mk(0, 0, 0);
    if (testSet(cand, s, true) && (!best || compare(cand, best) < 0)) best = cand;
  }
  return best;
}

/* ---- explain ---- */
const show = v => (v.pre.length === 1 && v.pre[0] === '0' ? `${v.major}.${v.minor}.${v.patch}` : fmt(v));
export const compString = set => set.map(c => (c.op === '=' ? '' : c.op) + show(c.v)).join(' ');
/** Normalised form, like `semver.validRange`: ">=1.2.3 <2.0.0 || >=3.0.0". */
export const normalize = range => {
  const s = parseRange(range);
  return s ? s.map(compString).join(' || ') : null;
};

/** Plain-words description of one AND-set. */
export function describeSet(set) {
  // tightest bounds: highest lower and lowest upper (on a tie, > beats >= and < beats <=)
  const lo = set.reduce(
    (a, c) =>
      (c.op === '>=' || c.op === '>') && (!a || compare(c.v, a.v) > 0 || (!compare(c.v, a.v) && c.op === '>')) ? c : a,
    null,
  );
  const hi = set.reduce(
      (a, c) =>
        (c.op === '<' || c.op === '<=') && (!a || compare(c.v, a.v) < 0 || (!compare(c.v, a.v) && c.op === '<'))
          ? c
          : a,
      null,
    ),
    eq = set.find(c => c.op === '=');
  if (eq && set.length === 1) return `exactly ${fmt(eq.v)}`;
  if (lo && !hi && lo.op === '>=' && !lo.v.major && !lo.v.minor && !lo.v.patch && !lo.v.pre.length)
    return 'any version';
  const parts = [];
  if (lo) parts.push(`${lo.op === '>' ? 'above' : 'at least'} ${show(lo.v)}`);
  if (hi) parts.push(`${hi.op === '<=' ? 'up to and including' : 'below'} ${show(hi.v)}`);
  let s = parts.join(', ') || compString(set);
  if (lo && hi && hi.op === '<' && hi.v.pre[0] === '0') {
    if (lo.v.major === hi.v.major - 1 && !hi.v.minor && !hi.v.patch)
      s += lo.v.major === 0 ? ' (any 0.x release)' : ` (minor and patch updates within ${lo.v.major}.x)`;
    else if (lo.v.major === hi.v.major && lo.v.minor === hi.v.minor - 1 && !hi.v.patch)
      s += ` (patch updates within ${lo.v.major}.${lo.v.minor}.x)`;
    else if (lo.v.major === hi.v.major && lo.v.minor === hi.v.minor && lo.v.patch === hi.v.patch - 1)
      s += ' (this version only)';
  }
  if (!hi && lo) s += ' (no upper bound: future major versions too)';
  return s;
}
export function describe(range) {
  const k = specKind(range);
  if (k !== 'range')
    return {
      alias: 'an npm alias to another package',
      workspace: 'a package from this workspace',
      file: 'a local folder or tarball',
      git: 'a git repository',
      url: 'a tarball URL',
      tag: `the "${range}" dist-tag (whatever it points to at install time)`,
      catalog: 'a version from the pnpm catalog',
      invalid: 'not a valid range',
    }[k];
  const sets = parseRange(range);
  return sets.map(describeSet).join(', or ');
}
/** Is the range open-ended (no upper bound in some set)? */
export const unbounded = range => {
  const s = parseRange(range);
  return !!s && s.some(set => !set.some(c => c.op === '<' || c.op === '<=' || c.op === '='));
};
export const isExact = range =>
  !!parseRange(range) &&
  parseRange(range).length === 1 &&
  parseRange(range)[0].length === 1 &&
  parseRange(range)[0][0].op === '=';

// Without an id the prerelease is just a number, like `npm version prepatch` (1.2.3 -> 1.2.4-0).
export function inc(v, what, id) {
  v = parse(v, true);
  if (!v) return null;
  const { major: M, minor: m, patch: p, pre } = v,
    P = id ? [id, '0'] : ['0'];
  switch (what) {
    case 'major':
      return fmt(mk(m === 0 && p === 0 && pre.length ? M : M + 1, 0, 0));
    case 'minor':
      return fmt(mk(M, p === 0 && pre.length ? m : m + 1, 0));
    case 'patch':
      return fmt(mk(M, m, pre.length ? p : p + 1));
    case 'premajor':
      return fmt(mk(M + 1, 0, 0, P));
    case 'preminor':
      return fmt(mk(M, m + 1, 0, P));
    case 'prepatch':
      return fmt(mk(M, m, p + 1, P));
    case 'prerelease': {
      if (!pre.length) return fmt(mk(M, m, p + 1, P));
      if (id && pre[0] !== id) return fmt(mk(M, m, p, P)); // like npm: 1.0.0-rc.1 --preid beta -> 1.0.0-beta.0
      const q = pre.slice(),
        last = q.length - 1;
      if (/^\d+$/.test(q[last])) q[last] = String(+q[last] + 1);
      else q.push('0');
      return fmt(mk(M, m, p, q));
    }
  }
  return null;
}
