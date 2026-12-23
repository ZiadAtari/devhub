import { describe, it, expect } from 'vitest';
import { buildStandup, previousWorkday } from '../../src/tools/tasks/standup.js';
import { tasksHomeWidget } from '../../src/tools/tasks/home-widget.js';
import { DB } from '../../src/tools/tasks/db.js';
import DevHub from '../../src/core/hub.js';

const at = s => new Date(s).getTime();
const now = new Date('2026-12-09T09:00:00'); // a Wednesday
const tk = (id, extra) => ({ id, title: 'Ticket ' + id, status: 'todo', priority: 3, due: '', log: [], ...extra });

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
  const tasks = [
    tk('T-1', { status: 'done', log: [{ at: at('2026-12-08T15:00:00'), kind: 'event', text: 'In progress → Done' }] }),
    tk('T-2', {
      status: 'doing',
      log: [{ at: at('2026-12-08T11:00:00'), kind: 'note', text: '- [ ] Found the cache bug\nmore' }],
    }),
    tk('T-3', { status: 'todo', due: '2026-12-09' }),
    tk('T-4', { status: 'blocked' }),
    tk('T-5', { status: 'todo' }),
    tk('T-6', { status: 'doing', log: [{ at: at('2026-12-01T10:00:00'), kind: 'note', text: 'old' }] }),
    tk('T-7', { status: 'todo', due: '2026-12-01' }),
  ];
  const s = buildStandup(tasks, {
    now,
    blockers: t => (t.id === 'T-5' ? [{ id: 'T-4' }] : []),
    dayName: () => 'Tuesday',
  });

  it('lists what was done and worked on since the last working day', () => {
    expect(s.markup).toContain('*Since Tuesday*\n- Done: T-1 Ticket T-1\n- T-2 Ticket T-2 (Found the cache bug)');
    expect(s.markup).not.toContain('old');
  });
  it('lists today: in progress first, then due and overdue tickets', () => {
    const today = s.markup.split('*Today*\n')[1].split('\n\n')[0];
    expect(today).toBe(
      ['- T-2 Ticket T-2', '- T-6 Ticket T-6', '- T-3 Ticket T-3 (due today)', '- T-7 Ticket T-7 (overdue)'].join('\n'),
    );
  });
  it('lists blocked tickets and what they wait on', () => {
    expect(s.markup).toContain('*Blocked*\n- T-4 Ticket T-4\n- T-5 Ticket T-5 (waiting on T-4)');
    expect(s.counts).toEqual({ done: 1, worked: 1, today: 4, blocked: 2 });
  });
  it('puts the ticket being worked on first', () => {
    const t = buildStandup(tasks, { now, active: 'T-6' }).markup;
    expect(t.split('*Today*\n')[1].startsWith('- T-6')).toBe(true);
  });
  it('says so when there is nothing', () => {
    expect(buildStandup([], { now }).markup).toContain('Nothing recorded on tickets');
  });
});

describe('buildStandup with custom columns', () => {
  it('uses custom roleOf and doneNames for renamed Done, Active, and Blocked columns', () => {
    const roleMap = {
      triage: 'backlog',
      ready: 'todo',
      review: 'active',
      waiting: 'blocked',
      shipped: 'done',
    };
    const tasks = [
      tk('T-1', {
        status: 'shipped',
        log: [{ at: at('2026-12-08T15:00:00'), kind: 'event', text: 'In review → Shipped' }],
      }),
      tk('T-2', {
        status: 'review',
        log: [{ at: at('2026-12-08T11:00:00'), kind: 'note', text: 'Needs a second pair of eyes' }],
      }),
      tk('T-3', { status: 'waiting' }),
      tk('T-4', { status: 'ready', due: '2026-12-09' }),
    ];
    const s = buildStandup(tasks, {
      now,
      roleOf: status => roleMap[status] || 'todo',
      doneNames: ['Shipped'],
      dayName: () => 'Tuesday',
    });

    expect(s.markup).toContain(
      '*Since Tuesday*\n- Done: T-1 Ticket T-1\n- T-2 Ticket T-2 (Needs a second pair of eyes)',
    );
    expect(s.markup).toContain('*Today*\n- T-2 Ticket T-2\n- T-4 Ticket T-4 (due today)');
    expect(s.markup).toContain('*Blocked*\n- T-3 Ticket T-3');
    expect(s.counts).toEqual({ done: 1, worked: 1, today: 2, blocked: 1 });
  });

  it('keeps done tickets when a Done column is renamed mid-day via toRole', () => {
    const tasks = [
      tk('T-1', {
        status: 'done',
        log: [
          {
            at: at('2026-12-08T15:00:00'),
            kind: 'event',
            text: 'In progress → Done',
            toStatus: 'done',
            toRole: 'done',
          },
        ],
      }),
    ];
    const s = buildStandup(tasks, {
      now,
      roleOf: status => (status === 'done' ? 'done' : 'todo'),
      doneNames: ['Shipped'],
      dayName: () => 'Tuesday',
    });
    expect(s.markup).toContain('- Done: T-1 Ticket T-1');
    expect(s.counts.done).toBe(1);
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
      expect(suText).toContain('Today');
      expect(suText).toContain('Blocked');
      expect(suText).toContain(a.id);
      expect(suText).toContain(b.id);
      expect(box.querySelectorAll('.next-item').length).toBeGreaterThanOrEqual(1);
    } finally {
      document.execCommand = prevExec;
      if (typeof cleanup === 'function') cleanup();
      localStorage.clear();
    }
  });
});
