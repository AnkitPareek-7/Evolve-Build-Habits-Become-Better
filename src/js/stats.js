/*
 * Schedule-aware statistics. Pure functions (no page code), so they can be tested on their own.
 *
 * A habit looks like { days: [1, 3, 5], start: "2026-11-02", done: { "2026-11-02": true, ... } }
 *   days  = weekdays it is done on (Sunday = 0 ... Saturday = 6)
 *   start = first day it counts when no tracking day is set (the day it was added, or its earliest tick)
 *   done  = ticked days
 *
 * The user can also set one global "tracking day". Every habit then counts from that day, and the boxes before it are locked.
 * Only scheduled days are ever counted, so rest days never lower a score.
 */
import { keyOf } from './config.js';

const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const nextDay = (d) => d.setDate(d.getDate() + 1);

/* First day a habit counts: the tracking day if one is set, otherwise the habit's own start. */
export const startOf = (h, trackStart) => trackStart || h.start;

/*
 * What a grid box should do:
 *   "open"   scheduled, tracked and not in the future  -> can be ticked
 *   "locked" before the tracking day                   -> disabled
 *   "future" after today                               -> disabled
 *   "rest"   not a scheduled weekday                   -> disabled
 *   "extra"  not scheduled but already ticked (old data or a changed schedule) -> enabled so it can be removed
 */
export function cellState(h, date, trackStart, today) {
  const key = keyOf(date);
  if (date > today) return 'future';
  if (trackStart && key < trackStart) return 'locked';
  if (!h.days.includes(date.getDay())) return h.done[key] ? 'extra' : 'rest';
  return 'open';
}

/*
 * Counts scheduled days from..to (inclusive) that are on or after startKey, and how many of them are ticked.
 * pendingKey (optional): a scheduled day that is not ticked yet is skipped, so "today" is never held against you.
 */
export function rangeStats(h, from, to, startKey, pendingKey) {
  let planned = 0, done = 0;
  for (const d = midnight(from); d <= to; nextDay(d)) {
    const key = keyOf(d);
    if (key < startKey || !h.days.includes(d.getDay())) continue;
    if (h.done[key]) { planned++; done++; }
    else if (key !== pendingKey) planned++;
  }
  return { planned, done };
}

/*
 * Target progress over a fixed window of days (used by the "Your Target Progress" card).
 * Window = the `days` days that end on `today`, e.g. 21 days = today and the 20 days before it.
 *   planned = every scheduled day in the window, so it is exactly `days` for an everyday habit
 *   done    = ticked scheduled days in the window that are on or after startKey
 * Days before startKey (the tracking day, or the habit's own start) still sit in the window but count as not done,
 * so a brand-new habit shows its real progress towards the target (e.g. 3 ticks in a 21-day window = 3 of 21).
 * Rest days are not in `planned`, so a habit with a lighter schedule is not held to a daily standard.
 */
export function windowStats(h, today, days, startKey) {
  const end = midnight(today);
  let planned = 0, done = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
    if (!h.days.includes(d.getDay())) continue;
    planned++;
    const key = keyOf(d);
    if (h.done[key] && key >= startKey) done++;
  }
  return { planned, done };
}