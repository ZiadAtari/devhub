/* =============================================================================
   WORKBENCH: multi-tab bar, side-by-side split pane, drag resizer & collision guard.
   ============================================================================= */
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { store } from './storage.js';
import { appearance, SHELLS } from './appearance.js';

const TABS_KEY = 'workbench-tabs';
const SPLIT_KEY = 'workbench-split';
const RATIO_KEY = 'workbench-split-ratio';
const MAX_TABS = 12;

let splitCleanup = null;
let mountedSplitId = null;
let mountedPrimaryId = null;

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
  mountedSplitId = null;
  mountedPrimaryId = null;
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
    let target = id;
    if (!target && Hub) {
      const candidates = [...readTabs(Hub), ...Hub.visibleTools().map(t => t.id)].filter(
        x => x !== 'home' && x !== primaryId && validTool(x, Hub),
      );
      target = candidates[0] || null;
    }
    if (!target || target === 'home' || target === primaryId) return false;
    if (Hub && !validTool(target, Hub)) return false;
    writeSplit(target);
    this.openTab(target, Hub);
    if (Hub) {
      this.mountSplit(primaryId, Hub, inputText);
      this.renderTabBar(primaryId, Hub);
    }
    return true;
  },

  closeSplit(primaryId, Hub) {
    cleanupSplit();
    writeSplit(null);
    const wb = $('#workbench');
    const pane = $('#split-pane');
    const resizer = $('#split-resizer');
    const oldView = $('#view-split');
    if (oldView) {
      const fresh = oldView.cloneNode(false);
      oldView.replaceWith(fresh);
    }
    if (pane) pane.hidden = true;
    if (resizer) resizer.hidden = true;
    if (wb) wb.classList.remove('is-split');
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

    if (mountedSplitId === sid && mountedPrimaryId === primaryId && inputText === undefined) {
      pane.hidden = false;
      resizer.hidden = false;
      wb.classList.add('is-split');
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
      pane.hidden = false;
      resizer.hidden = false;
      wb.classList.add('is-split');
      applyRatio(readRatio());
      return;
    }

    cleanupSplit();
    const t = Hub.byId[sid];

    head.innerHTML = `<span class="split-ic">${icon(t.icon, 14)}</span>
      <select class="input sm split-pick" id="wb-split-pick" aria-label="Split pane tool"></select>
      <div class="actions" id="wb-split-actions"></div>
      <div class="spacer"></div>
      <button type="button" class="btn ghost sm icon" id="wb-split-swap" title="Swap panes">${icon('swap', 14)}</button>
      <button type="button" class="btn ghost sm icon" id="wb-split-close" title="Close split pane (Alt+S)">${icon('x', 14)}</button>`;
    bindSplitHeader();

    const view = oldView.cloneNode(false);
    oldView.replaceWith(view);
    view.dataset.tool = t.id;

    try {
      const r = t.render(view, {
        arg: '',
        input: inputText,
        actions: $('#wb-split-actions', head),
        onKey: () => {},
      });
      if (typeof r === 'function') splitCleanup = r;
      mountedSplitId = t.id;
      mountedPrimaryId = primaryId;
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="msg err">This tool failed to load: ${esc(e.message)}</div>`;
    }

    pane.hidden = false;
    resizer.hidden = false;
    wb.classList.add('is-split');
    applyRatio(readRatio());
  },

  renderTabBar(primaryId, Hub) {
    const bar = $('#tabbar');
    if (!bar || !Hub) return;
    const tabs = readTabs(Hub);
    const splitOn = !!readSplit(Hub);
    const app = appearance.get();
    const shellObj = SHELLS.find(s => s.id === app.shell) || SHELLS[0];

    // Rebuild only when the tab set or toolbar changed; switching tabs just moves the highlight.
    const sig = JSON.stringify([
      tabs,
      tabs.map(id => [Hub.byId[id]?.name || '', Hub.byId[id]?.icon || '']),
      splitOn,
      shellObj.name,
      icon('home', 14),
    ]);
    if (bar.dataset.sig === sig && bar.firstElementChild) {
      bar.querySelectorAll('[data-wb-go]').forEach(el => {
        const on = el.dataset.wbGo === primaryId;
        el.classList.toggle('on', on);
        el.setAttribute('aria-selected', String(on));
      });
    } else {
      bar.dataset.sig = sig;
      bar.innerHTML = `<div class="wb-tabs">
          <button type="button" class="wb-tab wb-home${primaryId === 'home' ? ' on' : ''}" data-wb-go="home" role="tab" aria-selected="${primaryId === 'home'}" title="Home">
            ${icon('home', 14)}<span>Home</span>
          </button>
          ${tabs
            .map(id => {
              const t = Hub.byId[id];
              if (!t) return '';
              const on = id === primaryId;
              return `<div class="wb-tab${on ? ' on' : ''}" data-wb-go="${esc(id)}" role="tab" aria-selected="${on}" tabindex="0" title="${esc(t.name)}">
                ${icon(t.icon, 13)}<span>${esc(t.name)}</span>
                <button type="button" class="wb-tab-x" data-wb-close="${esc(id)}" aria-label="Close ${esc(t.name)}" title="Close tab">${icon('x', 11)}</button>
              </div>`;
            })
            .join('')}
          <button type="button" class="wb-add" id="wb-new-tab" title="Open tool (Ctrl+K)" aria-label="Open tool">${icon('plus', 14)}</button>
        </div>
        <div class="wb-tools">
          ${tabs.length >= 2 ? `<button type="button" class="btn ghost sm wb-close-all" id="wb-close-all" title="Close all tabs (${tabs.length})">Close all</button>` : ''}
          <button type="button" class="btn ghost sm icon${splitOn ? ' on' : ''}" id="wb-split-btn" title="${splitOn ? 'Close split pane (Alt+S)' : 'Open split pane (Alt+S)'}" aria-pressed="${splitOn}">${icon('columns', 14)}</button>
          <button type="button" class="btn ghost sm wb-shell-btn" id="wb-shell-btn" title="Switch between Workbench &amp; Side Dock">${icon('layout', 13)}<span>${esc(shellObj.name)}</span></button>
          <button type="button" class="btn ghost sm icon" id="wb-studio-btn" title="Customize Appearance">${icon('palette', 14)}</button>
        </div>`;
    }

    bar.onclick = e => {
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
        Hub.go(goBtn.dataset.wbGo);
        return;
      }
      if (e.target.closest('#wb-close-all')) {
        const { closed } = this.closeAllTabs(primaryId, Hub);
        if (!closed.length) return;
        this.renderTabBar('home', Hub);
        if (primaryId !== 'home') Hub.go('home');
        Hub.toast(`Closed ${closed.length} tabs`, null, {
          action: {
            label: 'Undo',
            run: () => {
              this.restoreTabs(closed, Hub);
              this.renderTabBar(primaryId || 'home', Hub);
              if (primaryId && primaryId !== 'home') Hub.go(primaryId);
            },
          },
        });
        return;
      }
      if (e.target.closest('#wb-new-tab')) return Hub.openPalette();
      if (e.target.closest('#wb-split-btn')) {
        if (readSplit(Hub)) this.closeSplit(primaryId, Hub);
        else this.openSplit(null, primaryId, Hub);
        return;
      }
      if (e.target.closest('#wb-shell-btn')) {
        appearance.cycleShell();
        return;
      }
      if (e.target.closest('#wb-studio-btn')) {
        if (Hub.openCustomize) Hub.openCustomize('themes');
      }
    };

    bar.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tabEl = e.target.closest('.wb-tab[data-wb-go]');
      if (!tabEl || e.target.closest('[data-wb-close]')) return;
      e.preventDefault();
      Hub.go(tabEl.dataset.wbGo);
    };

    bar.onauxclick = e => {
      if (e.button !== 1) return;
      const tabEl = e.target.closest('.wb-tab[data-wb-go]');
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
    if (!resizer || !wb || resizer.dataset.bound) return;
    resizer.dataset.bound = '1';
    applyRatio(readRatio());

    resizer.addEventListener('pointerdown', e => {
      e.preventDefault();
      const rect = wb.getBoundingClientRect();
      if (!rect.width) return;
      resizer.classList.add('dragging');
      let lastRatio = readRatio();

      const onMove = ev => {
        const pct = ((ev.clientX - rect.left) / rect.width) * 100;
        lastRatio = Math.round(Math.min(75, Math.max(25, pct)));
        applyRatio(lastRatio);
      };
      const onUp = () => {
        resizer.classList.remove('dragging');
        store.set(RATIO_KEY, lastRatio);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  },
};
