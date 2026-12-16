/* =============================================================================
   HOME: Command Stage, 12-column Modular Track & compact tool index.
   ============================================================================= */
import DevHub from './hub.js';
import './home.css';
import { bannerHTML } from './storage-ui.js';

const FILTER_KEY = 'home-tools-filter';
const DEFAULT_LAUNCH_IDS = ['json', 'diff', 'regex', 'jwt', 'encode', 'tasks'];

function formatBytes(str) {
  const bytes = new Blob([str]).size;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function fmtClock(date) {
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function getHomeModules() {
  const mods = [
    {
      id: 'smart-input',
      order: 5,
      title: 'Command Stage',
      desc: 'Quick paste routing & pinned launch strip',
      defaultSpan: 'full',
      kind: 'builtin',
    },
    ...DevHub.homeWidgets
      .filter(w => !DevHub.isHidden(w.toolId || w.id))
      .map(w => ({
        id: w.id,
        order: w.order ?? 15,
        title: w.title || (DevHub.byId[w.id] && DevHub.byId[w.id].name) || w.id,
        desc: w.desc || (DevHub.byId[w.id] && DevHub.byId[w.id].desc) || '',
        defaultSpan: w.defaultSpan || 'third',
        kind: 'widget',
        widget: w,
      })),
    {
      id: 'tools',
      order: 30,
      title: 'Tool Directory',
      desc: 'Filterable index of active tools',
      defaultSpan: 'full',
      kind: 'builtin',
    },
  ];
  return DevHub.homeLayout ? DevHub.homeLayout.sort(mods) : mods;
}

DevHub.register({
  id: 'home',
  order: 0,
  name: 'Home',
  group: '',
  icon: 'home',
  desc: '',
  onArg(arg) {
    DevHub.homeWidgets.forEach(w => {
      if (!DevHub.isHidden(w.toolId || w.id) && typeof w.onArg === 'function') {
        try {
          w.onArg(arg);
        } catch (e) {
          console.error(e);
        }
      }
    });
  },
  render(el, ctx) {
    const { icon, esc, go, $, $$, store } = DevHub;
    const d = new Date();
    const subEl = $('#tb-sub');
    if (subEl) {
      subEl.textContent = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    }
    if (ctx && ctx.actions) {
      ctx.actions.innerHTML = `<button type="button" class="btn sm ghost" id="hm-tb-cust">${icon('sliders', 14)} Layout</button>`;
      $('#hm-tb-cust', ctx.actions).addEventListener(
        'click',
        () => DevHub.openCustomize && DevHub.openCustomize('layout'),
      );
    }

    el.innerHTML = `<div class="hm-wrap">
      <div class="home-banner">${bannerHTML()}</div>
      <div id="hm-modules" class="hm-track"></div>
    </div>`;

    const host = $('#hm-modules', el);
    const cleanups = [];
    const layout = DevHub.homeLayout;
    const modules = getHomeModules().filter(m => !(layout && layout.isHidden(m.id)));

    const renderSmartModule = box => {
      const kbd = DevHub.isMac ? '⌘K' : 'Ctrl K';
      const visible = DevHub.visibleTools().filter(t => t.id !== 'home');
      const pins = store.get('pins', []).filter(id => DevHub.byId[id] && !DevHub.isHidden(id));
      const launchIds = pins.length ? pins : DEFAULT_LAUNCH_IDS.filter(id => DevHub.byId[id] && !DevHub.isHidden(id));
      const launchTools = launchIds
        .map(id => DevHub.byId[id])
        .filter(Boolean)
        .slice(0, 8);
      const openTasks =
        DevHub.tasks && typeof DevHub.tasks.stats === 'function' && !DevHub.isHidden('tasks')
          ? DevHub.tasks.stats().open
          : null;
      const dateStr = d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
      const visIds = new Set(visible.map(t => t.id));
      const pasteExamples = [
        ['errors', 'stack trace'],
        ['json', 'JSON'],
        ['jwt', 'JWT'],
        ['curl', 'curl'],
        ['cron', 'cron'],
        ['url', 'URL'],
        ['time', 'timestamp'],
        ['diff', 'diff'],
        ['regex', 'regex'],
        ['encode', 'Base64'],
        ['sql', 'SQL'],
        ['color', 'color'],
      ]
        .filter(([id]) => visIds.has(id))
        .slice(0, 4)
        .map(([, lbl]) => lbl);
      const smartPlaceholder = pasteExamples.length
        ? `Paste ${pasteExamples.join(', ')}, or type a tool name…`
        : 'Paste anything or type a tool name…';

      box.innerHTML = `<div class="hm-stage">
        <div class="hm-stage-top">
          <div class="hm-stage-date">
            <h2>${esc(dateStr)}</h2>
            <span class="hm-clock" id="hm-clock">${esc(fmtClock(d))}</span>
          </div>
          <div class="hm-stage-meta">
            ${openTasks !== null ? `<button type="button" class="hm-meta-pill" data-go="tasks"><i class="sdot"></i>${openTasks} open</button>` : ''}
            <span class="hm-meta-stat">${visible.length} tools</span>
            <button type="button" class="btn sm ghost" id="hm-cust">${icon('sliders', 13)} Workspace</button>
          </div>
        </div>
        <div class="hsmart">
          <div class="hsmart-in">
            ${icon('wand', 16)}
            <textarea id="hm-smart" rows="1" spellcheck="false" placeholder="${esc(smartPlaceholder)}" aria-label="Paste data or type a tool name"></textarea>
            <button type="button" class="kbd hsmart-kbd" id="hm-pal-btn" title="Command Palette">${kbd}</button>
          </div>
          <div class="hsmart-out" id="hm-smart-out"></div>
        </div>
        ${
          launchTools.length
            ? `<div class="hm-launch" aria-label="Quick launch">
                <span class="hm-launch-lbl">${pins.length ? 'Pinned' : 'Quick'}</span>
                <div class="hm-launch-row">
                  ${launchTools
                    .map(
                      t =>
                        `<span class="hm-launch-chip"><button type="button" class="hm-launch-go" data-go="${t.id}">${icon(t.icon, 13)}<span>${esc(t.name)}</span></button><button type="button" class="hm-launch-split" data-smart-split="${t.id}" title="Open ${esc(t.name)} in split pane" aria-label="Split ${esc(t.name)}">${icon('columns', 11)}</button></span>`,
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }
      </div>`;

      const clockEl = $('#hm-clock', box);
      const timer = setInterval(() => {
        if (clockEl) clockEl.textContent = fmtClock(new Date());
      }, 30000);
      cleanups.push(() => clearInterval(timer));

      $('#hm-cust', box)?.addEventListener('click', () => DevHub.openCustomize && DevHub.openCustomize('layout'));
      $('#hm-pal-btn', box)?.addEventListener('click', () => DevHub.openPalette && DevHub.openPalette());
      $$('[data-smart-split]', box).forEach(sb => {
        sb.addEventListener('click', e => {
          e.stopPropagation();
          if (DevHub.workbench) DevHub.workbench.openSplit(sb.dataset.smartSplit, DevHub.current(), DevHub);
        });
      });

      const sm = $('#hm-smart', box),
        so = $('#hm-smart-out', box);
      const smart = () => {
        const raw = sm.value;
        const v = raw.trim();
        sm.style.height = 'auto';
        sm.style.height = Math.min(180, sm.scrollHeight) + 'px';
        const hits = v ? DevHub.detect(v).filter(h => DevHub.byId[h.tool] && !DevHub.isHidden(h.tool)) : [];
        if (hits.length) {
          const lines = raw.split(/\r?\n/).length;
          const meta = lines > 1 ? `${lines}L · ${formatBytes(raw)}` : formatBytes(raw);
          so.innerHTML =
            `<span class="hm-detect-tag"><span class="hm-detect-what">${esc(hits[0].what)}</span><span class="hm-detect-meta">${esc(meta)}</span></span>` +
            hits
              .slice(0, 5)
              .map(
                (h, i) =>
                  `<span class="smart-chip-grp"><button type="button" class="btn sm${i ? '' : ' primary'}" data-smart="${h.tool}">${icon(DevHub.byId[h.tool].icon, 14)} ${esc(h.label)}</button><button type="button" class="btn ghost sm icon smart-split" data-smart-split="${h.tool}" title="Open in split pane" aria-label="Open ${esc(h.label)} in split pane">${icon('columns', 12)}</button></span>`,
              )
              .join('');
          return;
        }
        const q = v.toLowerCase();
        const quickTools =
          q.length >= 2 && !/\n/.test(v)
            ? DevHub.visibleTools()
                .filter(t => t.id !== 'home' && `${t.name} ${t.id} ${t.keywords || ''}`.toLowerCase().includes(q))
                .slice(0, 5)
            : [];
        so.innerHTML = quickTools.length
          ? `<span class="hm-detect-meta">Tools</span>` +
            quickTools
              .map(
                (t, i) =>
                  `<button type="button" class="btn sm${i ? '' : ' primary'}" data-go="${t.id}">${icon(t.icon, 14)} ${esc(t.name)}</button>`,
              )
              .join('')
          : '';
      };

      sm.addEventListener('input', smart);
      sm.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) {
          const b = $('[data-smart],[data-go]', so);
          if (b) {
            e.preventDefault();
            b.click();
          }
        }
      });
      so.addEventListener('click', e => {
        const sb = e.target.closest('[data-smart-split]');
        if (sb && DevHub.workbench) {
          DevHub.workbench.openSplit(sb.dataset.smartSplit, DevHub.current(), DevHub, sm.value.trim());
          return;
        }
        const b = e.target.closest('[data-smart]');
        if (b) DevHub.send(b.dataset.smart, sm.value.trim());
      });
    };

    const renderToolsModule = box => {
      const visible = DevHub.visibleTools().filter(t => t.id !== 'home');
      const groupNames = [];
      visible.forEach(t => {
        if (t.group && !groupNames.includes(t.group)) groupNames.push(t.group);
      });

      let activeFilter = store.get(FILTER_KEY, 'shelf');
      let searchQuery = '';
      if (activeFilter !== 'shelf' && activeFilter !== 'all' && !groupNames.includes(activeFilter)) {
        activeFilter = 'shelf';
      }

      box.innerHTML = `<div class="hm-tools-mod">
        <div class="hm-tools-head">
          <i class="hm-slot-notch" aria-hidden="true"></i>
          <span class="hm-slot-title">Tool Index</span>
          <span class="hm-tools-count" id="hm-tools-count"></span>
          <input type="search" class="input sm hm-tool-q" id="hm-tool-q" placeholder="Filter…" aria-label="Filter tools" value="">
          ${
            visible.length
              ? `<div class="hm-track-tabs" role="tablist" aria-label="Filter tools by group">
              <button type="button" role="tab" aria-selected="false" class="hm-tab" data-hm-filter="shelf">Quick</button>
              <button type="button" role="tab" aria-selected="false" class="hm-tab" data-hm-filter="all">All</button>
              ${groupNames.map(g => `<button type="button" role="tab" aria-selected="false" class="hm-tab" data-hm-filter="${esc(g)}">${esc(g)}</button>`).join('')}
            </div>`
              : ''
          }
        </div>
        <div id="hm-tools-body"></div>
      </div>`;

      const countEl = $('#hm-tools-count', box);
      const qInp = $('#hm-tool-q', box);
      const bodyEl = $('#hm-tools-body', box);
      const tabBtns = [...$$('[data-hm-filter]', box)];

      const paintTools = () => {
        const curPins = store.get('pins', []).filter(id => visible.some(t => t.id === id));
        const rawRec = store.get('recent-tools', []);
        const recents = (Array.isArray(rawRec) ? rawRec : []).filter(id => visible.some(t => t.id === id));
        const shelfIds = [...new Set([...curPins, ...recents])];
        for (const id of DEFAULT_LAUNCH_IDS) {
          if (shelfIds.length >= 6) break;
          if (!shelfIds.includes(id) && visible.some(t => t.id === id)) shelfIds.push(id);
        }
        const shelfTools = shelfIds.map(id => DevHub.byId[id]).filter(Boolean);
        const q = searchQuery.trim().toLowerCase();
        const shown = q
          ? visible.filter(t =>
              `${t.name} ${t.id} ${t.group || ''} ${t.desc || ''} ${t.keywords || ''}`.toLowerCase().includes(q),
            )
          : activeFilter === 'shelf'
            ? shelfTools
            : activeFilter === 'all'
              ? visible
              : visible.filter(t => t.group === activeFilter);

        if (countEl) countEl.textContent = String(shown.length);
        let hasActiveTab = false;
        tabBtns.forEach(b => {
          const on = !q && b.dataset.hmFilter === activeFilter;
          if (on) hasActiveTab = true;
          b.classList.toggle('on', on);
          b.setAttribute('aria-selected', String(on));
          b.setAttribute('tabindex', on ? '0' : '-1');
        });
        if (!hasActiveTab && tabBtns[0]) tabBtns[0].setAttribute('tabindex', '0');

        bodyEl.innerHTML = shown.length
          ? `<div class="tools">${shown
              .map(t => {
                const isPin = curPins.includes(t.id);
                return `<div class="tool-card${isPin ? ' is-pinned' : ''}" title="${esc(t.desc || t.name)}">
                    <button type="button" class="tool-card-go" data-go="${t.id}">
                      <span class="tool-ic">${icon(t.icon, 14)}</span>
                      <span class="tool-meta">
                        <b>${esc(t.name)}</b>
                        <span>${esc(t.desc || '')}</span>
                      </span>
                    </button>
                    <div class="tool-card-acts">
                      <button type="button" class="btn ghost sm icon tool-split" data-hm-split="${t.id}" title="Open in split pane" aria-label="Open ${esc(t.name)} in split pane">${icon('columns', 12)}</button>
                      <button type="button" class="btn ghost sm icon tool-pin${isPin ? ' on' : ''}" data-hm-pin="${t.id}" title="${isPin ? 'Unpin' : 'Pin to sidebar'}" aria-label="${isPin ? 'Unpin' : 'Pin'} ${esc(t.name)}">${icon(isPin ? 'star-fill' : 'star', 12)}</button>
                    </div>
                  </div>`;
              })
              .join('')}</div>`
          : `<div class="hm-empty">
              <span class="muted">${q ? 'No matching tools.' : 'No visible tools.'}</span>
              ${q ? `<button type="button" class="btn sm" id="hm-q-clr">Clear filter</button>` : `<button type="button" class="btn sm" id="hm-empty-cust">${icon('sliders', 13)} Manage tools</button>`}
            </div>`;
      };

      if (qInp) {
        qInp.addEventListener('input', e => {
          searchQuery = e.target.value;
          paintTools();
        });
      }
      tabBtns.forEach(b => {
        b.addEventListener('click', () => {
          searchQuery = '';
          if (qInp) qInp.value = '';
          activeFilter = b.dataset.hmFilter;
          store.set(FILTER_KEY, activeFilter);
          paintTools();
        });
      });
      const tabList = $('.hm-track-tabs', box);
      if (tabList && tabBtns.length) {
        tabList.addEventListener('keydown', e => {
          const curBtn = e.target.closest('[data-hm-filter]');
          if (!curBtn) return;
          const idx = tabBtns.indexOf(curBtn);
          if (idx < 0) return;
          let nextIdx = -1;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabBtns.length;
          else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabBtns.length) % tabBtns.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = tabBtns.length - 1;
          if (nextIdx < 0) return;
          e.preventDefault();
          const target = tabBtns[nextIdx];
          searchQuery = '';
          if (qInp) qInp.value = '';
          activeFilter = target.dataset.hmFilter;
          store.set(FILTER_KEY, activeFilter);
          paintTools();
          target.focus();
        });
      }
      bodyEl.addEventListener('click', e => {
        const clr = e.target.closest('#hm-q-clr');
        if (clr) {
          searchQuery = '';
          if (qInp) qInp.value = '';
          paintTools();
          qInp?.focus();
          return;
        }
        const emptyCust = e.target.closest('#hm-empty-cust');
        if (emptyCust) {
          DevHub.openCustomize && DevHub.openCustomize('tools');
          return;
        }
        const sp = e.target.closest('[data-hm-split]');
        if (sp) {
          e.stopPropagation();
          if (DevHub.workbench) DevHub.workbench.openSplit(sp.dataset.hmSplit, DevHub.current(), DevHub);
          return;
        }
        const pn = e.target.closest('[data-hm-pin]');
        if (pn) {
          e.stopPropagation();
          DevHub.togglePin(pn.dataset.hmPin);
          paintTools();
        }
      });

      paintTools();
    };

    for (const mod of modules) {
      const span = layout ? layout.spanOf(mod.id, mod.defaultSpan) : mod.defaultSpan;
      const resolvedSpan = span === 'auto' ? mod.defaultSpan : span;
      if (mod.id === 'smart-input') {
        const slot = document.createElement('section');
        slot.className = 'hm-slot hm-slot-plain';
        slot.dataset.mod = 'smart-input';
        slot.dataset.span = resolvedSpan;
        host.appendChild(slot);
        renderSmartModule(slot);
      } else if (mod.kind === 'widget' && mod.widget) {
        const slot = document.createElement('section');
        slot.className = 'hm-slot hm-slot-card';
        slot.dataset.mod = mod.id;
        slot.dataset.widget = mod.id;
        slot.dataset.span = resolvedSpan;
        try {
          const clean = mod.widget.render(slot, { arg: ctx && ctx.arg, go, esc, icon });
          if (typeof clean === 'function') cleanups.push(clean);
          if (slot.innerHTML.trim()) host.appendChild(slot);
        } catch (e) {
          console.error(e);
        }
      } else if (mod.id === 'tools') {
        const slot = document.createElement('section');
        slot.className = 'hm-slot hm-slot-plain';
        slot.dataset.mod = 'tools';
        slot.dataset.span = resolvedSpan;
        host.appendChild(slot);
        renderToolsModule(slot);
      }
    }

    if (!modules.length) {
      host.innerHTML = `<section class="hm-slot hm-slot-card hm-empty" data-span="full"><span class="muted">All Home slots are hidden.</span><button type="button" class="btn sm" id="hm-reset-layout">Show slots</button></section>`;
      const rb = $('#hm-reset-layout', host);
      if (rb) rb.addEventListener('click', () => DevHub.openCustomize && DevHub.openCustomize('layout'));
    }

    el.addEventListener('click', e => {
      if (e.target.closest('[data-hm-pin],[data-hm-split],[data-smart-split]')) return;
      const t = e.target.closest('[data-t]');
      if (t) return go('tasks', t.dataset.t);
      const g = e.target.closest('[data-go]');
      if (g) go(g.dataset.go);
    });

    const offLayout = layout
      ? layout.onChange(() => {
          if (DevHub.current() === 'home') DevHub.reload();
        })
      : null;

    return () => {
      if (offLayout) offLayout();
      cleanups.forEach(fn => {
        try {
          fn();
        } catch (e) {
          console.error(e);
        }
      });
    };
  },
});
