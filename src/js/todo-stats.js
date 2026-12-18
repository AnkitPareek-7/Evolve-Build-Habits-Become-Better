/*
 * To-do statistics. Pure functions (no page code), so they can be tested on their own.
 *
 * The to-do store looks like { "2026-12-09": [{ id, text, color, done }, ...], ... }
 *   A day is "recorded" when it has at least one task.
 *   Completion rate = ticked tasks / recorded tasks. Days with no tasks are not counted.
 *   Days after today are never counted ("so far").
 *
 * Weeks follow the habit grid: Week 1 = days 1-7 of the month, Week 2 = days 8-14, and so on (the last one may be shorter).
 */
import { keyOf } from './config.js';

const parseKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const totals = (tasks, done, days) => ({ tasks, done, days, rate: tasks ? (done / tasks) * 100 : null });

/* Tasks, ticked tasks and completion rate (a percentage, or null when there are no tasks) of one day */
export function dayTotals(store, key) {
  const list = store[key] || [];
  return totals(list.length, list.filter((t) => t.done).length, list.length ? 1 : 0);
}

/* The most recent recorded day strictly before `key`: { key, date, ...totals }, or null */
export function previousRecorded(store, key) {
  const found = Object.keys(store).filter((k) => k < key && store[k].length).sort().pop();
  return found ? { key: found, date: parseKey(found), ...dayTotals(store, found) } : null;
}

/* Which week of its month a date is in: { n, from, to } (day numbers) */
export function weekOf(date) {
  const n = Math.ceil(date.getDate() / 7), last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return { n, from: (n - 1) * 7 + 1, to: Math.min(n * 7, last) };
}

/* Totals for days from..to of month m (0-11) in year y, never counting days after today: { tasks, done, days, rate } */
export function rangeTotals(store, y, m, from, to, today) {
  const todayKey = keyOf(today);
  let tasks = 0, done = 0, days = 0;
  for (let d = from; d <= to; d++) {
    const key = keyOf(new Date(y, m, d));
    if (key > todayKey) break;
    const list = store[key];
    if (!list || !list.length) continue;
    tasks += list.length; done += list.filter((t) => t.done).length; days++;
  }
  return totals(tasks, done, days);
}

/*
 * Everything the four stat boxes show for the day being viewed:
 *   day   = that day            last  = the latest recorded day before it
 *   month = the month it is in  week  = the week it is in (with n, from, to)
 */
export function todoStats(store, date, today) {
  const y = date.getFullYear(), m = date.getMonth(), w = weekOf(date);
  return {
    day: dayTotals(store, keyOf(date)),
    last: previousRecorded(store, keyOf(date)),
    month: { y, m, ...rangeTotals(store, y, m, 1, new Date(y, m + 1, 0).getDate(), today) },
    week: { ...w, ...rangeTotals(store, y, m, w.from, w.to, today) }
  };
}