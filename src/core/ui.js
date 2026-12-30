/* Toasts, clipboard, file download/upload and modals. */
import { $ } from './util.js';

/* ---- toast ---- */
// toast(msg, type?, { action: { label, run } }?): an action (e.g. Undo) adds a button and keeps the toast up longer.
export function toast(msg, type, opts) {
  const t = document.createElement('div'),
    action = opts && opts.action;
  t.className = 'toast' + (type === 'error' ? ' error' : '');
  t.setAttribute('role', 'status');
  const text = document.createElement('span');
  text.textContent = msg;
  t.appendChild(text);
  const close = () => t.remove();
  const hide = () => {
    if (!t.isConnected) return;
    t.style.transition = 'opacity .25s';
    t.style.opacity = '0';
    setTimeout(close, 260);
  };
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-btn';
    b.textContent = action.label;
    b.addEventListener('click', () => {
      close();
      action.run();
    });
    t.appendChild(b);
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'toast-x';
    x.setAttribute('aria-label', 'Dismiss notification');
    x.textContent = '×';
    x.addEventListener('click', close);
    t.appendChild(x);
  }
  $('#toasts').appendChild(t);
  const baseMs = action ? 8000 : type === 'error' ? 3800 : 1800;
  const sticky = !!(opts && opts.sticky);
  let timer = sticky ? 0 : setTimeout(hide, baseMs);
  if (action && !sticky) {
    const pause = () => clearTimeout(timer);
    const resume = () => {
      clearTimeout(timer);
      timer = setTimeout(hide, 3500);
    };
    t.addEventListener('mouseenter', pause);
    t.addEventListener('focusin', pause);
    t.addEventListener('mouseleave', resume);
    t.addEventListener('focusout', resume);
  }
  return { el: t, close };
}

/* ---- clipboard ---- */
export async function copy(text, label) {
  if (text == null || text === '') {
    toast('Nothing to copy', 'error');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (_) {}
    ta.remove();
  }
  toast(label || 'Copied to clipboard');
}
// Any element with data-copy="#selector" copies that element's value/text.
// data-copy-text="literal" copies the literal.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-copy],[data-copy-text]');
  if (!b) return;
  if (b.hasAttribute('data-copy-text')) return copy(b.getAttribute('data-copy-text'));
  const src = document.querySelector(b.getAttribute('data-copy'));
  if (!src) return;
  copy('value' in src && src.tagName !== 'BUTTON' ? src.value : src.textContent);
});

/* ---- file download ---- */
export function download(filename, text, type) {
  const blob = new Blob([text], { type: type || 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function pickFile(accept) {
  return new Promise(res => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept || '';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return res(null);
      const r = new FileReader();
      r.onload = () => res({ name: f.name, text: String(r.result) });
      r.onerror = () => res(null);
      r.readAsText(f);
    };
    inp.click();
  });
}

/* ---- modal ---- */
export const modalStack = [];
const FOCUSABLE_SEL =
  'button:not([disabled]),[href],input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

export function visibleFocusables(root) {
  return [...root.querySelectorAll(FOCUSABLE_SEL)].filter(el => {
    if (el.closest('[hidden]')) return false;
    const det = el.closest('details:not([open])');
    if (det && el.tagName !== 'SUMMARY') return false;
    if (typeof getComputedStyle === 'function') {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    return true;
  });
}

export function modal(opts) {
  opts = opts || {};
  const cls = String(opts.cls || '');
  const ov = document.createElement('div');
  ov.className = cls.includes('dh-safe-overlay') ? 'overlay dh-safe-overlay' : 'overlay';
  ov.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true"${opts.label ? ` aria-label="${String(opts.label).replace(/"/g, '&quot;')}"` : ''} tabindex="-1"></div>`;
  const opener = document.activeElement;
  const appEl = $('#app');
  const prevTop = modalStack[modalStack.length - 1];
  const prevOv = prevTop?.box?.closest?.('.overlay') || null;
  if (!modalStack.length && appEl) appEl.inert = true;
  if (prevOv) prevOv.inert = true;
  if (modalStack.length) ov.style.zIndex = String(50 + modalStack.length);
  document.body.appendChild(ov);
  const box = ov.firstChild;
  let closed = false;
  const api = {
    box,
    close() {
      if (closed) return;
      closed = true;
      ov.remove();
      if (prevOv && prevOv.isConnected) prevOv.inert = false;
      const i = modalStack.indexOf(api);
      if (i >= 0) modalStack.splice(i, 1);
      if (!modalStack.length) {
        const app = $('#app');
        if (app) app.inert = false;
      }
      if (opts.onClose) opts.onClose();
      // Give focus back after the closed dialog has painted: focusing right away forces a full
      // style and layout pass in the middle of the close, which shows up as a hitch.
      requestAnimationFrame(() =>
        setTimeout(() => {
          const top = modalStack[modalStack.length - 1];
          if (opener && opener !== document.body && document.contains(opener) && (!top || top.box.contains(opener))) {
            try {
              opener.focus({ preventScroll: true });
            } catch (e) {}
          } else if (top && !top.box.contains(document.activeElement)) {
            top.box.focus({ preventScroll: true });
          }
        }, 0),
      );
    },
  };
  modalStack.push(api);
  ov.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || modalStack[modalStack.length - 1] !== api) return;
    const list = visibleFocusables(box);
    if (!list.length) {
      e.preventDefault();
      box.focus();
      return;
    }
    const first = list[0];
    const last = list[list.length - 1];
    const active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || active === box || !box.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || !box.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  });
  ov.addEventListener('mousedown', e => {
    if (e.target === ov) api.close();
  });
  box.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) api.close();
  });
  // Move focus into the dialog once its content is filled in, unless the caller already focused something there.
  setTimeout(() => {
    if (!closed && !box.contains(document.activeElement)) {
      const f = box.querySelector(
        'input:not([type=hidden]),textarea,select,button:not([data-close]),[href],[tabindex]:not([tabindex="-1"])',
      );
      (f || box).focus();
    }
  }, 0);
  return api;
}

/* ---- confirm ---- */
// confirmDialog({ title, message, confirmLabel?, onConfirm? }): a small Cancel / confirm dialog.
// Without onConfirm it is a notice with a single OK button (used to explain why an action is blocked).
/** A one-field dialog, in place of window.prompt. */
export function promptDialog({ title, message = '', value = '', confirmLabel = 'Save', onConfirm } = {}) {
  const m = modal({ cls: 'data-dlg dh-confirm', label: title });
  m.box.innerHTML =
    '<form class="dlg"><div class="dlg-head"><b></b></div><p class="muted" style="margin:0"></p><input class="input" maxlength="200" style="width:100%"><div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" data-confirm-ok></button></div></form>';
  $('b', m.box).textContent = title;
  $('p', m.box).textContent = message;
  $('[data-confirm-ok]', m.box).textContent = confirmLabel;
  const inp = $('input', m.box);
  inp.value = value;
  inp.setAttribute('aria-label', title);
  $('form', m.box).onsubmit = e => {
    e.preventDefault();
    m.close();
    onConfirm(inp.value);
  };
  setTimeout(() => inp.select(), 0);
  return m;
}

export function confirmDialog({ title, message, confirmLabel = 'Delete', onConfirm, onCancel } = {}) {
  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let confirmed = false;
  const m = modal({
    cls: 'data-dlg dh-confirm',
    label: title || 'Confirm',
    onClose: () => !confirmed && onCancel?.(),
  });
  m.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>${esc(title)}</b></div><p class="muted" style="margin:0">${esc(message)}</p><div class="dlg-actions"><div class="spacer"></div>${
    onConfirm
      ? `<button type="button" class="btn sm" data-close data-confirm-cancel>Cancel</button><button type="button" class="btn sm danger" data-confirm-ok>${esc(confirmLabel)}</button>`
      : `<button type="button" class="btn sm primary" data-close data-confirm-cancel>OK</button>`
  }</div></div>`;
  const ok = $('[data-confirm-ok]', m.box);
  if (ok)
    ok.onclick = () => {
      confirmed = true;
      m.close();
      onConfirm();
    };
  setTimeout(() => $('[data-confirm-cancel]', m.box)?.focus(), 0);
  return m;
}

/** confirmDialog as a promise: true when confirmed, false when closed any other way. */
export const askConfirm = options =>
  new Promise(res => confirmDialog({ ...options, onConfirm: () => res(true), onCancel: () => res(false) }));
