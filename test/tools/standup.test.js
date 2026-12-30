import { describe, it, expect } from 'vitest';
import { buildStandup } from '../../src/tools/tasks/standup.js';
import { previousWorkday, buildFocus } from '../../src/tools/tasks/focus.js';
import { tasksHomeWidget } from '../../src/tools/tasks/home-widget.js';
import { DB } from '../../src/tools/tasks/db.js';
import DevHub from '../../src/core/hub.js';

const at = s => new Date(s).getTime();
const now = new Date('2026-12-09T09:00:00'); // a Wednesday
const fresh = at('2026-12-08T15:00:00');
const stale = at('2026-12-03T15:00:00');
const tk = (id, extra) => ({
  id,
  title: 'Ticket ' + id,
  status: 'doing',
  priority: 3,
  due: '',
  log: [],
  links: [],
  updated: fresh,
  ...extra,
});
const under = id => ({ links: [{ type: 'parent', id }] });

describe('previousWorkday', () => {
  it('skips the weekend', () => {
    expect(previousWorkday(new Date('2026-12-07T09:00:00')).getDay()).toBe(5); // Monday → Friday
    expect(previousWorkday(new Date('2026-12-09T09:00:00')).getDate()).toBe(8);
  });
  it('follows a Sunday to Thursday week', () => {
    // Sunday 6 Dec → Thursday 3 Dec
    expect(previousWorkday(new Date('2026-12-06T09:00:00'), [0, 1, 2, 3, 4]).getDate()).toBe(3);
  });
});

describe('buildStandup', () => {
  it('lists only tickets in progress and stalled ones', () => {
    const s = buildStandup(
      [
        tk('T-1'),
        tk('T-2', { updated: stale }),
        tk('T-3', { status: 'blocked', log: [{ at: stale, kind: 'note', text: '- [ ] Waiting for vendor keys' }] }),
        tk('T-4', { status: 'todo', due: '2026-12-09' }),
        tk('T-5', { status: 'done' }),
        tk('T-6', { status: 'backlog' }),
        tk('T-7', { archived: true }),
      ],
      { now },
    );
    expect(s.text).toBe(
      [
        'Working on',
        '- Ticket T-1',
        '',
        'Stalled',
        '- Ticket T-2: no update since Dec 3',
        '- Ticket T-3: blocked: Waiting for vendor keys',
      ].join('\n'),
    );
    expect(s.markup.startsWith('*Working on*\n')).toBe(true);
    expect(s.counts).toEqual({ done: 0, working: 1, stalled: 2 });
  });

  it('puts subtasks under their top ticket with its progress', () => {
    const s = buildStandup(
      [
        tk('T-1', { updated: stale }),
        tk('T-2', under('T-1')),
        tk('T-3', { status: 'done', ...under('T-1') }),
        tk('T-4', { status: 'todo', ...under('T-1') }),
        tk('T-5', under('T-4')),
      ],
      { now },
    );
    // the idle parent is the heading, not a stalled ticket: its subtasks are under way
    expect(s.text).toBe(
      ['Working on', '- Ticket T-1 (1/4 subtasks done)', '  - Ticket T-2', '  - Ticket T-5'].join('\n'),
    );
  });

  it('lists what was finished today, and nothing finished earlier', () => {
    const done = (id, when, extra) => tk(id, { status: 'done', doneAt: at(when), ...extra });
    const s = buildStandup(
      [
        tk('T-1', { status: 'todo' }),
        done('T-2', '2026-12-09T08:00:00', { due: '2026-12-01', ...under('T-1') }),
        done('T-3', '2026-12-09T08:30:00', { archived: true }),
        done('T-4', '2026-12-08T17:00:00'),
      ],
      { now },
    );
    expect(s.text).toBe(['Done today', '- Ticket T-1', '  - Ticket T-2', '- Ticket T-3'].join('\n'));
  });

  it('names what a ticket waits on and marks overdue work', () => {
    const s = buildStandup([tk('T-1', { due: '2026-12-01' }), tk('T-2')], {
      now,
      blockers: t => (t.id === 'T-1' ? [{ id: 'T-9', title: 'Security review' }] : []),
    });
    expect(s.text).toContain('Stalled\n- Ticket T-1: blocked by Security review, overdue');
  });

  it('never calls the ticket being worked on idle, and lists it first', () => {
    const s = buildStandup([tk('T-1', { priority: 1 }), tk('T-2', { updated: stale })], { now, active: 'T-2' });
    expect(s.text).toBe(['Working on', '- Ticket T-2', '- Ticket T-1'].join('\n'));
  });

  it('counts idle time in working days', () => {
    const t = [tk('T-1', { updated: at('2026-12-04T12:00:00') })]; // Friday
    const monday = new Date('2026-12-07T09:00:00');
    expect(buildStandup(t, { now: monday }).counts.stalled).toBe(0);
    expect(buildStandup(t, { now }).counts.stalled).toBe(1);
  });

  it('follows custom columns', () => {
    const roles = { review: 'active', waiting: 'blocked', shipped: 'done' };
    const s = buildStandup(
      [tk('T-1', { status: 'review' }), tk('T-2', { status: 'waiting' }), tk('T-3', { status: 'shipped' })],
      { now, roleOf: x => roles[x] },
    );
    expect(s.counts).toEqual({ done: 0, working: 1, stalled: 1 });
  });

  it('says so when there is nothing', () => {
    expect(buildStandup([], { now }).text).toBe('Nothing finished today, in progress or stalled.');
  });
});

describe('buildFocus next list', () => {
  it('holds three To do tickets and skips a parent whose subtask is listed', () => {
    const f = buildFocus(
      [
        tk('T-1', { status: 'todo', priority: 1 }),
        tk('T-2', { status: 'todo', ...under('T-1') }),
        tk('T-3', { status: 'todo', priority: 2 }),
        tk('T-4', { status: 'todo' }),
        tk('T-5', { status: 'todo', priority: 4 }),
      ],
      { now },
    );
    expect(f.next.map(g => [g.root.id, g.subs.map(e => e.t.id)])).toEqual([
      ['T-3', []],
      ['T-1', ['T-2']],
      ['T-4', []],
    ]);
  });
});

describe('tasksHomeWidget', () => {
  it('renders notes editor, standup, and up next with active and blocked tickets', () => {
    localStorage.clear();
    document.body.innerHTML = '<div id="toasts"></div><div id="host"></div>';
    DB.load();
    const a = DB.create({ title: 'Blocked API task', status: 'doing' });
    const b = DB.create({ title: 'Unblock dep', status: 'todo' });
    DB.link(a.id, 'blocked-by', b.id);
    DB.startWork(b.id);

    const box = document.querySelector('#host');
    const prevExec = document.execCommand;
    document.execCommand = () => false;
    let cleanup;
    try {
      cleanup = tasksHomeWidget.render(box, { arg: '', go() {}, esc: DevHub.esc, icon: DevHub.icon });
      expect(box.querySelector('#hn-ed .rx-ed')).toBeTruthy();
      const suText = box.querySelector('#su-out').textContent;
      expect(suText).toContain('Working on');
      expect(suText).toContain('Stalled');
      expect(suText).toContain('Blocked API task: blocked by Unblock dep');
      expect(box.querySelectorAll('.next-item').length).toBeGreaterThanOrEqual(1);
    } finally {
      document.execCommand = prevExec;
      if (typeof cleanup === 'function') cleanup();
      localStorage.clear();
    }
  });
});
