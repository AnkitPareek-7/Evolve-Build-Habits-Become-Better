/* Application entry point: init modules, midnight rollover & multi-tab sync */
import { $, STORAGE_KEY, TARGET_KEY, THEME_KEY, TODO_KEY, TRACK_KEY, keyOf, setStorageErrorHandler, todayDate } from './config.js';
import { buildBackup, buildHabitsCsv, parseBackup } from './backup.js';
import { getTheme, initThemeSwitch, setThemeValue, syncThemeFromStorage } from './theme.js';
import { hideToast, showNotice, showUndo } from './effects.js';
import { getHabitsSnapshot, initHabits, onHabitsDayRollover, renderHabits, replaceHabitsState, syncHabitsFromStorage } from './habits.js';
import { getTodosSnapshot, initTodos, onTodosDayRollover, renderTodos, replaceTodos, syncTodosFromStorage } from './todos.js';
import './info.js';

let lastStorageWarn = 0;
setStorageErrorHandler(() => {
  const now = Date.now();
  if (now - lastStorageWarn < 10000) return;
  lastStorageWarn = now;
  showNotice('Could not save changes — browser storage may be full or blocked.');
});

initThemeSwitch(() => {
  renderHabits();
  renderTodos();
});
initHabits();
initTodos();

/* Layered concentric soft-blurred halo bands sweeping from lower-right (tinted via theme CSS variables) */
(function mountTitleArt() {
  const host = document.querySelector('.title-art');
  if (!host) return;

  /* Outer-to-inner elliptical rings matching the velvety stepped glow of the reference image */
  const bands = [
    { cx: 790, cy: 315, rx: 690, ry: 445, rot: -10, stroke: 74, col: 'var(--halo-outer)', op: 'var(--halo-op-1)' },
    { cx: 810, cy: 305, rx: 525, ry: 350, rot: -10, stroke: 68, col: 'var(--halo-mid)', op: 'var(--halo-op-2)' },
    { cx: 828, cy: 295, rx: 365, ry: 255, rot: -10, stroke: 62, col: 'var(--halo-inner)', op: 'var(--halo-op-3)' }
  ].map(({ cx, cy, rx, ry, rot, stroke, col, op }) =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${cx} ${cy})" fill="none" style="stroke:${col};stroke-opacity:${op}" stroke-width="${stroke}" />`
  ).join('');

  host.innerHTML = `<svg class="title-halo-svg" viewBox="0 0 1200 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <radialGradient id="haloCore" cx="50%" cy="50%" r="50%">
        <stop offset="0%" style="stop-color:var(--halo-core-1)" stop-opacity="0.60" />
        <stop offset="48%" style="stop-color:var(--halo-core-2)" stop-opacity="0.38" />
        <stop offset="82%" style="stop-color:var(--halo-core-3)" stop-opacity="0.16" />
        <stop offset="100%" style="stop-color:var(--halo-core-3)" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- Soft concentric outer halo bands -->
    ${bands}

    <!-- Luminous inner dome anchored near lower-right -->
    <ellipse cx="842" cy="288" rx="285" ry="188" transform="rotate(-10 842 288)" fill="url(#haloCore)" />
  </svg>`;
})();

/* ---------- Backup & Export dialog (JSON backup, Habits CSV, JSON import with Undo) ---------- */
const dataDialog = $('dataDialog');
const dataStatus = $('dataStatus');
const importFile = $('importFile');

const setDataStatus = (msg, isError = false) => {
  dataStatus.textContent = msg;
  dataStatus.classList.toggle('is-error', isError);
  dataStatus.hidden = !msg;
};

const downloadText = (filename, content, mime) => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

$('dataBtn').addEventListener('click', () => { setDataStatus(''); dataDialog.showModal(); });
$('dataClose').addEventListener('click', () => dataDialog.close());
dataDialog.addEventListener('click', (e) => { if (e.target === dataDialog) dataDialog.close(); });

$('exportJsonBtn').addEventListener('click', () => {
  const h = getHabitsSnapshot();
  const payload = buildBackup({
    habits: h.habits,
    todos: getTodosSnapshot(),
    targetDays: h.targetDays,
    trackStart: h.trackStart,
    theme: getTheme()
  });
  downloadText(`evolve-backup-${keyOf(todayDate())}.json`, JSON.stringify(payload, null, 2), 'application/json');
  setDataStatus('JSON backup downloaded.');
});

$('exportCsvBtn').addEventListener('click', () => {
  const h = getHabitsSnapshot();
  const csv = buildHabitsCsv(h.habits, h.trackStart, todayDate());
  downloadText(`evolve-habits-${keyOf(todayDate())}.csv`, csv, 'text/csv;charset=utf-8');
  setDataStatus('Habits CSV downloaded.');
});

$('importJsonBtn').addEventListener('click', () => {
  importFile.value = '';
  importFile.click();
});

importFile.addEventListener('change', async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    setDataStatus('Backup file is too large (max 5 MB).', true);
    return;
  }
  let text;
  try { text = await file.text(); } catch { setDataStatus('Could not read that file.', true); return; }
  const result = parseBackup(text);
  if (!result.ok) { setDataStatus(result.error, true); return; }

  const prevHabits = getHabitsSnapshot();
  const prevTodos = getTodosSnapshot();
  const prevTheme = getTheme();
  const next = result.data;

  if (next.theme) setThemeValue(next.theme);
  if (next.habits) replaceHabitsState({ habits: next.habits, targetDays: next.targetDays, trackStart: next.trackStart });
  else replaceHabitsState({ targetDays: next.targetDays, trackStart: next.trackStart });
  replaceTodos(next.todos);
  dataDialog.close();

  showUndo('Backup imported', () => {
    setThemeValue(prevTheme);
    replaceHabitsState(prevHabits);
    replaceTodos(prevTodos);
  });
});

let lastToday = todayDate();
function checkNewDay() {
  const today = todayDate();
  if (today.getTime() === lastToday.getTime()) return;
  const dayDelta = Math.round((today - lastToday) / 864e5);
  const monthDelta = (today.getFullYear() - lastToday.getFullYear()) * 12 + today.getMonth() - lastToday.getMonth();
  lastToday = today;
  onHabitsDayRollover(today, monthDelta);
  onTodosDayRollover(dayDelta);
}

setInterval(checkNewDay, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkNewDay(); });
window.addEventListener('focus', checkNewDay);

window.addEventListener('storage', (e) => {
  if (e.key !== null && ![STORAGE_KEY, TARGET_KEY, TODO_KEY, THEME_KEY, TRACK_KEY].includes(e.key)) return;
  hideToast();
  syncThemeFromStorage();
  syncHabitsFromStorage();
  syncTodosFromStorage();
});