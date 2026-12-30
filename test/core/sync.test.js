import { describe, it, expect, beforeEach } from 'vitest';
import { store, data, idb, parseDataFile } from '../../src/core/storage.js';
import { reconcile } from '../../src/core/sync.js';
import { mergeDocs } from '../../src/core/merge.js';
import { writeProjects, readProjects, _useProject, MAIN } from '../../src/core/project-scope.js';

const notes = (...list) => ({ notes: { items: list.map(([id, text, updated = 1]) => ({ id, text, updated })) } });
const file = (savedAt, items, project) => JSON.stringify({ app: 'devhub', format: 2, savedAt, data: items, project });
const texts = items => items.notes.items.map(n => n.text).sort();

function target(text) {
  const t = { text, base: null, writes: 0 };
  t.run = (extra = {}) =>
    reconcile({
      data,
      name: 'the server',
      read: async () => t.text,
      write: async out => {
        t.text = out;
        t.writes++;
      },
      getBase: async () => t.base,
      setBase: async doc => (t.base = JSON.parse(JSON.stringify(doc))),
      parse: parseDataFile,
      ...extra,
    });
  return t;
}
const local = (savedAt, items) => {
  data.doc = { savedAt, items };
};

beforeEach(() => {
  localStorage.clear();
  _useProject(MAIN);
  data.ready = undefined;
  data.dead = false;
  local(0, {});
});

describe('reconcile', () => {
  it('combines both copies when there is no base, even if this browser is newer', async () => {
    local(300, notes(['mine', 'local']));
    const t = target(file(200, notes(['theirs', 'remote'])));
    expect((await t.run()).action).toBe('merged');
    expect(texts(data.doc.items)).toEqual(['local', 'remote']);
    expect(texts(parseDataFile(t.text).items)).toEqual(['local', 'remote']);
  });

  it('never writes over a copy it cannot read', async () => {
    local(100, notes(['a', 'mine']));
    const t = target('<<<<<<< conflict');
    await expect(t.run()).rejects.toThrow(/was not changed/);
    expect(t.writes).toBe(0);
  });

  it('keeps a hand edit that left savedAt alone', async () => {
    const start = notes(['a', 'start']);
    local(100, start);
    const t = target(file(100, notes(['a', 'start'], ['b', 'by hand'])));
    t.base = { savedAt: 100, items: start };
    expect((await t.run()).action).toBe('pulled');
    expect(texts(data.doc.items)).toEqual(['by hand', 'start']);
  });

  it('keeps an edit made while the other copy was being read', async () => {
    local(100, notes(['a', 'start']));
    const t = target(file(200, notes(['a', 'start'], ['b', 'remote'])));
    t.base = { savedAt: 100, items: notes(['a', 'start']) };
    await t.run({
      read: async () => {
        data.doc.items = notes(['a', 'start'], ['c', 'typed meanwhile']);
        return t.text;
      },
    });
    expect(texts(data.doc.items)).toEqual(['remote', 'start', 'typed meanwhile']);
  });
});

describe('projects stay apart', () => {
  beforeEach(() =>
    writeProjects([
      { id: MAIN, name: 'Main', sid: 'aaa' },
      { id: 'b', name: 'Client B' },
    ]),
  );

  it('keeps the first project on the old keys and adds the id for others', () => {
    expect(store.key('data')).toBe('devhub:data');
    _useProject('b');
    expect(store.key('data')).toBe('devhub:data:b');
    expect(store.key('curl-envs')).toBe('devhub:curl-envs:b');
    expect(store.key('json-indent')).toBe('devhub:json-indent');
    expect(idb.scopedKey('tool', 'paint/keep')).toBe('tool/paint:b/keep');
  });

  it('refuses a copy that belongs to another project here, also when asked', async () => {
    _useProject('b');
    local(100, notes(['x', 'of B']));
    const t = target(file(200, notes(['a', 'of Main']), { id: 'aaa', name: 'Main' }));
    await expect(t.run({ ask: async () => true })).rejects.toThrow(/belongs to the project "Main"/);
    expect(t.writes).toBe(0);
    expect(texts(data.doc.items)).toEqual(['of B']);
  });

  it('adopts the id of a copy it has not seen before', async () => {
    _useProject('b');
    const t = target(file(200, notes(['a', 'b data']), { id: 'bbb', name: 'Client B' }));
    await t.run();
    expect(readProjects()[1].sid).toBe('bbb');
  });

  it('shares custom tools and keeps them out of the other project file', () => {
    localStorage.setItem('devhub:data', JSON.stringify({ savedAt: 1, items: { 'custom-tools': { items: [1] } } }));
    _useProject('b');
    expect(data.get('custom-tools')).toEqual({ items: [1] });
    data.set('custom-tools', { items: [2] });
    expect(JSON.parse(localStorage.getItem('devhub:data')).items['custom-tools']).toEqual({ items: [2] });
    expect(parseDataFile(data.serialize()).items['custom-tools']).toBeUndefined();
    expect(parseDataFile(data.serialize({ shared: true })).items['custom-tools']).toEqual({ items: [2] });
  });
});

describe('edits on both sides keep both texts', () => {
  const merge = (key, b, o, t) =>
    mergeDocs(
      { savedAt: 1, items: { [key]: { items: b } } },
      { savedAt: 3, items: { [key]: { items: o } } },
      { savedAt: 2, items: { [key]: { items: t } } },
    ).items[key].items;

  it('daily notes', () => {
    const out = merge(
      'notes',
      [{ id: 'd', text: 'start', updated: 1 }],
      [{ id: 'd', text: 'one', updated: 3 }],
      [{ id: 'd', text: 'two', updated: 2 }],
    );
    expect(out[0].text).toBe('one\n\ntwo');
  });

  it('snippets', () => {
    const out = merge(
      'snippets',
      [{ id: 's', title: 'x', body: 'start', updated: 1 }],
      [{ id: 's', title: 'x', body: 'one', updated: 3 }],
      [{ id: 's', title: 'x', body: 'two', updated: 2 }],
    );
    expect(out.map(s => s.body)).toEqual(['one', 'two']);
    expect(out[1].title).toBe('x (other copy)');
  });

  it('does not duplicate a ticket both copies hold when there is no base', () => {
    const ticket = title => ({ tasks: { prefix: 'T', seq: 1, tasks: [{ id: 'T-1', title, created: 5, log: [] }] } });
    const out = mergeDocs(null, { savedAt: 2, items: ticket('new') }, { savedAt: 1, items: ticket('old') });
    expect(out.items.tasks.tasks).toHaveLength(1);
  });
});
