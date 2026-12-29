/* =============================================================================
   PROJECTS: several separate workspaces in one DevHub. Each has its own tickets,
   notes, snippets, data file and sync; custom tools and setup are shared.
   This module holds the list, the switch, the sidebar button and the dialog.
   Where each piece of data lives: core/project-scope.js.
   ============================================================================= */
import Hub from './hub.js';
import { $, esc } from './util.js';
import { icon } from './icons.js';
import { toast, modal, promptDialog, confirmDialog } from './ui.js';
import { store, idb, data, dataFile } from './storage.js';
import { connection } from './connection.js';
import { vault } from './vault.js';
import {
  MAIN,
  REGISTRY_KEY,
  projectId,
  readProjects,
  writeProjects,
  inProject,
  isProjectKey,
  rememberProject,
} from './project-scope.js';

export const COLOURS = ['#6b8afd', '#3fb68b', '#e0a43a', '#e0616f', '#a678de', '#3fb3c9'];
const NAME_MAX = 40;
const colourOf = p => (COLOURS.includes(p.colour) ? p.colour : COLOURS[0]);
const clean = name =>
  String(name || '')
    .trim()
    .slice(0, NAME_MAX);

export const currentProject = () => readProjects().find(p => p.id === projectId()) || readProjects()[0];

function nameProblem(name, exceptId) {
  if (!name) return 'Enter a name';
  if (readProjects().some(p => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase()))
    return `There is already a project "${name}"`;
  return '';
}

export function createProject(name) {
  name = clean(name);
  const problem = nameProblem(name);
  if (problem) throw new Error(problem);
  const list = readProjects();
  const id = Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);
  const project = { id, name, colour: COLOURS[list.length % COLOURS.length] };
  writeProjects([...list, project]);
  return project;
}

export function updateProject(id, patch) {
  if (patch.name !== undefined) {
    patch = { ...patch, name: clean(patch.name) };
    const problem = nameProblem(patch.name, id);
    if (problem) throw new Error(problem);
  }
  writeProjects(readProjects().map(p => (p.id === id ? { ...p, ...patch, id } : p)));
  paintSwitcher();
}

// Writing is finished first, then the page starts again in the other project.
function reload(id) {
  rememberProject(id);
  const tool = (location.hash.split('/')[1] || 'home').trim();
  history.replaceState(null, '', '#/' + tool);
  location.reload();
}

export async function switchProject(id) {
  if (id === projectId() || !readProjects().some(p => p.id === id)) return;
  // Ask for access to the target's data file now, while the click still counts as permission to ask.
  try {
    const handle = await idb.get(inProject('dataFile', id));
    if (handle && (await handle.queryPermission({ mode: 'readwrite' })) === 'prompt')
      await handle.requestPermission({ mode: 'readwrite' });
  } catch (e) {}
  data.flush();
  if (store.unsaved.size) return toast('Some changes are not saved yet, so DevHub stayed in this project.', 'error');
  // Waiting file and server writes finish first. A slow server must not block the switch: what it did not get
  // is still different from the sync base, so it goes the next time this project opens.
  await Promise.race([
    Promise.all([dataFile.flush(), connection.flush()]).catch(() => {}),
    new Promise(res => setTimeout(res, 4000)),
  ]);
  reload(id);
}

/** Removes a project's data from this browser. Its data file and server copy are not touched. */
export async function deleteProject(id) {
  if (id === MAIN || !readProjects().some(p => p.id === id)) return false;
  const current = id === projectId();
  if (current) data.dead = true;
  writeProjects(readProjects().filter(p => p.id !== id));
  const suffix = ':' + id;
  for (const full of Object.keys(localStorage)) {
    if (!full.startsWith(store.ns)) continue;
    const k = full.slice(store.ns.length);
    const unreadable = k.startsWith('data' + suffix + '-unreadable-');
    if (unreadable || (k.endsWith(suffix) && isProjectKey(k.slice(0, -suffix.length)))) localStorage.removeItem(full);
  }
  try {
    for (const key of await idb.keys()) {
      const k = String(key);
      if (
        (k.endsWith(suffix) && /^(dataFile|dataBase|remoteBase:\w+):/.test(k)) ||
        k.includes(`${suffix}/`) // what custom tools saved: tool/<id>:<project>/...
      )
        await idb.del(key);
    }
  } catch (e) {}
  for (const secret of ['devhub-gist-token', 'devhub-sync-auth']) await vault.remove(`${secret}-${id}`).catch(() => {});
  if (current) reload(MAIN);
  return true;
}

/* ---- sidebar button and dialog ---- */
function paintSwitcher() {
  const btn = $('#project-switch');
  if (!btn) return;
  const p = currentProject();
  btn.innerHTML = `<i class="proj-dot" style="--proj:${colourOf(p)}"></i><span class="proj-name">${esc(p.name)}</span>`;
  btn.title = `Project: ${p.name}. Switch or manage projects`;
  btn.setAttribute('aria-label', btn.title);
}

export function openProjects() {
  if (document.querySelector('.modal.proj-dlg')) return;
  const m = modal({ cls: 'data-dlg proj-dlg', label: 'Projects' });
  const draw = () => {
    const rows = readProjects()
      .map(p => {
        const on = p.id === projectId();
        return `<div class="proj-row" data-id="${esc(p.id)}">
          <button type="button" class="proj-dot" style="--proj:${colourOf(p)}" data-p="colour" title="Change colour" aria-label="Change the colour of ${esc(p.name)}"></button>
          <b class="proj-name">${esc(p.name)}</b>
          ${on ? '<span class="chip ok">Open</span>' : '<button type="button" class="btn sm" data-p="switch">Switch</button>'}
          <button type="button" class="btn sm ghost" data-p="rename">Rename</button>
          ${p.id === MAIN ? '' : `<button type="button" class="btn sm ghost icon danger" data-p="delete" title="Delete project" aria-label="Delete ${esc(p.name)}">${icon('trash', 14)}</button>`}
        </div>`;
      })
      .join('');
    m.box.innerHTML = `<div class="dlg"><div class="dlg-head"><b>Projects</b><div class="spacer"></div><button type="button" class="btn ghost sm icon" data-close title="Close (Esc)" aria-label="Close">${icon('x')}</button></div>
      <p class="muted" style="margin:0">Each project has its own tickets, notes, snippets, data file and sync. Custom tools, themes and secrets are shared.</p>
      <div class="proj-list">${rows}</div>
      <div class="dlg-actions"><div class="spacer"></div><button type="button" class="btn sm primary" data-p="new">${icon('plus', 14)} New project</button></div></div>`;
  };
  const ask = (title, value, confirmLabel, run) =>
    promptDialog({
      title,
      value,
      confirmLabel,
      onConfirm: v => {
        try {
          run(v);
        } catch (e) {
          toast(e.message, 'error');
        }
      },
    });
  m.box.addEventListener('click', e => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    const id = b.closest('[data-id]')?.dataset.id;
    const p = readProjects().find(x => x.id === id);
    const act = b.dataset.p;
    if (act === 'switch') switchProject(id);
    else if (act === 'colour') {
      updateProject(id, { colour: COLOURS[(COLOURS.indexOf(colourOf(p)) + 1) % COLOURS.length] });
      draw();
    } else if (act === 'rename')
      ask('Rename project', p.name, 'Rename', name => {
        updateProject(id, { name });
        draw();
      });
    else if (act === 'new') ask('New project', '', 'Create and open', name => switchProject(createProject(name).id));
    else if (act === 'delete')
      confirmDialog({
        title: `Delete "${p.name}"?`,
        message:
          'Its tickets, notes, snippets and sync settings are removed from this browser. A linked data file or server copy is not deleted. This cannot be undone.',
        confirmLabel: 'Delete project',
        onConfirm: async () => {
          await deleteProject(id);
          draw();
        },
      });
  });
  draw();
}

export function initProjects() {
  const btn = $('#project-switch');
  if (btn) btn.addEventListener('click', openProjects);
  paintSwitcher();
  Hub.paletteSources.push(() => [
    ...readProjects()
      .filter(p => p.id !== projectId())
      .map(p => ({
        section: 'Projects',
        label: `Switch to ${p.name}`,
        icon: 'db',
        kw: 'project workspace switch',
        run: () => switchProject(p.id),
      })),
    { section: 'Projects', label: 'Manage projects', icon: 'db', kw: 'project workspace new', run: openProjects },
  ]);
  // Another tab changed the list.
  window.addEventListener('storage', e => {
    if (e.key !== REGISTRY_KEY) return;
    if (!readProjects().some(p => p.id === projectId())) {
      data.dead = true;
      reload(MAIN);
    } else paintSwitcher();
  });
}
