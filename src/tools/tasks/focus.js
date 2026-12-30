/* =============================================================================
   FOCUS: which tickets are being worked on, which are stalled and which come next,
   grouped under their top ticket. Standup and Up Next on Home both read this.
   Pure: no DOM, no storage.

   Stalled = in a Blocked column, or in progress with an open blocker, or in
   progress with no update on it or its subtasks for two working days.
   ============================================================================= */
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The start of the previous working day. workdays: weekday numbers, 0 = Sunday. */
export function previousWorkday(now, workdays = [1, 2, 3, 4, 5]) {
  const d = startOfDay(now);
  for (let i = 1; i <= 7; i++) {
    const back = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i);
    if (workdays.includes(back.getDay())) return back;
  }
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
}

const LEGACY_ROLE = { backlog: 'backlog', todo: 'todo', doing: 'active', blocked: 'blocked', done: 'done' };

// the first line of a note, without list or heading markers
const gist = text => {
  const s = (
    String(text || '')
      .split('\n')
      .map(l => l.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#+\s+|>\s*)/, '').trim())
      .find(Boolean) || ''
  ).replace(/\s+/g, ' ');
  return s.length > 60 ? s.slice(0, 59) + '…' : s;
};

/**
 * tasks: all tickets. opts: { now, workdays, active (ticket id), roleOf(status), blockers(t) → [ticket],
 * rank(t) (lower comes first), nextLimit }
 * Returns { done, working, stalled, next } (done: finished today): lists of groups { root, self, subs, done, total }.
 * `self` is the root's own entry (or null when only subtasks are listed); `subs` are subtask entries.
 * An entry is { t, idleSince?, blockers?, note? }.
 */
export function buildFocus(tasks, opts = {}) {
  const now = opts.now || new Date();
  const roleOf = opts.roleOf || (s => LEGACY_ROLE[s] || 'todo');
  const blockers = opts.blockers || (() => []);
  const rank = opts.rank || (t => +t.priority || 3);
  const idleBefore = +previousWorkday(previousWorkday(now, opts.workdays), opts.workdays);

  const byId = new Map(tasks.map(t => [t.id, t]));
  const parentId = t => (t.links || []).find(l => l.type === 'parent' && byId.has(l.id))?.id;
  const kids = new Map();
  tasks.forEach(t => {
    const p = parentId(t);
    if (p) kids.set(p, (kids.get(p) || []).concat(t));
  });
  const rootOf = t => {
    const seen = new Set();
    while (parentId(t) && !seen.has(t.id)) {
      seen.add(t.id);
      t = byId.get(parentId(t));
    }
    return t;
  };
  const descendants = (t, seen = new Set([t.id])) =>
    (kids.get(t.id) || []).flatMap(c => (seen.has(c.id) ? [] : (seen.add(c.id), [c, ...descendants(c, seen)])));
  // work on a subtask counts as work on the tickets above it
  const lastUpdate = t =>
    Math.max(...[t, ...descendants(t)].flatMap(x => [x.updated || x.created || 0, ...(x.log || []).map(e => e.at)]));

  const open = tasks.filter(t => !t.archived && roleOf(t.status) !== 'done');
  const working = [],
    stalled = [],
    todo = [];
  for (const t of open) {
    const role = roleOf(t.status),
      running = t.id === opts.active,
      by = blockers(t);
    if (role === 'blocked' || (by.length && (role === 'active' || running))) {
      const note = [...(t.log || [])].reverse().find(e => e.kind === 'note');
      stalled.push({ t, blockers: by, note: by.length || !note ? '' : gist(note.text) });
    } else if (running) working.push({ t });
    else if (role === 'active') {
      const at = lastUpdate(t);
      if (at < idleBefore) stalled.push({ t, idleSince: at });
      else working.push({ t });
    } else if (role === 'todo' && !by.length) todo.push({ t });
  }

  // a ticket is not "next" while one of its subtasks is already listed
  const listed = new Set([...working, ...stalled, ...todo].map(e => e.t.id));
  const next = todo
    .filter(e => !descendants(e.t).some(c => listed.has(c.id)))
    .sort((a, b) => rank(a.t) - rank(b.t))
    .slice(0, opts.nextLimit ?? 3);

  const group = entries => {
    const groups = new Map();
    const order = [...entries].sort(
      (a, b) => (b.t.id === opts.active) - (a.t.id === opts.active) || rank(a.t) - rank(b.t),
    );
    for (const e of order) {
      const root = rootOf(e.t);
      let g = groups.get(root.id);
      if (!g) {
        const all = descendants(root).filter(c => !c.archived || roleOf(c.status) === 'done');
        g = {
          root,
          self: null,
          subs: [],
          done: all.filter(c => roleOf(c.status) === 'done').length,
          total: all.length,
        };
        groups.set(root.id, g);
      }
      if (e.t === root) g.self = e;
      else g.subs.push(e);
    }
    return [...groups.values()];
  };

  // An idle parent with subtasks under way is only the heading for them, not a second stalled line.
  const moving = new Set(working.map(e => e.t.id));
  const stuck = stalled.filter(e => !(e.idleSince && descendants(e.t).some(c => moving.has(c.id))));

  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const done = tasks.filter(t => roleOf(t.status) === 'done' && t.doneAt >= midnight).map(t => ({ t }));

  return { done: group(done), working: group(working), stalled: group(stuck), next: group(next) };
}
