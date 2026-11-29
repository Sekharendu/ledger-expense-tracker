import assert from 'node:assert/strict';
import test from 'node:test';
import type { Expense } from './expenses.ts';
import { cumulative, daily, ordinal, overview, shiftMonth, tickLabel, ticks, weekday } from './overview.ts';

const item = (date: string, amount: number, extra: Partial<Expense> = {}): Expense => ({
  id: `${date}-${amount}-${Math.random()}`, merchant: 'Test', amount, date, category: 'Food',
  status: 'paid', kind: 'expense', source: 'test', note: '', ...extra,
});

test('shiftMonth crosses year boundaries', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('cumulative deducts refunds and ignores unpaid and review records', () => {
  const items = [item('2026-11-02', 1000), item('2026-11-03', 300, { kind: 'refund' }), item('2026-11-03', 999, { status: 'unpaid' }), item('2026-11-04', 50, { status: 'review' })];
  assert.deepEqual(cumulative(items, '2026-11', 4), [0, 1000, 700, 700]);
});

test('a running month compares against last month to the same day', () => {
  const items = [item('2026-11-05', 2000), item('2026-10-04', 1000), item('2026-10-20', 5000)];
  const result = overview(items, '2026-11', '2026-11-10');
  assert.equal(result.cutoff, 10);
  assert.equal(result.previousToDate, 1000);
  assert.equal(result.change, 1);
  assert.equal(result.before.length, 31);
});

test('a past month compares against the whole previous month', () => {
  const items = [item('2026-10-05', 2000), item('2026-09-20', 4000)];
  const result = overview(items, '2026-10', '2026-11-10');
  assert.equal(result.cutoff, 31);
  assert.equal(result.change, -0.5);
});

test('no change is reported without an earlier month to compare', () => {
  assert.equal(overview([item('2026-11-01', 100)], '2026-11', '2026-11-02').change, null);
});

test('categories carry their change and are ordered by this month', () => {
  const items = [item('2026-11-01', 500, { category: 'Shopping' }), item('2026-11-01', 900), item('2026-10-01', 600)];
  const rows = overview(items, '2026-11', '2026-11-27').categories;
  assert.deepEqual(rows.map(row => row.category), ['Food', 'Shopping']);
  assert.equal(rows[0].change, 0.5);
  assert.equal(rows[1].change, null);
});

test('daily lists net spending per day and counts paid records', () => {
  const items = [item('2026-11-02', 1000), item('2026-11-02', 500), item('2026-11-03', 300, { kind: 'refund' }), item('2026-11-03', 999, { status: 'unpaid' })];
  const result = daily(items, '2026-11', '2026-11-04', 'month');
  assert.equal(result.days.length, 30);
  assert.deepEqual(result.values.slice(0, 5), [0, 1500, -300, 0, null]);
  assert.deepEqual(result.counts.slice(0, 4), [0, 2, 1, 0]);
});

test('7 and 15 day windows never reach into the previous month', () => {
  assert.deepEqual(daily([], '2026-11', '2026-11-03', 7).days, [1, 2, 3]);
  assert.deepEqual(daily([], '2026-11', '2026-11-27', 7).days, [21, 22, 23, 24, 25, 26, 27]);
  assert.deepEqual(daily([], '2026-11', '2026-11-27', 15).days[0], 13);
});

test('a past month windows its last days', () => {
  assert.deepEqual(daily([], '2026-10', '2026-11-27', 7).days, [25, 26, 27, 28, 29, 30, 31]);
  assert.equal(weekday('2026-11', 26), 'Thu');
});

test('ticks are round and cover the largest value', () => {
  assert.deepEqual(ticks(1914457), [0, 5000, 10000, 15000, 20000]);
  assert.deepEqual(ticks(249900), [0, 1000, 2000, 3000]);
  assert.equal(tickLabel(2500), '₹ 2.5k');
  assert.equal(tickLabel(500), '₹ 500');
  assert.equal(ordinal(27), '27th');
  assert.equal(ordinal(22), '22nd');
  assert.equal(ordinal(11), '11th');
});
