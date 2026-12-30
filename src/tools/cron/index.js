/* =============================================================================
   CRON: explain a cron expression in plain English and list the next runs.
   Handles 5-field Unix cron, 6/7-field Quartz/Spring (seconds first), macros,
   names, ranges, steps, L and #. Presets for the common schedules.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './cron.css';

const { $, esc, store, pad2 } = DevHub;

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
  DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONN = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  DOWN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MACROS = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};
const PRESETS = [
  ['Every minute', '* * * * *'],
  ['Every 5 minutes', '*/5 * * * *'],
  ['Every 15 minutes', '*/15 * * * *'],
  ['Hourly', '0 * * * *'],
  ['Every 6 hours', '0 */6 * * *'],
  ['Daily at 02:00', '0 2 * * *'],
  ['Weekdays at 09:00', '0 9 * * 1-5'],
  ['Mondays at 08:30', '30 8 * * 1'],
  ['1st of the month', '0 0 1 * *'],
  ['Last day of month (Quartz)', '0 0 18 L * ?'],
  ['Every 30 s (Quartz)', '*/30 * * * * ?'],
];

function field(s, min, max, names, isDow, quartz) {
  const set = new Set();
  let last = false,
    nth = null,
    lastDow = null,
    any = false;
  for (let part of s.toUpperCase().split(',')) {
    if (part === '') throw new Error(`Empty item in the list "${s}"`);
    if (part === '*' || part === '?') {
      any = true;
      for (let i = min; i <= max; i++) set.add(isDow && i === 7 && !quartz ? 0 : i);
      continue;
    }
    if (part === 'L' && !isDow) {
      last = true;
      continue;
    }
    let m;
    if (isDow && (m = /^(\w+)#([1-5])$/.exec(part))) {
      nth = { d: num(m[1]), n: +m[2] };
      continue;
    }
    if (isDow && (m = /^(\w+)L$/.exec(part))) {
      lastDow = num(m[1]);
      continue;
    }
    let step = 1;
    const stepped = part.includes('/');
    [part, step = '1'] = part.split('/');
    step = +step;
    if (!step || step < 1) throw new Error(`Bad step in "${s}"`);
    let a, b;
    if (part === '*' || part === '') {
      a = min;
      b = max;
    } else if (part.includes('-')) {
      [a, b] = part.split('-').map(num);
    } else {
      a = num(part);
      b = stepped ? max : a;
    }
    if (a < min || b > max || a > b) throw new Error(`"${s}" is out of range (${min}–${max})`);
    for (let i = a; i <= b; i += step) set.add(isDow && i === 7 && !quartz ? 0 : i);
  }
  // Cron looks at how the day fields are written: "*" or "*/2" differs from "1-31".
  return { set, last, nth, lastDow, any: any || set.size === max - min + 1, star: /^[*?]/.test(s) };
  function num(x) {
    if (/^\d+$/.test(x)) {
      let n = +x;
      if (isDow && quartz) n -= 1;
      return n;
    }
    const i = names ? names.indexOf(x.slice(0, 3)) : -1;
    if (i < 0) throw new Error(`Unknown value "${x}"`);
    return names === MON ? i + 1 : i;
  }
}
export function parseCron(expr) {
  let s = expr.trim().replace(/\s+/g, ' ');
  if (MACROS[s.toLowerCase()]) s = MACROS[s.toLowerCase()];
  if (s.toLowerCase() === '@reboot')
    throw new Error('@reboot runs once when the machine starts; there is no schedule to show.');
  const p = s.split(' ');
  if (p.length < 5 || p.length > 7)
    throw new Error(`Expected 5 fields (min hour day month weekday) or 6–7 with seconds, got ${p.length}`);
  const quartz = p.length >= 6;
  const [sec, mi, h, dom, mon, dow] = quartz ? p : ['0', ...p];
  return {
    quartz,
    src: p,
    sec: field(sec, 0, 59),
    min: field(mi, 0, 59),
    hour: field(h, 0, 23),
    dom: field(dom, 1, 31),
    mon: field(mon, 1, 12, MON),
    dow: field(dow, quartz ? 0 : 0, quartz ? 6 : 7, DOW, true, quartz),
    raw: { sec, mi, h, dom, mon, dow },
    year: p[6],
    years: p[6] && p[6] !== '*' && p[6] !== '?' ? field(p[6], 1970, 2199).set : null,
  };
}
function dayMatch(c, d) {
  const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(),
    day = d.getDate(),
    wd = d.getDay();
  const domOk = c.dom.set.has(day) || (c.dom.last && day === dim);
  const dowOk =
    c.dow.set.has(wd) ||
    (c.dow.nth && c.dow.nth.d === wd && Math.ceil(day / 7) === c.dow.nth.n) ||
    (c.dow.lastDow != null && c.dow.lastDow === wd && day + 7 > dim);
  // With a star day field both must match; with two restricted ones, either is enough.
  // Unix cron: either matches (OR).
  if (c.quartz || c.dom.star || c.dow.star) return domOk && dowOk;
  return domOk || dowOk;
}
export function nextRuns(c, from, n, utc) {
  const out = [],
    d = new Date(from);
  const G = utc
    ? {
        Y: 'getUTCFullYear',
        M: 'getUTCMonth',
        D: 'getUTCDate',
        h: 'getUTCHours',
        m: 'getUTCMinutes',
        s: 'getUTCSeconds',
      }
    : { Y: 'getFullYear', M: 'getMonth', D: 'getDate', h: 'getHours', m: 'getMinutes', s: 'getSeconds' };
  const S = utc
    ? { M: 'setUTCMonth', D: 'setUTCDate', h: 'setUTCHours', m: 'setUTCMinutes', s: 'setUTCSeconds' }
    : { M: 'setMonth', D: 'setDate', h: 'setHours', m: 'setMinutes', s: 'setSeconds' };
  d.setMilliseconds(0);
  d[S.s](d[G.s]() + 1);
  const local = x => (utc ? new Date(x[G.Y](), x[G.M](), x[G.D]()) : x);
  for (let guard = 0; out.length < n && guard < 200000; guard++) {
    if (d[G.Y]() > (c.years ? Math.max(...c.years) : new Date(from).getFullYear() + 8)) break;
    if (c.years && !c.years.has(d[G.Y]())) {
      d[S.M](12, 1);
      d[S.h](0, 0, 0);
      continue;
    }
    if (!c.mon.set.has(d[G.M]() + 1)) {
      d[S.M](d[G.M]() + 1, 1);
      d[S.h](0, 0, 0);
      continue;
    }
    if (!dayMatch(c, local(d))) {
      d[S.D](d[G.D]() + 1);
      d[S.h](0, 0, 0);
      continue;
    }
    if (!c.hour.set.has(d[G.h]())) {
      d[S.h](d[G.h]() + 1, 0, 0);
      continue;
    }
    if (!c.min.set.has(d[G.m]())) {
      d[S.m](d[G.m]() + 1, 0);
      continue;
    }
    if (!c.sec.set.has(d[G.s]())) {
      d[S.s](d[G.s]() + 1);
      continue;
    }
    out.push(new Date(d));
    d[S.s](d[G.s]() + 1);
  }
  return out;
}
export function describe(c) {
  const r = c.raw,
    list = (f, fmt) => {
      const a = [...f.set].sort((x, y) => x - y);
      return a.length > 6 && isRange(a)
        ? `${fmt(a[0])} through ${fmt(a[a.length - 1])}`
        : a
            .map(fmt)
            .join(', ')
            .replace(/, ([^,]*)$/, ' and $1');
    };
  const isRange = a => a.every((x, i) => !i || x === a[i - 1] + 1);
  const step = (s, unit) => {
    const m = /^(\*|\d+(?:-\d+)?)\/(\d+)$/.exec(s);
    return m
      ? `every ${m[2]} ${unit}${+m[2] > 1 ? 's' : ''}${m[1] !== '*' ? ` starting at ${m[1].split('-')[0]}` : ''}`
      : null;
  };
  let time;
  const secPart =
    c.quartz && r.sec !== '0'
      ? (step(r.sec, 'second') || (c.sec.any ? 'every second' : `at second ${list(c.sec, String)}`)) + ', '
      : '';
  if (c.min.any && c.hour.any) time = 'every minute';
  else if (step(r.mi, 'minute') && c.hour.any) time = step(r.mi, 'minute');
  else if (c.hour.any && c.min.set.size === 1) time = `at minute ${[...c.min.set][0]} past every hour`;
  else if (step(r.h, 'hour') && c.min.set.size === 1) time = `${step(r.h, 'hour')}, at minute ${[...c.min.set][0]}`;
  else if (c.min.set.size === 1 && c.hour.set.size <= 6)
    time =
      'at ' +
      [...c.hour.set]
        .sort((a, b) => a - b)
        .map(h => `${pad2(h)}:${pad2([...c.min.set][0])}`)
        .join(', ')
        .replace(/, ([^,]*)$/, ' and $1');
  else
    time =
      `${c.min.any ? 'every minute' : step(r.mi, 'minute') || 'at minute ' + list(c.min, String)} ${c.hour.any ? '' : 'during hour ' + list(c.hour, h => pad2(h) + ':00')}`.trim();
  let days = '';
  const domFull = c.dom.set.size === 31,
    dowFull = c.dow.set.size === 7;
  const star = c.dom.star || c.dow.star;
  const domTxt = c.dom.last
    ? 'on the last day of the month'
    : step(r.dom, 'day')
      ? step(r.dom, 'day') + ' of the month'
      : 'on day ' + list(c.dom, String) + ' of the month';
  const dowTxt = c.dow.nth
    ? `on the ${['first', 'second', 'third', 'fourth', 'fifth'][c.dow.nth.n - 1]} ${DOWN[c.dow.nth.d]} of the month`
    : c.dow.lastDow != null
      ? `on the last ${DOWN[c.dow.lastDow]} of the month`
      : (a =>
          a.join(',') === '1,2,3,4,5'
            ? 'on weekdays'
            : a.join(',') === '0,6'
              ? 'on weekends'
              : 'on ' + list(c.dow, d => DOWN[d]))([...c.dow.set].sort());
  // Two restricted fields where one lists every day match every day.
  if (!star && !c.quartz && (domFull || dowFull)) days = '';
  else if (!domFull && !dowFull)
    days = c.quartz || star ? `${domTxt} if it is ${dowTxt.replace(/^on /, 'a ')}` : `${domTxt} OR ${dowTxt}`;
  else if (!domFull) days = domTxt;
  else if (!dowFull) days = dowTxt;
  const mon = c.mon.any ? '' : 'in ' + list(c.mon, m => MONN[m - 1]);
  return (
    [secPart + time, days, mon, c.year ? 'in ' + c.year : '']
      .filter(Boolean)
      .join(', ')
      .replace(/^./, x => x.toUpperCase()) + '.'
  );
}

const CRON_FIELD_RE = /^(\*|\?|[0-9A-Za-z]+(?:[-\/,#LW][0-9A-Za-z]*)*|\*\/\d+)$/;

DevHub.register({
  id: 'cron',
  order: 70,
  name: 'Cron',
  group: 'Reference',
  icon: 'repeat',
  kit: 'reference',
  desc: 'Explain cron expressions and list the next run times',
  keywords: 'cron crontab schedule expression quartz spring kubernetes cronjob github actions next run explain',
  detect: {
    priority: 40,
    test({ raw, one }) {
      if (!one) return null;
      const parts = raw.split(/\s+/);
      if (
        (parts.length === 5 || parts.length === 6 || parts.length === 7) &&
        parts.every(p => CRON_FIELD_RE.test(p)) &&
        parts.some(p => /[*\/]/.test(p))
      ) {
        return { what: 'a cron expression', label: 'Explain this schedule' };
      }
      if (/^@(yearly|annually|monthly|weekly|daily|midnight|hourly|reboot)$/.test(raw)) {
        return { what: 'a cron macro', label: 'Explain this schedule' };
      }
    },
  },
  render(el, ctx) {
    let utc = store.get('cron-utc', false);
    el.innerHTML = `<div class="narrow" style="max-width:980px"><div class="panel"><input class="input mono" id="cr-in" style="width:100%;font-size:20px;height:50px;text-align:center;letter-spacing:.06em" spellcheck="false">
        <div class="cr-fields" id="cr-f"></div><div id="cr-desc" class="cr-desc"></div><div id="cr-err"></div>
        <div class="row" style="gap:6px;margin-top:14px">${PRESETS.map(([n, e]) => `<button class="btn sm" data-p="${esc(e)}">${esc(n)}</button>`).join('')}</div></div>
      <div class="grid2"><div class="panel"><div class="panel-head"><h3>Next runs</h3><div class="spacer"></div><div class="seg" id="cr-tz"><button data-v="local">Local</button><button data-v="utc">UTC</button></div></div><div id="cr-next" class="cr-next"></div></div>
        <div class="panel"><div class="panel-head"><h3>Syntax</h3></div><table class="tbl"><tr><td class="mono">*</td><td>any value</td></tr><tr><td class="mono">5,10</td><td>list</td></tr><tr><td class="mono">1-5</td><td>range</td></tr><tr><td class="mono">*/15</td><td>every 15 (step)</td></tr><tr><td class="mono">L</td><td>last day of month (Quartz)</td></tr><tr><td class="mono">MON#2</td><td>second Monday (Quartz)</td></tr><tr><td class="mono">?</td><td>no specific value (Quartz)</td></tr></table>
          <div class="msg" style="background:var(--panel2);margin-top:12px;font-size:12.5px;line-height:1.55">Unix cron and Kubernetes CronJobs use 5 fields, in the machine's/cluster's time zone (k8s: UTC unless <code>timeZone</code> is set). GitHub Actions uses 5 fields in UTC. Quartz/Spring use 6–7 fields with seconds first and weekdays 1–7 = SUN–SAT. With both day-of-month and day-of-week set, Unix cron runs when <b>either</b> matches.</div></div></div></div>`;
    const inp = $('#cr-in', el);
    function run() {
      store.set('cron-last', inp.value);
      [...$('#cr-tz', el).children].forEach(b => b.classList.toggle('on', (b.dataset.v === 'utc') === utc));
      $('#cr-err', el).innerHTML = '';
      let c;
      try {
        c = parseCron(inp.value);
      } catch (e) {
        $('#cr-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        $('#cr-desc', el).textContent = '';
        $('#cr-next', el).innerHTML = '';
        $('#cr-f', el).innerHTML = '';
        return;
      }
      const names = c.quartz
        ? ['second', 'minute', 'hour', 'day (month)', 'month', 'day (week)', 'year']
        : ['minute', 'hour', 'day (month)', 'month', 'day (week)'];
      $('#cr-f', el).innerHTML = c.src
        .map((s, i) => `<div class="mini"><code>${esc(s)}</code><span>${names[i]}</span></div>`)
        .join('');
      $('#cr-desc', el).textContent = describe(c);
      let runs;
      try {
        runs = nextRuns(c, Date.now(), 12, utc);
      } catch (e) {
        $('#cr-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
        runs = [];
      }
      $('#cr-next', el).innerHTML = runs.length
        ? runs
            .map(
              (d, i) =>
                `<div><span class="faint">${i + 1}</span><span class="mono">${utc ? d.toISOString().replace('T', ' ').replace('.000Z', ' UTC') : d.toLocaleString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: c.quartz ? '2-digit' : undefined })}</span><span class="faint">${DevHub.relTime(d.getTime())}</span></div>`,
            )
            .join('')
        : '<span class="muted">No runs in the next few years (e.g. 30 February).</span>';
    }
    el.addEventListener('click', e => {
      const p = e.target.closest('[data-p]');
      if (p) {
        inp.value = p.dataset.p;
        run();
      }
    });
    $('#cr-tz', el).onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        utc = b.dataset.v === 'utc';
        store.set('cron-utc', utc);
        run();
      }
    };
    inp.oninput = run;
    inp.value = ctx.input != null ? ctx.input.trim() : store.get('cron-last', '*/15 9-17 * * 1-5');
    run();
    inp.focus();
  },
});
