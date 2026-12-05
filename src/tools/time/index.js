/* =============================================================================
   TIMESTAMPS
   ============================================================================= */
import DevHub from '../../core/hub.js';

const { $, esc, icon, relTime, pad2 } = DevHub;
function parse(s) {
  s = s.trim(); if (!s) return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) {
    const n = +s, a = Math.abs(n);
    if (a < 1e11) return { ms: n * 1000, as: 'Unix seconds' };
    if (a < 1e14) return { ms: n, as: 'Unix milliseconds' };
    if (a < 1e17) return { ms: n / 1000, as: 'Unix microseconds' };
    return { ms: n / 1e6, as: 'Unix nanoseconds' };
  }
  const ms = Date.parse(s);
  if (isNaN(ms)) throw new Error('Could not read that as a timestamp or date');
  return { ms, as: 'Date string' };
}
const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
DevHub.register({
  id: 'time', order: 37, name: 'Timestamps', group: 'Transform', icon: 'clock', desc: 'Unix epoch ⇄ human dates',
  keywords: 'unix epoch timestamp date time iso utc convert',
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
    function tick() { const n = Date.now(); $('#t-s', el).textContent = Math.floor(n / 1000); $('#t-ms', el).textContent = n; $('#t-iso', el).textContent = new Date(Math.floor(n / 1000) * 1000).toISOString().replace('.000', ''); }
    ['#t-s', '#t-ms', '#t-iso'].forEach(s => $(s, el).addEventListener('click', e => DevHub.copy(e.target.textContent)));
    function conv() {
      $('#t-err', el).innerHTML = ''; $('#t-out', el).innerHTML = '';
      let r; try { r = parse($('#t-in', el).value); } catch (e) { $('#t-err', el).innerHTML = `<div class="msg err">${esc(e.message)}</div>`; return; }
      if (!r) return;
      const d = new Date(r.ms);
      if (isNaN(d)) { $('#t-err', el).innerHTML = `<div class="msg err">Out of range</div>`; return; }
      const rows = [
        ['Read as', r.as, false], ['Local', d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'long' })], ['ISO 8601 (UTC)', d.toISOString()],
        ['ISO 8601 (local)', `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}${(o => (o <= 0 ? '+' : '-') + pad2(Math.floor(Math.abs(o) / 60)) + ':' + pad2(Math.abs(o) % 60))(d.getTimezoneOffset())}`],
        ['RFC 2822 / HTTP', d.toUTCString()], ['Unix seconds', String(Math.floor(r.ms / 1000))], ['Unix ms', String(Math.round(r.ms))], ['Relative', relTime(r.ms), false],
      ];
      $('#t-out', el).innerHTML = `<div class="kv">${rows.map(([k, v, c]) => `<div class="k">${k}</div><div class="v">${esc(v)}</div>${c === false ? '<span></span>' : `<button class="btn sm ghost icon" data-copy-text="${esc(v)}" title="Copy">${icon('copy', 14)}</button>`}`).join('')}</div>`;
    }
    $('#t-in', el).addEventListener('input', conv);
    $('#t-dt', el).addEventListener('input', e => { if (!e.target.value) return; $('#t-in', el).value = Math.floor(new Date(e.target.value).getTime() / 1000); conv(); });
    tick(); const iv = setInterval(tick, 1000);
    $('#t-in', el).value = ctx.input != null ? ctx.input.trim() : Math.floor(Date.now() / 1000); conv();
    return () => clearInterval(iv);
  }
});
