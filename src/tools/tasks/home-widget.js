/* =============================================================================
   TASKS HOME DASHBOARD: stats, daily notes, standup generator, and Up Next.
   Loaded only when `tasks` is included in the build.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { createEditor } from '../../lib/editor.js';
import { render as renderMarkup, toSlack, toJira, toMarkdown } from '../../lib/markup.js';
import { DB, statusName } from './db.js';
import { editorOpts } from './ticket.js';
import { buildStandup, previousWorkday } from './standup.js';
import { notes, dayStr, shiftDay, dayDate } from './notes.js';

const fmtDue = due => new Date(due + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

const WEEKS = {
  'mon-fri': { label: 'Mon–Fri', days: [1, 2, 3, 4, 5] },
  'sun-thu': { label: 'Sun–Thu', days: [0, 1, 2, 3, 4] },
  'mon-sat': { label: 'Mon–Sat', days: [1, 2, 3, 4, 5, 6] },
  all: { label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
};

function defaultWeek() {
  try {
    const loc = new Intl.Locale(navigator.language);
    const info = loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo;
    const we = (info && info.weekend) || [];
    if (we.includes(5) && we.includes(6)) return 'sun-thu';
  } catch (e) {}
  return 'mon-fri';
}

export const tasksHomeWidget = {
  order: 10,
  onArg(arg) {
    if (arg === 'notes') document.querySelector('#hn-ed .rx-ed')?.focus();
  },
  render(box, { arg, go, esc, icon }) {
    const { $ } = DevHub;
    const s = DB.stats();
    const today = DevHub.todayStr();
    const next = DB.all()
      .filter(t => !t.archived && t.status !== 'done' && t.status !== 'backlog')
      .sort((a, b) => DB.urgency(a) - DB.urgency(b))
      .slice(0, 7);

    box.innerHTML = `<div class="stats">
        <div class="stat acc" data-go="tasks"><div class="k">In progress</div><div class="n">${s.doing}</div></div>
        <div class="stat warn" data-go="tasks"><div class="k">Due today</div><div class="n">${s.today}</div></div>
        <div class="stat ${s.overdue ? 'err' : ''}" data-go="tasks"><div class="k">Overdue</div><div class="n">${s.overdue}</div></div>
        <div class="stat" data-go="tasks"><div class="k">Open tickets</div><div class="n">${s.open}</div></div>
      </div>
      <div class="today">
        <section class="panel hn" id="hn">
          <div class="hn-h"><b>Notes</b><span class="muted" id="hn-day"></span><div class="spacer"></div>
            <button class="btn sm icon" id="hn-prev" title="Previous day">‹</button><button class="btn sm" id="hn-today">Today</button><button class="btn sm icon" id="hn-next" title="Next day">›</button></div>
          <div id="hn-ed"></div>
        </section>
        <section class="panel su" id="su">
          <div class="hn-h"><b>Standup</b><span class="muted" id="su-since"></span><div class="spacer"></div>
            <select class="input sm" id="su-week" title="Your work week, for &quot;since the last working day&quot;">${Object.entries(
              WEEKS,
            )
              .map(([k, w]) => `<option value="${k}">${esc(w.label)}</option>`)
              .join('')}</select></div>
          <div class="su-out md" id="su-out"></div>
          <div class="su-foot"><label class="check"><input type="checkbox" id="su-notes"> Add today's notes</label><div class="spacer"></div>
            <button class="btn sm primary" data-su="slack">${icon('copy', 13)} Slack</button><button class="btn sm" data-su="jira">Jira</button><button class="btn sm" data-su="md">Markdown</button></div>
        </section>
      </div>
      <div class="h2">Up next</div>
      <div class="next">${
        next.length
          ? next
              .map(
                t =>
                  `<div class="next-item pr-${t.priority}" data-t="${esc(t.id)}"><span class="pdot"></span><span class="tid">${esc(t.id)}</span><span class="t">${esc(t.title || 'Untitled')}</span>${t.due ? `<span class="due ${t.due < today ? 'over' : t.due === today ? 'today' : ''}">${icon('cal', 12)} ${esc(fmtDue(t.due))}</span>` : ''}<span class="chip">${esc(statusName(t.status))}</span></div>`,
              )
              .join('')
          : `<div class="next-item" data-go="tasks"><span class="muted">Nothing queued. Open Tasks and press <span class="kbd">N</span> to add a ticket.</span></div>`
      }</div>`;

    /* ---- daily notes ---- */
    let day = dayStr(new Date());
    const ed = createEditor(
      $('#hn-ed', box),
      editorOpts({
        value: notes.get(day),
        placeholder: 'Notes for today: what you are doing, links, commands, a checklist…  Type # to link a ticket.',
        minHeight: 150,
        onChange: v => {
          notes.set(day, v);
          standup();
        },
        onRef: id => go('tasks', id),
      }),
    );
    const showDay = d => {
      const v = ed.value;
      if (v !== notes.get(day)) notes.set(day, v);
      day = d;
      ed.set(notes.get(day));
      const t = dayStr(new Date());
      $('#hn-day', box).textContent =
        day === t
          ? 'today'
          : dayDate(day).toLocaleDateString(undefined, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: day.slice(0, 4) === t.slice(0, 4) ? undefined : 'numeric',
            });
      $('#hn-today', box).disabled = day === t;
      $('#hn-next', box).disabled = day >= t;
    };
    $('#hn-prev', box).onclick = () => showDay(shiftDay(day, -1));
    $('#hn-next', box).onclick = () => showDay(shiftDay(day, 1));
    $('#hn-today', box).onclick = () => showDay(dayStr(new Date()));
    showDay(day);
    const offNotes = notes.on(({ external }) => {
      if (external && !ed.input.contains(document.activeElement)) ed.set(notes.get(day));
    });

    /* ---- standup ---- */
    let week = DevHub.store.get('standup-week', defaultWeek());
    $('#su-week', box).value = week;
    $('#su-notes', box).checked = !!DevHub.store.get('standup-notes', false);
    let su = '';
    function standup() {
      const now = new Date(),
        since = previousWorkday(now, WEEKS[week].days);
      const label = since.toLocaleDateString(undefined, { weekday: 'long' });
      const r = buildStandup(DB.all(), {
        now,
        since,
        active: (DB.active()?.t || {}).id,
        blockers: t => DB.openBlockers(t),
        dayName: () => label,
      });
      su = r.markup;
      const todayNotes = notes.get(dayStr(now)).trim();
      if ($('#su-notes', box).checked && todayNotes) su += '\n\n*Notes*\n' + todayNotes;
      $('#su-since', box).textContent = 'since ' + label;
      $('#su-out', box).innerHTML = renderMarkup(su, { refs: id => DB.ref(id) });
    }
    standup();
    $('#su-week', box).onchange = e => {
      week = e.target.value;
      DevHub.store.set('standup-week', week);
      standup();
    };
    $('#su-notes', box).onchange = e => {
      DevHub.store.set('standup-notes', e.target.checked);
      standup();
    };
    $('#su', box).addEventListener('click', e => {
      const b = e.target.closest('[data-su]');
      if (!b) return;
      const f = b.dataset.su;
      DevHub.copy(f === 'slack' ? toSlack(su) : f === 'jira' ? toJira(su) : toMarkdown(su), 'Standup');
    });
    if (arg === 'notes') setTimeout(() => ed.focus(), 0);

    return () => {
      const v = ed.value;
      if (v !== notes.get(day)) notes.set(day, v);
      offNotes();
    };
  },
};

export const tasksHomePalette = () => [
  {
    section: 'Actions',
    label: "Today's notes",
    icon: 'note',
    kw: 'daily note scratchpad journal today log',
    run: () => DevHub.go('home', 'notes'),
  },
  {
    section: 'Actions',
    label: 'Copy standup for Slack',
    icon: 'copy',
    kw: 'standup daily scrum yesterday today blocked status update',
    run: () => {
      DevHub.go('home');
      setTimeout(() => document.querySelector('[data-su="slack"]')?.click(), 50);
    },
  },
];
