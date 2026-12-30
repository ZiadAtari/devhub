/* =============================================================================
   MERGE: combine two copies of DevHub's data that both changed since they were
   last in sync (for example the same data file edited on two PCs).

   Three-way: `base` is the copy both sides started from. For each data key:
     - changed on one side only: that side's value is kept
     - changed on both sides: lists of items with an `id` (tickets, snippets) are
       merged item by item; anything else keeps the newer side's value.
   Items work the same way: an edit on one side wins, an item deleted on one side
   and untouched on the other is deleted, and an item edited on both sides keeps
   the newer edit plus both sides' notes. Two tickets created with the same id on
   different machines both survive: ours gets the next free id.
   Pure: no DOM, no storage.
   ============================================================================= */

// Key order does not matter: a tool may rebuild an object with the same content.
const sorted = (k, x) =>
  x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(
        Object.keys(x)
          .sort()
          .map(key => [key, x[key]]),
      )
    : x;
const same = (a, b) => a === b || JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
const byId = list => new Map((Array.isArray(list) ? list : []).filter(x => x && x.id != null).map(x => [x.id, x]));
const newer = (a, b) => ((+b.updated || 0) > (+a.updated || 0) ? b : a);

// Items with `id`, merged item by item. `both(o, t)` resolves an item edited on both sides.
// `clash(o, t)` handles an id that is new on both sides with different content; it returns
// the items to keep. Order: ours first, then items only theirs has.
export function mergeItems(base, ours, theirs, both = newer, clash) {
  const B = byId(base),
    O = byId(ours),
    T = byId(theirs);
  const ids = [...new Set([...O.keys(), ...T.keys()])];
  const out = [];
  for (const id of ids) {
    const b = B.get(id),
      o = O.get(id),
      t = T.get(id);
    if (o && t) {
      if (same(o, t) || same(t, b)) out.push(o);
      else if (same(o, b)) out.push(t);
      else if (!b && clash) out.push(...clash(o, t));
      else out.push(...[both(o, t, b)].flat());
    } else if (o) {
      if (!(b && same(o, b))) out.push(o); // deleted on their side and untouched here: drop
    } else if (t) {
      if (!(b && same(t, b))) out.push(t);
    }
  }
  return out;
}

const unionBy = (key, ...lists) => {
  const seen = new Map();
  lists.forEach(l => (Array.isArray(l) ? l : []).forEach(x => seen.has(key(x)) || seen.set(key(x), x)));
  return [...seen.values()];
};
const logKey = e => (e && e.id) || JSON.stringify([e && e.at, e && e.kind, e && e.text]);

// A ticket edited on both sides: the newer edit's fields, with both sides' notes, history and context.
export function mergeTicket(o, t, b) {
  const w = newer(o, t),
    l = w === o ? t : o;
  // Both sides rewrote the description: the older text is kept as a note.
  const lost =
    l.desc && l.desc !== w.desc && (!b || (l.desc !== b.desc && w.desc !== b.desc))
      ? [{ at: +l.updated || 0, kind: 'note', text: 'Description from the other copy:\n\n' + l.desc }]
      : [];
  return {
    ...w,
    log: unionBy(logKey, o.log, t.log, lost).sort((a, b) => (+a.at || 0) - (+b.at || 0)),
    resources: unionBy(r => r.id || r.value, w.resources, o.resources, t.resources),
    time: Math.max(+o.time || 0, +t.time || 0),
  };
}

const idNum = (id, prefix) => {
  const escRe = String(prefix || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('^' + escRe + '-(\\d+)$').exec(String(id || ''));
  return m ? +m[1] : 0;
};

export function mergeTasks(base, ours, theirs, notes = []) {
  base = base || {};
  const prefix = ours.prefix || theirs.prefix || 'T';
  let seq = Math.max(+ours.seq || 0, +theirs.seq || 0);
  [ours, theirs].forEach(s => (s.tasks || []).forEach(t => (seq = Math.max(seq, idNum(t.id, prefix)))));
  const tasks = mergeItems(base.tasks, ours.tasks, theirs.tasks, mergeTicket, (o, t) => {
    // Without a base, one ticket that both copies hold is not two new tickets.
    if (o.created && o.created === t.created) return [mergeTicket(o, t)];
    const id = `${prefix}-${++seq}`;
    notes.push(`${o.id} was created on both copies, so this copy's ${o.id} is now ${id}`);
    return [t, { ...o, id }];
  });
  let columns;
  if (Array.isArray(ours.columns) || Array.isArray(theirs.columns)) {
    if (same(ours.columns, theirs.columns) || same(theirs.columns, base.columns)) columns = ours.columns;
    else if (same(ours.columns, base.columns)) columns = theirs.columns;
    else {
      const theirsNewer = (+theirs.savedAt || 0) > (+ours.savedAt || 0);
      // The order comes from the side that reordered the shared columns (the newer one if both did).
      const B = [...byId(base.columns).keys()];
      const moved = list => {
        const ids = [...byId(list).keys()];
        return String(ids.filter(id => B.includes(id))) !== String(B.filter(id => ids.includes(id)));
      };
      const flip = moved(theirs.columns) && (theirsNewer || !moved(ours.columns));
      const sides = flip ? [theirs.columns, ours.columns] : [ours.columns, theirs.columns];
      columns = mergeItems(base.columns, ...sides, (x, y) => (flip === theirsNewer ? x : y));
    }
  }
  const out = {
    ...theirs,
    ...ours,
    seq,
    tasks,
    active: ours.active || null,
    savedAt: Math.max(+ours.savedAt || 0, +theirs.savedAt || 0),
  };
  if (columns !== undefined) out.columns = columns;
  return out;
}

// A value shaped like { items: [{ id }] } (Snippets) or a bare array of { id } objects.
const isIdItemArray = arr => Array.isArray(arr) && arr.every(x => x && typeof x === 'object' && x.id != null);
const isItemList = v => (isIdItemArray(v) ? v : v && isIdItemArray(v.items) ? v.items : null);

// A daily note written on both sides keeps both texts.
function mergeNote(o, t) {
  const w = newer(o, t),
    l = w === o ? t : o;
  if (typeof w.text !== 'string' || typeof l.text !== 'string' || w.text.includes(l.text)) return w;
  return { ...w, text: l.text.includes(w.text) ? l.text : `${w.text}\n\n${l.text}` };
}
// A snippet whose body was changed on both sides stays twice.
function mergeSnippet(o, t) {
  const w = newer(o, t),
    l = w === o ? t : o;
  if (w.body === l.body) return w;
  return [w, { ...l, id: `${l.id}-copy-${+l.updated || 0}`, title: `${l.title || 'Untitled'} (other copy)` }];
}
const BOTH = { notes: mergeNote, snippets: mergeSnippet };

/** Merge two data docs ({ savedAt, items }) against the last synced `base`.
    Returns { savedAt, items, merged: keys changed on both sides, notes: things worth telling the user }. */
export function mergeDocs(base, ours, theirs) {
  base = base || { savedAt: 0, items: {} };
  const theirsNewer = (+theirs.savedAt || 0) > (+ours.savedAt || 0);
  const keys = [...new Set([...Object.keys(ours.items || {}), ...Object.keys(theirs.items || {})])];
  const items = {},
    merged = [],
    notes = [];
  for (const k of keys) {
    const b = (base.items || {})[k],
      o = (ours.items || {})[k],
      t = (theirs.items || {})[k];
    let v;
    if (same(o, t) || same(t, b)) v = o;
    else if (same(o, b)) v = t;
    else if (o === undefined)
      v = t; // removed here, changed there: keep their change
    else if (t === undefined) v = o;
    else {
      merged.push(k);
      if (k === 'tasks' && o && t && Array.isArray(o.tasks) && Array.isArray(t.tasks)) v = mergeTasks(b, o, t, notes);
      else if (isItemList(o) && isItemList(t)) {
        const list = mergeItems(isItemList(b), isItemList(o), isItemList(t), BOTH[k]);
        v = Array.isArray(o) ? list : { ...t, ...o, items: list };
      } else v = theirsNewer ? t : o;
    }
    if (v !== undefined) items[k] = v;
  }
  return { savedAt: Math.max(+ours.savedAt || 0, +theirs.savedAt || 0, Date.now()), items, merged, notes };
}
