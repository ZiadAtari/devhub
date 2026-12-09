/* =============================================================================
   ERROR & STATUS CODES: searchable reference for HTTP, errno, exit codes and
   signals, SQL errors, gRPC, WebSocket close codes and Windows HRESULTs.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { CATS } from './data.js';

const { $, esc, icon, store } = DevHub;

DevHub.register({
  id: 'codes',
  order: 25,
  name: 'Error & status codes',
  group: 'Debug',
  icon: 'status',
  desc: 'HTTP, errno, exit codes, signals, SQL, gRPC and more, with what to check',
  keywords:
    'http status code errno exit code signal sqlstate mysql oracle postgres grpc websocket hresult 404 500 137 econnrefused',
  render(el, ctx) {
    let cat = store.get('codes-cat', 'all'),
      q = ctx.input != null ? ctx.input.trim() : ctx.arg || '';
    if (q) cat = 'all';
    el.innerHTML = `<div class="row" style="margin-bottom:14px"><div class="input-ic">${icon('search', 14)}<input class="input" id="cd-q" placeholder="Code or words: 502, ECONNRESET, 137, 23505, deadlock…" style="width:340px" spellcheck="false"></div>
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
      let html = '',
        total = 0;
      for (const [k, c] of Object.entries(CATS)) {
        if (cat !== 'all' && cat !== k) continue;
        let rows = c.rows.filter(
          r => !words.length || words.every(w => (r[0] + ' ' + r[1] + ' ' + r[2]).toLowerCase().includes(w)),
        );
        // a pure number like 137: show exact code matches first
        rows.sort((a, b) => (b[0].toLowerCase() === exact) - (a[0].toLowerCase() === exact));
        if (!rows.length) continue;
        total += rows.length;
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
    draw();
    qi.focus();
  },
});
