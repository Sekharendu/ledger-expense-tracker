import { isEmailEvidence, type EmailEvidence } from './email/types.ts';

export const categories = ['Shopping', 'Food', 'Transport', 'Utilities', 'Software', 'Other'] as const;
export type Category = typeof categories[number];
export type Expense = {
  id: string; merchant: string; amount: number; date: string;
  category: Category; status: 'paid' | 'unpaid' | 'review';
  kind: 'expense' | 'refund'; source: string; note: string;
  email?: EmailEvidence;
  /** Records the person said are not duplicates of this one ("Keep both"). */
  notDuplicateOf?: string[];
};

// Two records within this many days of each other, for the same merchant, amount and kind, look like one payment recorded twice.
const DUPLICATE_DAYS = 3;
const merchantKey = (merchant: string) => merchant.toLowerCase().replace(/[^a-z0-9]/g, '');
const sameMerchant = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
// invoiceKey is "account:sender:number"; without the number it names the account and sender.
const invoiceSender = (email: EmailEvidence) => email.invoiceKey && email.invoiceNumber ? email.invoiceKey.slice(0, -(email.invoiceNumber.length + 1)) : undefined;
/**
 * A sender numbers its invoices (or its receipts) uniquely, so two invoices from one sender with
 * different numbers are two bills. Numbers aren't compared across senders, or between an invoice
 * and a receipt: those can be two documents for one payment.
 */
function separateBills(a: Expense, b: Expense) {
  const x = a.email, y = b.email;
  if (!x?.invoiceNumber || !y?.invoiceNumber || !x.invoiceLabel || x.invoiceLabel !== y.invoiceLabel) return false;
  const sender = invoiceSender(x);
  return sender !== undefined && sender === invoiceSender(y) && x.invoiceNumber.toLowerCase() !== y.invoiceNumber.toLowerCase();
}

/**
 * Likely duplicates: for each flagged record, the other records it may repeat. Exact repeats of one
 * email are already stopped at import; this catches the rest, such as an order confirmation and its
 * invoice, or a bill typed in by hand and then imported from Gmail. A pair the person kept is skipped,
 * and so are two invoices (or two receipts) from one sender with different numbers.
 */
const subjectKey = (subject: string) => subject.replace(/^\s*(?:(?:re|fwd?|fw)\s*:\s*)+/i, '').trim().toLowerCase();
/**
 * Two imports of one document, whatever merchant name each was given. An invoice forwarded twice
 * may have been imported once under the forwarder's name and once under the real merchant.
 */
function sameDocument(a: Expense, b: Expense) {
  const x = a.email, y = b.email;
  if (!x || !y) return false;
  if (x.invoiceNumber && y.invoiceNumber) return x.invoiceNumber.toLowerCase() === y.invoiceNumber.toLowerCase();
  const subject = subjectKey(x.subject);
  return subject.length >= 12 && subject === subjectKey(y.subject);
}

export function possibleDuplicates(items: Expense[]): Map<string, Expense[]> {
  const groups = new Map<string, Expense[]>();
  for (const item of items) {
    const key = `${item.kind}:${item.amount}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const found = new Map<string, Expense[]>();
  const add = (item: Expense, other: Expense) => found.set(item.id, [...(found.get(item.id) ?? []), other]);
  for (const group of groups.values()) {
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      if (a.id === b.id || a.notDuplicateOf?.includes(b.id) || b.notDuplicateOf?.includes(a.id)) continue;
      if (!(sameMerchant(merchantKey(a.merchant), merchantKey(b.merchant)) || sameDocument(a, b)) || daysApart(a.date, b.date) > DUPLICATE_DAYS || separateBills(a, b)) continue;
      add(a, b); add(b, a);
    }
  }
  return found;
}

export function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function parseAmount(value: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

export function summarize(items: Expense[], month: string) {
  const paid = items.filter(item => item.status === 'paid' && item.date.startsWith(month));
  const signed = (item: Expense) => item.kind === 'refund' ? -item.amount : item.amount;
  return {
    total: paid.reduce((sum, item) => sum + signed(item), 0),
    count: paid.length,
    categories: categories.map(category => ({ category, amount: paid.filter(item => item.category === category).reduce((sum, item) => sum + signed(item), 0) })),
    unpaid: items.filter(item => item.status === 'unpaid' && item.kind === 'expense').reduce((sum, item) => sum + item.amount, 0),
    review: items.filter(item => item.status === 'review').length,
  };
}

export function mergeExpenses(existing: Expense[], incoming: Expense[]) {
  const seen = new Set(existing.map(item => item.id));
  return [...existing, ...incoming.filter(item => { if (seen.has(item.id)) return false; seen.add(item.id); return true; })];
}

export function sampleExpenses(now = new Date()): Expense[] {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return [
    { id: `demo-${month}-1`, merchant: 'Adobe', amount: 149900, date: `${month}-02`, category: 'Software', status: 'paid', kind: 'expense', source: 'Sample email · Adobe receipt', note: 'Creative Cloud monthly subscription. This is fictional sample data.' },
    { id: `demo-${month}-2`, merchant: 'Swiggy', amount: 48500, date: `${month}-05`, category: 'Food', status: 'paid', kind: 'expense', source: 'Sample email · Your order receipt', note: 'Dinner delivery. This is fictional sample data.' },
    { id: `demo-${month}-3`, merchant: 'Amazon', amount: 249900, date: `${month}-09`, category: 'Shopping', status: 'review', kind: 'expense', source: 'Sample email · Invoice attached', note: 'Payment status needs confirmation. This is fictional sample data.' },
    { id: `demo-${month}-4`, merchant: 'Airtel', amount: 99900, date: `${month}-28`, category: 'Utilities', status: 'unpaid', kind: 'expense', source: 'Sample email · Broadband bill', note: 'Due on the date shown. This is fictional sample data.' },
    { id: `demo-${month}-5`, merchant: 'Swiggy refund', amount: 8500, date: `${month}-06`, category: 'Food', status: 'paid', kind: 'refund', source: 'Sample email · Refund confirmation', note: 'Partial order refund. This is fictional sample data.' },
  ];
}

export function isExpense(value: unknown): value is Expense {
  if (!value || typeof value !== 'object') return false;
  const item = value as Expense;
  return typeof item.id === 'string' && typeof item.merchant === 'string' && item.merchant.trim().length > 0 && Number.isSafeInteger(item.amount) && item.amount > 0 && typeof item.date === 'string' && validDate(item.date) && categories.includes(item.category) && ['paid', 'unpaid', 'review'].includes(item.status) && ['expense', 'refund'].includes(item.kind) && !(item.kind === 'refund' && item.status === 'unpaid') && typeof item.source === 'string' && typeof item.note === 'string' && (item.email === undefined || isEmailEvidence(item.email)) && (item.notDuplicateOf === undefined || (Array.isArray(item.notDuplicateOf) && item.notDuplicateOf.every(id => typeof id === 'string')));
}

export function toCsv(items: Expense[]) {
  // Prefix spreadsheet formulas to keep merchant and source text inert on export.
  const cell = (value: string) => `"${(/^[=+@\-\t\r]/.test(value) ? "'" + value : value).replace(/"/g, '""')}"`;
  return ['Merchant,Amount,Currency,Date,Category,Status,Kind,Source', ...items.map(item => [cell(item.merchant), (item.amount / 100).toFixed(2), 'INR', item.date, item.category, item.status, item.kind, cell(item.source)].join(','))].join('\r\n');
}
