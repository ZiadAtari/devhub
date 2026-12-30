/* =============================================================================
   PROJECT SCOPE: which project this page shows, and which stored keys belong to
   a project. The first project ("main") keeps the key names DevHub has always
   used, so existing data never moves and older versions still read it. Every
   other project adds ":<id>" to those names.

   The id is fixed for the life of the page: switching projects reloads, so no
   timer, pending write or open tool can ever write into another project.
   ============================================================================= */
export const MAIN = 'main';
export const REGISTRY_KEY = 'devhub:projects';
const TAB_KEY = 'devhub:project';
const LAST_KEY = 'devhub:last-project';

// DevHub.store keys that belong to a project. Everything else is shared by all projects.
export const PROJECT_KEYS = [
  /^data$/,
  /^curl-envs$/,
  /^md-draft$/,
  /^regex-last$/,
  /^cidr-(last|list)$/,
  /^routes-base$/,
  /^tasks-(q|ui)$/,
  /^snip-sel$/,
  /^standup-(week|notes)$/,
  /^last-backup$/,
  /^backup-snooze$/,
  /^storage-dismissed$/,
  /^sync-(adapter|gist-cfg|rest-cfg)$/,
];
export const isProjectKey = k => PROJECT_KEYS.some(re => re.test(k));

export function readProjects() {
  let list = [];
  try {
    list = JSON.parse(localStorage.getItem(REGISTRY_KEY) || '[]');
  } catch (e) {}
  list = (Array.isArray(list) ? list : []).filter(p => p && /^[a-z0-9]{1,12}$/.test(p.id));
  const main = list.find(p => p.id === MAIN) || { id: MAIN, name: 'Main' };
  return [main, ...list.filter(p => p.id !== MAIN)];
}

export function writeProjects(list) {
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(list));
}

function initialProject() {
  let id = null;
  try {
    id = sessionStorage.getItem(TAB_KEY) || localStorage.getItem(LAST_KEY);
  } catch (e) {}
  return readProjects().some(p => p.id === id) ? id : MAIN;
}

let current = initialProject();
// With one project there is nothing to remember.
if (readProjects().length > 1) rememberProject(current);

export const projectId = () => current;
export const inProject = (name, id = current) => (id === MAIN ? name : `${name}:${id}`);

export function rememberProject(id) {
  try {
    sessionStorage.setItem(TAB_KEY, id);
    localStorage.setItem(LAST_KEY, id);
  } catch (e) {}
}

// Project ids end up in secret names, so they come from the secure generator.
export const randomId = length =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(length)), b => (b % 36).toString(36)).join('');

/** Tests only. */
export function _useProject(id) {
  current = id;
}
