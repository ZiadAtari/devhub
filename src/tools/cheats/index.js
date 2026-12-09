/* =============================================================================
   CHEAT SHEETS: the commands you search for every week. Git rescue, Docker,
   Kubernetes, shell, PowerShell, PostgreSQL, Node, Python, HTTP headers, semver.
   Search across all of them; click to copy; fill <placeholders> once.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { SHEETS } from './data.js';

const { $, $$, esc, icon, store } = DevHub;
const md = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');

DevHub.register({
  id: 'cheats',
  order: 72,
  name: 'Cheat sheets',
  group: 'Reference',
  icon: 'book',
  desc: 'Git rescue, Docker, Kubernetes, shell, PowerShell, Postgres, Node, Python, HTTP, semver',
  keywords:
    'cheat sheet git undo reset revert reflog rebase docker kubectl kubernetes linux bash powershell windows postgres psql npm node python venv http headers cors cache semver commands',
  render(el, ctx) {
    // ctx.only: show a subset of sheets (used by the Node.js group's "Node cheat sheets")
    const ALL = ctx.only ? Object.fromEntries(Object.entries(SHEETS).filter(([k]) => ctx.only.includes(k))) : SHEETS,
      prefKey = ctx.only ? 'cheat-sheet-node' : 'cheat-sheet';
    let sheet = store.get(prefKey, Object.keys(ALL)[0]),
      q = '';
    if (!ALL[sheet]) sheet = Object.keys(ALL)[0];
    if (ctx.input != null) {
      const s = ctx.input;
      if (/^(<<<<<<<|=======|>>>>>>>)/m.test(s) && ALL.git) {
        sheet = 'git';
        q = 'conflict';
      } else if (/^[\^~><=]*\d+\.\d+/.test(s.trim()) && ALL.semver) {
        sheet = 'semver';
      }
    }
    if (ctx.arg && ALL[ctx.arg]) sheet = ctx.arg;
    el.innerHTML = `<div class="row" style="margin-bottom:14px"><div class="input-ic">${icon('search', 14)}<input class="input" id="cs-q" style="width:300px" placeholder="Search all sheets: undo, port, logs, cors…"></div>
        <div class="seg" id="cs-tabs">${Object.entries(ALL)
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
      const sets = words.length ? Object.entries(ALL) : [[sheet, ALL[sheet]]];
      let html = '',
        keys = new Set();
      for (const [k, [name, rows]] of sets) {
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
    $('#cs-tabs', el).onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      sheet = b.dataset.v;
      store.set(prefKey, sheet);
      q = '';
      $('#cs-q', el).value = '';
      draw();
    };
    $('#cs-q', el).oninput = e => {
      q = e.target.value;
      draw();
    };
    $('#cs-q', el).value = q;
    draw();
    $('#cs-q', el).focus();
  },
});
// Ctrl+K: individual cheat sheet entries
DevHub.paletteSources.push(q =>
  !q || q.length < 3
    ? []
    : Object.entries(SHEETS).flatMap(([k, [name, rows]]) =>
        rows.map(r => ({
          section: 'Cheat sheets',
          label: r[0],
          hint: name,
          icon: 'book',
          searchOnly: true,
          kw: r[1] + ' ' + name,
          run: () => DevHub.copy(r[1], 'Command copied'),
        })),
      ),
);

// The Node.js sheets, also listed in the Node.js sidebar group.
DevHub.register({
  id: 'node-cheats',
  order: 88,
  name: 'Node cheat sheets',
  group: 'Node.js',
  icon: 'hexagon',
  desc: 'npm, fs / path / stream snippets, node CLI and --inspect flags, the event loop',
  keywords: 'node cheat sheet fs path stream inspect debug flags event loop nexttick setimmediate npm',
  render(el, ctx) {
    return DevHub.byId.cheats.render(el, { ...ctx, only: ['nodeapi', 'nodecli', 'eventloop', 'node', 'semver'] });
  },
});
