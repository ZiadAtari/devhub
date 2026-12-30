/* Generic Custom HTTP / WebDAV JSON sync adapter.
   The Authorization value is kept encrypted in the secret vault (Customize > Secrets),
   bound to the endpoint's origin. It is never written to localStorage, data backups or sync. */
import Hub from '../core/hub.js';
import { $, esc } from '../core/util.js';
import { store } from '../core/storage.js';
import { toast, confirmDialog } from '../core/ui.js';
import { connection } from '../core/connection.js';
import { passwordWrapHtml, wireEyeToggle, showLocalFileWarning } from '../core/secrets-ui.js';
import { credentialSlot } from './credential.js';

const CFG_KEY = 'sync-rest-cfg';
const getCfg = () => Object.assign({ url: '', method: 'PUT', lastSync: 0, lastError: '' }, store.get(CFG_KEY, {}));
const setCfg = c => store.set(CFG_KEY, c);
const auth = credentialSlot({
  cfgKey: CFG_KEY,
  legacyField: 'authHeader',
  secretId: 'devhub-sync-auth',
  label: 'Custom URL sync Authorization',
  kind: 'header',
});
auth.migrate({ hostUrl: getCfg().url });

async function doFetch(url, opts = {}) {
  if (!url) throw new Error('Endpoint URL is missing');
  const check = connection.isHostAllowed(url);
  if (!check.ok) throw new Error(check.reason);
  const headers = { ...(opts.headers || {}) };
  const value = (await auth.value()).trim();
  if (value) headers.Authorization = value;
  const res = await fetch(url, { ...opts, headers });
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${res.statusText}`), { status: res.status });
  return res;
}

export const restAdapter = {
  id: 'rest',
  name: 'Custom HTTP / WebDAV',
  shortName: 'Custom URL',
  desc: 'Sync devhub-data.json to any WebDAV file URL, S3 presigned URL, or personal REST endpoint.',
  kind: 'remote',
  requiresNetwork: true,
  defaultHosts: [],

  target() {
    // presigned URLs carry a new signature each time: the file is the same
    return getCfg().url.split('?')[0];
  },

  status() {
    const c = getCfg();
    if (!c.url) return 'unconfigured';
    if (c.lastError) return 'error';
    return 'connected';
  },

  statusLabel() {
    const c = getCfg();
    if (!c.url) return 'Not configured';
    if (c.lastError) return 'Error: ' + c.lastError;
    try {
      return new URL(c.url).host;
    } catch (e) {
      return c.url;
    }
  },

  async pull() {
    const c = getCfg();
    try {
      const res = await doFetch(c.url, { method: 'GET' });
      const text = await res.text();
      setCfg({ ...c, lastSync: Date.now(), lastError: '' });
      return text;
    } catch (e) {
      if (e.status === 404) return null;
      setCfg({ ...c, lastError: e.message });
      throw e;
    }
  },

  async push(serialized) {
    const c = getCfg();
    try {
      await doFetch(c.url, {
        method: c.method === 'POST' ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: serialized,
      });
      setCfg({ ...c, lastSync: Date.now(), lastError: '' });
    } catch (e) {
      setCfg({ ...c, lastError: e.message });
      throw e;
    }
  },

  disconnect() {
    auth.clear();
    store.del(CFG_KEY);
    connection.notify();
  },

  configure(el, { onDone } = {}) {
    const c = getCfg();
    const autoOnline = connection.isOffline() && connection.canToggleOnline();
    el.innerHTML = `${autoOnline ? '<div class="cust-gist-tip">Saving asks to switch DevHub to Online mode so it can reach this endpoint.</div>' : ''}<div class="kv" style="grid-template-columns:130px 1fr;gap:8px 12px;margin-top:8px">
      <label class="k" for="rs-url">Endpoint URL</label><input class="input sm mono" id="rs-url" placeholder="https://example.com/dav/devhub-data.json" value="${esc(c.url)}">
      <label class="k" for="rs-auth">Authorization</label>${passwordWrapHtml(`<input class="input sm mono" id="rs-auth" type="password" autocomplete="off" placeholder="${auth.has(c) ? 'Saved in Secrets (leave empty to keep)' : 'Optional: Bearer … or Basic …'}">`, 'rs-auth-eye')}
      <label class="k" for="rs-method">Write method</label><select class="input sm" id="rs-method"><option value="PUT"${c.method !== 'POST' ? ' selected' : ''}>PUT (WebDAV / S3 / REST)</option><option value="POST"${c.method === 'POST' ? ' selected' : ''}>POST</option></select>
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn sm primary" id="rs-save">Save &amp; connect</button>
      ${c.url ? '<button class="btn sm ghost" id="rs-clear">Clear settings</button>' : ''}
    </div>
    <div data-local-warn></div>`;
    showLocalFileWarning($('[data-local-warn]', el));
    wireEyeToggle($('#rs-auth-eye', el), () => $('#rs-auth', el));
    const methodSel = $('#rs-method', el);
    if (methodSel) methodSel.value = c.method === 'POST' ? 'POST' : 'PUT';
    const saveBtn = $('#rs-save', el);
    saveBtn.onclick = async () => {
      const url = $('#rs-url', el).value.trim();
      if (!url) return toast('Endpoint URL is missing', 'error');
      try {
        new URL(url);
      } catch (e) {
        return toast('Enter a valid endpoint URL', 'error');
      }
      const allowed = connection.isHostAllowed(url, { ignoreOffline: connection.canToggleOnline() });
      if (!allowed.ok) return toast(allowed.reason, 'error');
      const typed = $('#rs-auth', el).value.trim();
      const method = $('#rs-method', el).value;
      const finishSave = async () => {
        const check = connection.isHostAllowed(url);
        if (!check.ok) return toast(check.reason, 'error');
        saveBtn.disabled = true;
        saveBtn.textContent = 'Connecting…';
        try {
          if (typed) await auth.save(typed, { hostUrl: url });
          else if (auth.has() && url !== getCfg().url) await auth.rebind(url);
          setCfg({ ...getCfg(), url, method, lastError: '' });
          connection.setActiveAdapter('rest');
          await connection.syncNow(true);
          if (onDone) onDone();
        } catch (e) {
          return toast(e.message, 'error');
        } finally {
          if (saveBtn.isConnected) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save & connect';
          }
        }
      };
      if (connection.isOffline() && connection.canToggleOnline()) {
        Hub.confirmGoOnline(finishSave, {
          title: 'Switch to Online mode for Custom URL sync?',
          message:
            'Custom URL sync sends your workspace data to the endpoint you configured. Sensitive tool inputs and secrets stay local.',
        });
        return;
      }
      await finishSave();
    };
    const clr = $('#rs-clear', el);
    if (clr)
      clr.onclick = () => {
        confirmDialog({
          title: 'Clear Custom URL sync settings?',
          message: 'Removes the endpoint URL and saved Authorization header from the secret vault.',
          confirmLabel: 'Clear',
          onConfirm: () => {
            this.disconnect();
            toast('Endpoint cleared');
            if (onDone) onDone();
          },
        });
      };
  },
};
