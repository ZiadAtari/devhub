/* =============================================================================
   SECRETS PAGE (Customize > Secrets), unlock prompt, and quick-add dialog.
   Importing this module registers the page once; modules that use the vault
   (custom tools, Gist / Custom URL sync, Hash & HMAC, JWT) import it.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc, relTime } from './util.js';
import { icon } from './icons.js';
import { toast, modal, copy, confirmDialog, download } from './ui.js';
import { vault } from './vault.js';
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
const KIND_GROUPS = [
  { label: 'Network Auth', kinds: ['api-key', 'bearer', 'basic', 'header', 'webhook-url'] },
  { label: 'Signing & Offline', kinds: ['signing-key', 'totp', 'env'] },
];
const KIND_HINTS = {
  'api-key': 'Sent as an API key header (e.g. X-API-Key) to allowed hosts.',
  bearer: 'Sent as Authorization: Bearer <token> to allowed hosts.',
  basic: 'Stored as username:password and sent as Basic Auth.',
  header: 'Raw HTTP header value (e.g. custom auth schemes).',
  'webhook-url': 'Private webhook destination URL (Slack, Discord, CI).',
  totp: 'Base32 secret used offline to generate 2FA codes.',
  'signing-key': 'HMAC secret or PEM/JWK key used offline for signing/verifying.',
  env: 'Multi-line KEY=VALUE settings kept encrypted offline.',
};
const MULTILINE = new Set(['signing-key', 'env']);
export const OFFLINE_KINDS = new Set(['totp', 'signing-key', 'env']);
const CLIPBOARD_CLEAR_MS = 30000;
const REVEAL_AUTO_HIDE_MS = 45000;

let prefill = null; // { id, label, kind, hosts } from a tool's "Set up" button
let editing = null; // id being edited, '' for a new secret, null when the form is closed
const revealTimers = new Map();

const slug = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '')
    .slice(0, 40);

export function kindOptionsHtml(selected, allowedKinds = null) {
  const allow = Array.isArray(allowedKinds) && allowedKinds.length ? new Set(allowedKinds) : null;
  return KIND_GROUPS.map(g => {
    const ks = allow ? g.kinds.filter(k => allow.has(k)) : g.kinds;
    if (!ks.length) return '';
    return `<optgroup label="${esc(g.label)}">${ks
      .map(k => `<option value="${k}"${k === selected ? ' selected' : ''}>${esc(KIND_LABELS[k] || k)}</option>`)
      .join('')}</optgroup>`;
  })
    .filter(Boolean)
    .join('');
}

function clearRevealTimer(id) {
  const t = revealTimers.get(id);
  if (t) clearTimeout(t);
  revealTimers.delete(id);
}

function clearAllRevealed(revealed) {
  if (revealed) revealed.clear();
  for (const t of revealTimers.values()) clearTimeout(t);
  revealTimers.clear();
}

export function wireEyeToggle(btn, getInput) {
  if (!btn) return;
  btn.addEventListener('click', () => {
    const inp = getInput();
    if (!inp || inp.tagName === 'TEXTAREA') return;
    const showing = inp.type === 'text';
    inp.type = showing ? 'password' : 'text';
    btn.setAttribute('aria-label', showing ? 'Show value' : 'Hide value');
    btn.setAttribute('title', showing ? 'Show value' : 'Hide value');
    btn.innerHTML = icon(showing ? 'eye' : 'eye-off', 14);
  });
}

export function passwordWrapHtml(inputHtml, toggleId) {
  return `<div class="sec-pw-wrap">${inputHtml}<button type="button" class="btn ghost sm icon sec-eye" id="${toggleId}" aria-label="Show value" title="Show value">${icon('eye', 14)}</button></div>`;
}

/** Destructive recovery dialog requiring typed confirmation when a passphrase is forgotten. */
export function confirmResetVault(onDone) {
  const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Reset secret vault' });
  m.box.innerHTML = `<form class="dlg sec-reset">
    <div class="dlg-head"><b>Reset secret vault?</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">This permanently deletes <b>every saved secret</b> in this browser and switches the vault back to device encryption. It cannot be undone.</p>
    <label class="k" for="sr-confirm" style="display:block;margin-bottom:6px">Type <span class="mono">RESET</span> to confirm</label>
    <input class="input mono" id="sr-confirm" autocomplete="off" spellcheck="false" style="width:100%" placeholder="RESET">
    <div class="sec-err" id="sr-err" role="alert"></div>
    <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm danger" id="sr-go" disabled>Reset vault</button></div>
  </form>`;
  const inp = $('#sr-confirm', m.box);
  const go = $('#sr-go', m.box);
  m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
  inp.addEventListener('input', () => {
    go.disabled = inp.value.trim() !== 'RESET';
  });
  $('form', m.box).addEventListener('submit', async e => {
    e.preventDefault();
    if (inp.value.trim() !== 'RESET') return;
    go.disabled = true;
    go.textContent = 'Resetting…';
    try {
      await vault.reset();
      clearAllRevealed(renderSecretsSection._revealed);
      m.close();
      toast('Vault reset');
      onDone?.();
    } catch (ex) {
      $('#sr-err', m.box).textContent = ex.message;
      go.disabled = false;
      go.textContent = 'Reset vault';
    }
  });
  setTimeout(() => inp?.focus(), 0);
}

/** Shows a new recovery key. DevHub does not store it, so this is the only time. */
function showRecoveryKey(code, onDone) {
  let saved = false;
  const m = modal({
    cls: 'data-dlg dh-safe-overlay',
    label: 'Save your recovery key',
    onClose: () => {
      if (!saved) toast('Recovery key not confirmed. You can make a new one in Customize > Secrets.', 'error');
      onDone?.();
    },
  });
  m.box.innerHTML = `<div class="dlg sec-recovery">
    <div class="dlg-head"><b>Save your recovery key</b></div>
    <p class="muted" style="margin:0 0 10px">If you forget your passphrase, this key lets you set a new one and keep your secrets. DevHub shows it <b>only now</b>. Keep it in a password manager, or print it. Anyone with this key and access to this browser can open your secrets.</p>
    <div class="panel mono sec-code" id="rk-code">${esc(code)}</div>
    <div class="row sec-code-actions"><button type="button" class="btn sm" id="rk-copy">${icon('copy', 13)} Copy</button><button type="button" class="btn sm" id="rk-save">${icon('download', 13)} Download</button></div>
    <label class="sec-check"><input type="checkbox" id="rk-ok"> I saved the recovery key</label>
    <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm primary" id="rk-done" disabled>Done</button></div>
  </div>`;
  $('#rk-copy', m.box).addEventListener('click', () => copy(code));
  $('#rk-save', m.box).addEventListener('click', () =>
    download('devhub-recovery-key.txt', `DevHub secrets recovery key\n\n${code}\n`, 'text/plain'),
  );
  const done = $('#rk-done', m.box);
  $('#rk-ok', m.box).addEventListener('change', e => (done.disabled = !e.target.checked));
  done.addEventListener('click', () => {
    saved = true;
    m.close();
  });
  setTimeout(() => $('#rk-copy', m.box)?.focus(), 0);
}

/** Creates or replaces the recovery key of an existing passphrase vault. */
function newRecoveryKeyDialog(replacing, onDone) {
  const title = replacing ? 'New recovery key' : 'Create a recovery key';
  const m = modal({ cls: 'data-dlg dh-safe-overlay', label: title });
  m.box.innerHTML = `<form class="dlg">
    <div class="dlg-head"><b>${title}</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">${replacing ? 'The old recovery key stops working. ' : ''}Enter your passphrase to continue.</p>
    ${passwordWrapHtml('<input class="input" type="password" id="nr-pass" autocomplete="current-password" aria-label="Passphrase" style="width:100%">', 'nr-pass-eye')}
    <div class="sec-err" id="nr-err" role="alert"></div>
    <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" id="nr-go">Continue</button></div>
  </form>`;
  m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
  wireEyeToggle($('#nr-pass-eye', m.box), () => $('#nr-pass', m.box));
  const go = $('#nr-go', m.box);
  $('form', m.box).addEventListener('submit', async e => {
    e.preventDefault();
    go.disabled = true;
    try {
      const code = await vault.createRecoveryKey($('#nr-pass', m.box).value);
      m.close();
      showRecoveryKey(code, onDone);
    } catch (ex) {
      $('#nr-err', m.box).textContent = ex.message;
      go.disabled = false;
    }
  });
  setTimeout(() => $('#nr-pass', m.box)?.focus(), 0);
}

/**
 * Forgot passphrase: use the recovery key when the vault has one, else offer a reset.
 * onDone(true) after a recovery (the vault is unlocked), onDone(false) after a reset.
 */
export function forgotPassphrase(onDone) {
  if (!vault.state().recovery) return confirmResetVault(() => onDone?.(false));
  const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Use your recovery key' });
  m.box.innerHTML = `<form class="dlg">
    <div class="dlg-head"><b>Use your recovery key</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">Enter the recovery key and set a new passphrase. Your secrets stay.</p>
    <div class="kv sec-kv">
      <label class="k" for="rc-key">Recovery key</label><input class="input mono" id="rc-key" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-…">
      <label class="k" for="rc-1">New passphrase</label>${passwordWrapHtml('<input class="input" type="password" id="rc-1" autocomplete="new-password" minlength="8" placeholder="At least 8 characters">', 'rc-1-eye')}
      <label class="k" for="rc-2">Repeat</label>${passwordWrapHtml('<input class="input" type="password" id="rc-2" autocomplete="new-password">', 'rc-2-eye')}
    </div>
    <div class="sec-err" id="rc-err" role="alert"></div>
    <div class="dlg-actions"><button type="button" class="btn sm ghost" id="rc-reset">No key? Reset vault…</button><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" id="rc-go">Set passphrase</button></div>
  </form>`;
  m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
  wireEyeToggle($('#rc-1-eye', m.box), () => $('#rc-1', m.box));
  wireEyeToggle($('#rc-2-eye', m.box), () => $('#rc-2', m.box));
  $('#rc-reset', m.box).addEventListener('click', () =>
    confirmResetVault(() => {
      m.close();
      onDone?.(false);
    }),
  );
  const go = $('#rc-go', m.box);
  $('form', m.box).addEventListener('submit', async e => {
    e.preventDefault();
    const a = $('#rc-1', m.box).value;
    const err = $('#rc-err', m.box);
    if (a !== $('#rc-2', m.box).value) return (err.textContent = 'The two passphrases differ');
    go.disabled = true;
    go.textContent = 'Encrypting…';
    err.textContent = '';
    try {
      await vault.recover($('#rc-key', m.box).value, a);
      m.close();
      toast('New passphrase set');
      onDone?.(true);
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      if (go.isConnected) {
        go.disabled = false;
        go.textContent = 'Set passphrase';
      }
    }
  });
  setTimeout(() => $('#rc-key', m.box)?.focus(), 0);
}

/**
 * Sync setup: a file:// page can share browser storage with other local HTML files, so say that a
 * saved token is open to them unless a passphrase locks it.
 */
export function showLocalFileWarning(el) {
  if (!el || globalThis.location?.protocol !== 'file:') return;
  vault.load().then(st => {
    if (st.mode === 'passphrase' || !el.isConnected) return;
    el.innerHTML = `<div class="cust-gist-tip sec-warn">Other HTML files that you open from your disk can read what DevHub keeps in this browser, and can use a saved token. A passphrase prevents this. <button type="button" class="btn sm">Add a passphrase…</button></div>`;
    $('button', el).addEventListener('click', () => passphraseDialog(() => (el.innerHTML = '')));
  });
}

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
      ${passwordWrapHtml('<input class="input" type="password" id="sec-pass" autocomplete="current-password" aria-label="Passphrase" style="width:100%">', 'sec-pass-eye')}
      <div class="sec-err" id="sec-err" role="alert"></div>
      <div class="dlg-actions"><button type="button" class="btn sm ghost" id="sec-forgot">Forgot passphrase?</button><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" id="sec-unlock-go">Unlock</button></div>
    </form>`;
    m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
    wireEyeToggle($('#sec-pass-eye', m.box), () => $('#sec-pass', m.box));
    $('#sec-forgot', m.box).addEventListener('click', () => {
      forgotPassphrase(recovered => {
        finish(recovered);
        m.close();
      });
    });
    const submitBtn = $('#sec-unlock-go', m.box);
    $('form', m.box).addEventListener('submit', async e => {
      e.preventDefault();
      submitBtn.disabled = true;
      submitBtn.textContent = 'Unlocking…';
      $('#sec-err', m.box).textContent = '';
      try {
        const ok = await vault.unlock($('#sec-pass', m.box).value);
        if (!ok) {
          $('#sec-err', m.box).textContent = 'Wrong passphrase';
          return;
        }
        finish(true);
        m.close();
      } catch (ex) {
        $('#sec-err', m.box).textContent = ex.message || 'Could not unlock';
      } finally {
        if (submitBtn.isConnected) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Unlock';
        }
      }
    });
    setTimeout(() => $('#sec-pass', m.box)?.focus(), 0);
  });
}

function passphraseDialog(onDone) {
  const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Protect secrets with a passphrase' });
  m.box.innerHTML = `<form class="dlg">
    <div class="dlg-head"><b>Protect secrets with a passphrase</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">Secrets stay encrypted until you type this passphrase, and lock again after you stop using them. Next, DevHub gives you a recovery key in case you forget it.</p>
    <div class="kv sec-kv">
      <label class="k" for="sp-1">Passphrase</label>${passwordWrapHtml('<input class="input" type="password" id="sp-1" autocomplete="new-password" minlength="8" placeholder="At least 8 characters">', 'sp-1-eye')}
      <label class="k" for="sp-2">Repeat</label>${passwordWrapHtml('<input class="input" type="password" id="sp-2" autocomplete="new-password">', 'sp-2-eye')}
      <label class="k" for="sp-idle">Lock after</label><select class="input" id="sp-idle"><option value="5">5m idle</option><option value="15" selected>15m idle</option><option value="60">1h idle</option><option value="480">8h idle</option></select>
    </div>
    <div class="sec-err" id="sp-err" role="alert"></div>
    <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" id="sp-go">Set passphrase</button></div>
  </form>`;
  m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
  wireEyeToggle($('#sp-1-eye', m.box), () => $('#sp-1', m.box));
  wireEyeToggle($('#sp-2-eye', m.box), () => $('#sp-2', m.box));
  const go = $('#sp-go', m.box);
  $('form', m.box).addEventListener('submit', async e => {
    e.preventDefault();
    const a = $('#sp-1', m.box).value;
    const err = $('#sp-err', m.box);
    if (a !== $('#sp-2', m.box).value) return (err.textContent = 'The two passphrases differ');
    go.disabled = true;
    go.textContent = 'Encrypting…';
    err.textContent = '';
    try {
      const code = await vault.enablePassphrase(a, { idleMinutes: +$('#sp-idle', m.box).value });
      m.close();
      toast('Secrets now need your passphrase');
      showRecoveryKey(code, onDone);
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      if (go.isConnected) {
        go.disabled = false;
        go.textContent = 'Set passphrase';
      }
    }
  });
  setTimeout(() => $('#sp-1', m.box)?.focus(), 0);
}

function changePassphraseDialog(currentIdle, onDone) {
  const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Change secrets passphrase' });
  m.box.innerHTML = `<form class="dlg">
    <div class="dlg-head"><b>Change passphrase</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">Re-encrypts every saved secret in this browser with a new passphrase.</p>
    <div class="kv sec-kv">
      <label class="k" for="cp-1">New passphrase</label>${passwordWrapHtml('<input class="input" type="password" id="cp-1" autocomplete="new-password" minlength="8" placeholder="At least 8 characters">', 'cp-1-eye')}
      <label class="k" for="cp-2">Repeat</label>${passwordWrapHtml('<input class="input" type="password" id="cp-2" autocomplete="new-password">', 'cp-2-eye')}
      <label class="k" for="cp-idle">Lock after</label><select class="input" id="cp-idle"><option value="5"${currentIdle === 5 ? ' selected' : ''}>5m idle</option><option value="15"${!currentIdle || currentIdle === 15 ? ' selected' : ''}>15m idle</option><option value="60"${currentIdle === 60 ? ' selected' : ''}>1h idle</option><option value="480"${currentIdle === 480 ? ' selected' : ''}>8h idle</option></select>
    </div>
    <div class="sec-err" id="cp-err" role="alert"></div>
    <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" id="cp-go">Update passphrase</button></div>
  </form>`;
  m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
  wireEyeToggle($('#cp-1-eye', m.box), () => $('#cp-1', m.box));
  wireEyeToggle($('#cp-2-eye', m.box), () => $('#cp-2', m.box));
  const go = $('#cp-go', m.box);
  $('form', m.box).addEventListener('submit', async e => {
    e.preventDefault();
    const a = $('#cp-1', m.box).value;
    const err = $('#cp-err', m.box);
    if (a !== $('#cp-2', m.box).value) return (err.textContent = 'The two passphrases differ');
    go.disabled = true;
    go.textContent = 'Updating…';
    err.textContent = '';
    try {
      await vault.changePassphrase(a, { idleMinutes: +$('#cp-idle', m.box).value });
      m.close();
      toast('Passphrase updated');
      onDone?.();
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      if (go.isConnected) {
        go.disabled = false;
        go.textContent = 'Update passphrase';
      }
    }
  });
  setTimeout(() => $('#cp-1', m.box)?.focus(), 0);
}

/** Compact inline dialog so users can save a key without leaving Hash, JWT, or a script tool. */
export function openQuickSecretDialog({ prefill: p = {}, allowedKinds = null, onSaved } = {}) {
  const kind = p.kind || (allowedKinds && allowedKinds[0]) || 'api-key';
  const multi = MULTILINE.has(kind);
  const m = modal({ cls: 'data-dlg dh-safe-overlay', label: 'Save a secret' });
  m.box.innerHTML = `<form class="dlg sec-quick">
    <div class="dlg-head"><b>Save a secret</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close aria-label="Close">${icon('x')}</button></div>
    <p class="muted" style="margin:0 0 10px">Encrypted in this browser only. Never syncs or goes into backups.</p>
    <div class="kv sec-kv">
      <label class="k" for="qs-label">Label</label><input class="input" id="qs-label" maxlength="60" value="${esc(p.label || '')}" placeholder="Stripe webhook key">
      <label class="k" for="qs-id">Name</label><input class="input mono" id="qs-id" maxlength="40" value="${esc(p.id || '')}" placeholder="stripe-webhook-key" title="Used in scripts as {{secret:name}}">
      <label class="k" for="qs-kind">Kind</label><div><select class="input" id="qs-kind" style="width:100%">${kindOptionsHtml(kind, allowedKinds)}</select><div class="faint sec-kind-hint" id="qs-kind-hint">${esc(KIND_HINTS[kind] || '')}</div></div>
      <label class="k" for="qs-value">Value</label>${
        multi
          ? `<textarea class="input mono" id="qs-value" rows="4" spellcheck="false" autocomplete="off"></textarea>`
          : passwordWrapHtml(
              '<input class="input mono" type="password" id="qs-value" autocomplete="off" spellcheck="false">',
              'qs-eye',
            )
      }
      <label class="k" for="qs-hosts"${OFFLINE_KINDS.has(kind) ? ' hidden' : ''} data-qs-hosts>Sent only to</label><input class="input mono" id="qs-hosts"${OFFLINE_KINDS.has(kind) ? ' hidden' : ''} data-qs-hosts value="${esc((p.hosts || []).join(', '))}" placeholder="Optional: https://api.example.com">
    </div>
    <div class="sec-err" id="qs-err" role="alert"></div>
    <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm" data-close>Cancel</button><button type="submit" class="btn sm primary" id="qs-go">Save secret</button></div>
  </form>`;
  const form = $('form', m.box);
  const lab = $('#qs-label', form);
  const idIn = $('#qs-id', form);
  m.box.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => m.close()));
  wireEyeToggle($('#qs-eye', form), () => $('#qs-value', form));
  if (!p.id) {
    lab.addEventListener('input', () => {
      if (!idIn.dataset.touched) idIn.value = slug(lab.value);
    });
  }
  idIn.addEventListener('input', () => (idIn.dataset.touched = '1'));
  $('#qs-kind', form).addEventListener('change', e => {
    const k = e.target.value;
    $('#qs-kind-hint', form).textContent = KIND_HINTS[k] || '';
    const isOff = OFFLINE_KINDS.has(k);
    form.querySelectorAll('[data-qs-hosts]').forEach(el => (el.hidden = isOff));
    const isMulti = MULTILINE.has(k);
    const cur = $('#qs-value', form);
    if (isMulti !== (cur.tagName === 'TEXTAREA')) {
      const next = document.createElement(isMulti ? 'textarea' : 'input');
      next.className = 'input mono';
      next.id = 'qs-value';
      next.autocomplete = 'off';
      next.spellcheck = false;
      next.placeholder = cur.placeholder || '';
      if (isMulti) next.rows = 4;
      else next.type = 'password';
      next.value = cur.value;
      const wrap = cur.closest('.sec-pw-wrap');
      if (isMulti && wrap) wrap.replaceWith(next);
      else if (!isMulti) {
        const w = document.createElement('div');
        w.className = 'sec-pw-wrap';
        w.appendChild(next);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn ghost sm icon sec-eye';
        btn.id = 'qs-eye';
        btn.setAttribute('aria-label', 'Show value');
        btn.setAttribute('title', 'Show value');
        btn.innerHTML = icon('eye', 14);
        w.appendChild(btn);
        cur.replaceWith(w);
        wireEyeToggle(btn, () => $('#qs-value', form));
      } else cur.replaceWith(next);
    }
  });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const k = $('#qs-kind', form).value;
    const id = idIn.value.trim();
    try {
      if (id && (await vault.has(id))) {
        $('#qs-err', form).textContent = `A secret named "${id}" already exists — edit it or pick another name`;
        return;
      }
      const saved = await vault.save({
        id,
        label: lab.value,
        kind: k,
        value: $('#qs-value', form).value,
        hosts: OFFLINE_KINDS.has(k)
          ? []
          : $('#qs-hosts', form)
              .value.split(/[\s,]+/)
              .filter(Boolean),
      });
      toast(`Saved ${saved.label}`);
      m.close();
      onSaved?.(saved);
    } catch (ex) {
      $('#qs-err', form).textContent = ex.message;
    }
  });
  setTimeout(() => lab.focus(), 0);
  return m;
}

function formHtml(meta) {
  const p = meta || prefill || {};
  const kind = p.kind || 'api-key';
  const ph = meta ? 'Leave empty to keep the saved value' : '';
  const multi = MULTILINE.has(kind);
  const offlineKind = OFFLINE_KINDS.has(kind);
  const valueField = multi
    ? `<textarea class="input mono" id="sf-value" rows="5" spellcheck="false" autocomplete="off" placeholder="${ph}"></textarea>`
    : passwordWrapHtml(
        `<input class="input mono" type="password" id="sf-value" autocomplete="off" spellcheck="false" placeholder="${ph}">`,
        'sf-value-eye',
      );
  const hint =
    !meta && p.idPrefix
      ? `<p class="faint sec-hint">The tool reads every secret whose name starts with <code>${esc(p.idPrefix)}</code>, so you can save several.</p>`
      : '';
  return `<form class="panel sec-form" id="sec-form">
    <div class="sec-form-head"><b>${meta ? `Edit ${esc(meta.label)}` : 'Add secret'}</b></div>${hint}
    <div class="kv sec-kv">
      <label class="k" for="sf-label">Label</label><input class="input" id="sf-label" maxlength="60" value="${esc(p.label || '')}" placeholder="GitHub (work)">
      <label class="k" for="sf-id">Name</label><input class="input mono" id="sf-id" maxlength="40" value="${esc(p.id || '')}" ${meta ? 'readonly' : ''} placeholder="github-work" title="Used in scripts as {{secret:name}}">
      <label class="k" for="sf-kind">Kind</label><div><select class="input" id="sf-kind" style="width:100%">${kindOptionsHtml(kind)}</select><div class="faint sec-kind-hint" id="sf-kind-hint">${esc(KIND_HINTS[kind] || '')}</div></div>
      <label class="k" for="sf-value">Value</label>${valueField}
      <label class="k" for="sf-hosts"${offlineKind ? ' hidden' : ''} data-sf-hosts>Sent only to</label><input class="input mono" id="sf-hosts"${offlineKind ? ' hidden' : ''} data-sf-hosts value="${esc((p.hosts || []).join(', '))}" placeholder="Optional: https://api.example.com">
      <label class="k" for="sf-notes">Notes</label><input class="input" id="sf-notes" maxlength="500" value="${esc(p.notes || '')}">
    </div>
    <div class="sec-err" id="sf-err" role="alert"></div>
    <div class="row sec-form-actions"><div class="spacer"></div><button type="button" class="btn sm" id="sf-cancel">Cancel</button><button type="submit" class="btn sm primary">${meta ? 'Save changes' : 'Save secret'}</button></div>
  </form>`;
}

function cardHtml(m, revealed, isEditing = false) {
  const shown = revealed.get(m.id);
  return `<div class="panel sec-card${isEditing ? ' is-editing' : ''}" data-sec="${esc(m.id)}" data-last4="${esc(m.last4 || '')}">
    <div class="row sec-card-head">
      <b class="sec-title">${esc(m.label)}</b><span class="chip">${esc(KIND_LABELS[m.kind] || m.kind)}</span>
      <div class="spacer"></div><div class="sec-actions">
      <button type="button" class="btn sm ghost" data-sec-reveal>${icon(shown != null ? 'eye-off' : 'eye', 13)} ${shown != null ? 'Hide' : 'Reveal'}</button>
      <button type="button" class="btn sm ghost" data-sec-copy>${icon('copy', 13)} Copy</button>
      <button type="button" class="btn sm ghost icon" data-sec-edit title="Edit ${esc(m.label)}" aria-label="Edit ${esc(m.label)}">${icon('sliders', 13)}</button>
      <button type="button" class="btn sm ghost icon" data-sec-del title="Delete ${esc(m.label)}" aria-label="Delete ${esc(m.label)}">${icon('trash', 13)}</button>
    </div></div>
    <div class="sec-meta">
      <span class="mono">${esc(m.id)}</span>
      <span class="mono sec-mask">${shown != null ? esc(shown) : '••••••••' + esc(m.last4 || '')}</span>
      ${m.hosts.length ? `<span>Sent only to <span class="mono">${esc(m.hosts.join(', '))}</span></span>` : ''}
      <span class="faint">${m.lastUsed ? 'Used ' + esc(relTime(m.lastUsed)) : 'Not used yet'}</span>
    </div>
    ${m.notes ? `<div class="faint sec-notes">${esc(m.notes)}</div>` : ''}
  </div>`;
}

export function renderSecretsSection(body, { rerender }) {
  const revealed = renderSecretsSection._revealed || (renderSecretsSection._revealed = new Map());
  body.innerHTML = '<div class="muted">Loading…</div>';
  Promise.all([vault.load(), vault.list()]).then(([st, items]) => {
    if (!body.isConnected) {
      clearAllRevealed(revealed);
      return;
    }
    if (prefill && editing === null) editing = '';
    const editingMeta = editing ? items.find(x => x.id === editing) : null;
    const modeLine =
      st.mode === 'passphrase'
        ? `${icon(st.locked ? 'lock' : 'shield', 15)} <span>Protected by a passphrase · ${st.locked ? 'locked' : 'unlocked'}</span>`
        : `${icon('shield', 15)} <span>Encrypted on this device</span>`;
    const idleMins = Number(st.idleMinutes) || 15;
    body.innerHTML = `<section class="settings-sec">
      <div class="settings-sec-head"><h3>Secrets</h3><button type="button" class="btn sm primary" id="sec-add"${editing !== null ? ' hidden' : ''}>${icon('plus', 13)} Add secret</button></div>
      <p class="muted sec-intro">API keys, tokens and 2FA seeds that tools can use without seeing them. They stay in this browser, encrypted, and never sync or go into backups.</p>
      ${editing !== null ? formHtml(editingMeta) : ''}
      ${items.length ? items.map(m => cardHtml(m, revealed, editingMeta?.id === m.id)).join('') : editing === null ? `<div class="panel sec-empty">${icon('key', 16)} <span>No secrets yet. A tool that needs one will ask you here.</span></div>` : ''}
    </section>
    <section class="settings-sec sec-protect">
      <div class="row sec-mode">${modeLine}<div class="spacer"></div></div><div class="row sec-mode-acts">${
        st.mode === 'passphrase'
          ? `<select class="input sm" id="sec-idle-sel" aria-label="Auto-lock after"><option value="5"${idleMins === 5 ? ' selected' : ''}>5m idle</option><option value="15"${idleMins === 15 ? ' selected' : ''}>15m idle</option><option value="60"${idleMins === 60 ? ' selected' : ''}>1h idle</option><option value="480"${idleMins === 480 ? ' selected' : ''}>8h idle</option></select>${st.locked ? '<button type="button" class="btn sm" id="sec-unlock">Unlock</button><button type="button" class="btn sm ghost" id="sec-reset">Forgot passphrase?</button>' : '<button type="button" class="btn sm" id="sec-lock">Lock now</button><button type="button" class="btn sm" id="sec-pp-chg">Change passphrase…</button><button type="button" class="btn sm ghost" id="sec-pp-off">Remove passphrase</button>'}<button type="button" class="btn sm" id="sec-rk">${st.recovery ? 'New recovery key…' : 'Create recovery key…'}</button>`
          : '<button type="button" class="btn sm" id="sec-pp-on">Add a passphrase…</button>'
      }</div>${st.mode === 'passphrase' && !st.recovery ? '<p class="muted sec-intro sec-norecovery">You have no recovery key. If you forget the passphrase, you can only reset the vault and lose the saved secrets.</p>' : ''}
    </section>`;
    const idleSel = $('#sec-idle-sel', body);
    if (idleSel) {
      idleSel.addEventListener('change', async () => {
        await vault.setIdleMinutes(+idleSel.value);
        toast(`Secrets will lock after ${idleSel.options[idleSel.selectedIndex].text}`);
      });
    }
    const form = $('#sec-form', body);
    if (form) {
      const lab = $('#sf-label', form);
      const idIn = $('#sf-id', form);
      wireEyeToggle($('#sf-value-eye', form), () => $('#sf-value', form));
      // A new secret's name follows its label; a tool's family ("totp-*") keeps its prefix in front.
      const prefix = (!editingMeta && prefill?.idPrefix) || '';
      const fixedName = !editingMeta && prefill?.id && !prefix;
      if (!editingMeta && !fixedName)
        lab.addEventListener('input', () => {
          if (!idIn.dataset.touched) idIn.value = (prefix + slug(lab.value)).slice(0, 40);
        });
      idIn.addEventListener('input', () => (idIn.dataset.touched = '1'));
      $('#sf-kind', form).addEventListener('change', e => {
        const k = e.target.value;
        $('#sf-kind-hint', form).textContent = KIND_HINTS[k] || '';
        const isOff = OFFLINE_KINDS.has(k);
        form.querySelectorAll('[data-sf-hosts]').forEach(el => (el.hidden = isOff));
        const multi = MULTILINE.has(k);
        const cur = $('#sf-value', form);
        if (multi === (cur.tagName === 'TEXTAREA')) return;
        const next = document.createElement(multi ? 'textarea' : 'input');
        next.className = 'input mono';
        next.id = 'sf-value';
        next.autocomplete = 'off';
        next.spellcheck = false;
        next.placeholder = cur.placeholder || '';
        if (multi) next.rows = 5;
        else next.type = 'password';
        next.value = cur.value;
        const wrap = cur.closest('.sec-pw-wrap');
        if (multi && wrap) wrap.replaceWith(next);
        else if (!multi) {
          const w = document.createElement('div');
          w.className = 'sec-pw-wrap';
          w.appendChild(next);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn ghost sm icon sec-eye';
          btn.id = 'sf-value-eye';
          btn.setAttribute('aria-label', 'Show value');
          btn.setAttribute('title', 'Show value');
          btn.innerHTML = icon('eye', 14);
          w.appendChild(btn);
          cur.replaceWith(w);
          wireEyeToggle(btn, () => $('#sf-value', form));
        } else cur.replaceWith(next);
      });
      // The first Esc must not drop a half-typed secret; the second one closes as usual.
      let escArmed = false;
      const typed = () => [...form.querySelectorAll('input, textarea')].some(x => x.value !== x.defaultValue);
      // On the dialog, so it also works after a click on a blank spot moved focus out of the form.
      const host = body.closest('.modal') || form;
      if (host.secretEsc) host.removeEventListener('keydown', host.secretEsc);
      host.secretEsc = e => {
        if (e.key !== 'Escape' || escArmed || !form.isConnected || !typed()) return;
        e.preventDefault();
        e.stopPropagation();
        escArmed = true;
        $('#sf-err', form).textContent = 'Press Esc again to discard what you typed.';
      };
      host.addEventListener('keydown', host.secretEsc);
      form.addEventListener('input', () => {
        if (!escArmed) return;
        escArmed = false;
        $('#sf-err', form).textContent = '';
      });
      $('#sf-cancel', form).addEventListener('click', () => {
        editing = null;
        prefill = null;
        rerender();
      });
      form.addEventListener('submit', async e => {
        e.preventDefault();
        const k = $('#sf-kind', form).value;
        const id = idIn.value.trim();
        try {
          if (!editingMeta && id && (await vault.has(id))) {
            $('#sf-err', form).textContent = `A secret named "${id}" already exists — edit it or pick another name`;
            return;
          }
          const saved = await vault.save({
            id,
            label: lab.value,
            kind: k,
            value: $('#sf-value', form).value,
            hosts: OFFLINE_KINDS.has(k)
              ? []
              : $('#sf-hosts', form)
                  .value.split(/[\s,]+/)
                  .filter(Boolean),
            notes: $('#sf-notes', form).value,
          });
          toast(`Saved ${saved.label}`);
          editing = null;
          prefill = null;
          clearRevealTimer(saved.id);
          revealed.delete(saved.id);
          rerender();
        } catch (ex) {
          $('#sf-err', form).textContent = ex.message;
        }
      });
      setTimeout(() => {
        form.scrollIntoView?.({ block: 'nearest' });
        (editingMeta ? $('#sf-value', form) : lab).focus();
      }, 0);
    }
  });

  // Clear any revealed plaintext values when the Customize modal closes.
  const overlay = body.closest('.overlay');
  if (overlay && typeof MutationObserver !== 'undefined') {
    const obs = new MutationObserver(() => {
      if (!body.isConnected) {
        clearAllRevealed(revealed);
        editing = null;
        prefill = null;
        obs.disconnect();
      }
    });
    obs.observe(document.body, { childList: true });
  }

  body.onclick = async e => {
    const t = e.target;
    if (t.closest('#sec-add')) {
      editing = '';
      return rerender();
    }
    if (t.closest('#sec-pp-on')) return passphraseDialog(rerender);
    if (t.closest('#sec-pp-chg')) {
      const st = await vault.load();
      if (vault.isLocked() && !(await promptUnlock())) return;
      return changePassphraseDialog(Number(st.idleMinutes) || 15, rerender);
    }
    if (t.closest('#sec-reset')) return forgotPassphrase(rerender);
    if (t.closest('#sec-rk')) return newRecoveryKeyDialog((await vault.load()).recovery, rerender);
    if (t.closest('#sec-lock')) {
      vault.lock();
      clearAllRevealed(revealed);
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
        if (revealed.has(id)) {
          clearRevealTimer(id);
          revealed.delete(id);
        } else {
          revealed.set(id, await vault.reveal(id));
          clearRevealTimer(id);
          revealTimers.set(
            id,
            setTimeout(() => {
              revealed.delete(id);
              revealTimers.delete(id);
              if (!body.isConnected) return;
              // Patch only this card so an open Add/Edit form is never wiped by auto-hide.
              const cardEl = body.querySelector(`[data-sec="${CSS.escape(id)}"]`);
              if (!cardEl) return;
              const maskEl = cardEl.querySelector('.sec-mask');
              if (maskEl) maskEl.textContent = '••••••••' + (cardEl.dataset.last4 || '');
              const revBtn = cardEl.querySelector('[data-sec-reveal]');
              if (revBtn) revBtn.innerHTML = `${icon('eye', 13)} Reveal`;
            }, REVEAL_AUTO_HIDE_MS),
          );
        }
        return rerender();
      }
      if (t.closest('[data-sec-copy]')) {
        const value = await vault.reveal(id);
        const canAutoClear = typeof navigator.clipboard?.readText === 'function';
        await copy(value, canAutoClear ? 'Copied — clears in 30 s while this tab stays active' : 'Copied');
        if (canAutoClear) {
          setTimeout(async () => {
            try {
              if ((await navigator.clipboard.readText()) === value) await navigator.clipboard.writeText('');
            } catch (ex) {}
          }, CLIPBOARD_CLEAR_MS);
        }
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
          clearRevealTimer(id);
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
