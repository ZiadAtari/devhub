/* =============================================================================
   PROFILE VIEWER: open a .cpuprofile (node --cpu-prof, Chrome DevTools) and see
   it as a flame graph with the hottest functions; .heapprofile (sampling heap
   profile) works the same way by bytes. A .heapsnapshot gets a summary by
   constructor (count and self size). Everything stays in the page.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { initSearchBox } from '../../lib/search-bar.js';
import '../../lib/findings.css';
import './profile.css';

const { $, esc, icon, store } = DevHub;
let lastText = '',
  lastName = '';

/* ---- parsing to one tree shape: { name, url, line, col, self, total, children[], depth } ---- */
const frameName = cf => cf.functionName || (cf.url ? '(anonymous)' : '(root)');
function fromCpuProfile(p) {
  const byId = new Map(
    p.nodes.map(n => [
      n.id,
      {
        name: frameName(n.callFrame),
        url: n.callFrame.url || '',
        line: n.callFrame.lineNumber + 1,
        col: n.callFrame.columnNumber + 1,
        self: 0,
        total: 0,
        kids: n.children || [],
        children: [],
      },
    ]),
  );
  let unit = 'samples',
    total = 0;
  if (p.samples && p.samples.length) {
    const d = p.timeDeltas || [],
      avg = (p.endTime - p.startTime || p.samples.length) / p.samples.length;
    p.samples.forEach((id, i) => {
      const n = byId.get(id);
      if (!n) return;
      const dt = d[i + 1] != null ? Math.max(0, d[i + 1]) : avg;
      n.self += dt;
      total += dt;
    });
    unit = 'us';
  } else
    p.nodes.forEach(n => {
      byId.get(n.id).self = n.hitCount || 0;
      total += n.hitCount || 0;
    });
  byId.forEach(n => {
    n.children = n.kids.map(k => byId.get(k)).filter(Boolean);
    delete n.kids;
  });
  const has = new Set(p.nodes.flatMap(n => n.children || []));
  const root = byId.get(p.nodes.find(n => !has.has(n.id)).id);
  return { root, unit, kind: 'CPU profile', duration: p.endTime - p.startTime, samples: (p.samples || []).length };
}
function fromHeapProfile(p) {
  const conv = n => ({
    name: frameName(n.callFrame),
    url: n.callFrame.url || '',
    line: n.callFrame.lineNumber + 1,
    col: n.callFrame.columnNumber + 1,
    self: n.selfSize || 0,
    total: 0,
    children: [],
  });
  const root = conv(p.head),
    todo = [[p.head, root]];
  while (todo.length) {
    const [src, dst] = todo.pop();
    for (const c of src.children || []) {
      const d = conv(c);
      dst.children.push(d);
      todo.push([c, d]);
    }
  }
  return { root, unit: 'bytes', kind: 'Sampling heap profile' };
}
function sum(root, depth = 0, maxD = { v: 0 }) {
  // pre-order to set depth and parent, then totals in reverse (children before parents)
  const order = [],
    todo = [root];
  root.depth = depth;
  root.parent = null;
  const seen = new Set();
  while (todo.length) {
    const n = todo.pop();
    if (seen.has(n)) throw new RangeError('cycle in the call tree');
    seen.add(n);
    order.push(n);
    maxD.v = Math.max(maxD.v, n.depth);
    for (const c of n.children) {
      c.depth = n.depth + 1;
      c.parent = n;
      todo.push(c);
    }
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i];
    n.total = n.self + n.children.reduce((a, c) => a + c.total, 0);
    n.children.sort((a, b) => b.total - a.total);
  }
  return root.total;
}

export function parseHeapSnapshot(j) {
  const m = j.snapshot.meta,
    nf = m.node_fields,
    F = nf.length,
    types = m.node_types[0],
    S = j.strings,
    N = j.nodes;
  const iT = nf.indexOf('type'),
    iN = nf.indexOf('name'),
    iS = nf.indexOf('self_size');
  const agg = new Map();
  let totalSize = 0,
    count = 0;
  for (let i = 0; i < N.length; i += F) {
    const t = types[N[i + iT]],
      size = N[i + iS];
    let k;
    if (t === 'object' || t === 'native') k = S[N[i + iN]] || '(object)';
    else if (t === 'closure') k = '(closure)';
    else if (t === 'string' || t === 'concatenated string' || t === 'sliced string') k = '(string)';
    else if (t === 'array') k = '(array)';
    else if (t === 'code') k = '(compiled code)';
    else if (t === 'hidden' || t === 'object shape') k = '(system)';
    else k = `(${t})`;
    const a = agg.get(k) || { name: k, count: 0, size: 0, type: t };
    a.count++;
    a.size += size;
    agg.set(k, a);
    totalSize += size;
    count++;
  }
  return { kind: 'Heap snapshot', rows: [...agg.values()].sort((a, b) => b.size - a.size), totalSize, count };
}
export function parseProfile(text) {
  const j = JSON.parse(text);
  if (j && j.snapshot && j.snapshot.meta) return parseHeapSnapshot(j);
  let r;
  if (j && Array.isArray(j.nodes) && j.nodes[0] && j.nodes[0].callFrame) r = fromCpuProfile(j);
  else if (j && j.head && j.head.callFrame) r = fromHeapProfile(j);
  else if (Array.isArray(j) || (j && Array.isArray(j.traceEvents))) {
    // Chrome performance trace: pull the embedded CPU profile chunks
    throw new Error(
      'This is a Chrome performance trace. Export a CPU profile instead (DevTools > More tools > JavaScript Profiler, or node --cpu-prof).',
    );
  } else throw new Error('Not a .cpuprofile, .heapprofile or .heapsnapshot file.');
  const maxD = { v: 0 };
  sum(r.root, 0, maxD);
  r.maxDepth = maxD.v;
  return r;
}
// Hottest functions, with total time counted once per stack even when recursive.
export function topFunctions(root) {
  const agg = new Map(),
    active = new Map();
  const todo = [[root, false]];
  while (todo.length) {
    const [n, leaving] = todo.pop(),
      k = n.name + '|' + n.url + '|' + n.line;
    if (leaving) {
      active.set(k, active.get(k) - 1);
      continue;
    }
    let a = agg.get(k);
    if (!a) agg.set(k, (a = { name: n.name, url: n.url, line: n.line, self: 0, total: 0 }));
    a.self += n.self;
    const c = active.get(k) || 0;
    if (!c) a.total += n.total;
    active.set(k, c + 1);
    todo.push([n, true]);
    for (let i = n.children.length - 1; i >= 0; i--) todo.push([n.children[i], false]);
  }
  return [...agg.values()].filter(a => a.name !== '(root)');
}
const cat = n =>
  /^\((garbage collector|program|idle|root)\)$/.test(n.name)
    ? 'sys'
    : /^node:|^internal\//.test(n.url) || (!n.url && n.name !== '(root)')
      ? 'node'
      : /node_modules/.test(n.url)
        ? 'dep'
        : 'app';
const shortUrl = u => {
  u = String(u || '').replace(/^file:\/\/\/?/, '');
  const p = u.split(/[\\/]/);
  return p.length > 3 ? '…/' + p.slice(-2).join('/') : u;
};

DevHub.register({
  id: 'profile',
  order: 86,
  name: 'Profile viewer',
  group: 'Node.js',
  icon: 'flame',
  kit: 'node',
  desc: 'Flame graph and hot functions from a .cpuprofile; heap snapshot summary',
  keywords:
    'cpuprofile cpu profile flame graph flamegraph heap snapshot heapsnapshot heapprofile memory performance hot functions node --cpu-prof --inspect devtools',
  detect: {
    priority: 20,
    test({ json }) {
      if (!json || Array.isArray(json)) return null;
      if (Array.isArray(json.nodes) && json.nodes[0] && json.nodes[0].callFrame)
        return { what: 'a CPU profile', label: 'Show the flame graph' };
      if (json.head && json.head.callFrame) return { what: 'a heap profile', label: 'Show the flame graph' };
      if (json.snapshot && json.snapshot.meta)
        return { what: 'a heap snapshot', label: 'Summarise this heap snapshot' };
    },
  },
  render(el, ctx) {
    if (ctx.input != null) {
      lastText = ctx.input;
      lastName = '';
    }
    let data = null,
      focus = null,
      search = '',
      sortBy = store.get('prof-sort', 'self');
    el.innerHTML = `<div class="row" style="margin-bottom:12px"><button class="btn primary" id="pf-open">${icon('upload', 14)} Open profile…</button><span class="faint" id="pf-name" style="font-size:12.5px"></span><div class="spacer"></div><button class="btn ghost sm" id="pf-paste">${icon('note', 13)} Paste JSON</button></div>
      <textarea class="input mono" id="pf-in" spellcheck="false" placeholder="Paste the contents of a .cpuprofile, .heapprofile or .heapsnapshot" style="width:100%;min-height:120px" hidden></textarea>
      <div id="pf-out" class="nd"></div>`;
    const out = $('#pf-out', el),
      inp = $('#pf-in', el);
    const fmtV = v =>
      !data
        ? v
        : data.unit === 'us'
          ? v >= 1e6
            ? (v / 1e6).toFixed(2) + ' s'
            : (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + ' ms'
          : data.unit === 'bytes'
            ? bytes(v)
            : v + ' samples';
    const pct = v => (data && data.root && data.root.total ? ((100 * v) / data.root.total).toFixed(1) + '%' : ''); // a 0-sample profile has total 0

    function load(text, name) {
      lastText = text;
      lastName = name || '';
      $('#pf-name', el).textContent = lastName;
      if (!text.trim()) {
        data = null;
        out.innerHTML = `<div class="nd-empty">${icon('flame', 28)}<div><b>Open a CPU profile.</b><br><span>Record one with <code>node --cpu-prof app.js</code> (writes a .cpuprofile) or in Chrome DevTools. Heap: <code>node --heapsnapshot-signal=SIGUSR2</code>, <code>--heap-prof</code>, or DevTools Memory tab.</span></div></div>`;
        return;
      }
      try {
        data = parseProfile(text);
        focus = null;
      } catch (e) {
        data = null;
        out.innerHTML = `<div class="msg err">${esc(e instanceof TypeError || e instanceof RangeError ? `This profile is malformed (missing fields, or nodes that form a cycle), so it can't be shown.` : e.message)}</div>`;
        return;
      }
      draw();
    }
    function draw() {
      if (data.rows) return drawHeap();
      const tops = topFunctions(data.root),
        sys = n => (tops.find(t => t.name === n) || { self: 0 }).self;
      out.innerHTML = `<div class="panel"><div class="nd-sum"><span class="chip">${esc(data.kind)}</span>${data.duration ? `<span class="chip">${fmtV(data.duration)} recorded</span>` : ''}${data.samples ? `<span class="chip">${data.samples.toLocaleString()} samples</span>` : ''}<span class="chip">${fmtV(data.root.total)} total</span>${data.unit === 'us' ? ['(idle)', '(garbage collector)', '(program)'].map(n => (sys(n) ? `<span class="chip${n === '(garbage collector)' && sys(n) / data.root.total > 0.1 ? ' warn' : ''}">${n.slice(1, -1)} ${pct(sys(n))}</span>` : '')).join('') : ''}</div>
        <div class="row" style="margin-bottom:8px"><div class="dh-search" style="--search-w:190px;--search-w-open:280px">${icon('search', 14)}<input class="input sm" id="pf-q" placeholder="Filter functions…" value="${esc(search)}"></div><button class="btn sm ghost" id="pf-reset" ${focus ? '' : 'disabled'}>Reset zoom</button><div class="spacer"></div><span class="pf-key"><i class="k-app"></i>your code <i class="k-dep"></i>node_modules <i class="k-node"></i>Node internals <i class="k-sys"></i>GC / idle / program</span></div>
        <div class="pf-wrap" id="pf-wrap"><canvas id="pf-cv"></canvas><div class="pf-tip" id="pf-tip" hidden></div></div>
        <div class="faint" style="font-size:12px;margin-top:6px">Wider means more ${data.unit === 'bytes' ? 'memory allocated' : 'time'} in that function and what it calls. Click a frame to zoom in.</div></div>
        <div class="panel"><div class="panel-head"><h3>Hot functions</h3><div class="spacer"></div><div class="seg" id="pf-sort"><button data-v="self" class="${sortBy === 'self' ? 'on' : ''}">Self</button><button data-v="total" class="${sortBy === 'total' ? 'on' : ''}">Total</button></div></div>
        <div class="nd-scroll"><table class="tbl"><thead><tr><th style="text-align:right">Self</th><th style="text-align:right">Total</th><th>Function</th><th>Location</th></tr></thead><tbody>${tops
          .sort((a, b) => b[sortBy] - a[sortBy])
          .slice(0, 100)
          .map(
            t =>
              `<tr class="click" data-fn="${esc(t.name)}"><td class="mono" style="text-align:right;white-space:nowrap">${fmtV(t.self)} <span class="faint">${pct(t.self)}</span></td><td class="mono" style="text-align:right;white-space:nowrap">${fmtV(t.total)} <span class="faint">${pct(t.total)}</span></td><td class="mono"><span class="pf-dot k-${cat(t)}"></span>${esc(t.name)}</td><td class="mono faint" style="font-size:12px" title="${esc(t.url)}">${t.url ? esc(shortUrl(t.url)) + ':' + t.line : ''}</td></tr>`,
          )
          .join('')}</tbody></table></div></div>`;
      const pfq = $('#pf-q', out);
      initSearchBox(pfq);
      pfq.oninput = e => {
        search = e.target.value.trim().toLowerCase();
        paint();
      };
      $('#pf-reset', out).onclick = () => {
        focus = null;
        draw();
      };
      $('#pf-sort', out).onclick = e => {
        const b = e.target.closest('button');
        if (b) {
          sortBy = b.dataset.v;
          store.set('prof-sort', sortBy);
          draw();
        }
      };
      out.querySelectorAll('[data-fn]').forEach(
        tr =>
          (tr.onclick = () => {
            search = tr.dataset.fn.toLowerCase();
            $('#pf-q', out).value = tr.dataset.fn;
            paint();
            $('#pf-wrap', out).scrollIntoView({ block: 'nearest' });
          }),
      );
      paint();
    }
    // ---- flame graph on a canvas (root on top) ----
    const ROW = 18;
    let rects = [];
    function paint() {
      const cv = $('#pf-cv', out),
        wrap = $('#pf-wrap', out);
      if (!cv) return;
      const W = wrap.clientWidth,
        dpr = window.devicePixelRatio || 1,
        H = Math.min((data.maxDepth + 1) * ROW + 2, Math.floor(32000 / dpr));
      cv.width = W * dpr;
      cv.height = H * dpr;
      cv.style.width = W + 'px';
      cv.style.height = H + 'px';
      const g = cv.getContext('2d');
      g.scale(dpr, dpr);
      g.clearRect(0, 0, W, H);
      const cs = getComputedStyle(document.documentElement),
        dark = document.documentElement.dataset.theme !== 'light';
      const txt = cs.getPropertyValue('--text').trim() || '#000',
        font = '11px ' + (cs.getPropertyValue('--mono').trim() || 'monospace');
      g.font = font;
      g.textBaseline = 'middle';
      rects = [];
      const f = focus || data.root;
      // ancestors of the focused frame (drawn full width)
      const path = [];
      for (let p = f.parent; p; p = p.parent) path.unshift(p);
      const color = (n, hit) => {
        const c = cat(n),
          h = [...n.name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % 12;
        const [hue, sat] = { app: [205 + h, 70], dep: [262 + h, 50], node: [28 + h, 45], sys: [220, 8] }[c];
        if (search && !hit) return dark ? `hsl(${hue},12%,22%)` : `hsl(${hue},12%,88%)`;
        return dark ? `hsl(${hue},${sat}%,${38 + h}%)` : `hsl(${hue},${sat}%,${74 - h}%)`;
      };
      const box = (n, x, w, d) => {
        if (w < 0.4) return;
        const y = d * ROW,
          hit = search && (n.name.toLowerCase().includes(search) || n.url.toLowerCase().includes(search));
        g.fillStyle = color(n, hit);
        g.fillRect(x, y, Math.max(w - 1, 0.5), ROW - 1);
        if (hit) {
          g.strokeStyle = txt;
          g.lineWidth = 1;
          g.strokeRect(x + 0.5, y + 0.5, Math.max(w - 2, 0.5), ROW - 2);
        }
        if (w > 28) {
          g.fillStyle = txt;
          g.save();
          g.beginPath();
          g.rect(x, y, w - 3, ROW);
          g.clip();
          g.fillText(n.name, x + 4, y + ROW / 2);
          g.restore();
        }
        rects.push({ n, x, y, w });
      };
      path.forEach((n, i) => box(n, 0, W, i));
      const todo = [[f, 0, W, path.length]];
      while (todo.length) {
        const [n, x, w, d] = todo.pop();
        if (w < 0.4 || d * ROW > H) continue;
        box(n, x, w, d);
        let cx = x;
        for (const c of n.children) {
          const cw = n.total ? (w * c.total) / n.total : 0;
          todo.push([c, cx, cw, d + 1]);
          cx += cw;
        }
      }
    }
    out.addEventListener('mousemove', e => {
      const cv = e.target.closest('#pf-cv'),
        tip = $('#pf-tip', out);
      if (!tip) return;
      if (!cv) {
        tip.hidden = true;
        return;
      }
      const r = cv.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      const hit = rects.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + ROW);
      if (!hit) {
        tip.hidden = true;
        return;
      }
      const n = hit.n;
      tip.innerHTML = `<b>${esc(n.name)}</b>${n.url ? `<div class="faint">${esc(shortUrl(n.url))}:${n.line}</div>` : ''}<div>Total ${fmtV(n.total)} (${pct(n.total)})</div><div>Self ${fmtV(n.self)} (${pct(n.self)})</div>`;
      tip.hidden = false;
      const wr = $('#pf-wrap', out).getBoundingClientRect();
      tip.style.left = Math.min(e.clientX - wr.left + 12, wr.width - 260) + 'px';
      tip.style.top = e.clientY - wr.top + $('#pf-wrap', out).scrollTop + 14 + 'px';
    });
    out.addEventListener('click', e => {
      const cv = e.target.closest('#pf-cv');
      if (!cv) return;
      const r = cv.getBoundingClientRect(),
        x = e.clientX - r.left,
        y = e.clientY - r.top;
      const hit = rects.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + ROW);
      if (hit) {
        focus = hit.n === data.root ? null : hit.n;
        draw();
      }
    });
    function drawHeap() {
      const d = data;
      out.innerHTML = `<div class="panel"><div class="nd-sum"><span class="chip">Heap snapshot</span><span class="chip">${d.count.toLocaleString()} objects</span><span class="chip">${bytes(d.totalSize)} self size</span></div>
        <div class="hint">Grouped by constructor, biggest first. This is shallow (self) size; for retained sizes and retainer chains, load the file in Chrome DevTools > Memory. Tip: take two snapshots and compare which constructors grow.</div>
        <div class="nd-scroll" style="max-height:65vh"><table class="tbl"><thead><tr><th>Constructor</th><th style="text-align:right">Count</th><th style="text-align:right">Self size</th><th style="width:30%"></th></tr></thead><tbody>${d.rows
          .slice(0, 300)
          .map(
            r =>
              `<tr><td class="mono">${esc(r.name)}</td><td class="mono" style="text-align:right">${r.count.toLocaleString()}</td><td class="mono" style="text-align:right">${bytes(r.size)}</td><td><div class="pf-bar"><div style="width:${((100 * r.size) / d.rows[0].size).toFixed(1)}%"></div></div></td></tr>`,
          )
          .join('')}</tbody></table></div></div>`;
    }
    const ro = new ResizeObserver(
      DevHub.debounce(() => {
        if (data && data.root) paint();
      }, 100),
    );
    ro.observe(out);
    $('#pf-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.cpuprofile,.heapprofile,.heapsnapshot,.json');
      if (f) {
        inp.value = '';
        inp.hidden = true;
        load(f.text, f.name);
      }
    };
    $('#pf-paste', el).onclick = () => {
      inp.hidden = !inp.hidden;
      if (!inp.hidden) inp.focus();
    };
    inp.addEventListener(
      'input',
      DevHub.debounce(() => load(inp.value, ''), 250),
    );
    load(lastText, lastName);
    return () => ro.disconnect();
  },
});
function bytes(n) {
  return n >= 1 << 30
    ? (n / (1 << 30)).toFixed(2) + ' GB'
    : n >= 1 << 20
      ? (n / (1 << 20)).toFixed(1) + ' MB'
      : n >= 1024
        ? (n / 1024).toFixed(1) + ' KB'
        : n + ' B';
}
