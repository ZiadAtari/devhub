/* =============================================================================
   TASKS: tickets, board, list, work log, backups
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './tasks.css';

import { exportBackup, importBackup, statusHTML, lastBackup } from '../../core/storage-ui.js';

const { $, $$, esc, icon, store, data, dataFile, toast, modal, download, go, todayStr, fmtDate } = DevHub;

// Edit these to change workflow columns / priorities.
const STATUSES = [
  { id: 'backlog', name: 'Backlog' },
  { id: 'todo', name: 'To do' },
  { id: 'doing', name: 'In progress' },
  { id: 'blocked', name: 'Blocked' },
  { id: 'done', name: 'Done' },
];
const PRI = { 1: 'Urgent', 2: 'High', 3: 'Normal', 4: 'Low' };
const statusName = id => (STATUSES.find(s => s.id === id) || { name: id }).name;
const fmtDue = due => new Date(due + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/* ---- data ---- */
const DB = {
  state: null, listeners: new Set(),
  normalize(s) {
    if (!s || !Array.isArray(s.tasks)) s = { app: 'devhub', version: 1, prefix: 'T', seq: 0, tasks: [], lastBackup: null, savedAt: 0 };
    s.prefix = s.prefix || 'T';
    s.tasks.forEach(t => {
      t.title = t.title || ''; t.desc = t.desc || ''; t.tags = Array.isArray(t.tags) ? t.tags : [];
      t.checklist = Array.isArray(t.checklist) ? t.checklist : []; t.log = Array.isArray(t.log) ? t.log : [];
      if (!STATUSES.some(x => x.id === t.status)) t.status = 'todo';
      t.priority = [1, 2, 3, 4].includes(+t.priority) ? +t.priority : 3;
      if (typeof t.order !== 'number') t.order = 0;
      t.created = t.created || Date.now(); t.updated = t.updated || t.created; t.due = t.due || ''; t.archived = !!t.archived;
    });
    const maxN = s.tasks.reduce((m, t) => Math.max(m, parseInt(String(t.id).split('-').pop(), 10) || 0), 0);
    s.seq = Math.max(s.seq || 0, maxN);
    return s;
  },
  load() { this.state = this.normalize(data.get('tasks', null)); },
  save() {
    this.state.savedAt = Date.now();
    data.set('tasks', this.state); // also written to the linked data file, if any
    this.listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  },
  all() { return this.state.tasks; },
  get(id) { return this.state.tasks.find(t => t.id === id); },
  create(f) {
    f = f || {};
    const now = Date.now(), status = f.status || 'todo';
    const col = this.state.tasks.filter(t => t.status === status).map(t => t.order);
    const t = {
      id: this.state.prefix + '-' + (++this.state.seq), title: '', desc: '', status, priority: 3, tags: [], due: '',
      checklist: [], log: [{ at: now, kind: 'event', text: 'Created' }], archived: false, created: now, updated: now,
      order: f.top ? Math.min(0, ...col) - 1 : Math.max(0, ...col) + 1,
    };
    ['title', 'priority', 'due', 'tags', 'desc'].forEach(k => { if (f[k] != null) t[k] = f[k]; });
    this.state.tasks.push(t); this.save(); return t;
  },
  update(id, patch) {
    const t = this.get(id); if (!t) return;
    if (patch.status && patch.status !== t.status) {
      t.log.push({ at: Date.now(), kind: 'event', text: `${statusName(t.status)} → ${statusName(patch.status)}` });
      if (patch.status === 'done') t.doneAt = Date.now();
    }
    if (patch.priority && +patch.priority !== t.priority) t.log.push({ at: Date.now(), kind: 'event', text: `Priority: ${PRI[t.priority]} → ${PRI[patch.priority]}` });
    Object.assign(t, patch); t.updated = Date.now(); this.save(); return t;
  },
  remove(id) { this.state.tasks = this.state.tasks.filter(t => t.id !== id); this.save(); },
  replace(s) { this.state = this.normalize(s); this.save(); },
  stats() {
    const today = todayStr(), open = this.state.tasks.filter(t => !t.archived && t.status !== 'done');
    return { open: open.length, doing: open.filter(t => t.status === 'doing').length, overdue: open.filter(t => t.due && t.due < today).length, today: open.filter(t => t.due === today).length };
  },
  urgency(t) { // lower = more urgent; used for "Up next"
    const today = todayStr();
    const dueScore = !t.due ? 50 : t.due < today ? 0 : t.due === today ? 5 : 20;
    return dueScore + t.priority * 10 + (t.status === 'doing' ? -15 : t.status === 'blocked' ? 8 : 0);
  },
};

/* Saving to a .json file, backups and imports live in core (src/core/storage.js, storage-ui.js). */

function exportCSV() {
  const cols = ['id', 'title', 'status', 'priority', 'due', 'tags', 'created', 'updated', 'description'];
  const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const rows = DB.all().filter(t => !t.archived).map(t => [t.id, t.title, statusName(t.status), PRI[t.priority], t.due, t.tags.join(', '), new Date(t.created).toISOString(), new Date(t.updated).toISOString(), t.desc].map(q).join(','));
  download(`devhub-tasks-${todayStr()}.csv`, '\ufeff' + [cols.join(','), ...rows].join('\r\n'), 'text/csv');
}

/* ---- view state + rendering (set while the Tasks view is mounted) ---- */
const ui = { refresh() {} };

function cardHTML(t) {
  const today = todayStr();
  const done = t.checklist.filter(c => c.done).length;
  const notes = t.log.filter(l => l.kind === 'note').length;
  const due = t.due ? `<span class="due ${t.status !== 'done' && t.due < today ? 'over' : t.status !== 'done' && t.due === today ? 'today' : ''}">${icon('cal', 12)} ${esc(fmtDue(t.due))}</span>` : '';
  const meta = t.tags.map(g => `<span class="tag">${esc(g)}</span>`).join('') + due
    + (t.checklist.length ? `<span class="meta-i">${icon('checklist', 12)} ${done}/${t.checklist.length}</span>` : '')
    + (notes ? `<span class="meta-i">${icon('note', 12)} ${notes}</span>` : '');
  return `<article class="card pr-${t.priority}${t.archived ? ' archived' : ''}${t.status === 'done' ? ' is-done' : ''}" draggable="true" data-id="${esc(t.id)}">
    <div class="card-top"><span class="tid">${esc(t.id)}</span>${t.priority <= 2 ? `<span class="pri-badge">${PRI[t.priority]}</span>` : ''}</div>
    <div class="card-title">${t.title ? esc(t.title) : '<span class="faint">Untitled</span>'}</div>
    ${meta ? `<div class="card-meta">${meta}</div>` : ''}
  </article>`;
}

function openTicket(id, isNew) {
  const t = DB.get(id); if (!t) return toast('Ticket ' + id + ' not found', 'error');
  const m = modal({
    onClose() {
      const empty = !t.title.trim() && !t.desc.trim() && !t.checklist.length && !t.log.some(l => l.kind === 'note');
      if (isNew && empty && DB.get(t.id)) DB.remove(t.id);
      ui.refresh();
    }
  });
  m.box.innerHTML = `<div class="tk">
    <div class="tk-head"><span class="tid" style="font-size:12.5px">${esc(t.id)}</span><span id="tk-arch-chip"></span><div class="spacer"></div>
      <button class="btn ghost sm icon" title="Copy ID and title" id="tk-copyid">${icon('copy', 14)}</button>
      <button class="btn ghost sm icon" data-close title="Close (Esc)">${icon('x')}</button></div>
    <input class="tk-title" placeholder="What needs to be done?" maxlength="300">
    <div class="tk-fields">
      <label>Status<select class="input sm" data-f="status">${STATUSES.map(s => `<option value="${s.id}">${s.name}</option>`).join('')}</select></label>
      <label>Priority<select class="input sm" data-f="priority">${Object.entries(PRI).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label>Due<input class="input sm" type="date" data-f="due"></label>
      <label>Tags<input class="input sm" data-f="tags" placeholder="api, bug, infra" list="tk-taglist"></label>
    </div>
    <datalist id="tk-taglist">${[...new Set(DB.all().flatMap(x => x.tags))].sort().map(g => `<option value="${esc(g)}">`).join('')}</datalist>
    <div class="lbl">Description</div>
    <textarea class="input tk-desc" placeholder="Context, links, acceptance criteria, commands…"></textarea>
    <div class="tk-sec"><div class="lbl">Checklist <span class="cl-progress"><div></div></span><span class="faint" id="cl-count" style="text-transform:none;letter-spacing:0"></span></div>
      <div id="cl-list"></div>
      <input class="input sm" id="cl-add" placeholder="+ Add a step and press Enter" style="width:100%;margin-top:4px"></div>
    <div class="tk-sec"><div class="lbl">Work log</div>
      <div class="note-add"><textarea class="input" id="note-in" rows="2" placeholder="What did you find or do? (Ctrl+Enter to add)"></textarea><button class="btn" id="note-btn">Add</button></div>
      <div id="log-list" style="margin-top:12px"></div></div>
    <div class="tk-foot"><span class="faint" id="tk-dates"></span><div class="spacer"></div>
      <button class="btn ghost sm" id="tk-archive">${icon('archive', 14)} <span></span></button>
      <button class="btn ghost sm danger" id="tk-delete">${icon('trash', 14)} Delete</button></div>
  </div>`;
  const B = m.box, title = $('.tk-title', B), desc = $('.tk-desc', B);
  const grow = () => { desc.style.height = 'auto'; desc.style.height = Math.min(480, Math.max(96, desc.scrollHeight + 2)) + 'px'; };
  title.value = t.title; desc.value = t.desc;
  $('[data-f=status]', B).value = t.status; $('[data-f=priority]', B).value = t.priority;
  $('[data-f=due]', B).value = t.due; $('[data-f=tags]', B).value = t.tags.join(', ');
  const upd = patch => { DB.update(t.id, patch); renderMeta(); };
  title.addEventListener('input', () => upd({ title: title.value }));
  title.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); desc.focus(); } });
  desc.addEventListener('input', () => { upd({ desc: desc.value }); grow(); });
  $('[data-f=status]', B).addEventListener('change', e => { upd({ status: e.target.value }); renderLog(); });
  $('[data-f=priority]', B).addEventListener('change', e => { upd({ priority: +e.target.value }); renderLog(); });
  $('[data-f=due]', B).addEventListener('change', e => upd({ due: e.target.value }));
  $('[data-f=tags]', B).addEventListener('change', e => {
    const tags = [...new Set(e.target.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];
    e.target.value = tags.join(', '); upd({ tags });
  });
  $('#tk-copyid', B).addEventListener('click', () => DevHub.copy(`${t.id}: ${t.title}`));

  function renderMeta() {
    $('#tk-dates', B).textContent = `Created ${fmtDate(t.created)} · Updated ${DevHub.relTime(t.updated)}`;
    $('#tk-archive span', B).textContent = t.archived ? 'Unarchive' : 'Archive';
    $('#tk-arch-chip', B).innerHTML = t.archived ? '<span class="chip">Archived</span>' : '';
  }
  function renderChecklist() {
    const done = t.checklist.filter(c => c.done).length;
    $('#cl-count', B).textContent = t.checklist.length ? `${done} of ${t.checklist.length}` : '';
    $('.cl-progress', B).style.display = t.checklist.length ? '' : 'none';
    $('.cl-progress div', B).style.width = (t.checklist.length ? done / t.checklist.length * 100 : 0) + '%';
    $('#cl-list', B).innerHTML = t.checklist.map((c, i) => `<div class="cl-item${c.done ? ' done' : ''}" data-i="${i}"><input type="checkbox" ${c.done ? 'checked' : ''}><input class="cl-text" value="${esc(c.text)}"><button class="btn ghost sm icon" title="Remove">${icon('x', 14)}</button></div>`).join('');
  }
  $('#cl-list', B).addEventListener('change', e => {
    const row = e.target.closest('.cl-item'); if (!row) return; const c = t.checklist[+row.dataset.i];
    if (e.target.type === 'checkbox') c.done = e.target.checked; else c.text = e.target.value;
    upd({ checklist: t.checklist }); renderChecklist();
  });
  $('#cl-list', B).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    t.checklist.splice(+b.closest('.cl-item').dataset.i, 1); upd({ checklist: t.checklist }); renderChecklist();
  });
  $('#cl-list', B).addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('cl-text')) { e.preventDefault(); e.target.blur(); } });
  $('#cl-add', B).addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    t.checklist.push({ text: e.target.value.trim(), done: false }); e.target.value = '';
    upd({ checklist: t.checklist }); renderChecklist();
  });

  function renderLog() {
    $('#log-list', B).innerHTML = t.log.map((l, i) => ({ l, i })).reverse().map(({ l, i }) => l.kind === 'note'
      ? `<div class="log note" data-i="${i}"><div class="log-meta">${esc(fmtDate(l.at))}<button class="btn ghost sm icon" title="Delete note">${icon('x', 13)}</button></div><div class="log-text">${esc(l.text)}</div></div>`
      : `<div class="log event"><div class="log-text">${esc(l.text)} <span class="faint">· ${esc(fmtDate(l.at))}</span></div></div>`).join('');
  }
  const addNote = () => {
    const v = $('#note-in', B).value.trim(); if (!v) return;
    t.log.push({ at: Date.now(), kind: 'note', text: v }); $('#note-in', B).value = '';
    upd({ log: t.log }); renderLog();
  };
  $('#note-btn', B).addEventListener('click', addNote);
  $('#note-in', B).addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); addNote(); } });
  $('#log-list', B).addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (!confirm('Delete this note?')) return;
    t.log.splice(+b.closest('.log').dataset.i, 1); upd({ log: t.log }); renderLog();
  });
  $('#tk-archive', B).addEventListener('click', () => { upd({ archived: !t.archived }); toast(t.archived ? 'Archived' : 'Unarchived'); m.close(); });
  $('#tk-delete', B).addEventListener('click', () => { if (confirm(`Delete ${t.id} permanently?`)) { DB.remove(t.id); m.close(); toast('Deleted ' + t.id); } });

  renderMeta(); renderChecklist(); renderLog();
  requestAnimationFrame(grow);
  if (isNew) title.focus();
}

function newTicket(fields) {
  const t = DB.create(Object.assign({ top: true }, fields || {}));
  ui.refresh(); openTicket(t.id, true);
}

/* ---- the Tasks tool ---- */
DevHub.register({
  id: 'tasks', order: 10, name: 'Tasks', group: 'Work', icon: 'tasks', desc: 'Tickets, board and work log',
  keywords: 'tickets kanban todo board issues jira',
  onArg(arg) { handleArg(arg); },
  render(el, ctx) {
    const U = Object.assign({ view: 'board', pri: '', tag: '', archived: false, sortKey: 'updated', sortDir: -1 }, store.get('tasks-ui', {}));
    U.q = '';
    const saveUI = () => store.set('tasks-ui', { view: U.view, pri: U.pri, tag: U.tag, archived: U.archived, sortKey: U.sortKey, sortDir: U.sortDir });

    ctx.actions.innerHTML = `<span id="tk-storage"></span><button class="btn primary" id="tk-new">${icon('plus')} New ticket <span class="kbd">N</span></button>`;
    el.innerHTML = `<div id="tk-banner"></div>
      <div class="toolbar">
        <div class="search">${icon('search', 15)}<input class="input" id="tk-q" placeholder="Search tickets…" spellcheck="false"></div>
        <select class="input" id="tk-pri"><option value="">All priorities</option>${Object.entries(PRI).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <select class="input" id="tk-tag"></select>
        <label class="check"><input type="checkbox" id="tk-arch"> Show archived</label>
        <div class="spacer"></div>
        <div class="seg" id="tk-view"><button data-v="board">Board</button><button data-v="list">List</button></div>
        <div class="menu-wrap"><button class="btn icon" id="tk-menu" title="Backup & data">${icon('more')}</button><div class="menu" id="tk-menu-pop" hidden></div></div>
      </div>
      <div id="tk-body"></div>`;
    const body = $('#tk-body', el);
    $('#tk-pri', el).value = U.pri; $('#tk-arch', el).checked = U.archived;

    function filtered() {
      const words = U.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
      return DB.all().filter(t => (U.archived || !t.archived) && (!U.pri || t.priority === +U.pri) && (!U.tag || t.tags.includes(U.tag))
        && (!words.length || words.every(w => (t.id + ' ' + t.title + ' ' + t.desc + ' ' + t.tags.join(' ')).toLowerCase().includes(w))));
    }
    function renderTags() {
      const tags = [...new Set(DB.all().flatMap(t => t.tags))].sort();
      if (U.tag && !tags.includes(U.tag)) U.tag = '';
      $('#tk-tag', el).innerHTML = `<option value="">All tags</option>` + tags.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
      $('#tk-tag', el).value = U.tag;
    }
    function renderStorage() {
      const st = $('#tk-storage'); if (!st) return;
      const f = dataFile;
      st.innerHTML = statusHTML(false);
      // backup reminder banner
      const ban = $('#tk-banner', el);
      const last = lastBackup(), snooze = store.get('backup-snooze', 0);
      const stale = !last || Date.now() - last > 7 * 864e5;
      if (f.status === 'none' && DB.all().length >= 3 && stale && Date.now() > snooze) {
        ban.innerHTML = `<div class="banner">${icon('alert')}<span>Your tickets are only stored in this browser${last ? `. Last backup was ${esc(DevHub.relTime(last))}` : ' and have never been backed up'}. If browser data is cleared, they're gone.</span><div class="spacer"></div>
          <button class="btn sm" data-a="export">${icon('download', 14)} Export backup</button>${f.supported ? `<button class="btn sm" data-a="link">${icon('link', 14)} Save to a file</button>` : ''}<button class="btn sm ghost" data-a="snooze">Later</button></div>`;
      } else ban.innerHTML = '';
    }
    function renderBoard() {
      const tasks = filtered();
      const none = !DB.all().length;
      body.innerHTML = (none ? `<div class="empty-hint">No tickets yet. Press <span class="kbd">N</span> or type into <b>+ Add ticket</b> under any column. Drag cards between columns to change status.</div>` : '')
        + `<div class="board-wrap"><div class="board">${STATUSES.map(s => {
          const items = tasks.filter(t => t.status === s.id).sort((a, b) => a.order - b.order);
          return `<section class="col" data-status="${s.id}"><header class="col-head"><span class="sdot s-${s.id}"></span>${s.name}<span class="col-count">${items.length}</span></header>
            <div class="col-body">${items.map(cardHTML).join('')}</div>
            <form class="quick-add"><input class="input sm" placeholder="+ Add ticket" maxlength="300"></form></section>`;
        }).join('')}</div></div>`;
    }
    const SORT = {
      id: t => parseInt(t.id.split('-').pop(), 10) || 0, title: t => t.title.toLowerCase(), status: t => STATUSES.findIndex(s => s.id === t.status),
      priority: t => t.priority, due: t => t.due || '9999', tags: t => t.tags.join(','), updated: t => t.updated,
    };
    function renderList() {
      const k = U.sortKey, dir = U.sortDir, f = SORT[k] || SORT.updated;
      const tasks = filtered().sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
      const today = todayStr();
      const cols = [['id', 'ID'], ['title', 'Title'], ['status', 'Status'], ['priority', 'Priority'], ['due', 'Due'], ['tags', 'Tags'], ['updated', 'Updated']];
      body.innerHTML = tasks.length ? `<table class="list"><thead><tr>${cols.map(([c, n]) => `<th data-k="${c}">${n}${c === k ? (dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead><tbody>${tasks.map(t => `<tr data-id="${esc(t.id)}" class="pr-${t.priority}${t.archived ? ' archived' : ''}" ${t.archived ? 'style="opacity:.55"' : ''}>
        <td class="tid">${esc(t.id)}</td><td class="t-title">${t.title ? esc(t.title) : '<span class="faint">Untitled</span>'}</td>
        <td><span class="row" style="gap:6px"><span class="sdot s-${t.status}"></span>${esc(statusName(t.status))}</span></td>
        <td><span class="pdot"></span>${PRI[t.priority]}</td>
        <td>${t.due ? `<span class="due ${t.status !== 'done' && t.due < today ? 'over' : t.status !== 'done' && t.due === today ? 'today' : ''}">${esc(fmtDue(t.due))}</span>` : '<span class="faint">·</span>'}</td>
        <td>${t.tags.map(g => `<span class="tag">${esc(g)}</span>`).join(' ')}</td>
        <td class="muted" style="white-space:nowrap">${esc(DevHub.relTime(t.updated))}</td></tr>`).join('')}</tbody></table>`
        : `<div class="empty-hint">${DB.all().length ? 'No tickets match these filters.' : 'No tickets yet. Press <span class="kbd">N</span> to create one.'}</div>`;
    }
    function refresh() {
      renderTags();
      $$('#tk-view button', el).forEach(b => b.classList.toggle('on', b.dataset.v === U.view));
      U.view === 'board' ? renderBoard() : renderList();
      renderStorage();
    }
    ui.refresh = refresh;

    /* toolbar events */
    $('#tk-q', el).addEventListener('input', DevHub.debounce(e => { U.q = e.target.value; U.view === 'board' ? renderBoard() : renderList(); }, 80));
    $('#tk-q', el).addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); e.target.value = ''; U.q = ''; refresh(); } });
    $('#tk-pri', el).addEventListener('change', e => { U.pri = e.target.value; saveUI(); refresh(); });
    $('#tk-tag', el).addEventListener('change', e => { U.tag = e.target.value; saveUI(); refresh(); });
    $('#tk-arch', el).addEventListener('change', e => { U.archived = e.target.checked; saveUI(); refresh(); });
    $('#tk-view', el).addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; U.view = b.dataset.v; saveUI(); refresh(); });
    $('#tk-new').addEventListener('click', () => newTicket());

    /* data menu */
    const pop = $('#tk-menu-pop', el);
    $('#tk-menu', el).addEventListener('click', e => {
      e.stopPropagation();
      if (!pop.hidden) { pop.hidden = true; return; }
      const doneN = DB.all().filter(t => t.status === 'done' && !t.archived).length;
      pop.innerHTML = `<button data-a="export">${icon('download')} Export backup (.json)</button>
        <button data-a="import">${icon('upload')} Import backup…</button>
        <button data-a="csv">${icon('table')} Export as CSV</button><hr>
        ${dataFile.supported ? (dataFile.status === 'none'
          ? `<button data-a="link">${icon('link')} Save to a file…</button><button data-a="open">${icon('file')} Open existing data file…</button><div class="menu-note">Every change is then written to that file. Keep it in OneDrive, Dropbox or a git repo to sync between machines.</div>`
          : `<button data-a="unlink">${icon('unlink')} Unlink ${esc(dataFile.name)}</button>`) : `<div class="menu-note">Saving straight to a file needs Chrome or Edge. Use Export backup instead.</div>`}
        <hr><button data-a="archive-done">${icon('archive')} Archive done tickets (${doneN})</button>
        <button data-a="prefix">${icon('tag')} Ticket ID prefix: <b class="mono">${esc(DB.state.prefix)}</b></button>`;
      pop.hidden = false;
    });
    const closeMenu = e => { if (!pop.hidden && !e.target.closest('#tk-menu-pop')) pop.hidden = true; };
    document.addEventListener('click', closeMenu);
    el.addEventListener('click', e => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      pop.hidden = true;
      ({
        export: exportBackup, import: importBackup, csv: exportCSV,
        link: () => dataFile.link(), open: () => dataFile.openExisting(), unlink: () => dataFile.unlink(),
        snooze: () => { store.set('backup-snooze', Date.now() + 3 * 864e5); refresh(); },
        'archive-done': () => { let n = 0; DB.all().forEach(t => { if (t.status === 'done' && !t.archived) { t.archived = true; n++; } }); DB.save(); refresh(); toast(`Archived ${n} ticket${n === 1 ? '' : 's'}`); },
        prefix: () => { const p = prompt('Prefix for new ticket IDs (letters/digits, e.g. T, OPS, BUG):', DB.state.prefix); if (p == null) return; const c = p.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!c) return toast('Prefix must contain letters or digits', 'error'); DB.state.prefix = c; DB.save(); toast('New tickets will be ' + c + '-' + (DB.state.seq + 1)); },
      })[a.dataset.a]();
    });

    /* board / list interactions */
    body.addEventListener('click', e => {
      const th = e.target.closest('th[data-k]');
      if (th) { const k = th.dataset.k; U.sortDir = U.sortKey === k ? -U.sortDir : (k === 'updated' ? -1 : 1); U.sortKey = k; saveUI(); return renderList(); }
      const c = e.target.closest('.card,tr[data-id]'); if (c) openTicket(c.dataset.id);
    });
    body.addEventListener('submit', e => {
      e.preventDefault();
      const inp = $('input', e.target), title = inp.value.trim(); if (!title) return;
      const status = e.target.closest('.col').dataset.status;
      DB.create({ title, status }); refresh();
      const again = $(`.col[data-status="${status}"] .quick-add input`, body); if (again) again.focus();
    });
    // drag & drop
    let dragId = null; const ph = document.createElement('div'); ph.className = 'ph';
    const afterEl = (list, y) => $$('.card:not(.dragging)', list).find(c => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
    body.addEventListener('dragstart', e => { const c = e.target.closest('.card'); if (!c) return; dragId = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); requestAnimationFrame(() => c.classList.add('dragging')); });
    body.addEventListener('dragend', () => { $$('.dragging,.drag-over', body).forEach(x => x.classList.remove('dragging', 'drag-over')); ph.remove(); dragId = null; });
    body.addEventListener('dragover', e => {
      const col = e.target.closest('.col'); if (!col || !dragId) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
      $$('.col.drag-over', body).forEach(c => c !== col && c.classList.remove('drag-over')); col.classList.add('drag-over');
      const list = $('.col-body', col), after = afterEl(list, e.clientY);
      if (after) { if (after.previousSibling !== ph) list.insertBefore(ph, after); } else if (list.lastChild !== ph) list.appendChild(ph);
    });
    body.addEventListener('drop', e => {
      const col = e.target.closest('.col'); if (!col || !dragId) return;
      e.preventDefault();
      const finalIds = []; $$('.card,.ph', $('.col-body', col)).forEach(n => { if (n === ph) finalIds.push(dragId); else if (n.dataset.id !== dragId) finalIds.push(n.dataset.id); });
      finalIds.forEach((id, i) => { const x = DB.get(id); if (x) x.order = i; });
      const t = DB.get(dragId), status = col.dataset.status;
      if (t && t.status !== status) DB.update(dragId, { status }); else DB.save();
      refresh();
    });

    ctx.onKey(e => {
      if (e.key === 'n' || e.key === 'N') { e.preventDefault(); newTicket(); }
      else if (e.key === '/') { e.preventDefault(); $('#tk-q', el).focus(); }
      else if (e.key === 'b') { U.view = 'board'; saveUI(); refresh(); }
      else if (e.key === 'l') { U.view = 'list'; saveUI(); refresh(); }
    });

    refresh();
    handleArg(ctx.arg);
    return () => { document.removeEventListener('click', closeMenu); ui.refresh = () => {}; };
  }
});
function handleArg(arg) {
  if (!arg) return;
  DevHub.clearArg();
  if (arg === 'new') newTicket(); else openTicket(arg);
}

/* ---- expose + hook into palette / nav ---- */
DevHub.tasks = { all: () => DB.all(), stats: () => DB.stats(), urgency: t => DB.urgency(t), fmtDue, statusName };
DevHub.paletteSources.push(q => {
  const acts = [
    { section: 'Actions', label: 'New ticket', icon: 'plus', kw: 'create add task issue', run: () => go('tasks', 'new') },
    { section: 'Actions', label: 'Export full backup', icon: 'download', kw: 'backup save json', run: exportBackup },
  ];
  if (!q) return acts;
  return acts.concat(DB.all().filter(t => !t.archived).map(t => ({
    section: 'Tickets', label: `${t.id}  ${t.title || 'Untitled'}`, hint: statusName(t.status), icon: 'tasks', searchOnly: true,
    kw: t.tags.join(' ') + ' ' + t.desc.slice(0, 200), run: () => go('tasks', t.id)
  })));
});
DB.load();
const updateCount = () => DevHub.setNavCount('tasks', DB.stats().open);
DB.listeners.add(updateCount);
DevHub.hooks.navCounts.push(updateCount);
// reload when tasks change from outside: the data file, an imported backup, or another tab
data.on('tasks', ({ external }) => { if (external) { DB.load(); updateCount(); ui.refresh(); } });
dataFile.onChange(() => ui.refresh());
