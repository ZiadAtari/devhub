/* =============================================================================
   TIMESTAMPS
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './time.css';

const { $, esc, icon, relTime, pad2 } = DevHub;
// Date.parse falls back to a legacy heuristic that reads "hello 1" as 2001-01-01, so only pass it
// recognised shapes: ISO 8601, numeric Y/M/D or M/D/Y, and word dates (RFC 2822, HTTP, "Dec 5 2026 14:00",
// Date#toString) made only of month/weekday names, numbers, times, AM/PM and zones, with a month and a year.
const MON =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DAY =
  'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
const ZONE = 'z|ut|utc|gmt|[ecmp][sd]t|(?:gmt|utc)?[+-]\\d\\d:?\\d\\d';
const ISO_RE = new RegExp(
  `^[+-]?\\d{4,6}-\\d\\d(?:-\\d\\d(?:[T ]\\d\\d:\\d\\d(?::\\d\\d(?:[.,]\\d+)?)?\\s*(?:${ZONE})?)?)?$`,
  'i',
);
const NUM_RE = new RegExp(
  `^(?:\\d{4}[/.]\\d{1,2}[/.]\\d{1,2}|\\d{1,2}/\\d{1,2}/\\d{4})(?:,?\\s+\\d{1,2}:\\d\\d(?::\\d\\d(?:\\.\\d+)?)?(?:\\s*[ap]\\.?m\\.?)?)?(?:\\s*(?:${ZONE}))?$`,
  'i',
);
const MON_RE = new RegExp(`^(?:${MON})\\.?$`),
  WORD_RE = new RegExp(
    `^(?:(?:${MON})\\.?|(?:${DAY})\\.?|\\d{1,2}(?:st|nd|rd|th)?|\\d{4}|\\d{1,2}:\\d\\d(?::\\d\\d(?:\\.\\d+)?)?(?:[ap]\\.?m\\.?)?|\\d{1,2}[ap]m|[ap]\\.?m\\.?|at|of|${ZONE})$`,
  );
function looksLikeDate(s) {
  if (ISO_RE.test(s) || NUM_RE.test(s)) return true;
  const w = s
    .replace(/\s*\([^()]*\)\s*$/, '')
    .toLowerCase()
    .split(/[\s,]+|(?<=[a-z.])-(?=\d)|(?<=\d)-(?=[a-z])/)
    .filter(Boolean);
  return w.every(x => WORD_RE.test(x)) && w.some(x => MON_RE.test(x)) && w.some(x => /^\d{4}$/.test(x));
}
// Date.parse turns 30 February into 2 March without a word, so check the day against its month.
export function impossibleDate(s) {
  let y, mo, d, m;
  if ((m = /^\+?(\d{4,6})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) [, y, mo, d] = m.map(Number);
  else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s))) [, mo, d, y] = m.map(Number);
  else {
    const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
    const words = s.toLowerCase().split(/[\s,]+|(?<=[a-z.])-(?=\d)|(?<=\d)-(?=[a-z])|(?<=\d)-(?=\d{4})/);
    const word = words.find(w => new RegExp(`^(${months.join('|')})`).test(w));
    const day = words.find(w => /^\d{1,2}(st|nd|rd|th)?$/.test(w));
    const year = words.find(w => /^\d{4}$/.test(w));
    if (!word || !day || !year) return false;
    [y, mo, d] = [+year, months.indexOf(word.slice(0, 3)) + 1, parseInt(day, 10)];
  }
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  return mo >= 1 && mo <= 12 && d > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
}
function parse(s) {
  s = s.trim();
  if (!s) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = +s,
      a = Math.abs(n);
    if (a < 1e11) return { ms: n * 1000, as: 'Unix seconds' };
    if (a < 1e14) return { ms: n, as: 'Unix milliseconds' };
    if (a < 1e17) return { ms: n / 1000, as: 'Unix microseconds' };
    return { ms: n / 1e6, as: 'Unix nanoseconds' };
  }
  const ms = looksLikeDate(s) ? Date.parse(s) : NaN;
  if (!isNaN(ms) && impossibleDate(s)) throw new Error('That date does not exist: the month has fewer days');
  if (isNaN(ms)) throw new Error('Could not read that as a timestamp or date');
  return { ms, as: 'Date string' };
}
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
// Local ISO string. Historical (LMT) offsets have seconds (New York 1800: -4:56:02); ISO offsets can't, so the
// offset is rounded to the minute and the wall time is computed from that same offset so the string stays exact.
// Years are padded to 4 digits, and years outside 0000-9999 use the signed 6-digit ISO form.
function isoLocal(d) {
  const o = Math.round(d.getTimezoneOffset()),
    L = new Date(d.getTime() - o * 6e4),
    y = L.getUTCFullYear();
  const Y =
    y >= 0 && y <= 9999 ? String(y).padStart(4, '0') : (y < 0 ? '-' : '+') + String(Math.abs(y)).padStart(6, '0');
  return `${Y}-${pad2(L.getUTCMonth() + 1)}-${pad2(L.getUTCDate())}T${pad2(L.getUTCHours())}:${pad2(L.getUTCMinutes())}:${pad2(L.getUTCSeconds())}${(o <= 0 ? '+' : '-') + pad2(Math.floor(Math.abs(o) / 60)) + ':' + pad2(Math.abs(o) % 60)}`;
}
DevHub.register({
  id: 'time',
  order: 37,
  name: 'Timestamps',
  group: 'Transform',
  icon: 'clock',
  kit: 'transform',
  desc: 'Unix epoch ⇄ human dates',
  keywords: 'unix epoch timestamp date time iso utc convert',
  detect: {
    priority: 42,
    test({ raw, one }) {
      if (!one) return null;
      if (
        (/^-?\d{9,11}(\.\d+)?$/.test(raw) && Math.abs(+raw) <= 4102444800) ||
        (/^\d{12,13}$/.test(raw) && +raw <= 4102444800000) ||
        (/^\d{16}$|^\d{19}$/.test(raw) && +raw.slice(0, 10) > 9e8 && +raw.slice(0, 10) < 3e9)
      ) {
        return { what: 'a Unix timestamp', label: 'Convert this timestamp' };
      }
      if (/^\d{4}-\d\d-\d\d([T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)?)?$/.test(raw)) {
        return { what: 'a date', label: 'Convert this date' };
      }
    },
  },
  render(el, ctx) {
    el.innerHTML = `<div class="narrow">
      <div class="panel"><div class="panel-head"><h3>Now</h3><div class="spacer"></div><span class="faint" style="font-size:12.5px">${esc(tz)}</span></div>
        <div class="row" style="gap:28px;align-items:flex-end">
          <div><div class="lbl">Unix seconds</div><div class="big-clock" id="t-s" title="Click to copy" style="cursor:pointer"></div></div>
          <div><div class="lbl">Milliseconds</div><div class="mono muted" id="t-ms" title="Click to copy" style="cursor:pointer;font-size:15px"></div></div>
          <div><div class="lbl">ISO (UTC)</div><div class="mono muted" id="t-iso" title="Click to copy" style="cursor:pointer;font-size:15px"></div></div>
        </div></div>
      <div class="panel"><div class="panel-head"><h3>Convert</h3></div>
        <div class="row"><input class="input mono" id="t-in" style="flex:1" placeholder="1733400000 · 1733400000000 · 2026-12-05T10:00:00Z · Dec 5 2026 14:00" spellcheck="false"><input class="input" type="datetime-local" id="t-dt" step="1" title="Pick a local date/time"></div>
        <div id="t-err"></div><div id="t-out" style="margin-top:14px"></div></div></div>`;
    function tick() {
      const n = Date.now();
      $('#t-s', el).textContent = Math.floor(n / 1000);
      $('#t-ms', el).textContent = n;
      $('#t-iso', el).textContent = new Date(Math.floor(n / 1000) * 1000).toISOString().replace('.000', '');
    }
    ['#t-s', '#t-ms', '#t-iso'].forEach(s =>
      $(s, el).addEventListener('click', e => DevHub.copy(e.target.textContent)),
    );
    function conv() {
      $('#t-err', el).innerHTML = '';
      $('#t-out', el).innerHTML = '';
      let r;
      try {
        r = parse($('#t-in', el).value);
      } catch (e) {
        $('#t-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        return;
      }
      if (!r) return;
      const d = new Date(r.ms);
      if (isNaN(d)) {
        $('#t-err', el).innerHTML = `<div class="msg err">Out of range</div>`;
        return;
      }
      const rows = [
        ['Read as', r.as, false],
        ['Local', d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' })],
        ['ISO 8601 (UTC)', d.toISOString()],
        ['ISO 8601 (local)', isoLocal(d)],
        ['RFC 2822 / HTTP', d.toUTCString()],
        ['Unix seconds', String(Math.floor(r.ms / 1000))],
        ['Unix ms', String(Math.round(r.ms))],
        ['Relative', relTime(r.ms), false],
      ];
      $('#t-out', el).innerHTML =
        `<div class="kv">${rows.map(([k, v, c]) => `<div class="k">${k}</div><div class="v">${esc(v)}</div>${c === false ? '<span></span>' : `<button class="btn sm ghost icon" data-copy-text="${esc(v)}" title="Copy" aria-label="Copy">${icon('copy', 14)}</button>`}`).join('')}</div>`;
    }
    $('#t-in', el).addEventListener('input', conv);
    $('#t-dt', el).addEventListener('input', e => {
      if (!e.target.value) return;
      $('#t-in', el).value = Math.floor(new Date(e.target.value).getTime() / 1000);
      conv();
    });
    tick();
    const iv = setInterval(tick, 1000);
    $('#t-in', el).value = ctx.input != null ? ctx.input.trim() : Math.floor(Date.now() / 1000);
    conv();
    return () => clearInterval(iv);
  },
});
