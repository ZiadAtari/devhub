/* Keeps what you typed in a tool while you use another tool. Kept in memory only: a reload starts clean,
   and nothing typed here is written to storage.

   const save = keepFields(el, 'git', ['#g-scope', '#g-body']);   // restores the last values
   return save;                                                   // the tool's cleanup stores them */
const kept = new Map();

export function keepFields(el, key, selectors) {
  const old = kept.get(key) || {};
  // Values the tool filled in itself are not worth keeping: store them only once the user has typed.
  let dirty = kept.has(key);
  const touched = () => (dirty = true);
  el.addEventListener('input', touched);
  el.addEventListener('change', touched);
  for (const s of selectors) {
    const field = el.querySelector(s);
    if (field && old[s] != null) field.value = old[s];
  }
  return () => {
    el.removeEventListener('input', touched);
    el.removeEventListener('change', touched);
    if (!dirty) return;
    const next = {};
    for (const s of selectors) {
      const field = el.querySelector(s);
      if (field) next[s] = field.value;
    }
    kept.set(key, next);
  };
}

export const forgetFields = () => kept.clear();
