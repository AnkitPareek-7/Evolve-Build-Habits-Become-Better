/* Pure JSON backup, import validation, and CSV export helpers (DOM-free for unit testing) */
import { fmtNum, HEX_RE, ID_RE, TARGET_DEFAULT, TARGET_MAX, THEMES, TODO_MAX, WEEK,
  hasOwn, isRealDate, keyOf, pickColor, uid
} from './config.js';
import { isMeasure, repairHabits } from './habit-data.js';
import { habitStreaks, startOf } from './stats.js';

const isPlainObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

const cleanTask = (t, ids) => {
  if (!isPlainObject(t)) return null;
  const text = typeof t.text === 'string' ? t.text.trim().slice(0, TODO_MAX).trim() : '';
  if (!text) return null;
  let id = typeof t.id === 'string' && ID_RE.test(t.id) ? t.id : uid();
  while (ids.has(id)) id = uid();
  ids.add(id);
  return {
    id,
    text,
    color: typeof t.color === 'string' && HEX_RE.test(t.color) ? t.color : pickColor([]),
    done: t.done === true
  };
};

export function repairTodoStore(data) {
  if (Array.isArray(data)) {
    const ids = new Set();
    const list = data.map((t) => cleanTask(t, ids)).filter(Boolean);
    return list.length ? { [keyOf(new Date())]: list } : {};
  }
  if (!isPlainObject(data)) return null;
  const store = {};
  for (const k of Object.keys(data)) {
    if (!isRealDate(k) || !Array.isArray(data[k])) continue;
    const ids = new Set();
    const list = data[k].map((t) => cleanTask(t, ids)).filter(Boolean);
    if (list.length) store[k] = list;
  }
  return store;
}

export function buildBackup({ habits, todos, targetDays, trackStart, theme }) {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    habits,
    todos,
    targetDays,
    trackStart: trackStart || null,
    theme
  };
}

export function parseBackup(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { return { ok: false, error: 'That file is not valid JSON.' }; }
  if (!isPlainObject(data)) return { ok: false, error: 'Backup file format is not recognized.' };

  const habits = Array.isArray(data.habits) ? repairHabits(data.habits) : null;
  const todos = data.todos !== undefined ? repairTodoStore(data.todos) : {};
  if (!habits && (!todos || !Object.keys(todos).length)) {
    return { ok: false, error: 'No valid habits or checklist tasks were found in this backup.' };
  }

  const rawTarget = Number(data.targetDays);
  const targetDays = Number.isInteger(rawTarget) && rawTarget >= 1 ? Math.min(TARGET_MAX, rawTarget) : TARGET_DEFAULT;
  const trackStart = isRealDate(data.trackStart) ? data.trackStart : null;
  const theme = typeof data.theme === 'string' && hasOwn(THEMES, data.theme) ? data.theme : null;

  return {
    ok: true,
    data: { habits, todos: todos || {}, targetDays, trackStart, theme }
  };
}

/* Prefix formula-triggering values so spreadsheet apps treat exported text safely */
const csvCell = (val) => {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export function buildHabitsCsv(habits, trackStart, today) {
  const header = ['Habit', 'Type', 'Daily Goal', 'Start Date', 'Scheduled Days', 'Current Streak', 'Longest Streak', 'Total Completed', 'Notes Count', 'Completed Dates'];
  const rows = [header.map(csvCell).join(',')];
  for (const h of habits) {
    const startKey = startOf(h, trackStart);
    const streaks = habitStreaks(h, today, startKey);
    const dates = Object.keys(h.done).filter((k) => h.done[k]).sort();
    const sched = h.days.map((d) => WEEK.find((w) => w.d === d)?.n.slice(0, 3) || d).join(' ');
    const measurable = isMeasure(h);
    const goalLabel = measurable ? `${fmtNum(h.target)}${h.unit ? ' ' + h.unit : ''}` : '–';
    const notesCount = h.notes ? Object.keys(h.notes).length : 0;
    rows.push([
      h.name,
      measurable ? 'Measurable' : 'Check',
      goalLabel,
      startKey,
      sched,
      streaks.current,
      streaks.longest,
      dates.length,
      notesCount,
      dates.join('; ')
    ].map(csvCell).join(','));
  }
  return rows.join('\r\n');
}
