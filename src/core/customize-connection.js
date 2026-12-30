/* Customize > Connection & Backups section renderer. */
import Hub from './hub.js';
import { $, esc, relTime } from './util.js';
import { icon } from './icons.js';
import { toast } from './ui.js';
import { VERSION, REPO_URL } from './version.js';
import { connection } from './connection.js';
import { statusHTML, exportBackup, importBackup, lastBackup } from './storage-ui.js';
import { dataFile } from './storage.js';
import { projectId, readProjects } from './project-scope.js';

export function renderConnectionSection(body, { rerender, getState }) {
  const st = getState();
  const isOff = connection.isOffline(),
    canToggle = connection.canToggleOnline(),
    buildMode = connection.buildMode(),
    hosts = connection.allowedHosts(),
    adapters = connection.listAdapters(),
    activeId = connection.activeAdapterId(),
    activeAdapter = connection.activeAdapter(),
    f = dataFile,
    lb = lastBackup();
  const renderCard = a => {
    const isAct = a.id === activeId,
      lbl = typeof a.statusLabel === 'function' ? a.statusLabel() : '',
      cfgLbl = st.openAdapterCfg === a.id ? 'Close' : a.status() === 'connected' ? 'Configure' : 'Set up';
    return `<div class="panel cust-adapter${isAct ? ' on' : ''}"><div class="row"><b>${esc(a.name)}</b>${isAct ? '<span class="chip ok">Active</span>' : ''}${lbl ? `<span class="faint" style="font-size:12px">${esc(lbl)}</span>` : ''}<div class="spacer"></div><button class="btn sm" data-ad-cfg="${esc(a.id)}">${cfgLbl}</button>${!isAct && a.status() === 'connected' ? `<button class="btn sm" data-ad-use="${esc(a.id)}">Use</button>` : ''}</div><div class="cust-ad-cfg" data-ad-host="${esc(a.id)}"></div></div>`;
  };
  const remotePrimary = adapters.filter(a => a.id === 'gist'),
    advAdapters = adapters.filter(a => a.id !== 'file' && a.id !== 'gist');
  body.innerHTML = `${readProjects().length > 1 ? `<p class="muted">Sync and data file settings below are for the project <b>${esc(readProjects().find(p => p.id === projectId()).name)}</b>.</p>` : ''}<div class="cust-net-card${isOff ? '' : ' online'}"><div class="cust-net-ic">${icon(isOff ? 'shield' : buildMode === 'allowlist' ? 'wifi' : 'cloud', 17)}</div><div class="cust-net-meta"><b>${!canToggle ? 'Locked offline' : isOff ? 'Offline mode' : 'Online mode'}</b><div class="muted">${!canToggle ? 'Network access disabled.' : isOff ? 'Outbound requests blocked.' : 'Cloud sync allowed.'}</div></div><div class="row" style="gap:8px;flex:none">${!isOff && activeAdapter?.kind === 'remote' && activeAdapter.status() === 'connected' ? `<button class="btn sm" id="cu-sync-now">${icon('refresh', 13)} Sync</button>` : ''}${canToggle ? `<button type="button" role="switch" aria-checked="${!isOff}" class="cust-switch${!isOff ? ' on' : ''}" id="cu-net-toggle"><span class="cust-switch-track"><span class="cust-switch-thumb"></span></span><span>${isOff ? 'Offline' : 'Online'}</span></button>` : '<span class="chip">Locked</span>'}</div></div><section class="settings-sec"><div class="settings-sec-head"><h3>Where your data lives</h3>${statusHTML(false)}</div><div class="panel" style="padding:12px 14px;margin-bottom:0"><div class="row" style="gap:8px;flex-wrap:wrap">${f.supported ? (f.status === 'none' ? `<button class="btn sm" data-storage="link">${icon('link', 13)} Create file…</button><button class="btn sm" data-storage="open">${icon('file', 13)} Open file…</button>` : `<button class="btn sm" data-storage="open">${icon('file', 13)} Switch…</button><button class="btn sm ghost" data-storage="unlink">Unlink</button>`) : '<span class="muted" style="font-size:12.5px">Direct file link needs Chrome or Edge.</span>'}<div class="spacer"></div><button class="btn sm" id="cu-bk-exp">${icon('download', 13)} Export backup</button><button class="btn sm" id="cu-bk-imp">${icon('upload', 13)} Import…</button></div><div class="faint" style="font-size:12px;margin-top:8px">Backup: tasks, notes, snippets &amp; packs · ${lb ? 'Last backup ' + esc(relTime(lb)) : 'No backup yet'}</div></div></section>${remotePrimary.length ? `<section class="settings-sec"><div class="settings-sec-head"><h3>Cloud Sync</h3></div>${remotePrimary.map(renderCard).join('')}</section>` : ''}<button type="button" class="btn ghost sm cust-adv-btn" id="cu-adv-toggle" aria-expanded="${st.advancedSyncOpen}">${icon('sliders', 13)} <span>${st.advancedSyncOpen ? 'Hide' : 'Show'} advanced</span></button>${st.advancedSyncOpen ? `<div class="cust-adv-body">${advAdapters.map(renderCard).join('')}<div class="panel cust-tech"><div class="kv" style="grid-template-columns:120px 1fr;gap:6px 12px"><div class="k">Network guard</div><div class="v">${connection.isNetworkGuarded() ? 'Active' : 'Off'}</div><div class="k">Build policy</div><div class="v">${esc(buildMode)}</div>${buildMode === 'allowlist' ? `<div class="k">Allowed hosts</div><div class="v">${esc(hosts.join(', ') || 'none')}</div>` : ''}</div></div></div>` : ''}<div class="settings-about"><span>v${esc(VERSION)} · ${esc(Hub.build?.preset || 'dev')} · ${Hub.tools.length - 1} tools</span>${REPO_URL ? `<a href="${esc(REPO_URL)}/releases/latest" target="_blank" rel="noopener noreferrer">Releases</a>` : ''}</div>`;

  body.onclick = e => {
    const t = e.target;
    if (t.closest('#cu-net-toggle')) {
      Hub.toggleOnlineWithConfirm(() => rerender());
      return;
    }
    if (t.closest('#cu-adv-toggle')) {
      st.advancedSyncOpen = !st.advancedSyncOpen;
      return rerender();
    }
    if (t.closest('#cu-sync-now')) return connection.syncNow(true);
    if (t.closest('#cu-bk-exp')) return exportBackup();
    if (t.closest('#cu-bk-imp')) return importBackup();
    const use = t.closest('[data-ad-use]');
    if (use) {
      const id = use.dataset.adUse;
      const a = connection.getAdapter(id);
      const finishUse = () => {
        connection.setActiveAdapter(id);
        toast('Active sync: ' + (a?.name || id));
        rerender();
      };
      if (a?.kind === 'remote' && connection.isOffline() && connection.canToggleOnline()) {
        Hub.confirmGoOnline(finishUse, {
          title: 'Switch to Online mode?',
          message: `Activating ${a.name} requires Online mode so DevHub can sync with your configured endpoint. Sensitive tool inputs stay local and are never sent automatically.`,
          confirmLabel: 'Go Online & use',
          notify: false,
        });
        return;
      }
      return finishUse();
    }
    const cfg = t.closest('[data-ad-cfg]');
    if (cfg) {
      const id = cfg.dataset.adCfg;
      st.openAdapterCfg = st.openAdapterCfg === id ? null : id;
      if (st.openAdapterCfg && id !== 'file' && id !== 'gist') st.advancedSyncOpen = true;
      rerender();
    }
  };
  if (st.openAdapterCfg) {
    const a = connection.getAdapter(st.openAdapterCfg);
    const host = $(`[data-ad-host="${CSS.escape(st.openAdapterCfg)}"]`, body);
    a?.configure?.(host, {
      onDone: () => {
        st.openAdapterCfg = null;
        rerender();
      },
    });
  }
}
