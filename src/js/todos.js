/* Daily Checklist with per-date storage & animated progress */
import { $, HEX_RE, ID_RE, TODO_KEY, TODO_MAX, esc, fmt, isRealDate, keyOf, lsSet, pickColor, readJSON, todayDate, uid } from './config.js';
import { repairTodoStore } from './backup.js';
import { paletteFor } from './theme.js';
import { showUndo, triggerAnim } from './effects.js';
import { todoStats } from './todo-stats.js';

const isTask = (t) => !!t && typeof t.id === 'string' && ID_RE.test(t.id) && typeof t.text === 'string' &&
  typeof t.color === 'string' && HEX_RE.test(t.color) && typeof t.done === 'boolean';
const isTaskList = (a) => Array.isArray(a) && a.every(isTask) && new Set(a.map((t) => t.id)).size === a.length;
const isTodoStore = (d) => !!d && typeof d === 'object' && !Array.isArray(d) &&
  Object.keys(d).every((k) => isRealDate(k) && isTaskList(d[k]));

const loadTodos = () => readJSON(TODO_KEY, isTodoStore, () => ({}), repairTodoStore);

let todos = loadTodos();
let todoOffset = 0;
let editingTodoId = null;

const offsetDate = (offset) => { const t = todayDate(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + offset); };
const viewedDate = () => offsetDate(todoOffset);
const dayTasks = () => todos[keyOf(viewedDate())] || [];
const saveTodos = () => lsSet(TODO_KEY, JSON.stringify(todos));

export const getTodosSnapshot = () => JSON.parse(JSON.stringify(todos));
export function replaceTodos(nextStore) {
  todos = nextStore && typeof nextStore === 'object' ? nextStore : {};
  editingTodoId = null;
  saveTodos();
  renderTodos();
}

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

function carryCandidates() {
  if (todoOffset < 0) return [];
  const prevDate = offsetDate(todoOffset - 1);
  const prevList = todos[keyOf(prevDate)] || [];
  const existing = new Set(dayTasks().map((t) => t.text.trim().toLowerCase()));
  return prevList.filter((t) => !t.done && !existing.has(t.text.trim().toLowerCase()));
}

function renderCarryBanner() {
  const el = $('todoCarry');
  const pending = carryCandidates();
  if (!pending.length) { el.hidden = true; return; }
  const prevDate = offsetDate(todoOffset - 1);
  const fromLabel = todoOffset === 0
    ? 'yesterday'
    : todoOffset === 1
      ? 'today'
      : prevDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  $('todoCarryText').textContent = `${plural(pending.length, 'unfinished task')} from ${fromLabel}`;
  el.hidden = false;
}

function renderTodoStats(celebrate = false) {
  const today = todayDate(), date = viewedDate(), s = todoStats(todos, date, today);
  const short = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  const monthFull = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const endMonth = new Date(date.getFullYear(), date.getMonth(), s.week.to);
  const weekRange = `${s.week.from === s.week.to ? '' : `${s.week.from}\u2013`}${s.week.to}`;
  const isFuture = todoOffset > 0;
  const dayLabel = todoOffset === 0
    ? 'Today'
    : todoOffset === 1
      ? 'Tomorrow'
      : todoOffset === -1
        ? 'Yesterday'
        : date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', ...(date.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });

  setBox('sbDay', {
    label: dayLabel,
    sub: isFuture ? `${s.day.tasks} planned` : ratio(s.day),
    rate: isFuture ? null : s.day.rate,
    title: isFuture
      ? `${dayLabel}: ${plural(s.day.tasks, 'planned task')} (future days aren’t counted in month/week stats)`
      : s.day.tasks ? `${dayLabel}: ${taskCount(s.day)} (${fmt(s.day.rate)})` : `${dayLabel}: no tasks`
  }, !isFuture && celebrate);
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
  }, !isFuture && celebrate);
  setBox('sbWeek', {
    label: `Week ${s.week.n}`,
    sub: ratio(s.week),
    rate: s.week.rate,
    title: s.week.tasks
      ? `Week ${s.week.n} (${endMonth.toLocaleDateString('en-US', { month: 'short' })} ${weekRange}): ${taskCount(s.week)} (${fmt(s.week.rate)})`
      : `Week ${s.week.n} (${endMonth.toLocaleDateString('en-US', { month: 'short' })} ${weekRange}): no tasks`
  }, !isFuture && celebrate);
}

export function renderTodos() {
  const list = $('todoList'), tasks = dayTasks(), isToday = todoOffset === 0;
  const tag = isToday ? ' (Today)' : todoOffset === 1 ? ' (Tomorrow)' : todoOffset === -1 ? ' (Yesterday)' : '';
  $('todoDateLabel').textContent = viewedDate().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) + tag;
  $('todoNextBtn').disabled = false;
  $('todoTodayBtn').disabled = isToday;
  if (editingTodoId && !tasks.some((t) => t.id === editingTodoId)) editingTodoId = null;

  list.innerHTML = !tasks.length
    ? `<li class="todo-empty">${todoOffset > 0 ? 'No tasks planned yet. Add one above.' : isToday ? 'No tasks yet. Add one above.' : 'No tasks on this day.'}</li>`
    : tasks.map((t, i) => {
      const p = paletteFor(t.color, i);
      if (t.id === editingTodoId) {
        return `<li class="todo-item" style="--tc:${p.color};--tcg:${p.grad}"><form class="todo-edit-form" data-edit-form="${t.id}"><input class="todo-edit-input" value="${esc(t.text)}" maxlength="${TODO_MAX}" aria-label="Edit task" required /><button type="submit" class="add">Save</button><button type="button" class="rename-btn" data-cancel-edit>Cancel</button></form></li>`;
      }
      return `<li class="todo-item${t.done ? ' is-done' : ''}" style="--tc:${p.color};--tcg:${p.grad}"><label class="todo-toggle"><input type="checkbox" class="todo-check sr-only" data-todo="${t.id}" ${t.done ? 'checked' : ''} aria-label="Mark ${esc(t.text)}"><span class="todo-text ${t.done ? 'done' : ''}" title="Double-click to edit">${esc(t.text)}</span></label><div class="todo-actions"><button type="button" class="todo-edit" data-edit-todo="${t.id}" aria-label="Edit task: ${esc(t.text)}">Edit</button><button type="button" class="todo-delete" data-remove-todo="${t.id}" aria-label="Remove task: ${esc(t.text)}">Remove</button></div></li>`;
    }).join('');

  if (editingTodoId) {
    const input = list.querySelector('.todo-edit-input');
    if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  }

  renderCarryBanner();
  renderTodoStats();
}

export function onTodosDayRollover(dayDelta) {
  if (todoOffset !== 0) todoOffset -= dayDelta;
  renderTodos();
}

export function syncTodosFromStorage() {
  todos = loadTodos();
  editingTodoId = null;
  renderTodos();
}

export function initTodos() {
  $('todoPrevBtn').addEventListener('click', () => { editingTodoId = null; todoOffset--; renderTodos(); });
  $('todoNextBtn').addEventListener('click', () => { editingTodoId = null; todoOffset++; renderTodos(); });
  $('todoTodayBtn').addEventListener('click', () => { if (todoOffset !== 0) { editingTodoId = null; todoOffset = 0; renderTodos(); } });

  $('todoCarryBtn').addEventListener('click', () => {
    const pending = carryCandidates();
    if (!pending.length) return;
    const key = keyOf(viewedDate());
    const prevTasks = dayTasks().slice();
    const nextTasks = prevTasks.slice();
    pending.forEach((t) => {
      nextTasks.push({ id: uid(), text: t.text, color: pickColor(nextTasks), done: false });
    });
    setDayTasks(nextTasks);
    renderTodos();
    showUndo(`Carried over ${plural(pending.length, 'task')}`, () => {
      if (prevTasks.length) todos[key] = prevTasks; else delete todos[key];
      saveTodos();
      renderTodos();
    });
  });

  $('todoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('todoInput').value.trim();
    if (!text) return;
    const tasks = dayTasks().slice();
    tasks.push({ id: uid(), text: text.slice(0, TODO_MAX), color: pickColor(tasks), done: false });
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

  $('todoList').addEventListener('submit', (e) => {
    const form = e.target.closest('[data-edit-form]');
    if (!form) return;
    e.preventDefault();
    const id = form.dataset.editForm;
    const input = form.querySelector('.todo-edit-input');
    const text = input.value.trim().slice(0, TODO_MAX).trim();
    if (!text) { input.focus(); return; }
    const task = dayTasks().find((t) => t.id === id);
    if (task) { task.text = text; saveTodos(); }
    editingTodoId = null;
    renderTodos();
  });

  $('todoList').addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editingTodoId) {
      e.preventDefault();
      editingTodoId = null;
      renderTodos();
    }
  });

  $('todoList').addEventListener('dblclick', (e) => {
    const textEl = e.target.closest('.todo-text');
    if (!textEl) return;
    const id = textEl.closest('.todo-item')?.querySelector('[data-edit-todo]')?.dataset.editTodo;
    if (!id) return;
    editingTodoId = id;
    renderTodos();
  });

  $('todoList').addEventListener('click', (e) => {
    if (e.target.closest('[data-cancel-edit]')) {
      editingTodoId = null;
      renderTodos();
      return;
    }
    const editBtn = e.target.closest('[data-edit-todo]');
    if (editBtn) {
      editingTodoId = editBtn.dataset.editTodo;
      renderTodos();
      return;
    }
    const btn = e.target.closest('[data-remove-todo]');
    if (!btn) return;
    const id = btn.dataset.removeTodo;
    const key = keyOf(viewedDate()), tasks = dayTasks(), index = tasks.findIndex((t) => t.id === id);
    if (index < 0) return;
    const removed = tasks[index];
    if (editingTodoId === id) editingTodoId = null;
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