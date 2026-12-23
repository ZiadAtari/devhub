/* Time zone helpers on top of Intl (no tz database of our own). Pure: no DOM. */

const fmtCache = new Map();
const parts = (zone, date) => {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(zone, f);
  }
  const o = {};
  f.formatToParts(date).forEach(p => (o[p.type] = p.value));
  return {
    y: +o.year,
    mo: +o.month,
    d: +o.day,
    h: +o.hour % 24,
    mi: +o.minute,
    wd: o.weekday,
  };
};
export const wall = parts;

/** Minutes the zone is ahead of UTC at `date` (DST-aware). */
export function offsetMinutes(zone, date = new Date()) {
  const p = parts(zone, date);
  const asUTC = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  return Math.round((asUTC - Math.floor(date.getTime() / 6e4) * 6e4) / 6e4);
}
export const fmtOffset = m => {
  const s = m < 0 ? '-' : '+',
    a = Math.abs(m);
  return `UTC${s}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''}`;
};
/** Difference between two zones in minutes (b - a). */
export const diffMinutes = (a, b, date = new Date()) => offsetMinutes(b, date) - offsetMinutes(a, date);
export const fmtDiff = m => {
  if (!m) return 'same time';
  const a = Math.abs(m);
  return `${m > 0 ? '+' : '−'}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''}h`;
};

export function validZone(z) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z });
    return true;
  } catch (e) {
    return false;
  }
}
export const allZones = () => {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch (e) {
    return ['UTC'];
  }
};
/** "America/New_York" → "New York" */
export const cityOf = z => (z === 'UTC' ? 'UTC' : z.split('/').pop().replace(/_/g, ' '));

/** Find zones by city, region or abbreviation-ish text. */
export function searchZones(q, list = allZones()) {
  q = q.trim().toLowerCase().replace(/\s+/g, '_');
  if (!q) return [];
  const hits = list.filter(z => z.toLowerCase().includes(q));
  return hits
    .sort((a, b) =>
      cityOf(a).toLowerCase().startsWith(q.replace(/_/g, ' '))
        ? -1
        : cityOf(b).toLowerCase().startsWith(q.replace(/_/g, ' '))
          ? 1
          : a.length - b.length,
    )
    .slice(0, 12);
}

/**
 * The 24 hours of `day` (YYYY-MM-DD) in the `base` zone, as UTC instants.
 * Built by stepping from local midnight, so DST days have 23 or 25 hours.
 */
export function hoursOfDay(day, base) {
  const [y, m, d] = day.split('-').map(Number);
  // local midnight of `day` in `base`: start from UTC midnight and correct by the offset (twice, for DST edges)
  let t = Date.UTC(y, m - 1, d);
  for (let i = 0; i < 2; i++) t = Date.UTC(y, m - 1, d) - offsetMinutes(base, new Date(t)) * 6e4;
  const out = [];
  for (let at = t; ; at += 36e5) {
    const p = parts(base, new Date(at));
    if (p.d !== d && out.length) break;
    if (p.d === d) out.push(at);
    if (out.length > 26) break;
  }
  return out;
}

/** How a time of day suits a meeting: work (9–17), edge (8–9, 17–19) or off. */
export const fit = (h, start = 9, end = 17) => {
  const len = (end - start + 24) % 24; // an end before the start runs past midnight
  const d = (h - start + 24) % 24;
  return d < len ? 'work' : d < len + 2 || d === 23 ? 'edge' : 'off';
};
