/* =============================================================================
   LOG ANALYZER: paste or open a log. Levels, a timeline, repeated messages
   grouped by "shape", multi-line stack traces kept together, HTTP access logs.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { initSearchBox } from '../../lib/search-bar.js';
import './logs.css';

const { $, esc, icon, store } = DevHub;
let last = '';

const LEVELS = ['FATAL', 'ERROR', 'WARN', 'INFO', 'DEBUG', 'TRACE'];
const LV_TONE = { FATAL: 'err', ERROR: 'err', WARN: 'warn', INFO: 'acc' };
const LV_ALIAS = {
  CRITICAL: 'FATAL',
  CRIT: 'FATAL',
  EMERG: 'FATAL',
  ALERT: 'FATAL',
  PANIC: 'FATAL',
  SEVERE: 'ERROR',
  ERR: 'ERROR',
  E: 'ERROR',
  WARNING: 'WARN',
  W: 'WARN',
  NOTICE: 'INFO',
  I: 'INFO',
  INFORMATION: 'INFO',
  FINE: 'DEBUG',
  FINER: 'TRACE',
  FINEST: 'TRACE',
  D: 'DEBUG',
  VERBOSE: 'TRACE',
  V: 'TRACE',
  F: 'FATAL',
};
const normLv = s => {
  if (!s) return '';
  s = String(s).toUpperCase();
  if (/^\d+$/.test(s)) {
    const n = +s;
    return n >= 60 ? 'FATAL' : n >= 50 ? 'ERROR' : n >= 40 ? 'WARN' : n >= 30 ? 'INFO' : n >= 20 ? 'DEBUG' : 'TRACE';
  }
  return LEVELS.includes(s) ? s : LV_ALIAS[s] || '';
};
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function parseTime(l) {
  let m;
  if ((m = /(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d(?:[.,]\d+)?)(Z|[+-]\d\d:?\d\d)?/.exec(l))) {
    const t = Date.parse(m[1] + 'T' + m[2].replace(',', '.') + (m[3] || ''));
    if (!isNaN(t)) return t;
  }
  if ((m = /\[(\d\d)\/(\w{3})\/(\d{4}):(\d\d):(\d\d):(\d\d) ([+-]\d{4})\]/.exec(l)))
    return Date.parse(
      `${m[3]}-${String(MONTHS[m[2]] + 1).padStart(2, '0')}-${m[1]}T${m[4]}:${m[5]}:${m[6]}${m[7].slice(0, 3)}:${m[7].slice(3)}`,
    );
  if ((m = /^(\w{3}) +(\d{1,2}) (\d\d):(\d\d):(\d\d)/.exec(l)) && m[1] in MONTHS) {
    const d = new Date();
    d.setMonth(MONTHS[m[1]], +m[2]);
    d.setHours(+m[3], +m[4], +m[5], 0);
    return d.getTime();
  }
  if ((m = /^\[?(\d{10}(?:\.\d+)?|\d{13})\]?\s/.exec(l))) {
    const n = +m[1];
    return n < 1e11 ? n * 1000 : n;
  }
  return null;
}
function parse(text) {
  const lines = text.split(/\r?\n/),
    entries = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) continue;
    // continuation: indented lines, "at …", "Caused by", "... N more", Python traceback bodies
    if (
      cur &&
      (/^\s+\S/.test(l) || /^(Caused by:|Traceback|\.\.\. \d+ more|During handling)/.test(l)) &&
      !/^\s*\{/.test(l)
    ) {
      cur.extra.push(l);
      continue;
    }
    let e = { n: i + 1, raw: l, extra: [], lv: '', t: null, msg: l };
    if (/^\s*\{/.test(l)) {
      try {
        const j = JSON.parse(l);
        e.json = j;
        e.lv = normLv(j.level ?? j.severity ?? j.lvl ?? j.levelname ?? j['log.level'] ?? j.Level ?? j['@l']);
        const ts = j.time ?? j.timestamp ?? j['@timestamp'] ?? j.ts ?? j['@t'] ?? j.date;
        if (ts != null) {
          const t = typeof ts === 'number' ? (ts < 1e11 ? ts * 1000 : ts) : Date.parse(ts);
          if (!isNaN(t)) e.t = t;
        }
        e.msg = String(j.msg ?? j.message ?? j['@m'] ?? j['@mt'] ?? j.error ?? l);
        const err = j.err || j.error || j.exception || j.stack || j['@x'];
        if (err && typeof err === 'object' && err.stack) e.extra.push(...String(err.stack).split('\n'));
        else if (typeof err === 'string' && /\n/.test(err)) e.extra.push(...err.split('\n'));
      } catch (_) {}
    }
    if (!e.lv) {
      const m =
        /(?:^|[\s\[|:(<"=])(FATAL|CRITICAL|CRIT|EMERG|ALERT|PANIC|SEVERE|ERROR|ERR|WARNING|WARN|NOTICE|INFO|INFORMATION|DEBUG|TRACE|FINEST|FINER|FINE|VERBOSE)(?=$|[\s\]|:)>",])/i.exec(
          l,
        );
      if (m) e.lv = normLv(m[1]);
    }
    if (!e.lv) {
      const m = /^\s*(?:\S+\s+){0,3}([VDIWEF])\/\w/.exec(l);
      if (m) e.lv = normLv(m[1]);
    } // logcat
    if (e.t == null) e.t = parseTime(l);
    // HTTP access log: "GET /path HTTP/1.1" 500 123
    const h = /"(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) (\S+) HTTP\/[\d.]+" (\d{3}) (\d+|-)/.exec(l);
    if (h) {
      e.http = { method: h[1], path: h[2].split('?')[0], status: +h[3] };
      if (!e.lv) e.lv = e.http.status >= 500 ? 'ERROR' : e.http.status >= 400 ? 'WARN' : 'INFO';
    }
    entries.push((cur = e));
  }
  return entries;
}
// Message "shape": numbers, ids, hex, quoted values, IPs and timestamps replaced, so repeats group together.
function shape(e) {
  let s = e.json ? e.msg : e.raw;
  return s
    .replace(/^\S*\d{4}-\d\d-\d\d[T ][\d:.,]+\S*\s*/, '')
    .replace(/^\[?\w{3} +\d+ [\d:]+\]?\s*/, '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>')
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, '<ip>')
    .replace(/\b0x[0-9a-f]+\b/gi, '<hex>')
    .replace(/\b[0-9a-f]{12,}\b/gi, '<hex>')
    .replace(/"[^"]{0,200}"|'[^']{0,200}'/g, '"…"')
    .replace(/\b\d+(\.\d+)?(ms|s|kb|mb|b)?\b/gi, 'N')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function looksLikeLog(lines) {
  const L = lines.filter(l => l.trim());
  if (L.length < 2) return false;
  const hits = L.filter(
    l =>
      /\b(TRACE|DEBUG|INFO|WARN(ING)?|ERROR|ERR|FATAL|CRITICAL|SEVERE|NOTICE)\b/i.test(l) ||
      /^\s*\{.*"(level|severity|msg|message)"/.test(l) ||
      /^\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(l) ||
      /^\w{3} [ \d]\d \d\d:\d\d:\d\d/.test(l),
  ).length;
  // Two lines are little to go on, so both must start like a log line: a time, or an upper-case level.
  if (L.length === 2)
    return L.every(l =>
      /^\s*(\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d|\w{3} [ \d]\d \d\d:\d\d:\d\d|\[?(TRACE|DEBUG|INFO|WARN(ING)?|ERROR|FATAL|CRITICAL)\]?[:\s])/.test(
        l,
      ),
    );
  return hits / L.length > 0.5;
}

const groupKey = e => (e.lv || '') + '|' + shape(e);

DevHub.register({
  id: 'logs',
  order: 21,
  name: 'Log analyzer',
  group: 'Debug',
  icon: 'scroll',
  kit: 'debug',
  desc: 'Levels, timeline, repeated messages and stack traces in any log',
  keywords: 'log logs analyze parse filter grep error warn json logs access log nginx syslog kubectl docker logs',
  detect: {
    priority: 10,
    test: ({ lines }) => looksLikeLog(lines) && { what: 'a log', label: 'Analyze this log' },
  },
  render(el, ctx) {
    if (ctx.input != null) last = ctx.input;
    const st = { lv: new Set(), g: '', q: '', re: false, group: store.get('log-group', false) };
    el.innerHTML = `<div class="row" style="margin-bottom:10px"><button class="btn" id="lg-open">${icon('upload', 14)} Open log file…</button><button class="btn ghost" id="lg-edit">${icon('note', 14)} Edit text</button><button class="btn ghost" id="lg-clear">Clear</button>
        <div class="spacer"></div><span class="faint" id="lg-name" style="font-size:12.5px"></span></div>
      <textarea class="input mono" id="lg-in" spellcheck="false" placeholder="Paste log output: plain text, JSON lines (pino, bunyan, zap, Serilog…), syslog, nginx/Apache access logs, docker/kubectl logs, logcat…" style="width:100%;min-height:150px"></textarea>
      <div id="lg-out"></div>`;
    const inp = $('#lg-in', el),
      out = $('#lg-out', el);
    let entries = [];
    function analyse() {
      last = inp.value;
      st.g = ''; // a group belongs to the text it came from
      entries = parse(inp.value);
      inp.style.minHeight = entries.length ? '90px' : '150px';
      draw();
    }
    function draw() {
      if (!entries.length) {
        out.innerHTML = '';
        return;
      }
      const counts = {};
      LEVELS.forEach(l => (counts[l] = 0));
      let none = 0;
      entries.forEach(e => (e.lv ? counts[e.lv]++ : none++));
      const times = entries.map(e => e.t).filter(t => t != null);
      // A loop, not Math.min(...times): spreading one argument per line overflows the stack above ~125k lines.
      let t0 = null,
        t1 = null;
      for (const t of times) {
        if (t0 === null || t < t0) t0 = t;
        if (t1 === null || t > t1) t1 = t;
      }
      let rx = null;
      if (st.q) {
        try {
          rx = st.re ? new RegExp(st.q, 'i') : null;
        } catch (e) {
          rx = null;
        }
      }
      const q = st.q.toLowerCase();
      const match = e =>
        (!st.lv.size || st.lv.has(e.lv || '—')) &&
        (!st.g || groupKey(e) === st.g) &&
        (!st.q ||
          (rx
            ? rx.test(e.raw + '\n' + e.extra.join('\n'))
            : (e.raw + '\n' + e.extra.join('\n')).toLowerCase().includes(q)));
      const shown = entries.filter(match);
      // groups
      const groups = new Map();
      entries.forEach(e => {
        if (!e.lv || ['ERROR', 'FATAL', 'WARN'].includes(e.lv)) {
          const k = groupKey(e);
          const g = groups.get(k) || { k, lv: e.lv, s: shape(e), n: 0, first: e, lastE: e };
          g.n++;
          g.lastE = e;
          groups.set(k, g);
        }
      });
      const top = [...groups.values()]
        .filter(g => g.lv)
        .sort((a, b) => LEVELS.indexOf(a.lv) - LEVELS.indexOf(b.lv) || b.n - a.n)
        .slice(0, 12);
      // http
      const http = entries.filter(e => e.http);
      // histogram
      let hist = '';
      if (t0 != null && t1 > t0) {
        const B = 60,
          span = t1 - t0,
          bins = Array.from({ length: B }, () => ({ all: 0, err: 0 }));
        entries.forEach(e => {
          if (e.t == null) return;
          const b = Math.min(B - 1, Math.floor(((e.t - t0) / span) * B));
          bins[b].all++;
          if (e.lv === 'ERROR' || e.lv === 'FATAL') bins[b].err++;
        });
        const mx = Math.max(...bins.map(b => b.all));
        hist = `<div class="panel lg-tl"><div class="lg-hist">${bins.map((b, i) => `<div title="${esc(new Date(t0 + (span * i) / B).toLocaleTimeString())}: ${b.all} lines, ${b.err} errors"><i style="height:${(b.all / mx) * 100}%"></i><b style="height:${(b.err / mx) * 100}%"></b></div>`).join('')}</div><div class="lg-hist-ax"><span>${esc(new Date(t0).toLocaleString())}</span><span>${fmtSpan(span)} · ${(entries.length / Math.max(1, span / 60000)).toFixed(1)} lines/min</span><span>${esc(new Date(t1).toLocaleString())}</span></div></div>`;
      }
      out.innerHTML = `<div class="lg-sum">
          ${LEVELS.filter(l => counts[l])
            .map(
              l =>
                `<button class="stat lg-lv lv-${l} ${LV_TONE[l] || ''}${st.lv.has(l) ? ' on' : ''}" data-lv="${l}"><b>${counts[l]}</b>${l}</button>`,
            )
            .join(
              '',
            )}${none ? `<button class="stat lg-lv${st.lv.has('—') ? ' on' : ''}" data-lv="—"><b>${none}</b>no level</button>` : ''}
          <span class="faint" style="margin-left:auto;font-size:12.5px">${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}${entries.some(e => e.extra.length) ? ` · ${entries.filter(e => e.extra.length).length} with stack traces` : ''}</span></div>
        ${hist}
        ${
          top.length
            ? `<div class="panel" style="margin-top:14px"><div class="panel-head"><h3>Repeated problems</h3><span class="faint" style="font-size:12.5px">warnings and errors grouped by message shape</span></div><div class="lg-groups">${top
                .map(
                  g =>
                    `<div class="lg-g" data-g="${esc(g.k)}"><span class="badge lg-badge lv-${g.lv} ${LV_TONE[g.lv] || ''}">${g.lv}</span><b class="mono">${g.n}×</b><span class="mono s">${esc(g.s)}</span><span class="faint">${g.first.t ? esc(new Date(g.first.t).toLocaleTimeString()) + (g.n > 1 && g.lastE.t ? '–' + esc(new Date(g.lastE.t).toLocaleTimeString()) : '') : 'line ' + g.first.n}</span></div>`,
                )
                .join('')}</div></div>`
            : ''
        }
        ${http.length ? httpPanel(http) : ''}
        <div class="row lg-filter"><div class="dh-search" style="--search-w:210px;--search-w-open:310px">${icon('search', 14)}<input class="input sm" id="lg-q" placeholder="Filter lines…" value="${esc(st.q)}"></div><label class="check" style="font-size:13px"><input type="checkbox" id="lg-re" ${st.re ? 'checked' : ''}> Regex</label>
          ${st.g ? `<span class="chip mono lg-only" title="${esc(st.g.slice(st.g.indexOf('|') + 1))}">Only this group: ${esc(st.g.slice(st.g.indexOf('|') + 1, st.g.indexOf('|') + 61))}</span>` : ''}
          ${st.lv.size || st.q || st.g ? `<button class="btn sm ghost" id="lg-reset">Reset filters</button>` : ''}<div class="spacer"></div><span class="faint" style="font-size:12.5px">${shown.length} shown${shown.length > 1500 ? ' (first 1500)' : ''}</span><button class="btn sm" id="lg-copy">${icon('copy', 13)} Copy shown</button></div>
        <div class="code-out lg-lines">${shown
          .slice(0, 1500)
          .map(
            e =>
              `<div class="lg-line lv-${e.lv || 'none'}"><span class="ln">${e.n}</span><span class="tx">${hl(e.raw, st.q, rx)}${e.extra.length ? `<details><summary>${e.extra.length} more line${e.extra.length > 1 ? 's' : ''} <button class="btn sm ghost" data-an="${e.n}">${icon('bug', 12)} Analyze</button></summary><pre>${esc(e.extra.join('\n'))}</pre></details>` : ''}</span></div>`,
          )
          .join('')}</div>`;
      const qi = $('#lg-q', out);
      initSearchBox(qi);
      qi.oninput = DevHub.debounce(() => {
        st.q = qi.value;
        draw();
        const n = $('#lg-q', out);
        n.focus();
        n.setSelectionRange(n.value.length, n.value.length);
      }, 200);
      $('#lg-re', out).onchange = e => {
        st.re = e.target.checked;
        draw();
      };
      const rs = $('#lg-reset', out);
      if (rs)
        rs.onclick = () => {
          st.lv.clear();
          st.q = '';
          st.g = '';
          draw();
        };
      $('#lg-copy', out).onclick = () =>
        DevHub.copy(shown.map(e => [e.raw, ...e.extra].join('\n')).join('\n'), `Copied ${shown.length} entries`);
    }
    function httpPanel(http) {
      const cls = {};
      http.forEach(e => {
        const c = Math.floor(e.http.status / 100) + 'xx';
        cls[c] = (cls[c] || 0) + 1;
      });
      const bad = {};
      http
        .filter(e => e.http.status >= 400)
        .forEach(e => {
          const k = e.http.status + ' ' + e.http.method + ' ' + e.http.path;
          bad[k] = (bad[k] || 0) + 1;
        });
      const worst = Object.entries(bad)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);
      return `<div class="panel" style="margin-top:14px"><div class="panel-head"><h3>HTTP requests</h3><div class="row" style="gap:6px">${Object.entries(
        cls,
      )
        .sort()
        .map(
          ([c, n]) =>
            `<span class="chip ${c[0] === '5' ? 'err' : c[0] === '4' ? 'warn' : c[0] === '2' ? 'ok' : ''}">${c}: ${n}</span>`,
        )
        .join('')}</div></div>
        ${worst.length ? `<div class="lg-groups">${worst.map(([k, n]) => `<div class="lg-g" data-q="${esc(k.split(' ').slice(2).join(' '))}"><span class="badge lg-badge ${k[0] === '5' ? 'err' : 'warn'}" data-code="${k.slice(0, 3)}">${k.slice(0, 3)}</span><b class="mono">${n}×</b><span class="mono s">${esc(k.slice(4))}</span></div>`).join('')}</div>` : '<span class="muted">No failed requests.</span>'}</div>`;
    }
    const hl = (s, q, rx) => {
      if (!q) return esc(s);
      let r;
      try {
        r = new RegExp(rx ? rx.source : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      } catch (e) {
        return esc(s);
      }
      let o = '',
        at = 0;
      for (const m of s.matchAll(r)) {
        if (!m[0]) break;
        o += esc(s.slice(at, m.index)) + '<mark>' + esc(m[0]) + '</mark>';
        at = m.index + m[0].length;
      }
      return o + esc(s.slice(at));
    };
    out.addEventListener('click', e => {
      const lv = e.target.closest('[data-lv]');
      if (lv) {
        const v = lv.dataset.lv;
        st.lv.has(v) ? st.lv.delete(v) : st.lv.add(v);
        draw();
        return;
      }
      const an = e.target.closest('[data-an]');
      if (an) {
        e.preventDefault();
        const en = entries.find(x => x.n === +an.dataset.an);
        DevHub.send('errors', [en.json ? en.msg : en.raw, ...en.extra].join('\n'));
        return;
      }
      const code = e.target.closest('[data-code]');
      if (code) {
        DevHub.send('codes', code.dataset.code);
        return;
      }
      const group = e.target.closest('[data-g]');
      if (group) {
        st.g = group.dataset.g;
        st.q = '';
        draw();
        $('.lg-filter', out).scrollIntoView({ block: 'start', behavior: 'smooth' });
        return;
      }
      const g = e.target.closest('[data-q]');
      if (g) {
        st.q = g.dataset.q;
        st.re = false;
        draw();
        $('.lg-filter', out).scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    });
    inp.addEventListener('input', DevHub.debounce(analyse, 250));
    $('#lg-open', el).onclick = async () => {
      const f = await DevHub.pickFile('.log,.txt,.json,.jsonl,.out,text/*');
      if (!f) return;
      inp.value = f.text;
      $('#lg-name', el).textContent = f.name + ' · ' + (f.text.length / 1024).toFixed(0) + ' KB';
      analyse();
    };
    $('#lg-edit', el).onclick = () => {
      inp.style.minHeight = '320px';
      inp.focus();
    };
    $('#lg-clear', el).onclick = () => {
      inp.value = '';
      $('#lg-name', el).textContent = '';
      analyse();
      inp.focus();
    };
    inp.value = last;
    analyse();
    if (!last) inp.focus();
  },
});
function fmtSpan(ms) {
  const s = ms / 1000;
  return s < 120
    ? s.toFixed(0) + 's'
    : s < 7200
      ? (s / 60).toFixed(0) + ' min'
      : s < 172800
        ? (s / 3600).toFixed(1) + ' h'
        : (s / 86400).toFixed(1) + ' days';
}
export { parse as parseLog, shape };
