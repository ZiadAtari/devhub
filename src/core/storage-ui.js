/* =============================================================================
   STORAGE UI: sidebar status, the "Data & about" dialog, startup banner,
   backups, and palette actions. Shared by every tool.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc, todayStr } from './util.js';
import { icon } from './icons.js';
import { toast, modal, download, pickFile, confirmDialog } from './ui.js';
import { store, data, dataFile, parseDataFile, SHARED_DATA } from './storage.js';
import { themes } from './themes.js';
import { connection } from './connection.js';
import { MAIN, projectId, readProjects } from './project-scope.js';
import { VERSION } from './version.js';

export async function exportBackup() {
  const packs = await themes.exportAllCustomPacks();
  download(`devhub-backup-${todayStr()}.json`, data.serialize({ packs, shared: true }));
  store.set('last-backup', Date.now());
  toast('Backup downloaded');
  dataFile.changed();
}
// A wrong type would be saved and then break the tool that reads it.
export function backupProblem(items) {
  const obj = v => v != null && typeof v === 'object' && !Array.isArray(v);
  if (!obj(items)) return 'it holds no data';
  if ('tasks' in items && !(obj(items.tasks) && Array.isArray(items.tasks.tasks) && items.tasks.tasks.every(obj)))
    return 'the tickets are not a list';
  if ('notes' in items && !obj(items.notes)) return 'the notes are not in the expected form';
  if ('snippets' in items && !(obj(items.snippets) && Array.isArray(items.snippets.items)))
    return 'the snippets are not a list';
  return '';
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
  const problem = backupProblem(incoming.items);
  if (problem) return toast(`That backup is damaged: ${problem}`, 'error');
  const parts = [];
  const taskCount = incoming.items?.tasks?.tasks?.length || 0;
  const noteCount = incoming.items?.notes ? Object.keys(incoming.items.notes).length : 0;
  const snipCount = incoming.items?.snippets?.items?.length || 0;
  const packCount = Array.isArray(incoming.packs) ? incoming.packs.length : 0;
  if (taskCount) parts.push(`${taskCount} ticket${taskCount === 1 ? '' : 's'}`);
  if (noteCount) parts.push(`${noteCount} daily note${noteCount === 1 ? '' : 's'}`);
  if (snipCount) parts.push(`${snipCount} snippet${snipCount === 1 ? '' : 's'}`);
  if (packCount) parts.push(`${packCount} style pack${packCount === 1 ? '' : 's'}`);
  const summary = parts.length ? parts.join(', ') : 'saved data';
  const project = readProjects();
  const into = project.length > 1 ? ` into the project "${project.find(p => p.id === projectId()).name}"` : '';
  confirmDialog({
    title: 'Import backup?',
    message: `Import ${f.name} (${summary})${into}? Each kind of data in the file (tickets, notes, snippets) replaces what you have. Kinds that are not in the file stay. You can Undo right after importing.`,
    confirmLabel: 'Import backup',
    onConfirm: () => {
      const prevDoc = JSON.parse(JSON.stringify(data.doc));
      // custom tools are shared by all projects, so they are not this project's to replace
      const shared = {},
        prevShared = {},
        items = { ...incoming.items };
      if (projectId() !== MAIN)
        SHARED_DATA.forEach(k => {
          if (!(k in items)) return;
          shared[k] = items[k];
          prevShared[k] = data.get(k, { items: [] });
          delete items[k];
        });
      const prevCustomPackIds = new Set(themes.list().map(t => t.id));
      data.replace(Object.assign({}, incoming, { items, savedAt: Date.now() }), true);
      Object.entries(shared).forEach(([k, v]) => data.set(k, v));
      connection.queueRemotePush();
      let restoredPacks = 0;
      const addedPackIds = [];
      if (Array.isArray(incoming.packs)) {
        for (const p of incoming.packs) {
          try {
            const imported = themes.importTheme(p, false, { trustCustomCss: false });
            if (imported?.id && !prevCustomPackIds.has(imported.id)) addedPackIds.push(imported.id);
            restoredPacks++;
          } catch (e) {}
        }
      }
      dataFile.queueWrite();
      toast(
        restoredPacks
          ? `Imported ${f.name} (${restoredPacks} style pack${restoredPacks === 1 ? '' : 's'})`
          : 'Imported ' + f.name,
        null,
        {
          action: {
            label: 'Undo',
            run: () => {
              data.replace(prevDoc, false);
              Object.entries(prevShared).forEach(([k, v]) => data.set(k, v));
              connection.queueRemotePush();
              for (const id of addedPackIds) {
                try {
                  themes.removeCustom(id);
                } catch (e) {}
              }
              dataFile.queueWrite();
              toast('Backup import undone');
            },
          },
        },
      );
    },
  });
}
export const lastBackup = () => store.get('last-backup', (data.get('tasks') || {}).lastBackup || null);

/* small status shown in the sidebar footer and the Tasks top bar */
export function statusHTML(compact) {
  const f = dataFile;
  if (f.status === 'linked') {
    return compact
      ? `<button type="button" class="chip ok is-link" data-storage="about" title="Saving to ${esc(f.name)}" aria-label="Storage: File linked (${esc(f.name)}). Open storage settings">${icon('file', 13)}<span>File linked</span></button>`
      : `<span class="chip ok" title="Saving to ${esc(f.name)}">${icon('file', 13)}<span>${esc(f.name)}</span></span>`;
  }
  if (f.status === 'needs-permission')
    return `<button type="button" class="btn sm warn" data-storage="reconnect" title="Click to reconnect ${esc(f.name)}">${icon('link', 14)}<span>Reconnect ${compact ? 'file' : esc(f.name)}</span></button>`;
  if (f.status === 'error')
    return `<button type="button" class="btn sm warn" data-storage="reconnect" title="${esc(f.lastError)}">${icon('alert', 14)}<span>File save failed</span></button>`;
  return compact
    ? `<button type="button" class="chip is-link" data-storage="about" title="Stored in this browser only" aria-label="Storage: Local browser storage. Open storage settings">${icon('db', 13)}<span>Local</span></button>`
    : `<span class="chip" title="Stored in this browser only">${icon('db', 13)}<span>Browser storage</span></span>`;
}

/* Banner for Home when there's something to do about storage */
export function bannerHTML() {
  const f = dataFile;
  if (f.status === 'needs-permission')
    return `<div class="banner">${icon('link')}<span>Reconnect <b>${esc(f.name)}</b> to resume local file sync.</span><div class="spacer"></div><button class="btn sm primary" data-storage="reconnect">Reconnect</button></div>`;
  if (f.status === 'error')
    return `<div class="banner">${icon('alert')}<span>Save failed for <b>${esc(f.name)}</b>${f.lastError ? ': ' + esc(f.lastError) : ''}.</span><div class="spacer"></div><button class="btn sm" data-storage="reconnect">Retry</button><button class="btn sm" data-storage="open">Open file…</button></div>`;
  if (f.status === 'none' && f.supported && data.isEmpty() && !store.get('storage-dismissed', false))
    return `<div class="banner banner-info">${icon('db')}<span>Save data to a local JSON file or keep it in this browser.</span><div class="spacer"></div>
      <button class="btn sm" data-storage="link">Create file…</button><button class="btn sm" data-storage="open">Open file…</button><button class="btn sm ghost" data-storage="dismiss">Browser only</button></div>`;
  return '';
}

export function openDataDialog() {
  if (Hub.openCustomize) return Hub.openCustomize('connection');
  if (document.querySelector('.modal.about-dlg')) return;
  const m = modal({ cls: 'data-dlg about-dlg', label: 'Data and about' });
  m.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>Where your data lives</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close (Esc)" aria-label="Close">${icon('x')}</button></div><div class="row">${statusHTML(false)}</div></div>`;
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
