/* Small DOM, text and byte helpers shared by every tool. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s =>
  String(s == null ? '' : s).replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/* ---- text / bytes / encoding helpers (shared by tools) ---- */
const utf8enc = new TextEncoder();
const utf8dec = new TextDecoder('utf-8', { fatal: true });
const toHex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
function fromHex(s) {
  s = s
    .trim()
    .replace(/^0x/i, '')
    .replace(/[\s:,-]/g, '');
  if (s.length % 2 || /[^0-9a-f]/i.test(s)) throw new Error('Not valid hex (needs pairs of 0-9 / a-f)');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
  return out;
}
function bytesToB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(b64) {
  b64 = b64.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  let s;
  try {
    s = atob(b64);
  } catch (e) {
    throw new Error('Not valid Base64');
  }
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
const b64url = b64 => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function bytesToText(b) {
  try {
    return utf8dec.decode(b);
  } catch (e) {
    throw new Error(
      'Decoded bytes are not UTF-8 text. As hex: ' + toHex(b.subarray(0, 96)) + (b.length > 96 ? '…' : ''),
    );
  }
}
function randInt(n) {
  // unbiased integer in [0, n)
  const lim = Math.floor(0x100000000 / n) * n,
    buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= lim);
  return buf[0] % n;
}
function hlJSON(v) {
  // syntax-highlighted, escaped JSON
  const s = typeof v === 'string' ? v : JSON.stringify(v, null, 2);
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let out = '',
    last = 0,
    m;
  while ((m = re.exec(s))) {
    out += esc(s.slice(last, m.index));
    if (m[1]) out += m[2] ? `<span class="j-k">${esc(m[1])}</span>${m[2]}` : `<span class="j-s">${esc(m[1])}</span>`;
    else if (m[3]) out += `<span class="j-l">${m[3]}</span>`;
    else out += `<span class="j-n">${m[4]}</span>`;
    last = re.lastIndex;
  }
  return out + esc(s.slice(last));
}
function relTime(ms) {
  const diff = ms - Date.now(),
    abs = Math.abs(diff);
  const units = [
    ['year', 31536e6],
    ['month', 2592e6],
    ['week', 6048e5],
    ['day', 864e5],
    ['hour', 36e5],
    ['minute', 6e4],
    ['second', 1e3],
  ];
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [u, v] of units) if (abs >= v || u === 'second') return rtf.format(Math.round(diff / v), u);
}
const pad2 = n => String(n).padStart(2, '0');
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const fmtDate = ms =>
  new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const isTyping = el =>
  el &&
  (el.isContentEditable ||
    /^(TEXTAREA|SELECT)$/.test(el.tagName) ||
    (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|reset|color|file|image)$/i.test(el.type)));

export {
  $,
  $$,
  esc,
  debounce,
  isMac,
  utf8enc,
  toHex,
  fromHex,
  bytesToB64,
  b64ToBytes,
  b64url,
  bytesToText,
  randInt,
  hlJSON,
  relTime,
  pad2,
  todayStr,
  fmtDate,
  isTyping,
};
