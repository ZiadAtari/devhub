// ╔══════════════════════════════════════════════════════════════════════╗
// ║  EASING LAB: design a CSS easing curve by hand and watch it move.    ║
// ║  A DevHub script tool: a live 2D canvas in the sandboxed Worker.     ║
// ║                                                                      ║
// ║  Drag the two handles · arrows nudge the picked handle (Shift x10)   ║
// ║  Space pause · R replay · B / S switch Bezier and Spring             ║
// ║  Ctrl+C copies the easing value · click any code row to copy it      ║
// ║  Paste cubic-bezier(), steps(), linear() or a keyword in the input   ║
// ╚══════════════════════════════════════════════════════════════════════╝
const W = 1200;
const H = 760;

// ---------------------------------------------------------------- theme
// Everything is drawn from the active DevHub theme or Style Pack (info.theme), else these.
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
  if (!th || key === T.key) return;
  T.key = key;
  const hex = v => (typeof v === 'string' && /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7) : null);
  if (!hex(th.bg) || !hex(th.text)) return;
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
}
const font = (px, w = 400, mono = false) => `${w} ${px}px ${mono ? T.mono : T.sans}`;

// ---------------------------------------------------------------- easing maths
// cubic-bezier(x1, y1, x2, y2): solve x(s) = t for s with Newton steps, falling back to bisection.
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx;
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by;
  const sx = s => ((ax * s + bx) * s + cx) * s;
  const sy = s => ((ay * s + by) * s + cy) * s;
  const dx = s => (3 * ax * s + 2 * bx) * s + cx;
  return t => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let s = t;
    for (let i = 0; i < 8; i++) {
      const e = sx(s) - t;
      if (Math.abs(e) < 1e-6) return sy(s);
      const d = dx(s);
      if (Math.abs(d) < 1e-6) break;
      s -= e / d;
    }
    let lo = 0,
      hi = 1;
    s = t;
    for (let i = 0; i < 40; i++) {
      const v = sx(s);
      if (Math.abs(v - t) < 1e-6) break;
      if (v < t) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return sy(s);
  };
}

// A damped spring from 0 to 1. Returns the curve over its settle time, plus that time in ms.
function spring(mass, stiffness, damping, velocity) {
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const v0 = -velocity;
  const x = t => {
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * t) * (Math.cos(wd * t) + ((zeta * w0 - v0) / wd) * Math.sin(wd * t));
    }
    return 1 - Math.exp(-w0 * t) * (1 + (w0 - v0) * t);
  };
  // settle: the last moment the motion leaves a 0.1% band around the target
  let settle = 0.05;
  for (let t = 0; t < 10; t += 0.002) if (Math.abs(1 - x(t)) > 0.001) settle = t;
  settle = Math.min(10, settle + 0.002);
  return { fn: t => (t >= 1 ? 1 : x(t * settle)), ms: Math.round(settle * 1000) };
}

// steps(n, jump-start | jump-end | jump-none | jump-both | start | end)
function steps(n, pos) {
  pos = pos === 'start' ? 'jump-start' : pos === 'end' || !pos ? 'jump-end' : pos;
  const jumps = pos === 'jump-both' ? n + 1 : pos === 'jump-none' ? Math.max(1, n - 1) : n;
  return t => {
    if (t >= 1) return 1;
    let k = Math.floor(t * n);
    if (pos === 'jump-start' || pos === 'jump-both') k += 1;
    return clamp(k / jumps, 0, 1);
  };
}

// linear(0, 0.25 40%, 1): piecewise-linear stops, missing positions spread evenly, per the spec.
function linearFn(stops) {
  const pts = stops.map(s => ({ y: s.y, x: s.x }));
  if (pts[0].x == null) pts[0].x = 0;
  if (pts[pts.length - 1].x == null) pts[pts.length - 1].x = 1;
  for (let i = 1; i < pts.length; i++) if (pts[i].x != null) pts[i].x = Math.max(pts[i].x, pts[i - 1].x ?? 0);
  for (let i = 1; i < pts.length - 1; i++) {
    if (pts[i].x != null) continue;
    let j = i;
    while (pts[j].x == null) j++;
    const a = pts[i - 1].x;
    const b = pts[j].x;
    for (let k = i; k < j; k++) pts[k].x = a + ((b - a) * (k - i + 1)) / (j - i + 1);
  }
  return t => {
    if (t <= pts[0].x) return pts[0].y;
    for (let i = 1; i < pts.length; i++) {
      if (t <= pts[i].x) {
        const a = pts[i - 1];
        const b = pts[i];
        return b.x === a.x ? b.y : a.y + ((b.y - a.y) * (t - a.x)) / (b.x - a.x);
      }
    }
    return pts[pts.length - 1].y;
  };
}

// Ramer-Douglas-Peucker: turn a sampled curve into a short linear() that stays within tol of it.
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1,
      bi = -1;
    for (let i = a + 1; i < b; i++) {
      const t = (pts[i].x - pts[a].x) / (pts[b].x - pts[a].x || 1);
      const d = Math.abs(pts[i].y - (pts[a].y + (pts[b].y - pts[a].y) * t));
      if (d > best) {
        best = d;
        bi = i;
      }
    }
    if (best > tol) {
      keep[bi] = 1;
      stack.push([a, bi], [bi, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
const r3 = v => String(Math.round(v * 1000) / 1000).replace(/^(-?)0\./, '$1.');
const r2 = v => String(Math.round(v * 100) / 100);
function toLinear(fn, tol = 0.0025) {
  const pts = [];
  for (let i = 0; i <= 400; i++) pts.push({ x: i / 400, y: fn(i / 400) });
  const s = simplify(pts, tol);
  return (
    'linear(' +
    s.map((p, i) => (i === 0 || i === s.length - 1 ? r3(p.y) : `${r3(p.y)} ${r2(p.x * 100)}%`)).join(', ') +
    ')'
  );
}

const KEYWORDS = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};
const PRESETS = [
  ['ease', 0.25, 0.1, 0.25, 1],
  ['ease-in-out', 0.42, 0, 0.58, 1],
  ['ease-out', 0, 0, 0.58, 1],
  ['out-cubic', 0.33, 1, 0.68, 1],
  ['out-quint', 0.22, 1, 0.36, 1],
  ['out-expo', 0.16, 1, 0.3, 1],
  ['in-out-cubic', 0.65, 0, 0.35, 1],
  ['in-out-back', 0.68, -0.6, 0.32, 1.6],
  ['out-back', 0.34, 1.56, 0.64, 1],
  ['snappy', 0.2, 0.9, 0.1, 1],
  ['anticipate', 0.6, -0.28, 0.73, 0.04],
  ['emphasized', 0.3, 0, 0, 1],
];

// Reads whatever easing the input box holds. Returns null for anything it does not recognise.
function parseEasing(text) {
  const s = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/^.*?(?:transition-timing-function|animation-timing-function|easing)\s*[:=]\s*/, '')
    .replace(/[;'"]+\s*$/, '');
  if (!s) return null;
  if (KEYWORDS[s]) return { kind: 'bezier', p: KEYWORDS[s].slice() };
  let m = /cubic-bezier\(\s*([^)]*)\)/.exec(s);
  if (m) {
    const v = m[1]
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (v.length === 4 && v.every(Number.isFinite))
      return { kind: 'bezier', p: [clamp(v[0], 0, 1), v[1], clamp(v[2], 0, 1), v[3]] };
  }
  m = /steps\(\s*(\d+)\s*(?:,\s*([a-z-]+))?\s*\)/.exec(s);
  if (m)
    return { kind: 'custom', css: `steps(${m[1]}${m[2] ? ', ' + m[2] : ''})`, fn: steps(clamp(+m[1], 1, 100), m[2]) };
  m = /spring\(\s*([^)]*)\)/.exec(s);
  if (m) {
    const v = m[1]
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (v.length >= 3 && v.every(Number.isFinite))
      return { kind: 'spring', mass: v[0], stiffness: v[1], damping: v[2], velocity: v[3] || 0 };
  }
  m = /linear\(([^)]*)\)/.exec(s);
  if (m) {
    const stops = [];
    for (const part of m[1].split(',')) {
      const nums = part.trim().split(/\s+/);
      const y = parseFloat(nums[0]);
      if (!Number.isFinite(y)) return null;
      const xs = nums
        .slice(1)
        .map(v => parseFloat(v) / 100)
        .filter(Number.isFinite);
      if (!xs.length) stops.push({ y, x: null });
      for (const x of xs) stops.push({ y, x });
    }
    if (stops.length >= 2) return { kind: 'custom', css: `linear(${m[1].trim()})`, fn: linearFn(stops) };
  }
  return null;
}

// ---------------------------------------------------------------- state
const S = {
  mode: 'bezier',
  p: [0.34, 1.56, 0.64, 1],
  custom: null,
  preset: 'out-back',
  drag: -1,
  sel: 1,
  hover: -1,
  paused: false,
  clock: 0,
  lastInput: null,
  hits: [],
  flash: null,
  flashT: 0,
  springCache: null,
  springKey: '',
};
const G = { x: 20, y: 104, w: 520, h: 476 }; // graph panel
const P = { x: 556, y: 104, w: 624, h: 476 }; // preview panel
const C = { x: 20, y: 596, w: 1160, h: 144 }; // code panel
const PLOT = { x: G.x + 56, y: G.y + 52, w: G.w - 96, h: G.h - 84, lo: -0.45, hi: 1.45 };
const px = u => PLOT.x + u * PLOT.w;
const py = v => PLOT.y + ((PLOT.hi - v) / (PLOT.hi - PLOT.lo)) * PLOT.h;
const ux = x => (x - PLOT.x) / PLOT.w;
const vy = y => PLOT.hi - ((y - PLOT.y) / PLOT.h) * (PLOT.hi - PLOT.lo);

function springOf(params) {
  const mass = clamp(Number(params.mass) || 1, 0.1, 10);
  const stiffness = clamp(Number(params.stiffness) || 170, 1, 1000);
  const damping = clamp(Number(params.damping) || 18, 0.5, 200);
  const velocity = clamp(Number(params.velocity) || 0, -50, 50);
  const key = [mass, stiffness, damping, velocity].join();
  if (key !== S.springKey) {
    S.springKey = key;
    const sp = spring(mass, stiffness, damping, velocity);
    S.springCache = { ...sp, mass, stiffness, damping, velocity, css: toLinear(sp.fn) };
  }
  return S.springCache;
}

// The curve being shown right now: { fn, css, ms (duration to use), label }
function current(params) {
  const dur = clamp(Number(params.duration) || 600, 50, 5000);
  if (S.mode === 'spring') {
    const sp = springOf(params);
    return {
      fn: sp.fn,
      css: sp.css,
      ms: sp.ms,
      label: `spring(${sp.mass}, ${sp.stiffness}, ${sp.damping}${sp.velocity ? ', ' + sp.velocity : ''})`,
    };
  }
  if (S.mode === 'custom' && S.custom) return { fn: S.custom.fn, css: S.custom.css, ms: dur, label: S.custom.css };
  const [a, b, c, d] = S.p;
  const css = `cubic-bezier(${r3(a)}, ${r3(b)}, ${r3(c)}, ${r3(d)})`;
  return { fn: bezier(a, b, c, d), css, ms: dur, label: css };
}

function compareFn(name) {
  if (!name || name === 'none') return null;
  const k = KEYWORDS[name];
  return k ? bezier(...k) : null;
}

// ---------------------------------------------------------------- drawing helpers
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
}
function panel(ctx, b, title, sub) {
  rr(ctx, b.x, b.y, b.w, b.h, T.radius);
  ctx.fillStyle = T.panel;
  ctx.fill();
  ctx.strokeStyle = T.line;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = T.muted;
  ctx.font = font(11, 600);
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase(), b.x + 16, b.y + 20);
  if (sub) {
    ctx.fillStyle = T.faint;
    ctx.font = font(12);
    ctx.textAlign = 'right';
    ctx.fillText(sub, b.x + b.w - 16, b.y + 20);
    ctx.textAlign = 'left';
  }
}
function button(ctx, x, y, label, on, act, opts = {}) {
  ctx.font = font(opts.size || 12.5, on ? 600 : 500, opts.mono);
  const w = opts.w || ctx.measureText(label).width + 22;
  const h = opts.h || 28;
  const hot = S.mouse && S.mouse.x >= x && S.mouse.x <= x + w && S.mouse.y >= y && S.mouse.y <= y + h;
  rr(ctx, x, y, w, h, T.radiusSm);
  ctx.fillStyle = on ? T.accent : hot ? mix(T.panel2, T.text, 0.06) : T.panel2;
  ctx.fill();
  if (!on) {
    ctx.strokeStyle = hot ? alpha(T.accent, 0.7) : T.line;
    ctx.stroke();
  }
  ctx.fillStyle = on ? T.onAccent : T.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + (w - ctx.measureText(label).width) / 2, y + h / 2 + 0.5);
  S.hits.push({ x, y, w, h, act });
  return w;
}
function flash(msg) {
  S.flash = msg;
  S.flashT = 1.6;
}

// ---------------------------------------------------------------- the frame
function drawGraph(ctx, cur, cmp, u) {
  panel(
    ctx,
    G,
    S.mode === 'spring' ? 'Spring response' : S.mode === 'custom' ? 'Imported curve' : 'Curve',
    S.mode === 'bezier' ? 'drag the handles' : `${cur.ms} ms`,
  );
  // grid
  ctx.save();
  ctx.lineWidth = 1;
  for (let i = 0; i <= 10; i++) {
    const x = Math.round(px(i / 10)) + 0.5;
    ctx.strokeStyle = alpha(T.text, i % 5 ? 0.04 : 0.09);
    ctx.beginPath();
    ctx.moveTo(x, py(PLOT.hi));
    ctx.lineTo(x, py(PLOT.lo));
    ctx.stroke();
  }
  for (let v = Math.ceil(PLOT.lo * 10) / 10; v <= PLOT.hi; v += 0.1) {
    const y = Math.round(py(v)) + 0.5;
    const major = Math.abs(v) < 1e-6 || Math.abs(v - 1) < 1e-6;
    ctx.strokeStyle = alpha(T.text, major ? 0.16 : 0.04);
    ctx.beginPath();
    ctx.moveTo(px(0), y);
    ctx.lineTo(px(1), y);
    ctx.stroke();
  }
  ctx.fillStyle = T.faint;
  ctx.font = font(10.5, 500, true);
  ctx.textAlign = 'right';
  for (const v of [0, 0.5, 1]) ctx.fillText(String(v), px(0) - 8, py(v));
  ctx.textAlign = 'center';
  ctx.fillText('time', px(0.5), py(PLOT.lo) + 14);
  ctx.save();
  ctx.translate(px(0) - 34, py(0.5));
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('progress', 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';

  // comparison and the linear diagonal
  ctx.setLineDash([4, 5]);
  ctx.strokeStyle = alpha(T.text, 0.18);
  ctx.beginPath();
  ctx.moveTo(px(0), py(0));
  ctx.lineTo(px(1), py(1));
  ctx.stroke();
  ctx.setLineDash([]);
  if (cmp) {
    ctx.strokeStyle = alpha(T.muted, 0.55);
    ctx.lineWidth = 2;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) ctx.lineTo(px(i / 200), py(cmp(i / 200)));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // handles first, so the curve sits on top of their arms
  if (S.mode === 'bezier') {
    const [a, b, c, d] = S.p;
    const arms = [
      [0, 0, a, b],
      [1, 1, c, d],
    ];
    arms.forEach(([x0, y0, x1, y1], i) => {
      ctx.strokeStyle = alpha(T.accent, 0.55);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px(x0), py(y0));
      ctx.lineTo(px(x1), py(y1));
      ctx.stroke();
    });
  }

  // the curve, with a soft fill under it
  ctx.beginPath();
  ctx.moveTo(px(0), py(0));
  for (let i = 1; i <= 300; i++) ctx.lineTo(px(i / 300), py(cur.fn(i / 300)));
  const grad = ctx.createLinearGradient(0, py(1.2), 0, py(0));
  grad.addColorStop(0, alpha(T.accent, 0.2));
  grad.addColorStop(1, alpha(T.accent, 0));
  ctx.save();
  ctx.lineTo(px(1), py(0));
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(px(0), py(0));
  for (let i = 1; i <= 300; i++) ctx.lineTo(px(i / 300), py(cur.fn(i / 300)));
  ctx.strokeStyle = T.accent;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // end points and handles
  for (const [x, y] of [
    [0, 0],
    [1, 1],
  ]) {
    ctx.fillStyle = T.text;
    ctx.beginPath();
    ctx.arc(px(x), py(y), 4, 0, 7);
    ctx.fill();
  }
  if (S.mode === 'bezier') {
    [
      [S.p[0], S.p[1]],
      [S.p[2], S.p[3]],
    ].forEach(([x, y], i) => {
      const on = S.drag === i || S.hover === i;
      ctx.fillStyle = S.sel === i ? T.accent : T.panel;
      ctx.strokeStyle = T.accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px(x), py(y), on ? 10 : 8, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = T.muted;
      ctx.font = font(11, 500, true);
      const lx = px(x) + (i ? -14 : 14);
      ctx.textAlign = i ? 'right' : 'left';
      ctx.fillText(`P${i + 1} ${r2(x)}, ${r2(y)}`, lx, py(y) + (i === 0 ? -16 : 20));
      ctx.textAlign = 'left';
    });
  }

  // playhead
  if (u != null) {
    const v = cur.fn(u);
    ctx.strokeStyle = alpha(T.text, 0.25);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px(u), py(PLOT.hi));
    ctx.lineTo(px(u), py(PLOT.lo));
    ctx.stroke();
    ctx.fillStyle = T.text;
    ctx.beginPath();
    ctx.arc(px(u), py(v), 5.5, 0, 7);
    ctx.fill();
    if (cmp) {
      ctx.fillStyle = T.muted;
      ctx.beginPath();
      ctx.arc(px(u), py(cmp(u)), 4, 0, 7);
      ctx.fill();
    }
  }
  ctx.restore();

  // overshoot / undershoot read-out
  let hi = 0,
    lo = 0;
  for (let i = 0; i <= 200; i++) {
    const v = cur.fn(i / 200);
    hi = Math.max(hi, v - 1);
    lo = Math.min(lo, v);
  }
  const notes = [];
  if (hi > 0.005) notes.push(`overshoots ${Math.round(hi * 100)}%`);
  if (lo < -0.005) notes.push(`pulls back ${Math.round(-lo * 100)}%`);
  if (notes.length) {
    ctx.fillStyle = T.warn;
    ctx.font = font(12, 600);
    ctx.fillText(notes.join(' · '), G.x + 16, G.y + G.h - 14);
  }
}

function drawPreviews(ctx, cur, cmp, v, vc, colour) {
  panel(ctx, P, 'Preview', S.paused ? 'paused · Space plays' : 'Space pauses · R replays');
  const x0 = P.x + 112;
  const x1 = P.x + P.w - 90; // room to the right for overshoot
  ctx.save();
  rr(ctx, P.x + 1, P.y + 1, P.w - 2, P.h - 2, T.radius);
  ctx.clip();
  const lanes = ['Move', 'Scale', 'Fade + rise', 'Rotate'];
  lanes.forEach((name, i) => {
    const y = P.y + 66 + i * 70;
    ctx.fillStyle = T.muted;
    ctx.font = font(12.5, 500);
    ctx.fillText(name, P.x + 18, y);
    if (i === 0) {
      ctx.strokeStyle = alpha(T.text, 0.1);
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
      ctx.lineCap = 'butt';
      if (vc != null) {
        ctx.fillStyle = alpha(T.muted, 0.45);
        ctx.beginPath();
        ctx.arc(x0 + (x1 - x0) * vc, y, 11, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = colour;
      ctx.shadowColor = alpha(colour, 0.6);
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(x0 + (x1 - x0) * v, y, 13, 0, 7);
      ctx.fill();
      ctx.shadowBlur = 0;
    } else if (i === 1) {
      const s = 0.25 + 0.75 * v;
      const cx = (x0 + x1) / 2;
      ctx.save();
      ctx.translate(cx, y);
      ctx.scale(Math.max(0, s), Math.max(0, s));
      rr(ctx, -26, -26, 52, 52, T.radius);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = alpha(T.text, 0.15);
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - 26, y - 26, 52, 52);
      ctx.setLineDash([]);
    } else if (i === 2) {
      const cx = (x0 + x1) / 2;
      ctx.save();
      ctx.globalAlpha = clamp(v, 0, 1);
      ctx.translate(0, (1 - v) * 26);
      rr(ctx, cx - 120, y - 22, 240, 44, T.radiusSm);
      ctx.fillStyle = T.panel2;
      ctx.fill();
      ctx.strokeStyle = T.line;
      ctx.stroke();
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(cx - 96, y, 9, 0, 7);
      ctx.fill();
      ctx.fillStyle = T.text;
      ctx.font = font(13, 600);
      ctx.fillText('Saved to your library', cx - 78, y - 6);
      ctx.fillStyle = T.muted;
      ctx.font = font(11.5);
      ctx.fillText('Fades and rises in', cx - 78, y + 10);
      ctx.restore();
    } else {
      const cx = (x0 + x1) / 2;
      ctx.save();
      ctx.translate(cx, y);
      ctx.strokeStyle = alpha(T.text, 0.12);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, 7);
      ctx.stroke();
      ctx.rotate(-Math.PI / 2 + v * Math.PI);
      ctx.strokeStyle = colour;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(24, 0);
      ctx.stroke();
      ctx.lineCap = 'butt';
      ctx.restore();
    }
  });

  // a drawer that slides in over a little fake page
  const box = { x: P.x + 18, y: P.y + 334, w: P.w - 36, h: 126 };
  ctx.save();
  rr(ctx, box.x, box.y, box.w, box.h, T.radiusSm);
  ctx.fillStyle = T.bg;
  ctx.fill();
  ctx.clip();
  for (let r = 0; r < 4; r++) {
    ctx.fillStyle = alpha(T.text, 0.07);
    rr(ctx, box.x + 16, box.y + 18 + r * 24, 180 + ((r * 67) % 120), 10, 5);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(0,0,0,${0.35 * clamp(v, 0, 1)})`;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  const dw = 230;
  const dx = box.x + box.w - dw * v;
  rr(ctx, dx, box.y + 8, dw + 20, box.h - 16, T.radius);
  ctx.fillStyle = T.panel2;
  ctx.fill();
  ctx.strokeStyle = T.line;
  ctx.stroke();
  ctx.fillStyle = T.text;
  ctx.font = font(13, 600);
  ctx.fillText('Drawer', dx + 16, box.y + 30);
  for (let r = 0; r < 3; r++) {
    ctx.fillStyle = r === 0 ? colour : alpha(T.text, 0.1);
    rr(ctx, dx + 16, box.y + 50 + r * 20, r === 0 ? 90 : 150 - r * 30, 10, 5);
    ctx.fill();
  }
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = T.faint;
  ctx.font = font(11.5);
  ctx.fillText(`${cur.ms} ms per run${cmp ? ' · grey = comparison' : ''}`, P.x + 18, P.y + P.h - 10);
}

function drawCode(ctx, cur) {
  panel(ctx, C, 'Use it', 'click a row or press Ctrl+C to copy');
  const value = cur.css;
  const rows = [
    ['CSS', `transition: transform ${cur.ms}ms ${value};`],
    ['Web Animations', `el.animate(frames, { duration: ${cur.ms}, easing: '${value}' })`],
    ['Tailwind', `ease-[${value.replace(/,\s*/g, ',').replace(/\s+/g, '_')}] duration-[${cur.ms}ms]`],
  ];
  rows.forEach(([label, code], i) => {
    const y = C.y + 38 + i * 34;
    const hot = S.mouse && S.mouse.y >= y && S.mouse.y < y + 30 && S.mouse.x >= C.x + 12 && S.mouse.x <= C.x + C.w - 12;
    rr(ctx, C.x + 12, y, C.w - 24, 30, T.radiusSm);
    ctx.fillStyle = hot ? alpha(T.accent, 0.12) : T.panel2;
    ctx.fill();
    ctx.fillStyle = T.muted;
    ctx.font = font(12, 600);
    ctx.fillText(label, C.x + 26, y + 15.5);
    ctx.fillStyle = T.text;
    ctx.font = font(12.5, 400, true);
    let shown = code;
    const max = C.w - 260;
    while (ctx.measureText(shown).width > max && shown.length > 10) shown = shown.slice(0, -4) + '…';
    ctx.fillText(shown, C.x + 150, y + 15.5);
    ctx.fillStyle = hot ? T.accent : T.faint;
    ctx.font = font(12, 600);
    ctx.textAlign = 'right';
    ctx.fillText(hot ? 'Copy' : '', C.x + C.w - 26, y + 15.5);
    ctx.textAlign = 'left';
    S.hits.push({ x: C.x + 12, y, w: C.w - 24, h: 30, act: () => ({ copy: code, msg: `Copied ${label}` }) });
  });
}

return {
  live: {
    width: W,
    height: H,
    fps: 60,
    wide: true,
    caption: 'Easing Lab: drag the handles, pick a preset, or paste any CSS easing into the input.',
    setup(ctx, info) {
      if (info.theme) applyTheme(info.theme);
    },
    frame(ctx, info) {
      if (info.theme) applyTheme(info.theme);
      const params = info.params || {};
      S.mouse = info.mouse;
      let out = {};

      // the input box drives the curve whenever its text changes
      if (info.input !== S.lastInput) {
        S.lastInput = info.input;
        const e = parseEasing(info.input);
        if (e && e.kind === 'bezier') {
          S.mode = 'bezier';
          S.p = e.p;
          S.preset = '';
        } else if (e && e.kind === 'custom') {
          S.mode = 'custom';
          S.custom = e;
        } else if (e && e.kind === 'spring') {
          S.mode = 'spring';
          flash('Spring values belong in the Spring fields; showing the spring tab');
        }
        S.clock = 0;
      }

      // ------------------------------------------------ input
      const evs = info.events || [];
      const hitAt = (x, y) =>
        S.hits
          .slice()
          .reverse()
          .find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
      const handleAt = (x, y) => {
        if (S.mode !== 'bezier') return -1;
        for (let i = 1; i >= 0; i--) if (Math.hypot(px(S.p[i * 2]) - x, py(S.p[i * 2 + 1]) - y) < 16) return i;
        return -1;
      };
      for (const ev of evs) {
        if (ev.type === 'down' && ev.button === 0) {
          const h = handleAt(ev.x, ev.y);
          if (h >= 0) {
            S.drag = h;
            S.sel = h;
            continue;
          }
          const hit = hitAt(ev.x, ev.y);
          if (hit) {
            const r = hit.act();
            if (r && r.copy) {
              out.copy = r.copy;
              flash(r.msg);
            }
          } else if (ev.x > P.x && ev.y > P.y && ev.y < P.y + P.h) S.clock = 0;
        } else if (ev.type === 'move' && S.drag >= 0) {
          S.p[S.drag * 2] = clamp(ux(ev.x), 0, 1);
          S.p[S.drag * 2 + 1] = clamp(vy(ev.y), -1, 2);
          if (!ev.shift) S.p[S.drag * 2 + 1] = Math.round(S.p[S.drag * 2 + 1] * 100) / 100;
          S.p[S.drag * 2] = Math.round(S.p[S.drag * 2] * 100) / 100;
          S.preset = '';
        } else if (ev.type === 'up') {
          S.drag = -1;
        } else if (ev.type === 'key') {
          const k = ev.key;
          if (ev.ctrl && k === 'c') {
            out.copy = current(params).css;
            flash('Copied ' + out.copy);
          } else if (k === ' ') S.paused = !S.paused;
          else if (k === 'r' || k === 'R') S.clock = 0;
          else if (k === 'b' || k === 'B') S.mode = 'bezier';
          else if (k === 's' || k === 'S') S.mode = 'spring';
          else if (k === 'Tab') S.sel = 1 - S.sel;
          else if (S.mode === 'bezier' && k.startsWith('Arrow')) {
            const step = ev.shift ? 0.1 : 0.01;
            const i = S.sel * 2;
            if (k === 'ArrowLeft') S.p[i] = clamp(S.p[i] - step, 0, 1);
            if (k === 'ArrowRight') S.p[i] = clamp(S.p[i] + step, 0, 1);
            if (k === 'ArrowUp') S.p[i + 1] = clamp(S.p[i + 1] + step, -1, 2);
            if (k === 'ArrowDown') S.p[i + 1] = clamp(S.p[i + 1] - step, -1, 2);
            S.p = S.p.map(v => Math.round(v * 100) / 100);
            S.preset = '';
          }
        }
      }
      // live drag uses the latest mouse too, so it stays smooth on builds without move events
      if (S.drag >= 0 && info.mouse && info.mouse.down) {
        S.p[S.drag * 2] = Math.round(clamp(ux(info.mouse.x), 0, 1) * 100) / 100;
        S.p[S.drag * 2 + 1] = Math.round(clamp(vy(info.mouse.y), -1, 2) * 100) / 100;
      } else if (S.drag >= 0 && info.mouse && !info.mouse.down) S.drag = -1;
      S.hover = info.mouse && info.mouse.inside ? handleAt(info.mouse.x, info.mouse.y) : -1;

      // ------------------------------------------------ timing
      const cur = current(params);
      // the plot grows to fit handles or overshoot, but never rescales under a dragging hand
      if (S.drag < 0) {
        let lo = -0.45,
          hi = 1.45;
        if (S.mode === 'bezier') {
          lo = Math.min(lo, S.p[1] - 0.15, S.p[3] - 0.15);
          hi = Math.max(hi, S.p[1] + 0.15, S.p[3] + 0.15);
        }
        for (let i = 0; i <= 100; i++) {
          const y = cur.fn(i / 100);
          lo = Math.min(lo, y - 0.1);
          hi = Math.max(hi, y + 0.1);
        }
        PLOT.lo = lo;
        PLOT.hi = hi;
      }
      const cmp = compareFn(params.compare);
      if (!S.paused) S.clock += (info.dt || 0) * 1000;
      const lead = 250;
      const hold = 650;
      const cycle = lead + cur.ms + hold + cur.ms + hold;
      const t = S.clock % cycle;
      let u = null,
        v = 0,
        vc = cmp ? 0 : null;
      if (t < lead) v = 0;
      else if (t < lead + cur.ms) {
        u = (t - lead) / cur.ms;
        v = cur.fn(u);
        if (cmp) vc = cmp(u);
      } else if (t < lead + cur.ms + hold) {
        v = 1;
        if (cmp) vc = 1;
      } else if (t < lead + 2 * cur.ms + hold) {
        const k = (t - lead - cur.ms - hold) / cur.ms;
        v = 1 - cur.fn(k);
        if (cmp) vc = 1 - cmp(k);
      } else {
        v = 0;
        if (cmp) vc = 0;
      }
      const colour = T.accent; // every preview takes the active theme or pack accent

      // ------------------------------------------------ draw
      S.hits = [];
      ctx.fillStyle = T.bg;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = T.text;
      ctx.font = font(20, 700);
      ctx.textBaseline = 'middle';
      ctx.fillText('Easing Lab', 22, 30);
      ctx.fillStyle = T.faint;
      ctx.font = font(12.5);
      ctx.fillText(cur.label, 140, 31);
      let bx = W - 20;
      const tabs = [
        ['Spring', 'spring'],
        ['Bezier', 'bezier'],
      ];
      for (const [label, mode] of tabs) {
        ctx.font = font(12.5, 600);
        const w = ctx.measureText(label).width + 26;
        bx -= w + 6;
        button(
          ctx,
          bx,
          16,
          label,
          S.mode === mode,
          () => {
            S.mode = mode;
            S.clock = 0;
          },
          { w },
        );
      }
      if (S.mode === 'custom') {
        ctx.font = font(12.5, 600);
        const w = ctx.measureText('Imported').width + 26;
        bx -= w + 6;
        button(ctx, bx, 16, 'Imported', true, () => {}, { w });
      }

      // preset chips
      let cx = 20;
      ctx.fillStyle = T.faint;
      ctx.font = font(11, 600);
      ctx.fillText('PRESETS', cx, 76);
      cx += 66;
      for (const [name, a, b, c, d] of PRESETS) {
        cx +=
          button(
            ctx,
            cx,
            62,
            name,
            S.mode === 'bezier' && S.preset === name,
            () => {
              S.mode = 'bezier';
              S.p = [a, b, c, d];
              S.preset = name;
              S.clock = 0;
            },
            { size: 12, h: 28 },
          ) + 6;
      }

      drawGraph(ctx, cur, cmp, u);
      drawPreviews(ctx, cur, cmp, v, vc, colour);
      drawCode(ctx, cur);

      if (S.flash && S.flashT > 0) {
        S.flashT -= info.dt || 0.016;
        ctx.save();
        ctx.globalAlpha = clamp(S.flashT * 2, 0, 1);
        ctx.font = font(13, 600);
        const w = ctx.measureText(S.flash).width + 32;
        rr(ctx, (W - w) / 2, H - 58, w, 36, 18);
        ctx.fillStyle = T.accent;
        ctx.fill();
        ctx.fillStyle = T.onAccent;
        ctx.textAlign = 'center';
        ctx.fillText(S.flash, W / 2, H - 39.5);
        ctx.restore();
      }

      const overHandle = S.hover >= 0 || S.drag >= 0;
      const overHit =
        info.mouse &&
        S.hits.some(
          h => info.mouse.x >= h.x && info.mouse.x <= h.x + h.w && info.mouse.y >= h.y && info.mouse.y <= h.y + h.h,
        );
      out.cursor = S.drag >= 0 ? 'grabbing' : overHandle ? 'grab' : overHit ? 'pointer' : 'default';
      out.hud = `${cur.css.length > 60 ? cur.css.slice(0, 57) + '…' : cur.css} · ${cur.ms} ms`;
      return out;
    },
  },
};
