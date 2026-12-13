/* Generic Custom HTTP / WebDAV JSON sync adapter.
   Credentials stay in browser localStorage only — never written to data backups. */
import { $, esc } from '../core/util.js';
import { store } from '../core/storage.js';
import { toast } from '../core/ui.js';
import { connection } from '../core/connection.js';

const CFG_KEY = 'sync-rest-cfg';
const getCfg = () =>
  Object.assign({ url: '', authHeader: '', method: 'PUT', lastSync: 0, lastError: '' }, store.get(CFG_KEY, {}));
const setCfg = c => store.set(CFG_KEY, c);

async function doFetch(url, opts = {}) {
  if (!url) throw new Error('Endpoint URL is missing');
  const check = connection.isHostAllowed(url);
  if (!check.ok) throw new Error(check.reason);
  const c = getCfg();
  const headers = { ...(opts.headers || {}) };
  if (c.authHeader) headers.Authorization = c.authHeader.trim();
  const res = await fetch(url, { ...opts, headers });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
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
      if (String(e.message).includes('404')) return null;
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
    store.del(CFG_KEY);
    connection.notify();
  },

  configure(el, { onDone } = {}) {
    const c = getCfg();
    el.innerHTML = `<div class="kv" style="grid-template-columns:130px 1fr;gap:8px 12px;margin-top:8px">
      <div class="k">Endpoint URL</div><input class="input sm mono" id="rs-url" placeholder="https://example.com/dav/devhub-data.json" value="${esc(c.url)}">
      <div class="k">Authorization</div><input class="input sm mono" id="rs-auth" type="password" placeholder="Optional: Bearer … or Basic …" value="${esc(c.authHeader)}">
      <div class="k">Write method</div><select class="input sm" id="rs-method"><option value="PUT"${c.method !== 'POST' ? ' selected' : ''}>PUT (WebDAV / S3 / REST)</option><option value="POST"${c.method === 'POST' ? ' selected' : ''}>POST</option></select>
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn sm primary" id="rs-save">Save &amp; connect</button>
      ${c.url ? '<button class="btn sm ghost" id="rs-clear">Clear settings</button>' : ''}
    </div>`;
    const methodSel = $('#rs-method', el);
    if (methodSel) methodSel.value = c.method === 'POST' ? 'POST' : 'PUT';
    $('#rs-save', el).onclick = async () => {
      const url = $('#rs-url', el).value.trim();
      const wasOffline = connection.isOffline();
      if (wasOffline && connection.canToggleOnline()) connection.setOffline(false, false);
      const check = connection.isHostAllowed(url);
      if (!check.ok) {
        if (wasOffline) connection.setOffline(true, false);
        return toast(check.reason, 'error');
      }
      setCfg({
        ...getCfg(),
        url,
        authHeader: $('#rs-auth', el).value.trim(),
        method: $('#rs-method', el).value,
        lastError: '',
      });
      connection.setActiveAdapter('rest');
      await connection.syncNow(true);
      if (onDone) onDone();
    };
    const clr = $('#rs-clear', el);
    if (clr)
      clr.onclick = () => {
        this.disconnect();
        toast('Endpoint cleared');
        if (onDone) onDone();
      };
  },
};
