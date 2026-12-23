/* =============================================================================
   ERROR & STATUS CODES: searchable reference for HTTP, errno, exit codes and
   signals, SQL errors, gRPC, WebSocket close codes and Windows HRESULTs.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { CATS } from './data.js';
import { attachSearchSuggestions } from '../../lib/search-bar.js';
import './codes.css';

const { $, esc, icon, store } = DevHub;

/** "404 Not Found" or "HTTP/1.1 404 Not Found" to "404", when the phrase belongs to the code. */
function httpPhrase(s) {
  const m = /^(?:HTTP\/[\d.]+\s+)?([1-5]\d\d)\s+(.+)$/i.exec(s);
  const hit = m && CATS.http.rows.find(r => r[0] === m[1] && r[1].toLowerCase() === m[2].trim().toLowerCase());
  return hit ? hit[0] : '';
}

DevHub.register({
  id: 'codes',
  order: 25,
  name: 'Error & status codes',
  group: 'Debug',
  icon: 'status',
  kit: 'debug',
  desc: 'HTTP, errno, exit codes, signals, SQL, gRPC and more, with what to check',
  keywords:
    'http status code errno exit code signal sqlstate mysql oracle postgres grpc websocket hresult 404 500 137 econnrefused',
  detect: [
    {
      id: 'codes-http-phrase',
      priority: 47,
      test: ({ raw, one }) => one && !!httpPhrase(raw) && { what: 'an HTTP status', label: 'Look up this status code' },
    },
    {
      id: 'codes-http',
      priority: 47,
      test: ({ raw, one }) =>
        one && /^[1-5]\d\d$/.test(raw) && { what: 'an HTTP status', label: 'Look up this status code' },
    },
    {
      id: 'codes-err',
      priority: 49,
      test: ({ raw, one }) =>
        one &&
        (/^(E[A-Z0-9]{3,}|SIG[A-Z]+|(?=[A-Z]*\d)[0-9A-Z]{5}|ORA-\d{5})$/.test(raw) ||
          /^(exit (code )?\d+|0x[0-9a-f]{8})$/i.test(raw)) &&
        !/^\d+$/.test(raw) && { what: 'an error code', label: 'Look up this code' },
    },
    {
      id: 'codes-node',
      priority: 52,
      test: ({ raw, one }) =>
        one &&
        /^ERR_[A-Z][A-Z_]{3,}$|^UND_ERR_[A-Z_]+$/.test(raw) && {
          what: 'a Node.js error code',
          label: 'Look up this code',
        },
    },
  ],
  render(el, ctx) {
    let cat = store.get('codes-cat', 'all'),
      q = ctx.input != null ? httpPhrase(ctx.input.trim()) || ctx.input.trim() : ctx.arg || '';
    if (q) cat = 'all';
    el.innerHTML = `<div class="row" style="margin-bottom:14px"><div class="dh-search" style="--search-w:210px;--search-w-open:330px">${icon('search', 14)}<input class="input" id="cd-q" placeholder="Search codes…" autocomplete="off" spellcheck="false"></div>
      <div class="seg" id="cd-cat"><button data-v="all">All</button>${Object.entries(CATS)
        .map(([k, c]) => `<button data-v="${k}">${esc(c.name.split(' (')[0])}</button>`)
        .join('')}</div></div>
      <div id="cd-out"></div>`;
    const qi = $('#cd-q', el),
      out = $('#cd-out', el);
    qi.value = q;
    function draw() {
      [...$('#cd-cat', el).children].forEach(b => b.classList.toggle('on', b.dataset.v === cat));
      const words = qi.value
        .trim()
        .toLowerCase()
        .replace(/^(exit( code)?|status|http|sqlstate|errno)\s*/, '')
        .split(/\s+/)
        .filter(Boolean);
      const exact = qi.value.trim().toLowerCase();
      let html = '';
      for (const [k, c] of Object.entries(CATS)) {
        if (cat !== 'all' && cat !== k) continue;
        let rows = c.rows.filter(
          r => !words.length || words.every(w => (r[0] + ' ' + r[1] + ' ' + r[2]).toLowerCase().includes(w)),
        );
        // a pure number like 137: show exact code matches first
        rows.sort((a, b) => (b[0].toLowerCase() === exact) - (a[0].toLowerCase() === exact));
        if (!rows.length) continue;
        html += `<div class="panel" style="padding:12px 14px"><div class="panel-head" style="margin-bottom:6px"><h3>${esc(c.name)}</h3><span class="faint" style="font-size:12px">${rows.length}</span></div><div class="cd-rows">${rows.map(r => `<div class="cd-row${r[0].toLowerCase() === exact ? ' hit' : ''}${k === 'http' ? ' h' + r[0][0] : ''}"><code>${esc(r[0])}</code><b>${esc(r[1])}</b><span>${esc(r[2])}</span></div>`).join('')}</div></div>`;
      }
      out.innerHTML =
        html ||
        `<div class="msg warn">Nothing matches. Try fewer words, or paste the whole error into Error lens.</div>`;
    }
    $('#cd-cat', el).onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      cat = b.dataset.v;
      store.set('codes-cat', cat);
      draw();
    };
    qi.oninput = draw;
    const suggest = attachSearchSuggestions(qi, {
      title: 'Examples',
      mode: 'replace',
      hideWhenTyping: true,
      items: ['502', '429', 'ECONNRESET', '137', '23505', 'deadlock'],
    });
    draw();
    qi.focus();
    suggest.close(); // the examples open on a click or typing, not over the categories on load
  },
});
