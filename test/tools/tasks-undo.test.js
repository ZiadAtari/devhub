import { describe, it, expect, beforeEach } from 'vitest';
import { DB } from '../../src/tools/tasks/db.js';
import { data } from '../../src/core/storage.js';

beforeEach(() => {
  localStorage.clear();
  data.replace({ items: {} });
  DB.state = null;
  DB._undo = null;
  DB._undos = [];
  DB.load();
});

const titles = () => DB.all().map(t => t.title);

describe('undo only reverts its own change', () => {
  it('keeps work done after a delete', () => {
    const a = DB.create({ title: 'a' }),
      b = DB.create({ title: 'b' });
    DB.checkpoint();
    DB.remove(a.id);
    DB.offerUndo('Deleted');
    DB.create({ title: 'new' });
    DB.update(b.id, { desc: 'typed later' });
    DB.undo();
    expect(titles().sort()).toEqual(['a', 'b', 'new']);
    expect(DB.get(b.id).desc).toBe('typed later');
  });
  it('gives each offer its own change', () => {
    const a = DB.create({ title: 'a' }),
      b = DB.create({ title: 'b' });
    DB.checkpoint();
    DB.remove(a.id);
    DB.offerUndo('first');
    const first = DB._undos[0];
    DB.checkpoint();
    DB.remove(b.id);
    DB.offerUndo('second');
    DB.undo(first);
    expect(titles()).toEqual(['a']);
    DB.undo();
    expect(titles().sort()).toEqual(['a', 'b']);
  });
});
