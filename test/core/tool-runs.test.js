// Scheduled runs and Home slots for script tools: the schedule permission, the widget field, the grant,
// background requests that never prompt, and the result store that feeds the Home slot.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Hub from '../../src/core/hub.js';
import { BUILD } from '../../src/core/version.js';
import { connection } from '../../src/core/connection.js';
import { canonicalPermissions, normalizePermissions } from '../../src/core/permissions.js';
import { describeEvery, parseEvery, scheduleRequest } from '../../src/core/schedule.js';
import { inspectToolCapabilities, trustStore } from '../../src/core/capabilities.js';
import { validateCustomTool } from '../../src/core/tool-schema.js';
import { netBroker, request } from '../../src/core/net-broker.js';
import { vault } from '../../src/core/vault.js';
import { toolRuns, storableResult, canRunScheduled, scheduleBlocker } from '../../src/core/tool-runs.js';

const scriptTool = (permissions, extra = {}) =>
  validateCustomTool({
    schemaVersion: 1,
    id: 'ci',
    name: 'CI',
    mode: 'script',
    code: 'return input;',
    permissions,
    ...extra,
  });

const prevMode = BUILD.connection.mode;
beforeEach(() => {
  localStorage.clear();
  BUILD.connection.mode = 'online';
  connection.setOffline(false, false);
  toolRuns._reset();
});
afterEach(() => {
  BUILD.connection.mode = prevMode;
  connection.setOffline(true, false);
  toolRuns._reset();
});

describe('schedule permission', () => {
  it('parses durations', () => {
    expect(parseEvery('90s')).toBe(90000);
    expect(parseEvery('5m')).toBe(300000);
    expect(parseEvery('2h')).toBe(7200000);
    expect(parseEvery('1d')).toBe(86400000);
    expect(parseEvery(120)).toBe(120000);
    expect(parseEvery('soon')).toBeNull();
    expect(describeEvery(300000)).toBe('every 5 min');
    expect(describeEvery(3600000)).toBe('every hour');
    expect(describeEvery(86400000)).toBe('once a day');
  });

  it('accepts 1 minute to 1 day, for script tools only', () => {
    const ok = normalizePermissions({ schedule: { every: '5m' } }, { allowNetwork: true });
    expect(ok.permissions.schedule).toEqual({ everyMs: 300000 });
    expect(normalizePermissions({ schedule: '30s' }, { allowNetwork: true }).ok).toBe(false);
    expect(normalizePermissions({ schedule: '2d' }, { allowNetwork: true }).ok).toBe(false);
    expect(normalizePermissions({ schedule: 'later' }, { allowNetwork: true }).ok).toBe(false);
    expect(normalizePermissions({ schedule: '5m' }, { allowNetwork: false }).ok).toBe(false);
    // registering a tool checks its already-normalized permissions again
    expect(normalizePermissions(ok.permissions).permissions.schedule).toEqual({ everyMs: 300000 });
  });

  it('changes the digest only for tools that declare one', () => {
    const plain = normalizePermissions({ network: { hosts: ['https://a.example.com'] } }, { allowNetwork: true });
    expect(JSON.parse(canonicalPermissions(plain.permissions))).not.toHaveProperty('schedule');
    const sch = normalizePermissions(
      { network: { hosts: ['https://a.example.com'] }, schedule: '5m' },
      { allowNetwork: true },
    );
    expect(JSON.parse(canonicalPermissions(sch.permissions)).schedule).toBe(300000);
  });

  it('is an elevated capability that the user can untick, and turn on or off later', () => {
    const tool = scriptTool({ schedule: '10m' }).tool;
    const m = inspectToolCapabilities(tool);
    expect(m.extras).toEqual(['schedule']);
    expect(m.elevated.map(c => c.id)).toContain('schedule');
    expect(m.elevated.find(c => c.id === 'schedule').detail).toContain('every 10 min');

    trustStore.grant('tool', tool, { schedule: false });
    expect(trustStore.isTrusted('tool', tool)).toBe(true);
    expect(trustStore.isGranted('ci', 'schedule')).toBe(false);
    expect(trustStore.setGrant('ci', 'schedule', true)).toBe(true);
    expect(trustStore.isGranted('ci', 'schedule')).toBe(true);
    trustStore.setGrant('ci', 'schedule', false);
    expect(trustStore.isGranted('ci', 'schedule')).toBe(false);
    trustStore.grant('tool', tool);
    expect(trustStore.isGranted('ci', 'schedule')).toBe(true);
  });
});

describe('widget field', () => {
  it('accepts true or a span on script tools', () => {
    expect(scriptTool(null, { widget: true }).tool.widget).toEqual({ span: 'third' });
    expect(scriptTool(null, { widget: { span: 'full' } }).tool.widget).toEqual({ span: 'full' });
    expect(scriptTool(null).tool).not.toHaveProperty('widget');
    expect(scriptTool(null, { widget: { span: 'huge' } }).ok).toBe(false);
    expect(scriptTool(null, { widget: 'yes' }).ok).toBe(false);
  });
});

describe('background requests never prompt', () => {
  const mem = () => {
    let v;
    return { get: async () => v, set: async x => void (v = x) };
  };
  beforeEach(() => {
    vault._useBackend(mem(), { pbkdf2Iterations: 1000 });
    netBroker._reset({ fetch: async () => new Response('{}', { headers: { 'content-type': 'application/json' } }) });
  });
  afterEach(() => {
    vault._useBackend(null);
    netBroker._reset();
    netBroker.setApprovalPrompt(null);
  });

  it('refuses a host the user has not approved yet instead of asking', async () => {
    const t = scriptTool({ network: { userHosts: true } }).tool;
    trustStore.grant('tool', t);
    let asked = 0;
    netBroker.setApprovalPrompt(async () => {
      asked++;
      return true;
    });
    await expect(request(t, 'https://new.example.com/', { prompt: false })).rejects.toMatchObject({
      code: 'denied',
      message: expect.stringContaining('run it once'),
    });
    expect(asked).toBe(0);
    await request(t, 'https://new.example.com/');
    expect(asked).toBe(1);
    await expect(request(t, 'https://new.example.com/x', { prompt: false })).resolves.toMatchObject({ ok: true });
  });
});

describe('tool runs', () => {
  const spec = scriptTool({ network: { hosts: ['https://api.github.com'] }, schedule: '5m' }, { widget: true }).tool;

  it('keeps only results the Home slot can show again', () => {
    expect(storableResult({ kind: 'text', output: 'hi', ms: 3 })).toEqual({ kind: 'text', output: 'hi' });
    expect(storableResult({ kind: 'findings', findings: [{ level: 'ok', msg: 'green' }] }).findings).toHaveLength(1);
    expect(storableResult({ kind: 'image', image: {} })).toBeNull();
    expect(storableResult({ kind: 'live', live: {} })).toBeNull();
  });

  it('records the latest result and tells listeners', async () => {
    const seen = [];
    toolRuns.onChange(id => seen.push(id));
    expect(await toolRuns.latest('ci')).toBeNull();
    await toolRuns.record('ci', { kind: 'findings', findings: [{ level: 'err', msg: 'red' }], ms: 12 }, 'schedule');
    const e = await toolRuns.latest('ci');
    expect(e).toMatchObject({ reason: 'schedule', ms: 12, result: { kind: 'findings' } });
    expect(seen).toEqual(['ci']);
    await toolRuns.record('ci', { kind: 'image' });
    expect(toolRuns.peek('ci').result.kind).toBe('findings');
  });

  it('is due again once the interval has passed', async () => {
    expect(toolRuns.dueIn(spec)).toBe(0);
    await toolRuns.record('ci', { kind: 'text', output: 'x' });
    expect(toolRuns.dueIn(spec)).toBeGreaterThan(299000);
    expect(toolRuns.dueIn(scriptTool(null).tool)).toBeNull();
  });

  it('runs only when granted, trusted and Online', () => {
    const prev = Hub.net;
    Hub.net = { toolHost: () => ({}) };
    try {
      expect(canRunScheduled(spec)).toBe(false);
      expect(scheduleBlocker(spec)).toContain('Not allowed');
      trustStore.grant('tool', spec);
      expect(canRunScheduled(spec)).toBe(true);
      expect(scheduleBlocker(spec)).toBe('');
      connection.setOffline(true, false);
      expect(canRunScheduled(spec)).toBe(false);
      expect(scheduleBlocker(spec)).toContain('Offline');
      connection.setOffline(false, false);
      trustStore.setGrant('ci', 'schedule', false);
      expect(canRunScheduled(spec)).toBe(false);
      expect(scheduleRequest(spec.permissions)).toEqual({ everyMs: 300000 });
    } finally {
      Hub.net = prev;
    }
  });

  it('does not run an untrusted script', async () => {
    expect(await toolRuns.run(spec)).toBeNull();
  });

  it('preserves last valid result in cache when a later run fails', async () => {
    await toolRuns.record('keep-ok', { kind: 'text', output: 'healthy', ms: 10 }, 'manual');
    await toolRuns.record('keep-ok', { kind: 'error', error: 'Offline' }, 'manual');
    const afterErr = toolRuns.peek('keep-ok');
    expect(afterErr.result).toEqual({ kind: 'text', output: 'healthy' });
    expect(afterErr.lastError?.message).toBe('Offline');

    await toolRuns.record('keep-ok', { kind: 'text', output: 'still healthy', ms: 12 }, 'manual');
    const afterOk = toolRuns.peek('keep-ok');
    expect(afterOk.result).toEqual({ kind: 'text', output: 'still healthy' });
    expect(afterOk.lastError).toBeUndefined();
    await toolRuns.forget('keep-ok');
  });
});

describe('Customize > Permissions schedule row', () => {
  it('turns a tool schedule off and on', async () => {
    document.body.innerHTML = '<div id="toasts"></div>';
    const { renderPermissionsSection } = await import('../../src/core/permissions-ui.js');
    const spec = scriptTool({ schedule: '5m' }).tool;
    const prev = Hub.byId.ci;
    Hub.byId.ci = { id: 'ci', name: 'CI', permissions: spec.permissions };
    try {
      trustStore.grant('tool', spec);
      const body = document.createElement('div');
      document.body.appendChild(body);
      const rerender = () => renderPermissionsSection(body, { rerender });
      rerender();
      expect(body.textContent).toContain('every 5 min');
      body.querySelector('[data-perm-schedule="off"]').click();
      expect(trustStore.isGranted('ci', 'schedule')).toBe(false);
      body.querySelector('[data-perm-schedule="on"]').click();
      expect(trustStore.isGranted('ci', 'schedule')).toBe(true);
    } finally {
      if (prev) Hub.byId.ci = prev;
      else delete Hub.byId.ci;
    }
  });
});
