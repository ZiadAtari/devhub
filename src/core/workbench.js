/* =============================================================================
   WORKBENCH: multi-tab bar, side-by-side split pane, drag resizer & collision guard.
   ============================================================================= */
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { toast } from './ui.js';
import { store } from './storage.js';
import { appearance, SHELLS } from './appearance.js';

const TABS_KEY = 'workbench-tabs';
const SPLIT_KEY = 'workbench-split';
const RATIO_KEY = 'workbench-split-ratio';
const MAX_TABS = 12;

let splitCleanup = null;
let splitKeyHandler = null;
let mountedSplitId = null;
let mountedPrimaryId = null;
let activePane = 'primary';
let mobPane = 'split';
let moreOutsideBound = false;

function syncPaneAttrs() {
  const wb = $('#workbench');
  if (!wb) return;
  if (wb.classList.contains('is-split')) {
    wb.dataset.activePane = activePane;
    wb.dataset.mobPane = mobPane;
  } else {
    delete wb.dataset.activePane;
    delete wb.dataset.mobPane;
  }
}

function validTool(id, Hub) {
  return !!(id && id !== 'home' && Hub && Hub.byId && Hub.byId[id]);
}

function readTabs(Hub) {
  const arr = store.get(TABS_KEY, []);
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const id of arr) {
    if (typeof id === 'string' && !seen.has(id) && id !== 'home' && (!Hub || validTool(id, Hub))) {
      seen.add(id);
      out.push(id);
      if (out.length >= MAX_TABS) break;
    }
  }
  return out;
}

function writeTabs(list) {
  store.set(TABS_KEY, list.slice(0, MAX_TABS));
}

function readSplit(Hub) {
  const id = store.get(SPLIT_KEY, null);
  if (!id || id === 'home') return null;
  if (Hub && !validTool(id, Hub)) return null;
  return id;
}

function writeSplit(id) {
  if (id) store.set(SPLIT_KEY, id);
  else store.del(SPLIT_KEY);
}

function readRatio() {
  const r = Number(store.get(RATIO_KEY, 50));
  return Number.isFinite(r) ? Math.min(75, Math.max(25, r)) : 50;
}

function applyRatio(ratio) {
  const wb = $('#workbench');
  if (wb) wb.style.setProperty('--split-ratio', ratio + '%');
  const resizer = $('#split-resizer');
  if (resizer) resizer.setAttribute('aria-valuenow', String(ratio));
}

function cleanupSplit() {
  if (splitCleanup) {
    try {
      splitCleanup();
    } catch (e) {
      console.error(e);
    }
    splitCleanup = null;
  }
  splitKeyHandler = null;
  activePane = 'primary';
  mountedSplitId = null;
  mountedPrimaryId = null;
}

let tabBarFrame = 0;
function scheduleTabBarLayout(bar) {
  const run = () => {
    tabBarFrame = 0;
    if (!bar.isConnected) return;
    const activeTab = bar.querySelector('.wb-tab.on');
    const tabsWrap = bar.querySelector('.wb-tabs-wrap');
    const tabsEl = bar.querySelector('.wb-tabs');
    if (activeTab && tabsEl && typeof activeTab.scrollIntoView === 'function') {
      // Only scroll when the tab is cut off: scrollIntoView on a visible tab still costs a layout pass.
      const a = activeTab.getBoundingClientRect();
      const w = tabsEl.getBoundingClientRect();
      if (a.left < w.left || a.right > w.right) activeTab.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    if (tabsWrap && tabsEl) {
      tabsWrap.classList.toggle('has-left', tabsEl.scrollLeft > 2);
      tabsWrap.classList.toggle('has-right', tabsEl.scrollLeft + tabsEl.clientWidth < tabsEl.scrollWidth - 2);
    }
  };
  if (typeof requestAnimationFrame !== 'function') return run();
  if (!tabBarFrame) tabBarFrame = requestAnimationFrame(run);
}

export const workbench = {
  tabs(Hub) {
    return readTabs(Hub);
  },

  openTab(id, Hub) {
    if (!id || id === 'home') return this.tabs(Hub);
    if (Hub && !validTool(id, Hub)) return this.tabs(Hub);
    const list = readTabs(Hub);
    if (!list.includes(id)) {
      list.push(id);
      if (list.length > MAX_TABS) list.shift();
      writeTabs(list);
    }
    return list;
  },

  closeTab(id, currentId, Hub) {
    const list = readTabs(Hub);
    const idx = list.indexOf(id);
    if (idx < 0) return currentId || 'home';
    list.splice(idx, 1);
    writeTabs(list);
    if (id !== currentId) return currentId || 'home';
    return list[idx] || list[idx - 1] || 'home';
  },

  closeAllTabs(currentId, Hub) {
    const prev = readTabs(Hub);
    writeTabs([]);
    if (readSplit(Hub)) this.closeSplit('home', Hub);
    return { closed: prev, next: 'home' };
  },

  restoreTabs(list, Hub) {
    const clean = [];
    const seen = new Set();
    for (const id of Array.isArray(list) ? list : []) {
      if (typeof id === 'string' && !seen.has(id) && id !== 'home' && (!Hub || validTool(id, Hub))) {
        seen.add(id);
        clean.push(id);
        if (clean.length >= MAX_TABS) break;
      }
    }
    writeTabs(clean);
    return clean;
  },

  splitId(Hub) {
    return readSplit(Hub);
  },

  mountedSplitId() {
    return mountedSplitId;
  },

  activePane() {
    return activePane;
  },

  setActivePane(which) {
    activePane = which === 'split' && mountedSplitId ? 'split' : 'primary';
    syncPaneAttrs();
    return activePane;
  },

  setMobilePane(which) {
    mobPane = which === 'primary' ? 'primary' : 'split';
    this.setActivePane(mobPane);
    const bar = $('#wb-mob-split-bar');
    if (bar) {
      bar.querySelectorAll('[data-mob-pane]').forEach(b => {
        const on = b.dataset.mobPane === mobPane;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
      });
    }
    return mobPane;
  },

  dispatchKey(e) {
    if (splitKeyHandler) splitKeyHandler(e);
  },

  closeAllWithUndo(primaryId, Hub) {
    const prevSplit = readSplit(Hub);
    const prevPrimary = primaryId || (Hub && Hub.current?.()) || 'home';
    const { closed } = this.closeAllTabs(prevPrimary, Hub);
    if (!closed.length) return;
    this.renderTabBar('home', Hub);
    if (Hub && Hub.current?.() !== 'home') Hub.go('home');
    Hub?.toast?.(`Closed ${closed.length} tabs`, null, {
      action: {
        label: 'Undo',
        run: () => {
          this.restoreTabs(closed, Hub);
          if (prevPrimary && prevPrimary !== 'home') {
            Hub.go(prevPrimary);
            if (prevSplit && prevSplit !== prevPrimary) this.openSplit(prevSplit, prevPrimary, Hub);
          } else {
            if (prevSplit) this.openSplit(prevSplit, 'home', Hub);
            this.renderTabBar('home', Hub);
          }
        },
      },
    });
  },

  ensureNoCollision(nextPrimaryId, prevPrimaryId, Hub) {
    const sid = readSplit(Hub);
    if (!sid || sid !== nextPrimaryId) return;
    if (prevPrimaryId && prevPrimaryId !== 'home' && (!Hub || validTool(prevPrimaryId, Hub))) {
      writeSplit(prevPrimaryId);
    } else {
      this.closeSplit();
    }
  },

  openSplit(id, primaryId, Hub, inputText) {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 760px)').matches
    ) {
      Hub?.toast?.('Split pane is available on wider screens — use tabs on mobile');
      return false;
    }
    if (id && id === primaryId && inputText != null && Hub) {
      Hub.send(id, inputText);
      return true;
    }
    let target = id;
    if ((!target || target === 'home' || target === primaryId) && Hub) {
      const candidates = [...readTabs(Hub), ...Hub.visibleTools().map(t => t.id)].filter(
        x => x !== 'home' && x !== primaryId && validTool(x, Hub),
      );
      target = candidates[0] || null;
    }
    if (!target || target === 'home' || target === primaryId) {
      Hub?.toast?.('No other tool available for split pane');
      return false;
    }
    if (Hub && !validTool(target, Hub)) return false;
    writeSplit(target);
    Hub?.closeTickets?.();
    this.openTab(target, Hub);
    mobPane = 'split';
    if (Hub) {
      this.mountSplit(primaryId, Hub, inputText);
      this.setActivePane('split');
      this.renderTabBar(primaryId, Hub);
    } else {
      activePane = 'split';
    }
    return true;
  },

  closeSplit(primaryId, Hub) {
    cleanupSplit();
    writeSplit(null);
    delete document.documentElement.dataset.splitOpen;
    const wb = $('#workbench');
    const pane = $('#split-pane');
    const resizer = $('#split-resizer');
    const mobBar = $('#wb-mob-split-bar');
    const oldView = $('#view-split');
    if (oldView) {
      const fresh = oldView.cloneNode(false);
      oldView.replaceWith(fresh);
    }
    if (mobBar) {
      mobBar.hidden = true;
      mobBar.innerHTML = '';
    }
    if (pane) pane.hidden = true;
    if (resizer) resizer.hidden = true;
    if (wb) wb.classList.remove('is-split');
    syncPaneAttrs();
    const tbSplit = $('#tb-split-btn');
    if (tbSplit) {
      tbSplit.classList.remove('on');
      tbSplit.setAttribute('aria-pressed', 'false');
    }
    if (Hub && primaryId) this.renderTabBar(primaryId, Hub);
  },

  swapPanes(primaryId, Hub) {
    const sid = readSplit(Hub);
    if (!sid || !Hub) return;
    if (!primaryId || primaryId === 'home') {
      this.closeSplit(primaryId, Hub);
      Hub.go(sid);
      return;
    }
    cleanupSplit();
    writeSplit(primaryId);
    Hub.go(sid);
  },

  mountSplit(primaryId, Hub, inputText) {
    const sid = readSplit(Hub);
    const wb = $('#workbench');
    const pane = $('#split-pane');
    const resizer = $('#split-resizer');
    const head = $('#split-head');
    const oldView = $('#view-split');
    if (!wb || !pane || !resizer || !head || !oldView) return;

    if (!sid || sid === primaryId || !validTool(sid, Hub)) {
      this.closeSplit(primaryId, Hub);
      return;
    }

    const syncMobSplitBar = () => {
      const mobBar = $('#wb-mob-split-bar');
      if (!mobBar) return;
      const t = Hub.byId[sid];
      const pt = Hub.byId[primaryId] || {
        id: primaryId,
        name: primaryId === 'home' ? 'Home' : primaryId,
        icon: 'home',
      };
      mobBar.hidden = false;
      mobBar.innerHTML = `<button type="button" class="wb-mob-pane${mobPane === 'primary' ? ' on' : ''}" data-mob-pane="primary" aria-pressed="${mobPane === 'primary'}">${icon(pt.icon || 'home', 13)}<span>${esc(pt.name)}</span></button>
        <button type="button" class="wb-mob-pane${mobPane === 'split' ? ' on' : ''}" data-mob-pane="split" aria-pressed="${mobPane === 'split'}">${icon(t.icon, 13)}<span>${esc(t.name)}</span></button>
        <div class="spacer"></div>
        <button type="button" class="btn ghost sm icon" data-mob-split-swap title="Swap panes" aria-label="Swap split panes">${icon('swap', 14)}</button>
        <button type="button" class="btn ghost sm icon" data-mob-split-close title="Close split pane" aria-label="Close split pane">${icon('x', 14)}</button>`;
      mobBar.onclick = e => {
        const pBtn = e.target.closest('[data-mob-pane]');
        if (pBtn) return this.setMobilePane(pBtn.dataset.mobPane);
        if (e.target.closest('[data-mob-split-swap]')) return this.swapPanes(primaryId, Hub);
        if (e.target.closest('[data-mob-split-close]')) return this.closeSplit(primaryId, Hub);
      };
    };

    if (mountedSplitId === sid && mountedPrimaryId === primaryId && inputText === undefined) {
      document.documentElement.dataset.splitOpen = 'true';
      pane.hidden = false;
      resizer.hidden = false;
      wb.classList.add('is-split');
      syncMobSplitBar();
      syncPaneAttrs();
      applyRatio(readRatio());
      return;
    }

    const tools = Hub.visibleTools().filter(x => x.id !== 'home' && x.id !== primaryId);
    const bindSplitHeader = () => {
      const pick = $('#wb-split-pick', head);
      if (pick) {
        pick.innerHTML = tools
          .map(x => `<option value="${esc(x.id)}"${x.id === sid ? ' selected' : ''}>${esc(x.name)}</option>`)
          .join('');
        pick.value = sid;
        pick.onchange = e => this.openSplit(e.target.value, primaryId, Hub);
      }
      const swap = $('#wb-split-swap', head);
      if (swap) swap.onclick = () => this.swapPanes(primaryId, Hub);
      const cls = $('#wb-split-close', head);
      if (cls) cls.onclick = () => this.closeSplit(primaryId, Hub);
      mountedPrimaryId = primaryId;
    };

    if (mountedSplitId === sid && inputText === undefined) {
      bindSplitHeader();
      document.documentElement.dataset.splitOpen = 'true';
      pane.hidden = false;
      resizer.hidden = false;
      wb.classList.add('is-split');
      syncMobSplitBar();
      syncPaneAttrs();
      applyRatio(readRatio());
      return;
    }

    cleanupSplit();
    const t = Hub.byId[sid];

    head.innerHTML = `<span class="split-ic">${icon(t.icon, 14)}</span>
      <select class="input sm split-pick" id="wb-split-pick" aria-label="Split pane tool"></select>
      <div class="actions" id="wb-split-actions"></div>
      <div class="spacer"></div>
      <button type="button" class="btn ghost sm icon" id="wb-split-swap" title="Swap panes" aria-label="Swap split panes">${icon('swap', 14)}</button>
      <button type="button" class="btn ghost sm icon" id="wb-split-close" title="Close split pane (Alt+S)" aria-label="Close split pane">${icon('x', 14)}</button>`;
    bindSplitHeader();

    const view = oldView.cloneNode(false);
    oldView.replaceWith(view);
    view.dataset.tool = t.id;

    try {
      const r = t.render(view, {
        arg: '',
        input: inputText,
        actions: $('#wb-split-actions', head),
        net: Hub.toolNet(t),
        onKey: fn => {
          splitKeyHandler = typeof fn === 'function' ? fn : null;
        },
      });
      if (typeof r === 'function') splitCleanup = r;
      mountedSplitId = t.id;
      mountedPrimaryId = primaryId;
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="msg err">This tool failed to load: ${esc(e.message)}</div>`;
    }

    document.documentElement.dataset.splitOpen = 'true';
    pane.hidden = false;
    resizer.hidden = false;
    wb.classList.add('is-split');
    syncMobSplitBar();
    syncPaneAttrs();
    const tbSplit = $('#tb-split-btn');
    if (tbSplit) {
      tbSplit.classList.add('on');
      tbSplit.setAttribute('aria-pressed', 'true');
    }
    applyRatio(readRatio());
  },

  renderTabBar(primaryId, Hub) {
    const bar = $('#tabbar');
    if (!bar || !Hub) return;
    const tabs = readTabs(Hub);
    const splitId = readSplit(Hub);
    const splitOn = !!splitId;
    const app = appearance.get();
    const shellObj = SHELLS.find(s => s.id === app.shell) || SHELLS[0];

    // Rebuild only when the tab set or toolbar changed; switching tabs just moves the highlight.
    const sig = JSON.stringify([
      tabs,
      tabs.map(id => [Hub.byId[id]?.name || '', Hub.byId[id]?.icon || '']),
      splitId,
      shellObj.name,
      icon('home', 14),
    ]);
    if (bar.dataset.sig === sig && bar.firstElementChild) {
      bar.querySelectorAll('[data-wb-go]').forEach(el => {
        const on = el.dataset.wbGo === primaryId;
        el.setAttribute('aria-selected', String(on));
        el.setAttribute('tabindex', on ? '0' : '-1');
        const tabWrap = el.closest('.wb-tab');
        if (tabWrap) tabWrap.classList.toggle('on', on);
      });
    } else {
      bar.dataset.sig = sig;
      const mobOpen = document.documentElement.dataset.mobileNav === 'open';
      bar.innerHTML = `<button type="button" class="btn ghost sm icon mob-nav-btn" id="wb-mob-nav" title="Open navigation menu" aria-label="Open navigation menu" aria-expanded="${mobOpen}">${icon('menu', 16)}</button><div class="wb-tabs-wrap"><div class="wb-tabs" role="tablist" aria-label="Open tools">
          <button type="button" class="wb-tab wb-home${primaryId === 'home' ? ' on' : ''}" data-wb-go="home" role="tab" aria-selected="${primaryId === 'home'}" tabindex="${primaryId === 'home' ? '0' : '-1'}" title="Home">
            ${icon('home', 14)}<span>Home</span>
          </button>
          ${tabs
            .map(id => {
              const t = Hub.byId[id];
              if (!t) return '';
              const on = id === primaryId;
              const inSplit = id === splitId;
              return `<div class="wb-tab${on ? ' on' : ''}${inSplit ? ' is-split-tab' : ''}">
                <button type="button" class="wb-tab-go" data-wb-go="${esc(id)}" role="tab" aria-selected="${on}" tabindex="${on ? '0' : '-1'}" title="${esc(t.name)}${inSplit ? ' (open in split pane)' : ''}">${icon(t.icon, 13)}<span>${esc(t.name)}</span></button>
                <button type="button" class="wb-tab-x" data-wb-close="${esc(id)}" aria-label="Close ${esc(t.name)}" title="Close tab">${icon('x', 11)}</button>
              </div>`;
            })
            .join('')}
          <button type="button" class="wb-add" id="wb-new-tab" title="Open tool (Ctrl+K)" aria-label="Open tool">${icon('plus', 14)}</button>
        </div></div>
        <div class="wb-tools">
          <div class="wb-tools-sec">
            ${tabs.length >= 2 ? `<button type="button" class="btn ghost sm wb-close-all" id="wb-close-all" title="Close all tabs (${tabs.length})">Close all</button>` : ''}
            <button type="button" class="btn ghost sm wb-shell-btn" id="wb-shell-btn" title="Switch between Workbench &amp; Side Dock" aria-label="Switch between Workbench and Side Dock">${icon('layout', 13)}<span>${esc(shellObj.name)}</span></button>
          </div>
          <button type="button" class="btn ghost sm icon${splitOn ? ' on' : ''}" id="wb-split-btn" title="${splitOn ? 'Close split pane (Alt+S)' : 'Open split pane (Alt+S)'}" aria-label="${splitOn ? 'Close split pane' : 'Open split pane'}" aria-pressed="${splitOn}">${icon('columns', 14)}</button>
          <div class="menu-wrap wb-more-wrap">
            <button type="button" class="btn ghost sm icon wb-more-btn" id="wb-more-btn" aria-haspopup="menu" aria-expanded="false" aria-label="More tab actions" title="More tab actions">${icon('more', 15)}</button>
            <div class="menu wb-more-menu" id="wb-more-menu" role="menu" hidden>
              ${tabs.length >= 2 ? `<button type="button" role="menuitem" data-wb-more="close-all">${icon('x', 14)}<span>Close all tabs (${tabs.length})</span></button>` : ''}
              <button type="button" role="menuitem" data-wb-more="shell">${icon('layout', 14)}<span>Shell: ${esc(shellObj.name)}</span></button>
              <button type="button" role="menuitem" data-wb-more="studio">${icon('palette', 14)}<span>Customize appearance</span></button>
            </div>
          </div>
        </div>`;
    }

    const tabsWrap = bar.querySelector('.wb-tabs-wrap');
    const tabsEl = bar.querySelector('.wb-tabs');
    const syncEdges = () => {
      if (!tabsWrap || !tabsEl) return;
      tabsWrap.classList.toggle('has-left', tabsEl.scrollLeft > 2);
      tabsWrap.classList.toggle('has-right', tabsEl.scrollLeft + tabsEl.clientWidth < tabsEl.scrollWidth - 2);
    };
    if (tabsEl && !tabsEl.dataset.edgeBound) {
      tabsEl.dataset.edgeBound = '1';
      tabsEl.addEventListener('scroll', syncEdges, { passive: true });
      // The scrollbar is hidden, so let a mouse wheel move through the tabs.
      tabsEl.addEventListener(
        'wheel',
        e => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) tabsEl.scrollLeft += e.deltaY;
        },
        { passive: true },
      );
    }
    // Reading layout here (scrollIntoView, scrollWidth) forced a full style + layout of the tool that
    // openTool had just rendered, before select enhancement and the tool's own late DOM writes, so
    // the frame then laid it out again (~20 ms per switch at 6x CPU). In the next frame's rAF the
    // layout is computed once and reused for painting.
    scheduleTabBarLayout(bar);

    const setMoreOpen = open => {
      const btn = $('#wb-more-btn', bar);
      const menu = $('#wb-more-menu', bar);
      if (!btn || !menu) return;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(Boolean(open)));
    };
    if (!moreOutsideBound && typeof document !== 'undefined') {
      moreOutsideBound = true;
      document.addEventListener('click', e => {
        const menu = $('#wb-more-menu');
        const wrap = $('.wb-more-wrap');
        if (menu && !menu.hidden && (!wrap || !wrap.contains(e.target))) {
          menu.hidden = true;
          $('#wb-more-btn')?.setAttribute('aria-expanded', 'false');
        }
      });
      document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
          const menu = $('#wb-more-menu');
          if (menu && !menu.hidden) {
            menu.hidden = true;
            const btn = $('#wb-more-btn');
            btn?.setAttribute('aria-expanded', 'false');
            btn?.focus();
          }
        }
      });
    }

    const activateTab = targetId => {
      if (targetId && targetId === readSplit(Hub)) {
        if (primaryId && primaryId !== 'home') {
          this.swapPanes(primaryId, Hub);
        } else {
          this.setActivePane('split');
          $('#view-split')?.focus?.({ preventScroll: true });
        }
        return;
      }
      Hub.go(targetId);
    };

    bar.onclick = e => {
      if (e.target.closest('#wb-mob-nav')) {
        Hub.toggleMobileNav?.();
        return;
      }
      const moreBtn = e.target.closest('#wb-more-btn');
      if (moreBtn) {
        const menu = $('#wb-more-menu', bar);
        setMoreOpen(menu ? menu.hidden : false);
        return;
      }
      const moreAct = e.target.closest('[data-wb-more]');
      if (moreAct) {
        setMoreOpen(false);
        const act = moreAct.dataset.wbMore;
        if (act === 'close-all') return this.closeAllWithUndo(primaryId, Hub);
        if (act === 'shell') return appearance.cycleShell();
        if (act === 'studio' && Hub.openCustomize) return Hub.openCustomize('themes');
        return;
      }
      const cls = e.target.closest('[data-wb-close]');
      if (cls) {
        e.stopPropagation();
        const next = this.closeTab(cls.dataset.wbClose, primaryId, Hub);
        if (cls.dataset.wbClose === primaryId) Hub.go(next);
        else this.renderTabBar(primaryId, Hub);
        return;
      }
      const goBtn = e.target.closest('[data-wb-go]');
      if (goBtn) {
        activateTab(goBtn.dataset.wbGo);
        return;
      }
      if (e.target.closest('#wb-close-all')) {
        return this.closeAllWithUndo(primaryId, Hub);
      }
      if (e.target.closest('#wb-new-tab')) return Hub.openPalette();
      if (e.target.closest('#wb-split-btn')) {
        if (readSplit(Hub)) this.closeSplit(primaryId, Hub);
        else this.openSplit(null, primaryId, Hub);
        return;
      }
      if (e.target.closest('#wb-shell-btn')) {
        const prev = appearance.get().shell;
        appearance.cycleShell();
        if (prev === 'workbench' && appearance.get().shell !== 'workbench') {
          toast('Switched to Side Dock', 'info', {
            action: { label: 'Undo', run: () => appearance.set({ shell: 'workbench' }) },
          });
        }
        return;
      }
    };

    bar.onkeydown = e => {
      const tabBtn = e.target.closest('[role="tab"][data-wb-go]');
      if (!tabBtn) return;
      const allTabs = [...bar.querySelectorAll('.wb-tabs [role="tab"][data-wb-go]')];
      if (!allTabs.length) return;
      const idx = allTabs.indexOf(tabBtn);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        let nextIdx = idx;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % allTabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + allTabs.length) % allTabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = allTabs.length - 1;
        allTabs.forEach((b, i) => b.setAttribute('tabindex', i === nextIdx ? '0' : '-1'));
        allTabs[nextIdx].focus();
        return;
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      activateTab(tabBtn.dataset.wbGo);
    };

    bar.onauxclick = e => {
      if (e.button !== 1) return;
      const tabEl = e.target.closest('[data-wb-go]');
      if (!tabEl || tabEl.dataset.wbGo === 'home') return;
      e.preventDefault();
      const id = tabEl.dataset.wbGo;
      const next = this.closeTab(id, primaryId, Hub);
      if (id === primaryId) Hub.go(next);
      else this.renderTabBar(primaryId, Hub);
    };
  },

  initResizer() {
    const resizer = $('#split-resizer');
    const wb = $('#workbench');
    if (!wb) return;
    if (!wb.dataset.paneFocusBound) {
      wb.dataset.paneFocusBound = '1';
      const onPaneInteract = e => {
        if (!wb.classList.contains('is-split')) return;
        if (e.target.closest('#split-pane')) this.setActivePane('split');
        else if (e.target.closest('#view')) this.setActivePane('primary');
      };
      wb.addEventListener('pointerdown', onPaneInteract);
      wb.addEventListener('focusin', onPaneInteract);
    }
    if (!resizer || resizer.dataset.bound) return;
    resizer.dataset.bound = '1';
    applyRatio(readRatio());

    const isStacked = () => typeof getComputedStyle === 'function' && getComputedStyle(wb).flexDirection === 'column';
    const syncOrientation = () => {
      const stacked = isStacked();
      resizer.setAttribute('aria-orientation', stacked ? 'horizontal' : 'vertical');
      return stacked;
    };
    syncOrientation();

    resizer.addEventListener('pointerdown', e => {
      e.preventDefault();
      const rect = wb.getBoundingClientRect();
      const stacked = syncOrientation();
      const span = stacked ? rect.height : rect.width;
      if (!span) return;
      resizer.classList.add('dragging');
      resizer.setPointerCapture?.(e.pointerId);
      let lastRatio = readRatio();

      const onMove = ev => {
        const raw = stacked
          ? ((ev.clientY - rect.top) / rect.height) * 100
          : ((ev.clientX - rect.left) / rect.width) * 100;
        lastRatio = Math.round(Math.min(75, Math.max(25, raw)));
        applyRatio(lastRatio);
      };
      const onUp = () => {
        resizer.classList.remove('dragging');
        store.set(RATIO_KEY, lastRatio);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });

    resizer.addEventListener('keydown', e => {
      let next = null;
      const cur = readRatio();
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(25, cur - 5);
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(75, cur + 5);
      else if (e.key === 'Home') next = 25;
      else if (e.key === 'End') next = 75;
      else if (e.key === 'Enter') next = 50;
      if (next === null) return;
      e.preventDefault();
      applyRatio(next);
      store.set(RATIO_KEY, next);
    });
  },
};
