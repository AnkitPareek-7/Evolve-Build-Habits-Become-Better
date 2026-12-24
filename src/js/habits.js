/* Habit tracker: month grid, 2x2 progress charts, target progress, tracking day and add / edit / delete dialogs */
import {
  $, COLORS, DAY_NAMES, HEX_RE, NAME_MAX, NOTE_MAX, STORAGE_KEY, TARGET_DEFAULT, TARGET_KEY, TARGET_MAX, TRACK_KEY, UNIT_MAX, WEEK, WEEK_ORDER,
  esc, fmt, fmtNum, isRealDate, keyOf, lsGet, lsRemove, lsSet, pad, parseKey, pct, pickColor, todayDate
} from './config.js';
import {
  fitDays, habitNote, habitValue, isMeasure, loadHabits, loadTrackStart, makeHabit, normTarget, normUnit, sortDays
} from './habit-data.js';
import { cellState, habitStreaks, monthlyTrendData, rangeStats, startOf, windowStats, yearlyHeatmapData } from './stats.js';
import { paletteFor } from './theme.js';
import { showUndo, triggerAnim } from './effects.js';

const clampTarget = (v) => Math.min(TARGET_MAX, Math.max(1, v));
const loadTarget = () => { const v = parseInt(lsGet(TARGET_KEY), 10); return isNaN(v) ? TARGET_DEFAULT : clampTarget(v); };

const freqLabel = (n) => (n === 7 ? 'Every day (7 days a week)' : n === 1 ? '1 day a week' : `${n} days a week`);
const abbr = (d) => WEEK.find((w) => w.d === d).n.slice(0, 3);
const letter = (d) => WEEK.find((w) => w.d === d).l;
const longDate = (key) => parseKey(key).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

let habits = loadHabits();
let targetDays = loadTarget();
let trackStart = loadTrackStart();
let viewOffset = 0;
let weekIndex = Math.floor((new Date().getDate() - 1) / 7);
let hmYear = new Date().getFullYear();
let trendMonths = 6;
/* Remembers a habit's original start date during this session so unticking an accidental old box restores it */
const sessionBaseStarts = new Map();

const shownHabits = () => habits.map((h, i) => {
  const p = paletteFor(h.color, i, !!h.customColor);
  return { ...h, color: p.color, grad: p.grad };
});
const save = () => lsSet(STORAGE_KEY, JSON.stringify(habits));

export const getHabitsSnapshot = () => ({
  habits: JSON.parse(JSON.stringify(habits)),
  targetDays,
  trackStart
});

export function replaceHabitsState(next) {
  if (Array.isArray(next.habits)) {
    habits = next.habits;
    save();
  }
  if (Number.isInteger(next.targetDays) && next.targetDays >= 1) {
    targetDays = clampTarget(next.targetDays);
    $('targetInput').value = targetDays;
    lsSet(TARGET_KEY, targetDays);
  }
  if (next.trackStart === null || isRealDate(next.trackStart)) {
    trackStart = next.trackStart;
    if (trackStart) lsSet(TRACK_KEY, trackStart); else lsRemove(TRACK_KEY);
  }
  sessionBaseStarts.clear();
  renderHabits();
}

$('targetInput').value = targetDays;

/* ---------- "Frequency + weekday chips" picker, shared by the Add and Edit dialogs ---------- */
/* Frequency and chips always agree: choosing a frequency suggests the days, ticking days updates the frequency. */
function makePicker(box, freq, hint) {
  freq.innerHTML = [1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">${freqLabel(n)}</option>`).join('');
  box.innerHTML = WEEK.map((w) =>
    `<label class="day-chip" title="${w.n}"><input type="checkbox" value="${w.d}"><span aria-hidden="true">${w.l}</span><span class="sr-only">${w.n}</span></label>`
  ).join('');
  const inputs = [...box.querySelectorAll('input')];
  const get = () => inputs.filter((i) => i.checked).map((i) => +i.value);
  const sync = () => {
    const days = get();
    freq.value = days.length;
    hint.textContent = days.length === 7 ? 'Boxes open on every day.' : `Boxes open on: ${days.map(abbr).join(', ')}.`;
  };
  const set = (days) => { inputs.forEach((i) => { i.checked = days.includes(+i.value); }); sync(); };
  box.addEventListener('change', (e) => { if (!get().length) e.target.checked = true; sync(); });
  freq.addEventListener('change', () => set(fitDays(get(), +freq.value)));
  return { get, set };
}
const addPicker = makePicker($('addDays'), $('addFreq'), $('addHint'));
const editPicker = makePicker($('dialogDays'), $('dialogGoal'), $('dialogHint'));

/* ---------- Color swatch picker + custom hex input, shared by Add and Edit dialogs ---------- */
const SWATCHES = [...COLORS, '#ff6b6b', '#ff9f1c', '#a78bfa'];
function makeColorPicker(box, groupName) {
  let chosen = COLORS[0];
  let isCustom = false;
  box.innerHTML = SWATCHES.map((c) =>
    `<label class="color-chip" title="${c}"><input type="radio" name="${groupName}" value="${c}"><span style="--sw:${c}"></span></label>`
  ).join('') + `<label class="color-custom" title="Pick any colour"><input type="color" value="${COLORS[0]}" aria-label="Custom colour"><span>Custom</span></label>`;

  const radios = [...box.querySelectorAll('input[type="radio"]')];
  const customInput = box.querySelector('input[type="color"]');

  const set = (hex, markCustom = false) => {
    const norm = HEX_RE.test(hex) ? hex.toLowerCase() : COLORS[0];
    chosen = norm;
    isCustom = markCustom;
    let matched = false;
    radios.forEach((r) => {
      const hit = r.value.toLowerCase() === norm;
      r.checked = hit;
      if (hit) matched = true;
    });
    if (/^#[0-9a-f]{6}$/i.test(norm)) customInput.value = norm;
    if (!matched) isCustom = true;
  };

  box.addEventListener('change', (e) => {
    if (e.target.type === 'radio') {
      chosen = e.target.value;
      isCustom = true;
      if (/^#[0-9a-f]{6}$/i.test(chosen)) customInput.value = chosen;
    }
  });
  customInput.addEventListener('input', () => {
    chosen = customInput.value;
    isCustom = true;
    radios.forEach((r) => { r.checked = false; });
  });

  return { set, get: () => ({ color: chosen, customColor: isCustom }) };
}
const addColorPicker = makeColorPicker($('addColor'), 'addColorChoice');
const editColorPicker = makeColorPicker($('dialogColor'), 'editColorChoice');

const FLAME_SVG = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8.4 1.2c.2 2.4-1.5 3.6-2.4 4.8C4.8 7.5 4 8.7 4 10.3 4 12.9 5.8 15 8 15s4-2.1 4-4.7c0-2.6-1.5-4.3-2.5-5.6-.3 1-.7 1.6-1.4 2.1.3-1.8.8-3.4.3-5.6z"/></svg>';

function streakMarkup(h, today) {
  const s = habitStreaks(h, today, startOf(h, trackStart));
  const title = `Current streak: ${s.current} scheduled day${s.current === 1 ? '' : 's'} · Best: ${s.longest}`;
  return `<span class="streak-badge${s.current > 0 ? ' is-lit' : ''}" data-streak="${h.id}" title="${title}" aria-label="${title}">${FLAME_SVG}<span>${s.current}</span></span>`;
}

function calendar() {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + viewOffset, 1);
  const y = d.getFullYear(), m = d.getMonth(), n = new Date(y, m + 1, 0).getDate();
  const t = viewOffset < 0 ? n : viewOffset === 0 ? now.getDate() : 0;
  const monthEnd = new Date(y, m, n), todayStart = todayDate();
  return { d, y, m, t, n, today: viewOffset === 0 ? now.getDate() : 0, end: monthEnd < todayStart ? monthEnd : todayStart };
}
const dayKey = (c, day) => `${c.y}-${pad(c.m + 1)}-${pad(day)}`;

const CELL_NOTE = {
  locked: 'Before your tracking day',
  future: 'Not available yet',
  rest: 'Rest day: not one of this habit’s days',
  extra: 'Not a scheduled day. Untick to remove.'
};

function renderTrackInfo() {
  const todayKey = keyOf(todayDate());
  const btn = $('trackBtn');
  btn.classList.toggle('is-active', !!trackStart);
  btn.title = trackStart ? `Tracking from ${longDate(trackStart)} (click to change or clear)` : 'Choose the day you start tracking from';
  $('trackInfo').textContent = !trackStart
    ? 'No tracking day set. Each habit counts from the day you added it.'
    : trackStart > todayKey
      ? `Tracking starts on ${longDate(trackStart)}. All boxes stay locked until then.`
      : `Tracking from ${longDate(trackStart)}. Earlier boxes are locked and every chart counts from this day.`;
}

function updateScrollShadow() {
  const box = $('gridScroll');
  if (box) box.classList.toggle('is-scrolled', box.scrollLeft > 2);
}

/* On narrow screens the grid scrolls sideways: bring today's column into view in the space beside the sticky name column. */
let lastGridMonth = '';
function focusGridColumn(c) {
  const month = `${c.y}-${c.m}`;
  if ($('gridWrap').hidden || month === lastGridMonth) { updateScrollShadow(); return; }
  lastGridMonth = month;
  const box = $('gridScroll'), today = $('grid').querySelector('th.today');
  if (!today || box.scrollWidth <= box.clientWidth) { box.scrollLeft = 0; updateScrollShadow(); return; }
  const stickyW = $('grid').querySelector('th.sticky-col')?.offsetWidth || 0;
  const visibleW = Math.max(0, box.clientWidth - stickyW);
  box.scrollLeft = Math.max(0, today.offsetLeft - stickyW - (visibleW - today.offsetWidth) / 2);
  updateScrollShadow();
}

function renderGrid(c) {
  const today = todayDate();
  const days = Array.from({ length: c.n }, (_, i) => i + 1);
  const weeks = Math.ceil(c.n / 7);
  const wstart = (d) => (d % 7 === 1 ? 'wstart' : '');

  /* Cache readable date labels once per column for accessible checkbox aria-labels */
  const dayMeta = days.map((d) => {
    const dt = new Date(c.y, c.m, d);
    return {
      d,
      dt,
      key: dayKey(c, d),
      name: DAY_NAMES[dt.getDay()],
      readable: dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    };
  });

  /* Single semantic table with a seamless sticky habit-name column (label visually removed) */
  let html = '<thead><tr class="r-wk"><th class="sub-heading sticky-col" scope="col"><span class="sr-only">Habit</span></th>';
  for (let w = 0; w < weeks; w++) html += `<th scope="col" class="wk wstart" colspan="${Math.min(7, c.n - w * 7)}">Week ${w + 1}</th>`;
  html += '</tr><tr class="r-day"><th class="sticky-col" scope="col"><span class="sr-only">Habit name</span></th>' + dayMeta.map(({ d, key, name, readable }) => {
    const cls = [wstart(d), d === c.today ? 'today' : '', trackStart && key < trackStart ? 'before' : '', key === trackStart ? 'tstart' : ''].filter(Boolean).join(' ');
    const title = key === trackStart ? `${readable}: tracking starts here` : readable;
    return `<th scope="col" class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">` +
      `<span class="dn">${d}</span><span class="dw" aria-hidden="true">${name[0]}</span></th>`;
  }).join('') + '</tr></thead><tbody>';

  const hs = shownHabits();
  html += hs.map((h) => {
    const partial = h.days.length < 7;
    const measurable = isMeasure(h);
    const schedNote = partial ? ` (${h.days.map(abbr).join(', ')})` : '';
    const goalText = measurable ? `${fmtNum(h.target)}${h.unit ? ' ' + h.unit : ''}` : '';
    const measureChip = measurable ? `<span class="goal-chip" title="Daily goal: ${esc(goalText)}">${esc(goalText)}</span>` : '';
    const goalHtml = partial ? `<span class="goal" title="${h.days.map(abbr).join(', ')}">${h.days.map(letter).join(' ')}</span>` : '';
    const head = `<th scope="row" class="name sticky-col" draggable="true" data-drag-id="${h.id}" title="Drag to reorder"><div class="name-row"><span class="tag">${esc(h.name)}</span><div class="habit-meta">${measureChip}${goalHtml}${streakMarkup(h, today)}</div></div></th>`;
    const cells = dayMeta.map(({ d, dt, key, readable }) => {
      const state = cellState(h, dt, trackStart, today);
      const off = state === 'locked' || state === 'future' || state === 'rest';
      const note = habitNote(h, key);
      const cls = [
        wstart(d),
        state === 'rest' ? 'rest' : '',
        state === 'locked' ? 'locked' : '',
        key === trackStart ? 'tstart' : '',
        note ? 'has-note' : ''
      ].filter(Boolean).join(' ');
      const stateSuffix = CELL_NOTE[state] ? ` — ${CELL_NOTE[state]}` : '';
      const noteSuffix = note ? ` · Note: ${note.length > 60 ? note.slice(0, 60) + '…' : note}` : '';
      const cellTitle = (CELL_NOTE[state] || '') + (note ? `${CELL_NOTE[state] ? ' — ' : ''}Note: ${note}` : '');

      if (measurable) {
        const val = habitValue(h, key);
        const ratio = Math.min(100, (val / h.target) * 100);
        const complete = !!h.done[key] || val >= h.target;
        const partialVal = !complete && val > 0;
        const mCls = ['measure-cell', complete ? 'is-complete' : '', partialVal ? 'is-partial' : ''].filter(Boolean).join(' ');
        const valLabel = val > 0 ? `${fmtNum(val)}/${goalText}` : `0/${goalText}`;
        const aria = `${h.name}${schedNote}, ${readable}: ${valLabel}${stateSuffix}${noteSuffix}`;
        return `<td class="${cls}" title="${esc(cellTitle || valLabel)}"><button type="button" class="${mCls}" data-id="${h.id}" data-key="${key}" style="--fill:${ratio.toFixed(1)}%" ${off ? 'disabled' : ''} aria-label="${esc(aria)}">${val > 0 ? esc(fmtNum(val)) : ''}</button></td>`;
      }

      return `<td class="${cls}"${cellTitle ? ` title="${esc(cellTitle)}"` : ''}><input type="checkbox" class="check" data-id="${h.id}" data-key="${key}" ${h.done[key] ? 'checked' : ''} ${off ? 'disabled' : ''} aria-label="${esc(h.name + schedNote + ', ' + readable + stateSuffix + noteSuffix)}"></td>`;
    }).join('');
    return `<tr class="r-habit" data-row-id="${h.id}" style="--c:${h.color};--cg:${h.grad}">${head}${cells}</tr>`;
  }).join('') + '</tbody>';

  $('grid').innerHTML = html;
  $('gridWrap').hidden = !hs.length;
  $('gridLegend').hidden = !hs.length;
  $('gridEmpty').hidden = hs.length > 0;
  $('monthTodayBtn').disabled = viewOffset === 0;
  focusGridColumn(c);
  $('monthLabel').textContent = c.d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  renderTrackInfo();
}

function drawChart(id, groups, celebrate = false) {
  const el = $(id);
  const sig = JSON.stringify(groups.map((g, gi) => `${gi}:${g.label}:${g.bars.length}`));
  const flat = groups.flatMap((g) => g.bars);
  const label = (b) => b.l ?? fmt(b.v);

  if (el.dataset.sig === sig) {
    el.querySelectorAll('.bar').forEach((bar, i) => {
      const b = flat[i];
      const was = parseFloat(bar.dataset.to) || 0;
      bar.dataset.to = b.v;
      bar.dataset.tip = b.t;
      bar.setAttribute('aria-label', b.t);
      bar.style.background = b.g;
      bar.style.setProperty('--bc', b.c);
      if (b.v === 0) bar.dataset.zero = 'true'; else bar.removeAttribute('data-zero');
      bar.querySelector('span').textContent = label(b);
      bar.style.height = b.v + '%';
      if (celebrate && b.v > was + 0.01) triggerAnim(bar, 'bar-up');
    });
    el.querySelectorAll('.bar-meta').forEach((m, i) => {
      m.textContent = groups[i]?.meta ?? '';
    });
    return;
  }

  el.dataset.sig = sig;
  el.innerHTML = groups.length ? groups.map((g) =>
    `<div class="group"><div class="bars">` +
    g.bars.map((b) =>
      `<div class="bar" tabindex="0" role="img" aria-label="${esc(b.t)}" data-tip="${esc(b.t)}" data-to="${b.v}"${b.v === 0 ? ' data-zero="true"' : ''} style="height:0%;background:${b.g};--bc:${b.c}"><span>${esc(label(b))}</span></div>`
    ).join('') +
    `</div><label>${esc(g.label)}</label><span class="bar-meta">${esc(g.meta ?? '')}</span></div>`
  ).join('') : '<p class="chart-empty">Add a habit to see your progress here.</p>';

  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.querySelectorAll('.bar').forEach((bar) => { bar.style.height = bar.dataset.to + '%'; });
  }));
}

/*
 * Weekly, Monthly and Consistency all work the same way now:
 *   score = ticked scheduled days / scheduled days, counting only days on or after the habit's start
 *   (its own start, or the tracking day if that is later). Rest days are never counted.
 */
function renderCharts(c, celebrate = false) {
  const hs = shownHabits();
  const bar = (h, v, note) => ({ v, c: h.color, g: h.grad, t: `${h.name}: ${note} (${fmt(v)})` });
  /* Nothing to measure (no scheduled days, or tracking hasn't started): an empty bar with "–" */
  const empty = (h, why) => ({ v: 0, l: '–', c: h.color, g: h.grad, t: `${h.name}: ${why}` });
  const startKey = (h) => startOf(h, trackStart);
  const why = (h, endKey) => (startKey(h) > endKey ? `counts from ${longDate(startKey(h))}` : 'no scheduled days in this period');
  const inMonth = (h, from, to) => rangeStats(h, new Date(c.y, c.m, from), new Date(c.y, c.m, to), startKey(h));
  const groupFor = (h, k, endKey) => ({
    label: h.name,
    meta: k.planned ? `${k.done}/${k.planned}` : '–',
    bars: [k.planned
      ? bar(h, Math.min(100, pct(k.done, k.planned)), `${k.done} of ${k.planned} scheduled days`)
      : empty(h, why(h, endKey))]
  });
  const spans = Array.from({ length: Math.ceil(c.n / 7) }, (_, w) => ({ from: w * 7 + 1, to: Math.min(w * 7 + 7, c.n) }));

  weekIndex = Math.max(0, Math.min(weekIndex, spans.length - 1));
  const span = spans[weekIndex];
  const range = span.from === span.to ? `Day ${span.from}` : `Days ${span.from}–${span.to}`;
  $('weekLabel').textContent = `Week ${weekIndex + 1} (${range})`;
  $('weekPrevBtn').disabled = weekIndex === 0;
  $('weekNextBtn').disabled = weekIndex === spans.length - 1;

  const weekEnd = dayKey(c, span.to), monthEnd = dayKey(c, c.n);
  const weekly = hs.map((h) => groupFor(h, inMonth(h, span.from, span.to), weekEnd));
  const monthly = hs.map((h) => groupFor(h, inMonth(h, 1, c.n), monthEnd));

  /* Consistency: everything from the habit's first day up to today (or the end of a past month). Today only counts once ticked. */
  const endKey = keyOf(c.end), todayKey = keyOf(todayDate());
  const consistency = hs.map((h) => groupFor(h, rangeStats(h, parseKey(startKey(h)), c.end, startKey(h), todayKey), endKey));

  drawChart('weekly', weekly, celebrate);
  drawChart('monthly', monthly, celebrate);
  drawChart('consistency', consistency, celebrate);
}

/*
 * Target Progress: for the number of days the user chose (default 21), ticked days / scheduled days in the last
 * that-many days, ending today. Everyday habit, 18 ticks in 21 days = 18 / 21 = 85.7%.
 */
function renderTargetProgress(celebrate = false) {
  const today = todayDate(), todayKey = keyOf(today);
  const span = `${targetDays} day${targetDays === 1 ? '' : 's'}`;
  $('targetNote').textContent = `Ticked days out of the days scheduled in your last ${span}, up to today. Rest days aren’t counted.`;
  drawChart('targetProgress', shownHabits().map((h) => {
    const startKey = startOf(h, trackStart);
    const k = windowStats(h, today, targetDays, startKey);
    const group = (v, l, t, meta) => ({ label: h.name, meta, bars: [{ v, l, c: h.color, g: h.grad, t: `${h.name}: ${t}` }] });
    if (startKey > todayKey) return group(0, '–', `counts from ${longDate(startKey)}`, '–');
    if (!k.planned) return group(0, '–', `no scheduled days in the last ${span}`, '–');
    const v = Math.min(100, pct(k.done, k.planned));
    return group(v, undefined, `${k.done} of ${k.planned} scheduled days in the last ${span} (${fmt(v)})`, `${k.done}/${k.planned}`);
  }), celebrate);
}

function renderTrend(c) {
  const today = todayDate();
  const hs = shownHabits();
  const data = monthlyTrendData(hs, c.y, c.m, trendMonths, trackStart, today);

  document.querySelectorAll('.trend-range-btn').forEach((btn) => {
    const active = Number(btn.dataset.trendMonths) === trendMonths;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  const latest = [...data].reverse().find((d) => d.rate !== null);
  const prev = latest ? [...data].slice(0, data.indexOf(latest)).reverse().find((d) => d.rate !== null) : null;
  const summaryEl = $('trendSummary');

  if (!hs.length || !latest) {
    summaryEl.innerHTML = '';
    $('trendChart').innerHTML = '<p class="chart-empty">Complete scheduled habits over time to see your monthly trend.</p>';
    return;
  }

  const delta = prev ? latest.rate - prev.rate : null;
  const deltaCls = delta === null ? 'is-flat' : delta > 0.05 ? 'is-up' : delta < -0.05 ? 'is-down' : 'is-flat';
  const deltaText = delta === null
    ? 'First recorded month'
    : `${delta > 0 ? '+' : ''}${delta.toFixed(1)} pts vs ${prev.shortLabel}`;
  summaryEl.innerHTML = `<span class="trend-current"><strong>${fmt(latest.rate)}</strong> in ${esc(latest.shortLabel)}${latest.isCurrent ? ' so far' : ''}</span><span class="trend-delta ${deltaCls}">${esc(deltaText)}</span>`;

  /* Build SVG trendline connecting valid months cleanly over the bars */
  const n = data.length;
  const pts = data.map((d, i) => {
    if (d.rate === null) return null;
    const x = ((i + 0.5) / n) * 100;
    const y = 96 - (d.rate / 100) * 86;
    return { x, y };
  });
  const segments = [];
  let current = [];
  pts.forEach((p) => {
    if (p) current.push(`${p.x.toFixed(2)},${p.y.toFixed(2)}`);
    else if (current.length) { segments.push(current); current = []; }
  });
  if (current.length) segments.push(current);
  const lineSvg = `<svg class="trend-line-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">` +
    segments.map((seg) => seg.length > 1 ? `<polyline points="${seg.join(' ')}" />` : '').join('') +
    `</svg>`;

  const barsHtml = data.map((d) => {
    const hVal = d.rate !== null ? d.rate : 0;
    const tip = d.isFuture
      ? `${d.label}: upcoming month`
      : d.planned
        ? `${d.label}: ${d.done} of ${d.planned} scheduled (${fmt(d.rate)})`
        : `${d.label}: no scheduled days`;
    return `<div class="trend-col${d.isCurrent ? ' is-current' : ''}">` +
      `<div class="trend-bar-wrap"><div class="trend-bar" tabindex="0" role="img" aria-label="${esc(tip)}" data-tip="${esc(tip)}" style="height:${hVal.toFixed(1)}%"${hVal === 0 ? ' data-zero="true"' : ''}>` +
      `<span>${d.rate !== null ? Math.round(d.rate) + '%' : '–'}</span></div></div>` +
      `<span class="trend-label">${esc(d.shortLabel)}</span>` +
      `<span class="trend-meta">${d.planned ? `${d.done}/${d.planned}` : '–'}</span>` +
      `</div>`;
  }).join('');

  $('trendChart').innerHTML = `<div class="trend-stage-inner">${lineSvg}<div class="trend-bars">${barsHtml}</div></div>`;
}

function renderHeatmap() {
  const today = todayDate();
  const hs = shownHabits();
  const thisYear = today.getFullYear();
  $('hmYearLabel').textContent = String(hmYear);
  $('hmTodayBtn').disabled = hmYear === thisYear;
  $('hmNextBtn').disabled = hmYear >= thisYear;

  const hm = yearlyHeatmapData(hs, hmYear, trackStart, today);
  const rateText = hm.rate !== null ? fmt(hm.rate) : '–';
  $('hmKpis').innerHTML =
    `<div class="hm-kpi"><span>Active Days</span><strong>${hm.activeDays}</strong></div>` +
    `<div class="hm-kpi"><span>Yearly Rate</span><strong>${rateText}</strong></div>` +
    `<div class="hm-kpi"><span>Best Streak</span><strong>${hm.bestStreak}<small> ${hm.bestStreak === 1 ? 'Day' : 'Days'}</small></strong></div>` +
    `<div class="hm-kpi"><span>Completed</span><strong>${hm.totalDone}</strong></div>`;

  if (!hm.cells.length) return;
  /* Flat full-width CSS Grid: 12 sequential month decks (top-left start, gap only at end of month), centered labels */
  const byMonth = Array.from({ length: 12 }, () => []);
  hm.cells.forEach((cell) => byMonth[cell.month].push(cell));

  const trackDefs = [];
  const labelHtml = [];
  const cellHtml = [];
  let track = 1;
  const todayKey = keyOf(today);

  byMonth.forEach((cells, m) => {
    const mName = cells[0].date.toLocaleDateString('en-US', { month: 'short' });
    const cols = Math.ceil(cells.length / 7);
    trackDefs.push(`repeat(${cols}, minmax(0, 1fr))`);
    labelHtml.push(`<span class="hm-month-label" style="grid-row:1;grid-column:${track}/span ${cols}">${mName}</span>`);

    cells.forEach((cell, idx) => {
      const col = track + Math.floor(idx / 7);
      const row = 2 + (idx % 7);
      const label = cell.date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      const notePart = cell.notesCount ? ` · ${cell.notesCount} note${cell.notesCount === 1 ? '' : 's'}` : '';
      const detail = cell.future
        ? `${label}: upcoming`
        : cell.planned
          ? `${label}: ${cell.done}/${cell.planned} done (${Math.round(cell.ratio * 100)}%)${notePart}`
          : `${label}: ${cell.done ? `${cell.done} completed` : 'no scheduled habits'}${notePart}`;
      const cls = ['hm-cell', cell.future ? 'is-future' : '', cell.key === todayKey ? 'is-today' : '', cell.notesCount ? 'has-note' : ''].filter(Boolean).join(' ');
      cellHtml.push(`<button type="button" class="${cls}" data-level="${cell.level}" data-hm-key="${cell.key}" style="grid-row:${row};grid-column:${col}" title="${esc(detail)}" aria-label="${esc(detail)}"></button>`);
    });

    track += cols;
    if (m < 11) {
      trackDefs.push('var(--hm-msep)');
      track += 1;
    }
  });

  $('hmGrid').innerHTML = `<div class="hm-full-grid" style="grid-template-columns:${trackDefs.join(' ')}">${labelHtml.join('')}${cellHtml.join('')}</div>`;
}

export function renderHabits(celebrate = false) {
  const c = calendar();
  renderGrid(c);
  renderCharts(c, celebrate);
  renderTargetProgress(celebrate);
  renderTrend(c);
  renderHeatmap();
}

export function onHabitsDayRollover(today, monthDelta) {
  if (viewOffset !== 0) viewOffset -= monthDelta;
  else {
    weekIndex = Math.floor((today.getDate() - 1) / 7);
    hmYear = today.getFullYear();
  }
  renderHabits();
}

/* ---------- Dialogs: add, edit / delete, tracking day, cell log, daily notes ---------- */
const addDialog = $('addDialog');
const dialog = $('habitDialog');
const trackDialog = $('trackDialog');
const cellDialog = $('cellDialog');
const notesDialog = $('notesDialog');
let dialogMode = 'rename', dialogPick = 0;
let activeCell = null; // { id, key }
let notesDateKey = keyOf(todayDate());

function setInlineMsg(id, msg, isError = false) {
  const el = $(id);
  el.textContent = msg;
  el.classList.toggle('is-error', isError);
  el.hidden = !msg;
}

const isDuplicateName = (name, ignoreId = null) =>
  habits.some((h) => h.id !== ignoreId && h.name.trim().toLowerCase() === name.toLowerCase());

function syncMeasureFields(kindSel, wrapEl) {
  wrapEl.hidden = kindSel.value !== 'measure';
}

function renderDialogList() {
  $('dialogList').innerHTML = '<legend class="sr-only">Choose a habit</legend>' + shownHabits().map((h, i) =>
    `<label class="dialog-row"><input type="radio" name="dialogHabit" value="${i}" ${i === dialogPick ? 'checked' : ''}><span class="dialog-swatch" style="--c:${h.color};--cg:${h.grad}"></span><span class="dialog-habit">${esc(h.name)}</span></label>`
  ).join('');
}

function syncDialogFields() {
  const h = habits[dialogPick];
  $('dialogName').value = h ? h.name : '';
  setInlineMsg('dialogError', '', true);
  if (h) {
    editPicker.set(h.days);
    editColorPicker.set(h.color, !!h.customColor);
    const measurable = isMeasure(h);
    $('dialogKind').value = measurable ? 'measure' : 'check';
    $('dialogTarget').value = measurable ? h.target : '';
    $('dialogUnit').value = measurable ? (h.unit || '') : '';
    syncMeasureFields($('dialogKind'), $('dialogMeasureWrap'));
  }
  const canOrder = dialogMode === 'rename' && habits.length > 1;
  $('dialogOrder').hidden = !canOrder;
  if (canOrder) {
    $('dialogMoveUp').disabled = dialogPick <= 0;
    $('dialogMoveDown').disabled = dialogPick >= habits.length - 1;
  }
}

function openDialog(mode) {
  dialogMode = mode;
  dialogPick = 0;
  const rename = mode === 'rename', empty = habits.length === 0;
  $('dialogTitle').textContent = rename ? 'Edit a habit' : 'Delete a habit';
  $('dialogEmpty').textContent = `No habits to ${rename ? 'edit' : 'delete'}.`;
  $('dialogEmpty').hidden = !empty;
  $('dialogList').hidden = empty;
  $('dialogNameWrap').hidden = $('dialogGoalWrap').hidden = $('dialogKindWrap').hidden = $('dialogDaysWrap').hidden = $('dialogColorWrap').hidden = empty || !rename;
  if (empty || !rename) $('dialogMeasureWrap').hidden = true;
  $('dialogName').required = rename;
  $('dialogOk').hidden = empty;
  $('dialogOk').textContent = rename ? 'Save' : 'Delete';
  $('dialogOk').classList.toggle('danger', !rename);
  setInlineMsg('dialogError', '', true);
  renderDialogList();
  syncDialogFields();
  dialog.showModal();
  if (!empty && rename) { $('dialogName').focus(); $('dialogName').select(); }
}

function openAddDialog() {
  $('addName').value = '';
  $('addKind').value = 'check';
  $('addTarget').value = '30';
  $('addUnit').value = '';
  syncMeasureFields($('addKind'), $('addMeasureWrap'));
  setInlineMsg('addError', '', true);
  addPicker.set(WEEK_ORDER);
  addColorPicker.set(pickColor(habits), false);
  addDialog.showModal();
  $('addName').focus();
}

function openTrackDialog() {
  $('trackInput').value = trackStart || keyOf(todayDate());
  $('trackClear').hidden = !trackStart;
  trackDialog.showModal();
}

function updateCellMeter(h) {
  if (!h || !isMeasure(h)) return;
  const raw = parseFloat($('cellValueInput').value);
  const val = Number.isFinite(raw) && raw > 0 ? raw : 0;
  const pctVal = Math.min(100, (val / h.target) * 100);
  $('cellMeterFill').style.width = `${pctVal.toFixed(1)}%`;
  const unitText = h.unit ? ` ${h.unit}` : '';
  $('cellMeterText').textContent = `${fmtNum(val)} / ${fmtNum(h.target)}${unitText} (${Math.round((val / h.target) * 100)}%)`;
}

function openCellDialog(id, key) {
  const h = habits.find((x) => x.id === id);
  if (!h) return;
  activeCell = { id, key };
  const measurable = isMeasure(h);
  $('cellTitle').textContent = h.name;
  $('cellDate').textContent = longDate(key);
  $('cellMeasureSection').hidden = !measurable;
  $('cellNoteInput').value = habitNote(h, key);

  if (measurable) {
    const cur = habitValue(h, key);
    const unitLabel = h.unit ? ` (${h.unit})` : '';
    $('cellValueLabel').textContent = `Logged amount${unitLabel} — goal ${fmtNum(h.target)}${unitLabel}`;
    $('cellValueInput').value = cur > 0 ? String(cur) : '';
    const half = Math.round((h.target / 2) * 10) / 10;
    const presets = [
      { label: `+${fmtNum(half)}`, val: () => (parseFloat($('cellValueInput').value) || 0) + half },
      { label: `Goal (${fmtNum(h.target)})`, val: () => h.target },
      { label: '0', val: () => 0 }
    ];
    $('cellPresets').innerHTML = presets.map((p, idx) =>
      `<button type="button" class="rename-btn cell-preset-btn" data-preset="${idx}">${esc(p.label)}</button>`
    ).join('');
    $('cellPresets').querySelectorAll('button').forEach((btn, idx) => {
      btn.addEventListener('click', () => {
        const next = Math.min(9999, Math.max(0, Math.round(presets[idx].val() * 10) / 10));
        $('cellValueInput').value = next > 0 ? String(next) : '';
        updateCellMeter(h);
      });
    });
    updateCellMeter(h);
  }

  cellDialog.showModal();
  if (measurable) { $('cellValueInput').focus(); $('cellValueInput').select(); }
  else $('cellNoteInput').focus();
}

function renderNotesDialog() {
  const today = todayDate();
  const todayKey = keyOf(today);
  const label = notesDateKey === todayKey ? `Today (${longDate(notesDateKey)})` : longDate(notesDateKey);
  $('notesDateLabel').textContent = label;
  $('notesTodayBtn').disabled = notesDateKey === todayKey;
  $('notesNextBtn').disabled = notesDateKey >= todayKey;

  const hs = shownHabits();
  if (!hs.length) {
    $('notesList').innerHTML = '<p class="dialog-empty">Add a habit first to log daily reflections.</p>';
    $('notesSaveBtn').disabled = true;
    return;
  }
  $('notesSaveBtn').disabled = false;
  $('notesList').innerHTML = hs.map((h) => {
    const measurable = isMeasure(h);
    const val = habitValue(h, notesDateKey);
    const note = habitNote(h, notesDateKey);
    const status = measurable
      ? `${fmtNum(val)}/${fmtNum(h.target)}${h.unit ? ' ' + h.unit : ''}`
      : (h.done[notesDateKey] ? 'Done' : 'Not done');
    return `<div class="note-row" style="--c:${h.color};--cg:${h.grad}">` +
      `<div class="note-row-head"><span class="dialog-swatch"></span><strong class="note-habit">${esc(h.name)}</strong>` +
      `<span class="note-status${h.done[notesDateKey] ? ' is-done' : ''}">${esc(status)}</span></div>` +
      (measurable
        ? `<div class="note-val-row"><label>Amount${h.unit ? ` (${esc(h.unit)})` : ''}</label><input type="number" class="note-val-input" data-note-val="${h.id}" min="0" max="9999" step="any" value="${val > 0 ? esc(fmtNum(val)) : ''}" placeholder="0" /></div>`
        : '') +
      `<textarea class="note-textarea" data-note-id="${h.id}" rows="2" maxlength="${NOTE_MAX}" placeholder="Optional reflection for this habit…">${esc(note)}</textarea>` +
      `</div>`;
  }).join('');
}

function openNotesDialog(dateKey = null) {
  const c = calendar();
  notesDateKey = dateKey && isRealDate(dateKey) ? dateKey : (viewOffset === 0 ? keyOf(todayDate()) : dayKey(c, 1));
  renderNotesDialog();
  notesDialog.showModal();
}

function setHabitNote(h, key, raw) {
  const text = raw.trim().slice(0, NOTE_MAX).trim();
  if (text) {
    if (!h.notes) h.notes = {};
    h.notes[key] = text;
  } else if (h.notes) {
    delete h.notes[key];
    if (!Object.keys(h.notes).length) delete h.notes;
  }
}

function setHabitMeasureValue(h, key, rawNum) {
  const val = rawNum > 0 ? normTarget(rawNum) : null;
  if (val) {
    if (!h.values) h.values = {};
    h.values[key] = val;
    if (val >= h.target) {
      h.done[key] = true;
      if (key < h.start) {
        if (!sessionBaseStarts.has(h.id)) sessionBaseStarts.set(h.id, h.start);
        h.start = key;
      }
    } else {
      delete h.done[key];
    }
  } else {
    if (h.values) {
      delete h.values[key];
      if (!Object.keys(h.values).length) delete h.values;
    }
    delete h.done[key];
    const base = sessionBaseStarts.get(h.id);
    if (base && key === h.start && key < base) {
      const earliest = [...Object.keys(h.done), ...Object.keys(h.values || {})].sort()[0];
      h.start = earliest && earliest < base ? earliest : base;
      if (h.start === base) sessionBaseStarts.delete(h.id);
    }
  }
}

function setTrackStart(value) {
  trackStart = value;
  if (value) lsSet(TRACK_KEY, value); else lsRemove(TRACK_KEY);
  renderHabits();
}

export function syncHabitsFromStorage() {
  habits = loadHabits();
  targetDays = loadTarget();
  trackStart = loadTrackStart();
  sessionBaseStarts.clear();
  $('targetInput').value = targetDays;
  setInlineMsg('targetFeedback', '');
  [addDialog, dialog, trackDialog, cellDialog, notesDialog].forEach((d) => { if (d.open) d.close(); });
  renderHabits();
}

export function initHabits() {
  const resetWeek = () => { weekIndex = viewOffset === 0 ? Math.floor((calendar().today - 1) / 7) : 0; };
  $('prevBtn').addEventListener('click', () => { viewOffset--; resetWeek(); renderHabits(); });
  $('nextBtn').addEventListener('click', () => { viewOffset++; resetWeek(); renderHabits(); });
  $('monthTodayBtn').addEventListener('click', () => { if (viewOffset !== 0) { viewOffset = 0; resetWeek(); renderHabits(); } });
  $('weekPrevBtn').addEventListener('click', () => { if (weekIndex > 0) { weekIndex--; renderCharts(calendar()); } });
  $('weekNextBtn').addEventListener('click', () => { weekIndex++; renderCharts(calendar()); });
  $('gridScroll').addEventListener('scroll', updateScrollShadow, { passive: true });
  window.addEventListener('resize', updateScrollShadow, { passive: true });

  $('grid').addEventListener('change', (e) => {
    const el = e.target;
    if (!el.classList.contains('check')) return;
    const { id, key } = el.dataset;
    const h = habits.find((x) => x.id === id);
    if (!h) return;
    const checked = el.checked;
    if (checked) {
      h.done[key] = true;
      if (key < h.start) {
        if (!sessionBaseStarts.has(h.id)) sessionBaseStarts.set(h.id, h.start);
        h.start = key;
      }
      triggerAnim(el, 'celebrate');
      triggerAnim(el.parentElement, 'celebrate');
    } else {
      delete h.done[key];
      /* Restore h.start if this tick was only lowering it temporarily in the current session */
      const base = sessionBaseStarts.get(h.id);
      if (base && key === h.start && key < base) {
        const earliest = Object.keys(h.done).sort()[0];
        h.start = earliest && earliest < base ? earliest : base;
        if (h.start === base) sessionBaseStarts.delete(h.id);
      }
      /* An old tick on a day that is no longer scheduled was kept so it could be removed. Once removed, the box becomes a rest day. */
      if (cellState(h, parseKey(key), trackStart, todayDate()) === 'rest') {
        el.disabled = true;
        el.parentElement.classList.add('rest');
        el.parentElement.title = CELL_NOTE.rest;
      }
    }
    save();
    /* Update just this habit's streak badge so checkbox focus & sparkle animation stay intact */
    const badge = $('grid').querySelector(`[data-streak="${h.id}"]`);
    if (badge) {
      const s = habitStreaks(h, todayDate(), startOf(h, trackStart));
      const title = `Current streak: ${s.current} scheduled day${s.current === 1 ? '' : 's'} · Best: ${s.longest}`;
      badge.classList.toggle('is-lit', s.current > 0);
      badge.title = title;
      badge.setAttribute('aria-label', title);
      badge.querySelector('span').textContent = String(s.current);
    }
    const c = calendar();
    renderCharts(c, checked);
    renderTargetProgress(checked);
    renderTrend(c);
    renderHeatmap();
  });

  /* Clicking a measurable cell opens the logger; Shift-click or right-click on any enabled cell opens note/value editor */
  $('grid').addEventListener('click', (e) => {
    const mBtn = e.target.closest('button.measure-cell');
    if (mBtn && !mBtn.disabled) {
      openCellDialog(mBtn.dataset.id, mBtn.dataset.key);
      return;
    }
    if (e.shiftKey) {
      const chk = e.target.closest('input.check');
      if (chk && !chk.disabled) {
        e.preventDefault();
        openCellDialog(chk.dataset.id, chk.dataset.key);
      }
    }
  });
  $('grid').addEventListener('contextmenu', (e) => {
    const ctrl = e.target.closest('input.check, button.measure-cell');
    if (!ctrl || ctrl.disabled) return;
    e.preventDefault();
    openCellDialog(ctrl.dataset.id, ctrl.dataset.key);
  });

  /* Drag-and-drop habit row reordering on the sticky name column */
  let dragId = null;
  const clearDragMarks = () => {
    $('grid').querySelectorAll('tr.is-dragging, tr.is-drop-before, tr.is-drop-after')
      .forEach((tr) => tr.classList.remove('is-dragging', 'is-drop-before', 'is-drop-after'));
  };
  $('grid').addEventListener('dragstart', (e) => {
    const th = e.target.closest('th[data-drag-id]');
    if (!th) return;
    dragId = th.dataset.dragId;
    th.closest('tr').classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  $('grid').addEventListener('dragover', (e) => {
    if (!dragId) return;
    const row = e.target.closest('tbody tr[data-row-id]');
    if (!row || row.dataset.rowId === dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    $('grid').querySelectorAll('tr.is-drop-before, tr.is-drop-after').forEach((tr) => tr.classList.remove('is-drop-before', 'is-drop-after'));
    const rect = row.getBoundingClientRect();
    row.classList.add(e.clientY < rect.top + rect.height / 2 ? 'is-drop-before' : 'is-drop-after');
  });
  $('grid').addEventListener('drop', (e) => {
    if (!dragId) return;
    const row = e.target.closest('tbody tr[data-row-id]');
    const from = habits.findIndex((x) => x.id === dragId);
    const to = row ? habits.findIndex((x) => x.id === row.dataset.rowId) : -1;
    const before = row?.classList.contains('is-drop-before');
    clearDragMarks();
    dragId = null;
    if (from < 0 || to < 0 || from === to) return;
    e.preventDefault();
    const [moved] = habits.splice(from, 1);
    let insertAt = to > from ? to - 1 : to;
    if (!before) insertAt++;
    habits.splice(insertAt, 0, moved);
    save();
    renderHabits();
  });
  $('grid').addEventListener('dragend', () => { clearDragMarks(); dragId = null; });

  /* Add a Habit */
  $('addHabitBtn').addEventListener('click', openAddDialog);
  $('addKind').addEventListener('change', () => syncMeasureFields($('addKind'), $('addMeasureWrap')));
  $('addCancel').addEventListener('click', () => addDialog.close());
  $('addName').addEventListener('input', () => setInlineMsg('addError', '', true));
  $('addForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('addName').value.trim().slice(0, NAME_MAX).trim();
    if (!name) { setInlineMsg('addError', 'Please enter a habit name.', true); $('addName').focus(); return; }
    if (isDuplicateName(name)) { setInlineMsg('addError', 'A habit with this name already exists.', true); $('addName').focus(); return; }
    const days = addPicker.get();
    if (!days.length) { setInlineMsg('addError', 'Choose at least one weekday.', true); return; }
    const kind = $('addKind').value;
    let opts = {};
    if (kind === 'measure') {
      const target = normTarget($('addTarget').value);
      if (!target) { setInlineMsg('addError', 'Enter a positive daily goal (up to 9999).', true); $('addTarget').focus(); return; }
      opts = { kind: 'measure', target, unit: normUnit($('addUnit').value) };
    }
    const pickedColor = addColorPicker.get();
    habits.push(makeHabit(name, pickedColor.color, days, pickedColor.customColor, opts));
    save();
    renderHabits();
    addDialog.close();
  });

  /* Cell progress / note dialog */
  $('cellValueInput').addEventListener('input', () => {
    if (!activeCell) return;
    const h = habits.find((x) => x.id === activeCell.id);
    if (h) updateCellMeter(h);
  });
  $('cellCancelBtn').addEventListener('click', () => cellDialog.close());
  $('cellClearBtn').addEventListener('click', () => {
    if (!activeCell) return;
    const h = habits.find((x) => x.id === activeCell.id);
    if (!h) return;
    if (isMeasure(h)) setHabitMeasureValue(h, activeCell.key, 0);
    setHabitNote(h, activeCell.key, '');
    save();
    cellDialog.close();
    renderHabits();
  });
  $('cellForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!activeCell) { cellDialog.close(); return; }
    const h = habits.find((x) => x.id === activeCell.id);
    if (!h) { cellDialog.close(); return; }
    const wasDone = !!h.done[activeCell.key];
    if (isMeasure(h)) {
      const num = parseFloat($('cellValueInput').value);
      setHabitMeasureValue(h, activeCell.key, Number.isFinite(num) && num > 0 ? num : 0);
    }
    setHabitNote(h, activeCell.key, $('cellNoteInput').value);
    save();
    cellDialog.close();
    renderHabits(!wasDone && !!h.done[activeCell.key]);
  });

  /* Daily reflections dialog */
  const shiftNotesDay = (delta) => {
    const dt = parseKey(notesDateKey);
    dt.setDate(dt.getDate() + delta);
    if (dt > todayDate()) return;
    notesDateKey = keyOf(dt);
    renderNotesDialog();
  };
  $('notesBtn').addEventListener('click', () => openNotesDialog());
  $('notesPrevBtn').addEventListener('click', () => shiftNotesDay(-1));
  $('notesNextBtn').addEventListener('click', () => shiftNotesDay(1));
  $('notesTodayBtn').addEventListener('click', () => { notesDateKey = keyOf(todayDate()); renderNotesDialog(); });
  $('notesCancelBtn').addEventListener('click', () => notesDialog.close());
  $('notesForm').addEventListener('submit', (e) => {
    e.preventDefault();
    let anyNewDone = false;
    $('notesList').querySelectorAll('textarea[data-note-id]').forEach((ta) => {
      const h = habits.find((x) => x.id === ta.dataset.noteId);
      if (!h) return;
      setHabitNote(h, notesDateKey, ta.value);
    });
    $('notesList').querySelectorAll('input[data-note-val]').forEach((inp) => {
      const h = habits.find((x) => x.id === inp.dataset.noteVal);
      if (!h || !isMeasure(h)) return;
      const wasDone = !!h.done[notesDateKey];
      const num = parseFloat(inp.value);
      setHabitMeasureValue(h, notesDateKey, Number.isFinite(num) && num > 0 ? num : 0);
      if (!wasDone && h.done[notesDateKey]) anyNewDone = true;
    });
    save();
    notesDialog.close();
    renderHabits(anyNewDone);
  });

  /* Insights controls: Monthly Trend range toggle + Yearly Heatmap navigation & click-to-jump */
  document.querySelectorAll('.trend-range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      trendMonths = Number(btn.dataset.trendMonths) === 12 ? 12 : 6;
      renderTrend(calendar());
    });
  });
  $('hmPrevBtn').addEventListener('click', () => { hmYear--; renderHeatmap(); });
  $('hmNextBtn').addEventListener('click', () => { if (hmYear < todayDate().getFullYear()) { hmYear++; renderHeatmap(); } });
  $('hmTodayBtn').addEventListener('click', () => { hmYear = todayDate().getFullYear(); renderHeatmap(); });
  $('hmGrid').addEventListener('click', (e) => {
    const cell = e.target.closest('button[data-hm-key]');
    if (!cell) return;
    const dt = parseKey(cell.dataset.hmKey);
    const now = new Date();
    viewOffset = (dt.getFullYear() - now.getFullYear()) * 12 + (dt.getMonth() - now.getMonth());
    weekIndex = Math.floor((dt.getDate() - 1) / 7);
    renderHabits();
    $('gridWrap').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  /* Tracking day */
  $('trackBtn').addEventListener('click', openTrackDialog);
  $('trackCancel').addEventListener('click', () => trackDialog.close());
  $('trackToday').addEventListener('click', () => { $('trackInput').value = keyOf(todayDate()); });
  $('trackClear').addEventListener('click', () => { setTrackStart(null); trackDialog.close(); });
  $('trackForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const value = $('trackInput').value;
    if (!isRealDate(value)) { $('trackInput').focus(); return; }
    setTrackStart(value);
    trackDialog.close();
  });

  /* Target Progress: strict integer validation & inline feedback (no native alert) */
  $('targetInput').addEventListener('input', () => setInlineMsg('targetFeedback', ''));
  $('targetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = $('targetInput').value.trim();
    if (!/^\d+$/.test(raw) || Number(raw) < 1) {
      setInlineMsg('targetFeedback', `Enter a whole number between 1 and ${TARGET_MAX}.`, true);
      $('targetInput').focus();
      return;
    }
    const num = Number(raw);
    targetDays = clampTarget(num);
    $('targetInput').value = targetDays;
    lsSet(TARGET_KEY, targetDays);
    setInlineMsg('targetFeedback', num > TARGET_MAX ? `Adjusted to the maximum of ${TARGET_MAX} days.` : '');
    renderTargetProgress(true);
  });

  /* Edit / Delete + keyboard/touch Up/Down reordering */
  const moveSelected = (delta) => {
    const next = dialogPick + delta;
    if (next < 0 || next >= habits.length) return;
    const [item] = habits.splice(dialogPick, 1);
    habits.splice(next, 0, item);
    dialogPick = next;
    save();
    renderDialogList();
    syncDialogFields();
    renderHabits();
  };
  $('dialogMoveUp').addEventListener('click', () => moveSelected(-1));
  $('dialogMoveDown').addEventListener('click', () => moveSelected(1));

  $('renameBtn').addEventListener('click', () => openDialog('rename'));
  $('deleteBtn').addEventListener('click', () => openDialog('delete'));
  $('dialogCancel').addEventListener('click', () => dialog.close());
  $('dialogName').addEventListener('input', () => setInlineMsg('dialogError', '', true));
  $('dialogList').addEventListener('change', (e) => { dialogPick = parseInt(e.target.value, 10); syncDialogFields(); });
  $('dialogList').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

  $('dialogKind').addEventListener('change', () => syncMeasureFields($('dialogKind'), $('dialogMeasureWrap')));
  /* Clicking the dimmed area outside any dialog closes it */
  [addDialog, dialog, trackDialog, cellDialog, notesDialog].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  $('dialogForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const index = dialogPick, habit = habits[index];
    if (!habit) { dialog.close(); return; }

    if (dialogMode === 'rename') {
      const name = $('dialogName').value.trim().slice(0, NAME_MAX).trim();
      if (!name) { setInlineMsg('dialogError', 'Please enter a habit name.', true); $('dialogName').focus(); return; }
      if (isDuplicateName(name, habit.id)) { setInlineMsg('dialogError', 'Another habit already has this name.', true); $('dialogName').focus(); return; }
      const days = sortDays(editPicker.get());
      if (!days.length) { setInlineMsg('dialogError', 'Choose at least one weekday.', true); return; }
      const kind = $('dialogKind').value;
      if (kind === 'measure') {
        const target = normTarget($('dialogTarget').value);
        if (!target) { setInlineMsg('dialogError', 'Enter a positive daily goal (up to 9999).', true); $('dialogTarget').focus(); return; }
        habit.kind = 'measure';
        habit.target = target;
        const unit = normUnit($('dialogUnit').value);
        if (unit) habit.unit = unit; else delete habit.unit;
        /* Sync done flags with updated daily goal */
        if (habit.values) {
          for (const [k, v] of Object.entries(habit.values)) {
            if (v >= target) habit.done[k] = true;
            else delete habit.done[k];
          }
        }
      } else {
        delete habit.kind;
        delete habit.target;
        delete habit.unit;
      }
      const pickedColor = editColorPicker.get();
      habit.name = name;
      habit.days = days;
      habit.goal = days.length;
      habit.color = pickedColor.color;
      if (pickedColor.customColor) habit.customColor = true;
      else delete habit.customColor;
      save(); renderHabits(); dialog.close();
      return;
    }

    habits.splice(index, 1);
    sessionBaseStarts.delete(habit.id);
    save(); renderHabits(); dialog.close();
    showUndo(`Deleted "${habit.name}"`, () => {
      habits.splice(Math.min(index, habits.length), 0, habit);
      save(); renderHabits();
    });
  });

  renderHabits();
}