import { describe, it, expect, beforeEach } from 'vitest';
import { initSearchBox, attachSearchSuggestions } from '../../src/lib/search-bar.js';

describe('expanding search bar and suggestions', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('tracks has-val state and clears query with clear button', () => {
    document.body.innerHTML = '<div class="dh-search"><input class="input" id="q"></div>';
    const wrap = document.querySelector('.dh-search');
    const inp = document.querySelector('#q');
    initSearchBox(inp);

    expect(wrap.classList.contains('has-val')).toBe(false);
    inp.value = 'abc';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    expect(wrap.classList.contains('has-val')).toBe(true);

    let inputs = 0;
    inp.addEventListener('input', () => inputs++);
    wrap.querySelector('.dh-search-clr').click();
    expect(inp.value).toBe('');
    expect(wrap.classList.contains('has-val')).toBe(false);
    expect(inputs).toBe(1);
  });

  it('supports append-mode qualifier chips, toggling, and Escape closing', () => {
    document.body.innerHTML = '<div class="dh-search"><input class="input" id="tk-q"></div>';
    const wrap = document.querySelector('.dh-search');
    const inp = document.querySelector('#tk-q');
    attachSearchSuggestions(inp, {
      title: 'Filter shortcuts',
      mode: 'append',
      items: [
        { token: 'is:blocked', desc: 'blocked' },
        { token: 'p:1', desc: 'urgent' },
        { token: '@', desc: 'mention' },
      ],
    });

    inp.focus();
    expect(wrap.classList.contains('sug-open')).toBe(true);
    expect(inp.getAttribute('aria-expanded')).toBe('true');

    // Clicking a complete qualifier inserts it and marks it active
    const blkChip = wrap.querySelector('[data-token="is:blocked"]');
    blkChip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(inp.value).toBe('is:blocked ');
    expect(wrap.querySelector('[data-token="is:blocked"]').classList.contains('on')).toBe(true);

    // Clicking the same complete qualifier toggles it off
    wrap
      .querySelector('[data-token="is:blocked"]')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(inp.value).toBe('');

    // Prefix token leaves no trailing space so user can keep typing
    wrap
      .querySelector('[data-token="@"]')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(inp.value).toBe('@');

    // Escape closes suggestion tray
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(wrap.classList.contains('sug-open')).toBe(false);
  });

  it('supports replace-mode chips and hideWhenTyping', () => {
    document.body.innerHTML = '<div class="dh-search"><input class="input" id="cd-q"></div>';
    const wrap = document.querySelector('.dh-search');
    const inp = document.querySelector('#cd-q');
    attachSearchSuggestions(inp, {
      title: 'Examples',
      mode: 'replace',
      hideWhenTyping: true,
      items: ['502', 'ECONNRESET'],
    });

    inp.focus();
    expect(wrap.classList.contains('sug-open')).toBe(true);

    // Typing hides tray when hideWhenTyping is enabled
    inp.value = '5';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    expect(wrap.classList.contains('sug-open')).toBe(false);

    // Clearing restores tray while still focused
    inp.value = '';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    expect(wrap.classList.contains('sug-open')).toBe(true);

    // Clicking chip sets full value and closes tray
    wrap
      .querySelector('[data-token="ECONNRESET"]')
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(inp.value).toBe('ECONNRESET');
    expect(wrap.classList.contains('sug-open')).toBe(false);
  });
});
