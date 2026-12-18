/* =============================================================================
   SCHEDULE PERMISSION: `permissions.schedule` lets a script tool run by itself
   (see tool-runs.js). Registered as a permission extension, so only builds
   with runtime custom tools carry it.

     permissions: { schedule: { every: '5m' } }   // or just '5m'; 1 minute to 1 day
   ============================================================================= */
import { definePermission } from './permissions.js';

// A scheduled tool runs at most once a minute and at least once a day.
export const MIN_SCHEDULE_MS = 60 * 1000;
export const MAX_SCHEDULE_MS = 24 * 60 * 60 * 1000;

/** "90s", "5m", "2h", "1d" or a number of seconds, in ms. null when it isn't a duration. */
export function parseEvery(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v * 1000) : null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|m|h|d)?\s*$/i.exec(String(v ?? ''));
  if (!m) return null;
  const unit = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[(m[2] || 's').toLowerCase()];
  return Math.round(Number(m[1]) * unit) || null;
}

/** "every 5 min" style text for a schedule. */
export function describeEvery(ms) {
  if (ms % 864e5 === 0) return ms === 864e5 ? 'once a day' : `every ${ms / 864e5} days`;
  if (ms % 36e5 === 0) return ms === 36e5 ? 'every hour' : `every ${ms / 36e5} h`;
  if (ms % 6e4 === 0) return ms === 6e4 ? 'every minute' : `every ${ms / 6e4} min`;
  return `every ${Math.round(ms / 1000)} s`;
}

/** The tool's schedule ({ everyMs }), or null. */
export const scheduleRequest = perms => (perms && perms.schedule && perms.schedule.everyMs ? perms.schedule : null);

definePermission('schedule', {
  normalize(raw, { allowNetwork }) {
    if (!allowNetwork) return { error: 'Only script tools can run on a schedule' };
    // { every: "5m" } as written, or { everyMs } once normalized (tools are re-checked when registered).
    const everyMs =
      raw && typeof raw === 'object'
        ? typeof raw.everyMs === 'number'
          ? raw.everyMs
          : parseEvery(raw.every)
        : parseEvery(raw);
    if (!everyMs) return { error: 'permissions.schedule.every must be a duration like "5m", "1h" or "1d"' };
    if (everyMs < MIN_SCHEDULE_MS || everyMs > MAX_SCHEDULE_MS) {
      return { error: 'permissions.schedule.every must be between 1 minute and 1 day' };
    }
    return { value: { everyMs } };
  },
  canonical: v => v.everyMs,
  capability: v => ({
    label: 'Runs on a Schedule',
    detail: `Runs by itself ${describeEvery(v.everyMs)} while DevHub is open, with the settings you last ran it with`,
  }),
});
