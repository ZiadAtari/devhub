/* =============================================================================
   NUMBERS: a programmer's calculator. Bases, two's complement, a clickable bit
   view, bitwise expressions, IEEE-754 floats, byte sizes and durations.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './numbers.css';

const { $, esc, icon, store } = DevHub;

// Tiny BigInt expression parser: + - * / % ** & | ^ ~ << >> ( ), literals in any base. No eval (blocked by the CSP anyway).
// Only the chosen operator is evaluated (building a table of all of them ran l << r and l ** r for
// every operator, so `5 + 0` failed). Results are capped so a huge power or shift can't freeze the page.
const MAX_BITS = 4096n;
function apply(op, l, r) {
  const bits = x => BigInt((x < 0n ? -x : x).toString(2).length);
  switch (op) {
    case '|':
      return l | r;
    case '^':
      return l ^ r;
    case '&':
      return l & r;
    case '+':
      return l + r;
    case '-':
      return l - r;
    case '*':
      return l * r;
    case '/':
      return l / r;
    case '%':
      return l % r;
    case '<<':
      if (r < 0n) return l >> -r;
      if (bits(l) + r > MAX_BITS) throw new Error('Result too large (over 4096 bits)');
      return l << r;
    case '>>':
      if (r < 0n) {
        if (bits(l) - r > MAX_BITS) throw new Error('Result too large (over 4096 bits)');
        return l << -r;
      }
      return l >> r;
    case '**':
      if (r < 0n) throw new Error('Negative exponents are not supported for integers');
      if (l !== 0n && l !== 1n && l !== -1n && bits(l) * r > MAX_BITS + 64n)
        throw new Error('Result too large (over 4096 bits)');
      return l ** r;
  }
  throw new Error(`Unknown operator "${op}"`);
}
function evalExpr(src) {
  const toks = src.replace(/_/g, '').match(/0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+|\*\*|<<|>>|[-+*/%&|^~()]|\S/gi) || [];
  let i = 0;
  const peek = () => toks[i],
    next = () => toks[i++];
  const prec = { '|': 1, '^': 2, '&': 3, '<<': 4, '>>': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '**': 7 };
  // ** binds tighter than a prefix sign, as in maths and Python: -2 ** 2 = -(2 ** 2) = -4.
  const pow = v => {
    while (peek() === '**') {
      next();
      v = apply('**', v, bin(prec['**'] - 1));
    }
    return v;
  };
  function unary() {
    const t = next();
    if (t === '-') return -pow(unary());
    if (t === '+') return pow(unary());
    if (t === '~') return ~pow(unary());
    if (t === '(') {
      const v = bin(0);
      if (next() !== ')') throw new Error('Missing )');
      return v;
    }
    if (t && /^(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)$/i.test(t)) return BigInt(t);
    throw new Error(t ? `Unexpected "${t}"` : 'Unexpected end');
  }
  function bin(minP) {
    let l = unary();
    while (peek() && prec[peek()] > minP) {
      const op = next(),
        r = bin(op === '**' ? prec[op] - 1 : prec[op]);
      if ((op === '/' || op === '%') && r === 0n) throw new Error('Division by zero');
      l = apply(op, l, r);
    }
    return l;
  }
  const v = bin(0);
  if (i < toks.length) throw new Error(`Unexpected "${toks[i]}"`);
  return v;
}
const group = (s, n, sep = ' ') => s.replace(new RegExp(`\\B(?=(.{${n}})+$)`, 'g'), sep);
const SIZES = [
  ['B', 1],
  ['KB', 1e3],
  ['MB', 1e6],
  ['GB', 1e9],
  ['TB', 1e12],
  ['KiB', 1024],
  ['MiB', 1024 ** 2],
  ['GiB', 1024 ** 3],
  ['TiB', 1024 ** 4],
];
const DUR = [
  ['d', 864e5],
  ['h', 36e5],
  ['m', 6e4],
  ['s', 1e3],
  ['ms', 1],
];
function parseDur(s) {
  s = s.trim().toLowerCase();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return +s;
  const TRY = 'Try "90s", "1h 30m", "250ms", "PT1H30M" or a number of milliseconds';
  // ISO 8601 first, so P1M is not read as "1m". Years and months have no fixed length in ms.
  if (/^p/.test(s)) {
    const iso = /^p(?:(\d+)w)?(?:(\d+)d)?(?:t(?=\d)(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?)?$/.exec(s);
    if (iso && s !== 'p')
      return (
        (+iso[1] || 0) * 6048e5 +
        (+iso[2] || 0) * 864e5 +
        (+iso[3] || 0) * 36e5 +
        (+iso[4] || 0) * 6e4 +
        (+iso[5] || 0) * 1e3
      );
    throw new Error(/^p[\d.yw]*[ym]/.test(s) ? 'Months and years have no fixed length. Use days, e.g. P30D' : TRY);
  }
  let ms = 0,
    any = false;
  const re =
    /(\d+(?:\.\d+)?)\s*(ms|milliseconds?|millis?|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w)(?![a-z])/g;
  let m;
  while ((m = re.exec(s))) {
    any = true;
    const u = m[2];
    ms +=
      +m[1] *
      (u.startsWith('ms') || u.startsWith('milli')
        ? 1
        : u[0] === 's'
          ? 1e3
          : u[0] === 'm'
            ? 6e4
            : u[0] === 'h'
              ? 36e5
              : u[0] === 'd'
                ? 864e5
                : 6048e5);
  }
  if (!any || s.replace(re, '').replace(/[\s,]+|\band\b/g, '')) throw new Error(TRY); // nothing else may be left over ("2h foo")
  return ms;
}
// A decimal A/10^L is exact in binary iff 5^L divides A and the remaining odd part fits in 53 bits (".5", "1.50").
function exactBinary(s) {
  const [i, f] = s.split('.'),
    d = 5n ** BigInt(f.length);
  let A = BigInt((i || '0') + f);
  if (A % d) return false;
  A /= d;
  while (A && !(A & 1n)) A >>= 1n;
  return A.toString(2).length <= 53;
}
const human = ms => {
  if (!ms) return '0ms';
  let r = Math.abs(ms),
    o = [];
  for (const [u, v] of DUR) {
    if (r >= v) {
      const n = Math.floor(r / v);
      o.push(n + u);
      r -= n * v;
    }
  }
  return (ms < 0 ? '-' : '') + o.join(' ');
};

DevHub.register({
  id: 'numbers',
  order: 36,
  name: 'Numbers & bits',
  group: 'Transform',
  icon: 'binary',
  kit: 'transform',
  desc: "Bases, two's complement, bitwise math, IEEE-754 floats, byte sizes, durations",
  keywords:
    'hex binary octal decimal base convert bits bitwise twos complement signed unsigned float ieee754 bytes kb mb gib size duration ms timeout calculator programmer',
  detect: {
    priority: 50,
    test: ({ raw, one, hasMatch }) =>
      one &&
      (/^(0x[0-9a-f]+|0b[01]+|0o[0-7]+)$/i.test(raw) || (/^\d+$/.test(raw) && !hasMatch())) && {
        what: 'a number',
        label: 'Convert between bases',
      },
  },
  render(el, ctx) {
    let width = store.get('num-width', 32);
    el.innerHTML = `<div class="narrow" style="max-width:980px">
      <div class="panel"><div class="panel-head"><h3>Programmer calculator</h3><div class="spacer"></div><div class="seg" id="nb-w">${[8, 16, 32, 64].map(w => `<button data-v="${w}">${w}-bit</button>`).join('')}</div></div>
        <input class="input mono" id="nb-in" style="width:100%;font-size:16px;height:42px" spellcheck="false" placeholder="255 · 0xff · 0b1010 · 0o755 · (0x1f << 4) | 3 · -1">
        <div id="nb-err"></div><div class="kv" id="nb-out" style="margin-top:14px;grid-template-columns:130px 1fr auto"></div>
        <div class="lbl" style="margin-top:14px">Bits <span class="faint" style="text-transform:none;letter-spacing:0;font-weight:400">(click to flip)</span></div><div class="nb-bits" id="nb-bits"></div></div>
      <div class="grid2">
        <div class="panel"><div class="panel-head"><h3>Byte sizes</h3></div><input class="input mono" id="nb-size" style="width:100%" placeholder="1.5 GiB · 250MB · 1048576"><div class="kv" id="nb-size-out" style="margin-top:12px;grid-template-columns:60px 1fr auto"></div></div>
        <div class="panel"><div class="panel-head"><h3>Durations</h3></div><input class="input mono" id="nb-dur" style="width:100%" placeholder="90s · 1h 30m · 250ms · PT15M · 86400000"><div class="kv" id="nb-dur-out" style="margin-top:12px;grid-template-columns:120px 1fr auto"></div></div>
      </div>
      <div class="panel"><div class="panel-head"><h3>IEEE-754 float</h3></div><input class="input mono" id="nb-f" style="width:100%" placeholder="0.1 · 3.14 · 1e-7 · NaN · or a 32/64-bit hex pattern like 0x3f800000"><div id="nb-f-out" style="margin-top:12px"></div></div></div>`;
    const inp = $('#nb-in', el);
    let val = null;
    const row = (k, v, copy = true) =>
      `<div class="k">${k}</div><div class="v">${esc(v)}</div>${copy ? `<button class="btn sm ghost icon" data-copy-text="${esc(v)}" title="Copy" aria-label="Copy">${icon('copy', 13)}</button>` : '<span></span>'}`;
    function calc() {
      [...$('#nb-w', el).children].forEach(b => b.classList.toggle('on', +b.dataset.v === width));
      $('#nb-err', el).innerHTML = '';
      const s = inp.value.trim();
      if (!s) {
        $('#nb-out', el).innerHTML = '';
        $('#nb-bits', el).innerHTML = '';
        return;
      }
      try {
        val = evalExpr(s);
      } catch (e) {
        val = null;
        $('#nb-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        $('#nb-out', el).innerHTML = '';
        $('#nb-bits', el).innerHTML = '';
        return;
      }
      const W = BigInt(width),
        mask = (1n << W) - 1n,
        u = BigInt.asUintN(width, val),
        sgn = BigInt.asIntN(width, val);
      const overflow = val > mask || val < -(1n << (W - 1n));
      const ascii = (() => {
        let b = u,
          out = '';
        for (let i = 0; i < width / 8; i++) {
          const c = Number(b & 0xffn);
          out = (c >= 32 && c < 127 ? String.fromCharCode(c) : '·') + out;
          b >>= 8n;
        }
        return out;
      })();
      $('#nb-out', el).innerHTML =
        row('Decimal', val.toString()) +
        row(
          'Hex',
          '0x' +
            group(
              u
                .toString(16)
                .toUpperCase()
                .padStart(width / 4, '0'),
              4,
              '_',
            ),
        ) +
        row('Binary', group(u.toString(2).padStart(width, '0'), 4)) +
        row('Octal', '0o' + u.toString(8)) +
        row(`Unsigned ${width}`, u.toString()) +
        row(`Signed ${width}`, sgn.toString()) +
        row('Bytes (BE)', group(u.toString(16).padStart(width / 4, '0'), 2)) +
        row('ASCII', ascii, false) +
        (overflow
          ? `<div class="k" style="color:var(--warn)">Note</div><div class="v" style="color:var(--warn)">Doesn't fit in ${width} bits; shown truncated</div><span></span>`
          : '');
      $('#nb-bits', el).innerHTML = Array.from({ length: width }, (_, i) => {
        const bit = width - 1 - i;
        return `<button class="nb-bit ${(u >> BigInt(bit)) & 1n ? 'on' : ''}" data-bit="${bit}" title="bit ${bit}">${(u >> BigInt(bit)) & 1n}</button>${bit % 8 === 0 && bit ? '<span class="nb-gap"></span>' : ''}`;
      }).join('');
    }
    $('#nb-bits', el).onclick = e => {
      const b = e.target.closest('[data-bit]');
      if (!b || val == null) return;
      val = BigInt.asUintN(width, val) ^ (1n << BigInt(b.dataset.bit));
      inp.value = '0x' + val.toString(16);
      calc();
    };
    $('#nb-w', el).onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        width = +b.dataset.v;
        store.set('num-width', width);
        calc();
      }
    };
    inp.oninput = calc;
    $('#nb-size', el).oninput = e => {
      const m = /^\s*(\d+(?:\.\d+)?)\s*([kmgt]i?b?|b|bytes?)?\s*$/i.exec(e.target.value),
        out = $('#nb-size-out', el);
      if (!m) {
        out.innerHTML = e.target.value.trim()
          ? '<div class="msg err" style="grid-column:1/-1">Try "1.5 GiB", "250MB" or a byte count</div>'
          : '';
        return;
      }
      const u = (m[2] || 'b')
        .toUpperCase()
        .replace(/^BYTES?$/, 'B')
        .replace(/^([KMGT])$/, '$1B')
        .replace(/^([KMGT])I$/, '$1IB');
      const f = (SIZES.find(([k]) => k.toUpperCase() === u) || ['B', 1])[1],
        bytes = +m[1] * f;
      out.innerHTML = SIZES.map(([k, v]) => row(k, String(+(bytes / v).toPrecision(10)))).join('');
    };
    $('#nb-dur', el).oninput = e => {
      const out = $('#nb-dur-out', el);
      let ms;
      try {
        ms = parseDur(e.target.value);
      } catch (err) {
        out.innerHTML = `<div class="msg err" style="grid-column:1/-1">${esc(err.message)}</div>`;
        return;
      }
      if (ms == null) {
        out.innerHTML = '';
        return;
      }
      const sec = ms / 1000;
      out.innerHTML =
        row('Readable', human(ms)) +
        row('Milliseconds', String(ms)) +
        row('Seconds', String(+sec.toFixed(3))) +
        row('Minutes', String(+(ms / 6e4).toFixed(4))) +
        row('Hours', String(+(ms / 36e5).toFixed(4))) +
        row(
          'ISO 8601',
          'PT' +
            (Math.floor(sec / 3600) ? Math.floor(sec / 3600) + 'H' : '') +
            (Math.floor((sec % 3600) / 60) ? Math.floor((sec % 3600) / 60) + 'M' : '') +
            (sec % 60 || !ms ? +(sec % 60).toFixed(3) + 'S' : ''),
        ) +
        row(
          'Go / k8s',
          human(ms)
            .replace(/(\d+)d/, (_, d) => d * 24 + 'h')
            .replace(/ /g, ''),
        );
    };
    $('#nb-f', el).oninput = e => {
      const s = e.target.value.trim(),
        out = $('#nb-f-out', el);
      if (!s) {
        out.innerHTML = '';
        return;
      }
      const res = [];
      // 17 significant digits, trailing zeros trimmed from the fraction only (not from 1e16 or an exponent).
      const p17 = v =>
        Object.is(v, -0)
          ? '-0'
          : v
              .toPrecision(17)
              .replace(/(\.\d*?)0+(?=e|$)/, '$1')
              .replace(/\.(?=e|$)/, '');
      const show = (bits, buf) => {
        const dv = new DataView(buf),
          b = [...new Uint8Array(buf)].map(x => x.toString(2).padStart(8, '0')).join(''),
          e = bits === 32 ? 8 : 11;
        const v = bits === 32 ? dv.getFloat32(0) : dv.getFloat64(0);
        res.push(
          `<div class="lbl">${bits}-bit</div><div class="nb-float"><span class="s" title="sign">${b[0]}</span><span class="e" title="exponent">${b.slice(1, 1 + e)}</span><span class="m" title="mantissa">${b.slice(1 + e)}</span></div><div class="kv" style="grid-template-columns:130px 1fr auto;margin:6px 0 14px">${row('Stored value', bits === 32 ? String(v) + (Math.fround(v) !== +s && /^[\d.e+-]+$/i.test(s) ? '' : '') : p17(v))}${row('Hex', '0x' + [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join(''))}${row('Exponent', String(parseInt(b.slice(1, 1 + e), 2) - (bits === 32 ? 127 : 1023)), false)}</div>`,
        );
      };
      if (/^0x[0-9a-f]{8}$/i.test(s) || /^0x[0-9a-f]{16}$/i.test(s)) {
        const hex = s.slice(2),
          buf = new ArrayBuffer(hex.length / 2);
        hex.match(/../g).forEach((h, i) => new DataView(buf).setUint8(i, parseInt(h, 16)));
        show(hex.length * 4, buf);
      } else {
        const n = Number(s);
        if (isNaN(n) && !/^nan$/i.test(s)) {
          out.innerHTML = '<div class="msg err">Not a number</div>';
          return;
        }
        const b32 = new ArrayBuffer(4),
          b64 = new ArrayBuffer(8);
        new DataView(b32).setFloat32(0, n);
        new DataView(b64).setFloat64(0, n);
        show(32, b32);
        show(64, b64);
        if (/^\d*\.\d+$/.test(s) && !exactBinary(s))
          res.push(
            `<div class="msg warn" style="margin-top:0">${esc(s)} has no exact binary representation, which is why 0.1 + 0.2 = ${0.1 + 0.2}. Use integers (cents) or a decimal type for money.</div>`,
          );
      }
      out.innerHTML = res.join('');
    };
    inp.value = ctx.input != null ? ctx.input.trim() : store.get('num-last', '0xC0FFEE');
    inp.addEventListener('change', () => store.set('num-last', inp.value));
    calc();
    inp.focus();
  },
});
