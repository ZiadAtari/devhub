/* Shared cheat sheet renderer & palette helper. */
import DevHub from '../core/hub.js';
import { attachSearchSuggestions } from './search-bar.js';
import './cheats.css';

const { $, $$, esc, icon, store } = DevHub;
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

export function renderCheatSheet(el, ctx, sheets, prefKey) {
  let sheet = store.get(prefKey, Object.keys(sheets)[0]),
    q = '';
  if (!sheets[sheet]) sheet = Object.keys(sheets)[0];
  if (ctx.input != null) {
    const s = ctx.input;
    if (/^(<<<<<<<|=======|>>>>>>>)/m.test(s) && sheets.git) {
      sheet = 'git';
      q = 'conflict';
    } else if (/^[\^~><=]*\d+\.\d+/.test(s.trim()) && sheets.semver) {
      sheet = 'semver';
    }
  }
  if (ctx.arg && sheets[ctx.arg]) sheet = ctx.arg;
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><div class="dh-search" style="--search-w:200px;--search-w-open:320px">${icon('search', 14)}<input class="input" id="cs-q" placeholder="Search sheets…" autocomplete="off" spellcheck="false"></div>
      <div class="seg" id="cs-tabs">${Object.entries(sheets)
        .map(([k, [n]]) => `<button data-v="${k}">${esc(n)}</button>`)
        .join('')}</div></div>
    <div class="cs-ph" id="cs-ph"></div><div id="cs-out"></div>`;
  const ph = {};
  function fill(cmd) {
    return cmd.replace(/<([a-z][\w -]*)>/gi, (m, k) => (ph[k] ? ph[k] : m));
  }
  function draw() {
    [...$('#cs-tabs', el).children].forEach(b => b.classList.toggle('on', !q && b.dataset.v === sheet));
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const sets = words.length ? Object.entries(sheets) : [[sheet, sheets[sheet]]];
    let html = '',
      keys = new Set();
    for (const [, [name, rows]] of sets) {
      const rs = rows.filter(r => words.every(w => (r.join(' ') + ' ' + name).toLowerCase().includes(w)));
      if (!rs.length) continue;
      rs.forEach(r => (r[1].match(/<([a-z][\w -]*)>/gi) || []).forEach(m => keys.add(m.slice(1, -1))));
      html += `<div class="panel" style="padding:12px 14px">${words.length ? `<div class="panel-head" style="margin-bottom:6px"><h3>${esc(name)}</h3></div>` : ''}${rs.map(([t, c, n]) => `<div class="cs-row"><div class="cs-t">${esc(t)}${n ? `<div class="cs-n">${md(n)}</div>` : ''}</div><pre class="cs-c" data-copy-text="${esc(fill(c))}" title="Click to copy">${esc(fill(c))}</pre></div>`).join('')}</div>`;
    }
    $('#cs-out', el).innerHTML = html || '<div class="msg warn">Nothing matches.</div>';
    $('#cs-ph', el).innerHTML = keys.size
      ? `<span class="faint" style="font-size:12.5px">Fill in:</span>${[...keys]
          .slice(0, 8)
          .map(
            k =>
              `<input class="input sm mono" data-ph="${esc(k)}" placeholder="&lt;${esc(k)}&gt;" value="${esc(ph[k] || '')}">`,
          )
          .join('')}`
      : '';
    $$('[data-ph]', el).forEach(
      i =>
        (i.oninput = () => {
          ph[i.dataset.ph] = i.value;
          const pos = i.selectionStart,
            k = i.dataset.ph;
          draw();
          const n = $(`[data-ph="${CSS.escape(k)}"]`, el);
          if (n) {
            n.focus();
            n.setSelectionRange(pos, pos);
          }
        }),
    );
  }
  const qi = $('#cs-q', el);
  qi.value = q;
  const searchCtrl = attachSearchSuggestions(qi, {
    title: 'Popular topics',
    mode: 'replace',
    hideWhenTyping: true,
    items: ['undo', 'port', 'logs', 'cors', 'rebase', 'docker'],
  });
  $('#cs-tabs', el).onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    sheet = b.dataset.v;
    store.set(prefKey, sheet);
    q = '';
    qi.value = '';
    searchCtrl?.syncVal();
    draw();
  };
  qi.oninput = e => {
    q = e.target.value;
    draw();
  };
  draw();
  qi.focus();
  searchCtrl.close(); // the suggestions open on a click or typing, not over the categories on load
}

export const cheatPaletteSource =
  (sheets, iconName = 'book') =>
  q =>
    !q || q.length < 3
      ? []
      : Object.entries(sheets).flatMap(([, [name, rows]]) =>
          rows.map(r => ({
            section: 'Cheat sheets',
            label: r[0],
            hint: name,
            icon: iconName,
            searchOnly: true,
            kw: r[1] + ' ' + name,
            run: () => DevHub.copy(r[1], 'Command copied'),
          })),
        );
