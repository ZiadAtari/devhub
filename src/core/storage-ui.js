/* =============================================================================
   STORAGE UI: sidebar status, the "Data & about" dialog, startup banner,
   backups, and palette actions. Shared by every tool.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc, todayStr, relTime } from './util.js';
import { icon } from './icons.js';
import { toast, modal, download, pickFile } from './ui.js';
import { store, data, dataFile, parseDataFile } from './storage.js';
import { connection } from './connection.js';
import { VERSION, BUILD_DATE, REPO_URL, API_VERSION, BUILD } from './version.js';

export function exportBackup() {
  download(`devhub-backup-${todayStr()}.json`, data.serialize());
  store.set('last-backup', Date.now());
  toast('Backup downloaded');
  dataFile.changed();
}
export async function importBackup() {
  const f = await pickFile('.json,application/json');
  if (!f) return;
  let incoming;
  try {
    incoming = parseDataFile(f.text);
  } catch (e) {
    return toast(e.message, 'error');
  }
  if (!incoming) return toast('That file is empty', 'error');
  if (!confirm(`Replace your current data with the data in ${f.name}?\n\nTip: export a backup first if you're unsure.`))
    return;
  data.replace(Object.assign({}, incoming, { savedAt: Date.now() }), true);
  dataFile.queueWrite();
  toast('Imported ' + f.name);
}
export const lastBackup = () => store.get('last-backup', (data.get('tasks') || {}).lastBackup || null);

/* small status shown in the sidebar footer and the Tasks top bar */
export function statusHTML(compact) {
  const f = dataFile;
  if (f.status === 'linked')
    return `<span class="chip ok" title="Every change is written to ${esc(f.name)}">${icon('file', 13)}<span>${compact ? 'Saved to file' : esc(f.name)}</span></span>`;
  if (f.status === 'needs-permission')
    return `<button class="btn sm warn" data-storage="reconnect" title="The browser needs your OK to write to ${esc(f.name)} again">${icon('link', 14)}<span>Reconnect ${compact ? 'file' : esc(f.name)}</span></button>`;
  if (f.status === 'error')
    return `<button class="btn sm warn" data-storage="reconnect" title="${esc(f.lastError)}">${icon('alert', 14)}<span>File save failed: retry</span></button>`;
  return `<span class="chip" title="Saved in this browser's local storage only">${icon('db', 13)}<span>Browser storage</span></span>`;
}

/* Banner for Home when there's something to do about storage */
export function bannerHTML() {
  const f = dataFile;
  if (f.status === 'needs-permission')
    return `<div class="banner">${icon('link')}<span>Click to keep saving to <b>${esc(f.name)}</b>. Browsers ask again after a restart. Choose "Allow on every visit" if it's offered.</span><div class="spacer"></div><button class="btn sm primary" data-storage="reconnect">Reconnect</button></div>`;
  if (f.status === 'error')
    return `<div class="banner">${icon('alert')}<span>Could not save to <b>${esc(f.name)}</b>${f.lastError ? ': ' + esc(f.lastError) : ''}.</span><div class="spacer"></div><button class="btn sm" data-storage="reconnect">Retry</button><button class="btn sm" data-storage="open">Open another file…</button></div>`;
  if (f.status === 'none' && f.supported && data.isEmpty() && !store.get('storage-dismissed', false))
    return `<div class="banner">${icon('db')}<span><b>Where should DevHub keep your data?</b> A file you choose (in OneDrive, for example) survives cleared browser data and moves with you.</span><div class="spacer"></div>
      <button class="btn sm primary" data-storage="link">Create data file…</button><button class="btn sm" data-storage="open">Open existing file…</button><button class="btn sm ghost" data-storage="dismiss">Browser only</button></div>`;
  return '';
}

export function openDataDialog() {
  if (document.querySelector('.modal.about-dlg')) return; // already open (e.g. palette, then the version button)
  const m = modal({ cls: 'data-dlg about-dlg', label: 'Data and about' });
  const render = () => {
    const f = dataFile,
      lb = lastBackup();
    m.box.innerHTML = `<div class="dlg">
      <div class="dlg-head"><b>Data &amp; about</b><div class="spacer"></div><button class="btn ghost sm icon" data-close title="Close (Esc)">${icon('x')}</button></div>
      <div class="lbl">Where your data lives</div>
      <div class="row" style="gap:10px;flex-wrap:wrap">${statusHTML(false)}<span class="muted" style="font-size:13px">${
        f.status === 'none'
          ? 'Only in this browser. Clearing browser data deletes it.'
          : 'Also kept in this browser, so it still works if the file is unavailable.'
      }</span></div>
      <div class="dlg-actions">
        ${
          f.supported
            ? f.status === 'none'
              ? `<button class="btn" data-storage="link">${icon('link', 14)} Save to a file…</button><button class="btn" data-storage="open">${icon('file', 14)} Open existing data file…</button>`
              : `<button class="btn" data-storage="open">${icon('file', 14)} Switch to another file…</button><button class="btn ghost" data-storage="unlink">${icon('unlink', 14)} Unlink</button>`
            : `<div class="msg">Saving straight to a file needs Chrome or Edge. Use Export backup instead.</div>`
        }
      </div>
      <div class="dlg-actions">
        <button class="btn" data-storage="export">${icon('download', 14)} Export backup</button>
        <button class="btn" data-storage="import">${icon('upload', 14)} Import backup…</button>
        <span class="faint" style="font-size:12.5px">${lb ? 'Last backup ' + esc(relTime(lb)) : 'No backup yet'}</span>
      </div>
      <div class="lbl" style="margin-top:18px">About</div>
      <div class="kv"><div class="k">Version</div><div class="v">${esc(VERSION)} (API v${API_VERSION})</div><span></span>
        ${BUILD_DATE ? `<div class="k">Built</div><div class="v">${esc(BUILD_DATE)}</div><span></span>` : ''}
        <div class="k">Build</div><div class="v">${esc(BUILD.preset || 'dev')} · ${Hub.tools.length - 1} tools · ${connection.isOffline() ? 'Offline' : 'Online'} (${esc(connection.buildMode())} build)</div><span></span></div>
      <div class="dlg-actions"><button class="btn sm" id="st-cust">${icon('sliders', 14)} Customize themes, tools &amp; sync…</button></div>
      <p class="muted" style="font-size:13px;line-height:1.55;margin:12px 0 0">To update, download the newest <span class="mono">DevHub.html</span>${REPO_URL ? ` from <a href="${esc(REPO_URL)}/releases/latest" target="_blank" rel="noopener noreferrer">Releases</a>` : ''} and save it over this one, keeping the same name and folder. Your data file is separate, so nothing is lost.</p>
    </div>`;
    const cb = $('#st-cust', m.box);
    if (cb)
      cb.onclick = () => {
        m.close();
        if (Hub.openCustomize) Hub.openCustomize('tools');
      };
  };
  render();
  const off = dataFile.onChange(render);
  const prevClose = m.close;
  m.close = () => {
    off();
    prevClose();
  };
  return m;
}

const ACTIONS = {
  reconnect: () => dataFile.reconnect(),
  link: () => dataFile.link(),
  open: () => dataFile.openExisting(),
  unlink: () => dataFile.unlink(),
  export: exportBackup,
  import: importBackup,
  dismiss: () => {
    store.set('storage-dismissed', true);
    Hub.reload();
  },
  about: openDataDialog,
};
// Any element with data-storage="<action>" runs that action.
document.addEventListener('click', e => {
  const b = e.target.closest('[data-storage]');
  if (!b) return;
  const fn = ACTIONS[b.dataset.storage];
  if (fn) {
    e.preventDefault();
    fn();
  }
});

export function initStorageUI() {
  const foot = $('#storage-status'),
    ver = $('#version');
  const paint = () => {
    if (foot) foot.innerHTML = statusHTML(true);
  };
  ver.textContent = 'v' + VERSION;
  paint();
  dataFile.onChange(paint);
  // Home shows the banner; re-render it when the status changes.
  dataFile.onChange(() => {
    if (Hub.current() === 'home') Hub.reload();
  });
  data.on('*', ({ external }) => {
    if (external && Hub.current() === 'home') Hub.reload();
  });
  Hub.paletteSources.push(() => [
    {
      section: 'Actions',
      label: 'Data & about',
      icon: 'db',
      kw: 'storage file save version update backup',
      run: openDataDialog,
    },
    { section: 'Actions', label: 'Export full backup', icon: 'download', kw: 'backup save json', run: exportBackup },
    ...(dataFile.supported && dataFile.status === 'none'
      ? [
          {
            section: 'Actions',
            label: 'Save data to a file…',
            icon: 'link',
            kw: 'storage file onedrive',
            run: () => dataFile.link(),
          },
        ]
      : []),
  ]);
  dataFile.init();
}
