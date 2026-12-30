import { describe, it, expect } from 'vitest';
import { mergeDocs, mergeItems, mergeTasks } from '../../src/core/merge.js';

const tk = (id, extra = {}) => ({
  id,
  title: id,
  status: 'todo',
  updated: 1,
  log: [],
  resources: [],
  links: [],
  ...extra,
});
const tasks = (list, seq = list.length) => ({ prefix: 'T', seq, tasks: list, active: null });
const doc = (savedAt, items) => ({ savedAt, items });

describe('mergeItems', () => {
  const base = [
    { id: 1, v: 'a' },
    { id: 2, v: 'b' },
    { id: 3, v: 'c' },
  ];
  it('keeps one-sided edits, deletions and additions from both sides', () => {
    const ours = [
      { id: 1, v: 'A' },
      { id: 2, v: 'b' },
      { id: 4, v: 'new here' },
    ]; // edit 1, delete 3, add 4
    const theirs = [
      { id: 1, v: 'a' },
      { id: 3, v: 'c' },
      { id: 5, v: 'new there' },
    ]; // delete 2, add 5
    expect(mergeItems(base, ours, theirs)).toEqual([
      { id: 1, v: 'A' },
      { id: 4, v: 'new here' },
      { id: 5, v: 'new there' },
    ]);
  });
  it('keeps an item edited on one side even if the other side deleted it', () => {
    expect(mergeItems(base, [], [{ id: 1, v: 'edited' }])).toEqual([{ id: 1, v: 'edited' }]);
  });
  it('takes the newer edit when both sides edited an item', () => {
    const o = [{ id: 1, v: 'mine', updated: 5 }],
      t = [{ id: 1, v: 'theirs', updated: 9 }];
    expect(mergeItems(base, o, t)).toEqual(t);
  });
});

describe('mergeTasks', () => {
  it('keeps notes added to the same ticket on both machines', () => {
    const b = tasks([tk('T-1')]);
    const o = tasks([tk('T-1', { updated: 5, log: [{ at: 5, kind: 'note', text: 'from laptop' }] })]);
    const t = tasks([tk('T-1', { updated: 7, status: 'doing', log: [{ at: 6, kind: 'note', text: 'from desktop' }] })]);
    const m = mergeTasks(b, o, t);
    expect(m.tasks).toHaveLength(1);
    expect(m.tasks[0].status).toBe('doing');
    expect(m.tasks[0].log.map(e => e.text)).toEqual(['from laptop', 'from desktop']);
  });
  it('renumbers a ticket created with the same id on both machines', () => {
    const b = tasks([tk('T-1')], 1);
    const o = tasks([tk('T-1'), tk('T-2', { title: 'laptop ticket' })], 2);
    const t = tasks([tk('T-1'), tk('T-2', { title: 'desktop ticket' })], 2);
    const notes = [];
    const m = mergeTasks(b, o, t, notes);
    expect(m.tasks.map(x => [x.id, x.title])).toEqual([
      ['T-1', 'T-1'],
      ['T-2', 'desktop ticket'],
      ['T-3', 'laptop ticket'],
    ]);
    expect(m.seq).toBe(3);
    expect(notes[0]).toMatch(/T-2 is now T-3/);
  });
  it('keeps the time tracked on either side', () => {
    const b = tasks([tk('T-1', { time: 10 })]);
    const o = tasks([tk('T-1', { time: 50, updated: 3 })]);
    const t = tasks([tk('T-1', { time: 20, updated: 4, title: 'renamed' })]);
    const m = mergeTasks(b, o, t);
    expect(m.tasks[0]).toMatchObject({ time: 50, title: 'renamed' });
  });
  it('takes remote-only column edits over untouched local columns', () => {
    const baseCols = [
      { id: 'todo', name: 'To do', role: 'todo' },
      { id: 'done', name: 'Done', role: 'done' },
    ];
    const remoteCols = [
      { id: 'todo', name: 'Backlog', role: 'todo' },
      { id: 'review', name: 'In review', role: 'active' },
      { id: 'done', name: 'Done', role: 'done' },
    ];
    const b = { ...tasks([]), columns: baseCols };
    const o = { ...tasks([]), columns: baseCols, savedAt: 10 };
    const t = { ...tasks([]), columns: remoteCols, savedAt: 5 };
    const m = mergeTasks(b, o, t);
    expect(m.columns).toEqual(remoteCols);
  });
  it('takes local-only column edits over untouched remote columns', () => {
    const baseCols = [
      { id: 'todo', name: 'To do', role: 'todo' },
      { id: 'done', name: 'Done', role: 'done' },
    ];
    const localCols = [
      { id: 'todo', name: 'To do', role: 'todo' },
      { id: 'done', name: 'Shipped', role: 'done' },
    ];
    const b = { ...tasks([]), columns: baseCols };
    const o = { ...tasks([]), columns: localCols, savedAt: 5 };
    const t = { ...tasks([]), columns: baseCols, savedAt: 10 };
    const m = mergeTasks(b, o, t);
    expect(m.columns).toEqual(localCols);
  });
  it('merges columns edited on both sides by id with newer savedAt winning conflicts', () => {
    const baseCols = [
      { id: 'todo', name: 'To do', role: 'todo' },
      { id: 'doing', name: 'In progress', role: 'active' },
      { id: 'done', name: 'Done', role: 'done' },
    ];
    const localCols = [
      { id: 'todo', name: 'Ready', role: 'todo' },
      { id: 'doing', name: 'Building', role: 'active' },
      { id: 'done', name: 'Done', role: 'done' },
      { id: 'qa', name: 'QA', role: 'active' },
    ];
    const remoteCols = [
      { id: 'todo', name: 'To do', role: 'todo' },
      { id: 'doing', name: 'Reviewing', role: 'active' },
      { id: 'done', name: 'Shipped', role: 'done' },
      { id: 'blocked', name: 'Waiting', role: 'blocked' },
    ];
    const b = { ...tasks([]), columns: baseCols };

    // Remote newer wins conflict on `doing`
    const mRemote = mergeTasks(
      b,
      { ...tasks([]), columns: localCols, savedAt: 5 },
      { ...tasks([]), columns: remoteCols, savedAt: 9 },
    );
    expect(mRemote.columns).toEqual([
      { id: 'todo', name: 'Ready', role: 'todo' },
      { id: 'doing', name: 'Reviewing', role: 'active' },
      { id: 'done', name: 'Shipped', role: 'done' },
      { id: 'qa', name: 'QA', role: 'active' },
      { id: 'blocked', name: 'Waiting', role: 'blocked' },
    ]);

    // Local newer wins conflict on `doing`
    const mLocal = mergeTasks(
      b,
      { ...tasks([]), columns: localCols, savedAt: 12 },
      { ...tasks([]), columns: remoteCols, savedAt: 9 },
    );
    expect(mLocal.columns).toEqual([
      { id: 'todo', name: 'Ready', role: 'todo' },
      { id: 'doing', name: 'Building', role: 'active' },
      { id: 'done', name: 'Shipped', role: 'done' },
      { id: 'qa', name: 'QA', role: 'active' },
      { id: 'blocked', name: 'Waiting', role: 'blocked' },
    ]);
  });
});

describe('mergeDocs', () => {
  it('takes whichever side changed a key', () => {
    const base = doc(1, { a: 1, b: 1 });
    const m = mergeDocs(base, doc(2, { a: 2, b: 1 }), doc(3, { a: 1, b: 3 }));
    expect(m.items).toEqual({ a: 2, b: 3 });
    expect(m.merged).toEqual([]);
  });
  it('merges Tasks and Snippets item by item when both changed', () => {
    const base = doc(1, { tasks: tasks([tk('T-1')]), snippets: { items: [{ id: 's1', body: 'x' }] } });
    const ours = doc(2, {
      tasks: tasks([tk('T-1'), tk('T-2')]),
      snippets: {
        items: [
          { id: 's1', body: 'x' },
          { id: 's2', body: 'mine' },
        ],
      },
    });
    const theirs = doc(3, {
      tasks: tasks([tk('T-1', { status: 'done', updated: 9 })]),
      snippets: { items: [{ id: 's1', body: 'edited' }] },
    });
    const m = mergeDocs(base, ours, theirs);
    expect(m.merged.sort()).toEqual(['snippets', 'tasks']);
    expect(m.items.tasks.tasks.map(t => [t.id, t.status])).toEqual([
      ['T-1', 'done'],
      ['T-2', 'todo'],
    ]);
    expect(m.items.snippets.items).toEqual([
      { id: 's1', body: 'edited' },
      { id: 's2', body: 'mine' },
    ]);
  });
  it('lets the newer side win for other values changed on both sides', () => {
    const m = mergeDocs(doc(1, { x: 'base' }), doc(5, { x: 'ours' }), doc(3, { x: 'theirs' }));
    expect(m.items.x).toBe('ours');
  });
});

describe('mergeTasks column order', () => {
  const cols = ids => ids.split('').map(id => ({ id, name: id, role: 'todo' }));
  const merge = (ours, theirs) =>
    mergeTasks({ columns: cols('abc') }, { columns: cols(ours), savedAt: 2 }, { columns: cols(theirs), savedAt: 3 })
      .columns.map(c => c.id)
      .join('');
  it('keeps a reorder from either side when the other adds a column', () => {
    expect(merge('abcd', 'cab')).toBe('cabd');
    expect(merge('cab', 'abcd')).toBe('cabd');
  });
  it('lets the newer order win when both sides reorder', () => {
    expect(merge('bac', 'cab')).toBe('cab');
  });
});
