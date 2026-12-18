import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import Hub from '../../src/core/hub.js';
import { modalStack } from '../../src/core/ui.js';
import { data } from '../../src/core/storage.js';
import '../../src/core/home.js';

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

const key = (el, k, extra = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra });
  el.dispatchEvent(e);
  return e;
};
const type = (el, v) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('Home search box', () => {
  beforeAll(() => {
    for (const [id, name, group] of [
      ['regex', 'Regex tester', 'Debug'],
      ['json', 'JSON', 'Transform'],
      ['cron', 'Cron', 'Reference'],
    ]) {
      if (!Hub.has(id))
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
  });

  beforeEach(() => {
    localStorage.clear();
    data.doc = { savedAt: 0, items: {} };
    mountShellDom();
    history.replaceState(null, '', '#/home');
    Hub.setManyHidden(['cron'], true);
    Hub.boot();
    Hub.reload();
  });

  afterEach(() => {
    while (modalStack.length) modalStack[modalStack.length - 1].close();
    Hub.setManyHidden(['cron'], false);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shares one search with the Command Palette and leaves hidden tools out of it', () => {
    expect(Hub.search('regex').some(it => it.tool === 'regex')).toBe(true);
    expect(Hub.search('cron').some(it => it.tool === 'cron')).toBe(false);
    Hub.openPalette();
    const inp = document.querySelector('.modal.palette input');
    type(inp, 'cron');
    expect(document.querySelector('.modal.palette .pal-list').textContent).not.toContain('Cron');
  });

  it('lists results while typing and opens the highlighted one on Enter instead of adding a line', () => {
    vi.useFakeTimers();
    const sm = document.getElementById('hm-smart');
    type(sm, 'regex');
    const rows = document.querySelectorAll('#hm-smart-out .hsmart-item');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].textContent).toContain('Regex tester');
    const e = key(sm, 'Enter');
    expect(e.defaultPrevented).toBe(true);
    vi.runAllTimers();
    expect(location.hash).toBe('#/regex');
  });

  it('keeps Shift+Enter for a new line and never inserts one on a plain Enter with no match', () => {
    const sm = document.getElementById('hm-smart');
    type(sm, 'zzzz nothing');
    expect(key(sm, 'Enter').defaultPrevented).toBe(true);
    expect(sm.value).toBe('zzzz nothing');
    expect(key(sm, 'Enter', { shiftKey: true }).defaultPrevented).toBe(false);
  });

  it('says when the query names a hidden tool, and the placeholder says what the box searches', () => {
    const sm = document.getElementById('hm-smart');
    expect(sm.getAttribute('placeholder')).toMatch(/^Search tools/);
    type(sm, 'cron');
    const out = document.getElementById('hm-smart-out').textContent;
    expect(out).toContain('Cron is hidden');
    expect(document.querySelector('#hm-smart-out .hsmart-item')).toBeNull();
  });

  it('moves the highlight with the arrow keys and clears on Escape', () => {
    const sm = document.getElementById('hm-smart');
    type(sm, 'e');
    const n = document.querySelectorAll('#hm-smart-out .hsmart-item').length;
    if (n > 1) {
      key(sm, 'ArrowDown');
      expect(document.querySelector('#hm-smart-out .hsmart-item.sel').dataset.i).toBe('1');
    }
    key(sm, 'Escape');
    expect(sm.value).toBe('');
    expect(document.getElementById('hm-smart-out').innerHTML).toBe('');
  });
});
