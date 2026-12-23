/* =============================================================================
   TASKS: tickets, board, list, work log, backups
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './tasks.css';

import { exportBackup, importBackup, statusHTML, lastBackup } from '../../core/storage-ui.js';
import { DB, ROLES, ROLE_LABELS, PRI, statusName, LINKS, fmtDur } from './db.js';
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

const initials = name =>
  String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0].toUpperCase())
    .join('') || '?';

function renderTagsCompact(tags, maxVisible = 2) {
  if (!tags || !tags.length) return '';
  const shown = tags.slice(0, maxVisible);
  const extra = tags.length - shown.length;
  const tip = `Tags: ${tags.map(g => '#' + g).join(', ')}`;
  return `<div class="tag-strip" tabindex="0" title="${esc(tip)}" aria-label="${esc(tip)}">${shown.map(g => `<span class="badge tag">#${esc(g)}</span>`).join('')}${extra > 0 ? `<span class="tag-more">+${extra}</span>` : ''}</div>`;
}

function renderAvatarsCompact(people, maxVisible = 3) {
  if (!people || !people.length) return '';
  const shown = people.slice(0, maxVisible);
  const extra = people.length - shown.length;
  const tip = `People: ${people.join(', ')}`;
  return `<div class="avatar-stack" role="img" title="${esc(tip)}" aria-label="${esc(tip)}">${shown.map(p => `<span class="avatar-chip">${esc(initials(p))}</span>`).join('')}${extra > 0 ? `<span class="avatar-chip more">+${extra}</span>` : ''}</div>`;
}

// True when `t` shows in the subtask tray of a ticket that has its own card. The tray leaves out archived
// tickets (and all that is under them) unless they are shown, so an archived ticket breaks the chain.
export function hasVisibleAncestor(t, visibleIds, showArchived) {
  let cur = DB.parentOf(t);
  let depth = 0;
  while (cur && depth < 50) {
    if (visibleIds.has(cur.id)) return true;
    if (cur.archived && !showArchived) return false;
    cur = DB.parentOf(cur);
    depth++;
  }
  return false;
}

function cardHTML(t, opts = {}) {
  const { nest = false, expanded = false, subs = [], isOrphan = false, showArchived = false } = opts;
  const today = todayStr();
  const dt = taskCount(t.desc),
    clTotal = t.checklist.length + dt.total,
    clDone = t.checklist.filter(c => c.done).length + dt.done;
  const notes = t.log.filter(l => l.kind === 'note').length;
  const isDone = DB.isDone(t);
  const blockers = isDone ? [] : DB.openBlockers(t),
    parent = DB.parentOf(t);
  const others =
    t.links.filter(l => l.type !== 'parent' && l.type !== 'child' && l.type !== 'blocked-by').length +
    t.resources.length;
  const a = DB.active(),
    working = a && a.t === t;
  const due = t.due
    ? `<span class="due ${!isDone && t.due < today ? 'over' : !isDone && t.due === today ? 'today' : ''}">${icon('cal', 12)} ${esc(fmtDue(t.due))}</span>`
    : '';
  const subDone = subs.filter(s => DB.isDone(s)).length;
  const meta =
    (blockers.length
      ? `<span class="meta-i blk" title="Blocked by ${esc(blockers.map(b => b.id + ' ' + b.title).join(', '))}">${icon('lock', 12)} ${esc(blockers.map(b => b.id).join(', '))}</span>`
      : '') +
    due +
    (!nest && subs.length
      ? `<span class="meta-i" title="Subtasks done">${icon('tree', 12)} ${subDone}/${subs.length}</span>`
      : '') +
    (clTotal ? `<span class="meta-i" title="Checklist">${icon('checklist', 12)} ${clDone}/${clTotal}</span>` : '') +
    (others ? `<span class="meta-i" title="Links and context">${icon('link', 12)} ${others}</span>` : '') +
    (notes ? `<span class="meta-i" title="Notes">${icon('note', 12)} ${notes}</span>` : '');
  const hasFoot = t.tags.length || t.people.length;
  const cols = DB.columns();
  const renderSubRows = (list, depth = 0, seen = new Set()) => {
    const out = [];
    list.forEach(sub => {
      if (seen.has(sub.id)) return;
      seen.add(sub.id);
      const subIsDone = DB.isDone(sub);
      const subRole = DB.roleOf(sub);
      const indentCls = depth > 0 ? ' sub-nested' : '';
      out.push(`<div class="sub-row${subIsDone ? ' is-done' : ''}${indentCls}" data-sub-id="${esc(sub.id)}" data-sub-depth="${depth}">
        <button type="button" class="sub-row-open" data-open="${esc(sub.id)}"><span class="tid">${esc(sub.id)}</span><span class="sub-row-t">${sub.title ? esc(sub.title) : '<span class="faint">Untitled</span>'}</span></button>
        <div class="sub-row-meta">
          <span class="sub-status-pill" title="Change ${esc(sub.id)} status"><span class="sdot s-${esc(sub.status)} sr-${esc(subRole)}"></span><select class="sub-status" data-sub-status="${esc(sub.id)}" aria-label="Status for ${esc(sub.id)}">${cols.map(c => `<option value="${esc(c.id)}"${c.id === sub.status ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select><span class="sub-status-chev" aria-hidden="true">${icon('chevron-down', 12)}</span></span>
          ${renderAvatarsCompact(sub.people, sub.people.length > 2 ? 1 : 2)}
        </div>
      </div>`);
      const kids = DB.subtasks(sub).filter(x => showArchived || !x.archived);
      if (kids.length && depth < 10) {
        out.push(...renderSubRows(kids, depth + 1, seen));
      }
    });
    return out;
  };
  const subTray = nest && subs.length && expanded ? `<div class="sub-tray">${renderSubRows(subs).join('')}</div>` : '';
  const priBadge = t.priority <= 2 ? `<span class="pri-badge">${PRI[t.priority]}</span>` : '';
  const subToggle =
    nest && subs.length
      ? `<button type="button" class="sub-toggle" data-toggle-sub="${esc(t.id)}" aria-expanded="${expanded}" title="${expanded ? 'Collapse' : 'Expand'} subtasks">${expanded ? '▾' : '▸'} ${subDone}/${subs.length}</button>`
      : '';
  const parentChip =
    parent && (isOrphan || !nest)
      ? `<span class="card-parent" title="Subtask of ${esc(parent.id)}: ${esc(parent.title)}">↳ ${esc(parent.id)}</span>`
      : '';
  return `<article class="card pr-${t.priority}${t.archived ? ' archived' : ''}${isDone ? ' is-done' : ''}${working ? ' is-working' : ''}${blockers.length ? ' is-blocked' : ''}" draggable="true" data-id="${esc(t.id)}">
    <div class="card-top"><span class="pdot" aria-hidden="true"></span><span class="tid">${esc(t.id)}</span>${parentChip}${working ? '<span class="card-working"><span class="pulse"></span>Working</span>' : ''}<span class="spacer"></span>${priBadge}${subToggle}</div>
    <div class="card-title"><button type="button" class="card-open" data-open="${esc(t.id)}">${t.title ? esc(t.title) : '<span class="faint">Untitled</span>'}</button></div>
    ${meta ? `<div class="card-meta">${meta}</div>` : ''}
    ${hasFoot ? `<div class="card-foot">${renderTagsCompact(t.tags, t.people.length ? 1 : 2) || '<span></span>'}${renderAvatarsCompact(t.people, 3)}</div>` : ''}
    ${nest && subs.length ? `<div class="sub-prog" aria-hidden="true"><i style="width:${Math.round((subDone / subs.length) * 100)}%"></i></div>` : ''}
    ${subTray}
  </article>`;
}

function listBadges(t, opts = {}) {
  const { nest = false, isChild = false, isOrphan = false, subs = [] } = opts;
  const b = DB.isDone(t) ? [] : DB.openBlockers(t),
    p = DB.parentOf(t);
  return (
    (p && (isOrphan || (!nest && !isChild))
      ? ` <span class="faint mono" style="font-size:11px">↳ ${esc(p.id)}</span>`
      : '') +
    (b.length ? ` <span class="meta-i blk">${icon('lock', 12)} ${esc(b.map(x => x.id).join(', '))}</span>` : '') +
    (subs.length
      ? ` <span class="meta-i">${icon('tree', 12)} ${subs.filter(s => DB.isDone(s)).length}/${subs.length}</span>`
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
    if (lw === 'is:blocked') tests.push(t => DB.roleOf(t) === 'blocked' || DB.openBlockers(t).length > 0);
    else if (lw === 'is:working' || lw === 'is:active')
      tests.push(t => {
        const a = DB.active();
        return a && a.t === t;
      });
    else if (lw === 'is:open') tests.push(t => !DB.isDone(t));
    else if (lw === 'is:done') tests.push(t => DB.isDone(t));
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
      { view: 'board', pri: '', tag: '', archived: false, nest: true, expanded: {}, sortKey: 'updated', sortDir: -1 },
      store.get('tasks-ui', {}),
    );
    if (!U.expanded || typeof U.expanded !== 'object') U.expanded = {};
    let viewMode = 'main';
    let pendingDelCol = null;
    U.q = store.get('tasks-q', '');
    store.del('tasks-q');
    const saveUI = () =>
      store.set('tasks-ui', {
        view: U.view,
        pri: U.pri,
        tag: U.tag,
        archived: U.archived,
        nest: U.nest,
        expanded: U.expanded,
        sortKey: U.sortKey,
        sortDir: U.sortDir,
      });

    ctx.actions.innerHTML = `<span id="tk-storage"></span><button class="btn primary" id="tk-new">${icon('plus')} New ticket <span class="kbd">N</span></button>`;
    el.innerHTML = `<div id="tk-banner"></div>
      <div class="toolbar" id="tk-toolbar">
        <div class="dh-search" style="--search-w:190px;--search-w-open:340px">${icon('search', 15)}<input class="input" id="tk-q" placeholder="Search tickets…" aria-label="Search tickets" spellcheck="false" autocomplete="off"></div>
        <select class="input" id="tk-pri" aria-label="Filter by priority"><option value="">All priorities</option>${Object.entries(
          PRI,
        )
          .map(([k, v]) => `<option value="${k}">${v}</option>`)
          .join('')}</select>
        <select class="input" id="tk-tag" aria-label="Filter by tag"></select>
        <div class="spacer"></div>
        <div class="seg" id="tk-view"><button data-v="board">Board</button><button data-v="list">List</button></div>
        <div class="menu-wrap"><button type="button" class="btn icon" id="tk-menu" title="More options" aria-label="More options" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button><div class="menu" id="tk-menu-pop" role="menu" hidden></div></div>
      </div>
      <div id="tk-body"></div>`;
    const body = $('#tk-body', el);
    $('#tk-pri', el).value = U.pri;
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
      const cols = DB.columns();
      const tasks = filtered();
      const visibleIds = new Set(tasks.map(t => t.id));
      const none = !DB.all().length;
      body.innerHTML =
        (none
          ? `<div class="empty-hint">No tickets yet. Press <span class="kbd">N</span> or type into <b>+ Add ticket</b> under any column. Drag cards between columns to change status.</div>`
          : '') +
        `<div class="board-wrap"><div class="board" style="--cols:${cols.length}">${cols
          .map(s => {
            const items = tasks
              .filter(t => {
                if (t.status !== s.id) return false;
                if (U.nest && hasVisibleAncestor(t, visibleIds, U.archived)) return false;
                return true;
              })
              .sort((a, b) => a.order - b.order);
            return `<section class="col" data-status="${esc(s.id)}"><header class="col-head"><span class="sdot s-${esc(s.id)} sr-${esc(s.role)}"></span>${esc(s.name)}<span class="col-count">${items.length}</span></header>
            <div class="col-body">${items
              .map(t => {
                const p = DB.parentOf(t);
                const isOrphan = !!(p && !visibleIds.has(p.id));
                const subs = DB.subtasks(t).filter(x => U.archived || !x.archived);
                return cardHTML(t, {
                  nest: U.nest,
                  expanded: !!U.expanded[t.id],
                  subs,
                  isOrphan,
                  showArchived: U.archived,
                });
              })
              .join('')}</div>
            <form class="quick-add"><input class="input sm" placeholder="+ Add ticket" aria-label="Add ticket to ${esc(s.name)}" maxlength="300"></form></section>`;
          })
          .join('')}</div></div>`;
    }
    const SORT = {
      id: t => parseInt(t.id.split('-').pop(), 10) || 0,
      title: t => t.title.toLowerCase(),
      status: t => DB.columns().findIndex(s => s.id === t.status),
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
      const allFiltered = filtered();
      const visibleIds = new Set(allFiltered.map(t => t.id));
      const sorted = allFiltered.slice().sort((a, b) => {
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
      const rowHTML = (t, depth, isOrphan) => {
        const isChild = depth > 0;
        const subs = DB.subtasks(t).filter(x => U.archived || !x.archived);
        const isDone = DB.isDone(t);
        const isExp = !!U.expanded[t.id];
        const chev =
          U.nest && subs.length
            ? `<button type="button" class="tree-chev" data-toggle-sub="${esc(t.id)}" aria-expanded="${isExp}" aria-label="${isExp ? 'Collapse' : 'Expand'} subtasks">${isExp ? '▾' : '▸'}</button>`
            : U.nest && !isChild
              ? '<span class="tree-chev-spacer" aria-hidden="true"></span>'
              : '';
        const conn = isChild
          ? `<span class="tree-conn" aria-hidden="true" style="margin-left:${Math.min(depth, 5) * 14}px"></span>`
          : '';
        return `<tr data-id="${esc(t.id)}" class="pr-${t.priority}${t.archived ? ' archived' : ''}${isChild ? ' sub-list-row' : ''}" ${t.archived ? 'style="opacity:.55"' : ''}>
        <td class="tid">${esc(t.id)}</td><td class="t-title"><div class="t-title-cell">${conn}${chev}<button type="button" class="t-title-btn">${t.title ? esc(t.title) : '<span class="faint">Untitled</span>'}</button>${listBadges(t, { nest: U.nest, isChild, isOrphan, subs })}</div></td>
        <td class="cell-nowrap"><span class="row" style="gap:6px;flex-wrap:nowrap"><span class="sdot s-${esc(t.status)} sr-${esc(DB.roleOf(t))}"></span>${esc(statusName(t.status))}</span></td>
        <td class="cell-nowrap"><span class="pdot"></span>${PRI[t.priority]}</td>
        <td class="cell-nowrap">${t.due ? `<span class="due ${!isDone && t.due < today ? 'over' : !isDone && t.due === today ? 'today' : ''}">${esc(fmtDue(t.due))}</span>` : '<span class="faint">·</span>'}</td>
        <td>${t.people.length ? renderAvatarsCompact(t.people, 3) : '<span class="faint">·</span>'}</td>
        <td>${t.tags.length ? renderTagsCompact(t.tags, 2) : ''}</td>
        <td class="muted" style="white-space:nowrap">${esc(DevHub.relTime(t.updated))}</td></tr>`;
      };
      const rows = [];
      const seen = new Set();
      const emitTree = (t, depth, isOrphan) => {
        if (seen.has(t.id)) return;
        seen.add(t.id);
        rows.push(rowHTML(t, depth, isOrphan));
        if (U.nest && U.expanded[t.id]) {
          DB.subtasks(t)
            .filter(x => U.archived || !x.archived)
            .forEach(sub => emitTree(sub, depth + 1, false));
        }
      };
      sorted.forEach(t => {
        const p = DB.parentOf(t);
        const isOrphan = !!(p && !visibleIds.has(p.id));
        if (U.nest && p && visibleIds.has(p.id)) return;
        emitTree(t, 0, isOrphan);
      });
      body.innerHTML = rows.length
        ? `<div class="list-scroll"><table class="list"><thead><tr>${cols.map(([c, n]) => `<th data-k="${c}" aria-sort="${c === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="th-sort">${n}${c === k ? (dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
        : `<div class="empty-hint">${DB.all().length ? 'No tickets match these filters.' : 'No tickets yet. Press <span class="kbd">N</span> to create one.'}</div>`;
    }
    function renderColumns() {
      const cols = DB.columns();
      const tasks = DB.all();
      const firstByRole = r => cols.find(c => c.role === r);
      const allByRole = r => cols.filter(c => c.role === r).map(c => c.name);
      const summary = [
        ['New ticket default', 'todo', (firstByRole('todo') || cols[0]).name],
        ['Start working', 'active', (firstByRole('active') || cols[0]).name],
        ['Standup Blocked', 'blocked', allByRole('blocked').join(', ') || 'None'],
        ['Standup Done & Archive', 'done', allByRole('done').join(', ') || 'None'],
        ['Up Next excluded', 'backlog', [...allByRole('backlog'), ...allByRole('done')].join(', ') || 'None'],
      ];
      body.innerHTML = `<div class="col-mgr">
        <div class="col-mgr-head">
          <button type="button" class="btn ghost sm" id="col-back">← Back</button>
          <div class="col-mgr-title">
            <h3>Workflow Columns</h3>
            <p class="muted">Add, rename, reorder, or delete columns. Roles drive Standup, Up Next, Start working, and Archive done.</p>
          </div>
          <div class="spacer"></div>
          <button type="button" class="btn ghost sm" id="col-reset">Reset defaults</button>
        </div>
        <div class="col-mgr-list">
          <div class="col-mgr-row col-mgr-labels"><span>Order</span><span>Column name</span><span>Workflow role</span><span style="text-align:right">Tickets</span><span style="text-align:right">Action</span></div>
          ${cols
            .map((c, idx) => {
              const count = tasks.filter(t => t.status === c.id).length;
              const targets = cols.filter(x => x.id !== c.id);
              const defaultTarget =
                targets.find(x => x.role === c.role) || targets.find(x => x.role === 'todo') || targets[0];
              const migrate =
                pendingDelCol === c.id && count > 0
                  ? `<div class="col-mgr-migrate">
                      <span>Move <b>${count}</b> ticket${count === 1 ? '' : 's'} to</span>
                      <select class="input sm" id="col-mig-target" aria-label="Migration destination column">${targets.map(x => `<option value="${esc(x.id)}"${defaultTarget && x.id === defaultTarget.id ? ' selected' : ''}>${esc(x.name)} (${esc(ROLE_LABELS[x.role])})</option>`).join('')}</select>
                      <span>and delete “${esc(c.name)}”?</span>
                      <span class="spacer"></span>
                      <button type="button" class="btn sm" data-col-cancel="${esc(c.id)}">Cancel</button>
                      <button type="button" class="btn sm danger" data-col-confirm="${esc(c.id)}">Move &amp; delete</button>
                    </div>`
                  : '';
              return `<div class="col-mgr-row">
                <div class="col-mgr-order">
                  <button type="button" class="btn ghost sm icon" data-col-up="${esc(c.id)}" ${idx === 0 ? 'disabled' : ''} title="Move up" aria-label="Move ${esc(c.name)} up">↑</button>
                  <button type="button" class="btn ghost sm icon" data-col-down="${esc(c.id)}" ${idx === cols.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move ${esc(c.name)} down">↓</button>
                </div>
                <div class="col-mgr-name"><span class="sdot sr-${esc(c.role)}"></span><input class="input sm" value="${esc(c.name)}" data-col-name="${esc(c.id)}" maxlength="32" aria-label="Column name for ${esc(c.name)}"></div>
                <select class="input sm" data-col-role="${esc(c.id)}" aria-label="Workflow role for ${esc(c.name)}">${ROLES.map(r => `<option value="${r}"${c.role === r ? ' selected' : ''}>${ROLE_LABELS[r]}</option>`).join('')}</select>
                <span class="muted mono col-mgr-count">${count}</span>
                <div class="col-mgr-act"><button type="button" class="btn sm danger" data-col-del="${esc(c.id)}" ${cols.length <= 1 ? 'disabled' : ''}>Delete</button></div>
                ${migrate}
              </div>`;
            })
            .join('')}
        </div>
        <form class="col-mgr-add" id="col-add-form">
          <label class="col-mgr-add-lbl" for="col-new-name">+ Add column</label>
          <input class="input sm" id="col-new-name" placeholder="e.g. In review" maxlength="32" required>
          <select class="input sm" id="col-new-role" aria-label="New column workflow role">${ROLES.map(r => `<option value="${r}"${r === 'active' ? ' selected' : ''}>${ROLE_LABELS[r]}</option>`).join('')}</select>
          <button type="submit" class="btn sm primary">Add column</button>
        </form>
        <div class="col-role-box">
          <div class="lbl">Workflow role mapping</div>
          <div class="col-role-grid">${summary.map(([lbl, r, val]) => `<div class="col-role-cell"><div class="col-role-k"><span class="sdot sr-${r}"></span>${esc(lbl)}</div><div class="col-role-v" title="${esc(val)}">${esc(val)}</div></div>`).join('')}</div>
        </div>
      </div>`;
    }
    function refresh() {
      renderTags();
      const tb = $('#tk-toolbar', el);
      if (tb) tb.hidden = viewMode === 'columns';
      $$('#tk-view button', el).forEach(b => b.classList.toggle('on', b.dataset.v === U.view));
      if (viewMode === 'columns') renderColumns();
      else U.view === 'board' ? renderBoard() : renderList();
      renderStorage();
    }
    ui.refresh = refresh;
    ui.search = q => {
      viewMode = 'main';
      pendingDelCol = null;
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
    $('#tk-view', el).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      U.view = b.dataset.v;
      viewMode = 'main';
      saveUI();
      refresh();
    });
    $('#tk-new').addEventListener('click', () => newTicket());

    /* data & view options menu */
    let pointerDown = false;
    el.addEventListener('pointerdown', () => (pointerDown = true), true);
    for (const ev of ['pointerup', 'pointercancel']) el.addEventListener(ev, () => (pointerDown = false), true);
    // Rebuild, then give focus back to the matching control.
    const keepingFocus = fn => () => {
      // The list is rebuilt in the same order, so the position finds the same control again.
      const list = () => $$('button, input, select, textarea, a[href], [tabindex]', el);
      const at = list().indexOf(document.activeElement);
      fn();
      // Custom selects are swapped in just after the render, so count once they are there.
      if (at >= 0) setTimeout(() => list()[at]?.focus(), 30);
    };
    const afterPointer = fn => {
      // Wait a tick, so a Tab has moved focus before we look at where it is.
      if (!pointerDown) return void setTimeout(keepingFocus(fn));
      document.addEventListener('pointerup', () => setTimeout(keepingFocus(fn)), { once: true });
    };
    const menuBtn = $('#tk-menu', el);
    const pop = $('#tk-menu-pop', el);
    const setMenuOpen = open => {
      pop.hidden = !open;
      menuBtn.setAttribute('aria-expanded', String(open));
    };
    const menuItems = () => $$('[role="menuitem"], [role="menuitemcheckbox"]', pop);
    menuBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (!pop.hidden) {
        setMenuOpen(false);
        return;
      }
      const doneN = DB.all().filter(t => DB.isDone(t) && !t.archived).length;
      pop.innerHTML = `<button type="button" class="menu-check" id="tk-nest" role="menuitemcheckbox" aria-checked="${U.nest}" data-toggle-menu="nest"><span class="menu-chk-box" aria-hidden="true">${U.nest ? icon('check', 11) : ''}</span><span>Nest subtasks</span></button>
        <button type="button" class="menu-check" id="tk-arch" role="menuitemcheckbox" aria-checked="${U.archived}" data-toggle-menu="arch"><span class="menu-chk-box" aria-hidden="true">${U.archived ? icon('check', 11) : ''}</span><span>Show archived</span></button>
        <hr><button type="button" role="menuitem" data-a="columns">${icon('sliders')} Customize columns…</button>
        <hr><button type="button" role="menuitem" data-a="export">${icon('download')} Export backup (.json)</button>
        <button type="button" role="menuitem" data-a="import">${icon('upload')} Import backup…</button>
        <button type="button" role="menuitem" data-a="csv">${icon('table')} Export as CSV</button><hr>
        ${
          dataFile.supported
            ? dataFile.status === 'none'
              ? `<button type="button" role="menuitem" data-a="link">${icon('link')} Save to a file…</button><button type="button" role="menuitem" data-a="open">${icon('file')} Open existing data file…</button><div class="menu-note">Every change is then written to that file. Keep it in OneDrive, Dropbox or a git repo to sync between machines.</div>`
              : `<button type="button" role="menuitem" data-a="unlink">${icon('unlink')} Unlink ${esc(dataFile.name)}</button>`
            : `<div class="menu-note">Saving straight to a file needs Chrome or Edge. Use Export backup instead.</div>`
        }
        <hr><button type="button" role="menuitem" data-a="archive-done">${icon('archive')} Archive done tickets (${doneN})</button>
        <button type="button" role="menuitem" data-a="prefix">${icon('tag')} Ticket ID prefix: <b class="mono">${esc(DB.state.prefix)}</b></button>`;
      setMenuOpen(true);
      menuItems()[0]?.focus();
    });
    menuBtn.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !pop.hidden) {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
      }
    });
    pop.addEventListener('click', e => {
      const tog = e.target.closest('[data-toggle-menu]');
      if (!tog) return;
      e.stopPropagation();
      const which = tog.dataset.toggleMenu;
      if (which === 'nest') {
        U.nest = !U.nest;
        tog.setAttribute('aria-checked', String(U.nest));
        const box = $('.menu-chk-box', tog);
        if (box) box.innerHTML = U.nest ? icon('check', 11) : '';
      } else if (which === 'arch') {
        U.archived = !U.archived;
        tog.setAttribute('aria-checked', String(U.archived));
        const box = $('.menu-chk-box', tog);
        if (box) box.innerHTML = U.archived ? icon('check', 11) : '';
      }
      saveUI();
      refresh();
    });
    pop.addEventListener('keydown', e => {
      const list = menuItems();
      if (!list.length) return;
      const idx = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        list[(idx + 1 + list.length) % list.length].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        list[(idx - 1 + list.length) % list.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        list[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        list[list.length - 1].focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
        menuBtn.focus();
      }
    });
    const closeMenu = e => {
      if (!pop.hidden && !e.target.closest('#tk-menu-pop')) setMenuOpen(false);
    };
    document.addEventListener('click', closeMenu);
    el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      setMenuOpen(false);
      ({
        columns: () => {
          viewMode = 'columns';
          pendingDelCol = null;
          refresh();
        },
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
            if (DB.isDone(t) && !t.archived) {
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

    /* board / list / column manager interactions */
    body.addEventListener('click', e => {
      if (e.target.closest('#col-back')) {
        viewMode = 'main';
        pendingDelCol = null;
        return refresh();
      }
      if (e.target.closest('#col-reset')) {
        const doReset = () => {
          DB.checkpoint();
          DB.resetColumns();
          pendingDelCol = null;
          refresh();
          DB.offerUndo('Reset columns to defaults');
        };
        if (DevHub.confirmDialog) {
          DevHub.confirmDialog({
            title: 'Reset workflow columns?',
            message:
              'Restores the 5 default columns (Backlog, To do, In progress, Blocked, Done) and maps existing tickets by role.',
            confirmLabel: 'Reset defaults',
            onConfirm: doReset,
          });
        } else doReset();
        return;
      }
      const colUp = e.target.closest('[data-col-up]');
      if (colUp) {
        DB.checkpoint();
        const id = colUp.dataset.colUp;
        if (DB.moveColumn(id, -1)) {
          refresh();
          DB.offerUndo(`Moved column “${statusName(id)}” left`);
        }
        return;
      }
      const colDown = e.target.closest('[data-col-down]');
      if (colDown) {
        DB.checkpoint();
        const id = colDown.dataset.colDown;
        if (DB.moveColumn(id, 1)) {
          refresh();
          DB.offerUndo(`Moved column “${statusName(id)}” right`);
        }
        return;
      }
      const colDel = e.target.closest('[data-col-del]');
      if (colDel) {
        const id = colDel.dataset.colDel;
        const count = DB.all().filter(t => t.status === id).length;
        if (count > 0) {
          pendingDelCol = id;
          return refresh();
        }
        const name = statusName(id);
        DB.checkpoint();
        DB.removeColumn(id);
        pendingDelCol = null;
        refresh();
        DB.offerUndo(`Deleted column “${name}”`);
        return;
      }
      if (e.target.closest('[data-col-cancel]')) {
        pendingDelCol = null;
        return refresh();
      }
      const colConfirm = e.target.closest('[data-col-confirm]');
      if (colConfirm) {
        const id = colConfirm.dataset.colConfirm;
        const targetId = $('#col-mig-target', body)?.value;
        const name = statusName(id);
        const destName = targetId ? statusName(targetId) : '';
        DB.checkpoint();
        const moved = DB.removeColumn(id, targetId);
        pendingDelCol = null;
        refresh();
        DB.offerUndo(`Moved ${moved} ticket${moved === 1 ? '' : 's'} to ${destName} and deleted “${name}”`);
        return;
      }
      const subToggle = e.target.closest('[data-toggle-sub]');
      if (subToggle) {
        e.stopPropagation();
        const id = subToggle.dataset.toggleSub;
        U.expanded[id] = !U.expanded[id];
        saveUI();
        return refresh();
      }
      if (e.target.closest('.sub-status-pill, .sub-status')) {
        e.stopPropagation();
        return;
      }
      const subOpen = e.target.closest('[data-open]');
      if (subOpen && e.target.closest('.sub-tray')) {
        e.stopPropagation();
        return openTicket(subOpen.dataset.open);
      }
      if (e.target.closest('.sub-tray')) {
        e.stopPropagation();
        return;
      }
      const th = e.target.closest('th[data-k]');
      if (th) {
        const k = th.dataset.k;
        U.sortDir = U.sortKey === k ? -U.sortDir : k === 'updated' ? -1 : 1;
        U.sortKey = k;
        saveUI();
        renderList();
        $(`th[data-k="${k}"] .th-sort`, body)?.focus();
        return;
      }
      const c = e.target.closest('.card,tr[data-id]');
      if (c) openTicket(c.dataset.id);
    });
    body.addEventListener('change', e => {
      const subSel = e.target.closest('[data-sub-status]');
      if (subSel) {
        e.stopPropagation();
        DB.checkpoint();
        const id = subSel.dataset.subStatus;
        const next = subSel.value;
        DB.update(id, { status: next });
        refresh();
        DB.offerUndo(`Moved ${id} to ${statusName(next)}`);
        return;
      }
      const roleSel = e.target.closest('[data-col-role]');
      if (roleSel) {
        DB.checkpoint();
        const id = roleSel.dataset.colRole;
        const role = roleSel.value;
        DB.updateColumn(id, { role });
        refresh();
        DB.offerUndo(`Set “${statusName(id)}” role to ${ROLE_LABELS[role] || role}`);
        return;
      }
      const nameInp = e.target.closest('[data-col-name]');
      if (nameInp) {
        const id = nameInp.dataset.colName;
        const oldName = statusName(id);
        const nextName = nameInp.value.trim();
        if (nextName && nextName !== oldName) {
          DB.checkpoint();
          DB.updateColumn(id, { name: nextName });
          afterPointer(refresh);
          DB.offerUndo(`Renamed column “${oldName}” to “${nextName}”`);
          return;
        }
        return afterPointer(refresh);
      }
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
      if (e.target.id === 'col-add-form') {
        const nameInp = $('#col-new-name', e.target);
        const roleSel = $('#col-new-role', e.target);
        const name = nameInp.value.trim();
        if (!name) return;
        DB.checkpoint();
        const col = DB.addColumn({ name, role: roleSel.value });
        refresh();
        if (col) DB.offerUndo(`Added column “${col.name}”`);
        return;
      }
      const inp = $('input', e.target),
        title = inp.value.trim();
      if (!title) return;
      const status = e.target.closest('.col').dataset.status;
      const made = DB.create({ title, status });
      refresh();
      if (made && !filtered().some(t => t.id === made.id)) toast(`Added ${made.id}. The current filter hides it.`);
      const again = $(`.col[data-status="${status}"] .quick-add input`, body);
      if (again) again.focus();
    });
    // drag & drop
    let dragId = null;
    const ph = document.createElement('div');
    ph.className = 'ph';
    const afterEl = (list, y) =>
      $$(':scope > .card:not(.dragging)', list).find(c => {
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
      $$(':scope > .card, :scope > .ph', $('.col-body', col)).forEach(n => {
        if (n === ph) finalIds.push(dragId);
        else if (n.dataset.id !== dragId) finalIds.push(n.dataset.id);
      });
      const t = DB.get(dragId),
        status = col.dataset.status;
      // Cards hidden by a filter keep their place: move only the dragged card.
      const full = DB.all()
        .filter(x => x.status === status && x.id !== dragId)
        .sort((a, b) => a.order - b.order)
        .map(x => x.id);
      const at = finalIds.indexOf(dragId);
      let pos = full.length;
      if (at > 0) pos = full.indexOf(finalIds[at - 1]) + 1;
      else if (finalIds.length > 1) pos = full.indexOf(finalIds[at + 1]);
      full.splice(pos, 0, dragId);
      full.forEach((id, i) => {
        const x = DB.get(id);
        if (x) x.order = i;
      });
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
        viewMode = 'main';
        pendingDelCol = null;
        saveUI();
        refresh();
      } else if (e.key === 'l') {
        U.view = 'list';
        viewMode = 'main';
        pendingDelCol = null;
        saveUI();
        refresh();
      } else if (e.key === 'Escape' && viewMode === 'columns' && pop.hidden && !modalStack.length) {
        viewMode = 'main';
        pendingDelCol = null;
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
let captureDraft = { id: '', text: '' }; // a quick note closed before it was added
function quickCapture(prefill) {
  const a = DB.active();
  if (!a) return toast('Start working on a ticket first', 'error');
  const t = a.t;
  let ed = null;
  const m = modal({
    cls: 'qc-modal',
    onClose() {
      captureDraft = { id: t.id, text: ed && ed.value.trim() ? ed.value : '' };
    },
  });
  m.box.innerHTML = `<div class="qc"><div class="row" style="gap:8px;margin-bottom:10px"><span class="pulse"></span><b class="tid" style="font-size:12.5px">${esc(t.id)}</b><b class="qc-t">${esc(t.title || 'Untitled')}</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <div id="qc-ed"></div>
    <div class="row" style="margin-top:10px;gap:6px"><span class="faint" style="font-size:12px">Ctrl+Enter adds it as a note</span><div class="spacer"></div>
      <button class="btn sm" id="qc-res">${icon('layers', 14)} Attach to context</button><button class="btn sm primary" id="qc-note">Add note</button></div></div>`;
  const note = () => {
    const v = ed.value.trim();
    if (!v) return;
    t.log.push({ at: Date.now(), kind: 'note', text: v });
    DB.update(t.id, { log: t.log });
    ed.set('');
    m.close();
    toast('Note added to ' + t.id);
  };
  const kept = captureDraft.id === t.id ? captureDraft.text : '';
  ed = createEditor(
    $('#qc-ed', m.box),
    editorOpts({
      value: [kept, prefill].filter(Boolean).join('\n'),
      bar: 'always',
      minHeight: 70,
      placeholder: `Note for ${t.id}`,
      onSubmit: note,
    }),
  );
  $('#qc-note', m.box).onclick = note;
  $('#qc-res', m.box).onclick = () => {
    const v = ed.value.trim();
    if (!v) return;
    if (DB.addResource(t.id, { value: v })) {
      ed.set('');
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
  roleOf: t => DB.roleOf(t),
  isDone: t => DB.isDone(t),
  columns: () => DB.columns(),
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
