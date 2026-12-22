/* =============================================================================
   STANDUP: "since last working day / today / blocked", written from the tickets'
   history. Returns markup (the Tasks syntax), so it can be shown formatted and
   copied for Slack, Jira or Markdown with markup.js. Pure: no DOM, no storage.
   ============================================================================= */

const DAY = 864e5;
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** The start of the previous working day. workdays: weekday numbers, 0 = Sunday. */
export function previousWorkday(now, workdays = [1, 2, 3, 4, 5]) {
  let d = startOfDay(now);
  for (let i = 0; i < 7; i++) {
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    if (workdays.includes(d.getDay())) return d;
  }
  return new Date(startOfDay(now) - DAY);
}

const short = (s, n = 90) => {
  s = String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
// a note's first line, without list/checklist/heading markers
const gist = text =>
  short(
    String(text || '')
      .split('\n')
      .map(l => l.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#+\s+|>\s*)/, '').trim())
      .find(Boolean) || '',
    80,
  );

/**
 * tasks: the tickets. opts: { now, since (Date), active (ticket id), blockers(t) → [ticket], dayName(Date) → label }
 * Returns { markup, counts: { done, worked, today, blocked } }
 */
export function buildStandup(tasks, opts = {}) {
  const now = opts.now || new Date(),
    since = +(opts.since || previousWorkday(now)),
    today = startOfDay(now),
    todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
    blockers = opts.blockers || (() => []);
  const live = tasks.filter(t => !t.archived || (t.log || []).some(e => e.at >= since));
  const ref = t => `${t.id} ${short(t.title, 70)}`;

  const LEGACY_ROLE = { backlog: 'backlog', todo: 'todo', doing: 'active', blocked: 'blocked', done: 'done' };
  const roleOf = opts.roleOf || (s => LEGACY_ROLE[s] || 'todo');
  const doneNames = Array.isArray(opts.doneNames) && opts.doneNames.length ? opts.doneNames : ['Done'];

  const done = [],
    worked = [];
  for (const t of live) {
    const recent = (t.log || []).filter(e => e.at >= since && e.at <= +now);
    if (!recent.length) continue;
    const finished =
      roleOf(t.status) === 'done' &&
      recent.some(
        e =>
          e.kind === 'event' &&
          (e.toRole === 'done' ||
            (e.toStatus && roleOf(e.toStatus) === 'done') ||
            doneNames.some(n => e.text.endsWith(' → ' + n))),
      );
    const notes = recent.filter(e => e.kind === 'note');
    const line = ref(t) + (notes.length ? ` (${gist(notes[notes.length - 1].text)})` : '');
    if (finished) done.push(line);
    else if (
      notes.length ||
      recent.some(
        e => e.kind === 'event' && (/ → /.test(e.text) || /^(Started|Stopped) working|^Created$/.test(e.text)),
      )
    )
      worked.push(line);
  }

  const isBlocked = t => roleOf(t.status) === 'blocked' || blockers(t).length > 0;
  const open = live.filter(t => !t.archived && roleOf(t.status) !== 'done');
  const rank = t =>
    (t.id === opts.active ? 0 : 10) +
    (roleOf(t.status) === 'active' ? 0 : 5) +
    (t.due && t.due <= todayStr ? 0 : 3) +
    (+t.priority || 3);
  const todayList = open
    .filter(
      t =>
        !isBlocked(t) &&
        (t.id === opts.active ||
          roleOf(t.status) === 'active' ||
          (roleOf(t.status) === 'todo' && t.due && t.due <= todayStr)),
    )
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 8)
    .map(t => ref(t) + (t.due && t.due < todayStr ? ' (overdue)' : t.due === todayStr ? ' (due today)' : ''));
  const blocked = open.filter(isBlocked).map(t => {
    const by = blockers(t);
    return ref(t) + (by.length ? ` (waiting on ${by.map(b => b.id).join(', ')})` : '');
  });

  const label = opts.dayName ? opts.dayName(new Date(since)) : 'yesterday';
  const out = [];
  const section = (title, items, empty) => {
    out.push(`*${title}*`);
    if (items.length) items.forEach(i => out.push('- ' + i));
    else out.push(empty);
    out.push('');
  };
  section(`Since ${label}`, done.map(l => 'Done: ' + l).concat(worked), '- Nothing recorded on tickets');
  section('Today', todayList, '- Nothing in progress yet');
  section('Blocked', blocked, '- Nothing');
  return {
    markup: out.join('\n').trim(),
    counts: { done: done.length, worked: worked.length, today: todayList.length, blocked: blocked.length },
  };
}
