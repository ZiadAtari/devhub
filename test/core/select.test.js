// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { enhanceSelect, enhanceSelectsIn, initSelects, destroySelects } from '../../src/core/select.js';
import { buildDesignPackCss, partSelector } from '../../src/core/pack-v3.js';

afterEach(() => {
  destroySelects();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.graphics;
});

describe('Enhanced select dropdowns (src/core/select.js)', () => {
  it('progressively enhances select.input while keeping the native select in the DOM', () => {
    document.body.innerHTML = `
      <select class="input sm" id="tk-pri" aria-label="Priority">
        <option value="">All priorities</option>
        <option value="1">Urgent</option>
        <option value="2">High</option>
      </select>
    `;
    const sel = document.getElementById('tk-pri');
    const ctrl = enhanceSelect(sel);
    expect(ctrl).toBeTruthy();

    const wrap = sel.closest('.dh-select');
    const trigger = wrap.querySelector('.dh-select-trigger');
    expect(trigger).toBeTruthy();
    expect(trigger.classList.contains('input')).toBe(true);
    expect(trigger.classList.contains('sm')).toBe(true);
    expect(trigger.getAttribute('aria-label')).toBe('Priority');
    expect(trigger.querySelector('.dh-select-lbl').textContent).toBe('All priorities');
    expect(wrap.classList.contains('has-val')).toBe(false);
    expect(sel.classList.contains('dh-select-native')).toBe(true);
  });

  it('skips [multiple] and [data-native-select] selects', () => {
    document.body.innerHTML = `
      <select class="input" id="m" multiple><option>A</option></select>
      <select class="input" id="n" data-native-select><option>B</option></select>
    `;
    enhanceSelectsIn(document.body);
    expect(document.getElementById('m').closest('.dh-select')).toBeNull();
    expect(document.getElementById('n').closest('.dh-select')).toBeNull();
  });

  it('opens a .menu.dh-select-menu listbox, selects an option, and fires input/change', () => {
    document.body.innerHTML = `
      <select class="input" id="tk-pri">
        <option value="">All priorities</option>
        <option value="1">Urgent</option>
        <option value="2">High</option>
      </select>
    `;
    const sel = document.getElementById('tk-pri');
    const onInput = vi.fn();
    const onChange = vi.fn();
    sel.addEventListener('input', onInput);
    sel.addEventListener('change', onChange);

    enhanceSelect(sel);
    const wrap = sel.closest('.dh-select');
    const trigger = wrap.querySelector('.dh-select-trigger');

    trigger.click();
    expect(wrap.classList.contains('is-open')).toBe(true);
    expect(trigger.classList.contains('is-open')).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const menu = document.querySelector('.menu.dh-select-menu');
    expect(menu).toBeTruthy();
    const opts = menu.querySelectorAll('.dh-select-opt');
    expect(opts.length).toBe(3);

    opts[1].click();
    expect(sel.value).toBe('1');
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(trigger.querySelector('.dh-select-lbl').textContent).toBe('Urgent');
    expect(wrap.classList.contains('has-val')).toBe(true);
    expect(wrap.classList.contains('is-open')).toBe(false);
  });

  it('syncs programmatic .value assignments and dynamic innerHTML option updates', async () => {
    document.body.innerHTML = `<select class="input" id="tk-tag"></select>`;
    const sel = document.getElementById('tk-tag');
    enhanceSelect(sel);
    const wrap = sel.closest('.dh-select');
    const lbl = wrap.querySelector('.dh-select-lbl');

    sel.innerHTML = `<option value="">All tags</option><option value="ui">ui</option><option value="bug">bug</option>`;
    sel.value = 'ui';
    await Promise.resolve();

    expect(lbl.textContent).toBe('ui');
    expect(wrap.classList.contains('has-val')).toBe(true);

    sel.value = '';
    expect(lbl.textContent).toBe('All tags');
    expect(wrap.classList.contains('has-val')).toBe(false);
  });

  it('supports optgroup headers and keyboard navigation (ArrowDown, Enter, Escape)', () => {
    document.body.innerHTML = `
      <select class="input sm" id="cu-preset-sel">
        <optgroup label="Built-in">
          <option value="all">All tools</option>
          <option value="web">Web</option>
        </optgroup>
        <optgroup label="Saved">
          <option value="my-pack">My Pack</option>
        </optgroup>
      </select>
    `;
    const sel = document.getElementById('cu-preset-sel');
    enhanceSelect(sel);
    const trigger = sel.closest('.dh-select').querySelector('.dh-select-trigger');

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const menu = document.querySelector('.menu.dh-select-menu');
    expect(menu).toBeTruthy();
    expect([...menu.querySelectorAll('.dh-select-grp')].map(g => g.textContent)).toEqual(['Built-in', 'Saved']);

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(sel.value).toBe('web');

    // Re-open and press Escape
    trigger.click();
    expect(document.querySelector('.menu.dh-select-menu')).toBeTruthy();
    const escEv = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    trigger.dispatchEvent(escEv);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('mounts popover inside nearest .overlay when select is inside a modal', () => {
    document.body.innerHTML = `
      <div class="overlay">
        <div class="modal">
          <select class="ghost-in" id="tk-status">
            <option value="todo">To do</option>
            <option value="done">Done</option>
          </select>
        </div>
      </div>
    `;
    initSelects();
    const overlay = document.querySelector('.overlay');
    const trigger = document.querySelector('.dh-select-trigger');
    expect(trigger.classList.contains('ghost-in')).toBe(true);

    trigger.click();
    const menu = overlay.querySelector('.menu.dh-select-menu');
    expect(menu).toBeTruthy();
  });
});

describe('select observer (src/core/select.js)', () => {
  it('enhances selects added later, nested anywhere, and skips nodes without one', async () => {
    initSelects();
    const plain = document.createElement('div');
    plain.innerHTML = '<p><span>no select here</span></p>';
    document.body.appendChild(plain);
    const host = document.createElement('div');
    host.innerHTML = '<section><label><select class="input" id="late"><option>A</option></select></label></section>';
    document.body.appendChild(host);
    await Promise.resolve();
    await new Promise(r => setTimeout(r, 0));
    expect(document.getElementById('late').closest('.dh-select')).toBeTruthy();
    expect(document.querySelectorAll('.dh-select-trigger').length).toBe(1);
    expect(plain.querySelector('.dh-select')).toBeNull();
  });
});

describe('Style Pack v3 dropdown integration (src/core/pack-v3.js)', () => {
  it('exposes select and menu.item parts with :on states and input inheritance', () => {
    expect(partSelector('select', 'on')).toContain('.dh-select-trigger.input.is-open');
    expect(partSelector('menu.item', 'on')).toContain('.dh-select-opt.is-selected');

    const css = buildDesignPackCss({
      components: {
        input: { radius: [10], background: [{ color: '#111111' }] },
        'menu.item:on': { color: '#ff6b35' },
      },
      motion: { duration: 150, easing: 'spring' },
    });
    expect(css).toContain('.dh-select-trigger.input');
    expect(css).toContain('--dh-menu-dur:150ms');
    expect(css).toContain('.dh-select-opt.is-selected{color:#ff6b35}');
  });
});
