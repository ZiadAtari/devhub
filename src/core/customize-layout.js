/* Customize > Layout (Home modules & Workbench) section renderer. */
import Hub from './hub.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { toast, confirmDialog } from './ui.js';
import { appearance, homeLayout } from './appearance.js';
import { getHomeModules } from './home.js';
import { getWorkdays, setWorkdays, weekStart } from './workdays.js';

// only Tasks counts working days, so a build without it has no such setting
function workdaysSection() {
  if (!Hub.tools.some(t => t.id === 'tasks')) return '';
  const days = getWorkdays(),
    start = weekStart(days);
  const buttons = Array.from({ length: 7 }, (_, i) => (start + i) % 7)
    .map(d => {
      const day = new Date(2026, 1, 1 + d); // 1 Feb 2026 is a Sunday
      const on = days.includes(d);
      return `<button type="button" data-workday="${d}" class="${on ? 'on' : ''}" aria-pressed="${on}" aria-label="${esc(day.toLocaleDateString(undefined, { weekday: 'long' }))}">${esc(day.toLocaleDateString(undefined, { weekday: 'short' }))}</button>`;
    })
    .join('');
  return `<section class="settings-sec"><div class="settings-sec-head"><h3>Working days</h3></div><div class="app-opts"><div class="app-opt-row"><span class="app-opt-lbl">Days</span><div class="seg multi" role="group" aria-label="Working days">${buttons}</div></div></div><div class="faint" style="font-size:12px;margin-top:8px">Standup and Up Next skip other days when they look for stalled tickets.</div></section>`;
}

export function renderLayoutSection(body, { rerender }) {
  const app = appearance.get(),
    mods = getHomeModules(),
    modIds = mods.map(m => m.id);
  body.innerHTML = `<section class="settings-sec"><div class="settings-sec-head"><h3>Shell &amp; Sidebar</h3></div><div class="app-opts"><div class="app-opt-row"><span class="app-opt-lbl">Shell</span><div class="seg">${appearance
    .listShells()
    .map(
      s =>
        `<button type="button" data-shell-pick="${esc(s.id)}" class="${app.shell === s.id ? 'on' : ''}">${esc(s.name)}</button>`,
    )
    .join('')}</div></div><div class="app-opt-row"><span class="app-opt-lbl">Width</span><div class="seg">${[
    ['expanded', 'Expanded'],
    ['compact', 'Compact'],
    ['collapsed', 'Icon rail'],
  ]
    .map(([v, t]) => `<button type="button" data-sb-mode="${v}" class="${app.sidebar === v ? 'on' : ''}">${t}</button>`)
    .join(
      '',
    )}</div></div><div class="app-opt-row"><span class="app-opt-lbl">Nav groups</span><div class="row" style="gap:6px"><button type="button" class="btn sm" id="cu-nav-exp">Expand all</button><button type="button" class="btn sm" id="cu-nav-col">Collapse all</button></div></div></div></section>${workdaysSection()}<section class="settings-sec"><div class="settings-sec-head"><h3>Home Slots</h3><button type="button" class="btn ghost sm" id="cu-hm-reset">${icon('rotate-ccw', 13)} Reset</button></div><div class="layout-mod-list">${mods
    .map((mod, idx) => {
      const hidden = homeLayout.isHidden(mod.id);
      const curSpan = homeLayout.spanOf(mod.id, 'auto');
      return `<div class="layout-mod-row${hidden ? ' off' : ''}"><div class="layout-mod-info"><b>${esc(mod.title)}</b>${mod.desc ? `<span>${esc(mod.desc)}</span>` : ''}</div><select class="input sm layout-mod-span" data-hm-span="${esc(mod.id)}" aria-label="${esc(mod.title)} width" title="Slot width">${[
        ['auto', 'Auto'],
        ['full', 'Full'],
        ['half', '1/2'],
        ['third', '1/3'],
      ]
        .map(([v, lbl]) => `<option value="${v}"${curSpan === v ? ' selected' : ''}>${lbl}</option>`)
        .join(
          '',
        )}</select><button type="button" class="btn ghost sm icon" data-hm-mv="-1" data-hm-id="${esc(mod.id)}" title="Move ${esc(mod.title)} up" aria-label="Move ${esc(mod.title)} up" ${idx === 0 ? 'disabled' : ''}>${icon('chevron-up', 14)}</button><button type="button" class="btn ghost sm icon" data-hm-mv="1" data-hm-id="${esc(mod.id)}" title="Move ${esc(mod.title)} down" aria-label="Move ${esc(mod.title)} down" ${idx === mods.length - 1 ? 'disabled' : ''}>${icon('chevron-down', 14)}</button><button type="button" class="cust-vis${hidden ? '' : ' on'}" data-hm-vis="${esc(mod.id)}" aria-pressed="${!hidden}"><span class="cust-vis-dot"></span>${hidden ? 'Hidden' : 'Shown'}</button></div>`;
    })
    .join('')}</div></section>`;

  body.onchange = e => {
    const sp = e.target.closest('[data-hm-span]');
    if (sp) {
      homeLayout.setSpan(sp.dataset.hmSpan, sp.value);
      rerender();
    }
  };

  body.onclick = e => {
    const t = e.target;
    const wd = t.closest('[data-workday]');
    if (wd) {
      const d = Number(wd.dataset.workday);
      const days = getWorkdays();
      const next = days.includes(d) ? days.filter(x => x !== d) : [...days, d].sort();
      if (!next.length) return toast('Keep at least one working day');
      setWorkdays(next);
      return rerender();
    }
    const sh = t.closest('[data-shell-pick]');
    if (sh) {
      appearance.set({ shell: sh.dataset.shellPick }, true);
      return rerender();
    }
    const sb = t.closest('[data-sb-mode]');
    if (sb) {
      appearance.set({ sidebar: sb.dataset.sbMode }, true);
      return rerender();
    }
    if (t.closest('#cu-nav-exp')) {
      Hub.store.set('nav-collapsed', []);
      Hub.refreshNav();
      return toast('All groups expanded');
    }
    if (t.closest('#cu-nav-col')) {
      Hub.store.set('nav-collapsed', [
        ...new Set(
          Hub.visibleTools()
            .map(x => x.group)
            .filter(Boolean),
        ),
      ]);
      Hub.refreshNav();
      return toast('All groups collapsed');
    }
    const mv = t.closest('[data-hm-mv]');
    if (mv) {
      homeLayout.move(mv.dataset.hmId, Number(mv.dataset.hmMv), modIds);
      return rerender();
    }
    const vis = t.closest('[data-hm-vis]');
    if (vis) {
      homeLayout.setHidden(vis.dataset.hmVis, !homeLayout.isHidden(vis.dataset.hmVis));
      return rerender();
    }
    if (t.closest('#cu-hm-reset')) {
      confirmDialog({
        title: 'Reset Home slots?',
        message: 'Restore the default Home slot order, visibility, and column spans.',
        confirmLabel: 'Reset layout',
        onConfirm: () => {
          const prev = homeLayout.get();
          homeLayout.reset();
          rerender();
          toast('Home layout reset', null, {
            action: {
              label: 'Undo',
              run: () => {
                homeLayout.set(prev);
                rerender();
              },
            },
          });
        },
      });
    }
  };
}
