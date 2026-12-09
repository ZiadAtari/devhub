import { describe, it, expect, beforeEach } from 'vitest';
import { DB, guessKind } from '../src/tools/tasks/db.js';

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
    DB.replace({ tasks: [{ id: 'T-1', status: 'weird', priority: 9, tags: 'x' }] });
    const t = DB.get('T-1');
    expect(t.status).toBe('todo');
    expect(t.priority).toBe(3);
    expect(Array.isArray(t.tags)).toBe(true);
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
