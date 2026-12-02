import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isExpense, mergeExpenses, parseAmount, possibleDuplicates, sampleExpenses, summarize, toCsv, validDate, type Expense } from './expenses.ts';
import type { EmailEvidence } from './email/types.ts';

test('only confirmed expenses and refunds contribute to monthly spending', () => {
  const items = sampleExpenses(new Date('2026-11-15T12:00:00'));
  const result = summarize(items, '2026-11');
  assert.equal(result.total, 189900);
  assert.equal(result.unpaid, 99900);
  assert.equal(result.review, 1);
  assert.equal(summarize(items, '2026-10').total, 0);
  const approved = items.map(item => item.status === 'review' ? { ...item, status: 'paid' as const } : item);
  assert.equal(summarize(approved, '2026-11').total, 439800);
});
test('sample imports are idempotent and preserve user edits', () => {
  const items = sampleExpenses();
  items[0].merchant = 'Corrected merchant';
  assert.deepEqual(mergeExpenses(items, sampleExpenses()), items);
  assert.equal(mergeExpenses([], [...items, ...items]).length, items.length);
});
test('amounts use integer paise and reject ambiguous or invalid values', () => {
  assert.equal(parseAmount('1499.99'), 149999);
  for (const value of ['-5', '0', 'NaN', '1.234', '1e3', '1,000', '99999999999999999']) assert.equal(parseAmount(value), null);
});
test('dates reject impossible calendar dates and persisted data is validated', () => {
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(isExpense(sampleExpenses()[0]), true);
  assert.equal(isExpense({ ...sampleExpenses()[0], amount: -2 }), false);
  assert.equal(isExpense({ ...sampleExpenses()[0], kind: 'refund', status: 'unpaid' }), false);
});
test('CSV protects formula cells and escapes quotes and delimiters', () => {
  const item = { ...sampleExpenses()[0], merchant: '=SUM(1,2)', source: 'Receipt "quoted"' };
  const csv = toCsv([item]);
  assert.ok(csv.includes('"\'=SUM(1,2)"'));
  assert.ok(csv.includes('"Receipt ""quoted"""'));
});

test('possible duplicates: same merchant, amount and kind within three days', () => {
  const base: Expense = { id: 'a', merchant: 'Amazon', amount: 249900, date: '2026-11-09', category: 'Shopping', status: 'paid', kind: 'expense', source: 'Manual entry', note: '' };
  const items: Expense[] = [
    base,
    { ...base, id: 'b', merchant: 'amazon.in', date: '2026-11-11', source: 'Gmail' },
    { ...base, id: 'c', date: '2026-11-20' }, // too far apart
    { ...base, id: 'd', amount: 249800 }, // different amount
    { ...base, id: 'e', kind: 'refund' }, // a refund is not a repeat of the purchase
    { ...base, id: 'f', merchant: 'Swiggy' },
  ];
  const found = possibleDuplicates(items);
  assert.deepEqual([...found.keys()].sort(), ['a', 'b']);
  assert.deepEqual(found.get('a')?.map(item => item.id), ['b']);
  // "Keep both" on either record clears the pair.
  const kept = items.map(item => item.id === 'b' ? { ...item, notDuplicateOf: ['a'] } : item);
  assert.equal(possibleDuplicates(kept).size, 0);
  assert.ok(isExpense({ ...base, notDuplicateOf: ['b'] }));
  assert.ok(!isExpense({ ...base, notDuplicateOf: [1] }));
});

test('possible duplicates: invoice numbers settle it only for one sender and one kind of document', () => {
  const email = (sender: string, invoiceNumber: string, invoiceLabel: 'invoice' | 'receipt'): EmailEvidence => ({
    provider: 'gmail', accountKey: 'acct', messageId: `${sender}-${invoiceNumber}`, threadId: 't', subject: 'Receipt', sender,
    sourceUrl: 'https://mail.google.com/mail/u/0/#all/m', suggestedStatus: 'paid', confidence: 'high', originalAmount: 42700,
    invoiceNumber, invoiceLabel, invoiceKey: `acct:${sender}:${invoiceNumber.toLowerCase()}`,
  });
  const base: Expense = { id: 'x', merchant: 'Corner Shop', amount: 42700, date: '2026-11-09', category: 'Food', status: 'paid', kind: 'expense', source: 'Gmail', note: '' };
  const pair = (one: EmailEvidence, two: EmailEvidence) => possibleDuplicates([{ ...base, id: 'p', email: one }, { ...base, id: 'q', date: '2026-11-11', email: two }]).size > 0;
  // Two receipts from the shop with different numbers: two purchases.
  assert.equal(pair(email('shop@x.in', 'R-101', 'receipt'), email('shop@x.in', 'R-102', 'receipt')), false);
  // An invoice and a receipt for one payment carry different numbers: still flagged.
  assert.equal(pair(email('shop@x.in', 'INV-7', 'invoice'), email('shop@x.in', 'R-101', 'receipt')), true);
  // Different senders number things independently: still flagged.
  assert.equal(pair(email('shop@x.in', 'R-101', 'receipt'), email('pay@gateway.in', 'R-555', 'receipt')), true);
  // A record without a number (typed in by hand) is compared on merchant, amount and date alone.
  assert.equal(possibleDuplicates([{ ...base, id: 'p', email: email('shop@x.in', 'R-101', 'receipt') }, { ...base, id: 'm', source: 'Manual entry' }]).size, 2);
  assert.ok(isExpense({ ...base, email: email('shop@x.in', 'R-101', 'receipt') }));
  assert.ok(!isExpense({ ...base, email: { ...email('shop@x.in', 'R-101', 'receipt'), invoiceLabel: 'order' as 'invoice' } }));
});

test('possible duplicates: one forwarded invoice imported under two merchant names is flagged', () => {
  const email = (messageId: string, subject: string, invoiceNumber?: string): EmailEvidence => ({
    provider: 'gmail', accountKey: 'acct', messageId, threadId: messageId, subject, sender: 'me@example.com',
    sourceUrl: 'https://mail.google.com/mail/u/0/#all/m', suggestedStatus: 'review', confidence: 'medium', originalAmount: 189900, invoiceNumber,
  });
  const base: Expense = { id: 'x', merchant: 'Sekharendu Dey', amount: 189900, date: '2026-11-23', category: 'Other', status: 'review', kind: 'expense', source: 'Gmail', note: '' };
  const flagged = (one: EmailEvidence, two: EmailEvidence) => possibleDuplicates([{ ...base, id: 'old', email: one }, { ...base, id: 'new', merchant: 'AdviceFit', email: two }]).size === 2;
  // Same invoice number.
  assert.equal(flagged(email('m1', 'Fwd: Invoice from The Fitness World', 'INV-45A6'), email('m2', 'Fwd: Invoice from The Fitness World', 'inv-45a6')), true);
  // No invoice number: the same subject, ignoring "Fwd:", identifies it.
  assert.equal(flagged(email('m1', 'Fwd: Your order with X Premium'), email('m2', 'Your order with X Premium')), true);
  // Different invoice numbers, or unrelated subjects, are separate bills.
  assert.equal(flagged(email('m1', 'Fwd: Invoice from The Fitness World', 'INV-1'), email('m2', 'Fwd: Invoice from The Fitness World', 'INV-2')), false);
  assert.equal(flagged(email('m1', 'Fwd: Receipt'), email('m2', 'Fwd: Receipt')), false);
});
