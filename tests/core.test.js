import assert from 'node:assert/strict';
import test from 'node:test';
import { COLORS, isRealDate, keyOf, parseKey, pickColor } from '../src/js/config.js';
import { buildBackup, buildHabitsCsv, parseBackup, repairTodoStore } from '../src/js/backup.js';
import { fitDays, habitNote, habitValue, inferDays, isHabit, isHabits, isMeasure, makeHabit, repairHabits, sortDays, validDays } from '../src/js/habit-data.js';
import { cellState, habitStreaks, monthlyTrendData, rangeStats, startOf, windowStats, yearlyHeatmapData } from '../src/js/stats.js';
import { dayTotals, previousRecorded, rangeTotals, todoStats, weekOf } from '../src/js/todo-stats.js';

test('config helpers validate real calendar dates and avoid duplicate colors', () => {
  assert.equal(isRealDate('2026-12-24'), true);
  assert.equal(isRealDate('2024-02-29'), true);
  assert.equal(isRealDate('2026-02-29'), false);
  assert.equal(isRealDate('2026-02-31'), false);
  assert.equal(isRealDate('2026-13-01'), false);
  assert.equal(isRealDate('not-a-date'), false);
  assert.equal(keyOf(parseKey('2026-03-08')), '2026-03-08');

  assert.equal(pickColor([]), COLORS[0]);
  assert.equal(pickColor([{ color: COLORS[0] }, { color: COLORS[2] }]), COLORS[1]);
});

test('habit-data rejects impossible dates and repairs damaged habits', () => {
  const h = makeHabit('Run', COLORS[0], [5, 1, 3]);
  assert.deepEqual(h.days, [1, 3, 5]);
  assert.equal(h.goal, 3);
  assert.equal(isHabit(h), true);
  assert.equal(isHabits([h]), true);

  assert.equal(isHabit({ ...h, start: '2026-02-31' }), false);
  assert.equal(isHabit({ ...h, done: { '2026-02-31': true } }), false);
  assert.equal(validDays([1, 1]), false);
  assert.deepEqual(sortDays([0, 6, 1]), [1, 6, 0]);
  assert.deepEqual(fitDays([1, 3, 5], 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(fitDays([1, 2, 3, 4, 5], 3), [1, 3, 5]);

  const inferred = inferDays({ '2026-12-01': true, '2026-12-08': true, '2026-12-03': true }, 2);
  assert.equal(inferred.length, 2);
  assert.ok(inferred.includes(2)); // Tuesdays used twice

  const repaired = repairHabits([
    {
      id: 'bad id with spaces',
      name: '  Read  ',
      color: 'javascript:alert(1)',
      goal: 3,
      start: '2026-02-31',
      done: { '2026-12-01': true, '2026-02-31': true, '2026-12-02': false }
    },
    null
  ]);
  assert.equal(repaired.length, 1);
  assert.equal(repaired[0].name, 'Read');
  assert.equal(repaired[0].color, COLORS[0]);
  assert.deepEqual(repaired[0].done, { '2026-12-01': true });
  assert.equal(repaired[0].start, '2026-12-01');
});

test('stats compute cell states, schedule-aware ranges, and rolling target windows', () => {
  const today = parseKey('2026-12-10'); // Thursday
  const habit = {
    days: [1, 3, 5], // Mon, Wed, Fri
    start: '2026-12-01',
    done: {
      '2026-12-02': true, // Wed
      '2026-12-04': true, // Fri
      '2026-12-08': true  // Tue (unscheduled extra)
    }
  };

  assert.equal(startOf(habit, '2026-12-05'), '2026-12-05');
  assert.equal(startOf(habit, null), '2026-12-01');

  assert.equal(cellState(habit, parseKey('2026-12-11'), null, today), 'future');
  assert.equal(cellState(habit, parseKey('2026-12-01'), '2026-12-03', today), 'locked');
  assert.equal(cellState(habit, parseKey('2026-12-03'), null, today), 'rest');
  assert.equal(cellState(habit, parseKey('2026-12-08'), null, today), 'extra');
  assert.equal(cellState(habit, parseKey('2026-12-09'), null, today), 'open');

  // Mon 7th, Wed 9th, Fri 11th -> Dec 1..10 has Mon 7, Wed 2, Fri 4, Wed 9 = 4 scheduled days, 2 done
  assert.deepEqual(rangeStats(habit, parseKey('2026-12-01'), today, '2026-12-01'), { planned: 4, done: 2 });

  // Pending today skips today when unticked
  const daily = { days: [0, 1, 2, 3, 4, 5, 6], start: '2026-12-08', done: { '2026-12-08': true, '2026-12-09': true } };
  assert.deepEqual(rangeStats(daily, parseKey('2026-12-08'), today, '2026-12-08', '2026-12-10'), { planned: 2, done: 2 });

  // 7-day window ending Dec 10 (Dec 4..10) for everyday habit with 2 ticks on/after startKey
  assert.deepEqual(windowStats(daily, today, 7, '2026-12-08'), { planned: 7, done: 2 });

  // DST spring-forward boundary check (US 2026-03-08)
  const dstHabit = { days: [0, 1, 2, 3, 4, 5, 6], start: '2026-03-07', done: { '2026-03-07': true, '2026-03-08': true, '2026-03-09': true } };
  assert.deepEqual(rangeStats(dstHabit, parseKey('2026-03-07'), parseKey('2026-03-09'), '2026-03-07'), { planned: 3, done: 3 });
});

test('todo-stats ignore empty days and future dates', () => {
  const today = parseKey('2026-12-10');
  const store = {
    '2026-12-02': [{ id: '1', text: 'A', color: '#00ffc8', done: true }, { id: '2', text: 'B', color: '#03e7f7', done: false }],
    '2026-12-09': [{ id: '3', text: 'C', color: '#b4ff00', done: true }],
    '2026-12-10': [{ id: '4', text: 'D', color: '#62ff00', done: false }],
    '2026-12-12': [{ id: '5', text: 'Future', color: '#dcf905', done: true }]
  };

  assert.deepEqual(dayTotals(store, '2026-12-02'), { tasks: 2, done: 1, days: 1, rate: 50 });
  assert.deepEqual(dayTotals(store, '2026-12-05'), { tasks: 0, done: 0, days: 0, rate: null });
  assert.equal(previousRecorded(store, '2026-12-10').key, '2026-12-09');
  assert.deepEqual(weekOf(parseKey('2026-12-10')), { n: 2, from: 8, to: 14 });
  assert.deepEqual(rangeTotals(store, 2026, 11, 1, 31, today), { tasks: 4, done: 2, days: 3, rate: 50 });

  const stats = todoStats(store, today, today);
  assert.equal(stats.day.tasks, 1);
  assert.equal(stats.last.key, '2026-12-09');
  assert.equal(stats.week.tasks, 2);
  assert.equal(stats.month.days, 3);
});

test('habitStreaks skips rest days and unticked today', () => {
  // Mon, Wed, Fri habit
  const habit = {
    days: [1, 3, 5],
    start: '2026-12-01',
    done: {
      '2026-12-02': true, // Wed
      '2026-12-04': true, // Fri
      '2026-12-07': true, // Mon (streak = 3)
      // Wed 2026-12-09 missed
      '2026-12-11': true, // Fri
      '2026-12-14': true  // Mon (current = 2)
    }
  };
  // Today is Wed 2026-12-16 (not ticked yet — shouldn't break streak)
  assert.deepEqual(habitStreaks(habit, parseKey('2026-12-16'), '2026-12-01'), { current: 2, longest: 3 });
  // If today is ticked, current becomes 3 and ties longest
  const ticked = { ...habit, done: { ...habit.done, '2026-12-16': true } };
  assert.deepEqual(habitStreaks(ticked, parseKey('2026-12-16'), '2026-12-01'), { current: 3, longest: 3 });
  // Future start date returns zero streaks
  assert.deepEqual(habitStreaks(habit, parseKey('2026-12-16'), '2026-12-20'), { current: 0, longest: 0 });
});

test('backup round-trip, repair, customColor, and CSV formula protection', () => {
  const custom = makeHabit('=SUM(1,1)', '#ff9f1c', [1, 3, 5], true);
  assert.equal(custom.customColor, true);
  assert.equal(isHabit(custom), true);

  const backup = buildBackup({
    habits: [custom],
    todos: { '2026-12-24': [{ id: 't1', text: 'Plan', color: '#00ffc8', done: false }] },
    targetDays: 30,
    trackStart: '2026-12-01',
    theme: 'azura'
  });

  const parsed = parseBackup(JSON.stringify(backup));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.data.habits[0].customColor, true);
  assert.equal(parsed.data.habits[0].color, '#ff9f1c');
  assert.equal(parsed.data.targetDays, 30);
  assert.equal(parsed.data.trackStart, '2026-12-01');
  assert.equal(parsed.data.theme, 'azura');
  assert.equal(parsed.data.todos['2026-12-24'].length, 1);

  assert.equal(parseBackup('{bad').ok, false);
  assert.equal(parseBackup('{"habits":[]}').ok, false);
  assert.deepEqual(repairTodoStore({ '2026-02-31': [{ id: 'x', text: 'Nope', color: '#00ffc8', done: false }] }), {});

  const csv = buildHabitsCsv([custom], '2026-12-01', parseKey('2026-12-24'));
  assert.ok(csv.includes('"\'=SUM(1,1)"')); // Formula prefix neutralized
});

test('measurable habits and daily notes validate, repair, and round-trip cleanly', () => {
  const m = makeHabit('Read', COLORS[1], [1, 2, 3, 4, 5], false, { kind: 'measure', target: 30, unit: 'min' });
  assert.equal(isMeasure(m), true);
  assert.equal(isHabit(m), true);
  assert.equal(m.target, 30);
  assert.equal(m.unit, 'min');

  const repaired = repairHabits([{
    ...m,
    start: '2026-12-10',
    values: { '2026-12-10': 15, '2026-12-11': 35, '2026-02-31': 20, '2026-12-12': -5 },
    notes: { '2026-12-11': '  Finished chapter 3  ', '2026-02-31': 'Bad date', '2026-12-12': '   ' }
  }]);
  assert.equal(repaired.length, 1);
  assert.equal(habitValue(repaired[0], '2026-12-10'), 15);
  assert.equal(repaired[0].done['2026-12-10'], undefined);
  assert.equal(repaired[0].done['2026-12-11'], true);
  assert.equal(habitValue(repaired[0], '2026-02-31'), 0);
  assert.equal(habitNote(repaired[0], '2026-12-11'), 'Finished chapter 3');
  assert.equal(habitNote(repaired[0], '2026-12-12'), '');

  const csv = buildHabitsCsv(repaired, null, parseKey('2026-12-15'));
  assert.ok(csv.includes('"Measurable"'));
  assert.ok(csv.includes('"30 min"'));
  assert.ok(csv.includes('"1"')); // Notes count
});

test('yearlyHeatmapData and monthlyTrendData aggregate scheduled completions accurately', () => {
  const h1 = {
    days: [0, 1, 2, 3, 4, 5, 6],
    start: '2026-11-29',
    done: { '2026-11-29': true, '2026-11-30': true, '2026-12-01': true, '2026-12-02': true },
    notes: { '2026-12-02': 'Felt great' }
  };
  const h2 = {
    days: [0, 1, 2, 3, 4, 5, 6],
    start: '2026-12-01',
    done: { '2026-12-01': true }
  };
  const today = parseKey('2026-12-03');

  const hm = yearlyHeatmapData([h1, h2], 2026, null, today);
  assert.equal(hm.cells.length, 365);
  assert.equal(hm.activeDays, 4);
  assert.equal(hm.bestStreak, 4);
  // Planned up to Dec 2 (Dec 3 unticked today skipped): h1 has 4 (Nov 29, 30, Dec 1, 2), h2 has 2 (Dec 1, 2) = 6 planned, 5 done
  assert.equal(hm.totalPlanned, 6);
  assert.equal(hm.totalDone, 5);
  const dec1 = hm.cells.find((c) => c.key === '2026-12-01');
  const dec2 = hm.cells.find((c) => c.key === '2026-12-02');
  assert.equal(dec1.level, 4);
  assert.equal(dec2.level, 2); // 1 of 2 done = 0.5 -> level 2
  assert.equal(dec2.notesCount, 1);

  const trend = monthlyTrendData([h1, h2], 2026, 11, 3, null, today);
  assert.equal(trend.length, 3);
  assert.equal(trend[0].rate, null); // Oct has nothing planned
  assert.equal(trend[1].done, 2);
  assert.equal(trend[1].planned, 2);
  assert.equal(trend[2].done, 3);
  assert.equal(trend[2].planned, 4);
  assert.equal(Math.round(trend[2].rate), 75);
});
