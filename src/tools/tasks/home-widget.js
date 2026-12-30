/* =============================================================================
   TASKS HOME SLOTS: independent, composable Daily Notes, Standup, and Up Next.
   Loaded only when `tasks` is included in the build.
   ============================================================================= */
import DevHub from '../../core/hub.js';
import { createEditor } from '../../lib/editor.js';
import { render as renderMarkup } from '../../lib/markup.js';
import { DB } from './db.js';
import { editorOpts } from './ticket.js';
import { buildStandup, stallReason, ticketTitle, shortDate } from './standup.js';
import { buildFocus } from './focus.js';
import { getWorkdays } from '../../core/workdays.js';
import { notes, dayStr, shiftDay, dayDate } from './notes.js';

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
        onChange: save,
        onRef: id => go('tasks', id),
      }),
    );

    const showDay = d => {
      const v = ed.value;
      save(v);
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

// what Standup and Up Next both need from the board
function focusOptions() {
  return {
    workdays: getWorkdays(),
    active: (DB.active()?.t || {}).id,
    roleOf: s => DB.roleOf(s),
    blockers: t => DB.openBlockers(t),
    rank: t => DB.urgency(t),
  };
}

// formatted text for chat and email, with a plain fallback
async function copyStandup(su) {
  try {
    const part = (type, v) => [type, new Blob([v], { type })];
    await navigator.clipboard.write([
      new ClipboardItem(Object.fromEntries([part('text/html', renderMarkup(su.markup)), part('text/plain', su.text)])),
    ]);
    DevHub.toast('Standup copied', 'ok');
  } catch (e) {
    DevHub.copy(su.text, 'Standup');
  }
}

export const tasksStandupWidget = {
  id: 'tasks-standup',
  order: 14,
  title: 'Standup',
  desc: 'Short status for your manager',
  defaultSpan: 'narrow',
  render(box, { icon }) {
    const { $ } = DevHub;
    box.innerHTML = `<div class="su" id="su">
      <div class="hm-slot-head">
        <i class="hm-slot-notch" aria-hidden="true"></i>
        <span class="hm-slot-title">Standup</span>
        <div class="spacer"></div>
        <button type="button" class="btn sm ghost" data-su="copy">${icon('copy', 13)} Copy</button>
      </div>
      <div class="hm-slot-body su-body">
        <div class="su-out md" id="su-out"></div>
      </div>
    </div>`;

    let su;
    const paint = () => {
      su = buildStandup(DB.all(), focusOptions());
      $('#su-out', box).innerHTML = renderMarkup(su.markup);
    };

    paint();
    $('#su', box).addEventListener('click', e => {
      if (e.target.closest('[data-su]')) copyStandup(su);
    });

    DB.listeners.add(paint);
    return () => DB.listeners.delete(paint);
  },
};

export const tasksQueueWidget = {
  id: 'tasks-queue',
  order: 12,
  title: 'Up Next',
  desc: 'Working on, stalled and next tickets',
  defaultSpan: 'mid',
  render(box, { esc }) {
    const paint = () => {
      const today = DevHub.todayStr();
      const opts = focusOptions();
      const focus = buildFocus(DB.all(), opts);

      const meta = e => {
        const running = e.t.id === opts.active ? '<span class="un-meta now">working now</span>' : '';
        const due = !e.t.due
          ? ''
          : e.t.due < today
            ? '<span class="un-meta over">overdue</span>'
            : `<span class="un-meta">${e.t.due === today ? 'due today' : 'due ' + esc(shortDate(e.t.due + 'T00:00:00'))}</span>`;
        return running + due;
      };
      const row = (t, entry, cls, extra = '') => {
        const why = entry ? stallReason(entry) : '';
        return `<button type="button" class="next-item ${cls}" data-t="${esc(t.id)}"><span class="un-line"><span class="t">${esc(ticketTitle(t))}</span>${entry ? meta(entry) : ''}${extra}</span>${why ? `<span class="un-why" title="${esc(why)}">${esc(why)}</span>` : ''}</button>`;
      };
      const group = g =>
        `<div class="un-group">${row(g.root, g.self, g.self ? '' : 'un-head', g.total ? `<span class="un-count" title="${g.done} of ${g.total} subtasks done">${g.done}/${g.total}</span>` : '')}${g.subs
          .map(e => row(e.t, e, 'un-child'))
          .join('')}</div>`;
      const section = (key, title, groups) =>
        groups.length
          ? `<section class="un-sec un-${key}"><h4>${title}<span class="un-n">${groups.reduce((n, g) => n + (g.self ? 1 : 0) + g.subs.length, 0)}</span></h4>${groups.map(group).join('')}</section>`
          : '';

      const body =
        section('working', 'Working on', focus.working) +
        section('stalled', 'Stalled', focus.stalled) +
        section('next', 'Next', focus.next);

      box.innerHTML = `<div class="upnext">
        <div class="hm-slot-head">
          <i class="hm-slot-notch" aria-hidden="true"></i>
          <span class="hm-slot-title">Up Next</span>
          <div class="spacer"></div>
          <button type="button" class="btn sm ghost" data-go="tasks">Board</button>
        </div>
        <div class="next">${
          body ||
          `<button type="button" class="next-item" data-go="tasks"><span class="muted">No active tickets. Open Board and press <span class="kbd">N</span>.</span></button>`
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
    label: 'Copy standup',
    icon: 'copy',
    kw: 'standup daily scrum yesterday today blocked status update',
    run: () => {
      DevHub.go('home');
      setTimeout(() => document.querySelector('[data-su="copy"]')?.click(), 50);
    },
  },
];
