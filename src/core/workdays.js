/* =============================================================================
   WORKING DAYS: which weekdays the person works (0 = Sunday). Set in Customize >
   Workspace. Any tool that counts working days reads it from here.
   ============================================================================= */
import { store } from './storage.js';

// choices of the menu that used to be on the Standup slot, so an earlier selection stays
const OLD_WEEKS = {
  'mon-fri': [1, 2, 3, 4, 5],
  'sun-thu': [0, 1, 2, 3, 4],
  'mon-sat': [1, 2, 3, 4, 5, 6],
  all: [0, 1, 2, 3, 4, 5, 6],
};

function regionDefault() {
  try {
    const loc = new Intl.Locale(navigator.language);
    const info = loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo;
    const weekend = (info && info.weekend) || [];
    if (weekend.includes(5) && weekend.includes(6)) return OLD_WEEKS['sun-thu'];
  } catch (e) {}
  return OLD_WEEKS['mon-fri'];
}

export function getWorkdays() {
  const saved = store.get('workdays', null);
  if (Array.isArray(saved)) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter(d => saved.includes(d));
    if (days.length) return days;
  }
  return OLD_WEEKS[store.get('standup-week', '')] || regionDefault();
}

export const setWorkdays = days => store.set('workdays', days);

/** The first day after the longest weekend; Monday when every day is a working day. */
export function weekStart(days) {
  let start = 1,
    longest = 0;
  for (const d of days) {
    let off = 0;
    while (off < 6 && !days.includes((d + 6 - off) % 7)) off++;
    if (off > longest) [start, longest] = [d, off];
  }
  return start;
}
