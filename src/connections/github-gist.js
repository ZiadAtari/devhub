/* GitHub Gist sync adapter (requires allowlist https://api.github.com or online mode).
   The token is kept encrypted in the secret vault (Customize > Secrets), bound to
   api.github.com. It is never written to localStorage, data backups or sync. */
import Hub from '../core/hub.js';
import { $, esc } from '../core/util.js';
import { store } from '../core/storage.js';
import { MAIN, projectId } from '../core/project-scope.js';
import { toast, confirmDialog } from '../core/ui.js';
import { connection } from '../core/connection.js';
import { passwordWrapHtml, wireEyeToggle, showLocalFileWarning } from '../core/secrets-ui.js';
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
  // large files are served from the second host
  defaultHosts: [API, 'https://gist.githubusercontent.com'],

  target() {
    const c = getCfg();
    return `${c.gistId.trim()}/${c.filename}`;
  },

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
      const file = gist.files && gist.files[c.filename || 'devhub-data.json'];
      let text = file ? file.content : null;
      // GitHub cuts files over about 1 MB; the whole text is at raw_url.
      if (file && file.truncated) {
        const res = await fetch(file.raw_url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        text = await res.text();
      }
      setCfg({ ...getCfg(), lastSync: Date.now(), lastError: '' });
      return text;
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
      Needs a classic token with <b>gist</b> scope. Leave Gist ID blank to create one.${autoOnline ? ' Saving asks to switch DevHub to Online mode.' : ''}
    </div>
    <div class="kv" style="grid-template-columns:130px 1fr;gap:8px 12px;margin-top:8px">
      <label class="k" for="gs-tok">GitHub Token</label>${passwordWrapHtml(`<input class="input sm mono" id="gs-tok" type="password" autocomplete="off" placeholder="${token.has(c) ? 'Saved in Secrets (leave empty to keep)' : 'ghp_… (needs gist scope)'}">`, 'gs-tok-eye')}
      <label class="k" for="gs-id">Gist ID</label><input class="input sm mono" id="gs-id" placeholder="Leave blank to create a new secret gist" value="${esc(c.gistId)}">
      <label class="k" for="gs-file">Filename</label><input class="input sm mono" id="gs-file" value="${esc(c.filename || 'devhub-data.json')}">
    </div>
    <div class="row" style="margin-top:10px">
      <button class="btn sm primary" id="gs-save">Save &amp; connect</button>
      <button class="btn sm" id="gs-test">Test token</button>
      ${token.has(c) ? '<button class="btn sm ghost" id="gs-clear">Clear credentials</button>' : ''}
    </div>
    <div data-local-warn></div>`;
    showLocalFileWarning($('[data-local-warn]', el));
    wireEyeToggle($('#gs-tok-eye', el), () => $('#gs-tok', el));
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
      if (!token.has(next) && (await token.adopt())) next.secretRef = getCfg().secretRef;
      if (!token.has(next)) {
        toast('Enter a GitHub personal access token (gist scope)', 'error');
        return false;
      }
      setCfg(next);
      $('#gs-tok', el).value = '';
      return true;
    };
    const saveBtn = $('#gs-save', el);
    const testBtn = $('#gs-test', el);
    // nothing is saved until you agree to go online
    const ready = () => {
      if ($('#gs-tok', el).value.trim() || token.has(getCfg()) || projectId() !== MAIN) return true;
      toast('Enter a GitHub personal access token (gist scope)', 'error');
      return false;
    };
    saveBtn.onclick = async () => {
      if (!ready()) return;
      const finishConnect = async () => {
        if (!(await apply())) return;
        saveBtn.disabled = true;
        testBtn.disabled = true;
        saveBtn.textContent = 'Connecting…';
        try {
          connection.setActiveAdapter('gist');
          await connection.syncNow(true);
          if (onDone) onDone();
        } finally {
          if (saveBtn.isConnected) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save & connect';
          }
          if (testBtn.isConnected) testBtn.disabled = false;
        }
      };
      if (connection.isOffline() && connection.canToggleOnline()) {
        Hub.confirmGoOnline(finishConnect, {
          title: 'Switch to Online mode for GitHub Gist?',
          message:
            'GitHub Gist sync sends your workspace data to api.github.com. Sensitive tool inputs and secrets stay local.',
        });
        return;
      }
      await finishConnect();
    };
    testBtn.onclick = async () => {
      if (!ready()) return;
      const runTest = async () => {
        if (!(await apply())) return;
        saveBtn.disabled = true;
        testBtn.disabled = true;
        testBtn.textContent = 'Testing…';
        try {
          toast(await this.testConnection());
        } catch (e) {
          toast(e.message, 'error');
        } finally {
          if (saveBtn.isConnected) saveBtn.disabled = false;
          if (testBtn.isConnected) {
            testBtn.disabled = false;
            testBtn.textContent = 'Test token';
          }
        }
      };
      if (connection.isOffline() && connection.canToggleOnline()) {
        Hub.confirmGoOnline(runTest, {
          title: 'Switch to Online mode to test token?',
          message:
            'Testing your token sends a request to api.github.com. Sensitive tool inputs and secrets stay local.',
        });
        return;
      }
      await runTest();
    };
    const clr = $('#gs-clear', el);
    if (clr)
      clr.onclick = () => {
        confirmDialog({
          title: 'Clear GitHub Gist credentials?',
          message: 'Removes your saved GitHub token from the secret vault and disconnects Gist sync.',
          confirmLabel: 'Clear',
          onConfirm: () => {
            this.disconnect();
            toast('Gist credentials cleared');
            if (onDone) onDone();
          },
        });
      };
  },
};
