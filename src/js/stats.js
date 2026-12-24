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

/*
 * Schedule-aware streaks counting only scheduled days from startKey through today.
 * Rest days never break or inflate a streak. Today is skipped for the current streak
 * when it has not been ticked yet, matching Consistency.
 */
export function habitStreaks(h, today, startKey) {
  const end = midnight(today);
  const todayKey = keyOf(end);
  if (startKey > todayKey || !h.days.length) return { current: 0, longest: 0 };

  let longest = 0, run = 0;
  for (const d = new Date(Number(startKey.slice(0, 4)), Number(startKey.slice(5, 7)) - 1, Number(startKey.slice(8, 10))); d <= end; nextDay(d)) {
    if (!h.days.includes(d.getDay())) continue;
    if (h.done[keyOf(d)]) { run++; if (run > longest) longest = run; }
    else run = 0;
  }

  let current = 0;
  const start = new Date(Number(startKey.slice(0, 4)), Number(startKey.slice(5, 7)) - 1, Number(startKey.slice(8, 10)));
  for (const d = new Date(end.getFullYear(), end.getMonth(), end.getDate()); d >= start; d.setDate(d.getDate() - 1)) {
    if (!h.days.includes(d.getDay())) continue;
    const key = keyOf(d);
    if (h.done[key]) current++;
    else if (key !== todayKey) break;
  }

  return { current, longest };
}

/*
 * Builds a calendar-year activity heatmap aggregating scheduled completion across all habits.
 * Each day stores completed/planned counts, notesCount, intensity level (0-4), and future flag.
 * Unticked today is excluded from totalPlanned so it never penalizes the yearly rate.
 */
export function yearlyHeatmapData(habits, year, trackStart, today) {
  const todayEnd = midnight(today);
  const todayKey = keyOf(todayEnd);
  const jan1 = new Date(year, 0, 1);
  const dec31 = new Date(year, 11, 31);
  const starts = habits.map((h) => startOf(h, trackStart));

  const cells = [];
  let activeDays = 0, totalDone = 0, totalPlanned = 0, bestStreak = 0, run = 0;

  for (const d = new Date(jan1.getFullYear(), jan1.getMonth(), jan1.getDate()); d <= dec31; nextDay(d)) {
    const key = keyOf(d);
    const wd = d.getDay();
    const future = d > todayEnd;
    let planned = 0, done = 0, notesCount = 0;

    if (!future) {
      for (let i = 0; i < habits.length; i++) {
        const h = habits[i];
        if (h.notes && h.notes[key]) notesCount++;
        if (key < starts[i] || !h.days.includes(wd)) continue;
        if (h.done[key]) { planned++; done++; }
        else if (key !== todayKey) planned++;
      }
      totalPlanned += planned;
      totalDone += done;
      if (done > 0) {
        activeDays++;
        run++;
        if (run > bestStreak) bestStreak = run;
      } else if (key !== todayKey) {
        run = 0;
      }
    }

    const ratio = planned > 0 ? Math.min(1, done / planned) : (done > 0 ? 1 : 0);
    const level = done === 0 ? 0 : ratio >= 1 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
    cells.push({ key, date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), dow: wd, month: d.getMonth(), day: d.getDate(), future, planned, done, notesCount, ratio, level });
  }

  const rate = totalPlanned > 0 ? Math.min(100, (totalDone / totalPlanned) * 100) : null;
  return { year, activeDays, totalDone, totalPlanned, rate, bestStreak, cells };
}

/*
 * Month-over-month overall completion trend ending on (endYear, endMonth).
 * Aggregates every habit's scheduled completions per month (excluding unticked today).
 */
export function monthlyTrendData(habits, endYear, endMonth, count, trackStart, today) {
  const todayEnd = midnight(today);
  const todayKey = keyOf(todayEnd);
  const out = [];

  for (let i = count - 1; i >= 0; i--) {
    const first = new Date(endYear, endMonth - i, 1);
    const y = first.getFullYear();
    const m = first.getMonth();
    const last = new Date(y, m + 1, 0);
    const isFuture = first > todayEnd;
    const isCurrent = y === todayEnd.getFullYear() && m === todayEnd.getMonth();
    const to = last < todayEnd ? last : todayEnd;

    let planned = 0, done = 0;
    if (!isFuture) {
      for (const h of habits) {
        const k = rangeStats(h, first, to, startOf(h, trackStart), todayKey);
        planned += k.planned;
        done += k.done;
      }
    }

    const rate = planned > 0 ? Math.min(100, (done / planned) * 100) : null;
    out.push({
      year: y,
      month: m,
      shortLabel: first.toLocaleDateString('en-US', { month: 'short' }),
      label: first.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
      planned,
      done,
      rate,
      isFuture,
      isCurrent
    });
  }

  return out;
}