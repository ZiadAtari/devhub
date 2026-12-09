/* =============================================================================
   HOME
   ============================================================================= */
import DevHub from '../../core/hub.js';
import './home.css';
import { bannerHTML } from '../../core/storage-ui.js';

DevHub.register({
  id: 'home',
  order: 0,
  name: 'Home',
  group: '',
  icon: 'home',
  desc: '',
  render(el) {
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
    el.addEventListener('click', e => {
      const t = e.target.closest('[data-t]');
      if (t) return go('tasks', t.dataset.t);
      const g = e.target.closest('[data-go]');
      if (g) go(g.dataset.go);
    });
  },
});
