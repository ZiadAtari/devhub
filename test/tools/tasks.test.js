import { describe, it, expect, beforeEach } from 'vitest';
import { DB, guessKind, normalizePeople, contextMarkdown } from '../../src/tools/tasks/db.js';
import { matcher } from '../../src/tools/tasks/index.js';

beforeEach(() => {
  localStorage.clear();
  DB.state = null;
  DB.replace({ tasks: [] });
});

describe('tasks data', () => {
  it('creates tickets with increasing ids', () => {
    const a = DB.create({ title: 'one' }),
      b = DB.create({ title: 'two' });
    expect(a.id).toBe('T-1');
    expect(b.id).toBe('T-2');
    expect(DB.all()).toHaveLength(2);
  });
  it('stores links on both tickets and removes both sides', () => {
    const a = DB.create({ title: 'parent' }),
      b = DB.create({ title: 'child' });
    DB.link(a.id, 'child', b.id);
    expect(DB.subtasks(DB.get(a.id)).map(t => t.id)).toEqual([b.id]);
    expect(DB.parentOf(DB.get(b.id)).id).toBe(a.id);
    DB.unlink(a.id, 'child', b.id);
    expect(DB.get(b.id).links).toEqual([]);
  });
  it('lists open blockers', () => {
    const a = DB.create({ title: 'a' }),
      b = DB.create({ title: 'b' });
    DB.link(a.id, 'blocked-by', b.id);
    expect(DB.openBlockers(DB.get(a.id)).map(t => t.id)).toEqual([b.id]);
    DB.update(b.id, { status: 'done' });
    expect(DB.openBlockers(DB.get(a.id))).toEqual([]);
  });
  it('gives an imported ticket without an id the next free id', () => {
    DB.replace({ tasks: [{ id: 'T-5', title: 'x' }, { title: 'no id' }] });
    expect(
      DB.all()
        .map(t => t.id)
        .sort(),
    ).toEqual(['T-5', 'T-6']);
  });
  it('normalizes bad fields', () => {
    DB.replace({ tasks: [{ id: 'T-1', status: 'weird', priority: 9, tags: 'x', people: 42 }] });
    const t = DB.get('T-1');
    expect(t.status).toBe('todo');
    expect(t.priority).toBe(3);
    expect(Array.isArray(t.tags)).toBe(true);
    expect(t.people).toEqual([]);
  });
  it('stores, normalizes, lists, and exports people involved', () => {
    expect(normalizePeople(' Alice Chen , bob, alice chen,  ')).toEqual(['Alice Chen', 'bob']);
    const a = DB.create({ title: 'API review', people: ['Alice Chen', 'Bob'] });
    const b = DB.create({ title: 'Docs', people: 'bob, Clara' });
    expect(a.people).toEqual(['Alice Chen', 'Bob']);
    expect(b.people).toEqual(['bob', 'Clara']);
    expect(DB.people()).toEqual(['Alice Chen', 'Bob', 'Clara']);

    DB.update(a.id, { people: 'Alice Chen, Dan' });
    expect(DB.get(a.id).people).toEqual(['Alice Chen', 'Dan']);
    expect(contextMarkdown(DB.get(a.id))).toContain('**People:** Alice Chen, Dan');
  });
});

describe('tasks search matcher (people)', () => {
  it('filters tickets by people:, person:, @name, quoted names, and free text', () => {
    const a = DB.create({ title: 'Fix auth', people: ['Alice Chen', 'Bob'] });
    const b = DB.create({ title: 'Ship UI', people: ['Clara'] });
    const c = DB.create({ title: 'Refactor', desc: 'ping @clara on slack' });

    const ids = q =>
      DB.all()
        .filter(matcher(q))
        .map(t => t.id);

    expect(ids('people:alice')).toEqual([a.id]);
    expect(ids('people:"Alice Chen"')).toEqual([a.id]);
    expect(ids('person:bob')).toEqual([a.id]);
    expect(ids('@clara')).toEqual([b.id, c.id]);
    expect(ids('chen')).toEqual([a.id]);
    expect(ids('people:clara')).toEqual([b.id]);
  });

  it('escapes regex metacharacters in @handle mentions', () => {
    const a = DB.create({ title: 'Literal dot', desc: 'ask @alice.smith about it' });
    DB.create({ title: 'Non-match', desc: 'ask @aliceXsmith about it' });

    const ids = q =>
      DB.all()
        .filter(matcher(q))
        .map(t => t.id);

    expect(ids('@alice.smith')).toEqual([a.id]);
  });
});

describe('context guessing', () => {
  it.each([
    ['https://github.com/a/b/pull/3', 'url'],
    ['git checkout -b fix/thing', 'cmd'],
    ['fix/login-redirect', 'git'],
    ['C:\\Users\\me\\notes.txt', 'file'],
  ])('%s is a %s', (v, kind) => {
    expect(guessKind(v)).toBe(kind);
  });
});

describe('undo', () => {
  it('brings back a deleted ticket with its links', () => {
    const a = DB.create({ title: 'a' }),
      b = DB.create({ title: 'b' });
    DB.link(a.id, 'blocks', b.id);
    DB.checkpoint();
    DB.remove(a.id);
    expect(DB.get(a.id)).toBeFalsy();
    DB.undo();
    expect(DB.get(a.id).title).toBe('a');
    expect(DB.get(b.id).links).toEqual([{ type: 'blocked-by', id: a.id }]);
  });
  it('undoes once, and only while offered', () => {
    const a = DB.create({ title: 'a' });
    DB.checkpoint();
    DB.update(a.id, { archived: true });
    expect(DB.undo()).not.toBeNull();
    expect(DB.get(a.id).archived).toBe(false);
    expect(DB.undo()).toBeNull();
    DB.checkpoint();
    DB._undo.at -= 120e3;
    expect(DB.canUndo()).toBe(false);
  });
});
