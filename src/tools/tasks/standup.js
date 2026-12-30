/* =============================================================================
   STANDUP: a short status to send to a manager: what was finished today, what is
   being worked on and what is stalled, with subtasks under their top ticket. Returns markup (the Tasks
   syntax) and plain text. Pure: no DOM, no storage.
   ============================================================================= */
import { buildFocus } from './focus.js';

const short = (s, n = 80) => {
  s = String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
export const ticketTitle = t => short(t.title || 'Untitled');
export const shortDate = ms => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

/** Why a ticket is stalled, or '' for one that is not. */
export function stallReason(e) {
  if (e.blockers?.length) return 'blocked by ' + e.blockers.map(b => short(b.title || b.id, 50)).join(', ');
  if (e.idleSince) return 'no update since ' + shortDate(e.idleSince);
  if (e.note !== undefined) return e.note ? 'blocked: ' + e.note : 'blocked';
  return '';
}

/** opts: see buildFocus. Returns { markup, text, focus, counts: { done, working, stalled } } */
export function buildStandup(tasks, opts = {}) {
  const now = opts.now || new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const focus = buildFocus(tasks, opts);

  const line = (t, e, finished, progress = '') => {
    const why = e
      ? [stallReason(e), t.due && t.due < today && !finished ? 'overdue' : ''].filter(Boolean).join(', ')
      : '';
    return ticketTitle(t) + progress + (why ? ': ' + why : '');
  };
  const lines = (groups, finished) =>
    groups.flatMap(g => [
      '- ' + line(g.root, g.self, finished, g.total && !finished ? ` (${g.done}/${g.total} subtasks done)` : ''),
      ...g.subs.map(e => '  - ' + line(e.t, e, finished)),
    ]);

  const sections = [
    ['Done today', lines(focus.done, true)],
    ['Working on', lines(focus.working)],
    ['Stalled', lines(focus.stalled)],
  ].filter(([, l]) => l.length);
  const empty = 'Nothing finished today, in progress or stalled.';
  const format = head => sections.map(([title, l]) => [head(title), ...l].join('\n')).join('\n\n') || empty;
  const count = groups => groups.reduce((n, g) => n + (g.self ? 1 : 0) + g.subs.length, 0);
  return {
    markup: format(t => `*${t}*`),
    text: format(t => t),
    focus,
    counts: { done: count(focus.done), working: count(focus.working), stalled: count(focus.stalled) },
  };
}
