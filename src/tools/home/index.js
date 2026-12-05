/* =============================================================================
   HOME
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './home.css';
import { bannerHTML } from '../../core/storage-ui.js';

DevHub.register({
  id: 'home', order: 0, name: 'Home', group: '', icon: 'home', desc: '',
  render(el) {
    const { icon, esc, go } = DevHub, T = DevHub.tasks;
    const s = T.stats(), today = DevHub.todayStr();
    const d = new Date();
    const next = T.all().filter(t => !t.archived && t.status !== 'done' && t.status !== 'backlog')
      .sort((a, b) => T.urgency(a) - T.urgency(b)).slice(0, 7);
    el.innerHTML = `<div style="max-width:1100px">
      <div class="home-banner">${bannerHTML()}</div>
      <div class="h2">${esc(d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))}</div>
      <div class="stats">
        <div class="stat acc" data-go="tasks"><div class="k">In progress</div><div class="n">${s.doing}</div></div>
        <div class="stat warn" data-go="tasks"><div class="k">Due today</div><div class="n">${s.today}</div></div>
        <div class="stat ${s.overdue ? 'err' : ''}" data-go="tasks"><div class="k">Overdue</div><div class="n">${s.overdue}</div></div>
        <div class="stat" data-go="tasks"><div class="k">Open tickets</div><div class="n">${s.open}</div></div>
      </div>
      <div class="h2">Up next</div>
      <div class="next">${next.length ? next.map(t => `<div class="next-item pr-${t.priority}" data-t="${esc(t.id)}"><span class="pdot"></span><span class="tid">${esc(t.id)}</span><span class="t">${esc(t.title || 'Untitled')}</span>${t.due ? `<span class="due ${t.due < today ? 'over' : t.due === today ? 'today' : ''}">${icon('cal', 12)} ${esc(T.fmtDue(t.due))}</span>` : ''}<span class="chip">${esc(T.statusName(t.status))}</span></div>`).join('')
        : `<div class="next-item" data-go="tasks"><span class="muted">Nothing queued. Open Tasks and press <span class="kbd">N</span> to add a ticket.</span></div>`}</div>
      <div class="h2">Tools</div>
      <div class="tools">${DevHub.tools.filter(t => t.id !== 'home').map(t => `<div class="tool-card" data-go="${t.id}"><div class="tool-ic">${icon(t.icon, 18)}</div><div><b>${esc(t.name)}</b><span>${esc(t.desc || '')}</span></div></div>`).join('')}</div>
      <div class="privacy">${icon('shield')}<div><b>Nothing is sent over the network.</b> This page's security policy blocks every request. Tool inputs such as passwords, tokens and keys are never saved. Only tickets and settings are kept, in this browser's storage or in a file you choose.</div></div>
    </div>`;
    el.addEventListener('click', e => {
      const t = e.target.closest('[data-t]'); if (t) return go('tasks', t.dataset.t);
      const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go);
    });
  }
});
