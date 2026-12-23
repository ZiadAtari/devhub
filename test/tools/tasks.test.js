import { describe, it, expect, beforeEach } from 'vitest';
import { DB, DEFAULT_COLUMNS, guessKind, normalizePeople, contextMarkdown } from '../../src/tools/tasks/db.js';
import DevHub from '../../src/core/hub.js';
import { matcher, hasVisibleAncestor } from '../../src/tools/tasks/index.js';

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

describe('custom columns', () => {
  it('supports addColumn, updateColumn, and moveColumn', () => {
    expect(DB.addColumn({ name: '   ', role: 'active' })).toBeNull();

    const review = DB.addColumn({ name: 'In Review', role: 'active' });
    expect(review).toEqual({ id: 'in-review', name: 'In Review', role: 'active' });

    const dup = DB.addColumn({ name: 'In Review', role: 'invalid-role' });
    expect(dup).toEqual({ id: 'in-review-2', name: 'In Review', role: 'todo' });

    expect(DB.updateColumn('missing', { name: 'Nope' })).toBeNull();
    const updated = DB.updateColumn(review.id, { name: 'Code Review', role: 'blocked' });
    expect(updated).toEqual({ id: 'in-review', name: 'Code Review', role: 'blocked' });

    expect(DB.moveColumn('backlog', -1)).toBe(false);
    expect(DB.moveColumn('missing', 1)).toBe(false);
    expect(DB.moveColumn(dup.id, -1)).toBe(true);
    const ids = DB.columns().map(c => c.id);
    expect(ids.indexOf(dup.id)).toBe(ids.indexOf(review.id) - 1);
  });

  it('removeColumn migrates tickets to target column and refuses removing the last column', () => {
    const qa = DB.addColumn({ name: 'QA', role: 'active' });
    const a = DB.create({ title: 'Test me', status: qa.id });
    const moved = DB.removeColumn(qa.id, 'doing');
    expect(moved).toBe(1);
    expect(DB.get(a.id).status).toBe('doing');
    expect(DB.column(qa.id)).toBeNull();

    // Remove until one column remains
    while (DB.columns().length > 1) {
      DB.removeColumn(DB.columns()[0].id);
    }
    const lastId = DB.columns()[0].id;
    expect(DB.removeColumn(lastId)).toBe(0);
    expect(DB.columns()).toHaveLength(1);
    expect(DB.columns()[0].id).toBe(lastId);
  });

  it('resetColumns maps tickets in custom statuses back to defaults by role', () => {
    DB.replace({
      columns: [
        { id: 'triage', name: 'Triage', role: 'backlog' },
        { id: 'ready', name: 'Ready', role: 'todo' },
        { id: 'review', name: 'In review', role: 'active' },
        { id: 'waiting', name: 'Waiting', role: 'blocked' },
        { id: 'shipped', name: 'Shipped', role: 'done' },
      ],
      tasks: [
        { id: 'T-1', status: 'triage' },
        { id: 'T-2', status: 'ready' },
        { id: 'T-3', status: 'review' },
        { id: 'T-4', status: 'waiting' },
        { id: 'T-5', status: 'shipped' },
      ],
    });
    DB.resetColumns();
    expect(DB.columns()).toEqual(DEFAULT_COLUMNS);
    expect(DB.get('T-1').status).toBe('backlog');
    expect(DB.get('T-2').status).toBe('todo');
    expect(DB.get('T-3').status).toBe('doing');
    expect(DB.get('T-4').status).toBe('blocked');
    expect(DB.get('T-5').status).toBe('done');
  });

  it('normalize sets default 5 role-mapped columns when missing and falls back unknown status to first todo column', () => {
    const def = DB.normalize({ tasks: [{ id: 'T-1', status: 'unknown' }] });
    expect(def.columns).toEqual(DEFAULT_COLUMNS);
    expect(def.tasks[0].status).toBe('todo');

    const custom = DB.normalize({
      columns: [
        { id: 'icebox', name: 'Icebox', role: 'backlog' },
        { id: 'queue', name: 'Queue', role: 'todo' },
        { id: 'next', name: 'Next', role: 'todo' },
        { id: 'shipped', name: 'Shipped', role: 'done' },
      ],
      tasks: [{ id: 'T-1', status: 'does-not-exist' }],
    });
    expect(custom.tasks[0].status).toBe('queue');
  });

  it('uses column roles for stats, urgency, startWork, and openBlockers', () => {
    DB.replace({
      columns: [
        { id: 'queue', name: 'Queue', role: 'todo' },
        { id: 'build', name: 'Building', role: 'active' },
        { id: 'review', name: 'In review', role: 'active' },
        { id: 'waiting', name: 'Waiting', role: 'blocked' },
        { id: 'shipped', name: 'Shipped', role: 'done' },
      ],
      tasks: [],
    });

    const todo = DB.create({ title: 'Todo', status: 'queue' });
    const active = DB.create({ title: 'Active', status: 'review' });
    const blocked = DB.create({ title: 'Blocked', status: 'waiting' });
    const blocker = DB.create({ title: 'Blocker', status: 'queue' });
    const done = DB.create({ title: 'Done', status: 'shipped' });

    DB.link(todo.id, 'blocked-by', blocker.id);

    expect(DB.stats()).toEqual({ open: 4, doing: 1, overdue: 0, today: 0 });
    expect(DB.urgency(active)).toBeLessThan(DB.urgency(todo));
    expect(DB.urgency(todo)).toBeLessThan(DB.urgency(done) + 100);
    expect(DB.urgency(blocked)).toBeGreaterThan(DB.urgency(active));

    // startWork moves a ticket into the first active-role column (`build`)
    DB.startWork(blocker.id);
    expect(DB.get(blocker.id).status).toBe('build');

    // openBlockers clears when blocker moves into custom done-role column (`shipped`)
    expect(DB.openBlockers(DB.get(todo.id)).map(t => t.id)).toEqual([blocker.id]);
    DB.update(blocker.id, { status: 'shipped' });
    expect(DB.openBlockers(DB.get(todo.id))).toEqual([]);
  });

  it('records toStatus and toRole on status transition events', () => {
    const t = DB.create({ title: 'Finish PR', status: 'todo' });
    DB.update(t.id, { status: 'done' });
    const ev = DB.get(t.id).log.find(e => e.kind === 'event' && e.toRole === 'done');
    expect(ev).toBeTruthy();
    expect(ev.toStatus).toBe('done');
    expect(ev.toRole).toBe('done');
  });
});

describe('custom columns in data shared with DevHub 1.1.0', () => {
  const COLUMNS = [
    { id: 'todo', name: 'To do', role: 'todo' },
    { id: 'doing', name: 'In progress', role: 'active' },
    { id: 'review', name: 'In review', role: 'active' },
    { id: 'shipped', name: 'Shipped', role: 'done' },
  ];
  const stored = () => JSON.parse(JSON.stringify(DevHub.data.get('tasks')));
  // What the tasks tool in 1.1.0 does to each status when it opens the data.
  const openIn110 = s => {
    const known = ['backlog', 'todo', 'doing', 'blocked', 'done'];
    s.tasks.forEach(t => {
      if (!known.includes(t.status)) t.status = 'todo';
    });
    return s;
  };
  const reopen = s => {
    DevHub.data.set('tasks', s);
    DB.load();
  };
  beforeEach(() => DB.replace({ columns: COLUMNS.map(c => ({ ...c })), tasks: [] }));

  it('saves a default status with the same role, and keeps the real column beside it', () => {
    DB.create({ title: 'a', status: 'review' });
    DB.create({ title: 'b', status: 'shipped' });
    DB.create({ title: 'c', status: 'doing' });
    const [a, b, c] = stored().tasks;
    expect([a.status, a.column]).toEqual(['doing', { id: 'review', status: 'doing' }]);
    expect([b.status, b.column]).toEqual(['done', { id: 'shipped', status: 'done' }]);
    expect(c.status).toBe('doing');
    expect(c).not.toHaveProperty('column');
    expect(DB.all().map(t => t.status)).toEqual(['review', 'shipped', 'doing']);
  });

  it('keeps every ticket in its column after 1.1.0 opens and saves the data', () => {
    ['review', 'shipped', 'doing', 'todo'].forEach(status => DB.create({ title: status, status }));
    reopen(openIn110(stored()));
    expect(DB.all().map(t => t.status)).toEqual(['review', 'shipped', 'doing', 'todo']);
    expect(DB.all().every(t => !('column' in t))).toBe(true);
  });

  it('follows a move made in 1.1.0, by role when the default column is gone', () => {
    const a = DB.create({ title: 'a', status: 'review' }),
      b = DB.create({ title: 'b', status: 'review' });
    const s = stored();
    s.tasks[0].status = 'done';
    s.tasks[1].status = 'todo';
    reopen(s);
    expect(DB.get(a.id).status).toBe('shipped');
    expect(DB.get(b.id).status).toBe('todo');
  });

  it('keeps the column when its role changed on another device', () => {
    const a = DB.create({ title: 'a', status: 'review' });
    const s = stored();
    s.columns.find(c => c.id === 'review').role = 'done';
    reopen(s);
    expect(DB.get(a.id).status).toBe('review');
    DB.save();
    expect(stored().tasks[0].status).toBe('done');
  });

  it('uses the role when the column was deleted on another device', () => {
    const a = DB.create({ title: 'a', status: 'shipped' });
    const s = stored();
    s.columns = s.columns.map(c => (c.id === 'shipped' ? { id: 'live', name: 'Live', role: 'done' } : c));
    reopen(s);
    expect(DB.get(a.id).status).toBe('live');
  });

  it('reads data saved with the column id as the status', () => {
    reopen({ ...stored(), tasks: [{ id: 'T-1', title: 'a', status: 'review' }] });
    expect(DB.get('T-1').status).toBe('review');
  });

  it('does not change the stored data when it loads', () => {
    DB.create({ title: 'a', status: 'review' });
    const before = stored();
    DB.load();
    expect(stored()).toEqual(before);
  });

  it('undo restores a custom column', () => {
    const a = DB.create({ title: 'a', status: 'review' });
    DB.checkpoint();
    DB.update(a.id, { status: 'shipped' });
    DB.undo();
    expect(DB.get(a.id).status).toBe('review');
    expect(stored().tasks[0].column).toEqual({ id: 'review', status: 'doing' });
  });
});

describe('column changes that finish tickets', () => {
  const setup = () => {
    const a = DB.create({ title: 'work' }),
      b = DB.create({ title: 'waits' });
    DB.link(a.id, 'blocks', b.id);
    DB.startWork(a.id);
    return a.id;
  };
  const expectFinished = id => {
    const t = DB.get(id);
    expect(t.doneAt).toBeGreaterThan(0);
    expect(DB.active()).toBeNull();
    expect(t.log.some(e => e.toRole === 'done')).toBe(true);
  };
  it('deleting a column into Done', () => {
    const id = setup();
    DB.removeColumn('doing', 'done');
    expectFinished(id);
  });
  it('changing the role of a column to Done', () => {
    const id = setup();
    DB.updateColumn('doing', { role: 'done' });
    expectFinished(id);
  });
  it('leaves tickets alone when they were already done', () => {
    const a = DB.create({ title: 'old', status: 'done' });
    const before = DB.get(a.id).log.length;
    DB.updateColumn('done', { name: 'Shipped' });
    DB.removeColumn('blocked', 'done');
    expect(DB.get(a.id).log).toHaveLength(before);
  });
});

describe('subtasks under an archived ticket', () => {
  it('does not count as shown in a tray unless archived tickets are shown', () => {
    const [a, b, c] = ['grand', 'mid', 'leaf'].map(title => DB.create({ title }));
    DB.link(a.id, 'child', b.id);
    DB.link(b.id, 'child', c.id);
    DB.get(b.id).archived = true;
    const leaf = DB.get(c.id);
    expect(hasVisibleAncestor(leaf, new Set([a.id, c.id]), false)).toBe(false);
    expect(hasVisibleAncestor(leaf, new Set([a.id, b.id, c.id]), true)).toBe(true);
  });
});
