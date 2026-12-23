/* =============================================================================
   TASKS DATA: tickets, links between them, context items and "working on".
   Stored under data key 'tasks':
     { app, version, prefix, seq, tasks: [...], active: { id, since } | null, savedAt }
   A ticket:
     { id, title, desc, status, priority, tags, due, checklist, log, archived, created, updated, order,
       links:     [{ type, id }]              // both sides are stored; see LINKS
       resources: [{ id, kind, value, title, at }]  // URLs, files, branches, commands, snippets
       time:      ms spent while "working on" it }
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { refsIn, mentionsIn } from '../../lib/markup.js';

const { data, todayStr } = DevHub;

// Workflow roles drive Standup, Up Next, Start working, and Archive done regardless of custom column names.
export const ROLES = ['backlog', 'todo', 'active', 'blocked', 'done'];
export const ROLE_LABELS = { backlog: 'Backlog', todo: 'To do', active: 'Active', blocked: 'Blocked', done: 'Done' };
export const DEFAULT_COLUMNS = [
  { id: 'backlog', name: 'Backlog', role: 'backlog' },
  { id: 'todo', name: 'To do', role: 'todo' },
  { id: 'doing', name: 'In progress', role: 'active' },
  { id: 'blocked', name: 'Blocked', role: 'blocked' },
  { id: 'done', name: 'Done', role: 'done' },
];
export const STATUSES = DEFAULT_COLUMNS;
export const PRI = { 1: 'Urgent', 2: 'High', 3: 'Normal', 4: 'Low' };
const LEGACY_ROLE = { backlog: 'backlog', todo: 'todo', doing: 'active', blocked: 'blocked', done: 'done' };
const ROLE_STATUS = { backlog: 'backlog', todo: 'todo', active: 'doing', blocked: 'blocked', done: 'done' };
const cloneDefaults = () => DEFAULT_COLUMNS.map(c => ({ ...c }));

export function normalizeColumns(raw) {
  if (!Array.isArray(raw) || !raw.length) return cloneDefaults();
  const seen = new Set();
  const out = [];
  raw.forEach((c, i) => {
    if (!c || typeof c !== 'object') return;
    let id = String(c.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!id) id = 'col-' + (i + 1);
    let base = id,
      n = 2;
    while (seen.has(id)) id = `${base}-${n++}`;
    seen.add(id);
    const name = String(c.name || '').trim() || id;
    const role = ROLES.includes(c.role) ? c.role : LEGACY_ROLE[id] || 'todo';
    out.push({ id, name, role });
  });
  return out.length ? out : cloneDefaults();
}

/* ---- stored form of a ticket's column ----
   DevHub 1.1.0 and older only know the five default statuses. They reset any other status to "To do" and save
   it, which then syncs back. So the saved data always holds a default status with the same role, and a ticket in
   any other column also gets `column: { id, status }`: its real column, and the default status saved with it. If
   `status` no longer matches, an older version moved the ticket, and that move wins. In memory, `t.status` is
   always the column id and `column` is never set. */
export function packTasks(state) {
  const roles = new Map(state.columns.map(c => [c.id, c.role]));
  return {
    ...state,
    tasks: state.tasks.map(t => {
      const status = ROLE_STATUS[roles.get(t.status)] || t.status;
      return status === t.status ? t : { ...t, status, column: { id: t.status, status } };
    }),
  };
}

function unpackStatus(t, columns) {
  const has = id => columns.some(c => c.id === id);
  const saved = t.column && typeof t.column === 'object' ? t.column : null;
  if (saved && saved.status === t.status && has(saved.id)) return saved.id;
  const role = LEGACY_ROLE[t.status];
  // A move made by an older version means the role, so a default column that now has another role doesn't count.
  if (columns.some(c => c.id === t.status && (!saved || c.role === role))) return t.status;
  return (columns.find(c => c.role === role) || columns.find(c => c.role === 'todo') || columns[0]).id;
}

export const statusName = id => (DB.column(id) || DEFAULT_COLUMNS.find(s => s.id === id) || { name: id }).name;

// Jira-style link types. Each has an inverse that is stored on the other ticket.
export const LINKS = {
  parent: { label: 'Parent', verb: 'is a subtask of', inv: 'child' },
  child: { label: 'Subtasks', verb: 'has subtask', inv: 'parent' },
  'blocked-by': { label: 'Blocked by', verb: 'is blocked by', inv: 'blocks' },
  blocks: { label: 'Blocks', verb: 'blocks', inv: 'blocked-by' },
  relates: { label: 'Relates to', verb: 'relates to', inv: 'relates' },
  duplicates: { label: 'Duplicates', verb: 'duplicates', inv: 'duplicated-by' },
  'duplicated-by': { label: 'Duplicated by', verb: 'is duplicated by', inv: 'duplicates' },
  causes: { label: 'Causes', verb: 'causes', inv: 'caused-by' },
  'caused-by': { label: 'Caused by', verb: 'is caused by', inv: 'causes' },
};
export const LINK_ORDER = Object.keys(LINKS);

// Context items you can attach to a ticket.
export const RES = {
  url: { label: 'Link', noun: 'link', icon: 'globe' },
  file: { label: 'File or folder', noun: 'file', icon: 'file' },
  git: { label: 'Branch or commit', noun: 'branch', icon: 'diff' },
  cmd: { label: 'Command', noun: 'command', icon: 'terminal' },
  snippet: { label: 'Snippet', noun: 'snippet', icon: 'snippet' },
  text: { label: 'Note', noun: 'note', icon: 'text' },
};
// Guess what a pasted value is.
export function guessKind(v) {
  v = String(v || '').trim();
  if (/^(https?:\/\/|www\.|mailto:)/i.test(v)) return 'url';
  if (/^([a-z]:[\\/]|\\\\|~[\\/]|\/[\w.~-]|\.\.?[\\/]|file:)/i.test(v) || /^[\w.-]+[\\/][\w.\\/ -]*\.\w{1,8}$/.test(v))
    return 'file';
  if (
    /^\$\s|^(git|npm|npx|pnpm|yarn|node|docker|kubectl|helm|curl|ssh|scp|make|python3?|pip|go|cargo|dotnet|az|aws|gcloud|terraform|psql|mysql|redis-cli|cd|ls|cat|grep|sudo|chmod|code|gh)\s/.test(
      v,
    )
  )
    return 'cmd';
  if (
    /^[0-9a-f]{7,40}$/i.test(v) ||
    /^(feature|feat|fix|bugfix|hotfix|release|chore|claude|dev)\/[\w./-]+$/i.test(v) ||
    /^[\w.-]+\/[\w.-]+#\d+$/.test(v)
  )
    return 'git';
  return 'text';
}
// Short readable name for a resource value (GitHub/GitLab/Jira URLs get a nicer label).
export function resTitle(kind, v) {
  v = String(v || '').trim();
  if (kind === 'url') {
    let m;
    if ((m = v.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)/i)))
      return `${m[1]}#${m[3]}${m[2] === 'pull' ? ' (PR)' : ''}`;
    if ((m = v.match(/^https?:\/\/[^/]+\/(.+?)\/-\/merge_requests\/(\d+)/i))) return `${m[1]}!${m[2]} (MR)`;
    if ((m = v.match(/\/browse\/([A-Z][A-Z0-9]+-\d+)/))) return m[1];
    if ((m = v.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+\/[^/]+)\/commit\/([0-9a-f]{7})/i)))
      return `${m[1]}@${m[2]}`;
    try {
      const u = new URL(/^www\./i.test(v) ? 'https://' + v : v);
      return u.host + (u.pathname.length > 1 ? decodeURIComponent(u.pathname).replace(/\/$/, '') : '');
    } catch (e) {
      return v;
    }
  }
  if (kind === 'file') return v.split(/[\\/]/).filter(Boolean).pop() || v;
  return v
    .replace(/^\$\s+/, '')
    .split('\n')[0]
    .slice(0, 120);
}

// History lines. The same line twice within 10 minutes is kept once.
function logEvent(t, at, text, extra) {
  const last = t.log[t.log.length - 1];
  if (last && last.kind === 'event' && last.text === text && at - last.at < 10 * 6e4) {
    last.at = at;
    if (extra) Object.assign(last, extra);
    return;
  }
  t.log.push(extra ? { at, kind: 'event', text, ...extra } : { at, kind: 'event', text });
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export function normalizePeople(raw) {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const name = item.trim().replace(/\s+/g, ' ');
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}
export const fmtDur = ms => {
  const m = Math.round(ms / 6e4);
  if (m < 1) return '<1m';
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
};

const clone = x => JSON.parse(JSON.stringify(x));
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ---- undoing one change ----
   `before` and `after` are the data around that change; `now` is the data today. Only what differs between
   `before` and `after` is put back, and only where `now` still holds what the change left there. */
function revertFields(now, before, after) {
  const out = { ...now };
  new Set([...Object.keys(before), ...Object.keys(after)]).forEach(k => {
    if (sameValue(before[k], after[k])) return;
    if (sameValue(now[k], after[k])) out[k] = before[k];
    else if ((k === 'links' || k === 'log') && Array.isArray(now[k])) {
      // lists that others add to: take out what the change added, put back what it took away
      const has = (list, x) => (list || []).some(y => sameValue(x, y));
      out[k] = now[k]
        .filter(x => !(has(after[k], x) && !has(before[k], x)))
        .concat((before[k] || []).filter(x => !has(after[k], x) && !has(now[k], x)));
    }
  });
  return out;
}
function revertList(now, before, after) {
  const byId = list => new Map(list.map(x => [x.id, x]));
  const B = byId(before),
    A = byId(after),
    N = byId(now);
  const out = [];
  now.forEach(x => {
    const b = B.get(x.id),
      a = A.get(x.id);
    if (!a)
      out.push(x); // made since
    else if (b) out.push(revertFields(x, b, a));
    // else: the change added it
  });
  before.forEach((b, i) => {
    if (!A.has(b.id) && !N.has(b.id)) out.splice(Math.min(i, out.length), 0, b); // the change removed it
  });
  // put the old order back if the change moved things and nothing has moved since
  const order = (list, keep) => list.map(x => x.id).filter(id => keep.has(id));
  const shared = new Map([...B].filter(([id]) => A.has(id)));
  if (!sameValue(order(before, shared), order(after, shared)) && sameValue(order(now, shared), order(after, shared))) {
    const at = new Map(before.map((x, i) => [x.id, i]));
    out.sort((x, y) => (at.has(x.id) ? at.get(x.id) : before.length) - (at.has(y.id) ? at.get(y.id) : before.length));
  }
  return out;
}
function revertChange(now, before, after) {
  const out = revertFields(
    { ...now, tasks: null, columns: null },
    { ...before, tasks: null, columns: null, seq: 0, savedAt: 0 },
    { ...after, tasks: null, columns: null, seq: 0, savedAt: 0 },
  );
  out.tasks = revertList(now.tasks, before.tasks, after.tasks);
  out.columns = revertList(now.columns, before.columns, after.columns);
  return clone(out);
}

export const DB = {
  state: null,
  listeners: new Set(),
  reloaded: new Set(), // called after load(): the data was replaced from outside this dialog or board
  _idx: null,
  columns() {
    return this.state && Array.isArray(this.state.columns) && this.state.columns.length
      ? this.state.columns
      : DEFAULT_COLUMNS;
  },
  column(id) {
    return this.columns().find(c => c.id === id) || null;
  },
  roleOf(statusOrTicket) {
    const id = statusOrTicket && typeof statusOrTicket === 'object' ? statusOrTicket.status : statusOrTicket;
    const col = this.column(id);
    return col ? col.role : LEGACY_ROLE[id] || 'todo';
  },
  isDone(statusOrTicket) {
    return this.roleOf(statusOrTicket) === 'done';
  },
  defaultStatus(role = 'todo') {
    const cols = this.columns();
    const match = cols.find(c => c.role === role);
    if (match) return match.id;
    const nonDone = cols.find(c => c.role !== 'done');
    return (nonDone || cols[0]).id;
  },
  addColumn({ name, role } = {}) {
    const cols = this.columns();
    const cleanName = String(name || '').trim();
    if (!cleanName) return null;
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'col';
    let id = slug,
      n = 2;
    while (cols.some(c => c.id === id)) id = `${slug}-${n++}`;
    const col = { id, name: cleanName, role: ROLES.includes(role) ? role : 'todo' };
    cols.push(col);
    this.state.columns = cols;
    this.save();
    return col;
  },
  updateColumn(id, patch = {}) {
    const col = this.column(id);
    if (!col) return null;
    if (patch.name !== undefined) {
      const cleanName = String(patch.name || '').trim();
      if (cleanName) col.name = cleanName;
    }
    const wasDone = this.doneIds();
    if (patch.role !== undefined && ROLES.includes(patch.role)) col.role = patch.role;
    const unblocked = this.finishNewlyDone(wasDone, () => `${col.name} now counts as Done`);
    this.save();
    this.toastUnblocked(unblocked);
    return col;
  },
  moveColumn(id, delta) {
    const cols = this.columns();
    const i = cols.findIndex(c => c.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= cols.length) return false;
    const tmp = cols[i];
    cols[i] = cols[j];
    cols[j] = tmp;
    this.save();
    return true;
  },
  removeColumn(id, targetId) {
    const cols = this.columns();
    if (cols.length <= 1 || !cols.some(c => c.id === id)) return 0;
    const remaining = cols.filter(c => c.id !== id);
    const dest = remaining.some(c => c.id === targetId) ? targetId : remaining[0].id;
    const wasDone = this.doneIds();
    const from = statusName(id);
    let moved = 0;
    this.state.tasks.forEach(t => {
      if (t.status === id) {
        t.status = dest;
        t.updated = Date.now();
        moved++;
      }
    });
    this.state.columns = remaining;
    const unblocked = this.finishNewlyDone(wasDone, t => `${from} → ${statusName(t.status)}`);
    this.save();
    this.toastUnblocked(unblocked);
    return moved;
  },
  resetColumns() {
    const prevRoles = new Map(this.columns().map(c => [c.id, c.role]));
    const wasDone = this.doneIds();
    const defaults = cloneDefaults();
    this.state.columns = defaults;
    this.state.tasks.forEach(t => {
      if (!defaults.some(c => c.id === t.status)) {
        const r = prevRoles.get(t.status) || 'todo';
        const match = defaults.find(c => c.role === r);
        t.status = (match || defaults.find(c => c.role === 'todo') || defaults[0]).id;
      }
    });
    const unblocked = this.finishNewlyDone(wasDone, t => `${statusName(t.status)} now counts as Done`);
    this.save();
    this.toastUnblocked(unblocked);
  },
  doneIds() {
    return new Set(this.state.tasks.filter(t => this.isDone(t)).map(t => t.id));
  },
  // A column change can finish tickets without a status change on each one. Gives those tickets the same
  // done date, timer stop and history line as a move to Done. Returns the tickets this unblocked.
  finishNewlyDone(wasDone, text) {
    this._idx = null;
    const done = this.state.tasks.filter(t => !wasDone.has(t.id) && this.isDone(t));
    done.forEach(t => logEvent(t, Date.now(), text(t), { toStatus: t.status, toRole: 'done' }));
    return [...new Set(done.flatMap(t => this.finish(t)))].filter(o => !this.isDone(o));
  },
  // What happens when a ticket becomes done. Returns the tickets it was blocking that now have no open blockers.
  finish(t) {
    t.doneAt = t.updated = Date.now();
    if (this.state.active && this.state.active.id === t.id) this.stopWork(true);
    return t.links
      .filter(l => l.type === 'blocks')
      .map(l => this.get(l.id))
      .filter(
        o =>
          o &&
          !this.isDone(o) &&
          !o.links.some(l => l.type === 'blocked-by' && l.id !== t.id && !this.isDone(this.get(l.id) || {})),
      );
  },
  toastUnblocked(list) {
    if (list.length) DevHub.toast(`Unblocked: ${list.map(o => o.id).join(', ')}`);
  },
  normalize(s) {
    if (!s || !Array.isArray(s.tasks))
      s = {
        app: 'devhub',
        version: 1,
        prefix: 'T',
        seq: 0,
        columns: cloneDefaults(),
        tasks: [],
        lastBackup: null,
        savedAt: 0,
      };
    s.prefix = s.prefix || 'T';
    s.columns = normalizeColumns(s.columns);
    s.tasks = s.tasks.filter(t => t && typeof t === 'object');
    s.tasks.forEach(t => {
      t.title = t.title || '';
      t.desc = t.desc || '';
      t.tags = Array.isArray(t.tags) ? t.tags : [];
      t.people = normalizePeople(t.people);
      t.checklist = Array.isArray(t.checklist) ? t.checklist : [];
      t.log = Array.isArray(t.log) ? t.log : [];
      t.status = unpackStatus(t, s.columns);
      delete t.column;
      t.priority = [1, 2, 3, 4].includes(+t.priority) ? +t.priority : 3;
      if (typeof t.order !== 'number') t.order = 0;
      t.created = t.created || Date.now();
      t.updated = t.updated || t.created;
      t.due = t.due || '';
      t.archived = !!t.archived;
      t.links = Array.isArray(t.links) ? t.links : [];
      t.resources = Array.isArray(t.resources)
        ? t.resources
            .filter(r => r && r.value != null && RES[r.kind])
            .map(r => Object.assign({ id: uid(), title: '', at: Date.now() }, r))
        : [];
      t.time = +t.time || 0;
    });
    const maxN = s.tasks.reduce((m, t) => Math.max(m, parseInt(String(t.id).split('-').pop(), 10) || 0), 0);
    s.seq = Math.max(s.seq || 0, maxN);
    // A ticket without a usable id (or with a duplicate one) from an import or a hand-edited file would break
    // every lookup, so it gets the next free id instead.
    const ids = new Set();
    s.tasks.forEach(t => {
      if (typeof t.id !== 'string' || !t.id.trim() || ids.has(t.id.toUpperCase())) t.id = `${s.prefix}-${++s.seq}`;
      ids.add(t.id.toUpperCase());
    });
    if (s.active && !s.tasks.some(t => t.id === s.active.id)) s.active = null;
    s.active = s.active || null;
    this.repairLinks(s.tasks);
    return s;
  },
  // Make links consistent: valid targets, no duplicates, one parent, no parent cycles, inverses on both sides.
  repairLinks(tasks) {
    const by = new Map(tasks.map(t => [t.id, t]));
    tasks.forEach(t => {
      const seen = new Set();
      t.links = t.links.filter(
        l =>
          l &&
          LINKS[l.type] &&
          l.id !== t.id &&
          by.has(l.id) &&
          !seen.has(l.type + ' ' + l.id) &&
          seen.add(l.type + ' ' + l.id),
      );
    });
    // parent/child: the parent side is the source of truth
    tasks.forEach(t =>
      t.links
        .filter(l => l.type === 'child')
        .forEach(l => {
          const c = by.get(l.id);
          if (!c.links.some(x => x.type === 'parent')) c.links.push({ type: 'parent', id: t.id });
        }),
    );
    tasks.forEach(t => {
      t.links = t.links.filter(l => l.type !== 'child');
    });
    tasks.forEach(t => {
      const ps = t.links.filter(l => l.type === 'parent');
      let keep = ps[0];
      if (keep) {
        // drop the parent if it would make a loop
        let p = by.get(keep.id),
          n = 0;
        while (p && n++ < 200) {
          if (p.id === t.id) {
            keep = null;
            break;
          }
          const pp = p.links.find(l => l.type === 'parent');
          p = pp && by.get(pp.id);
        }
      }
      t.links = t.links.filter(l => l.type !== 'parent' || l === keep);
    });
    tasks.forEach(t =>
      t.links.filter(l => l.type === 'parent').forEach(l => by.get(l.id).links.push({ type: 'child', id: t.id })),
    );
    // everything else: add missing inverses
    tasks.forEach(t =>
      t.links.forEach(l => {
        if (l.type === 'parent' || l.type === 'child') return;
        const o = by.get(l.id),
          inv = LINKS[l.type].inv;
        if (!o.links.some(x => x.type === inv && x.id === t.id)) o.links.push({ type: inv, id: t.id });
      }),
    );
  },
  load() {
    // Keep the same object for each ticket that still exists, updated in place: an open ticket dialog holds
    // a reference, and a stale copy would write old notes/checklists over changes made in another tab.
    const old = this.state ? new Map(this.state.tasks.map(t => [t.id, t])) : null;
    // Normalize a copy: the stored tickets must keep their packed status (see packTasks).
    const saved = data.get('tasks', null);
    this.state = this.normalize(
      saved && Array.isArray(saved.tasks) ? { ...saved, tasks: saved.tasks.map(t => t && { ...t }) } : saved,
    );
    this._idx = null;
    if (old)
      this.state.tasks = this.state.tasks.map(t => {
        const o = old.get(t.id);
        if (!o || o === t) return t;
        Object.keys(o).forEach(k => {
          if (!(k in t)) delete o[k];
        });
        return Object.assign(o, t);
      });
    [...this.reloaded].forEach(f => {
      try {
        f();
      } catch (e) {
        console.error(e);
      }
    });
  },
  save() {
    this.state.savedAt = Date.now();
    this._idx = null;
    data.set('tasks', packTasks(this.state)); // also written to the linked data file, if any
    this.listeners.forEach(f => {
      try {
        f();
      } catch (e) {
        console.error(e);
      }
    });
  },
  all() {
    return this.state.tasks;
  },
  get(id) {
    return id && this.index().by.get(String(id).toUpperCase());
  },
  // lookup tables, rebuilt after each save
  index() {
    if (this._idx) return this._idx;
    const by = new Map(this.state.tasks.map(t => [t.id.toUpperCase(), t]));
    const prefixes = [...new Set(this.state.tasks.map(t => t.id.replace(/-\d+$/, '')).concat(this.state.prefix))]
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
      .map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = `(?:${prefixes.join('|')})-\\d+`;
    const refsTo = new Map(),
      mentions = new Set();
    this.state.tasks.forEach(t => {
      const text =
        t.desc +
        '\n' +
        t.log
          .filter(l => l.kind === 'note')
          .map(l => l.text)
          .join('\n');
      refsIn(text, pattern).forEach(id => {
        if (id !== t.id.toUpperCase() && by.has(id)) {
          if (!refsTo.has(id)) refsTo.set(id, new Set());
          refsTo.get(id).add(t.id);
        }
      });
      mentionsIn(text).forEach(m => mentions.add(m));
    });
    return (this._idx = {
      by,
      pattern: new RegExp(pattern, 'i'),
      patternSrc: pattern,
      refsTo,
      mentions: [...mentions].sort(),
    });
  },
  refPattern() {
    return this.index().patternSrc;
  },
  // for the markup renderer
  ref(id) {
    const t = DB.get(id);
    return t ? { id: t.id, title: t.title, done: this.isDone(t), statusName: statusName(t.status) } : null;
  },
  mentionedIn(id) {
    return [...(this.index().refsTo.get(String(id).toUpperCase()) || [])].map(x => this.get(x)).filter(Boolean);
  },
  mentions() {
    return this.index().mentions;
  },
  people() {
    const map = new Map();
    this.state.tasks.forEach(t => {
      (t.people || []).forEach(p => {
        const key = p.toLowerCase();
        if (!map.has(key)) map.set(key, p);
      });
    });
    return [...map.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  },

  create(f) {
    f = f || {};
    const now = Date.now(),
      status = f.status && this.column(f.status) ? f.status : this.defaultStatus('todo');
    const col = this.state.tasks.filter(t => t.status === status).map(t => t.order);
    const t = {
      id: this.state.prefix + '-' + ++this.state.seq,
      title: '',
      desc: '',
      status,
      priority: 3,
      tags: [],
      people: [],
      due: '',
      checklist: [],
      log: [{ at: now, kind: 'event', text: 'Created' }],
      archived: false,
      created: now,
      updated: now,
      order: f.top ? Math.min(0, ...col) - 1 : Math.max(0, ...col) + 1,
      links: [],
      resources: [],
      time: 0,
    };
    ['title', 'priority', 'due', 'tags', 'people', 'desc'].forEach(k => {
      if (f[k] != null) t[k] = k === 'people' ? normalizePeople(f[k]) : f[k];
    });
    this.state.tasks.push(t);
    this._idx = null;
    this.save();
    return t;
  },
  update(id, patch) {
    const t = this.get(id);
    if (!t) return;
    let unblocked = [];
    if (patch.status && patch.status !== t.status) {
      logEvent(t, Date.now(), `${statusName(t.status)} → ${statusName(patch.status)}`, {
        toStatus: patch.status,
        toRole: this.roleOf(patch.status),
      });
      // before the patch is applied, so `t` still has its old status; blockers are checked without it
      if (this.isDone(patch.status)) unblocked = this.finish(t);
    }
    if (patch.priority && +patch.priority !== t.priority)
      logEvent(t, Date.now(), `Priority: ${PRI[t.priority]} → ${PRI[patch.priority]}`);
    const patchData = patch.people !== undefined ? { ...patch, people: normalizePeople(patch.people) } : patch;
    Object.assign(t, patchData);
    t.updated = Date.now();
    this.save();
    this.toastUnblocked(unblocked);
    return t;
  },
  remove(id) {
    if (this.state.active && this.state.active.id === id) this.state.active = null;
    this.state.tasks = this.state.tasks.filter(t => t.id !== id);
    this.state.tasks.forEach(t => {
      t.links = t.links.filter(l => l.id !== id);
    });
    this._idx = null;
    this.save();
  },
  replace(s) {
    this.state = this.normalize(s);
    this._idx = null;
    this.save();
  },

  /* ---- undo ----
     Call checkpoint() just before a change you want to be undoable (delete, archive, move), then
     offerUndo() after it. Each offer remembers only what its own change did (the tickets before and after),
     so undoing it keeps everything done since. It is offered for a short time only. */
  _undo: null, // checkpoint waiting for its offerUndo()
  _undos: [], // offered and not used yet, newest last
  afterUndo() {}, // the board sets this to redraw itself
  checkpoint(label) {
    this._undo = { label: label || '', before: clone(this.state), after: null, at: Date.now() };
  },
  canUndo(rec) {
    const r = rec || this._undo || this._undos[this._undos.length - 1];
    return !!r && !r.used && Date.now() - r.at < 60e3;
  },
  undo(rec) {
    const r = rec || this._undo || this._undos[this._undos.length - 1];
    if (!this.canUndo(r)) return null;
    r.used = true;
    if (r === this._undo) this._undo = null;
    this._undos = this._undos.filter(x => x !== r && this.canUndo(x));
    data.set('tasks', packTasks(revertChange(this.state, r.before, r.after || this.state)));
    this.load(); // keeps open tickets' objects, updated in place
    this.save();
    this.afterUndo();
    return r.label;
  },
  offerUndo(msg) {
    const r = this._undo;
    if (!r) return;
    this._undo = null;
    r.label = msg;
    r.after = clone(this.state);
    this._undos = this._undos.filter(x => this.canUndo(x)).concat(r);
    DevHub.toast(msg, '', { action: { label: 'Undo', run: () => this.undo(r) != null && DevHub.toast('Undone') } });
  },

  /* ---- links ---- */
  // a <type> b, e.g. link('T-1', 'blocks', 'T-2'). Returns an error message, or '' when done.
  link(aId, type, bId) {
    const a = this.get(aId),
      b = this.get(bId);
    if (!a || !b) return 'No ticket ' + (a ? bId : aId);
    if (a === b) return "A ticket can't link to itself";
    if (!LINKS[type]) return 'Unknown link type';
    if (type === 'child') return this.link(b.id, 'parent', a.id);
    if (a.links.some(l => l.type === type && l.id === b.id)) return `${a.id} already ${LINKS[type].verb} ${b.id}`;
    if (type === 'parent') {
      for (let p = b, n = 0; p && n < 200; n++) {
        if (p === a) return `${b.id} is already under ${a.id}`;
        const pl = p.links.find(l => l.type === 'parent');
        p = pl && this.get(pl.id);
      }
      const old = a.links.find(l => l.type === 'parent');
      if (old) this._unlinkQuiet(a, 'parent', this.get(old.id));
    }
    a.links.push({ type, id: b.id });
    b.links.push({ type: LINKS[type].inv, id: a.id });
    const now = Date.now();
    logEvent(a, now, `Linked: ${LINKS[type].verb} ${b.id}`);
    logEvent(b, now, `Linked: ${LINKS[LINKS[type].inv].verb} ${a.id}`);
    a.updated = b.updated = now;
    this.save();
    return '';
  },
  _unlinkQuiet(a, type, b) {
    if (!a || !b) return;
    const inv = LINKS[type].inv;
    a.links = a.links.filter(l => !(l.type === type && l.id === b.id));
    b.links = b.links.filter(l => !(l.type === inv && l.id === a.id));
  },
  unlink(aId, type, bId) {
    const a = this.get(aId),
      b = this.get(bId);
    if (!a || !b) return;
    this._unlinkQuiet(a, type, b);
    logEvent(a, Date.now(), `Unlinked: ${LINKS[type].verb} ${b.id}`);
    a.updated = Date.now();
    this.save();
  },
  linked(t, type) {
    return t.links
      .filter(l => !type || l.type === type)
      .map(l => ({ type: l.type, t: this.get(l.id) }))
      .filter(x => x.t);
  },
  parentOf(t) {
    const l = t.links.find(x => x.type === 'parent');
    return l ? this.get(l.id) : null;
  },
  openBlockers(t) {
    return this.linked(t, 'blocked-by')
      .map(x => x.t)
      .filter(o => !this.isDone(o) && !o.archived);
  },
  subtasks(t) {
    return this.linked(t, 'child').map(x => x.t);
  },

  /* ---- context items ---- */
  addResource(id, r) {
    const t = this.get(id);
    if (!t) return null;
    const v = String(r.value || '').trim();
    if (!v) return null;
    const kind = r.kind && RES[r.kind] ? r.kind : guessKind(v);
    if (t.resources.some(x => x.kind === kind && x.value === v)) {
      DevHub.toast('Already attached');
      return null;
    }
    const res = { id: uid(), kind, value: v, title: (r.title || '').trim(), at: Date.now() };
    t.resources.push(res);
    logEvent(
      t,
      res.at,
      `Attached ${RES[kind].noun}: ${r.title || (kind === 'snippet' ? (snippets.get(v) || {}).title || 'snippet' : resTitle(kind, v))}`,
    );
    t.updated = Date.now();
    this.save();
    return res;
  },
  removeResource(id, rid) {
    const t = this.get(id);
    if (!t) return;
    const r = t.resources.find(x => x.id === rid);
    if (!r) return;
    t.resources = t.resources.filter(x => x !== r);
    // removing something you just attached leaves no trace in the history
    const i = t.log.length - 1,
      last = t.log[i];
    if (
      last &&
      last.kind === 'event' &&
      last.at === r.at &&
      /^Attached /.test(last.text) &&
      Date.now() - r.at < 10 * 6e4
    )
      t.log.splice(i, 1);
    else
      logEvent(
        t,
        Date.now(),
        `Removed ${RES[r.kind].noun}: ${r.title || (r.kind === 'snippet' ? (snippets.get(r.value) || {}).title || 'snippet' : resTitle(r.kind, r.value))}`,
      );
    t.updated = Date.now();
    this.save();
  },
  ticketsUsingSnippet(sid) {
    return this.state.tasks.filter(t => t.resources.some(r => r.kind === 'snippet' && r.value === sid));
  },

  /* ---- working on ---- */
  active() {
    const a = this.state.active;
    return a ? { t: this.get(a.id), since: a.since } : null;
  },
  startWork(id) {
    const t = this.get(id);
    if (!t) return;
    if (this.state.active && this.state.active.id === id) return;
    if (this.state.active) this.stopWork(true);
    this.state.active = { id: t.id, since: Date.now() };
    logEvent(t, Date.now(), 'Started working');
    if (['backlog', 'todo', 'blocked'].includes(this.roleOf(t)))
      this.update(t.id, { status: this.defaultStatus('active') });
    else {
      t.updated = Date.now();
      this.save();
    }
  },
  stopWork(quiet) {
    const a = this.state.active;
    if (!a) return;
    const t = this.get(a.id);
    this.state.active = null;
    if (t) {
      const d = Math.max(0, Date.now() - a.since);
      t.time += d;
      // a start and stop within a minute is noise: drop the "Started working" line instead of adding another
      const last = t.log[t.log.length - 1];
      if (d < 6e4 && last && last.kind === 'event' && last.text === 'Started working') t.log.pop();
      else logEvent(t, Date.now(), `Stopped working (${fmtDur(d)})`);
    }
    if (!quiet) this.save();
  },
  timeOn(t) {
    const a = this.state.active;
    return t.time + (a && a.id === t.id ? Date.now() - a.since : 0);
  },

  stats() {
    const today = todayStr(),
      open = this.state.tasks.filter(t => !t.archived && !this.isDone(t));
    return {
      open: open.length,
      doing: open.filter(t => this.roleOf(t) === 'active').length,
      overdue: open.filter(t => t.due && t.due < today).length,
      today: open.filter(t => t.due === today).length,
    };
  },
  urgency(t) {
    // lower = more urgent; used for "Up next"
    const today = todayStr();
    const role = this.roleOf(t);
    const dueScore = !t.due ? 50 : t.due < today ? 0 : t.due === today ? 5 : 20;
    return (
      dueScore +
      t.priority * 10 +
      (role === 'active' ? -15 : role === 'blocked' ? 8 : 0) +
      (this.openBlockers(t).length ? 12 : 0)
    );
  },
};

/* ---- snippets (owned by the Snippets tool; read and appended here) ---- */
export const snippets = {
  all() {
    const d = data.get('snippets', null);
    return d && Array.isArray(d.items) ? d.items : [];
  },
  get(id) {
    return this.all().find(s => s.id === id);
  },
  add(s) {
    const items = this.all().slice();
    const n = Object.assign({ id: uid(), title: '', lang: 'shell', tags: [], body: '', updated: Date.now() }, s);
    items.push(n);
    data.set('snippets', { items });
    return n;
  },
};

/* ---- Markdown summary of a ticket: for handover, a chat with an AI, or a Slack/Jira post ---- */
export function contextMarkdown(t, opt) {
  opt = Object.assign({ notes: 5 }, opt);
  const L = [],
    line = s => L.push(s);
  line(`## ${t.id}: ${t.title || 'Untitled'}`);
  const meta = [`**Status:** ${statusName(t.status)}`, `**Priority:** ${PRI[t.priority]}`];
  if (t.due) meta.push(`**Due:** ${t.due}`);
  if (t.tags.length) meta.push(`**Tags:** ${t.tags.join(', ')}`);
  if (t.people.length) meta.push(`**People:** ${t.people.join(', ')}`);
  if (DB.timeOn(t) > 6e4) meta.push(`**Time spent:** ${fmtDur(DB.timeOn(t))}`);
  line(meta.join(' · '));
  if (t.desc.trim()) {
    line('');
    line(t.desc.trim());
  }
  if (t.checklist.length) {
    line('');
    line('### Checklist');
    t.checklist.forEach(c => line(`- [${c.done ? 'x' : ' '}] ${c.text}`));
  }
  const links = DB.linked(t);
  if (links.length) {
    line('');
    line('### Linked tickets');
    LINK_ORDER.forEach(type =>
      links
        .filter(x => x.type === type)
        .forEach(x =>
          line(`- ${LINKS[type].verb} **${x.t.id}**: ${x.t.title || 'Untitled'} (${statusName(x.t.status)})`),
        ),
    );
  }
  if (t.resources.length) {
    line('');
    line('### Context');
    t.resources.forEach(r => {
      if (r.kind === 'snippet') {
        const s = snippets.get(r.value);
        if (s) {
          line(`- Snippet: **${s.title || 'Untitled'}**`);
          line('```' + (s.lang || ''));
          line(s.body);
          line('```');
        }
        return;
      }
      if (r.kind === 'cmd') {
        line(`- ${r.title ? r.title + ': ' : ''}\`${r.value.replace(/^\$\s+/, '')}\``);
        return;
      }
      if (r.kind === 'url') {
        line(`- [${r.title || resTitle('url', r.value)}](${r.value})`);
        return;
      }
      line(`- ${RES[r.kind].label}: ${r.title ? r.title + ' ' : ''}\`${r.value}\``);
    });
  }
  const notes = t.log.filter(l => l.kind === 'note').slice(-opt.notes);
  if (notes.length) {
    line('');
    line(`### Notes${t.log.filter(l => l.kind === 'note').length > notes.length ? ' (latest)' : ''}`);
    notes.forEach(n => {
      line(`**${new Date(n.at).toISOString().slice(0, 16).replace('T', ' ')}**`);
      line(n.text);
      line('');
    });
  }
  return (
    L.join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}
