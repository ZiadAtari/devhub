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
    b.className = 'toast-btn';
    b.textContent = action.label;
    b.addEventListener('click', () => {
      close();
      action.run();
    });
    t.appendChild(b);
  }
  $('#toasts').appendChild(t);
  setTimeout(hide, action ? 8000 : type === 'error' ? 3800 : 1800);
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
export function modal(opts) {
  opts = opts || {};
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = `<div class="modal ${opts.cls || ''}" role="dialog" aria-modal="true"${opts.label ? ` aria-label="${String(opts.label).replace(/"/g, '&quot;')}"` : ''} tabindex="-1"></div>`;
  const opener = document.activeElement;
  document.body.appendChild(ov);
  const box = ov.firstChild;
  let closed = false;
  const api = {
    box,
    close() {
      if (closed) return;
      closed = true;
      ov.remove();
      const i = modalStack.indexOf(api);
      if (i >= 0) modalStack.splice(i, 1);
      if (opts.onClose) opts.onClose();
      if (opener && opener !== document.body && document.contains(opener) && !document.querySelector('.overlay')) {
        try {
          opener.focus();
        } catch (e) {}
      }
    },
  };
  modalStack.push(api);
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
