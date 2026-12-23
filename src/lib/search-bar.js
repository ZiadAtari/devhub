/* =============================================================================
   EXPANDING SEARCH BAR & STAGGERED SUGGESTIONS
   Attaches clear-button state (.has-val) and an optional animated suggestion
   tray (.sug-open) to any `<div class="dh-search">...<input>...</div>` wrapper.
   ============================================================================= */

function escHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function normItem(item) {
  return typeof item === 'string' ? { token: item, desc: '' } : { token: item.token, desc: item.desc || '' };
}

function isPrefixToken(token) {
  return token === '@' || token === '#' || token.endsWith(':');
}

function splitWords(value) {
  return value.trim().match(/(?:[^\s"]+|"[^"]*")+/g) || [];
}

/** Ensures `.has-val` state and a single inline clear button inside `.dh-search`. */
export function initSearchBox(input) {
  const wrap = input?.closest('.dh-search');
  if (!wrap) return null;

  let clr = wrap.querySelector('.dh-search-clr');
  if (!clr) {
    clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'dh-search-clr';
    clr.tabIndex = -1;
    clr.title = 'Clear search';
    clr.setAttribute('aria-label', 'Clear search');
    clr.textContent = '×';
    wrap.appendChild(clr);
  }

  const syncVal = () => wrap.classList.toggle('has-val', Boolean(input.value.trim()));
  syncVal();

  if (!wrap._dhSearchBound) {
    wrap._dhSearchBound = true;
    input.addEventListener('input', syncVal);
    clr.addEventListener('mousedown', e => e.preventDefault());
    clr.addEventListener('click', () => {
      input.value = '';
      syncVal();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
  }

  return { wrap, syncVal };
}

/**
 * Enhances a `.dh-search` input with animated suggestion chips.
 * @param {HTMLInputElement} input
 * @param {object} [opts]
 * @param {string} [opts.title]
 * @param {'replace'|'append'} [opts.mode]
 * @param {Array<string|{token:string, desc?:string}>} [opts.items]
 * @param {Function} [opts.getItems]
 * @param {boolean} [opts.hideWhenTyping]
 */
export function attachSearchSuggestions(input, opts = {}) {
  const box = initSearchBox(input);
  if (!box) return null;
  const { wrap, syncVal } = box;
  const mode = opts.mode || 'replace';
  const title = opts.title || 'Suggestions';
  const hideWhenTyping = Boolean(opts.hideWhenTyping);

  let tray = wrap.querySelector('.dh-sug');
  if (!tray) {
    tray = document.createElement('div');
    tray.className = 'dh-sug';
    tray.setAttribute('role', 'listbox');
    tray.setAttribute('aria-label', title);
    wrap.appendChild(tray);
  }

  const readItems = () => {
    const raw = typeof opts.getItems === 'function' ? opts.getItems() : opts.items;
    return (raw || []).map(normItem);
  };

  function filterItems() {
    const all = readItems();
    const raw = input.value;
    const trimmed = raw.trim();
    if (!trimmed) return all;
    if (mode === 'replace') {
      if (hideWhenTyping) return [];
      const q = trimmed.toLowerCase();
      return all.filter(it => it.token.toLowerCase().includes(q) || it.desc.toLowerCase().includes(q));
    }
    // Append mode: only show tray while starting a word or typing a known qualifier.
    if (/\s$/.test(raw)) return all;
    const last = splitWords(raw).pop().toLowerCase();
    const matches = all.filter(it => it.token.toLowerCase().includes(last) || it.desc.toLowerCase().includes(last));
    if (matches.length) return matches;
    return /[:@#]/.test(last) ? all : [];
  }

  function renderChips() {
    const items = filterItems();
    if (!items.length) {
      tray.innerHTML = '';
      return 0;
    }
    const active = new Set(splitWords(input.value).map(w => w.toLowerCase()));
    tray.innerHTML =
      `<div class="dh-sug-head">${escHtml(title)}</div>` +
      `<div class="dh-sug-list">${items
        .map(it => {
          const on = mode === 'append' && !isPrefixToken(it.token) && active.has(it.token.toLowerCase());
          return `<button type="button" class="dh-sug-chip${on ? ' on' : ''}" data-token="${escHtml(it.token)}"><code>${escHtml(it.token)}</code>${it.desc ? `<span>${escHtml(it.desc)}</span>` : ''}</button>`;
        })
        .join('')}</div>`;
    return items.length;
  }

  function open() {
    const count = renderChips();
    const shouldOpen = count > 0;
    wrap.classList.toggle('sug-open', shouldOpen);
    input.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  }

  function close() {
    wrap.classList.remove('sug-open');
    input.setAttribute('aria-expanded', 'false');
  }

  function applyToken(token) {
    if (mode === 'replace') {
      input.value = token;
      syncVal();
      close();
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      return;
    }

    const words = splitWords(input.value);
    const lowTok = token.toLowerCase();
    const prefixTok = isPrefixToken(token);
    const existingIdx = !prefixTok ? words.findIndex(w => w.toLowerCase() === lowTok) : -1;

    if (existingIdx >= 0) {
      words.splice(existingIdx, 1);
      input.value = words.length ? words.join(' ') + ' ' : '';
    } else {
      const hasTrail = /\s$/.test(input.value);
      const last = !hasTrail && words.length ? words[words.length - 1].toLowerCase() : '';
      if (last && lowTok.startsWith(last) && last !== lowTok) {
        words[words.length - 1] = token;
      } else {
        words.push(token);
      }
      input.value = prefixTok ? words.join(' ') : words.join(' ') + ' ';
    }
    syncVal();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    open();
  }

  const onFocus = () => open();
  const onFocusOut = e => {
    if (!wrap.contains(e.relatedTarget)) close();
  };
  const onInput = () => {
    syncVal();
    if (document.activeElement === input || wrap.classList.contains('sug-open')) open();
  };
  const onKeyDown = e => {
    if (e.key === 'Escape' && wrap.classList.contains('sug-open')) {
      close();
      if (!input.value) e.stopPropagation();
    }
  };
  const onTrayMouseDown = e => {
    const chip = e.target.closest('[data-token]');
    if (!chip) return;
    e.preventDefault();
    applyToken(chip.dataset.token);
  };

  input.setAttribute('aria-expanded', 'false');
  input.addEventListener('focus', onFocus);
  input.addEventListener('click', onFocus);
  wrap.addEventListener('focusout', onFocusOut);
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKeyDown);
  tray.addEventListener('mousedown', onTrayMouseDown);

  return {
    open,
    close,
    syncVal,
    refresh: () => renderChips(),
    destroy() {
      input.removeEventListener('focus', onFocus);
      input.removeEventListener('click', onFocus);
      wrap.removeEventListener('focusout', onFocusOut);
      input.removeEventListener('input', onInput);
      input.removeEventListener('keydown', onKeyDown);
      tray.removeEventListener('mousedown', onTrayMouseDown);
    },
  };
}
