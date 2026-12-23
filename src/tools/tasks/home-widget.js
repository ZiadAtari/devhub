/* =============================================================================
   TASKS HOME SLOTS: independent, composable Daily Notes, Standup, and Up Next.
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
const NOTES_EVENT = 'devhub:notes-updated';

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

export const tasksNotesWidget = {
  id: 'tasks-notes',
  order: 10,
  title: 'Daily Notes',
  desc: 'Per-day scratchpad & ticket links',
  defaultSpan: 'wide',
  onArg(arg) {
    if (arg === 'notes') document.querySelector('#hn-ed .rx-ed')?.focus();
  },
  render(box, { arg, go }) {
    const { $ } = DevHub;
    box.innerHTML = `<div class="hn" id="hn">
      <div class="hm-slot-head">
        <i class="hm-slot-notch" aria-hidden="true"></i>
        <span class="hm-slot-title">Notes</span>
        <span class="hm-slot-meta" id="hn-day"></span>
        <div class="spacer"></div>
        <button type="button" class="btn sm icon ghost" id="hn-prev" title="Previous day" aria-label="Previous day">‹</button>
        <button type="button" class="btn sm ghost" id="hn-today">Today</button>
        <button type="button" class="btn sm icon ghost" id="hn-next" title="Next day" aria-label="Next day">›</button>
      </div>
      <div class="hm-slot-body">
        <div id="hn-ed"></div>
      </div>
    </div>`;

    let day = dayStr(new Date());
    let saved = notes.get(day); // what the editor was last given or last saved
    const save = v => {
      if (v === saved) return;
      saved = v;
      notes.set(day, v);
    };
    const ed = createEditor(
      $('#hn-ed', box),
      editorOpts({
        value: notes.get(day),
        placeholder: 'Notes, links, checklists… (# to link a ticket)',
        minHeight: 156,
        onChange: v => {
          save(v);
          window.dispatchEvent(new CustomEvent(NOTES_EVENT));
        },
        onRef: id => go('tasks', id),
      }),
    );

    const showDay = d => {
      const v = ed.value;
      if (v !== saved) {
        save(v);
        window.dispatchEvent(new CustomEvent(NOTES_EVENT));
      }
      day = d;
      saved = notes.get(day);
      ed.set(saved);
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
      if (!external || notes.get(day) === saved) return;
      const typing = ed.input.contains(document.activeElement);
      saved = notes.get(day);
      ed.set(saved);
      if (typing) ed.focus();
    });

    if (arg === 'notes') setTimeout(() => ed.focus(), 0);

    return () => {
      save(ed.value);
      offNotes();
    };
  },
};

export const tasksStandupWidget = {
  id: 'tasks-standup',
  order: 14,
  title: 'Standup',
  desc: 'Auto-built status for Slack, Jira & MD',
  defaultSpan: 'narrow',
  render(box, { esc, icon }) {
    const { $ } = DevHub;
    box.innerHTML = `<div class="su" id="su">
      <div class="hm-slot-head">
        <i class="hm-slot-notch" aria-hidden="true"></i>
        <span class="hm-slot-title">Standup</span>
        <span class="hm-slot-meta" id="su-since"></span>
        <div class="spacer"></div>
        <select class="input sm hm-slot-sel" id="su-week" aria-label="Work week" title="Work week for standup range">${Object.entries(
          WEEKS,
        )
          .map(([k, w]) => `<option value="${k}">${esc(w.label)}</option>`)
          .join('')}</select>
      </div>
      <div class="hm-slot-body su-body">
        <div class="su-out md" id="su-out"></div>
        <div class="su-foot">
          <label class="check" title="Include today's notes in standup"><input type="checkbox" id="su-notes" aria-label="Include today's notes in standup"><span>Notes</span></label>
          <div class="spacer"></div>
          <button type="button" class="btn sm" data-su="slack">${icon('copy', 13)} Slack</button>
          <button type="button" class="btn sm" data-su="jira">Jira</button>
          <button type="button" class="btn sm" data-su="md">MD</button>
        </div>
      </div>
    </div>`;

    let week = DevHub.store.get('standup-week', defaultWeek());
    $('#su-week', box).value = week;
    $('#su-notes', box).checked = !!DevHub.store.get('standup-notes', false);
    let su = '';

    function standup() {
      const now = new Date(),
        since = previousWorkday(now, WEEKS[week].days);
      const label = since.toLocaleDateString(undefined, { weekday: 'long' });
      const sinceShort = since.toLocaleDateString(undefined, { weekday: 'short' });
      const r = buildStandup(DB.all(), {
        now,
        since,
        active: (DB.active()?.t || {}).id,
        blockers: t => DB.openBlockers(t),
        roleOf: s => DB.roleOf(s),
        doneNames: DB.columns()
          .filter(c => c.role === 'done')
          .map(c => c.name),
        dayName: () => label,
      });
      su = r.markup;
      const todayNotes = notes.get(dayStr(now)).trim();
      if ($('#su-notes', box).checked && todayNotes) su += '\n\n*Notes*\n' + todayNotes;
      $('#su-since', box).textContent = 'since ' + sinceShort;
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

    const onNotesEvt = () => standup();
    window.addEventListener(NOTES_EVENT, onNotesEvt);
    const offNotes = notes.on(() => standup());
    const onDb = () => standup();
    DB.listeners.add(onDb);

    return () => {
      window.removeEventListener(NOTES_EVENT, onNotesEvt);
      offNotes();
      DB.listeners.delete(onDb);
    };
  },
};

export const tasksQueueWidget = {
  id: 'tasks-queue',
  order: 12,
  title: 'Up Next',
  desc: 'Active ticket queue & counters',
  defaultSpan: 'mid',
  render(box, { esc, icon }) {
    const paint = () => {
      const s = DB.stats();
      const today = DevHub.todayStr();
      const next = DB.all()
        .filter(t => {
          const r = DB.roleOf(t.status);
          return !t.archived && r !== 'done' && r !== 'backlog';
        })
        .sort((a, b) => DB.urgency(a) - DB.urgency(b))
        .slice(0, 7);

      box.innerHTML = `<div class="upnext">
        <div class="hm-slot-head">
          <i class="hm-slot-notch" aria-hidden="true"></i>
          <span class="hm-slot-title">Up Next</span>
          <span class="hm-slot-meta">${next.length}</span>
          <div class="spacer"></div>
          <button type="button" class="btn sm ghost" data-go="tasks">Board</button>
        </div>
        <button type="button" class="stats" data-go="tasks" aria-label="Open Tasks board (${s.open} open)">
          <span class="stat acc"><span class="k"><i class="sdot"></i>Doing</span><span class="n">${s.doing}</span></span>
          <span class="stat warn"><span class="k"><i class="sdot"></i>Today</span><span class="n">${s.today}</span></span>
          <span class="stat ${s.overdue ? 'err' : ''}"><span class="k"><i class="sdot"></i>Late</span><span class="n">${s.overdue}</span></span>
          <span class="stat"><span class="k"><i class="sdot"></i>Open</span><span class="n">${s.open}</span></span>
        </button>
        <div class="next">${
          next.length
            ? next
                .map(
                  t =>
                    `<button type="button" class="next-item pr-${t.priority}" data-t="${esc(t.id)}"><span class="pdot"></span><span class="tid">${esc(t.id)}</span><span class="t">${esc(t.title || 'Untitled')}</span>${t.due ? `<span class="due ${t.due < today ? 'over' : t.due === today ? 'today' : ''}">${icon('cal', 12)} ${esc(fmtDue(t.due))}</span>` : ''}<span class="chip">${esc(statusName(t.status))}</span></button>`,
                )
                .join('')
            : `<button type="button" class="next-item" data-go="tasks"><span class="muted">No active tickets. Open Board and press <span class="kbd">N</span>.</span></button>`
        }</div>
      </div>`;
    };

    paint();
    DB.listeners.add(paint);
    return () => DB.listeners.delete(paint);
  },
};

export const tasksHomeWidgets = [tasksNotesWidget, tasksStandupWidget, tasksQueueWidget];

export const tasksHomeWidget = {
  id: 'tasks',
  order: 10,
  title: 'Workspace & Tasks',
  desc: 'Daily notes, standup & up next',
  onArg(arg) {
    tasksNotesWidget.onArg(arg);
  },
  render(box, ctx) {
    box.innerHTML = '';
    const cleanups = tasksHomeWidgets.map(w => {
      const slot = document.createElement('div');
      box.appendChild(slot);
      return w.render(slot, ctx);
    });
    return () => cleanups.forEach(fn => typeof fn === 'function' && fn());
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
