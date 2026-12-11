/* Daily notes: one note per day, kept in your data (and the data file) under "notes" as
   { items: [{ id: 'YYYY-MM-DD', text, updated }] }. Items with an id merge one by one when
   the data file changed on two PCs. Empty notes are dropped. */
import DevHub from '../../core/hub.js';

const KEY = 'notes';
const items = () => {
  const d = DevHub.data.get(KEY, null);
  return d && Array.isArray(d.items) ? d.items.filter(n => n && typeof n.id === 'string') : [];
};
export const notes = {
  get: day => (items().find(n => n.id === day) || {}).text || '',
  set(day, text) {
    const list = items().filter(n => n.id !== day);
    if (String(text || '').trim()) list.push({ id: day, text, updated: Date.now() });
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    DevHub.data.set(KEY, { items: list });
  },
  days: () =>
    items()
      .map(n => n.id)
      .sort(),
  on: fn => DevHub.data.on(KEY, fn),
};
export const dayStr = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const shiftDay = (day, n) => {
  const [y, m, d] = day.split('-').map(Number);
  return dayStr(new Date(y, m - 1, d + n));
};
export const dayDate = day => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};
