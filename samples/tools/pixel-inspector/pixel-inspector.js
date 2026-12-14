// ╔══════════════════════════════════════════════════════════════════════╗
// ║  PIXEL INSPECTOR: check a screenshot against the design.             ║
// ║  A DevHub script tool: a live 2D canvas in the sandboxed Worker.     ║
// ║                                                                      ║
// ║  Paste (Ctrl+V) or drop a screenshot. The last one is kept locally.  ║
// ║  G snap gaps · M measure a box · I pick colours · H hand             ║
// ║  Click pins a measurement · Shift+click (or right click) picks B     ║
// ║  Wheel zoom · Space or middle drag pans · 0 fit · 1 actual size      ║
// ║  X swap colours · Ctrl+Z drop last pin · Del clear pins              ║
// ║  Ctrl+C copy the hex under the cursor · Ctrl+S save annotated PNG    ║
// ╚══════════════════════════════════════════════════════════════════════╝
const W = 1280;
const H = 800;
const SIDE = 290;
const TOP = 56;
const BOT = 28;
const VX = 0,
  VY = TOP,
  VW = W - SIDE,
  VH = H - TOP - BOT;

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
const toHex = (r, g, b) =>
  '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const mix = (a, b, k) => {
  const A = hexRgb(a);
  const B = hexRgb(b);
  return toHex(...A.map((v, i) => v + (B[i] - v) * k));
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

// ---------------------------------------------------------------- colour science (WCAG 2.x)
const lin = v => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
function rgbToHsl([r, g, b]) {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, Math.round(l * 100)];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60), Math.round(s * 100), Math.round(l * 100)];
}

// ---------------------------------------------------------------- the demo screenshot
// A made-up settings screen at 1x, with real 8-point spacing, so there is something to measure at once.
function demoImage() {
  const w = 960,
    h = 600;
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  const sans = '"Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
  g.fillStyle = '#f4f5f7';
  g.fillRect(0, 0, w, h);
  // sidebar
  g.fillStyle = '#1f2330';
  g.fillRect(0, 0, 224, h);
  g.fillStyle = '#ffffff';
  g.font = `600 18px ${sans}`;
  g.textBaseline = 'middle';
  g.fillText('Northwind', 24, 40);
  const nav = ['Overview', 'Projects', 'Deployments', 'Settings', 'Billing'];
  nav.forEach((n, i) => {
    const y = 88 + i * 40;
    if (i === 3) {
      g.fillStyle = '#343a4d';
      g.beginPath();
      g.roundRect(16, y, 192, 32, 6);
      g.fill();
    }
    g.fillStyle = i === 3 ? '#ffffff' : '#a6adc2';
    g.font = `500 14px ${sans}`;
    g.fillText(n, 32, y + 16);
  });
  // header
  g.fillStyle = '#ffffff';
  g.fillRect(224, 0, w - 224, 64);
  g.fillStyle = '#e3e5ea';
  g.fillRect(224, 64, w - 224, 1);
  g.fillStyle = '#111827';
  g.font = `600 20px ${sans}`;
  g.fillText('Settings', 256, 32);
  // card
  const cx = 256,
    cy = 97,
    cw = 672,
    ch = 360;
  g.fillStyle = 'rgba(17,24,39,0.06)';
  g.beginPath();
  g.roundRect(cx, cy + 2, cw, ch, 12);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(cx, cy, cw, ch, 12);
  g.fill();
  g.strokeStyle = '#e3e5ea';
  g.lineWidth = 1;
  g.beginPath();
  g.roundRect(cx + 0.5, cy + 0.5, cw - 1, ch - 1, 12);
  g.stroke();
  g.fillStyle = '#111827';
  g.font = `600 16px ${sans}`;
  g.fillText('Profile', cx + 32, cy + 44);
  g.fillStyle = '#9ca3af'; // deliberately low contrast: try the picker on it
  g.font = `400 13px ${sans}`;
  g.fillText('This is how others will see you on the site.', cx + 32, cy + 68);
  const field = (label, value, y) => {
    g.fillStyle = '#374151';
    g.font = `500 13px ${sans}`;
    g.fillText(label, cx + 32, y);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#d1d5db';
    g.beginPath();
    g.roundRect(cx + 32.5, y + 16.5, cw - 65, 40, 6);
    g.fill();
    g.stroke();
    g.fillStyle = '#111827';
    g.font = `400 14px ${sans}`;
    g.fillText(value, cx + 48, y + 37);
  };
  field('Display name', 'Ada Lovelace', cy + 112);
  field('Email', 'ada@example.com', cy + 192);
  // buttons
  g.fillStyle = '#4f46e5';
  g.beginPath();
  g.roundRect(cx + cw - 32 - 120, cy + ch - 32 - 40, 120, 40, 6);
  g.fill();
  g.fillStyle = '#ffffff';
  g.font = `600 14px ${sans}`;
  g.textAlign = 'center';
  g.fillText('Save changes', cx + cw - 32 - 60, cy + ch - 52);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#d1d5db';
  g.beginPath();
  g.roundRect(cx + cw - 32 - 120 - 12 - 88 + 0.5, cy + ch - 72 + 0.5, 87, 39, 6);
  g.fill();
  g.stroke();
  g.fillStyle = '#374151';
  g.fillText('Cancel', cx + cw - 32 - 120 - 12 - 44, cy + ch - 52);
  g.textAlign = 'left';
  // a toast that is 4px off the grid, for the eagle-eyed
  g.fillStyle = '#111827';
  g.beginPath();
  g.roundRect(w - 32 - 260, h - 28 - 52, 260, 52, 8);
  g.fill();
  g.fillStyle = '#34d399';
  g.beginPath();
  g.arc(w - 32 - 260 + 26, h - 28 - 26, 6, 0, 7);
  g.fill();
  g.fillStyle = '#f9fafb';
  g.font = `500 13px ${sans}`;
  g.fillText('Deployment finished in 42s', w - 32 - 260 + 44, h - 28 - 26);
  return c;
}

// ---------------------------------------------------------------- state
const S = {
  img: null,
  pix: null,
  iw: 0,
  ih: 0,
  name: '',
  demo: true,
  z: 1,
  ox: 0,
  oy: 0,
  tool: 'snap',
  pins: [],
  drag: null,
  pan: null,
  colA: null,
  colB: null,
  hover: null,
  dirty: true,
  hits: [],
  flash: '',
  flashT: 0,
  space: false,
  mouse: null,
};
function setImage(src, name, demo) {
  const c = new OffscreenCanvas(src.width, src.height);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0);
  S.img = c;
  S.iw = c.width;
  S.ih = c.height;
  S.pix = g.getImageData(0, 0, c.width, c.height).data;
  S.name = name || '';
  S.demo = Boolean(demo);
  S.pins = [];
  fit();
}
function fit() {
  const z = Math.min((VW - 48) / S.iw, (VH - 48) / S.ih);
  // whole-number zooms keep pixels crisp; below 1 any value will do
  S.z = z >= 1 ? Math.max(1, Math.floor(z)) : z;
  S.ox = VX + (VW - S.iw * S.z) / 2;
  S.oy = VY + (VH - S.ih * S.z) / 2;
  S.dirty = true;
}
function zoomAt(sx, sy, nz) {
  nz = clamp(nz, 0.05, 64);
  const ix = (sx - S.ox) / S.z;
  const iy = (sy - S.oy) / S.z;
  S.z = nz;
  S.ox = sx - ix * nz;
  S.oy = sy - iy * nz;
  S.dirty = true;
}
const ZOOMS = [0.1, 0.125, 0.2, 0.25, 0.333, 0.5, 0.667, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
const stepZoom = dir => {
  if (dir > 0) return ZOOMS.find(v => v > S.z + 1e-6) || 64;
  return [...ZOOMS].reverse().find(v => v < S.z - 1e-6) || 0.1;
};
const toImg = (sx, sy) => [Math.floor((sx - S.ox) / S.z), Math.floor((sy - S.oy) / S.z)];
const inImg = (x, y) => x >= 0 && y >= 0 && x < S.iw && y < S.ih;
const rgbAt = (x, y) => {
  const i = (y * S.iw + x) * 4;
  return [S.pix[i], S.pix[i + 1], S.pix[i + 2]];
};
const same = (x, y, c, tol) => {
  const i = (y * S.iw + x) * 4;
  const p = S.pix;
  return Math.abs(p[i] - c[0]) <= tol && Math.abs(p[i + 1] - c[1]) <= tol && Math.abs(p[i + 2] - c[2]) <= tol;
};
// From a pixel, run out in all four directions until the colour changes: the gap you are standing in.
function snapAt(x, y, tol) {
  const c = rgbAt(x, y);
  let l = x,
    r = x,
    t = y,
    b = y;
  while (l > 0 && same(l - 1, y, c, tol)) l--;
  while (r < S.iw - 1 && same(r + 1, y, c, tol)) r++;
  while (t > 0 && same(x, t - 1, c, tol)) t--;
  while (b < S.ih - 1 && same(x, b + 1, c, tol)) b++;
  return { type: 'gap', x, y, l, r: r + 1, t, b: b + 1 };
}

// ---------------------------------------------------------------- drawing helpers
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, Math.abs(h) / 2, Math.abs(w) / 2));
}
function button(ctx, x, y, label, on, act, key) {
  ctx.font = font(12.5, 600);
  const kw = key ? ctx.measureText(key).width + 10 : 0;
  const w = ctx.measureText(label).width + 22 + kw;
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
  if (key) {
    ctx.fillStyle = on ? alpha(T.onAccent, 0.7) : T.faint;
    ctx.font = font(11, 600, true);
    ctx.fillText(key, x + w - kw - 2, y + 14.5);
  }
  S.hits.push({ x, y, w, h: 28, act });
  return w;
}
function pill(ctx, x, y, text, bg, fg) {
  ctx.font = font(11.5, 700, true);
  const w = ctx.measureText(text).width + 12;
  rr(ctx, x - w / 2, y - 10, w, 20, 5);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 0.5);
  ctx.textAlign = 'left';
}
const unitText = (px, scale) => {
  const v = px / scale;
  return (Number.isInteger(v) ? String(v) : v.toFixed(1)) + (scale === 1 ? '' : '');
};

// draws one measurement in screen space (or image space when z = 1 and origin 0, for export)
function drawMeasure(ctx, m, view, colour, scale, ghost) {
  const sx = x => view.ox + x * view.z;
  const sy = y => view.oy + y * view.z;
  const ink = '#ffffff';
  ctx.save();
  ctx.globalAlpha = ghost ? 0.9 : 1;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.5;
  if (m.type === 'gap') {
    const my = sy(m.y + 0.5);
    const mx = sx(m.x + 0.5);
    const hw = m.r - m.l;
    const vh = m.b - m.t;
    ctx.beginPath();
    ctx.moveTo(sx(m.l), my);
    ctx.lineTo(sx(m.r), my);
    ctx.moveTo(sx(m.l), my - 5);
    ctx.lineTo(sx(m.l), my + 5);
    ctx.moveTo(sx(m.r), my - 5);
    ctx.lineTo(sx(m.r), my + 5);
    ctx.moveTo(mx, sy(m.t));
    ctx.lineTo(mx, sy(m.b));
    ctx.moveTo(mx - 5, sy(m.t));
    ctx.lineTo(mx + 5, sy(m.t));
    ctx.moveTo(mx - 5, sy(m.b));
    ctx.lineTo(mx + 5, sy(m.b));
    ctx.stroke();
    if (hw < S.iw) pill(ctx, (sx(m.l) + sx(m.r)) / 2, my - 14, unitText(hw, scale), colour, ink);
    if (vh < S.ih)
      pill(
        ctx,
        mx + 4 + ctx.measureText(unitText(vh, scale)).width / 2 + 10,
        (sy(m.t) + sy(m.b)) / 2,
        unitText(vh, scale),
        colour,
        ink,
      );
  } else {
    const x = Math.min(m.x0, m.x1),
      y = Math.min(m.y0, m.y1);
    const w = Math.abs(m.x1 - m.x0),
      h = Math.abs(m.y1 - m.y0);
    ctx.fillStyle = alpha(colour, 0.12);
    ctx.fillRect(sx(x), sy(y), w * view.z, h * view.z);
    ctx.strokeRect(sx(x), sy(y), w * view.z, h * view.z);
    pill(ctx, sx(x) + (w * view.z) / 2, sy(y + h) + 14, `${unitText(w, scale)} × ${unitText(h, scale)}`, colour, ink);
  }
  ctx.restore();
}

function drawLoupe(ctx, ix, iy, scale) {
  const m = S.mouse;
  const N = 13,
    P = 9,
    size = N * P;
  let x = m.x + 22,
    y = m.y + 22;
  if (x + size + 8 > VW) x = m.x - size - 22;
  if (y + size + 40 > VY + VH) y = m.y - size - 50;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.35)';
  ctx.shadowBlur = 16;
  rr(ctx, x - 4, y - 4, size + 8, size + 36, T.radiusSm + 2);
  ctx.fillStyle = T.panel;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.fillStyle = '#808080';
  ctx.fillRect(x, y, size, size);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const px = ix - 6 + i,
        py = iy - 6 + j;
      if (!inImg(px, py)) continue;
      const c = rgbAt(px, py);
      ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      ctx.fillRect(x + i * P, y + j * P, P, P);
    }
  }
  ctx.strokeStyle = 'rgba(128,128,128,.25)';
  ctx.lineWidth = 1;
  for (let i = 1; i < N; i++) {
    ctx.beginPath();
    ctx.moveTo(x + i * P + 0.5, y);
    ctx.lineTo(x + i * P + 0.5, y + size);
    ctx.moveTo(x, y + i * P + 0.5);
    ctx.lineTo(x + size, y + i * P + 0.5);
    ctx.stroke();
  }
  const c = rgbAt(ix, iy);
  ctx.strokeStyle = lum(c) > 0.4 ? '#000000' : '#ffffff';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 6 * P, y + 6 * P, P, P);
  ctx.restore();
  ctx.fillStyle = T.text;
  ctx.font = font(12, 700, true);
  ctx.textBaseline = 'middle';
  ctx.fillText(toHex(...c), x + 2, y + size + 16);
  ctx.fillStyle = T.muted;
  ctx.font = font(11.5, 500, true);
  ctx.textAlign = 'right';
  ctx.fillText(`${unitText(ix, scale)}, ${unitText(iy, scale)}`, x + size - 2, y + size + 16);
  ctx.textAlign = 'left';
}

function swatch(ctx, x, y, c, label, act) {
  rr(ctx, x, y, 40, 40, T.radiusSm);
  if (c) {
    ctx.fillStyle = toHex(...c);
    ctx.fill();
  }
  ctx.strokeStyle = T.line;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = T.faint;
  ctx.font = font(11, 700);
  ctx.fillText(label, x + 50, y + 9);
  ctx.fillStyle = c ? T.text : T.faint;
  ctx.font = font(13, 600, true);
  ctx.fillText(c ? toHex(...c) : 'not picked', x + 50, y + 26);
  if (c) {
    const [h, s, l] = rgbToHsl(c);
    ctx.fillStyle = T.muted;
    ctx.font = font(11, 500, true);
    ctx.fillText(`rgb ${c.join(' ')} · hsl ${h} ${s} ${l}`, x + 50, y + 41);
    S.hits.push({ x, y, w: SIDE - 32, h: 44, act });
  }
}

function drawSidebar(ctx, params, scale) {
  const x = W - SIDE;
  ctx.fillStyle = T.panel;
  ctx.fillRect(x, 0, SIDE, H);
  ctx.strokeStyle = T.line;
  ctx.beginPath();
  ctx.moveTo(x + 0.5, 0);
  ctx.lineTo(x + 0.5, H);
  ctx.stroke();
  let y = 26;
  const head = s => {
    ctx.fillStyle = T.muted;
    ctx.font = font(11, 700);
    ctx.textBaseline = 'middle';
    ctx.fillText(s.toUpperCase(), x + 16, y);
    y += 22;
  };
  head('Image');
  ctx.fillStyle = T.text;
  ctx.font = font(13, 600);
  ctx.fillText(S.demo ? 'Demo screen (paste your own)' : S.name || 'Pasted image', x + 16, y);
  y += 20;
  ctx.fillStyle = T.muted;
  ctx.font = font(12, 500, true);
  ctx.fillText(
    `${S.iw} × ${S.ih} px${scale > 1 ? ` · ${unitText(S.iw, scale)} × ${unitText(S.ih, scale)} at ${scale}x` : ''}`,
    x + 16,
    y,
  );
  y += 32;

  head('Colours');
  const copyHex = c => () => {
    S.copy = toHex(...c);
    S.flash = 'Copied ' + S.copy;
    S.flashT = 1.6;
  };
  swatch(ctx, x + 16, y, S.colA, 'A · FOREGROUND (click)', S.colA ? copyHex(S.colA) : null);
  y += 54;
  swatch(ctx, x + 16, y, S.colB, 'B · BACKGROUND (shift+click)', S.colB ? copyHex(S.colB) : null);
  y += 58;
  if (S.colA && S.colB) {
    const ratio = contrast(S.colA, S.colB);
    rr(ctx, x + 16, y - 4, SIDE - 32, 104, T.radiusSm);
    ctx.fillStyle = toHex(...S.colB);
    ctx.fill();
    ctx.strokeStyle = T.line;
    ctx.stroke();
    ctx.fillStyle = toHex(...S.colA);
    ctx.font = `700 30px ${T.sans}`;
    ctx.fillText('Aa', x + 30, y + 26);
    ctx.font = `400 13px ${T.sans}`;
    ctx.fillText('The quick brown fox', x + 30, y + 58);
    ctx.font = `700 22px ${T.mono}`;
    ctx.textAlign = 'right';
    ctx.fillText(ratio.toFixed(2) + ':1', x + SIDE - 30, y + 26);
    ctx.textAlign = 'left';
    const checks = [
      ['AA', 4.5],
      ['AAA', 7],
      ['AA large', 3],
      ['UI 3:1', 3],
    ];
    let bx = x + 26;
    for (const [label, need] of checks) {
      const pass = ratio >= need;
      ctx.font = font(11, 700);
      const w = ctx.measureText(label).width + 26;
      rr(ctx, bx, y + 74, w, 20, 10);
      ctx.fillStyle = pass ? T.ok : T.err;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText((pass ? '✓ ' : '✕ ') + label, bx + 7, y + 84.5);
      bx += w + 5;
    }
    y += 116;
  } else {
    ctx.fillStyle = T.faint;
    ctx.font = font(12);
    ctx.fillText('Pick two colours to check WCAG contrast.', x + 16, y);
    y += 28;
  }

  y += 8;
  head(`Pins (${S.pins.length})`);
  if (!S.pins.length) {
    ctx.fillStyle = T.faint;
    ctx.font = font(12);
    ctx.fillText('Click while measuring to pin a result.', x + 16, y);
    y += 20;
  }
  const show = S.pins.slice(-Math.max(1, Math.floor((H - y - 50) / 26)));
  show.forEach(m => {
    const text =
      m.type === 'gap'
        ? `gap  ${unitText(m.r - m.l, scale)} wide · ${unitText(m.b - m.t, scale)} tall`
        : `box  ${unitText(Math.abs(m.x1 - m.x0), scale)} × ${unitText(Math.abs(m.y1 - m.y0), scale)}`;
    ctx.fillStyle = T.text;
    ctx.font = font(12, 500, true);
    ctx.fillText(text, x + 16, y);
    const idx = S.pins.indexOf(m);
    ctx.fillStyle = T.faint;
    ctx.font = font(13, 600);
    ctx.textAlign = 'right';
    ctx.fillText('×', W - 18, y);
    ctx.textAlign = 'left';
    S.hits.push({ x: W - 32, y: y - 11, w: 22, h: 22, act: () => S.pins.splice(idx, 1) });
    y += 26;
  });
  ctx.fillStyle = T.faint;
  ctx.font = font(11.5);
  ctx.fillText(`Units: ${scale === 1 ? 'image pixels' : `CSS px (image ÷ ${scale})`}`, x + 16, H - 16);
}

// ---------------------------------------------------------------- export: image + pins at 1:1
async function annotated(params, scale, colour) {
  const c = new OffscreenCanvas(S.iw, S.ih);
  const g = c.getContext('2d');
  g.drawImage(S.img, 0, 0);
  g.font = font(11.5, 700, true);
  g.textBaseline = 'middle';
  for (const m of S.pins) drawMeasure(g, m, { ox: 0, oy: 0, z: 1 }, colour, scale);
  return c.convertToBlob({ type: 'image/png' });
}

return {
  live: {
    width: W,
    height: H,
    fps: 60,
    wide: true,
    caption: 'Pixel Inspector: paste or drop a screenshot, then measure gaps and check colour contrast.',
    async setup(ctx, info) {
      if (info.theme) applyTheme(info.theme);
      if (info.kept) {
        try {
          const bmp = await createImageBitmap(info.kept);
          setImage(bmp, 'Last screenshot (kept on this device)', false);
          bmp.close();
          return;
        } catch (_) {}
      }
      setImage(demoImage(), '', true);
    },
    async frame(ctx, info) {
      const params = info.params || {};
      if (info.theme && applyTheme(info.theme)) S.dirty = true;
      const scale = parseInt(params.scale, 10) || 1;
      const tol = clamp(Number(params.tolerance) || 0, 0, 128);
      const colour = /^#[0-9a-f]{6}$/i.test(params.colour || '') ? params.colour : '#ff2d6f';
      const pkey = `${scale}|${tol}|${colour}|${params.grid}`;
      if (pkey !== S.pkey) {
        S.pkey = pkey;
        S.dirty = true;
      }
      const out = {};
      S.mouse = info.mouse && info.mouse.inside ? info.mouse : null;
      const inView = (x, y) => x >= VX && x < VX + VW && y >= VY && y < VY + VH;
      const hitAt = (x, y) => {
        for (let i = S.hits.length - 1; i >= 0; i--) {
          const h = S.hits[i];
          if (h.act && x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
        }
        return null;
      };
      const pickAt = (sx, sy, toB) => {
        const [ix, iy] = toImg(sx, sy);
        if (!inImg(ix, iy)) return;
        if (toB) S.colB = rgbAt(ix, iy);
        else S.colA = rgbAt(ix, iy);
      };

      // ------------------------------------------------ events
      for (const ev of info.events || []) {
        S.dirty = true;
        if (ev.type === 'image') {
          setImage(ev.bitmap, ev.name || (ev.source === 'paste' ? 'Pasted screenshot' : 'Dropped image'), false);
          ev.bitmap.close();
          out.keep = S.img;
          S.flash = `Loaded ${S.iw} × ${S.ih}; kept on this device for next time`;
          S.flashT = 2.2;
        } else if (ev.type === 'key') {
          const k = ev.key;
          if (ev.ctrl) {
            if (k === 'c') {
              const hx = S.hover ? toHex(...rgbAt(S.hover[0], S.hover[1])) : S.colA ? toHex(...S.colA) : '';
              if (hx) {
                out.copy = hx;
                S.flash = 'Copied ' + hx;
                S.flashT = 1.6;
              }
            } else if (k === 's') S.wantSave = true;
            else if (k === 'z') S.pins.pop();
            continue;
          }
          if (k === ' ') S.space = !ev.repeat || S.space;
          else if (k === 'g' || k === 'G') S.tool = 'snap';
          else if (k === 'm' || k === 'M') S.tool = 'box';
          else if (k === 'i' || k === 'I') S.tool = 'pick';
          else if (k === 'h' || k === 'H') S.tool = 'hand';
          else if (k === '0') fit();
          else if (k === '1') zoomAt(VX + VW / 2, VY + VH / 2, 1);
          else if (k === '+' || k === '=') zoomAt(VX + VW / 2, VY + VH / 2, stepZoom(1));
          else if (k === '-' || k === '_') zoomAt(VX + VW / 2, VY + VH / 2, stepZoom(-1));
          else if (k === 'x' || k === 'X') [S.colA, S.colB] = [S.colB, S.colA];
          else if (k === 'Delete' || k === 'Backspace') S.pins = [];
          else if (k === 'Escape') S.drag = null;
          else if (k.startsWith('Arrow')) {
            const d = ev.shift ? 120 : 30;
            if (k === 'ArrowLeft') S.ox += d;
            if (k === 'ArrowRight') S.ox -= d;
            if (k === 'ArrowUp') S.oy += d;
            if (k === 'ArrowDown') S.oy -= d;
          }
        } else if (ev.type === 'down') {
          const hit = hitAt(ev.x, ev.y);
          if (hit && ev.button === 0) {
            hit.act();
            continue;
          }
          if (!inView(ev.x, ev.y)) continue;
          if (ev.button === 1 || S.tool === 'hand' || (info.keys || []).includes(' ')) {
            S.pan = { x: ev.x, y: ev.y, ox: S.ox, oy: S.oy };
          } else if (ev.button === 2) {
            pickAt(ev.x, ev.y, true);
          } else if (S.tool === 'pick' || ev.alt) {
            pickAt(ev.x, ev.y, ev.shift);
          } else if (S.tool === 'box') {
            const [ix, iy] = toImg(ev.x, ev.y);
            S.drag = {
              type: 'box',
              x0: clamp(ix, 0, S.iw),
              y0: clamp(iy, 0, S.ih),
              x1: clamp(ix, 0, S.iw),
              y1: clamp(iy, 0, S.ih),
            };
          } else if (S.tool === 'snap') {
            if (ev.shift) pickAt(ev.x, ev.y, true);
            else if (S.hover) S.pins.push(snapAt(S.hover[0], S.hover[1], tol));
          }
        } else if (ev.type === 'move') {
          if (S.pan) {
            S.ox = S.pan.ox + ev.x - S.pan.x;
            S.oy = S.pan.oy + ev.y - S.pan.y;
          } else if (S.drag) {
            const [ix, iy] = toImg(ev.x + S.z / 2, ev.y + S.z / 2);
            S.drag.x1 = clamp(ix, 0, S.iw);
            S.drag.y1 = clamp(iy, 0, S.ih);
          }
        } else if (ev.type === 'up') {
          S.pan = null;
          if (S.drag) {
            if (Math.abs(S.drag.x1 - S.drag.x0) > 0 && Math.abs(S.drag.y1 - S.drag.y0) > 0) S.pins.push(S.drag);
            S.drag = null;
          }
        } else if (ev.type === 'wheel' && inView(ev.x, ev.y)) {
          const f = Math.exp(-clamp(ev.deltaY, -400, 400) * 0.0025);
          let nz = S.z * f;
          // settle on whole numbers once zoomed in, so pixels stay square
          if (nz > 1.5)
            nz =
              Math.round(nz) === Math.round(S.z) ? (f > 1 ? Math.round(S.z) + 1 : Math.round(S.z) - 1) : Math.round(nz);
          zoomAt(ev.x, ev.y, nz);
        }
      }
      if (S.space && !(info.keys || []).includes(' ')) S.space = false;
      if (S.copy) {
        out.copy = S.copy;
        S.copy = null;
      }

      // ------------------------------------------------ hover
      S.hover = null;
      if (S.mouse && inView(S.mouse.x, S.mouse.y)) {
        const [ix, iy] = toImg(S.mouse.x, S.mouse.y);
        if (inImg(ix, iy)) S.hover = [ix, iy];
      }
      const mk = (S.hover ? S.hover.join() : '') + '|' + (S.mouse ? `${S.mouse.x | 0},${S.mouse.y | 0}` : '');
      if (mk !== S.mk) {
        S.mk = mk;
        S.dirty = true;
      }
      if (S.flashT > 0) S.dirty = true;

      // ------------------------------------------------ draw
      if (S.dirty) {
        S.dirty = false;
        S.hits = [];
        ctx.fillStyle = T.bg;
        ctx.fillRect(0, 0, W, H);
        // checkerboard under the image, so transparent screenshots read as transparent
        ctx.save();
        ctx.beginPath();
        ctx.rect(VX, VY, VW, VH);
        ctx.clip();
        const ix0 = S.ox,
          iy0 = S.oy,
          iw = S.iw * S.z,
          ih = S.ih * S.z;
        ctx.fillStyle = T.dark ? '#2a2d35' : '#e6e7ea';
        ctx.fillRect(ix0, iy0, iw, ih);
        ctx.imageSmoothingEnabled = S.z < 1;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(S.img, ix0, iy0, iw, ih);
        ctx.strokeStyle = alpha(T.text, 0.15);
        ctx.lineWidth = 1;
        ctx.strokeRect(ix0 - 0.5, iy0 - 0.5, iw + 1, ih + 1);
        // pixel grid when zoomed in far enough to see single pixels
        if (S.z >= 8 && params.grid !== false && params.grid !== 'false') {
          const x0 = Math.max(0, Math.floor((VX - S.ox) / S.z)),
            x1 = Math.min(S.iw, Math.ceil((VX + VW - S.ox) / S.z));
          const y0 = Math.max(0, Math.floor((VY - S.oy) / S.z)),
            y1 = Math.min(S.ih, Math.ceil((VY + VH - S.oy) / S.z));
          ctx.strokeStyle = 'rgba(128,128,128,0.22)';
          ctx.beginPath();
          for (let x = x0; x <= x1; x++) {
            const sx = Math.round(S.ox + x * S.z) + 0.5;
            ctx.moveTo(sx, S.oy + y0 * S.z);
            ctx.lineTo(sx, S.oy + y1 * S.z);
          }
          for (let y = y0; y <= y1; y++) {
            const sy = Math.round(S.oy + y * S.z) + 0.5;
            ctx.moveTo(S.ox + x0 * S.z, sy);
            ctx.lineTo(S.ox + x1 * S.z, sy);
          }
          ctx.stroke();
        }
        ctx.font = font(11.5, 700, true);
        ctx.textBaseline = 'middle';
        for (const m of S.pins) drawMeasure(ctx, m, S, colour, scale);
        // the loupe goes under the live measurement, so its numbers are never hidden
        if (S.hover && !S.pan && S.tool !== 'hand') drawLoupe(ctx, S.hover[0], S.hover[1], scale);
        ctx.font = font(11.5, 700, true);
        ctx.textBaseline = 'middle';
        if (S.drag) drawMeasure(ctx, S.drag, S, colour, scale, true);
        else if (S.hover && S.tool === 'snap' && !S.pan)
          drawMeasure(ctx, snapAt(S.hover[0], S.hover[1], tol), S, colour, scale, true);
        ctx.restore();

        // header
        ctx.fillStyle = T.bg;
        ctx.fillRect(0, 0, VW, TOP);
        ctx.fillStyle = T.text;
        ctx.font = font(20, 700);
        ctx.textBaseline = 'middle';
        ctx.fillText('Pixel Inspector', 18, 28);
        let bx = 190;
        const tools = [
          ['Snap gaps', 'snap', 'G'],
          ['Measure', 'box', 'M'],
          ['Pick', 'pick', 'I'],
          ['Hand', 'hand', 'H'],
        ];
        for (const [label, id, key] of tools)
          bx +=
            button(
              ctx,
              bx,
              14,
              label,
              S.tool === id,
              () => {
                S.tool = id;
              },
              key,
            ) + 6;
        bx += 10;
        bx += button(ctx, bx, 14, 'Fit', false, fit, '0') + 6;
        bx += button(ctx, bx, 14, '1:1', false, () => zoomAt(VX + VW / 2, VY + VH / 2, 1), '1') + 6;
        bx +=
          button(ctx, bx, 14, 'Save', false, () => {
            S.wantSave = true;
          }) + 6;
        if (!S.demo)
          bx +=
            button(ctx, bx, 14, 'Demo', false, () => {
              setImage(demoImage(), '', true);
              S.keepNull = true;
            }) + 6;

        // footer
        ctx.fillStyle = T.faint;
        ctx.font = font(11.5);
        const zt = S.z >= 1 ? `${Math.round(S.z * 100)}%` : `${(S.z * 100).toFixed(0)}%`;
        const hint =
          S.tool === 'snap'
            ? 'hover a gap to measure it, click to pin'
            : S.tool === 'box'
              ? 'drag a box to measure it'
              : S.tool === 'pick'
                ? 'click picks A, shift+click picks B'
                : 'drag to pan';
        ctx.fillText(
          `${zt} · ${hint} · paste (Ctrl+V) or drop a screenshot · wheel zooms · space-drag pans`,
          18,
          H - 13,
        );

        drawSidebar(ctx, params, scale);

        if (S.flashT > 0) {
          S.flashT -= info.dt || 0.016;
          ctx.save();
          ctx.globalAlpha = clamp(S.flashT * 2, 0, 1);
          ctx.font = font(13, 600);
          const w = ctx.measureText(S.flash).width + 32;
          rr(ctx, (VW - w) / 2, H - 76, w, 36, 18);
          ctx.fillStyle = T.accent;
          ctx.fill();
          ctx.fillStyle = T.onAccent;
          ctx.textAlign = 'center';
          ctx.fillText(S.flash, VW / 2, H - 57.5);
          ctx.restore();
        }
      }
      if (S.keepNull) {
        S.keepNull = false;
        out.keep = null;
      }
      if (S.copy) {
        out.copy = S.copy;
        S.copy = null;
      }
      if (S.wantSave) {
        S.wantSave = false;
        out.download = {
          name: S.demo ? 'pixel-inspector-demo.png' : 'annotated-screenshot.png',
          blob: await annotated(params, scale, colour),
        };
      }

      const overHit = S.mouse && hitAt(S.mouse.x, S.mouse.y);
      out.cursor = S.pan
        ? 'grabbing'
        : overHit
          ? 'pointer'
          : S.tool === 'hand' || S.space
            ? 'grab'
            : S.hover
              ? 'crosshair'
              : 'default';
      if (S.hover) {
        const c = rgbAt(S.hover[0], S.hover[1]);
        out.hud = `${S.hover[0]}, ${S.hover[1]} · ${toHex(...c)} · ${Math.round(S.z * 100)}%`;
      } else out.hud = `${S.iw} × ${S.ih} · ${Math.round(S.z * 100)}%`;
      return out;
    },
  },
};
