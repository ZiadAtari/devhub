/* GitHub Gist sync adapter (requires allowlist https://api.github.com or online mode).
   The token is kept encrypted in the secret vault (Customize > Secrets), bound to
   api.github.com. It is never written to localStorage, data backups or sync. */
import { $, esc } from '../core/util.js';
import { store } from '../core/storage.js';
import { toast } from '../core/ui.js';
import { connection } from '../core/connection.js';
import { credentialSlot } from './credential.js';

const CFG_KEY = 'sync-gist-cfg';
const API = 'https://api.github.com';

const getCfg = () =>
  Object.assign({ gistId: '', filename: 'devhub-data.json', lastSync: 0, lastError: '' }, store.get(CFG_KEY, {}));
const setCfg = c => store.set(CFG_KEY, c);
const token = credentialSlot({
  cfgKey: CFG_KEY,
  legacyField: 'token',
  secretId: 'devhub-gist-token',
  label: 'GitHub Gist sync token',
  kind: 'bearer',
});
token.migrate({ hostUrl: API });

async function ghFetch(path, opts = {}, { prompt = false } = {}) {
  const url = API + path;
  const check = connection.isHostAllowed(url);
  if (!check.ok) throw new Error(check.reason);
  const tok = (await token.value({ prompt })).trim();
  if (!tok) throw new Error('GitHub token is missing');
  const res = await fetch(url, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + tok,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      if (j && j.message) msg = j.message;
    } catch (e) {}
    throw new Error(msg);
  }
  return res.json();
}

export const githubGistAdapter = {
  id: 'gist',
  name: 'GitHub Gist',
  shortName: 'Gist',
  desc: 'Sync your workspace data privately to a secret GitHub Gist across devices.',
  kind: 'remote',
  requiresNetwork: true,
  defaultHosts: [API],

  status() {
    const c = getCfg();
    if (!token.has(c)) return 'unconfigured';
    if (c.lastError) return 'error';
    return 'connected';
  },

  statusLabel() {
    const c = getCfg();
    if (!token.has(c)) return 'Not configured';
    if (c.lastError) return 'Error: ' + c.lastError;
    return c.gistId ? `Gist ${c.gistId.slice(0, 8)}…` : 'Token saved (creates gist on push)';
  },

  async pull() {
    const c = getCfg();
    if (!c.gistId) return null;
    try {
      const gist = await ghFetch('/gists/' + encodeURIComponent(c.gistId.trim()));
      const file = gist.files && (gist.files[c.filename || 'devhub-data.json'] || Object.values(gist.files)[0]);
      setCfg({ ...c, lastSync: Date.now(), lastError: '' });
      return file ? file.content : null;
    } catch (e) {
      setCfg({ ...c, lastError: e.message });
      throw e;
    }
  },

  async push(serialized) {
    const c = getCfg();
    const fname = (c.filename || 'devhub-data.json').trim() || 'devhub-data.json';
    const body = JSON.stringify({
      description: 'DevHub synced workspace data',
      public: false,
      files: { [fname]: { content: serialized } },
    });
    try {
      const res = c.gistId
        ? await ghFetch('/gists/' + encodeURIComponent(c.gistId.trim()), { method: 'PATCH', body })
        : await ghFetch('/gists', { method: 'POST', body });
      setCfg({ ...c, gistId: res.id || c.gistId, lastSync: Date.now(), lastError: '' });
    } catch (e) {
      setCfg({ ...c, lastError: e.message });
      throw e;
    }
  },

  async testConnection() {
    const u = await ghFetch('/user', {}, { prompt: true });
    return `Authenticated as ${u.login}`;
  },

  disconnect() {
    token.clear();
    store.del(CFG_KEY);
    connection.notify();
  },

  configure(el, { onDone } = {}) {
    const c = getCfg();
    const autoOnline = connection.isOffline() && connection.canToggleOnline();
    el.innerHTML = `<div class="cust-gist-tip">
      Needs a classic token with <b>gist</b> scope. Leave Gist ID blank to create one.${autoOnline ? ' Saving turns Online mode on.' : ''}
    </div>
    <div class="kv" style="grid-template-columns:130px 1fr;gap:8px 12px;margin-top:8px">
      <div class="k">GitHub Token</div><input class="input sm mono" id="gs-tok" type="password" autocomplete="off" placeholder="${token.has(c) ? 'Saved in Secrets (leave empty to keep)' : 'ghp_… (needs gist scope)'}">
      <div class="k">Gist ID</div><input class="input sm mono" id="gs-id" placeholder="Leave blank to create a new secret gist" value="${esc(c.gistId)}">
      <div class="k">Filename</div><input class="input sm mono" id="gs-file" value="${esc(c.filename || 'devhub-data.json')}">
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn sm primary" id="gs-save">Save &amp; connect</button>
      <button class="btn sm" id="gs-test">Test token</button>
      ${token.has(c) ? '<button class="btn sm ghost" id="gs-clear">Clear credentials</button>' : ''}
    </div>`;
    // Saves the typed token into the vault (if any) and the rest of the config. False when no token is known.
    const apply = async () => {
      const typed = $('#gs-tok', el).value.trim();
      try {
        if (typed) await token.save(typed, { hostUrl: API });
      } catch (e) {
        toast(e.message, 'error');
        return false;
      }
      const next = {
        ...getCfg(),
        gistId: $('#gs-id', el).value.trim(),
        filename: $('#gs-file', el).value.trim() || 'devhub-data.json',
        lastError: '',
      };
      if (!token.has(next)) {
        toast('Enter a GitHub personal access token (gist scope)', 'error');
        return false;
      }
      setCfg(next);
      $('#gs-tok', el).value = '';
      return true;
    };
    $('#gs-save', el).onclick = async () => {
      if (!(await apply())) return;
      if (connection.isOffline() && connection.canToggleOnline()) connection.setOffline(false, false);
      connection.setActiveAdapter('gist');
      await connection.syncNow(true);
      if (onDone) onDone();
    };
    $('#gs-test', el).onclick = async () => {
      if (!(await apply())) return;
      if (connection.isOffline() && connection.canToggleOnline()) connection.setOffline(false, false);
      try {
        toast(await this.testConnection());
      } catch (e) {
        toast(e.message, 'error');
      }
    };
    const clr = $('#gs-clear', el);
    if (clr)
      clr.onclick = () => {
        this.disconnect();
        toast('Gist credentials cleared');
        if (onDone) onDone();
      };
  },
};
