/* Habit data: creation, validation, repair of saved data and the tracking day. No page code, so it can be tested alone. */
import {
  COLORS, DEFAULT_DAYS, HEX_RE, ID_RE, NAME_MAX, NOTE_MAX, STORAGE_KEY, TARGET_VALUE_MAX, TRACK_KEY, UNIT_MAX, WEEK_ORDER,
  isRealDate, keyOf, lsGet, parseKey, readJSON, uid
} from './config.js';

const isPlainObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const isValidTargetVal = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= TARGET_VALUE_MAX;

/* Weekdays: 1 to 7 different numbers from 0 (Sunday) to 6 (Saturday) */
export const validDays = (d) => Array.isArray(d) && d.length >= 1 && d.length <= 7 &&
  d.every((n) => WEEK_ORDER.includes(n)) && new Set(d).size === d.length;
export const sortDays = (d) => [...d].sort((a, b) => WEEK_ORDER.indexOf(a) - WEEK_ORDER.indexOf(b));
const normGoal = (g) => (Number.isInteger(g) && g >= 1 && g <= 7 ? g : 7);

export const isMeasure = (h) => !!h && h.kind === 'measure' && isValidTargetVal(h.target);
export const habitValue = (h, key) => {
  if (!h || !isPlainObject(h.values)) return 0;
  const v = h.values[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
};
export const habitNote = (h, key) => (h && isPlainObject(h.notes) && typeof h.notes[key] === 'string' ? h.notes[key] : '');
export const normTarget = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(TARGET_VALUE_MAX, Math.round(n * 10) / 10);
};
export const normUnit = (u) => (typeof u === 'string' ? u.trim().slice(0, UNIT_MAX).trim() : '');

/*
 * Old habits only had a "times a week" number. Pick the weekdays the person really used most
 * (ties and empty slots fall back to the usual pattern for that number), so their history still lines up.
 */
export function inferDays(done, goal) {
  const counts = new Map();
  for (const k of Object.keys(done)) {
    if (!isRealDate(k)) continue;
    const wd = parseKey(k).getDay();
    counts.set(wd, (counts.get(wd) || 0) + 1);
  }
  const used = WEEK_ORDER.filter((d) => counts.get(d))
    .sort((a, b) => counts.get(b) - counts.get(a) || WEEK_ORDER.indexOf(a) - WEEK_ORDER.indexOf(b));
  const picked = used.slice(0, goal);
  for (const d of [...DEFAULT_DAYS[goal], ...WEEK_ORDER]) {
    if (picked.length >= goal) break;
    if (!picked.includes(d)) picked.push(d);
  }
  return sortDays(picked);
}

/*
 * Moves a weekday selection to exactly n days when the person changes "Frequency":
 *  - going up: keep their days and add the usual ones until there are n;
 *  - going down: use the usual spread for n (e.g. Mon/Wed/Fri for 3) if their days include it, otherwise keep the first n.
 */
export function fitDays(current, n) {
  const days = sortDays(current);
  if (days.length === n) return days;
  if (days.length > n) {
    const usual = DEFAULT_DAYS[n];
    return usual.every((d) => days.includes(d)) ? sortDays(usual) : days.slice(0, n);
  }
  for (const d of [...DEFAULT_DAYS[n], ...WEEK_ORDER]) {
    if (days.length >= n) break;
    if (!days.includes(d)) days.push(d);
  }
  return sortDays(days);
}

export const makeHabit = (name, color, days, customColor = false, opts = {}) => {
  const sorted = sortDays(days);
  const habit = { id: uid(), name, color, goal: sorted.length, days: sorted, start: keyOf(new Date()), done: {} };
  if (customColor) habit.customColor = true;
  if (opts && opts.kind === 'measure') {
    const target = normTarget(opts.target);
    if (target) {
      habit.kind = 'measure';
      habit.target = target;
      const unit = normUnit(opts.unit);
      if (unit) habit.unit = unit;
    }
  }
  return habit;
};
export const defaultHabits = () => ['Habit 1', 'Habit 2', 'Habit 3'].map((name, i) => makeHabit(name, COLORS[i], WEEK_ORDER));

const validValuesMap = (v) => v === undefined || (isPlainObject(v) && Object.entries(v).every(
  ([k, n]) => isRealDate(k) && typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= TARGET_VALUE_MAX
));
const validNotesMap = (n) => n === undefined || (isPlainObject(n) && Object.entries(n).every(
  ([k, s]) => isRealDate(k) && typeof s === 'string' && s.length > 0 && s.length <= NOTE_MAX
));

export const isHabit = (h) => isPlainObject(h) && typeof h.id === 'string' && ID_RE.test(h.id) && typeof h.name === 'string' &&
  typeof h.color === 'string' && HEX_RE.test(h.color) && typeof h.start === 'string' && isRealDate(h.start) &&
  (h.customColor === undefined || typeof h.customColor === 'boolean') &&
  (h.kind === undefined || h.kind === 'check' || (h.kind === 'measure' && isValidTargetVal(h.target))) &&
  (h.target === undefined || isValidTargetVal(h.target)) &&
  (h.unit === undefined || (typeof h.unit === 'string' && h.unit.length <= UNIT_MAX)) &&
  validValuesMap(h.values) && validNotesMap(h.notes) &&
  validDays(h.days) && sortDays(h.days).every((d, i) => d === h.days[i]) && h.goal === h.days.length &&
  isPlainObject(h.done) && Object.keys(h.done).every((k) => isRealDate(k));
export const isHabits = (d) => Array.isArray(d) && d.every(isHabit) && new Set(d.map((h) => h.id)).size === d.length;

/* Rebuilds one stored habit: keeps every ticked day, value and note, replacing only what is broken, unsafe or missing */
function cleanHabit(h, i, ids) {
  if (!isPlainObject(h)) return null;
  const done = {};
  if (isPlainObject(h.done)) for (const k of Object.keys(h.done)) if (isRealDate(k) && h.done[k]) done[k] = true;

  const kind = h.kind === 'measure' ? 'measure' : 'check';
  const target = kind === 'measure' ? (normTarget(h.target) || 1) : null;
  const unit = kind === 'measure' ? normUnit(h.unit) : '';

  const values = {};
  if (isPlainObject(h.values)) {
    for (const [k, raw] of Object.entries(h.values)) {
      if (!isRealDate(k)) continue;
      const v = normTarget(raw);
      if (!v) continue;
      values[k] = v;
      if (kind === 'measure' && v >= target) done[k] = true;
    }
  }

  const notes = {};
  if (isPlainObject(h.notes)) {
    for (const [k, raw] of Object.entries(h.notes)) {
      if (!isRealDate(k) || typeof raw !== 'string') continue;
      const text = raw.trim().slice(0, NOTE_MAX).trim();
      if (text) notes[k] = text;
    }
  }

  const activeKeys = [...Object.keys(done), ...Object.keys(values)].sort();
  const first = activeKeys[0];
  let start = typeof h.start === 'string' && isRealDate(h.start) ? h.start : (first || keyOf(new Date()));
  if (first && first < start) start = first;
  let id = typeof h.id === 'string' && ID_RE.test(h.id) ? h.id : uid();
  while (ids.has(id)) id = uid();
  ids.add(id);
  const name = typeof h.name === 'string' ? h.name.trim().slice(0, NAME_MAX).trim() : '';
  const days = validDays(h.days) ? sortDays(h.days) : inferDays(done, normGoal(h.goal));
  const cleaned = {
    id,
    name: name || `Habit ${i + 1}`,
    color: typeof h.color === 'string' && HEX_RE.test(h.color) ? h.color : COLORS[i % COLORS.length],
    goal: days.length,
    days,
    start,
    done
  };
  if (h.customColor === true) cleaned.customColor = true;
  if (kind === 'measure') {
    cleaned.kind = 'measure';
    cleaned.target = target;
    if (unit) cleaned.unit = unit;
  }
  if (Object.keys(values).length) cleaned.values = values;
  if (Object.keys(notes).length) cleaned.notes = notes;
  return cleaned;
}

/* Returns the cleaned list, or null when nothing is recoverable (the caller then falls back to defaults) */
export const repairHabits = (data) => {
  if (!Array.isArray(data)) return null;
  const ids = new Set();
  const cleaned = data.map((h, i) => cleanHabit(h, i, ids)).filter(Boolean);
  return cleaned.length ? cleaned : null;
};

export const loadHabits = () => readJSON(STORAGE_KEY, isHabits, defaultHabits, repairHabits);

/* The "tracking day" is one date for everything. null means it hasn't been set. */
export const loadTrackStart = () => {
  const v = lsGet(TRACK_KEY);
  return isRealDate(v) ? v : null;
};