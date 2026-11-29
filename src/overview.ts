import { categories, type Category, type Expense } from './expenses.ts';

const monthsLong = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthsShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const monthLong = (month: string) => monthsLong[Number(month.slice(5, 7)) - 1];
export const monthShort = (month: string) => monthsShort[Number(month.slice(5, 7)) - 1];
export const shortDate = (date: string) => `${Number(date.slice(8, 10))} ${monthShort(date)}`;
export const daysIn = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export function shiftMonth(month: string, offset: number) {
  const value = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + offset, 1);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`;
}

const signed = (item: Expense) => item.kind === 'refund' ? -item.amount : item.amount;
const paidIn = (items: Expense[], month: string) => items.filter(item => item.status === 'paid' && item.date.startsWith(month));
const day = (item: Expense) => Number(item.date.slice(8, 10));

/** Running total of paid records (refunds deducted) for days 1..upTo, in paise. */
export function cumulative(items: Expense[], month: string, upTo: number) {
  const perDay = new Array<number>(upTo).fill(0);
  for (const item of paidIn(items, month)) if (day(item) <= upTo) perDay[day(item) - 1] += signed(item);
  let running = 0;
  return perDay.map(value => (running += value));
}

/** Change as a fraction, or null when there is nothing earlier to compare against. */
const change = (now: number, before: number) => before > 0 ? (now - before) / before : null;

/**
 * Everything the Overview needs for one month: this month's running total, last month's for
 * comparison (to the same day while the month is still running), and the per-category split.
 */
export function overview(items: Expense[], month: string, today: string) {
  const previous = shiftMonth(month, -1);
  const running = month === today.slice(0, 7);
  const future = month > today.slice(0, 7);
  const lastPaidDay = Math.max(0, ...paidIn(items, month).map(day));
  // While the month runs, the line stops today (or at a later-dated paid record, so it always reaches the total).
  const cutoff = future ? lastPaidDay : running ? Math.max(Number(today.slice(8, 10)), lastPaidDay) : daysIn(month);
  const previousCutoff = running ? Math.min(cutoff, daysIn(previous)) : daysIn(previous);
  const current = cumulative(items, month, cutoff);
  const before = cumulative(items, previous, daysIn(previous));
  const total = paidIn(items, month).reduce((sum, item) => sum + signed(item), 0);
  const previousToDate = before[previousCutoff - 1] ?? 0;
  const byCategory = (month_: string, upTo: number) => (category: Category) =>
    paidIn(items, month_).filter(item => item.category === category && day(item) <= upTo).reduce((sum, item) => sum + signed(item), 0);
  const now = byCategory(month, 31);
  const then = byCategory(previous, previousCutoff);
  return {
    previous, running, cutoff, current, before, total, previousToDate,
    change: change(total, previousToDate),
    categories: categories
      .map(category => ({ category, amount: now(category), previous: then(category) }))
      .filter(row => row.amount !== 0 || row.previous !== 0)
      .map(row => ({ ...row, change: change(row.amount, row.previous) }))
      .sort((a, b) => b.amount - a.amount),
  };
}

export type Range = 7 | 15 | 'month';
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekday = (month: string, dayOfMonth: number) => weekdays[new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, dayOfMonth).getDay()];

/**
 * Net paid spending per day (refunds deducted, in paise) for one month. The 7- and 15-day windows
 * never leave the month: they end on the month's last recorded day (today while it runs) and stop at the 1st.
 * In the month view, days after that end are listed with a null value so the axis still spans the month.
 */
export function daily(items: Expense[], month: string, today: string, range: Range) {
  const length = daysIn(month);
  const perDay = new Array<number>(length).fill(0);
  const counts = new Array<number>(length).fill(0);
  for (const item of paidIn(items, month)) { perDay[day(item) - 1] += signed(item); counts[day(item) - 1] += 1; }
  const running = month === today.slice(0, 7);
  const future = month > today.slice(0, 7);
  const lastPaidDay = Math.max(0, ...paidIn(items, month).map(day));
  const end = Math.min(length, Math.max(1, future ? lastPaidDay : running ? Math.max(Number(today.slice(8, 10)), lastPaidDay) : length));
  const start = range === 'month' ? 1 : Math.max(1, end - range + 1);
  const last = range === 'month' ? length : end;
  const days = Array.from({ length: last - start + 1 }, (_, i) => start + i);
  return {
    end, days,
    values: days.map(d => d <= end ? perDay[d - 1] : null),
    counts: days.map(d => counts[d - 1]),
  };
}

/** Round chart ticks: steps of 1, 2, 2.5 or 5 × 10ⁿ rupees (about four of them), stopping at the first that covers the largest value. */
export function ticks(maxPaise: number) {
  const top = Math.max(maxPaise / 100, 1);
  const raw = top / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * magnitude).find(value => value >= raw)!;
  return Array.from({ length: Math.max(1, Math.ceil(top / step - 1e-9)) + 1 }, (_, i) => i * step);
}

export const tickLabel = (rupees: number) => rupees >= 1000 ? `₹ ${Number((rupees / 1000).toFixed(1))}k` : `₹ ${rupees}`;
