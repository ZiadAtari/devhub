/* =============================================================================
   TASKS: tickets, board, list, work log, backups
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './tasks.css';

import { exportBackup, importBackup, statusHTML, lastBackup } from '../../core/storage-ui.js';
import { DB, STATUSES, PRI, statusName, LINKS, fmtDur } from './db.js';
import { openTicket, hooks, copyContext, editorOpts } from './ticket.js';
import { taskCount } from '../../lib/markup.js';
import { createEditor } from '../../lib/editor.js';
import { modalStack } from '../../core/ui.js';
import { attachSearchSuggestions } from '../../lib/search-bar.js';
import { tasksHomeWidgets, tasksHomePalette } from './home-widget.js';

const { $, $$, esc, icon, store, data, dataFile, toast, modal, download, go, todayStr } = DevHub;
const fmtDue = due => new Date(due + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/* Saving to a .json file, backups and imports live in core (src/core/storage.js, storage-ui.js). */

function exportCSV() {
  const cols = [
    'id',
    'title',
    'status',
    'priority',
    'due',
    'tags',
    'people',
    'parent',
    'links',
    'created',
    'updated',
    'description',
  ];
  // A cell starting with = + - @ (or tab/CR) would run as a formula in Excel or Sheets: prefix it with '.
  const q = v => {
    let s = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const rows = DB.all()
    .filter(t => !t.archived)
    .map(t =>
      [
        t.id,
        t.title,
        statusName(t.status),
        PRI[t.priority],
        t.due,
        t.tags.join(', '),
        t.people.join(', '),
        (DB.parentOf(t) || {}).id || '',
        t.links
          .filter(l => l.type !== 'parent')
          .map(l => `${LINKS[l.type].verb} ${l.id}`)
          .join('; '),
        new Date(t.created).toISOString(),
        new Date(t.updated).toISOString(),
        t.desc,
      ]
        .map(q)
        .join(','),
    );
  download(`devhub-tasks-${todayStr()}.csv`, '\ufeff' + [cols.join(','), ...rows].join('\r\n'), 'text/csv');
}

/* ---- view state + rendering (set while the Tasks view is mounted) ---- */
const ui = { refresh() {}, search: null };
hooks.refresh = () => ui.refresh();

function cardHTML(t) {
  const today = todayStr();
  const dt = taskCount(t.desc),
    clTotal = t.checklist.length + dt.total,
    clDone = t.checklist.filter(c => c.done).length + dt.done;
  const notes = t.log.filter(l => l.kind === 'note').length;
  const blockers = t.status === 'done' ? [] : DB.openBlockers(t),
    subs = DB.subtasks(t),
    parent = DB.parentOf(t);
  const others =
    t.links.filter(l => l.type !== 'parent' && l.type !== 'child' && l.type !== 'blocked-by').length +
    t.resources.length;
  const a = DB.active(),
    working = a && a.t === t;
  const due = t.due
    ? `<span class="due ${t.status !== 'done' && t.due < today ? 'over' : t.status !== 'done' && t.due === today ? 'today' : ''}">${icon('cal', 12)} ${esc(fmtDue(t.due))}</span>`
    : '';
  const meta =
    (blockers.length
      ? `<span class="meta-i blk" title="Blocked by ${esc(blockers.map(b => b.id + ' ' + b.title).join(', '))}">${icon('lock', 12)} ${esc(blockers.map(b => b.id).join(', '))}</span>`
      : '') +
    t.tags.map(g => `<span class="badge tag">${esc(g)}</span>`).join('') +
    t.people.map(p => `<span class="badge person" title="Person: ${esc(p)}">${esc(p)}</span>`).join('') +
    due +
    (subs.length
      ? `<span class="meta-i" title="Subtasks done">${icon('tree', 12)} ${subs.filter(s => s.status === 'done').length}/${subs.length}</span>`
      : '') +
    (clTotal ? `<span class="meta-i" title="Checklist">${icon('checklist', 12)} ${clDone}/${clTotal}</span>` : '') +
    (others ? `<span class="meta-i" title="Links and context">${icon('link', 12)} ${others}</span>` : '') +
    (notes ? `<span class="meta-i" title="Notes">${icon('note', 12)} ${notes}</span>` : '');
  return `<article class="card pr-${t.priority}${t.archived ? ' archived' : ''}${t.status === 'done' ? ' is-done' : ''}${working ? ' is-working' : ''}${blockers.length ? ' is-blocked' : ''}" draggable="true" data-id="${esc(t.id)}">
    <div class="card-top"><span class="pdot" aria-hidden="true"></span><span class="tid">${esc(t.id)}</span>${parent ? `<span class="card-parent" title="Subtask of ${esc(parent.id)}: ${esc(parent.title)}">↳ ${esc(parent.id)}</span>` : ''}${working ? '<span class="card-working"><span class="pulse"></span>Working</span>' : ''}${t.priority <= 2 ? `<span class="pri-badge">${PRI[t.priority]}</span>` : ''}</div>
    <div class="card-title"><button type="button" class="card-open" data-open="${esc(t.id)}">${t.title ? esc(t.title) : '<span class="faint">Untitled</span>'}</button></div>
    ${meta ? `<div class="card-meta">${meta}</div>` : ''}
  </article>`;
}

function listBadges(t) {
  const b = t.status === 'done' ? [] : DB.openBlockers(t),
    subs = DB.subtasks(t),
    p = DB.parentOf(t);
  return (
    (p ? ` <span class="faint mono" style="font-size:11px">↳ ${esc(p.id)}</span>` : '') +
    (b.length ? ` <span class="meta-i blk">${icon('lock', 12)} ${esc(b.map(x => x.id).join(', '))}</span>` : '') +
    (subs.length
      ? ` <span class="meta-i">${icon('tree', 12)} ${subs.filter(s => s.status === 'done').length}/${subs.length}</span>`
      : '')
  );
}

function newTicket(fields) {
  const t = DB.create(Object.assign({ top: true }, fields || {}));
  openTicket(t.id, true);
}

/* ---- search: free text plus qualifiers ---- */
const TASK_SEARCH_SUG = [
  { token: 'is:blocked', desc: 'blocked' },
  { token: 'is:open', desc: 'not done' },
  { token: 'is:working', desc: 'in progress' },
  { token: 'is:done', desc: 'completed' },
  { token: 'has:subtasks', desc: 'parent' },
  { token: 'has:links', desc: 'linked' },
  { token: 'p:1', desc: 'urgent' },
  { token: 'people:', desc: 'person' },
  { token: '@', desc: 'mention' },
  { token: 'links:', desc: 'ticket ref' },
];
export function matcher(q) {
  const words = [],
    tests = [];
  const tokens = q.trim().match(/(?:[^\s"]+|"[^"]*")+/g) || [];
  tokens.forEach(w => {
    const lw = w.toLowerCase();
    let m;
    if (lw === 'is:blocked') tests.push(t => t.status === 'blocked' || DB.openBlockers(t).length > 0);
    else if (lw === 'is:working' || lw === 'is:active')
      tests.push(t => {
        const a = DB.active();
        return a && a.t === t;
      });
    else if (lw === 'is:open') tests.push(t => t.status !== 'done');
    else if (lw === 'is:done') tests.push(t => t.status === 'done');
    else if (lw === 'is:subtask') tests.push(t => !!DB.parentOf(t));
    else if (lw === 'has:subtasks') tests.push(t => DB.subtasks(t).length > 0);
    else if (lw === 'has:links') tests.push(t => t.links.length > 0 || t.resources.length > 0);
    else if ((m = lw.match(/^(?:links?|ref):#?(.+)$/))) {
      const id = m[1].toUpperCase();
      tests.push(
        t =>
          t.id.toUpperCase() === id || t.links.some(l => l.id.toUpperCase() === id) || DB.mentionedIn(id).includes(t),
      );
    } else if ((m = lw.match(/^p:([1-4])$/))) tests.push(t => t.priority === +m[1]);
    else if ((m = lw.match(/^(?:people|person):(.+)$/))) {
      const needle = m[1].replace(/^"|"$/g, '').trim();
      if (needle) tests.push(t => (t.people || []).some(p => p.toLowerCase().includes(needle)));
    } else if ((m = lw.match(/^@([\w.-]+)$/))) {
      const handle = m[1];
      const mentionRe = new RegExp(
        '(^|[^\\w@])@' + handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w]|\\.\\w)',
        'i',
      );
      tests.push(
        t =>
          (t.people || []).some(p => p.toLowerCase().includes(handle)) ||
          mentionRe.test(t.desc + ' ' + t.log.map(l => l.text).join(' ')),
      );
    } else if ((m = lw.match(/^#([\w-]+)$/)) && !DB.get(m[1])) tests.push(t => t.tags.includes(m[1]));
    else words.push(lw.replace(/^#/, '').replace(/^"|"$/g, ''));
  });
  return t =>
    tests.every(f => f(t)) &&
    (!words.length ||
      (() => {
        const hay = (
          t.id +
          ' ' +
          t.title +
          ' ' +
          t.desc +
          ' ' +
          t.tags.join(' ') +
          ' ' +
          (t.people || []).join(' ') +
          ' ' +
          t.log
            .filter(l => l.kind === 'note')
            .map(l => l.text)
            .join(' ') +
          ' ' +
          t.resources.map(r => (r.title || '') + ' ' + r.value).join(' ')
        ).toLowerCase();
        return words.every(w => hay.includes(w));
      })());
}

/* ---- the Tasks tool ---- */
DevHub.register({
  id: 'tasks',
  order: 10,
  name: 'Tasks',
  group: 'Work',
  icon: 'tasks',
  kit: 'work',
  desc: 'Tickets, board and work log',
  keywords: 'tickets kanban todo board issues jira',
  homeWidgets: tasksHomeWidgets,
  palette: tasksPaletteSource,
  onArg(arg) {
    handleArg(arg);
  },
  render(el, ctx) {
    const U = Object.assign(
      { view: 'board', pri: '', tag: '', archived: false, sortKey: 'updated', sortDir: -1 },
      store.get('tasks-ui', {}),
    );
    U.q = store.get('tasks-q', '');
    store.del('tasks-q');
    const saveUI = () =>
      store.set('tasks-ui', {
        view: U.view,
        pri: U.pri,
        tag: U.tag,
        archived: U.archived,
        sortKey: U.sortKey,
        sortDir: U.sortDir,
      });

    ctx.actions.innerHTML = `<span id="tk-storage"></span><button class="btn primary" id="tk-new">${icon('plus')} New ticket <span class="kbd">N</span></button>`;
    el.innerHTML = `<div id="tk-banner"></div>
      <div class="toolbar">
        <div class="dh-search" style="--search-w:190px;--search-w-open:340px">${icon('search', 15)}<input class="input" id="tk-q" placeholder="Search tickets…" aria-label="Search tickets" spellcheck="false" autocomplete="off"></div>
        <select class="input" id="tk-pri" aria-label="Filter by priority"><option value="">All priorities</option>${Object.entries(
          PRI,
        )
          .map(([k, v]) => `<option value="${k}">${v}</option>`)
          .join('')}</select>
        <select class="input" id="tk-tag" aria-label="Filter by tag"></select>
        <label class="check"><input type="checkbox" id="tk-arch"> Show archived</label>
        <div class="spacer"></div>
        <div class="seg" id="tk-view"><button data-v="board">Board</button><button data-v="list">List</button></div>
        <div class="menu-wrap"><button type="button" class="btn icon" id="tk-menu" title="Backup & data" aria-label="Backup & data" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button><div class="menu" id="tk-menu-pop" role="menu" hidden></div></div>
      </div>
      <div id="tk-body"></div>`;
    const body = $('#tk-body', el);
    $('#tk-pri', el).value = U.pri;
    $('#tk-arch', el).checked = U.archived;
    $('#tk-q', el).value = U.q;
    const searchCtrl = attachSearchSuggestions($('#tk-q', el), {
      title: 'Filter shortcuts',
      mode: 'append',
      getItems: () => {
        const topTags = [...new Set(DB.all().flatMap(t => t.tags))]
          .sort()
          .slice(0, 3)
          .map(g => ({ token: '#' + g, desc: 'tag' }));
        const topPeople = DB.people()
          .slice(0, 3)
          .map(p => ({ token: /\s/.test(p) ? `people:"${p}"` : `people:${p}`, desc: 'person' }));
        return [...TASK_SEARCH_SUG, ...topPeople, ...topTags];
      },
    });

    function filtered() {
      const match = matcher(U.q);
      return DB.all().filter(
        t =>
          (U.archived || !t.archived) &&
          (!U.pri || t.priority === +U.pri) &&
          (!U.tag || t.tags.includes(U.tag)) &&
          match(t),
      );
    }
    function renderTags() {
      const tags = [...new Set(DB.all().flatMap(t => t.tags))].sort();
      if (U.tag && !tags.includes(U.tag)) U.tag = '';
      $('#tk-tag', el).innerHTML =
        `<option value="">All tags</option>` + tags.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
      $('#tk-tag', el).value = U.tag;
    }
    function renderStorage() {
      const st = $('#tk-storage');
      if (!st) return;
      const f = dataFile;
      st.innerHTML = statusHTML(false);
      // backup reminder banner
      const ban = $('#tk-banner', el);
      const last = lastBackup(),
        snooze = store.get('backup-snooze', 0);
      const stale = !last || Date.now() - last > 7 * 864e5;
      if (f.status === 'none' && DB.all().length >= 3 && stale && Date.now() > snooze) {
        ban.innerHTML = `<div class="banner">${icon('alert')}<span>Your tickets are only stored in this browser${last ? `. Last backup was ${esc(DevHub.relTime(last))}` : ' and have never been backed up'}. If browser data is cleared, they're gone.</span><div class="spacer"></div>
          <button class="btn sm" data-a="export">${icon('download', 14)} Export backup</button>${f.supported ? `<button class="btn sm" data-a="link">${icon('link', 14)} Save to a file</button>` : ''}<button class="btn sm ghost" data-a="snooze">Later</button></div>`;
      } else ban.innerHTML = '';
    }
    function renderBoard() {
      const tasks = filtered();
      const none = !DB.all().length;
      body.innerHTML =
        (none
          ? `<div class="empty-hint">No tickets yet. Press <span class="kbd">N</span> or type into <b>+ Add ticket</b> under any column. Drag cards between columns to change status.</div>`
          : '') +
        `<div class="board-wrap"><div class="board">${STATUSES.map(s => {
          const items = tasks.filter(t => t.status === s.id).sort((a, b) => a.order - b.order);
          return `<section class="col" data-status="${s.id}"><header class="col-head"><span class="sdot s-${s.id}"></span>${s.name}<span class="col-count">${items.length}</span></header>
            <div class="col-body">${items.map(cardHTML).join('')}</div>
            <form class="quick-add"><input class="input sm" placeholder="+ Add ticket" aria-label="Add ticket to ${esc(s.name)}" maxlength="300"></form></section>`;
        }).join('')}</div></div>`;
    }
    const SORT = {
      id: t => parseInt(t.id.split('-').pop(), 10) || 0,
      title: t => t.title.toLowerCase(),
      status: t => STATUSES.findIndex(s => s.id === t.status),
      priority: t => t.priority,
      due: t => t.due || '9999',
      people: t => (t.people || []).join(', ').toLowerCase(),
      tags: t => t.tags.join(','),
      updated: t => t.updated,
    };
    function renderList() {
      const k = U.sortKey,
        dir = U.sortDir,
        f = SORT[k] || SORT.updated;
      const tasks = filtered().sort((a, b) => {
        const x = f(a),
          y = f(b);
        return (x < y ? -1 : x > y ? 1 : 0) * dir;
      });
      const today = todayStr();
      const cols = [
        ['id', 'ID'],
        ['title', 'Title'],
        ['status', 'Status'],
        ['priority', 'Priority'],
        ['due', 'Due'],
        ['people', 'People'],
        ['tags', 'Tags'],
        ['updated', 'Updated'],
      ];
      body.innerHTML = tasks.length
        ? `<table class="list"><thead><tr>${cols.map(([c, n]) => `<th data-k="${c}" aria-sort="${c === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-sort">${n}${c === k ? (dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead><tbody>${tasks
            .map(
              t => `<tr data-id="${esc(t.id)}" class="pr-${t.priority}${t.archived ? ' archived' : ''}" ${t.archived ? 'style="opacity:.55"' : ''}>
        <td class="tid">${esc(t.id)}</td><td class="t-title"><button type="button" class="t-title-btn">${t.title ? esc(t.title) : '<span class="faint">Untitled</span>'}</button>${listBadges(t)}</td>
        <td><span class="row" style="gap:6px"><span class="sdot s-${t.status}"></span>${esc(statusName(t.status))}</span></td>
        <td><span class="pdot"></span>${PRI[t.priority]}</td>
        <td>${t.due ? `<span class="due ${t.status !== 'done' && t.due < today ? 'over' : t.status !== 'done' && t.due === today ? 'today' : ''}">${esc(fmtDue(t.due))}</span>` : '<span class="faint">·</span>'}</td>
        <td>${t.people.length ? t.people.map(p => `<span class="badge person">${esc(p)}</span>`).join(' ') : '<span class="faint">·</span>'}</td>
        <td>${t.tags.map(g => `<span class="badge tag">${esc(g)}</span>`).join(' ')}</td>
        <td class="muted" style="white-space:nowrap">${esc(DevHub.relTime(t.updated))}</td></tr>`,
            )
            .join('')}</tbody></table>`
        : `<div class="empty-hint">${DB.all().length ? 'No tickets match these filters.' : 'No tickets yet. Press <span class="kbd">N</span> to create one.'}</div>`;
    }
    function refresh() {
      renderTags();
      $$('#tk-view button', el).forEach(b => b.classList.toggle('on', b.dataset.v === U.view));
      U.view === 'board' ? renderBoard() : renderList();
      renderStorage();
    }
    ui.refresh = refresh;
    ui.search = q => {
      $('#tk-q', el).value = q;
      U.q = q;
      searchCtrl?.syncVal();
      refresh();
    };

    /* toolbar events */
    $('#tk-q', el).addEventListener(
      'input',
      DevHub.debounce(e => {
        U.q = e.target.value;
        U.view === 'board' ? renderBoard() : renderList();
      }, 80),
    );
    $('#tk-q', el).addEventListener('keydown', e => {
      if (e.key === 'Escape' && e.target.value) {
        e.stopPropagation();
        e.target.value = '';
        U.q = '';
        searchCtrl?.syncVal();
        refresh();
      }
    });
    $('#tk-pri', el).addEventListener('change', e => {
      U.pri = e.target.value;
      saveUI();
      refresh();
    });
    $('#tk-tag', el).addEventListener('change', e => {
      U.tag = e.target.value;
      saveUI();
      refresh();
    });
    $('#tk-arch', el).addEventListener('change', e => {
      U.archived = e.target.checked;
      saveUI();
      refresh();
    });
    $('#tk-view', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      U.view = b.dataset.v;
      saveUI();
      refresh();
    });
    $('#tk-new').addEventListener('click', () => newTicket());

    /* data menu */
    const pop = $('#tk-menu-pop', el);
    $('#tk-menu', el).addEventListener('click', e => {
      e.stopPropagation();
      if (!pop.hidden) {
        pop.hidden = true;
        return;
      }
      const doneN = DB.all().filter(t => t.status === 'done' && !t.archived).length;
      pop.innerHTML = `<button data-a="export">${icon('download')} Export backup (.json)</button>
        <button data-a="import">${icon('upload')} Import backup…</button>
        <button data-a="csv">${icon('table')} Export as CSV</button><hr>
        ${
          dataFile.supported
            ? dataFile.status === 'none'
              ? `<button data-a="link">${icon('link')} Save to a file…</button><button data-a="open">${icon('file')} Open existing data file…</button><div class="menu-note">Every change is then written to that file. Keep it in OneDrive, Dropbox or a git repo to sync between machines.</div>`
              : `<button data-a="unlink">${icon('unlink')} Unlink ${esc(dataFile.name)}</button>`
            : `<div class="menu-note">Saving straight to a file needs Chrome or Edge. Use Export backup instead.</div>`
        }
        <hr><button data-a="archive-done">${icon('archive')} Archive done tickets (${doneN})</button>
        <button data-a="prefix">${icon('tag')} Ticket ID prefix: <b class="mono">${esc(DB.state.prefix)}</b></button>`;
      pop.hidden = false;
    });
    const closeMenu = e => {
      if (!pop.hidden && !e.target.closest('#tk-menu-pop')) pop.hidden = true;
    };
    document.addEventListener('click', closeMenu);
    el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      pop.hidden = true;
      ({
        export: exportBackup,
        import: importBackup,
        csv: exportCSV,
        link: () => dataFile.link(),
        open: () => dataFile.openExisting(),
        unlink: () => dataFile.unlink(),
        snooze: () => {
          store.set('backup-snooze', Date.now() + 3 * 864e5);
          refresh();
        },
        'archive-done': () => {
          DB.checkpoint();
          let n = 0;
          DB.all().forEach(t => {
            if (t.status === 'done' && !t.archived) {
              t.archived = true;
              n++;
            }
          });
          DB.save();
          refresh();
          if (n) DB.offerUndo(`Archived ${n} done ticket${n === 1 ? '' : 's'}`);
          else toast('No done tickets to archive');
        },
        prefix: () => {
          const pm = DevHub.modal({ cls: 'data-dlg', label: 'Ticket ID prefix' });
          const sanitize = s =>
            String(s || '')
              .trim()
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, '');
          pm.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>Ticket ID prefix</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close" aria-label="Close">${icon('x')}</button></div>
            <label class="lbl" for="tk-prefix-in">Letters or digits (e.g. T, OPS, BUG)</label>
            <input class="input mono" id="tk-prefix-in" maxlength="12" value="${esc(DB.state.prefix)}" autocomplete="off" style="width:100%;margin-top:4px">
            <div class="muted" id="tk-prefix-prev" style="font-size:12px;margin-top:8px"></div>
            <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="button" class="btn sm primary" id="tk-prefix-save">Save</button></div></div>`;
          const inp = $('#tk-prefix-in', pm.box);
          const prev = $('#tk-prefix-prev', pm.box);
          const save = $('#tk-prefix-save', pm.box);
          const sync = () => {
            const c = sanitize(inp.value);
            prev.textContent = c ? `Next ticket ID: ${c}-${DB.state.seq + 1}` : 'Enter at least one letter or digit.';
            save.disabled = !c;
          };
          sync();
          inp.addEventListener('input', sync);
          const commit = () => {
            const c = sanitize(inp.value);
            if (!c) return;
            DB.state.prefix = c;
            DB.save();
            pm.close();
            toast('New tickets will be ' + c + '-' + (DB.state.seq + 1));
          };
          save.addEventListener('click', commit);
          inp.addEventListener('keydown', ev => {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              commit();
            }
          });
          setTimeout(() => {
            inp.focus();
            inp.select();
          }, 0);
        },
      })[a.dataset.a]();
    });

    /* board / list interactions */
    body.addEventListener('click', e => {
      const th = e.target.closest('th[data-k]');
      if (th) {
        const k = th.dataset.k;
        U.sortDir = U.sortKey === k ? -U.sortDir : k === 'updated' ? -1 : 1;
        U.sortKey = k;
        saveUI();
        return renderList();
      }
      const c = e.target.closest('.card,tr[data-id]');
      if (c) openTicket(c.dataset.id);
    });
    // hovering a card highlights the tickets it's linked to
    const REL = ['rel-src', 'rel', 'rel-blk'];
    const clearRel = () => $$('.rel-src,.rel,.rel-blk', body).forEach(x => x.classList.remove(...REL));
    body.addEventListener('mouseover', e => {
      const c = e.target.closest('.card');
      if (!c || c.classList.contains('rel-src')) return;
      clearRel();
      const t = DB.get(c.dataset.id);
      if (!t || !t.links.length) return;
      c.classList.add('rel-src');
      t.links.forEach(l => {
        const o = $(`.card[data-id="${CSS.escape(l.id)}"]`, body);
        if (o) o.classList.add(l.type === 'blocked-by' || l.type === 'blocks' ? 'rel-blk' : 'rel');
      });
    });
    body.addEventListener('mouseleave', clearRel);
    body.addEventListener('submit', e => {
      e.preventDefault();
      const inp = $('input', e.target),
        title = inp.value.trim();
      if (!title) return;
      const status = e.target.closest('.col').dataset.status;
      DB.create({ title, status });
      refresh();
      const again = $(`.col[data-status="${status}"] .quick-add input`, body);
      if (again) again.focus();
    });
    // drag & drop
    let dragId = null;
    const ph = document.createElement('div');
    ph.className = 'ph';
    const afterEl = (list, y) =>
      $$('.card:not(.dragging)', list).find(c => {
        const r = c.getBoundingClientRect();
        return y < r.top + r.height / 2;
      }) || null;
    body.addEventListener('dragstart', e => {
      const c = e.target.closest('.card');
      if (!c) return;
      dragId = c.dataset.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', dragId);
      requestAnimationFrame(() => c.classList.add('dragging'));
    });
    body.addEventListener('dragend', () => {
      $$('.dragging,.drag-over', body).forEach(x => x.classList.remove('dragging', 'drag-over'));
      ph.remove();
      dragId = null;
    });
    body.addEventListener('dragover', e => {
      const col = e.target.closest('.col');
      if (!col || !dragId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      $$('.col.drag-over', body).forEach(c => c !== col && c.classList.remove('drag-over'));
      col.classList.add('drag-over');
      const list = $('.col-body', col),
        after = afterEl(list, e.clientY);
      if (after) {
        if (after.previousSibling !== ph) list.insertBefore(ph, after);
      } else if (list.lastChild !== ph) list.appendChild(ph);
    });
    body.addEventListener('drop', e => {
      const col = e.target.closest('.col');
      if (!col || !dragId) return;
      e.preventDefault();
      const finalIds = [],
        moving = DB.get(dragId);
      if (moving && moving.status !== col.dataset.status) DB.checkpoint();
      $$('.card,.ph', $('.col-body', col)).forEach(n => {
        if (n === ph) finalIds.push(dragId);
        else if (n.dataset.id !== dragId) finalIds.push(n.dataset.id);
      });
      finalIds.forEach((id, i) => {
        const x = DB.get(id);
        if (x) x.order = i;
      });
      const t = DB.get(dragId),
        status = col.dataset.status;
      if (t && t.status !== status) {
        DB.update(dragId, { status });
        DB.offerUndo(`Moved ${t.id} to ${statusName(status)}`);
      } else DB.save();
      refresh();
    });

    ctx.onKey(e => {
      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        newTicket();
      } else if (e.key === '/') {
        e.preventDefault();
        $('#tk-q', el).focus();
      } else if (e.key === 'b') {
        U.view = 'board';
        saveUI();
        refresh();
      } else if (e.key === 'l') {
        U.view = 'list';
        saveUI();
        refresh();
      }
    });

    refresh();
    handleArg(ctx.arg);
    // Ctrl/Cmd+Z undoes the last delete, archive or move while it is still offered (not while typing)
    const undoKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if (DevHub.isTyping(e.target) || modalStack.length || !DB.canUndo()) return;
      e.preventDefault();
      const label = DB.undo();
      $$('#toasts .toast').forEach(x => x.remove());
      toast('Undone' + (label ? ': ' + label : ''));
    };
    document.addEventListener('keydown', undoKey);
    return () => {
      document.removeEventListener('keydown', undoKey);
      document.removeEventListener('click', closeMenu);
      ui.refresh = () => {};
      ui.search = null;
    };
  },
});
function handleArg(arg) {
  if (!arg) return;
  DevHub.clearArg();
  if (arg === 'new') newTicket();
  else openTicket(arg);
}

/* ---- "Working on": the current ticket, shown in the sidebar and reachable from anywhere ---- */
function quickCapture(prefill) {
  const a = DB.active();
  if (!a) return toast('Start working on a ticket first', 'error');
  const t = a.t;
  const m = modal({ cls: 'qc-modal' });
  m.box.innerHTML = `<div class="qc"><div class="row" style="gap:8px;margin-bottom:10px"><span class="pulse"></span><b class="tid" style="font-size:12.5px">${esc(t.id)}</b><b class="qc-t">${esc(t.title || 'Untitled')}</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <div id="qc-ed"></div>
    <div class="row" style="margin-top:10px;gap:6px"><span class="faint" style="font-size:12px">Ctrl+Enter adds it as a note</span><div class="spacer"></div>
      <button class="btn sm" id="qc-res">${icon('layers', 14)} Attach to context</button><button class="btn sm primary" id="qc-note">Add note</button></div></div>`;
  const note = () => {
    const v = ed.value.trim();
    if (!v) return;
    t.log.push({ at: Date.now(), kind: 'note', text: v });
    DB.update(t.id, { log: t.log });
    m.close();
    toast('Note added to ' + t.id);
  };
  const ed = createEditor(
    $('#qc-ed', m.box),
    editorOpts({ value: prefill || '', bar: 'always', minHeight: 70, placeholder: `Note for ${t.id}`, onSubmit: note }),
  );
  $('#qc-note', m.box).onclick = note;
  $('#qc-res', m.box).onclick = () => {
    const v = ed.value.trim();
    if (!v) return;
    if (DB.addResource(t.id, { value: v })) {
      m.close();
      toast('Attached to ' + t.id);
    }
  };
  ed.focus();
}
function renderFocus() {
  let box = $('#tk-focus');
  if (!box) {
    const jump = $('#jump');
    if (!jump) return;
    jump.insertAdjacentHTML('afterend', '<div id="tk-focus" hidden></div>');
    box = $('#tk-focus');
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-f]');
      const a = DB.active();
      if (!a) return;
      if (!b) return go('tasks', a.t.id);
      if (b.dataset.f === 'note') quickCapture();
      if (b.dataset.f === 'stop') {
        DB.stopWork();
        ui.refresh();
      }
    });
  }
  const a = DB.active();
  box.hidden = !a;
  if (!a) return;
  box.title = `Working on ${a.t.id}: ${a.t.title}. Click to open.`;
  box.innerHTML = `<span class="pulse"></span><span class="tkf-main"><span class="tid">${esc(a.t.id)}</span> <span class="tkf-t">${esc(a.t.title || 'Untitled')}</span><span class="tkf-time">${fmtDur(Date.now() - a.since)} this session</span></span>
    <button type="button" class="btn ghost sm icon" data-f="note" title="Add a note or attach something (Ctrl+K: “note”)" aria-label="Add note or attachment">${icon('plus', 14)}</button><button type="button" class="btn ghost sm icon" data-f="stop" title="Stop working" aria-label="Stop working">${icon('x', 14)}</button>`;
}
setInterval(renderFocus, 60000);

/* ---- expose + hook into palette / nav ---- */
DevHub.tasks = {
  all: () => DB.all(),
  stats: () => DB.stats(),
  urgency: t => DB.urgency(t),
  fmtDue,
  statusName,
  active: () => {
    const a = DB.active();
    return a && a.t;
  },
  // attach text from another tool to the current ticket: DevHub.tasks.capture(text)
  capture: text => quickCapture(text),
  usingSnippet: sid => DB.ticketsUsingSnippet(sid),
  attachSnippet: (id, sid) => {
    if (DB.addResource(id, { kind: 'snippet', value: sid })) toast('Attached to ' + id);
  },
  search: q => {
    if (ui.search) ui.search(q);
    else {
      store.set('tasks-q', q);
      go('tasks');
    }
  },
  open: id => go('tasks', id),
  blockers: t => DB.openBlockers(t),
  ref: id => DB.ref(id),
};
function tasksPaletteSource(q) {
  const acts = [
    ...tasksHomePalette(q),
    {
      section: 'Actions',
      label: 'New ticket',
      icon: 'plus',
      kw: 'create add task issue',
      run: () => go('tasks', 'new'),
    },
  ];
  const a = DB.active();
  if (a)
    acts.unshift(
      {
        section: 'Working on ' + a.t.id,
        label: `Add a note to ${a.t.id}`,
        icon: 'note',
        kw: 'note log capture working current ticket attach context',
        run: () => quickCapture(),
      },
      {
        section: 'Working on ' + a.t.id,
        label: `Open ${a.t.id}  ${a.t.title || 'Untitled'}`,
        icon: 'tasks',
        kw: 'working current ticket open',
        run: () => go('tasks', a.t.id),
      },
      {
        section: 'Working on ' + a.t.id,
        label: `Copy ${a.t.id} context as Markdown`,
        icon: 'copy',
        kw: 'copy context markdown ai handover summary',
        run: () => copyContext(a.t, 'md'),
      },
      {
        section: 'Working on ' + a.t.id,
        label: `Stop working on ${a.t.id}`,
        icon: 'x',
        kw: 'stop working timer pause',
        run: () => {
          DB.stopWork();
          ui.refresh();
        },
      },
    );
  if (!q) return acts;
  return acts.concat(
    DB.all()
      .filter(t => !t.archived)
      .map(t => ({
        section: 'Tickets',
        label: `${t.id}  ${t.title || 'Untitled'}`,
        hint: statusName(t.status),
        icon: 'tasks',
        searchOnly: true,
        kw: t.tags.join(' ') + ' ' + t.people.join(' ') + ' ' + t.desc.slice(0, 200),
        run: () => go('tasks', t.id),
      })),
  );
}
DB.load();
const updateCount = () => DevHub.setNavCount('tasks', DB.stats().open);
DB.listeners.add(updateCount);
DB.listeners.add(renderFocus);
DevHub.hooks.navCounts.push(updateCount);
// reload when tasks change from outside: the data file, an imported backup, or another tab
data.on('tasks', ({ external }) => {
  if (external) {
    DB.load();
    updateCount();
    renderFocus();
    ui.refresh();
  }
});
dataFile.onChange(() => ui.refresh());
DB.afterUndo = () => ui.refresh();
renderFocus();
