/* =============================================================================
   SYNC: bring this browser and one other copy (a linked file, a Gist, a server)
   in step. Every way of syncing goes through reconcile(), which keeps to these
   rules:
     1. Read the other copy before writing to it.
     2. Never overwrite a copy that cannot be read.
     3. Compare contents, not timestamps (a hand edit keeps its timestamp).
     4. Without a common base, combine both copies. Nothing is deleted.
     5. Never combine two different projects without asking.
     6. One sync at a time, across all tabs.
   No DOM and no storage of its own: the caller says how to read and write.
   ============================================================================= */
import { mergeDocs } from './merge.js';
import { projectId, readProjects, writeProjects } from './project-scope.js';

// JSON with sorted keys, so that the same content always compares equal.
export const stable = v =>
  JSON.stringify(v, (k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map(key => [key, x[key]]),
        )
      : x,
  );

let queue = Promise.resolve();
export function withSyncLock(fn) {
  const locked = () => (globalThis.navigator?.locks ? globalThis.navigator.locks.request('devhub-sync', fn) : fn());
  const result = queue.then(locked);
  queue = result.catch(() => {});
  return result;
}

// The other copy says which project it holds. Ours learns it the first time.
async function checkProject(remote, name, ask) {
  if (!remote.project) return;
  const list = readProjects();
  const mine = list.find(p => p.id === projectId());
  if (mine.sid === remote.project.id) return;
  const theirs = String(remote.project.name || 'another project').slice(0, 60);
  // Already another project here: combining would put the same data in two projects.
  const other = list.find(p => p !== mine && p.sid === remote.project.id);
  if (other) throw new Error(`${name} belongs to the project "${other.name}". Nothing was changed.`);
  const ok =
    !mine.sid ||
    (ask &&
      (await ask({
        title: 'Combine two projects?',
        message: `${name} holds the project "${theirs}", not a copy of "${mine.name}" made here. Combine it with "${mine.name}"?`,
        confirmLabel: 'Combine',
      })));
  if (!ok) throw new Error(`${name} holds the project "${theirs}". Nothing was changed.`);
  writeProjects(list.map(p => (p === mine ? { ...p, sid: remote.project.id } : p)));
}

/**
 * options: data, name, ask(dialog) -> boolean (only when the user can answer), read() -> text|null, write(text), getBase(), setBase(doc), parse(text).
 * Resolves { action: 'none' | 'same' | 'pushed' | 'pulled' | 'merged', notes: [] }.
 */
export function reconcile({ data, name, ask, read, write, getBase, setBase, parse }) {
  return withSyncLock(async () => {
    await data.ready;
    const text = await read();
    let remote;
    try {
      remote = text == null ? null : parse(text);
    } catch (e) {
      throw new Error(`${e.message}. ${name} was not changed.`);
    }
    const push = async () => {
      const out = data.serialize({ stamp: true });
      await write(out);
      await setBase(parse(out));
    };
    if (!remote) {
      if (data.isEmpty()) return { action: 'none', notes: [] };
      await push();
      return { action: 'pushed', notes: [] };
    }
    await checkProject(remote, name, ask);
    const base = await getBase();
    // From here to the change of data.doc there is no await, so an edit made meanwhile cannot be lost.
    const local = data.doc;
    const equal = (a, b) => stable(a || {}) === stable(b || {});
    if (equal(remote.items, local.items)) {
      await setBase(remote);
      return { action: 'same', notes: [] };
    }
    if (base && equal(remote.items, base.items)) {
      await push();
      return { action: 'pushed', notes: [] };
    }
    if (data.isEmpty() || (base && equal(local.items, base.items))) {
      data.replace(remote);
      await setBase(remote);
      return { action: 'pulled', notes: [] };
    }
    const merged = mergeDocs(base, local, remote);
    data.replace({ savedAt: merged.savedAt, items: merged.items });
    await push();
    return { action: 'merged', notes: merged.notes };
  });
}
