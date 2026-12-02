import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBillingMessage, type BillingMessage } from './parser.ts';
import { convertToInr, detectCurrency } from './currency.ts';
import { isEmailEvidence } from './types.ts';

const message = (documents: BillingMessage['documents'], extras: Partial<BillingMessage> = {}): BillingMessage => ({
  id: 'message-1', accountKey: 'account-1', threadId: 'thread-1', subject: 'Your receipt',
  from: 'Anomaly <invoice+statements@stripe.test>', receivedAt: '2026-06-20T12:00:00Z', documents, ...extras,
});
const fixedRate = (rate: number) => async (code: string, date: string) => ({ rate, date, source: `test ${code}` });
const codeOf = (text: string) => { const result = detectCurrency(text); return 'money' in result ? result.money.code : result.reason; };

// Text as pdf.js reads a Stripe receipt and its invoice (hyphens in references are lost).
const body = 'Receipt from Anomaly\n$10.00\nPaid June 20, 2026\nReceipt number 2190-7194\nInvoice number UZTD17IG-0002\nPayment method VISA - 8372\nTotal $10.00\nAmount paid $10.00';
const receipt = 'Receipt\nInvoice number UZTD17IG 0002\nReceipt number 2190 7194\nDate paid June 20, 2026\n$10.00 paid on June 20, 2026\nPro plan 1 $10.00 $10.00\nSubtotal $10.00\nTotal $10.00\nAmount paid $10.00\nPayment history\nPayment method Date Amount paid Receipt number\nVisa - 8372 June 20, 2026 $10.00 2190 7194';
const invoice = 'Invoice\nInvoice number UZTD17IG 0002\nDate of issue June 20, 2026\nDate due June 20, 2026\n$10.00 USD due June 20, 2026\nPay online\nPro plan 1 $10.00 $10.00\nSubtotal $10.00\nTotal $10.00\nAmount due $10.00 USD';

test('detects the currency from symbols and codes beside amounts', () => {
  assert.equal(codeOf('Total $10.00'), 'USD');
  assert.equal(codeOf('Total: 25,00 €'), 'EUR');
  assert.equal(codeOf('Total £8.99'), 'GBP');
  assert.equal(codeOf('Total A$12.00'), 'AUD');
  assert.equal(codeOf('Prices in CAD\nTotal $12.00'), 'CAD');
  assert.equal(codeOf('Total AED 45.00'), 'AED');
  assert.equal(codeOf('合計 ¥1,200'), 'JPY');
  assert.equal(codeOf('Total INR 499\nUSD 6.00 equivalent'), 'INR');
  assert.equal(codeOf('Total 100'), 'INR');
  assert.match(codeOf('Total: USD 25\nTotal: EUR 20'), /more than one currency/);
  // Lowercase words are not currency codes.
  assert.equal(codeOf('try 10 times, Total ₹50'), 'INR');
});

test('a Stripe receipt with its invoice PDF becomes one paid USD expense', () => {
  const result = parseBillingMessage(message([{ text: body }, { text: invoice, filename: 'Invoice-UZTD17IG-0002.pdf' }, { text: receipt, filename: 'Receipt-2190-7194.pdf' }]));
  assert.equal(result.expenses.length, 1);
  const [expense] = result.expenses;
  assert.equal(expense.amount, 1000);
  assert.equal(expense.status, 'paid');
  assert.equal(expense.date, '2026-06-20');
  assert.equal(expense.email.currency, 'USD');
  assert.equal(expense.email.attachment, 'Receipt-2190-7194.pdf');
  assert.match(expense.note, /Amount paid: USD 10\.00/);
});

test('an unconverted foreign amount is not valid evidence; a converted one is', async () => {
  const [parsed] = parseBillingMessage(message([{ text: body }])).expenses;
  assert.equal(isEmailEvidence(parsed.email), false);
  const [converted] = await convertToInr([parsed], fixedRate(94.33));
  assert.equal(converted.amount, 94330);
  assert.equal(converted.email.originalAmount, 1000);
  assert.equal(converted.email.payment?.amountPaid, 94330);
  assert.equal(converted.email.exchangeRate, 94.33);
  assert.match(converted.note, /Converted from USD 10\.00 at 1 USD = INR 94\.33/);
  assert.equal(isEmailEvidence(converted.email), true);
});

test('European decimals, zero-decimal currencies and INR pass through correctly', async () => {
  const euro = parseBillingMessage(message([{ text: 'Rechnung / Invoice No: R-77\nInvoice date: 2026-11-02\nTotal: 1.234,56 €\nPayment successful' }])).expenses[0];
  assert.equal(euro.amount, 123456);
  const yen = parseBillingMessage(message([{ text: 'Receipt No: Y-9\nDate: 2026-11-02\nTotal ¥1,200\nPayment successful' }])).expenses[0];
  assert.equal(yen.email.currency, 'JPY');
  const [yenInr] = await convertToInr([yen], fixedRate(0.56));
  assert.equal(yenInr.amount, 67200);
  const rupees = parseBillingMessage(message([{ text: 'Invoice No: I-1\nDate: 2026-11-02\nTotal INR 499\nPayment successful' }])).expenses;
  const lookups: string[] = [];
  const same = await convertToInr(rupees, async code => { lookups.push(code); return { rate: 1, date: '', source: '' }; });
  assert.deepEqual(same, rupees);
  assert.deepEqual(lookups, []);
});

test('future due dates use today\'s rate', async () => {
  const [bill] = parseBillingMessage(message([{ text: 'Invoice No: F-1\nInvoice date: 2026-12-01\nDue date: 2027-01-15\nAmount due $40.00' }])).expenses;
  const dates: string[] = [];
  await convertToInr([bill], async (code, date) => { dates.push(date); return { rate: 90, date, source: 'test' }; }, '2026-12-02');
  assert.deepEqual(dates, ['2026-12-02']);
});
