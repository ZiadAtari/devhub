/* =============================================================================
   COMMAND PALETTE: keyboard-first jump/search/paste dialog.
   Receives Hub callbacks via arguments so this module never imports hub.js.
   ============================================================================= */
import { $, $$, esc } from './util.js';
import { icon } from './icons.js';
import { modal } from './ui.js';

export function openCommandPalette({ search, hasTasks, showKeys, openSplit }) {
  if ($('.modal.palette')) return;
  const m = modal({ cls: 'palette', label: 'Jump to a tool' });
  const palHint = hasTasks ? 'Jump to a tool, run an action, or find a ticket' : 'Jump to a tool or run an action';
  m.box.innerHTML = `<div class="pal-in">${icon('search', 18)}<input placeholder="${palHint}…" aria-label="${palHint}" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="pal-list" aria-autocomplete="list"></div><div class="pal-list" id="pal-list" role="listbox" aria-label="Results"></div><div class="pal-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> move</span><span><span class="kbd">↵</span> open</span><span><span class="kbd">Alt</span><span class="kbd">↵</span> split</span><span><span class="kbd">esc</span> close</span><button type="button" class="pal-keys-btn" id="pal-keys-btn" title="All keyboard shortcuts"><span class="kbd">?</span> shortcuts</button></div>`;
  const inp = $('input', m.box),
    list = $('.pal-list', m.box);
  let items = [],
    sel = 0;
  function render() {
    // <input> drops line breaks, so keep the full pasted text (stack traces, logs) while the box still shows it.
    items = search(inp.value, full && inp.value === flat ? full : inp.value).slice(0, 60);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    if (!items.length) {
      list.innerHTML = `<div class="pal-empty" role="option" aria-disabled="true">No matches</div>`;
      inp.setAttribute('aria-expanded', 'false');
      inp.removeAttribute('aria-activedescendant');
      return;
    }
    let lastSec = null,
      html = '';
    items.forEach((it, i) => {
      if (it.section !== lastSec) {
        html += `<div class="pal-sec" role="presentation">${esc(it.section)}</div>`;
        lastSec = it.section;
      }
      html += `<div class="pal-item ${i === sel ? 'sel' : ''}" id="pal-opt-${i}" role="option" aria-selected="${i === sel}" data-i="${i}">${icon(it.icon || 'arrow')}<span>${esc(it.label)}</span><span class="hint">${esc(it.hint || '')}</span></div>`;
    });
    list.innerHTML = html;
    const s = $('.pal-item.sel', list);
    if (s) s.scrollIntoView({ block: 'nearest' });
    inp.setAttribute('aria-expanded', 'true');
    inp.setAttribute('aria-activedescendant', 'pal-opt-' + sel);
  }
  function run(i, split = false) {
    const it = items[i];
    if (!it) return;
    m.close();
    if (split && openSplit && it.tool && it.tool !== 'home') {
      const payload = it.detected ? (full && inp.value === flat ? full : inp.value).trim() : undefined;
      setTimeout(() => openSplit(it.tool, payload), 0);
      return;
    }
    setTimeout(it.run, 0);
  }
  let full = '',
    flat = '';
  inp.setFull = t => {
    full = t;
    inp.value = t;
    flat = inp.value;
  };
  inp.addEventListener('paste', e => {
    const t = e.clipboardData && e.clipboardData.getData('text');
    if (t && /\n/.test(t) && !inp.value) {
      e.preventDefault();
      inp.setFull(t);
      sel = 0;
      render();
    }
  });
  inp.addEventListener('input', () => {
    sel = 0;
    render();
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      sel = (sel + 1) % items.length;
      render();
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      sel = (sel - 1 + items.length) % items.length;
      render();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(sel, e.altKey);
    }
  });
  list.addEventListener('mousemove', e => {
    const it = e.target.closest('.pal-item');
    if (it && +it.dataset.i !== sel) {
      sel = +it.dataset.i;
      $$('.pal-item', list).forEach(x => {
        const on = +x.dataset.i === sel;
        x.classList.toggle('sel', on);
        x.setAttribute('aria-selected', on);
      });
      inp.setAttribute('aria-activedescendant', 'pal-opt-' + sel);
    }
  });
  list.addEventListener('click', e => {
    const it = e.target.closest('.pal-item');
    if (it) run(+it.dataset.i);
  });
  render();
  $('#pal-keys-btn', m.box)?.addEventListener('click', () => {
    m.close();
    showKeys();
  });
  inp.focus();
}
