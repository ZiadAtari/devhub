/* =============================================================================
   COLOUR: convert between HEX, RGB, HSL, HWB and OKLCH, check WCAG contrast,
   and get tints/shades plus CSS variables. Accepts any CSS colour string.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './color.css';

const { $, esc, icon, store } = DevHub;

// Let the browser parse any CSS colour (named, hex, rgb(), hsl(), oklch()…) via a canvas.
const ctx2d = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
function parse(s) {
  s = s.trim();
  if (/^[0-9a-f]{3,8}$/i.test(s)) s = '#' + s;
  ctx2d.canvas.width = ctx2d.canvas.height = 1;
  ctx2d.fillStyle = '#010203';
  ctx2d.fillStyle = s;
  const a = ctx2d.fillStyle;
  ctx2d.fillStyle = '#030201';
  ctx2d.fillStyle = s;
  if (ctx2d.fillStyle !== a) throw new Error('Not a colour CSS understands');
  ctx2d.clearRect(0, 0, 1, 1);
  ctx2d.fillRect(0, 0, 1, 1);
  const d = ctx2d.getImageData(0, 0, 1, 1).data;
  const m = /^rgba?\(([^)]+)\)$/.exec(a);
  if (m) {
    const p = m[1].split(',').map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 };
  }
  return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
}
const hex2 = n => Math.round(n).toString(16).padStart(2, '0');
const toHex = c => '#' + hex2(c.r) + hex2(c.g) + hex2(c.b) + (c.a < 1 ? hex2(c.a * 255) : '');
function toHsl({ r, g, b }) {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx + mn) / 2;
  let h = 0,
    s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}
function fromHsl(h, s, l) {
  s /= 100;
  l /= 100;
  const k = n => (n + h / 30) % 12,
    a = s * Math.min(l, 1 - l),
    f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255, a: 1 };
}
const lin = v => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const lum = c => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
const over = (f, b) => ({
  r: f.r * f.a + b.r * (1 - f.a),
  g: f.g * f.a + b.g * (1 - f.a),
  b: f.b * f.a + b.b * (1 - f.a),
  a: 1,
}); // alpha-composite f onto opaque b
const contrast = (a, b) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
function toOklch(c) {
  const r = lin(c.r),
    g = lin(c.g),
    b = lin(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
    m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L: L * 100, C, H };
}
const f1 = n => +n.toFixed(1),
  f3 = n => +n.toFixed(3);

DevHub.register({
  id: 'color',
  order: 54,
  name: 'Colour',
  group: 'Web & network',
  icon: 'palette',
  kit: 'web',
  desc: 'HEX, RGB, HSL, OKLCH conversion, WCAG contrast, tints and shades',
  keywords: 'color colour hex rgb hsl hwb oklch convert contrast wcag accessibility a11y palette tint shade css picker',
  detect: {
    priority: 46,
    test: ({ raw, one }) =>
      one &&
      ((/^(#?[0-9a-f]{3,4}|#?[0-9a-f]{6}|#?[0-9a-f]{8})$/i.test(raw) &&
        (raw[0] === '#' || (/[a-f]/i.test(raw) && !/^0[bx]/i.test(raw)))) ||
        /^(rgba?|hsla?|oklch)\(/i.test(raw)) && { what: 'a colour', label: 'Convert this colour' },
  },
  render(el, ctx) {
    el.innerHTML = `<div class="narrow" style="max-width:980px"><div class="panel"><div class="row" style="gap:12px;align-items:stretch"><label class="co-swatch" id="co-sw"><input type="color" id="co-pick"></label>
        <div style="flex:1"><input class="input mono" id="co-in" style="width:100%;font-size:18px;height:46px" spellcheck="false" placeholder="#3b6cf0 · rgb(59 108 240) · hsl(224 86% 59%) · tomato · oklch(…)"><div id="co-err"></div>
        <div class="kv" id="co-out" style="margin-top:12px;grid-template-columns:70px 1fr auto"></div></div></div></div>
      <div class="grid2"><div class="panel"><div class="panel-head"><h3>Contrast (WCAG 2)</h3></div><div class="row"><span class="muted">Against</span><input class="input mono sm" id="co-bg" style="width:140px"><button class="btn sm ghost" id="co-swap">${icon('swap', 13)} Swap</button></div><div id="co-con" style="margin-top:12px"></div></div>
        <div class="panel"><div class="panel-head"><h3>Tints & shades</h3><span class="faint" style="font-size:12.5px">click to copy</span></div><div class="co-scale" id="co-scale"></div><div class="lbl" style="margin-top:14px">CSS variables</div><pre class="code-out" id="co-css" style="min-height:0;font-size:12px"></pre></div></div></div>`;
    const inp = $('#co-in', el),
      bg = $('#co-bg', el);
    function run() {
      $('#co-err', el).innerHTML = '';
      let c;
      try {
        c = parse(inp.value || '#000');
      } catch (e) {
        $('#co-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        return;
      }
      store.set('color-last', inp.value);
      store.set('color-bg', bg.value);
      const h = toHsl(c),
        ok = toOklch(c),
        hx = toHex(c),
        a = c.a < 1 ? ` / ${f3(c.a)}` : '';
      $('#co-sw', el).style.background = hx;
      $('#co-pick', el).value = hx.slice(0, 7);
      const w = Math.min(c.r, c.g, c.b) / 2.55,
        bk = 100 - Math.max(c.r, c.g, c.b) / 2.55;
      const rows = [
        ['HEX', hx.toUpperCase()],
        ['RGB', `rgb(${c.r} ${c.g} ${c.b}${a})`],
        ['HSL', `hsl(${f1(h.h)} ${f1(h.s)}% ${f1(h.l)}%${a})`],
        ['HWB', `hwb(${f1(h.h)} ${f1(w)}% ${f1(bk)}%${a})`],
        ['OKLCH', `oklch(${f1(ok.L)}% ${f3(ok.C)} ${f1(ok.H)}${a})`],
        ['Legacy', c.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${f3(c.a)})` : `rgb(${c.r}, ${c.g}, ${c.b})`],
        ['Android', '#' + hex2(c.a * 255).toUpperCase() + hx.slice(1, 7).toUpperCase()],
        ['Float', `${f3(c.r / 255)}, ${f3(c.g / 255)}, ${f3(c.b / 255)}`],
      ];
      $('#co-out', el).innerHTML = rows
        .map(
          ([k, v]) =>
            `<div class="k">${k}</div><div class="v">${esc(v)}</div><button class="btn sm ghost icon" data-copy-text="${esc(v)}" aria-label="Copy value">${icon('copy', 13)}</button>`,
        )
        .join('');
      let b;
      try {
        b = parse(bg.value || '#fff');
      } catch (e) {
        $('#co-con', el).innerHTML = `<div class="msg err">Second colour: ${esc(e.message)}</div>`;
      }
      if (b) {
        const bo = over(b, { r: 255, g: 255, b: 255 }),
          cr = contrast(over(c, bo), bo),
          pass = (t, r) => `<span class="chip ${cr >= r ? 'ok' : 'err'}">${cr >= r ? '✓' : '✗'} ${t}</span>`;
        $('#co-con', el).innerHTML =
          `<div class="co-prev" style="background:${toHex(bo)};color:${hx}"><b>Aa</b> The quick brown fox <span style="font-size:12px">small text</span></div><div class="row" style="margin-top:10px;gap:6px"><b style="font-size:20px;margin-right:6px">${cr.toFixed(2)}:1</b>${pass('AA text', 4.5)}${pass('AA large', 3)}${pass('AAA text', 7)}${pass('UI / icons', 3)}</div>${c.a < 1 || b.a < 1 ? '<div class="faint" style="font-size:12px;margin-top:6px">Transparent colours are blended over the background (and a transparent background over white) before measuring.</div>' : ''}`;
      }
      const steps = [95, 90, 80, 70, 60, 50, 40, 30, 20, 10];
      const scale = steps.map(l => toHex(fromHsl(h.h, h.s, l)));
      $('#co-scale', el).innerHTML = scale
        .map(
          (x, i) =>
            `<button style="background:${x};color:${lum(parse(x)) > 0.4 ? '#000' : '#fff'}" data-copy-text="${x}" title="${x}">${i === 0 ? 50 : i * 100}</button>`,
        )
        .join('');
      $('#co-css', el).textContent =
        `:root {\n${scale.map((x, i) => `  --color-${i === 0 ? 50 : i * 100}: ${x};`).join('\n')}\n}`;
    }
    $('#co-pick', el).oninput = e => {
      inp.value = e.target.value;
      run();
    };
    $('#co-swap', el).onclick = () => {
      [inp.value, bg.value] = [bg.value, inp.value];
      run();
    };
    inp.oninput = run;
    bg.oninput = run;
    inp.value = ctx.input != null ? ctx.input.trim() : store.get('color-last', '#3b6cf0');
    bg.value = store.get('color-bg', '#ffffff');
    run();
    inp.focus();
  },
});
