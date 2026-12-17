/* =============================================================================
   ENHANCED SELECT DROPDOWNS: progressive enhancement for `<select class="input">`
   and `<select class="ghost-in">` across DevHub tools, modals, and custom tools.
   Keeps the native `<select>` in the DOM (id, value, options, events intact)
   while rendering an animated, theme- and Style-Pack-aware `.menu` listbox.
   ============================================================================= */

import './select.css';

const SELECT_SEL =
  'select.input:not([multiple]):not([data-native-select]),select.ghost-in:not([multiple]):not([data-native-select])';
const LAYOUT_PROPS = ['width', 'minWidth', 'maxWidth', 'flex', 'margin', 'alignSelf', 'gridColumn'];
const TRIG_CLS = new Set(['input', 'ghost-in', 'sm', 'mono', 'num']);
const CHEV_SVG =
  '<svg class="dh-select-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHK_SVG =
  '<svg class="dh-select-chk" width="13" height="13" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.8 7.4 5.7 10.3 11.4 4.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const enhanced = new WeakMap();
let rootObserver = null;
let globalBound = false;
let activeCtrl = null;
let idSeq = 0;

const isSkip = s =>
  !s ||
  s.tagName !== 'SELECT' ||
  s.multiple ||
  s.hasAttribute('data-native-select') ||
  Number(s.getAttribute('size') || 0) > 1;
const isInstant = () =>
  document.documentElement.dataset.graphics === 'low' ||
  (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

function getPopoverRoot() {
  let r = document.getElementById('dh-popovers');
  if (!r) {
    r = document.createElement('div');
    r.id = 'dh-popovers';
    document.body.appendChild(r);
  }
  return r;
}

function syncClasses(sel, wrap, trig) {
  const wc = ['dh-select'];
  const tc = ['dh-select-trigger'];
  for (const c of sel.classList) {
    if (c !== 'dh-select-native') (TRIG_CLS.has(c) ? tc : wc).push(c);
  }
  if (wrap.classList.contains('is-open')) {
    wc.push('is-open');
    tc.push('is-open');
  }
  if (wrap.classList.contains('has-val')) wc.push('has-val');
  wrap.className = wc.join(' ');
  trig.className = tc.join(' ');
  for (const p of LAYOUT_PROPS) wrap.style[p] = sel.style[p] || '';
  wrap.hidden = sel.hidden;
  trig.disabled = sel.disabled;
  for (const a of ['aria-label', 'title']) {
    const v = sel.getAttribute(a);
    if (v) trig.setAttribute(a, v);
    else trig.removeAttribute(a);
  }
}

function hookValueProps(sel, onSync) {
  for (const prop of ['value', 'selectedIndex']) {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop);
    if (d?.get && d?.set) {
      Object.defineProperty(sel, prop, {
        configurable: true,
        get() {
          return d.get.call(this);
        },
        set(v) {
          d.set.call(this, v);
          onSync();
        },
      });
    }
  }
}

export function closeOpenSelect(opts) {
  if (activeCtrl) activeCtrl.close(opts);
}

export function enhanceSelect(sel) {
  if (isSkip(sel) || !sel.parentNode) return null;
  if (enhanced.has(sel)) return enhanced.get(sel);

  const listId = `dh-sel-${++idSeq}`;
  const wrap = document.createElement('span');
  wrap.className = 'dh-select';
  const trig = document.createElement('button');
  trig.type = 'button';
  trig.className = 'dh-select-trigger';
  trig.setAttribute('role', 'combobox');
  trig.setAttribute('aria-haspopup', 'listbox');
  trig.setAttribute('aria-expanded', 'false');
  trig.setAttribute('aria-controls', listId);
  trig.innerHTML = `<span class="dh-select-lbl"></span>${CHEV_SVG}`;
  const lbl = trig.firstChild;

  sel.parentNode.insertBefore(wrap, sel);
  wrap.append(sel, trig);
  sel.classList.add('dh-select-native');
  sel.tabIndex = -1;
  sel.setAttribute('aria-hidden', 'true');

  let menu = null;
  let closeTimer = null;
  let activeIdx = -1;
  let typeBuf = '';
  let typeTimer = null;

  const enabledBtns = () => (menu ? [...menu.querySelectorAll('.dh-select-opt:not([disabled])')] : []);

  function syncLabel() {
    const opt = sel.options[sel.selectedIndex] || sel.options[0];
    lbl.textContent = opt ? opt.textContent : '';
    wrap.classList.toggle('has-val', Boolean(sel.options.length && sel.options[0].value === '' && sel.value));
  }

  function setActive(idx) {
    const btns = enabledBtns();
    if (!btns.length) return;
    activeIdx = Math.max(0, Math.min(btns.length - 1, idx));
    btns.forEach((b, i) => {
      const on = i === activeIdx;
      b.classList.toggle('is-active', on);
      if (on) {
        trig.setAttribute('aria-activedescendant', b.id);
        b.scrollIntoView?.({ block: 'nearest' });
      }
    });
  }

  function rebuild() {
    if (!menu) return;
    menu.innerHTML = '';
    let optIdx = 0;
    let selBtnIdx = 0;
    let enCount = 0;

    const addOpt = o => {
      const idx = optIdx++;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dh-select-opt';
      b.id = `${listId}-o${idx}`;
      b.setAttribute('role', 'option');
      b.dataset.idx = String(idx);
      const isSel = o.selected || idx === sel.selectedIndex;
      if (isSel) b.classList.add('is-selected');
      b.setAttribute('aria-selected', isSel ? 'true' : 'false');
      if (o.disabled) {
        b.disabled = true;
        b.setAttribute('aria-disabled', 'true');
      } else {
        if (isSel) selBtnIdx = enCount;
        enCount++;
      }
      const sp = document.createElement('span');
      sp.className = 'dh-select-opt-lbl';
      sp.textContent = o.textContent;
      b.appendChild(sp);
      b.insertAdjacentHTML('beforeend', CHK_SVG);
      menu.appendChild(b);
    };

    for (const ch of sel.children) {
      if (ch.tagName === 'OPTGROUP') {
        const g = document.createElement('div');
        g.className = 'dh-select-grp';
        g.setAttribute('role', 'presentation');
        g.textContent = ch.label || '';
        menu.appendChild(g);
        for (const o of ch.children) if (o.tagName === 'OPTION') addOpt(o);
      } else if (ch.tagName === 'OPTION') addOpt(ch);
    }
    setActive(selBtnIdx);
  }

  function syncAll() {
    syncClasses(sel, wrap, trig);
    syncLabel();
    if (menu) rebuild();
  }

  function positionMenu() {
    if (!menu || !trig.isConnected) return;
    const r = trig.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const minW = Math.min(Math.max(r.width, 150), vw - 16);
    menu.style.minWidth = `${Math.round(minW)}px`;
    menu.style.maxWidth = `${Math.round(Math.min(360, vw - 16))}px`;
    const mr = menu.getBoundingClientRect();
    const mw = mr.width || minW;
    const mh = Math.min(mr.height || 220, 290);
    const below = vh - r.bottom - 14;
    const above = r.top - 14;
    const up = below < mh && above > below;
    menu.style.maxHeight = `${Math.round(Math.max(120, Math.min(290, up ? above : below)))}px`;
    let left = r.left;
    if (left + mw > vw - 8) left = Math.max(8, r.right - mw);
    menu.dataset.side = up ? 'top' : 'bottom';
    menu.style.left = `${Math.round(Math.max(8, left))}px`;
    menu.style.top = up ? 'auto' : `${Math.round(r.bottom + 6)}px`;
    menu.style.bottom = up ? `${Math.round(vh - r.top + 6)}px` : 'auto';
  }

  function pick(idx) {
    const o = sel.options[idx];
    if (!o || o.disabled) return;
    const changed = sel.selectedIndex !== idx;
    sel.selectedIndex = idx;
    syncLabel();
    close({ focusTrigger: true });
    if (changed) {
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function open() {
    if (sel.disabled || !sel.options.length) return;
    if (activeCtrl && activeCtrl !== ctrl) activeCtrl.close();
    clearTimeout(closeTimer);
    if (menu) menu.remove();

    menu = document.createElement('div');
    menu.className = 'menu dh-select-menu';
    menu.id = listId;
    menu.setAttribute('role', 'listbox');
    menu.tabIndex = -1;
    const al = sel.getAttribute('aria-label') || sel.getAttribute('title');
    if (al) menu.setAttribute('aria-label', al);

    rebuild();
    (sel.closest('.overlay') || getPopoverRoot()).appendChild(menu);
    positionMenu();

    activeCtrl = ctrl;
    wrap.classList.add('is-open');
    trig.classList.add('is-open');
    trig.setAttribute('aria-expanded', 'true');

    menu.addEventListener('mousedown', e => e.preventDefault());
    menu.addEventListener('click', e => {
      const b = e.target.closest('.dh-select-opt');
      if (b && !b.disabled) pick(Number(b.dataset.idx));
    });
    menu.addEventListener('mousemove', e => {
      const b = e.target.closest('.dh-select-opt');
      if (!b || b.disabled) return;
      const i = enabledBtns().indexOf(b);
      if (i >= 0 && i !== activeIdx) setActive(i);
    });

    if (isInstant() || typeof requestAnimationFrame !== 'function') menu.classList.add('is-open');
    else requestAnimationFrame(() => menu && activeCtrl === ctrl && menu.classList.add('is-open'));
  }

  function close({ focusTrigger = false, immediate = false } = {}) {
    if (activeCtrl === ctrl) activeCtrl = null;
    wrap.classList.remove('is-open');
    trig.classList.remove('is-open');
    trig.setAttribute('aria-expanded', 'false');
    trig.removeAttribute('aria-activedescendant');
    const m = menu;
    menu = null;
    if (m) {
      m.classList.remove('is-open');
      if (immediate || isInstant()) m.remove();
      else closeTimer = setTimeout(() => m.remove(), 170);
    }
    if (focusTrigger && trig.isConnected) {
      try {
        trig.focus({ preventScroll: true });
      } catch (e) {}
    }
  }

  trig.addEventListener('click', e => {
    e.preventDefault();
    if (menu) close({ focusTrigger: true });
    else open();
  });

  trig.addEventListener('keydown', e => {
    if (sel.disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!menu) return open();
      const btns = enabledBtns();
      if (btns.length) setActive((activeIdx + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length);
    } else if ((e.key === 'Home' || e.key === 'End') && menu) {
      e.preventDefault();
      setActive(e.key === 'Home' ? 0 : enabledBtns().length - 1);
    } else if ((e.key === 'Enter' || e.key === ' ') && menu) {
      e.preventDefault();
      const cur = enabledBtns()[activeIdx];
      if (cur) pick(Number(cur.dataset.idx));
    } else if (e.key === 'Escape' && menu) {
      e.preventDefault();
      e.stopPropagation();
      close({ focusTrigger: true });
    } else if (e.key === 'Tab' && menu) {
      close();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!menu) open();
      typeBuf += e.key.toLowerCase();
      clearTimeout(typeTimer);
      typeTimer = setTimeout(() => {
        typeBuf = '';
      }, 550);
      const hit = enabledBtns().findIndex(b => b.textContent.trim().toLowerCase().startsWith(typeBuf));
      if (hit >= 0) setActive(hit);
    }
  });

  sel.addEventListener('change', syncLabel);
  sel.focus = opts => trig.focus(opts);
  hookValueProps(sel, syncLabel);
  syncAll();

  const mo = new MutationObserver(syncAll);
  mo.observe(sel, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'hidden', 'class', 'style', 'aria-label', 'title'],
  });

  const ctrl = {
    sel,
    wrap,
    trigger: trig,
    open,
    close,
    sync: syncAll,
    reposition: positionMenu,
    isOpen: () => Boolean(menu),
    contains: t => Boolean(wrap.contains(t) || menu?.contains(t)),
    destroy() {
      close({ immediate: true });
      mo.disconnect();
      enhanced.delete(sel);
    },
  };
  enhanced.set(sel, ctrl);
  return ctrl;
}

export function enhanceSelectsIn(root) {
  if (!root || root.nodeType !== 1) return;
  // Most added nodes hold no <select> (tool renders, editor lines, list rows, toasts). The tag lookup
  // is far cheaper than matching SELECT_SEL's :not() chain against every descendant.
  if (root.tagName !== 'SELECT' && !root.getElementsByTagName('select').length) return;
  if (root.matches?.(SELECT_SEL)) enhanceSelect(root);
  for (const s of root.querySelectorAll(SELECT_SEL)) enhanceSelect(s);
}

const onPointerDown = e => activeCtrl && !activeCtrl.contains(e.target) && activeCtrl.close();
const onKeyDown = e => {
  if (e.key === 'Escape' && activeCtrl) {
    e.preventDefault();
    e.stopPropagation();
    activeCtrl.close({ focusTrigger: true });
  }
};
const onReposition = e => {
  if (!activeCtrl || (e.type === 'scroll' && e.target && activeCtrl.contains(e.target))) return;
  if (!activeCtrl.trigger.isConnected) activeCtrl.close({ immediate: true });
  else activeCtrl.reposition();
};

export function initSelects() {
  if (typeof document === 'undefined' || !document.body) return;
  enhanceSelectsIn(document.body);
  if (!globalBound) {
    globalBound = true;
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onReposition, { passive: true });
    window.addEventListener('scroll', onReposition, { passive: true, capture: true });
  }
  if (!rootObserver && typeof MutationObserver !== 'undefined') {
    rootObserver = new MutationObserver(recs => {
      for (const r of recs) {
        // Our own wrapping (wrap.append(sel, trigger)) re-adds the select: skip it.
        if (r.target.classList?.contains('dh-select')) continue;
        for (const n of r.addedNodes) if (n.nodeType === 1) enhanceSelectsIn(n);
      }
      if (activeCtrl && !activeCtrl.sel.isConnected) activeCtrl.close({ immediate: true });
    });
    rootObserver.observe(document.body, { childList: true, subtree: true });
  }
}

export function destroySelects() {
  closeOpenSelect({ immediate: true });
  rootObserver?.disconnect();
  rootObserver = null;
  if (globalBound) {
    globalBound = false;
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition, { capture: true });
  }
  document.getElementById('dh-popovers')?.remove();
}
