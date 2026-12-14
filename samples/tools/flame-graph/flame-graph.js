// ╔══════════════════════════════════════════════════════════════════════╗
// ║  FLAME GRAPH: paste a CPU profile, find where the time goes.         ║
// ║  A DevHub script tool: a live 2D canvas in the sandboxed Worker.     ║
// ║                                                                      ║
// ║  Reads   collapsed stacks (a;b;c 42), Chrome/Node .cpuprofile,       ║
// ║          Chrome Performance traces (ProfileChunk), trace events (X)  ║
// ║  Mouse   click a frame to zoom · wheel zooms · drag pans             ║
// ║  Keys    / search · Esc back out · 0 reset · F flip flame/icicle     ║
// ║          Ctrl+C copy the stack under the cursor · Ctrl+S save PNG    ║
// ╚══════════════════════════════════════════════════════════════════════╝
const W = 1280;
const H = 800;
const SIDE = 300; // right-hand sidebar
const TOP = 92; // header + breadcrumb
const ROW = 20;

// ---------------------------------------------------------------- theme
const T = {
  dark: true,
  bg: '#101217',
  panel: '#171a21',
  panel2: '#1e222b',
  line: '#2a2f3a',
  text: '#e8eaf0',
  muted: '#9aa1b2',
  faint: '#646b7d',
  accent: '#7c6cff',
  onAccent: '#ffffff',
  ok: '#3ecf8e',
  warn: '#f5a524',
  err: '#ff5d5d',
  radius: 10,
  radiusSm: 6,
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  mono: 'ui-monospace, Consolas, monospace',
  key: '',
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const hexRgb = h => {
  const n = parseInt(String(h).slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a, b, k) => {
  const A = hexRgb(a);
  const B = hexRgb(b);
  return (
    '#' +
    A.map((v, i) =>
      Math.round(v + (B[i] - v) * k)
        .toString(16)
        .padStart(2, '0'),
    ).join('')
  );
};
const alpha = (h, a) => {
  const [r, g, b] = hexRgb(h);
  return `rgba(${r},${g},${b},${a})`;
};
function applyTheme(th) {
  const key = JSON.stringify(th);
  if (!th || key === T.key) return false;
  T.key = key;
  const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7) : null);
  if (!hex(th.bg) || !hex(th.text)) return false;
  Object.assign(T, {
    dark: th.dark !== false,
    bg: hex(th.bg),
    panel: hex(th.panel) || mix(th.bg, th.text, 0.04),
    panel2: hex(th.panel2) || mix(th.bg, th.text, 0.08),
    line: hex(th.border) || mix(th.bg, th.text, 0.15),
    text: hex(th.text),
    muted: hex(th.muted) || mix(th.text, th.bg, 0.35),
    faint: hex(th.faint) || mix(th.text, th.bg, 0.55),
    accent: hex(th.accent) || T.accent,
    onAccent: hex(th.onAccent) || '#ffffff',
    ok: hex(th.ok) || T.ok,
    warn: hex(th.warn) || T.warn,
    err: hex(th.err) || T.err,
    radius: clamp(Number(th.radius) || 10, 0, 18),
    radiusSm: clamp(Number(th.radiusSm) || 6, 0, 12),
    sans: th.sans || T.sans,
    mono: th.mono || T.mono,
  });
  return true;
}
const font = (px, w = 400, mono = false) => `${w} ${px}px ${mono ? T.mono : T.sans}`;

// ---------------------------------------------------------------- the call tree
// node: { name, file, total, self, kids: Map(key -> node), parent, depth, start }
function makeNode(name, file, parent) {
  return {
    name,
    file: file || '',
    total: 0,
    self: 0,
    kids: new Map(),
    parent,
    depth: parent ? parent.depth + 1 : 0,
    start: 0,
  };
}
function child(node, name, file) {
  const key = name + '\u0000' + (file || '');
  let c = node.kids.get(key);
  if (!c) {
    c = makeNode(name, file, node);
    node.kids.set(key, c);
  }
  return c;
}
function addStack(root, frames, value) {
  let n = root;
  root.total += value;
  for (const f of frames) {
    n = child(n, f.name, f.file);
    n.total += value;
  }
  n.self += value;
}
// Fill in totals from selves (for trees built top-down) and lay children out left to right, heaviest first.
function finish(root) {
  let maxDepth = 0;
  let count = 0;
  const order = [];
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    order.push(n);
    count++;
    maxDepth = Math.max(maxDepth, n.depth);
    n.list = [...n.kids.values()].sort((a, b) => b.total - a.total);
    for (const c of n.list) stack.push(c);
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i];
    const sum = n.list.reduce((s, c) => s + c.total, 0);
    if (n.total < sum + n.self) n.total = sum + n.self;
  }
  for (const n of order) {
    let x = n.start;
    for (const c of n.list) {
      c.start = x;
      x += c.total;
    }
  }
  return { root, maxDepth, count };
}

const shortFile = (url, line) => {
  if (!url) return '';
  let s = String(url)
    .replace(/^file:\/\/\/?/, '')
    .replace(/[?#].*$/, '');
  const nm = s.lastIndexOf('node_modules/');
  if (nm >= 0) s = s.slice(nm + 13);
  else s = s.split(/[\\/]/).slice(-2).join('/');
  return line != null && line >= 0 ? `${s}:${line + 1}` : s;
};

// Chrome / Node .cpuprofile: { nodes:[{id, callFrame, children, hitCount}], samples, timeDeltas }
function fromCpuProfile(p, opts) {
  const byId = new Map(p.nodes.map(n => [n.id, n]));
  const parentOf = new Map();
  for (const n of p.nodes) for (const c of n.children || []) parentOf.set(c, n.id);
  for (const n of p.nodes) if (n.parent != null && !parentOf.has(n.id)) parentOf.set(n.id, n.parent);
  const weight = new Map();
  let unit = 'samples';
  if (Array.isArray(p.samples) && p.samples.length) {
    const td = Array.isArray(p.timeDeltas) && p.timeDeltas.length === p.samples.length ? p.timeDeltas : null;
    if (td) unit = 'ms';
    for (let i = 0; i < p.samples.length; i++) {
      const w = td ? Math.max(0, (td[i + 1] != null ? td[i + 1] : td[i]) / 1000) : 1;
      weight.set(p.samples[i], (weight.get(p.samples[i]) || 0) + w);
    }
  } else {
    for (const n of p.nodes) weight.set(n.id, n.hitCount || 0);
  }
  const root = makeNode('all', '', null);
  const pathCache = new Map();
  const pathOf = id => {
    if (pathCache.has(id)) return pathCache.get(id);
    const out = [];
    let cur = id;
    let guard = 0;
    while (cur != null && byId.has(cur) && guard++ < 4000) {
      const cf = byId.get(cur).callFrame || {};
      const name = cf.functionName || (cf.url ? '(anonymous)' : '');
      if (name && name !== '(root)') out.push({ name, file: shortFile(cf.url, cf.lineNumber) });
      cur = parentOf.get(cur);
    }
    out.reverse();
    pathCache.set(id, out);
    return out;
  };
  for (const [id, w] of weight) {
    if (!w) continue;
    const frames = pathOf(id);
    if (!frames.length) continue;
    const leaf = frames[frames.length - 1].name;
    if (opts.hideIdle && (leaf === '(idle)' || leaf === '(program)')) continue;
    addStack(root, frames, w);
  }
  return { root, unit };
}

// Chrome Performance panel export: ProfileChunk events carry the CPU profile in pieces.
function fromTrace(events, opts) {
  const profiles = new Map();
  for (const e of events) {
    if (!e || (e.name !== 'ProfileChunk' && e.name !== 'Profile')) continue;
    const d = (e.args && e.args.data) || {};
    const key = e.id || '0x0';
    let p = profiles.get(key);
    if (!p) profiles.set(key, (p = { nodes: [], samples: [], timeDeltas: [] }));
    const cp = d.cpuProfile || {};
    for (const n of cp.nodes || []) p.nodes.push(n);
    for (const s of cp.samples || []) p.samples.push(s);
    for (const t of d.timeDeltas || []) p.timeDeltas.push(t);
  }
  const full = [...profiles.values()].filter(p => p.nodes.length && p.samples.length);
  if (full.length) {
    const root = makeNode('all', '', null);
    for (const p of full) {
      const r = fromCpuProfile(p, opts).root;
      // merge each profile's tree into one
      const merge = (into, from) => {
        into.total += from.total;
        into.self += from.self;
        for (const c of from.kids.values()) merge(child(into, c.name, c.file), c);
      };
      merge(root, r);
    }
    return { root, unit: 'ms' };
  }
  // otherwise: complete events (ph 'X') or begin/end pairs, nested per thread by time
  const spans = [];
  const open = new Map();
  for (const e of events) {
    if (!e || typeof e.ts !== 'number') continue;
    const th = `${e.pid ?? ''}:${e.tid ?? ''}`;
    if (e.ph === 'X' && typeof e.dur === 'number')
      spans.push({ th, name: e.name || '?', ts: e.ts, end: e.ts + e.dur, cat: e.cat });
    else if (e.ph === 'B') {
      if (!open.has(th)) open.set(th, []);
      open.get(th).push(e);
    } else if (e.ph === 'E' && open.get(th) && open.get(th).length) {
      const b = open.get(th).pop();
      spans.push({ th, name: b.name || e.name || '?', ts: b.ts, end: e.ts, cat: b.cat });
    }
  }
  if (!spans.length) throw new Error('No CPU profile or duration events in this trace');
  spans.sort((a, b) => (a.th < b.th ? -1 : a.th > b.th ? 1 : a.ts - b.ts || b.end - a.end));
  const root = makeNode('all', '', null);
  const threads = new Set(spans.map(s => s.th));
  let stack = [];
  let th = null;
  for (const s of spans) {
    if (s.th !== th) {
      th = s.th;
      stack = [];
    }
    while (stack.length && stack[stack.length - 1].end <= s.ts) stack.pop();
    const parentPath = stack.map(x => x.node);
    let parent = parentPath.length
      ? parentPath[parentPath.length - 1]
      : threads.size > 1
        ? child(root, `thread ${th}`, '')
        : root;
    const n = child(parent, s.name, s.cat || '');
    const dur = (s.end - s.ts) / 1000;
    n.total += dur;
    n.self += dur;
    if (parent !== root) parent.self -= dur;
    stack.push({ end: s.end, node: n });
  }
  // thread rows and the root add up from what they hold
  const fix = n => {
    let sum = 0;
    for (const c of n.kids.values()) sum += fix(c);
    if (n.depth <= (threads.size > 1 ? 1 : 0)) n.total = sum;
    n.self = Math.max(0, n.self);
    return n.total;
  };
  fix(root);
  return { root, unit: 'ms' };
}

// "a;b;c 42" per line (Brendan Gregg's stackcollapse, py-spy, async-profiler, perf, dtrace...)
function fromCollapsed(text, opts) {
  const root = makeNode('all', '', null);
  let lines = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(.*?)\s+(\d+(?:\.\d+)?)$/.exec(line);
    const stack = m ? m[1] : line;
    const value = m ? parseFloat(m[2]) : 1;
    if (!(value > 0)) continue;
    const frames = stack
      .split(';')
      .filter(f => f && f !== '(root)')
      .map(f => {
        // "func [file:line]" or "func (file:line)" keeps the file apart
        const fm = /^(.*?)\s*[[(]([^\])]*[:./][^\])]*)[\])]\s*$/.exec(f);
        return fm ? { name: fm[1] || f, file: fm[2] } : { name: f, file: '' };
      });
    if (!frames.length) continue;
    const leaf = frames[frames.length - 1].name;
    if (opts.hideIdle && (leaf === '(idle)' || leaf === '(program)')) continue;
    addStack(root, frames, value);
    lines++;
  }
  if (!lines) throw new Error('Nothing to read: paste collapsed stacks, a .cpuprofile, or a trace JSON');
  return { root, unit: 'samples' };
}

function parseProfile(text, opts) {
  const s = String(text || '').trim();
  if (!s) throw new Error('Paste a profile into the input box (or keep the sample).');
  let format = 'collapsed stacks';
  let res;
  if (s[0] === '{' || s[0] === '[') {
    let j;
    try {
      j = JSON.parse(s);
    } catch (e) {
      throw new Error('That looks like JSON but does not parse: ' + e.message);
    }
    if (j && Array.isArray(j.nodes)) {
      format = '.cpuprofile';
      res = fromCpuProfile(j, opts);
    } else {
      const events = Array.isArray(j) ? j : j && Array.isArray(j.traceEvents) ? j.traceEvents : null;
      if (!events)
        throw new Error('Unknown JSON: expected a .cpuprofile ({nodes, samples}) or a trace ({traceEvents})');
      format = events.some(e => e && e.name === 'ProfileChunk') ? 'Chrome performance trace' : 'trace events';
      res = fromTrace(events, opts);
    }
  } else {
    res = fromCollapsed(s, opts);
  }
  const done = finish(res.root);
  if (!(done.root.total > 0)) throw new Error('The profile is empty after filtering.');
  return { ...done, unit: res.unit, format };
}

// ---------------------------------------------------------------- colour
const hash = s => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const pkgOf = n => {
  const f = n.file || '';
  if (f) {
    if (/^node:|^internal\//.test(f)) return 'node';
    const parts = f.split('/');
    if (parts[0].startsWith('@') && parts.length > 2) return parts[0] + '/' + parts[1];
    return parts.length > 1 ? parts[0] : f.replace(/:\d+$/, '');
  }
  const m = /^([\w@.-]+?)[`!:]|^([a-z_][\w]*)\.[A-Za-z_]/i.exec(n.name);
  if (m) return m[1] || m[2];
  if (/^\(.*\)$/.test(n.name)) return n.name;
  return n.name.split(/[\s.(]/)[0];
};
function hsl(h, s, l) {
  s /= 100;
  l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
}
function colourFor(n, mode) {
  const L = T.dark ? 52 : 70;
  if (/^\((garbage collector|program|idle|gc)\)$/i.test(n.name)) return T.dark ? '#5a5f6b' : '#c3c6cc';
  if (mode === 'Package') {
    const h = hash(pkgOf(n));
    // spread packages around the wheel in even steps so neighbours rarely share a hue
    return hsl((h % 12) * 30 + ((h >> 4) % 10), 46 + ((h >> 9) % 14), L + ((h >> 3) % 6) - 3);
  }
  if (mode === 'Self time') {
    const k = n.total ? n.self / n.total : 0;
    return mix(T.dark ? '#3a3f4b' : '#e6e3dc', T.err, 0.15 + 0.85 * Math.sqrt(k));
  }
  const h = hash(n.name);
  // the classic warm flame palette: reds, oranges and yellows
  return hsl(4 + (h % 48), 70 + ((h >> 8) % 20), L + ((h >> 4) % 10) - 2);
}
function inkOn(bg) {
  const [r, g, b] = hexRgb(bg);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? '#15161a' : '#f6f7fb';
}

// ---------------------------------------------------------------- state
const S = {
  prof: null,
  err: '',
  lastInput: null,
  optsKey: '',
  view: [0, 1],
  target: [0, 1],
  scrollY: 0,
  zoomStack: [],
  hover: null,
  sel: null,
  query: '',
  typing: false,
  mark: null,
  dragging: null,
  dirty: true,
  hits: [],
  heavy: [],
  matchTotal: 0,
  matchCount: 0,
  flash: '',
  flashT: 0,
  mouse: null,
};
const GX = 0;
const GW = W - SIDE;
const GY = TOP;
const GH = H - TOP - 28;

function fmt(v, unit) {
  if (unit === 'ms') {
    if (v >= 1000) return (v / 1000).toFixed(v >= 10000 ? 1 : 2) + ' s';
    if (v >= 10) return v.toFixed(0) + ' ms';
    return v.toFixed(v >= 1 ? 1 : 2) + ' ms';
  }
  return v >= 1e6
    ? (v / 1e6).toFixed(1) + 'M'
    : v >= 1e4
      ? (v / 1e3).toFixed(1) + 'k'
      : String(Math.round(v * 100) / 100);
}
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(a / b >= 0.1 ? 1 : 2) + '%' : '');

// heaviest functions by self time, summed over every call site
function computeHeavy(prof) {
  const by = new Map();
  const walk = n => {
    if (n.depth > 0) {
      const k = n.name;
      const e = by.get(k) || { name: k, file: n.file, self: 0, total: 0 };
      e.self += n.self;
      by.set(k, e);
    }
    for (const c of n.list) walk(c);
  };
  walk(prof.root);
  return [...by.values()]
    .filter(e => e.self > 0)
    .sort((a, b) => b.self - a.self)
    .slice(0, 14);
}

function matcher(q) {
  if (!q) return null;
  try {
    const re = new RegExp(q, 'i');
    return n => re.test(n.name) || re.test(n.file);
  } catch (_) {
    const l = q.toLowerCase();
    return n => n.name.toLowerCase().includes(l) || n.file.toLowerCase().includes(l);
  }
}
// how much of the profile the search covers: count the top-most match on every path once
function computeMatches() {
  const m = matcher(S.query) || (S.mark ? n => n.name === S.mark : null);
  S.matchFn = m;
  S.matchTotal = 0;
  S.matchCount = 0;
  if (!m || !S.prof) return;
  const walk = (n, inside) => {
    const hit = n.depth > 0 && m(n);
    if (hit) S.matchCount++;
    if (hit && !inside) S.matchTotal += n.total;
    for (const c of n.list) walk(c, inside || hit);
  };
  walk(S.prof.root, false);
}

function zoomTo(n, push = true) {
  if (!n) return;
  if (push) S.zoomStack.push(S.target.slice());
  S.target = [n.start, n.start + n.total];
  S.zoomNode = n;
  S.dirty = true;
}
function reset() {
  S.target = [0, S.prof ? S.prof.root.total : 1];
  S.zoomStack = [];
  S.zoomNode = null;
  S.scrollY = 0;
  S.dirty = true;
}

// ---------------------------------------------------------------- drawing
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
}
function fitText(ctx, s, max) {
  if (ctx.measureText(s).width <= max) return s;
  let lo = 0,
    hi = s.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(s.slice(0, mid) + '…').width <= max) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? s.slice(0, lo) + '…' : '';
}
function button(ctx, x, y, label, on, act) {
  ctx.font = font(12.5, 600);
  const w = ctx.measureText(label).width + 22;
  const hot = S.mouse && S.mouse.x >= x && S.mouse.x <= x + w && S.mouse.y >= y && S.mouse.y <= y + 28;
  rr(ctx, x, y, w, 28, T.radiusSm);
  ctx.fillStyle = on ? T.accent : hot ? mix(T.panel2, T.text, 0.07) : T.panel2;
  ctx.fill();
  if (!on) {
    ctx.strokeStyle = hot ? alpha(T.accent, 0.7) : T.line;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = on ? T.onAccent : T.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 11, y + 14.5);
  S.hits.push({ x, y, w, h: 28, act });
  return w;
}

function drawFrames(ctx, params) {
  const prof = S.prof;
  const flip = S.flip;
  const [a, b] = S.view;
  const scale = GW / (b - a);
  const rowsVisible = Math.floor(GH / ROW);
  const yOf = depth => (flip ? GY + GH - (depth - S.scrollY + 1) * ROW : GY + (depth - S.scrollY) * ROW);
  const m = S.matchFn;
  const mode = params.colour || 'Warm';
  ctx.save();
  ctx.beginPath();
  ctx.rect(GX, GY, GW, GH);
  ctx.clip();
  ctx.font = font(12, 500);
  ctx.textBaseline = 'middle';
  const stack = [prof.root];
  const zoomPath = new Set();
  for (let z = S.zoomNode; z; z = z.parent) zoomPath.add(z);
  let drawn = 0;
  while (stack.length) {
    const n = stack.pop();
    const x0 = (n.start - a) * scale;
    const w = n.total * scale;
    if (x0 + w < 0 || x0 > GW || w < 0.35) continue;
    const row = n.depth - S.scrollY;
    if (row > rowsVisible + 1) continue;
    if (row >= -1) {
      const y = yOf(n.depth);
      const x = Math.max(GX, x0);
      const ww = Math.min(GW, x0 + w) - x;
      let c = colourFor(n, mode);
      const isMatch = m && n.depth > 0 && m(n);
      if (m && !isMatch) c = mix(c, T.bg, 0.72);
      if (n.depth === 0) c = mix(T.panel2, T.text, 0.1);
      ctx.fillStyle = c;
      ctx.fillRect(x, y + 1, Math.max(0.6, ww - (ww > 3 ? 1 : 0)), ROW - 2);
      if (isMatch && ww > 2) {
        ctx.strokeStyle = T.accent;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 2, ww - 3, ROW - 4);
      }
      if (S.sel === n || S.hover === n) {
        ctx.strokeStyle = T.text;
        ctx.lineWidth = S.sel === n ? 2 : 1.5;
        ctx.strokeRect(x + 0.75, y + 1.75, ww - 2.5, ROW - 3.5);
      }
      if (ww > 34) {
        ctx.fillStyle = m && !isMatch && n.depth ? alpha(inkOn(c), 0.55) : inkOn(c);
        const label = n.depth === 0 ? `all · ${fmt(n.total, prof.unit)}` : n.name;
        const t = fitText(ctx, label, ww - 10);
        if (t) ctx.fillText(t, x + 5, y + ROW / 2 + 0.5);
      }
      S.hits.push({ x, y: y + 1, w: ww, h: ROW - 2, node: n });
      drawn++;
    }
    for (let i = n.list.length - 1; i >= 0; i--) stack.push(n.list[i]);
  }
  ctx.restore();
  // depth scroll hint
  if (prof.maxDepth + 1 > rowsVisible) {
    const frac = rowsVisible / (prof.maxDepth + 2);
    const h = Math.max(30, GH * frac);
    const pos = (S.scrollY / Math.max(1, prof.maxDepth + 2 - rowsVisible)) * (GH - h);
    rr(ctx, GW - 6, flip ? GY + GH - h - pos : GY + pos, 4, h, 2);
    ctx.fillStyle = alpha(T.text, 0.18);
    ctx.fill();
  }
  return drawn;
}

function drawSidebar(ctx, params) {
  const prof = S.prof;
  const x = W - SIDE;
  ctx.fillStyle = T.panel;
  ctx.fillRect(x, TOP - 40, SIDE, H - TOP + 40);
  ctx.strokeStyle = T.line;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, TOP - 40);
  ctx.lineTo(x + 0.5, H);
  ctx.stroke();
  let y = TOP - 22;
  const head = s => {
    ctx.fillStyle = T.muted;
    ctx.font = font(11, 700);
    ctx.fillText(s.toUpperCase(), x + 16, y);
    y += 20;
  };

  // details for the selected, else hovered, else zoomed frame
  const n = S.hover || S.sel || S.zoomNode;
  head(n ? (n === S.hover ? 'Under the cursor' : 'Selected') : 'Profile');
  const kv = (k, v, colour) => {
    ctx.fillStyle = T.faint;
    ctx.font = font(12);
    ctx.fillText(k, x + 16, y);
    ctx.fillStyle = colour || T.text;
    ctx.font = font(12, 600, true);
    ctx.textAlign = 'right';
    ctx.fillText(fitText(ctx, v, SIDE - 110), W - 16, y);
    ctx.textAlign = 'left';
    y += 20;
  };
  if (n && n.depth > 0) {
    ctx.fillStyle = T.text;
    ctx.font = font(14, 700);
    ctx.fillText(fitText(ctx, n.name, SIDE - 32), x + 16, y + 2);
    y += 20;
    if (n.file) {
      ctx.fillStyle = T.muted;
      ctx.font = font(11.5, 400, true);
      ctx.fillText(fitText(ctx, n.file, SIDE - 32), x + 16, y);
      y += 20;
    }
    kv('Total', `${fmt(n.total, prof.unit)} · ${pct(n.total, prof.root.total)}`);
    kv(
      'Self',
      `${fmt(n.self, prof.unit)} · ${pct(n.self, prof.root.total)}`,
      n.self / prof.root.total > 0.05 ? T.warn : null,
    );
    if (S.zoomNode && S.zoomNode !== n) kv('Of zoomed', pct(n.total, S.zoomNode.total));
    kv('Depth', String(n.depth));
    // share bar
    rr(ctx, x + 16, y - 4, SIDE - 32, 6, 3);
    ctx.fillStyle = alpha(T.text, 0.08);
    ctx.fill();
    rr(ctx, x + 16, y - 4, Math.max(3, ((SIDE - 32) * n.total) / prof.root.total), 6, 3);
    ctx.fillStyle = T.accent;
    ctx.fill();
    y += 14;
  } else {
    kv('Format', prof.format);
    kv('Total', fmt(prof.root.total, prof.unit) + (prof.unit === 'samples' ? ' samples' : ''));
    kv('Frames', prof.count.toLocaleString());
    kv('Deepest stack', String(prof.maxDepth));
    y += 4;
  }

  y += 14;
  head('Heaviest self time');
  const max = S.heavy.length ? S.heavy[0].self : 1;
  for (const e of S.heavy) {
    if (y > H - 50) break;
    const on = S.mark === e.name;
    const hot = S.mouse && S.mouse.x >= x && S.mouse.y >= y - 11 && S.mouse.y < y + 15;
    if (on || hot) {
      rr(ctx, x + 8, y - 11, SIDE - 16, 26, T.radiusSm);
      ctx.fillStyle = on ? alpha(T.accent, 0.18) : alpha(T.text, 0.05);
      ctx.fill();
    }
    rr(ctx, x + 16, y + 8, Math.max(2, ((SIDE - 32) * e.self) / max), 3, 1.5);
    ctx.fillStyle = on ? T.accent : alpha(T.accent, 0.55);
    ctx.fill();
    ctx.fillStyle = T.text;
    ctx.font = font(12, on ? 700 : 500);
    ctx.fillText(fitText(ctx, e.name, SIDE - 112), x + 16, y);
    ctx.fillStyle = T.muted;
    ctx.font = font(11.5, 500, true);
    ctx.textAlign = 'right';
    ctx.fillText(pct(e.self, prof.root.total), W - 16, y);
    ctx.textAlign = 'left';
    const name = e.name;
    S.hits.push({
      x: x + 8,
      y: y - 11,
      w: SIDE - 16,
      h: 26,
      act: () => {
        S.mark = S.mark === name ? null : name;
        S.query = '';
        computeMatches();
      },
    });
    y += 30;
  }
  ctx.fillStyle = T.faint;
  ctx.font = font(11.5);
  ctx.fillText('Click a row to light up every call site', x + 16, H - 16);
}

function drawHeader(ctx, params) {
  const prof = S.prof;
  ctx.fillStyle = T.text;
  ctx.font = font(20, 700);
  ctx.textBaseline = 'middle';
  ctx.fillText('Flame Graph', 18, 26);
  ctx.fillStyle = T.faint;
  ctx.font = font(12.5);
  if (prof)
    ctx.fillText(
      `${prof.format} · ${fmt(prof.root.total, prof.unit)}${prof.unit === 'samples' ? ' samples' : ''} · ${prof.count.toLocaleString()} frames`,
      148,
      27,
    );

  // search box
  const sx = 520,
    sw = 240;
  rr(ctx, sx, 12, sw, 28, T.radiusSm);
  ctx.fillStyle = T.panel2;
  ctx.fill();
  ctx.strokeStyle = S.typing ? T.accent : T.line;
  ctx.lineWidth = S.typing ? 2 : 1;
  ctx.stroke();
  ctx.font = font(12.5, 500);
  const q = S.query || (S.mark ? `= ${S.mark}` : '');
  ctx.fillStyle = q ? T.text : T.faint;
  const shown = q ? fitText(ctx, q, sw - 90) : S.typing ? '' : 'Press / to search (regex ok)';
  ctx.fillText(shown, sx + 10, 27);
  if (S.typing && Math.floor(Date.now() / 500) % 2 === 0) {
    const cx = sx + 10 + ctx.measureText(shown).width + 1;
    ctx.fillStyle = T.accent;
    ctx.fillRect(cx, 19, 1.5, 16);
  }
  if (S.matchFn && prof) {
    ctx.fillStyle = S.matchCount ? T.accent : T.err;
    ctx.font = font(11.5, 600);
    ctx.textAlign = 'right';
    ctx.fillText(S.matchCount ? pct(S.matchTotal, prof.root.total) : 'none', sx + sw - 10, 27);
    ctx.textAlign = 'left';
  }
  S.hits.push({
    x: sx,
    y: 12,
    w: sw,
    h: 28,
    act: () => {
      S.typing = true;
    },
  });

  let bx = sx + sw + 12;
  bx +=
    button(ctx, bx, 12, S.flip ? 'Flame' : 'Icicle', false, () => {
      S.flip = !S.flip;
      S.dirty = true;
    }) + 6;
  bx += button(ctx, bx, 12, 'Reset', false, reset) + 6;
  button(ctx, bx, 12, 'Save PNG', false, () => {
    S.wantSave = true;
  });

  // breadcrumb of the zoom path
  const crumbs = [];
  for (let z = S.zoomNode; z; z = z.parent) crumbs.unshift(z);
  if (!crumbs.length && prof) crumbs.push(prof.root);
  let cx = 18;
  const cy = 66;
  ctx.font = font(12, 500);
  const items = crumbs.length > 7 ? [crumbs[0], null, ...crumbs.slice(-5)] : crumbs;
  for (let i = 0; i < items.length; i++) {
    const c = items[i];
    const label = c ? (c.depth === 0 ? 'all' : fitText(ctx, c.name, 160)) : '…';
    const last = i === items.length - 1;
    ctx.fillStyle = last ? T.text : T.muted;
    ctx.font = font(12, last ? 700 : 500);
    const w = ctx.measureText(label).width;
    ctx.fillText(label, cx, cy);
    if (c && !last)
      S.hits.push({ x: cx - 4, y: cy - 12, w: w + 8, h: 24, act: () => (c.depth === 0 ? reset() : zoomTo(c)) });
    cx += w + 8;
    if (!last) {
      ctx.fillStyle = T.faint;
      ctx.fillText('›', cx, cy);
      cx += 14;
    }
  }
}

function drawTooltip(ctx) {
  const n = S.hover;
  const m = S.mouse;
  if (!n || !m || n.depth === 0 || S.dragging) return;
  const prof = S.prof;
  const lines = [
    n.name,
    n.file,
    `${fmt(n.total, prof.unit)} total · ${pct(n.total, prof.root.total)}`,
    `${fmt(n.self, prof.unit)} self`,
  ].filter(Boolean);
  const fontOf = i => (i === 0 ? font(12.5, 700) : font(12, 500, i === 1 && !!n.file));
  let w = 0;
  lines.forEach((l, i) => {
    ctx.font = fontOf(i);
    w = Math.max(w, ctx.measureText(l).width);
  });
  w = Math.min(420, w + 24);
  const h = lines.length * 18 + 14;
  let x = m.x + 16;
  let y = m.y + 18;
  if (x + w > GW - 4) x = m.x - w - 12;
  if (y + h > H - 4) y = m.y - h - 10;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.28)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  rr(ctx, x, y, w, h, T.radiusSm);
  ctx.fillStyle = T.panel;
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = T.line;
  ctx.lineWidth = 1;
  ctx.stroke();
  lines.forEach((l, i) => {
    ctx.fillStyle = i === 0 ? T.text : i === 1 && n.file ? T.muted : T.text;
    ctx.font = fontOf(i);
    ctx.fillText(fitText(ctx, l, w - 24), x + 12, y + 16 + i * 18);
  });
}

function stackText(n) {
  const out = [];
  for (let z = n; z && z.depth > 0; z = z.parent) out.unshift(z.file ? `${z.name} (${z.file})` : z.name);
  return out.join('\n');
}

return {
  live: {
    width: W,
    height: H,
    fps: 60,
    wide: true,
    caption: 'Flame Graph: paste collapsed stacks, a .cpuprofile, or a Chrome performance trace.',
    setup(ctx, info) {
      if (info.theme) applyTheme(info.theme);
    },
    frame(ctx, info) {
      const params = info.params || {};
      if (info.theme && applyTheme(info.theme)) S.dirty = true;
      const out = {};
      S.mouse = info.mouse && info.mouse.inside ? info.mouse : null;

      // re-read the profile when the input or the parse options change
      const opts = { hideIdle: params.hideIdle !== false && params.hideIdle !== 'false' };
      const optsKey = JSON.stringify(opts);
      if (info.input !== S.lastInput || optsKey !== S.optsKey) {
        S.lastInput = info.input;
        S.optsKey = optsKey;
        try {
          S.prof = parseProfile(info.input, opts);
          S.err = '';
          S.heavy = computeHeavy(S.prof);
          S.sel = S.hover = null;
          S.mark = null;
          reset();
          S.view = S.target.slice();
          computeMatches();
        } catch (e) {
          S.prof = null;
          S.err = e.message || String(e);
        }
        S.dirty = true;
      }
      const wantFlip = params.layout === 'Flame (root at bottom)';
      if (S.layoutParam !== params.layout) {
        S.layoutParam = params.layout;
        S.flip = wantFlip;
        S.dirty = true;
      }
      if (S.colourParam !== params.colour) {
        S.colourParam = params.colour;
        S.dirty = true;
      }

      // ------------------------------------------------ input
      const hitAt = (x, y) => {
        for (let i = S.hits.length - 1; i >= 0; i--) {
          const h = S.hits[i];
          if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
        }
        return null;
      };
      for (const ev of info.events || []) {
        S.dirty = true;
        if (ev.type === 'key') {
          const k = ev.key;
          if (ev.ctrl) {
            if (k === 'c') {
              const n = S.hover || S.sel || S.zoomNode;
              if (n && n.depth > 0) {
                out.copy = stackText(n);
                S.flash = 'Copied the stack of ' + n.name;
                S.flashT = 1.6;
              }
            } else if (k === 's') S.wantSave = true;
            continue;
          }
          if (S.typing) {
            if (k === 'Enter' || k === 'Escape') {
              S.typing = false;
              if (k === 'Escape') S.query = '';
            } else if (k === 'Backspace') S.query = S.query.slice(0, -1);
            else if (k.length === 1) S.query += k;
            S.mark = null;
            computeMatches();
            continue;
          }
          if (k === '/') {
            S.typing = true;
            S.query = '';
          } else if (k === 'Escape' || k === 'Backspace') {
            if (S.query || S.mark) {
              S.query = '';
              S.mark = null;
              computeMatches();
            } else if (S.zoomStack.length) {
              S.target = S.zoomStack.pop();
              S.zoomNode = S.zoomNode ? S.zoomNode.parent : null;
              if (S.zoomNode && S.zoomNode.depth === 0) S.zoomNode = null;
            } else reset();
          } else if (k === '0' || k === 'Home') reset();
          else if (k === 'f' || k === 'F') S.flip = !S.flip;
          else if (k === 'ArrowDown')
            S.scrollY = clamp(S.scrollY + (S.flip ? -3 : 3), 0, Math.max(0, (S.prof ? S.prof.maxDepth : 0) - 4));
          else if (k === 'ArrowUp')
            S.scrollY = clamp(S.scrollY + (S.flip ? 3 : -3), 0, Math.max(0, (S.prof ? S.prof.maxDepth : 0) - 4));
        } else if (ev.type === 'down' && ev.button === 0) {
          S.downAt = { x: ev.x, y: ev.y, view: S.view.slice(), scrollY: S.scrollY, moved: false };
        } else if (ev.type === 'move' && S.downAt && ev.buttons) {
          const dx = ev.x - S.downAt.x;
          const dy = ev.y - S.downAt.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) S.downAt.moved = true;
          if (S.downAt.moved && S.downAt.y > GY && S.downAt.x < GW && S.prof) {
            S.dragging = true;
            const span = S.downAt.view[1] - S.downAt.view[0];
            let a = S.downAt.view[0] - (dx / GW) * span;
            a = clamp(a, 0, S.prof.root.total - span);
            S.view = S.target = [a, a + span];
            S.scrollY = clamp(
              Math.round(S.downAt.scrollY + (S.flip ? dy : -dy) / ROW),
              0,
              Math.max(0, S.prof.maxDepth - 4),
            );
          }
        } else if (ev.type === 'up') {
          const d = S.downAt;
          S.downAt = null;
          S.dragging = false;
          if (d && !d.moved) {
            const h = hitAt(ev.x, ev.y);
            if (h && h.act) h.act();
            else if (h && h.node) {
              S.sel = h.node;
              if (h.node.depth === 0) reset();
              else zoomTo(h.node);
            } else if (S.typing) S.typing = false;
          }
        } else if (ev.type === 'wheel' && S.prof && ev.x < GW && ev.y > GY) {
          const [a, b] = S.target;
          const span = b - a;
          const f = Math.exp(clamp(ev.deltaY, -300, 300) * 0.0018);
          const total = S.prof.root.total;
          const mx = a + (ev.x / GW) * span;
          const ns = clamp(span * f, total / 1e6, total);
          let na = mx - (ev.x / GW) * ns;
          na = clamp(na, 0, total - ns);
          S.target = [na, na + ns];
          S.zoomNode = null;
        }
      }

      // ease the view toward the target
      const [va, vb] = S.view;
      const [ta, tb] = S.target;
      if (Math.abs(va - ta) + Math.abs(vb - tb) > (tb - ta) * 1e-4) {
        const k = 1 - Math.pow(0.0005, info.dt || 0.016);
        S.view = [va + (ta - va) * k, vb + (tb - vb) * k];
        S.dirty = true;
      } else if (va !== ta || vb !== tb) {
        S.view = S.target.slice();
        S.dirty = true;
      }

      // hover from the last frame's hit boxes
      const prevHover = S.hover;
      S.hover = null;
      if (S.mouse && !S.dragging) {
        const h = hitAt(S.mouse.x, S.mouse.y);
        if (h && h.node) S.hover = h.node;
      }
      if (S.hover !== prevHover) S.dirty = true;
      if (S.typing || S.flashT > 0 || info.mouse.inside !== S.wasInside) S.dirty = true;
      S.wasInside = info.mouse.inside;
      const mouseKey = S.mouse ? `${S.mouse.x | 0},${S.mouse.y | 0}` : '';
      if (mouseKey !== S.mouseKey) {
        S.mouseKey = mouseKey;
        S.dirty = true;
      }

      // ------------------------------------------------ draw only when something changed
      if (S.dirty) {
        S.dirty = false;
        S.hits = [];
        ctx.fillStyle = T.bg;
        ctx.fillRect(0, 0, W, H);
        if (!S.prof) {
          drawHeader(ctx, params);
          ctx.fillStyle = T.err;
          ctx.font = font(15, 600);
          ctx.fillText(S.err, 18, 140);
          ctx.fillStyle = T.muted;
          ctx.font = font(13);
          [
            'Accepted formats:',
            '  • collapsed stacks, one per line:  main;parse;readFile 42',
            '  • Node / Chrome .cpuprofile JSON (node --cpu-prof, DevTools Profiler)',
            '  • Chrome Performance panel "Save profile" JSON (trace with ProfileChunk)',
            '  • Any trace-event JSON with ph "X" or "B"/"E" duration events',
          ].forEach((l, i) => ctx.fillText(l, 18, 180 + i * 22));
        } else {
          drawFrames(ctx, params);
          drawSidebar(ctx, params);
          ctx.fillStyle = T.bg;
          ctx.fillRect(0, 0, W - SIDE, TOP - 2);
          ctx.fillRect(W - SIDE, 0, SIDE, TOP - 40);
          drawHeader(ctx, params);
          ctx.fillStyle = T.faint;
          ctx.font = font(11.5);
          const span = S.view[1] - S.view[0];
          ctx.fillText(
            `Showing ${fmt(span, S.prof.unit)} (${pct(span, S.prof.root.total)}) · click to zoom · wheel zooms · drag pans · Esc backs out · Ctrl+C copies a stack`,
            18,
            H - 13,
          );
          drawTooltip(ctx);
        }
        if (S.flashT > 0) {
          S.flashT -= info.dt || 0.016;
          ctx.save();
          ctx.globalAlpha = clamp(S.flashT * 2, 0, 1);
          ctx.font = font(13, 600);
          const w = ctx.measureText(S.flash).width + 32;
          rr(ctx, (GW - w) / 2, H - 70, w, 36, 18);
          ctx.fillStyle = T.accent;
          ctx.fill();
          ctx.fillStyle = T.onAccent;
          ctx.textAlign = 'center';
          ctx.fillText(S.flash, GW / 2, H - 51.5);
          ctx.restore();
        }
      }

      if (S.wantSave) {
        S.wantSave = false;
        out.download = { name: 'flame-graph.png', canvas: ctx.canvas, type: 'image/png' };
      }
      const overHit =
        S.mouse &&
        S.hits.some(
          h => h.act && S.mouse.x >= h.x && S.mouse.x <= h.x + h.w && S.mouse.y >= h.y && S.mouse.y <= h.y + h.h,
        );
      out.cursor = S.dragging ? 'grabbing' : S.hover ? 'zoom-in' : overHit ? 'pointer' : 'default';
      if (S.prof) {
        const n = S.hover || S.sel;
        out.hud =
          n && n.depth
            ? `${n.name} · ${fmt(n.total, S.prof.unit)} (${pct(n.total, S.prof.root.total)})`
            : `${S.prof.format} · ${fmt(S.prof.root.total, S.prof.unit)}`;
      } else out.hud = 'No profile';
      return out;
    },
  },
};
