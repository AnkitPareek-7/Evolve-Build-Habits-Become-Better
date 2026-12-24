/* Daily Checklist with per-date storage & animated progress */
import { $, COLORS, DATE_RE, HEX_RE, ID_RE, TODO_KEY, TODO_MAX, esc, fmt, keyOf, lsSet, readJSON, todayDate, uid } from './config.js';
import { paletteFor } from './theme.js';
import { showUndo, triggerAnim } from './effects.js';
import { todoStats } from './todo-stats.js';

const isTask = (t) => !!t && typeof t.id === 'string' && ID_RE.test(t.id) && typeof t.text === 'string' &&
  typeof t.color === 'string' && HEX_RE.test(t.color) && typeof t.done === 'boolean';
const isTaskList = (a) => Array.isArray(a) && a.every(isTask) && new Set(a.map((t) => t.id)).size === a.length;
const isTodoStore = (d) => isTaskList(d) || (!!d && typeof d === 'object' && !Array.isArray(d) && Object.keys(d).every((k) => DATE_RE.test(k) && isTaskList(d[k])));

/* Rebuilds one stored task, or returns null when it has no usable text */
function cleanTask(t, i, ids) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
  const text = typeof t.text === 'string' ? t.text.trim().slice(0, TODO_MAX).trim() : '';
  if (!text) return null;
  let id = typeof t.id === 'string' && ID_RE.test(t.id) ? t.id : uid();
  while (ids.has(id)) id = uid();
  ids.add(id);
  return {
    id,
    text,
    color: typeof t.color === 'string' && HEX_RE.test(t.color) ? t.color : COLORS[i % COLORS.length],
    done: t.done === true
  };
}
const cleanList = (list) => {
  const ids = new Set();
  return (Array.isArray(list) ? list : []).map((t, i) => cleanTask(t, i, ids)).filter(Boolean);
};

/* Keeps every good task and every good day; only broken entries are dropped or fixed */
function repairTodos(data) {
  if (Array.isArray(data)) {
    const list = cleanList(data);
    return list.length ? { [keyOf(new Date())]: list } : {};
  }
  if (!data || typeof data !== 'object') return null;
  const store = {};
  for (const k of Object.keys(data)) {
    if (!DATE_RE.test(k)) continue;
    const list = cleanList(data[k]);
    if (list.length) store[k] = list;
  }
  return store;
}

function loadTodos() {
  const data = readJSON(TODO_KEY, isTodoStore, () => ({}), repairTodos);
  if (Array.isArray(data)) {
    const store = data.length ? { [keyOf(new Date())]: data } : {};
    lsSet(TODO_KEY, JSON.stringify(store));
    return store;
  }
  return data;
}

let todos = loadTodos();
let todoOffset = 0;

const viewedDate = () => { const t = todayDate(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + todoOffset); };
const dayTasks = () => todos[keyOf(viewedDate())] || [];
const saveTodos = () => lsSet(TODO_KEY, JSON.stringify(todos));

function setDayTasks(list) {
  const key = keyOf(viewedDate());
  if (list.length) todos[key] = list; else delete todos[key];
  saveTodos();
}

/* ---------- Stat boxes: the viewed day, the last recorded day before it, its month and its week ---------- */
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const taskCount = (t) => `${t.done} of ${plural(t.tasks, 'task')}`;
const ratio = (t) => (t.tasks ? `${t.done}/${t.tasks}` : '\u2013');

/* Fills one box. The bar slides to its new width, and glows when it grows because a task was just ticked. */
function setBox(id, { label, sub, rate, title }, celebrate) {
  const box = $(id), fill = box.querySelector('.todo-bar-fill'), val = box.querySelector('.sb-value');
  const was = parseFloat(box.dataset.rate) || 0, now = rate ?? 0;
  if (label !== undefined) box.querySelector('.sb-label').textContent = label;
  val.innerHTML = rate === null || rate === undefined
    ? '\u2013'
    : `${+rate.toFixed(1)}<span class="sb-unit">%</span>`;
  box.querySelector('.sb-sub').textContent = sub;
  box.title = title || '';
  box.dataset.rate = now;
  fill.style.width = `${now}%`;
  if (celebrate && now > was + 0.01) triggerAnim(fill, 'bar-up');
}

function renderTodoStats(celebrate = false) {
  const today = todayDate(), date = viewedDate(), s = todoStats(todos, date, today);
  const short = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  const monthFull = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const endMonth = new Date(date.getFullYear(), date.getMonth(), s.week.to);
  const weekRange = `${s.week.from === s.week.to ? '' : `${s.week.from}\u2013`}${s.week.to}`;
  const dayLabel = todoOffset === 0 ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });

  setBox('sbDay', {
    label: dayLabel,
    sub: ratio(s.day),
    rate: s.day.rate,
    title: s.day.tasks ? `${dayLabel}: ${taskCount(s.day)} (${fmt(s.day.rate)})` : `${dayLabel}: no tasks`
  }, celebrate);
  setBox('sbLast', {
    label: 'Last Recorded Day',
    sub: s.last ? `${short(s.last.date)} \u00b7 ${ratio(s.last)}` : '\u2013',
    rate: s.last?.rate ?? null,
    title: s.last ? `Last Recorded Day (${short(s.last.date)}): ${taskCount(s.last)} (${fmt(s.last.rate)})` : 'No recorded day before this day'
  }, false);
  setBox('sbMonth', {
    label: monthFull,
    sub: s.month.tasks ? `${ratio(s.month)} \u00b7 ${s.month.days}d` : '\u2013',
    rate: s.month.rate,
    title: s.month.tasks ? `${monthFull}: ${taskCount(s.month)} across ${plural(s.month.days, 'day')} (${fmt(s.month.rate)})` : `${monthFull}: no tasks`
  }, celebrate);
  setBox('sbWeek', {
    label: `Week ${s.week.n}`,
    sub: ratio(s.week),
    rate: s.week.rate,
    title: s.week.tasks
      ? `Week ${s.week.n} (${endMonth.toLocaleDateString('en-US', { month: 'short' })} ${weekRange}): ${taskCount(s.week)} (${fmt(s.week.rate)})`
      : `Week ${s.week.n} (${endMonth.toLocaleDateString('en-US', { month: 'short' })} ${weekRange}): no tasks`
  }, celebrate);
}

export function renderTodos() {
  const list = $('todoList'), tasks = dayTasks(), isToday = todoOffset === 0;
  $('todoDateLabel').textContent = viewedDate().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + (isToday ? ' (Today)' : '');
  $('todoNextBtn').disabled = isToday;

  list.innerHTML = !tasks.length ? `<li class="todo-empty">${isToday ? 'No tasks yet. Add one above.' : 'No tasks on this day.'}</li>` : tasks.map((t, i) => {
    const p = paletteFor(t.color, i);
    return `<li class="todo-item${t.done ? ' is-done' : ''}" style="--tc:${p.color};--tcg:${p.grad}"><label class="todo-toggle"><input type="checkbox" class="todo-check sr-only" data-todo="${t.id}" ${t.done ? 'checked' : ''} aria-label="Mark ${esc(t.text)}"><span class="todo-text ${t.done ? 'done' : ''}">${esc(t.text)}</span></label><button type="button" class="todo-delete" data-remove-todo="${t.id}" aria-label="Remove task: ${esc(t.text)}">Remove</button></li>`;
  }).join('');

  renderTodoStats();
}

export function onTodosDayRollover(dayDelta) {
  if (todoOffset !== 0) todoOffset -= dayDelta;
  renderTodos();
}

export function syncTodosFromStorage() {
  todos = loadTodos();
  renderTodos();
}

export function initTodos() {
  $('todoPrevBtn').addEventListener('click', () => { todoOffset--; renderTodos(); });
  $('todoNextBtn').addEventListener('click', () => { if (todoOffset < 0) { todoOffset++; renderTodos(); } });

  $('todoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('todoInput').value.trim();
    if (!text) return;
    const tasks = dayTasks().slice();
    tasks.push({ id: uid(), text: text.slice(0, TODO_MAX), color: COLORS[tasks.length % COLORS.length], done: false });
    $('todoInput').value = '';
    setDayTasks(tasks);
    renderTodos();
  });

  $('todoList').addEventListener('change', (e) => {
    const el = e.target;
    const todo = el.dataset.todo && dayTasks().find((t) => t.id === el.dataset.todo);
    if (!todo) return;
    todo.done = el.checked;
    const item = el.closest('.todo-item');
    item.classList.toggle('is-done', todo.done);
    el.nextElementSibling.classList.toggle('done', todo.done);
    if (todo.done) triggerAnim(item, 'celebrate');
    saveTodos();
    renderTodoStats(todo.done);
  });

  $('todoList').addEventListener('click', (e) => {
    const id = e.target.dataset.removeTodo;
    if (!id) return;
    const key = keyOf(viewedDate()), tasks = dayTasks(), index = tasks.findIndex((t) => t.id === id);
    if (index < 0) return;
    const removed = tasks[index];
    setDayTasks(tasks.filter((t) => t.id !== id));
    renderTodos();
    showUndo(`Removed task "${removed.text}"`, () => {
      const list = (todos[key] || []).slice();
      list.splice(Math.min(index, list.length), 0, removed);
      todos[key] = list;
      saveTodos();
      renderTodos();
    });
  });

  renderTodos();
}