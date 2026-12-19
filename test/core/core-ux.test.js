import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Hub from '../../src/core/hub.js';
import { modal, modalStack } from '../../src/core/ui.js';
import { connection } from '../../src/core/connection.js';
import { data, store } from '../../src/core/storage.js';
import { importBackup } from '../../src/core/storage-ui.js';
import { workbench } from '../../src/core/workbench.js';
import { themes } from '../../src/core/themes.js';
import { appearance, homeLayout } from '../../src/core/appearance.js';
import { initCustomizeUI } from '../../src/core/customize-ui.js';
import '../../src/core/home.js';

const loadThemeJson = name => JSON.parse(readFileSync(resolve(process.cwd(), 'src/themes', name + '.json'), 'utf8'));

function mountShellDom() {
  document.body.innerHTML = `
    <div id="app">
      <aside id="sidebar">
        <div class="brand">
          <span>DevHub</span>
          <button id="sidebar-toggle"></button>
          <button id="mob-nav-close"></button>
        </div>
        <button id="jump"><span id="jump-kbd"></span></button>
        <nav id="nav"></nav>
        <button id="conn-badge"></button>
        <div id="storage-status"></div>
        <button id="customize"></button>
        <button id="keys-btn">?</button>
        <button id="theme"></button>
        <button id="version"></button>
      </aside>
      <div id="nav-scrim" hidden></div>
      <main>
        <div id="tabbar"></div>
        <header class="topbar">
          <button id="mob-nav-btn"></button>
          <h1 id="tb-title"></h1>
          <button id="tb-pin" hidden></button>
          <div id="tb-sub"></div>
          <div id="tb-actions"></div>
          <button id="tb-split-btn"></button>
          <button id="tb-shell-btn"></button>
        </header>
        <div id="wb-mob-split-bar" hidden></div>
        <div id="workbench">
          <section id="view" tabindex="-1"></section>
          <div id="split-resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-valuemin="25" aria-valuemax="75" aria-valuenow="50" hidden></div>
          <div id="split-pane" hidden><div class="split-head" id="split-head"></div><section id="view-split"></section></div>
        </div>
      </main>
    </div>
    <div id="toasts"></div>
  `;
}

describe('core UX, accessibility, safety & layout fixes', () => {
  beforeAll(() => {
    if (!themes.get('dark')) themes.register(loadThemeJson('dark'));
    if (!themes.get('light')) themes.register(loadThemeJson('light'));
    if (!Hub.has('json')) {
      Hub.register({
        id: 'json',
        builtin: true,
        order: 10,
        name: 'JSON',
        group: 'Transform',
        icon: 'braces',
        desc: 'Format JSON',
        render(el) {
          el.textContent = 'json';
        },
      });
    }
    if (!Hub.has('diff')) {
      Hub.register({
        id: 'diff',
        builtin: true,
        order: 11,
        name: 'Diff',
        group: 'Debug',
        icon: 'diff',
        desc: 'Compare text',
        render(el, ctx) {
          el.textContent = 'diff';
          ctx?.onKey?.(e => {
            if (e.key === 'd') e.preventDefault();
          });
        },
      });
    }
    for (const [id, name, group] of [
      ['regex', 'Regex', 'Debug'],
      ['jwt', 'JWT', 'Inspect'],
      ['encode', 'Base64', 'Transform'],
      ['tasks', 'Tasks', 'Work'],
    ]) {
      if (!Hub.has(id)) {
        Hub.register({
          id,
          builtin: true,
          order: 12,
          name,
          group,
          icon: 'code',
          desc: name,
          render(el) {
            el.textContent = id;
          },
        });
      }
    }
    if (!Hub.openCustomize) initCustomizeUI();
  });

  beforeEach(() => {
    localStorage.clear();
    data.doc = { savedAt: 0, items: {} };
    while (modalStack.length) modalStack[modalStack.length - 1].close();
    delete document.documentElement.dataset.mobileNav;
    delete document.documentElement.dataset.splitOpen;
    mountShellDom();
    history.replaceState(null, '', '#/home');
  });

  afterEach(() => {
    while (modalStack.length) modalStack[modalStack.length - 1].close();
    Hub.setMobileNav(false);
    workbench.closeSplit('home', Hub);
    delete document.documentElement.dataset.mobileNav;
    delete document.documentElement.dataset.splitOpen;
    connection.setOffline(true, false);
    vi.restoreAllMocks();
  });

  it('traps Tab/Shift+Tab focus inside modals and toggles #app inert', () => {
    const app = document.getElementById('app');
    expect(app.inert).toBeFalsy();
    const m = modal({ label: 'Test dialog' });
    m.box.innerHTML = '<button id="b1">First</button><button id="b2">Second</button>';
    expect(app.inert).toBe(true);

    const b1 = m.box.querySelector('#b1');
    const b2 = m.box.querySelector('#b2');
    const ov = m.box.parentElement;

    b2.focus();
    const fwd = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    ov.dispatchEvent(fwd);
    expect(fwd.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(b1);

    b1.focus();
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    ov.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(b2);

    m.close();
    expect(app.inert).toBe(false);
  });

  it('requires confirmDialog before switching Offline -> Online via #conn-badge and returns to Offline directly', () => {
    Hub.boot();
    expect(connection.isOffline()).toBe(true);
    const badge = document.getElementById('conn-badge');

    badge.click();
    expect(connection.isOffline()).toBe(true);
    const dlg = document.querySelector('.dh-confirm');
    expect(dlg).not.toBeNull();
    expect(dlg.textContent).toContain('Online mode');

    dlg.querySelector('[data-confirm-ok]').click();
    expect(connection.isOffline()).toBe(false);

    badge.click();
    expect(connection.isOffline()).toBe(true);
  });

  it('uses confirmDialog with item summary and Undo for importBackup instead of window.confirm', async () => {
    const origConfirm = window.confirm;
    let confirmCalled = false;
    window.confirm = () => {
      confirmCalled = true;
      return true;
    };
    try {
      data.doc = { savedAt: 1, items: { tasks: { tasks: [{ id: 'T-1', title: 'Old task' }] } } };
      const backupText = JSON.stringify({
        format: 2,
        savedAt: 20,
        data: {
          tasks: { tasks: [{ id: 'T-2', title: 'Imported task' }] },
          notes: { '2026-12-16': 'Note' },
        },
      });
      const fileObj = { name: 'backup.json', text: async () => backupText };
      const origClick = HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click = function () {
        Object.defineProperty(this, 'files', { value: [fileObj], configurable: true });
        const origRead = FileReader.prototype.readAsText;
        FileReader.prototype.readAsText = function () {
          this.result = backupText;
          this.onload?.();
        };
        try {
          this.onchange?.();
        } finally {
          FileReader.prototype.readAsText = origRead;
        }
      };
      try {
        await importBackup();
      } finally {
        HTMLInputElement.prototype.click = origClick;
      }

      expect(confirmCalled).toBe(false);
      const dlg = document.querySelector('.dh-confirm');
      expect(dlg).not.toBeNull();
      expect(dlg.textContent).toContain('1 ticket');
      expect(dlg.textContent).toContain('1 daily note');

      dlg.querySelector('[data-confirm-ok]').click();
      expect(data.doc.items.tasks.tasks[0].id).toBe('T-2');

      const undoBtn = document.querySelector('#toasts .toast-btn');
      expect(undoBtn).not.toBeNull();
      undoBtn.click();
      expect(data.doc.items.tasks.tasks[0].id).toBe('T-1');
    } finally {
      if (origConfirm === undefined) delete window.confirm;
      else window.confirm = origConfirm;
    }
  });

  it('defaults Home Tool Index to Quick shelf, keeps #hm-tool-q stable on input, and uses button.tool-card-go', () => {
    Hub.boot();
    Hub.reload();
    const quickTab = document.querySelector('.hm-tab[data-hm-filter="shelf"]');
    expect(quickTab).not.toBeNull();
    expect(quickTab.classList.contains('on')).toBe(true);

    const qInp = document.getElementById('hm-tool-q');
    expect(qInp).not.toBeNull();
    qInp.value = 'diff';
    qInp.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById('hm-tool-q')).toBe(qInp);

    const btn = document.querySelector('.tool-card-go[data-go="diff"]');
    expect(btn).not.toBeNull();
    expect(btn.tagName).toBe('BUTTON');
  });

  it('supports keyboard Arrow/Home/End/Enter resizing and vertical pointer math on #split-resizer', () => {
    store.del('workbench-split-ratio');
    workbench.initResizer();
    const resizer = document.getElementById('split-resizer');
    const wb = document.getElementById('workbench');

    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(resizer.getAttribute('aria-valuenow')).toBe('55');
    expect(wb.style.getPropertyValue('--split-ratio')).toBe('55%');

    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(resizer.getAttribute('aria-valuenow')).toBe('25');

    resizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(resizer.getAttribute('aria-valuenow')).toBe('50');

    wb.style.flexDirection = 'column';
    wb.getBoundingClientRect = () => ({ left: 0, top: 0, width: 390, height: 400, right: 390, bottom: 400 });
    resizer.dispatchEvent(
      new PointerEvent('pointerdown', { clientX: 50, clientY: 200, bubbles: true, cancelable: true }),
    );
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 50, clientY: 280, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    expect(resizer.getAttribute('aria-orientation')).toBe('horizontal');
    expect(resizer.getAttribute('aria-valuenow')).toBe('70');
  });

  it('wraps src/core/home.css in @layer app so primitives and responsive layers stay intact', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/core/home.css'), 'utf8');
    expect(css).toMatch(/@layer\s+app\s*\{/);
    expect(css).not.toMatch(/^\.stat\s*\{/m);
  });

  it('sets <main> inert, traps Tab focus inside the mobile drawer, and restores focus on close (F3)', () => {
    Hub.boot();
    const trigger = document.getElementById('mob-nav-btn');
    const closeBtn = document.getElementById('mob-nav-close');
    const mainEl = document.querySelector('main');
    const verBtn = document.getElementById('version');

    trigger.focus();
    Hub.setMobileNav(true);
    expect(document.documentElement.dataset.mobileNav).toBe('open');
    expect(mainEl.inert).toBe(true);
    expect(document.activeElement).toBe(closeBtn);

    verBtn.focus();
    const fwd = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(fwd);
    expect(fwd.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('sidebar-toggle'));

    closeBtn.click();
    expect(document.documentElement.dataset.mobileNav).toBeUndefined();
    expect(mainEl.inert).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('requires confirmDialog on #cu-net-toggle, palette Online toggle, and remote sync adapter Use (F4)', async () => {
    Hub.boot();
    if (!connection.getAdapter('file')) {
      connection.registerAdapter({
        id: 'file',
        name: 'File',
        kind: 'local',
        status: () => 'connected',
      });
    }
    if (!connection.getAdapter('test-remote')) {
      connection.registerAdapter({
        id: 'test-remote',
        name: 'Test Remote',
        kind: 'remote',
        status: () => 'connected',
      });
    }
    expect(connection.isOffline()).toBe(true);

    Hub.openCustomize('connection');
    document.getElementById('cu-net-toggle').click();
    expect(connection.isOffline()).toBe(true);
    const dlg1 = document.querySelector('.dh-confirm');
    expect(dlg1).not.toBeNull();
    dlg1.querySelector('[data-confirm-ok]').click();
    expect(connection.isOffline()).toBe(false);

    document.getElementById('cu-net-toggle').click();
    expect(connection.isOffline()).toBe(true);

    document.getElementById('cu-adv-toggle').click();
    const useBtn = document.querySelector('[data-ad-use="test-remote"]');
    expect(useBtn).not.toBeNull();
    useBtn.click();
    expect(connection.isOffline()).toBe(true);
    const dlg2 = document.querySelector('.dh-confirm');
    expect(dlg2).not.toBeNull();
    dlg2.querySelector('[data-confirm-ok]').click();
    expect(connection.isOffline()).toBe(false);
    expect(connection.activeAdapterId()).toBe('test-remote');

    connection.setOffline(true, false);
    modalStack[modalStack.length - 1].close();

    Hub.openPalette();
    const palInp = document.querySelector('.modal.palette input');
    palInp.value = 'Switch to Online';
    palInp.dispatchEvent(new Event('input', { bubbles: true }));
    palInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 25));
    expect(connection.isOffline()).toBe(true);
    const dlg3 = document.querySelector('.dh-confirm');
    expect(dlg3).not.toBeNull();
    dlg3.querySelector('[data-confirm-ok]').click();
    expect(connection.isOffline()).toBe(false);
  });

  it('routes keyboard shortcuts to active secondary split pane and tracks activePane + mobile switcher (F5, F6)', () => {
    Hub.boot();
    Hub.go('json');
    workbench.openSplit('diff', 'json', Hub);
    const wb = document.getElementById('workbench');
    expect(wb.dataset.activePane).toBe('split');
    expect(document.documentElement.dataset.splitOpen).toBe('true');

    const ev = new KeyboardEvent('keydown', { key: 'd', bubbles: true, cancelable: true });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);

    const mobPrimary = document.querySelector('#wb-mob-split-bar [data-mob-pane="primary"]');
    expect(mobPrimary).not.toBeNull();
    mobPrimary.click();
    expect(wb.dataset.mobPane).toBe('primary');
    expect(wb.dataset.activePane).toBe('primary');
  });

  it('renders sibling tab buttons without nesting inside role="tab" and supports roving Arrow keys on tablists (F9)', () => {
    Hub.boot();
    Hub.reload();
    workbench.openTab('json', Hub);
    workbench.openTab('diff', Hub);
    workbench.renderTabBar('json', Hub);

    const tabs = [...document.querySelectorAll('#tabbar .wb-tabs [role="tab"]')];
    expect(tabs.length).toBeGreaterThanOrEqual(3);
    tabs.forEach(t => {
      expect(t.tagName).toBe('BUTTON');
      expect(t.querySelector('button')).toBeNull();
    });

    tabs[0].focus();
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute('tabindex')).toBe('0');

    const hmTabs = [...document.querySelectorAll('.hm-track-tabs [role="tab"]')];
    expect(hmTabs.length).toBeGreaterThan(2);
    hmTabs[0].focus();
    hmTabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(hmTabs[1]);
    expect(hmTabs[1].getAttribute('aria-selected')).toBe('true');
  });

  it('backfills Home Tool Index > Quick to 6 tools after opening 1 recent tool (F10)', () => {
    store.set('recent-tools', ['json']);
    Hub.boot();
    Hub.reload();
    const cards = document.querySelectorAll('#hm-tools-body .tool-card');
    expect(cards.length).toBe(6);
  });

  it('confirms Appearance & Workspace Reset with Undo recovery and shares closeAllWithUndo (F15, F16)', () => {
    Hub.boot();
    appearance.set({ accent: '#3fb67f' }, true);
    Hub.openCustomize('themes');
    document.getElementById('cu-app-reset').click();
    const dlg1 = document.querySelector('.dh-confirm');
    expect(dlg1).not.toBeNull();
    dlg1.querySelector('[data-confirm-ok]').click();
    expect(appearance.get().accent).toBe('');
    document.querySelector('#toasts .toast-btn').click();
    expect(appearance.get().accent).toBe('#3fb67f');

    homeLayout.setHidden('tools', true);
    document.querySelector('#cu-tabs [data-tab="layout"]').click();
    document.getElementById('cu-hm-reset').click();
    const dlg2 = document.querySelector('.dh-confirm');
    expect(dlg2).not.toBeNull();
    document.querySelector('[data-confirm-ok]').click();
    expect(homeLayout.isHidden('tools')).toBe(false);
    document.querySelector('#toasts .toast-btn').click();
    expect(homeLayout.isHidden('tools')).toBe(true);
    modalStack[modalStack.length - 1].close();

    workbench.openTab('json', Hub);
    workbench.openTab('diff', Hub);
    workbench.openSplit('diff', 'json', Hub);
    workbench.closeAllWithUndo('json', Hub);
    expect(workbench.tabs(Hub).length).toBe(0);
    const toastBtns = document.querySelectorAll('#toasts .toast-btn');
    toastBtns[toastBtns.length - 1].click();
    expect(workbench.tabs(Hub)).toContain('json');
    expect(workbench.splitId(Hub)).toBe('diff');
  });

  it('focuses/swaps instead of closing split on tab click and falls back cleanly on colliding openSplit (F3)', () => {
    Hub.boot();
    Hub.reload();
    workbench.openSplit('diff', 'home', Hub);
    expect(workbench.splitId(Hub)).toBe('diff');
    workbench.setActivePane('primary');

    const diffTab = document.querySelector('#tabbar [data-wb-go="diff"]');
    expect(diffTab).not.toBeNull();
    diffTab.click();
    expect(workbench.splitId(Hub)).toBe('diff');
    expect(workbench.activePane()).toBe('split');

    const ok = workbench.openSplit('json', 'json', Hub);
    expect(ok).toBe(true);
    expect(workbench.splitId(Hub)).not.toBe('json');
  });
});
