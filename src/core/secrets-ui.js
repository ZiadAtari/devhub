/* =============================================================================
   SECRETS PAGE (Customize > Secrets) and the unlock prompt.
   Importing this module registers the page once; modules that use the vault
   (custom tools, Gist / Custom URL sync, Hash & HMAC, JWT) import it.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc, relTime } from './util.js';
import { icon } from './icons.js';
import { toast, modal, copy, confirmDialog } from './ui.js';
import { vault } from './vault.js';
import { SECRET_KINDS } from './permission-secrets.js';
import './secrets.css';

export const KIND_LABELS = {
  'api-key': 'API key',
  bearer: 'Bearer token',
  basic: 'Username:password',
  header: 'Header value',
  'webhook-url': 'Webhook URL',
  totp: '2FA seed (TOTP)',
  'signing-key': 'Signing key',
  env: '.env lines',
};
const MULTILINE = new Set(['signing-key', 'env']);
const CLIPBOARD_CLEAR_MS = 30000;

let prefill = null; // { id, label, kind, hosts } from a tool's "Set up" button
let editing = null; // id being edited, '' for a new secret, null when the form is closed

const slug = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '')
    .slice(0, 40);

/** Asks for the passphrase. Resolves true once the vault is unlocked, false if the user cancels. */
export function promptUnlock() {
  return new Promise(resolve => {
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Unlock secrets', onClose: () => finish(false) });
    m.box.innerHTML = `<form class="dlg sec-unlock">
      <div class="dlg-head"><b>Unlock secrets</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
      <p class="muted" style="margin:0 0 10px">A tool or sync needs a saved secret. Enter your secrets passphrase.</p>
      <input class="input" type="password" id="sec-pass" autocomplete="current-password" aria-label="Passphrase" style="width:100%">
      <div class="sec-err" id="sec-err" role="alert"></div>
      <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary">Unlock</button></div>
    </form>`;
    m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
    $('form', m.box).addEventListener('submit', async e => {
      e.preventDefault();
      const ok = await vault.unlock($('#sec-pass', m.box).value);
      if (!ok) {
        $('#sec-err', m.box).textContent = 'Wrong passphrase';
        return;
      }
      finish(true);
      m.close();
    });
    setTimeout(() => $('#sec-pass', m.box)?.focus(), 0);
  });
}

function passphraseDialog(onDone) {
  const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Protect secrets with a passphrase' });
  m.box.innerHTML = `<form class="dlg">
    <div class="dlg-head"><b>Protect secrets with a passphrase</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">Secrets stay encrypted until you type this passphrase, and lock again after you stop using them. If you forget it, the saved secrets can't be recovered.</p>
    <div class="kv sec-kv">
      <label class="k" for="sp-1">Passphrase</label><input class="input" type="password" id="sp-1" autocomplete="new-password" minlength="8">
      <label class="k" for="sp-2">Repeat</label><input class="input" type="password" id="sp-2" autocomplete="new-password">
      <label class="k" for="sp-idle">Lock after</label><select class="input" id="sp-idle"><option value="5">5 minutes idle</option><option value="15" selected>15 minutes idle</option><option value="60">1 hour idle</option><option value="480">8 hours idle</option></select>
    </div>
    <div class="sec-err" id="sp-err" role="alert"></div>
    <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary">Set passphrase</button></div>
  </form>`;
  m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
  $('form', m.box).addEventListener('submit', async e => {
    e.preventDefault();
    const a = $('#sp-1', m.box).value;
    const err = $('#sp-err', m.box);
    if (a !== $('#sp-2', m.box).value) return (err.textContent = 'The two passphrases differ');
    try {
      await vault.enablePassphrase(a, { idleMinutes: +$('#sp-idle', m.box).value });
      m.close();
      toast('Secrets now need your passphrase');
      onDone?.();
    } catch (ex) {
      err.textContent = ex.message;
    }
  });
  setTimeout(() => $('#sp-1', m.box)?.focus(), 0);
}

function formHtml(meta) {
  const p = meta || prefill || {};
  const kind = p.kind || 'api-key';
  const valueField = MULTILINE.has(kind)
    ? `<textarea class="input mono" id="sf-value" rows="5" spellcheck="false" autocomplete="off" placeholder="${meta ? 'Leave empty to keep the saved value' : ''}"></textarea>`
    : `<input class="input mono" type="password" id="sf-value" autocomplete="off" spellcheck="false" placeholder="${meta ? 'Leave empty to keep the saved value' : ''}">`;
  const hint =
    !meta && p.idPrefix
      ? `<p class="faint sec-hint">The tool reads every secret whose name starts with <code>${esc(p.idPrefix)}</code>, so you can save several.</p>`
      : '';
  return `<form class="panel sec-form" id="sec-form">${hint}
    <div class="kv sec-kv">
      <label class="k" for="sf-label">Label</label><input class="input" id="sf-label" maxlength="60" value="${esc(p.label || '')}" placeholder="GitHub (work)">
      <label class="k" for="sf-id">Name</label><input class="input mono" id="sf-id" maxlength="40" value="${esc(p.id || '')}" ${meta ? 'readonly' : ''} placeholder="anthropic-key">
      <label class="k" for="sf-kind">Kind</label><select class="input" id="sf-kind">${SECRET_KINDS.map(k => `<option value="${k}"${k === kind ? ' selected' : ''}>${esc(KIND_LABELS[k] || k)}</option>`).join('')}</select>
      <label class="k" for="sf-value">Value</label>${valueField}
      <label class="k" for="sf-hosts">Sent only to</label><input class="input mono" id="sf-hosts" value="${esc((p.hosts || []).join(', '))}" placeholder="Optional: https://api.example.com">
      <label class="k" for="sf-notes">Notes</label><input class="input" id="sf-notes" maxlength="500" value="${esc(p.notes || '')}">
    </div>
    <div class="sec-err" id="sf-err" role="alert"></div>
    <div class="row sec-form-actions"><div class="spacer"></div><button type="button" class="btn sm" id="sf-cancel">Cancel</button><button type="submit" class="btn sm primary">${meta ? 'Save changes' : 'Save secret'}</button></div>
  </form>`;
}

function cardHtml(m, revealed) {
  const shown = revealed.get(m.id);
  return `<div class="panel sec-card" data-sec="${esc(m.id)}">
    <div class="row sec-card-head">
      <b class="sec-title">${esc(m.label)}</b><span class="chip">${esc(KIND_LABELS[m.kind] || m.kind)}</span>
      <div class="spacer"></div><div class="sec-actions">
      <button type="button" class="btn sm ghost" data-sec-reveal>${icon('eye', 13)} ${shown != null ? 'Hide' : 'Reveal'}</button>
      <button type="button" class="btn sm ghost" data-sec-copy>${icon('copy', 13)} Copy</button>
      <button type="button" class="btn sm ghost" data-sec-edit>Edit</button>
      <button type="button" class="btn sm ghost icon" data-sec-del title="Delete ${esc(m.label)}" aria-label="Delete ${esc(m.label)}">${icon('trash', 13)}</button>
    </div></div>
    <div class="sec-meta">
      <span class="mono">${esc(m.id)}</span>
      <span class="mono sec-mask">${shown != null ? esc(shown) : '••••••••' + esc(m.last4 || '')}</span>
      ${m.hosts.length ? `<span>Sent only to ${esc(m.hosts.join(', '))}</span>` : ''}
      <span class="faint">${m.lastUsed ? 'Used ' + esc(relTime(m.lastUsed)) : 'Not used yet'}</span>
    </div>
    ${m.notes ? `<div class="faint sec-notes">${esc(m.notes)}</div>` : ''}
  </div>`;
}

export function renderSecretsSection(body, { rerender }) {
  const revealed = renderSecretsSection._revealed || (renderSecretsSection._revealed = new Map());
  body.innerHTML = '<div class="muted">Loading…</div>';
  Promise.all([vault.load(), vault.list()]).then(([st, items]) => {
    if (prefill && editing === null) editing = '';
    const editingMeta = editing ? items.find(x => x.id === editing) : null;
    const modeLine =
      st.mode === 'passphrase'
        ? `${icon(st.locked ? 'lock' : 'shield', 15)} <span>Protected by a passphrase · ${st.locked ? 'locked' : 'unlocked'}</span>`
        : `${icon('shield', 15)} <span>Encrypted on this device</span>`;
    body.innerHTML = `<section class="settings-sec">
      <div class="settings-sec-head"><h3>Secrets</h3><button type="button" class="btn sm primary" id="sec-add"${editing !== null ? ' hidden' : ''}>${icon('plus', 13)} Add secret</button></div>
      <p class="muted sec-intro">API keys, tokens and 2FA seeds that tools can use without seeing them. They stay in this browser, encrypted, and never sync or go into backups.</p>
      ${editing !== null ? formHtml(editingMeta) : ''}
      ${items.length ? items.map(m => cardHtml(m, revealed)).join('') : editing === null ? `<div class="panel sec-empty">${icon('key', 16)} <span>No secrets yet. A tool that needs one will ask you here.</span></div>` : ''}
    </section>
    <section class="settings-sec">
      <div class="row sec-mode">${modeLine}<div class="spacer"></div>${
        st.mode === 'passphrase'
          ? `${st.locked ? '<button type="button" class="btn sm" id="sec-unlock">Unlock</button>' : '<button type="button" class="btn sm" id="sec-lock">Lock now</button>'}<button type="button" class="btn sm ghost" id="sec-pp-off">Remove passphrase</button>`
          : '<button type="button" class="btn sm ghost" id="sec-pp-on">Add a passphrase…</button>'
      }</div>
    </section>`;
    const form = $('#sec-form', body);
    if (form) {
      const lab = $('#sf-label', form);
      const idIn = $('#sf-id', form);
      // A new secret's name follows its label; a tool's family ("totp-*") keeps its prefix in front.
      const prefix = (!editingMeta && prefill?.idPrefix) || '';
      const fixedName = !editingMeta && prefill?.id && !prefix;
      if (!editingMeta && !fixedName)
        lab.addEventListener('input', () => {
          if (!idIn.dataset.touched) idIn.value = (prefix + slug(lab.value)).slice(0, 40);
        });
      idIn.addEventListener('input', () => (idIn.dataset.touched = '1'));
      $('#sf-kind', form).addEventListener('change', e => {
        const multi = MULTILINE.has(e.target.value);
        const cur = $('#sf-value', form);
        if (multi === (cur.tagName === 'TEXTAREA')) return;
        const next = document.createElement(multi ? 'textarea' : 'input');
        next.className = 'input mono';
        next.id = 'sf-value';
        next.autocomplete = 'off';
        next.spellcheck = false;
        if (multi) next.rows = 5;
        else next.type = 'password';
        next.value = cur.value;
        cur.replaceWith(next);
      });
      $('#sf-cancel', form).addEventListener('click', () => {
        editing = null;
        prefill = null;
        rerender();
      });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        try {
          const saved = await vault.save({
            id: idIn.value,
            label: lab.value,
            kind: $('#sf-kind', form).value,
            value: $('#sf-value', form).value,
            hosts: $('#sf-hosts', form)
              .value.split(/[\s,]+/)
              .filter(Boolean),
            notes: $('#sf-notes', form).value,
          });
          toast(`Saved ${saved.label}`);
          editing = null;
          prefill = null;
          revealed.delete(saved.id);
          rerender();
        } catch (ex) {
          $('#sf-err', form).textContent = ex.message;
        }
      });
      setTimeout(() => (editingMeta ? $('#sf-value', form) : lab).focus(), 0);
    }
  });

  body.onclick = async e => {
    const t = e.target;
    if (t.closest('#sec-add')) {
      editing = '';
      return rerender();
    }
    if (t.closest('#sec-pp-on')) return passphraseDialog(rerender);
    if (t.closest('#sec-lock')) {
      vault.lock();
      revealed.clear();
      return rerender();
    }
    if (t.closest('#sec-unlock')) {
      if (await promptUnlock()) rerender();
      return;
    }
    if (t.closest('#sec-pp-off')) {
      if (vault.isLocked() && !(await promptUnlock())) return;
      confirmDialog({
        title: 'Remove the passphrase?',
        message: 'Secrets stay encrypted on this device, but no longer ask for a passphrase.',
        confirmLabel: 'Remove passphrase',
        onConfirm: async () => {
          await vault.disablePassphrase();
          toast('Passphrase removed');
          rerender();
        },
      });
      return;
    }
    const card = t.closest('[data-sec]');
    const id = card?.dataset.sec;
    if (!id) return;
    try {
      if (t.closest('[data-sec-reveal]')) {
        if (revealed.has(id)) revealed.delete(id);
        else revealed.set(id, await vault.reveal(id));
        return rerender();
      }
      if (t.closest('[data-sec-copy]')) {
        const value = await vault.reveal(id);
        await copy(value, 'Copied. It clears from the clipboard in 30 seconds');
        setTimeout(async () => {
          try {
            if ((await navigator.clipboard.readText()) === value) await navigator.clipboard.writeText('');
          } catch (ex) {}
        }, CLIPBOARD_CLEAR_MS);
        return;
      }
    } catch (ex) {
      return toast(ex.message, 'error');
    }
    if (t.closest('[data-sec-edit]')) {
      editing = id;
      return rerender();
    }
    if (t.closest('[data-sec-del]')) {
      const meta = await vault.get(id);
      confirmDialog({
        title: `Delete ${meta?.label || id}?`,
        message: 'Tools that use it will ask for it again. This cannot be undone.',
        onConfirm: async () => {
          await vault.remove(id);
          revealed.delete(id);
          toast(`Deleted ${meta?.label || id}`);
          rerender();
        },
      });
    }
  };
}

let registered = false;
export function initSecretsSection() {
  if (registered) return;
  registered = true;
  vault.setUnlockPrompt(promptUnlock);
  Hub.registerSettingsSection({
    id: 'secrets',
    label: 'Secrets',
    icon: 'key',
    order: 46,
    render: renderSecretsSection,
  });
  Hub.openSecrets = ({ prefill: p } = {}) => {
    if (p) {
      prefill = {
        id: p.id || p.idPrefix || '',
        idPrefix: p.idPrefix || '',
        label: p.label || '',
        kind: p.kind || 'api-key',
        hosts: p.hosts || [],
      };
      editing = null;
    }
    Hub.openCustomize?.('secrets');
  };
}
