/* =============================================================================
   HOME
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './home.css';
import { bannerHTML } from '../../core/storage-ui.js';
import { createEditor } from '../../core/editor.js';
import { render as renderMarkup, toSlack, toJira, toMarkdown } from '../../core/markup.js';
import { editorOpts } from '../tasks/ticket.js';
import { buildStandup, previousWorkday } from './standup.js';
import { notes, dayStr, shiftDay, dayDate } from './notes.js';

// Work weeks for the standup's "since last working day" (0 = Sunday)
const WEEKS = {
  'mon-fri': { label: 'Mon–Fri', days: [1, 2, 3, 4, 5] },
  'sun-thu': { label: 'Sun–Thu', days: [0, 1, 2, 3, 4] },
  'mon-sat': { label: 'Mon–Sat', days: [1, 2, 3, 4, 5, 6] },
  all: { label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
};

DevHub.register({
  id: 'home',
  order: 0,
  name: 'Home',
  group: '',
  icon: 'home',
  desc: '',
  render(el, ctx) {
    const { icon, esc, go, $ } = DevHub,
      T = DevHub.tasks;
    const s = T.stats(),
      today = DevHub.todayStr();
    const d = new Date();
    const next = T.all()
      .filter(t => !t.archived && t.status !== 'done' && t.status !== 'backlog')
      .sort((a, b) => T.urgency(a) - T.urgency(b))
      .slice(0, 7);
    const groups = [];
    DevHub.tools
      .filter(t => t.id !== 'home')
      .forEach(t => {
        let g = groups.find(x => x[0] === t.group);
        if (!g) groups.push((g = [t.group, []]));
        g[1].push(t);
      });
    el.innerHTML = `<div style="max-width:1100px">
      <div class="home-banner">${bannerHTML()}</div>
      <div class="hsmart"><div class="hsmart-in">${icon('wand', 18)}<textarea id="hm-smart" rows="1" spellcheck="false" placeholder="Paste anything: an error, a log, a JWT, JSON, a curl command, a cron expression, a UUID, a certificate… DevHub picks the tool."></textarea></div><div class="hsmart-out" id="hm-smart-out"></div></div>
      <div class="h2">${esc(d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))}</div>
      <div class="stats">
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
                  `<div class="next-item pr-${t.priority}" data-t="${esc(t.id)}"><span class="pdot"></span><span class="tid">${esc(t.id)}</span><span class="t">${esc(t.title || 'Untitled')}</span>${t.due ? `<span class="due ${t.due < today ? 'over' : t.due === today ? 'today' : ''}">${icon('cal', 12)} ${esc(T.fmtDue(t.due))}</span>` : ''}<span class="chip">${esc(T.statusName(t.status))}</span></div>`,
              )
              .join('')
          : `<div class="next-item" data-go="tasks"><span class="muted">Nothing queued. Open Tasks and press <span class="kbd">N</span> to add a ticket.</span></div>`
      }</div>
      <div class="h2">Tools</div>
      ${groups.map(([g, ts]) => `<div class="tool-group"><div class="tool-group-name">${esc(g)}</div><div class="tools">${ts.map(t => `<div class="tool-card" data-go="${t.id}"><div class="tool-ic">${icon(t.icon, 18)}</div><div><b>${esc(t.name)}</b><span>${esc(t.desc || '')}</span></div></div>`).join('')}</div></div>`).join('')}
      <div class="privacy">${icon('shield')}<div><b>Nothing is sent over the network.</b> This page's security policy blocks every request. Tool inputs such as passwords, tokens and keys are never saved. Only tickets and settings are kept, in this browser's storage or in a file you choose.</div></div>
    </div>`;
    const sm = $('#hm-smart', el),
      so = $('#hm-smart-out', el);
    const smart = () => {
      const v = sm.value.trim();
      sm.style.height = 'auto';
      sm.style.height = Math.min(220, sm.scrollHeight) + 'px';
      const hits = v ? DevHub.detect(v).filter(h => DevHub.byId[h.tool]) : [];
      so.innerHTML = hits.length
        ? `<span class="faint">Looks like ${esc(hits[0].what)}:</span>` +
          hits
            .slice(0, 5)
            .map(
              (h, i) =>
                `<button class="btn sm${i ? '' : ' primary'}" data-smart="${h.tool}">${icon(DevHub.byId[h.tool].icon, 14)} ${esc(h.label)}</button>`,
            )
            .join('')
        : '';
    };
    sm.addEventListener('input', smart);
    sm.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        const b = $('[data-smart]', so);
        if (b) {
          e.preventDefault();
          b.click();
        }
      }
    });
    so.addEventListener('click', e => {
      const b = e.target.closest('[data-smart]');
      if (b) DevHub.send(b.dataset.smart, sm.value.trim());
    });

    /* ---- daily notes ---- */
    let day = dayStr(new Date());
    const ed = createEditor(
      $('#hn-ed', el),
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
      const v = ed.value; // flushes a pending edit to the day it was typed on
      if (v !== notes.get(day)) notes.set(day, v);
      day = d;
      ed.set(notes.get(day));
      const t = dayStr(new Date());
      $('#hn-day', el).textContent =
        day === t
          ? 'today'
          : dayDate(day).toLocaleDateString(undefined, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              year: day.slice(0, 4) === t.slice(0, 4) ? undefined : 'numeric',
            });
      $('#hn-today', el).disabled = day === t;
      $('#hn-next', el).disabled = day >= t;
    };
    $('#hn-prev', el).onclick = () => showDay(shiftDay(day, -1));
    $('#hn-next', el).onclick = () => showDay(shiftDay(day, 1));
    $('#hn-today', el).onclick = () => showDay(dayStr(new Date()));
    showDay(day);
    const offNotes = notes.on(({ external }) => {
      if (external && !ed.input.contains(document.activeElement)) ed.set(notes.get(day));
    });

    /* ---- standup ---- */
    let week = DevHub.store.get('standup-week', defaultWeek());
    $('#su-week', el).value = week;
    $('#su-notes', el).checked = !!DevHub.store.get('standup-notes', false);
    let su = '';
    function standup() {
      const now = new Date(),
        since = previousWorkday(now, WEEKS[week].days);
      const label = since.toLocaleDateString(undefined, { weekday: 'long' });
      const r = buildStandup(T.all(), {
        now,
        since,
        active: (T.active() || {}).id,
        blockers: t => T.blockers(t),
        dayName: () => label,
      });
      su = r.markup;
      const today = notes.get(dayStr(now)).trim();
      if ($('#su-notes', el).checked && today) su += '\n\n*Notes*\n' + today;
      $('#su-since', el).textContent = 'since ' + label;
      $('#su-out', el).innerHTML = renderMarkup(su, { refs: id => DevHub.tasks.ref(id) });
    }
    standup();
    $('#su-week', el).onchange = e => {
      week = e.target.value;
      DevHub.store.set('standup-week', week);
      standup();
    };
    $('#su-notes', el).onchange = e => {
      DevHub.store.set('standup-notes', e.target.checked);
      standup();
    };
    $('#su', el).addEventListener('click', e => {
      const b = e.target.closest('[data-su]');
      if (!b) return;
      const f = b.dataset.su;
      DevHub.copy(f === 'slack' ? toSlack(su) : f === 'jira' ? toJira(su) : toMarkdown(su), 'Standup');
    });
    if (ctx && ctx.arg === 'notes') setTimeout(() => ed.focus(), 0);

    el.addEventListener('click', e => {
      const t = e.target.closest('[data-t]');
      if (t) return go('tasks', t.dataset.t);
      const g = e.target.closest('[data-go]');
      if (g) go(g.dataset.go);
    });
    return () => {
      const v = ed.value;
      if (v !== notes.get(day)) notes.set(day, v);
      offNotes();
    };
  },
  onArg(arg) {
    if (arg === 'notes') document.querySelector('#hn-ed .rx-ed')?.focus();
  },
});

// The browser's work week where it knows it (Intl weekInfo), otherwise Monday to Friday.
function defaultWeek() {
  try {
    const loc = new Intl.Locale(navigator.language);
    const info = loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo;
    const we = (info && info.weekend) || [];
    if (we.includes(5) && we.includes(6)) return 'sun-thu';
  } catch (e) {}
  return 'mon-fri';
}

DevHub.paletteSources.push(() => [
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
]);
