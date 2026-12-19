/* =============================================================================
   TOOL RUNS: a script tool's latest result, its saved settings, and scheduled
   runs. Feeds the Home slot of tools that declare `widget`.

   Kept per tool in IndexedDB, in this file's scope, never synced or exported:
     settings  { input, params } from the last run in the tool view; scheduled
               runs reuse them
     latest    { result, at, ms, reason } or { error, at, reason }

   A tool with a granted `permissions.schedule` runs by itself every
   `everyMs` while DevHub is open and the tab is visible. Scheduled runs never
   ask the user anything: a host the tool hasn't been allowed yet, locked
   secrets or a missing secret end the run with a message instead, and a tool
   that uses the network waits while DevHub is Offline.
   ============================================================================= */
import Hub from './hub.js';
import { idb } from './storage.js';
import { connection } from './connection.js';
import { trustStore } from './capabilities.js';
import { createScriptRunner } from './tool-worker.js';
import { toolSecretHost } from './secret-ops.js';
import { networkRequest } from './permissions.js';
import { scheduleRequest } from './schedule.js';

const TICK_MS = 30 * 1000;
// Results the Home slot can show again later (no images, no live canvases).
const STORABLE = new Set(['text', 'json', 'markdown', 'kv', 'table', 'findings', 'error']);

const cache = new Map(); // id -> latest entry (or null once loaded and empty)
const running = new Set();
const listeners = new Set();
let listTools = () => [];
let defaultParams = () => ({});
let timer = null;
let onVisible = null;
let offConnection = null;

const emit = id =>
  listeners.forEach(fn => {
    try {
      fn(id);
    } catch (e) {}
  });

const latestKey = id => `${id}/latest`;
const settingsKey = id => `${id}/settings`;

async function readScoped(key) {
  if (typeof indexedDB === 'undefined') return null;
  try {
    return (await idb.getScoped('tool', key)) ?? null;
  } catch (e) {
    return null;
  }
}
async function writeScoped(key, value) {
  if (typeof indexedDB === 'undefined') return;
  try {
    await idb.setScoped('tool', key, value);
  } catch (e) {}
}

/** Keeps only what can be shown again: drops images and live sessions, and the timing chip. */
export function storableResult(res) {
  if (!res || !STORABLE.has(res.kind)) return null;
  const { kind, output, kv, table, caption, findings, error } = res;
  return JSON.parse(JSON.stringify({ kind, output, kv, table, caption, findings, error }));
}

/** True when the tool may run by itself now (granted, trusted, and DevHub can reach what it needs). */
export function canRunScheduled(spec) {
  if (!spec || spec.mode !== 'script' || !scheduleRequest(spec.permissions)) return false;
  if (!trustStore.isGranted(spec.id, 'schedule') || !trustStore.isTrusted('tool', spec)) return false;
  if (networkRequest(spec.permissions) && (connection.isOffline() || !Hub.net?.toolHost)) return false;
  return true;
}

/** Why a scheduled tool is waiting, or '' when it can run. */
export function scheduleBlocker(spec) {
  if (!scheduleRequest(spec?.permissions)) return '';
  if (!trustStore.isGranted(spec.id, 'schedule')) return 'Not allowed to run on a schedule';
  if (!trustStore.isTrusted('tool', spec)) return 'Waiting for you to review the script';
  if (networkRequest(spec.permissions) && connection.isOffline()) return 'Paused while DevHub is Offline';
  return '';
}

/**
 * What a script tool's worker may call on DevHub (createScriptRunner's hostCall): `secrets.*` go to the
 * secret store, `net.*` to the network broker when the build has one. Shared by the tool view and
 * background runs. prompt: false never asks the user anything (secrets.setup answers false, and a host
 * that still needs approval fails the request). Returns { call, net } (net: the broker's tool host or null).
 */
export function scriptToolHost(spec, { signal, prompt = true, openSetup } = {}) {
  const secrets = toolSecretHost(spec, prompt ? { openSetup } : {});
  const net = Hub.net?.toolHost ? Hub.net.toolHost(spec, { signal, prompt }) : null;
  const call = (method, args) => {
    const m = String(method);
    if (!prompt && m === 'secrets.setup') return Promise.resolve(false);
    if (!m.startsWith('net.')) return secrets.call(m, args);
    if (!net) return Promise.reject(new Error("This DevHub build doesn't let tools use the network"));
    // Every broker call is treated as async, even one that fails before it starts.
    return Promise.resolve().then(() => net.call(m, args));
  };
  return { call, net };
}

/** Runs a script tool once in a fresh worker, with no prompts. Resolves the normalized result. */
function runInBackground(spec, { input, params }) {
  const ctrl = new AbortController();
  const host = scriptToolHost(spec, { signal: ctrl.signal, prompt: false });
  const runner = createScriptRunner({ hostCall: host.call });
  return new Promise(resolve => {
    runner.run({ code: spec.code, input, params }, res => {
      ctrl.abort();
      if (res.session) {
        res.session.stop();
        resolve({ kind: 'error', error: "A live tool can't run on a schedule", ms: res.ms });
        return;
      }
      resolve(res);
    });
  });
}

export const toolRuns = {
  /** The latest stored result for a tool: { result, at, ms, reason } / { error, at, reason } / null. */
  async latest(id) {
    if (!cache.has(id)) cache.set(id, await readScoped(latestKey(id)));
    return cache.get(id);
  },
  /** Synchronous peek at what latest() last loaded. */
  peek(id) {
    return cache.get(id) ?? null;
  },
  isRunning(id) {
    return running.has(id);
  },
  async settings(id) {
    return readScoped(settingsKey(id));
  },
  /** Remembers what the user last ran the tool with, for scheduled runs. */
  async saveSettings(id, { input, params }) {
    await writeScoped(settingsKey(id), { input: String(input ?? ''), params: { ...(params || {}) } });
  },
  /** Records a result from any run (the tool view, a scheduled run, Refresh on Home). */
  async record(id, res, reason = 'manual') {
    const result = storableResult(res);
    if (!result) return;
    const prev = cache.get(id);
    let entry;
    // Preserve the last valid non-error result when a refresh/scheduled run fails so the Home slot never blanks out.
    if (result.kind === 'error' && prev && prev.result && prev.result.kind !== 'error') {
      entry = {
        ...prev,
        lastError: { message: result.error || 'Run failed', at: Date.now(), reason },
      };
    } else {
      entry = { result, at: Date.now(), ms: typeof res.ms === 'number' ? res.ms : null, reason };
    }
    cache.set(id, entry);
    await writeScoped(latestKey(id), entry);
    emit(id);
  },
  async clearSettings(id) {
    try {
      await idb.delScoped('tool', settingsKey(id));
    } catch (e) {}
  },
  async forget(id) {
    cache.delete(id);
    running.delete(id);
    try {
      await idb.delScoped('tool', latestKey(id));
      await idb.delScoped('tool', settingsKey(id));
    } catch (e) {}
  },
  /**
   * Runs a tool now with its saved settings (or its sample input and default fields) and records the
   * result. Used by scheduled runs and the Home slot's Refresh button. Never prompts.
   */
  async run(spec, reason = 'manual') {
    if (!spec || spec.mode !== 'script' || running.has(spec.id)) return null;
    if (!trustStore.isTrusted('tool', spec)) return null;
    running.add(spec.id);
    emit(spec.id);
    try {
      // A locked vault or a host that still needs the user's OK ends the run with a message (no prompts).
      const saved = await this.settings(spec.id);
      const input = saved ? saved.input : spec.sampleInput || '';
      const params = { ...defaultParams(spec), ...(saved?.params || {}) };
      const res = await runInBackground(spec, { input, params });
      running.delete(spec.id);
      await this.record(spec.id, res, reason);
      return res;
    } finally {
      if (running.delete(spec.id)) emit(spec.id);
    }
  },
  /** Milliseconds until a scheduled tool is due (0 = now), or null when it has no schedule. */
  dueIn(spec) {
    const sch = scheduleRequest(spec?.permissions);
    if (!sch) return null;
    const last = cache.get(spec.id)?.at || 0;
    return Math.max(0, last + sch.everyMs - Date.now());
  },
  /** Runs every scheduled tool that is due. */
  async tick() {
    if (typeof document !== 'undefined' && document.hidden) return;
    for (const spec of listTools()) {
      if (!canRunScheduled(spec) || running.has(spec.id)) continue;
      await this.latest(spec.id);
      if (this.dueIn(spec) === 0) this.run(spec, 'schedule');
    }
  },
  /** Starts the scheduler. list() returns the custom tool specs; defaults(spec) their default field values. */
  start({ list, defaults } = {}) {
    if (list) listTools = list;
    if (defaults) defaultParams = defaults;
    if (timer) return;
    timer = setInterval(() => this.tick(), TICK_MS);
    if (typeof document !== 'undefined') {
      onVisible = () => {
        if (!document.hidden) this.tick();
      };
      document.addEventListener('visibilitychange', onVisible);
    }
    // Catch up as soon as DevHub goes Online again.
    offConnection = connection.onChange(() => {
      if (!connection.isOffline()) this.tick();
    });
    setTimeout(() => this.tick(), 2000);
  },
  stop() {
    clearInterval(timer);
    timer = null;
    if (onVisible) document.removeEventListener('visibilitychange', onVisible);
    onVisible = null;
    if (offConnection) offConnection();
    offConnection = null;
  },
  onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** Tests only. */
  _reset() {
    this.stop();
    cache.clear();
    running.clear();
    listeners.clear();
    listTools = () => [];
    defaultParams = () => ({});
  },
};
