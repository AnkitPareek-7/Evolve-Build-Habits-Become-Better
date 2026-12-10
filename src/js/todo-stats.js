/*
 * To-do statistics. Pure functions (no page code), so they can be tested on their own.
 *
 * The to-do store looks like { "2026-12-09": [{ id, text, color, done }, ...], ... }
 *   A day is "recorded" when it has at least one task.
 *   Completion rate = ticked tasks / recorded tasks. Days with no tasks are not counted.
 *   Days after today are never counted ("so far").
 *
 * Weeks follow the habit charts: Week 1 = days 1-7 of the month, Week 2 = days 8-14, and so on (the last one may be shorter).
 */
import { keyOf } from './config.js';

const tally = (list) => ({ tasks: list.length, done: list.filter((t) => t.done).length });
const parseKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };

/* Recorded day keys that are not in the future, oldest first */
const recordedKeys = (store, today) => {
  const todayKey = keyOf(today);
  return Object.keys(store).filter((k) => k <= todayKey && store[k].length).sort();
};

/* Most recent recorded day on or before today: { key, date, daysAgo, tasks, done }, or null when nothing is recorded */
export function lastRecorded(store, today) {
  const keys = recordedKeys(store, today);
  if (!keys.length) return null;
  const key = keys[keys.length - 1], date = parseKey(key);
  const daysAgo = Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())) / 864e5);
  return { key, date, daysAgo, ...tally(store[key]) };
}

/* Earliest recorded day (a Date), or null. Used to stop the month switcher at the first month with data. */
export function firstRecorded(store, today) {
  const keys = recordedKeys(store, today);
  return keys.length ? parseKey(keys[0]) : null;
}

/* [{ from, to }] day ranges that make up the weeks of a month with n days */
export const weekSpans = (n) => Array.from({ length: Math.ceil(n / 7) }, (_, w) => ({ from: w * 7 + 1, to: Math.min(w * 7 + 7, n) }));

/* Totals for days from..to of month m (0-11) in year y: { tasks, done, days, rate } where rate is a percentage or null */
export function rangeTotals(store, y, m, from, to, today) {
  const todayKey = keyOf(today);
  let tasks = 0, done = 0, days = 0;
  for (let d = from; d <= to; d++) {
    const key = keyOf(new Date(y, m, d));
    if (key > todayKey) break;
    const list = store[key];
    if (!list || !list.length) continue;
    const t = tally(list);
    tasks += t.tasks; done += t.done; days++;
  }
  return { tasks, done, days, rate: tasks ? (done / tasks) * 100 : null };
}

/*
 * Everything the stats section shows for one month.
 *   month: totals for the whole month so far
 *   weeks: one entry per week with its totals, plus
 *          current  = today falls in this week
 *          started  = the week has begun (so an upcoming week can be shown as "not yet")
 */
export function monthStats(store, y, m, today) {
  const n = new Date(y, m + 1, 0).getDate();
  const todayKey = keyOf(today);
  const weeks = weekSpans(n).map((s, i) => ({
    n: i + 1, ...s,
    ...rangeTotals(store, y, m, s.from, s.to, today),
    started: keyOf(new Date(y, m, s.from)) <= todayKey,
    current: keyOf(new Date(y, m, s.from)) <= todayKey && todayKey <= keyOf(new Date(y, m, s.to))
  }));
  return { daysInMonth: n, month: rangeTotals(store, y, m, 1, n, today), weeks };
}