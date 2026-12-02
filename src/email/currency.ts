import { parseAmount } from '../expenses.ts';
import type { EmailExpense } from './types.ts';

/** How one currency's amounts are written, for the parser and the payment classifier. */
export type Money = {
  code: string;
  /** Regex source for the currency's symbols and code. */
  symbol: string;
  /** Regex source capturing one number. */
  number: string;
  /** Text of a captured number → hundredths of the currency unit, or null. */
  parse: (raw: string) => number | null;
};

function indianOrInternational(raw: string): number | null {
  // Accept grouping only when it is valid Indian or international grouping.
  const clean = raw.trim();
  if (clean.includes(',') && !/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(clean) && !/^\d{1,2}(?:,\d{2})*,\d{3}(?:\.\d{1,2})?$/.test(clean)) return null;
  return parseAmount(clean.replaceAll(',', ''));
}

/** "1,234.56", "1.234,56", "10,00", "1200": a 1–2 digit tail after the last separator is the fraction. */
function anyGrouping(raw: string): number | null {
  const clean = raw.trim();
  const fraction = clean.match(/[.,](\d{1,2})$/);
  const whole = fraction ? clean.slice(0, -fraction[0].length) : clean;
  const group = whole.match(/[.,]/)?.[0];
  if (group && (group === fraction?.[0][0] || !new RegExp(`^\\d{1,3}(?:\\${group}\\d{3})+$`).test(whole))) return null;
  return parseAmount(`${whole.replace(/[.,]/g, '')}${fraction ? `.${fraction[1]}` : ''}`);
}

export const INR: Money = { code: 'INR', symbol: '(?:INR|Rs\\.?|₹)', number: '(\\d[\\d,]*(?:\\.\\d{1,2})?)(?![\\d.])', parse: indianOrInternational };
const foreignNumber = '(\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)(?![\\d])';

/**
 * Codes are matched case-sensitively when detecting, so words such as "try" or "all" never read as a currency.
 * A bare "$" or "¥" is resolved by `detectCurrency`.
 */
const FOREIGN: [code: string, symbols: string][] = [
  ['USD', 'USD|US\\$'], ['EUR', 'EUR|€'], ['GBP', 'GBP|£'], ['JPY', 'JPY|円'], ['CNY', 'CNY|RMB|CN¥|元'],
  ['AUD', 'AUD|AU?\\$'], ['CAD', 'CAD|CA?\\$'], ['SGD', 'SGD|S\\$'], ['HKD', 'HKD|HK\\$'], ['NZD', 'NZD|NZ\\$'],
  ['MXN', 'MXN|MX\\$'], ['BRL', 'BRL|R\\$'], ['CHF', 'CHF'], ['SEK', 'SEK'], ['NOK', 'NOK'], ['DKK', 'DKK'],
  ['PLN', 'PLN|zł'], ['CZK', 'CZK|Kč'], ['HUF', 'HUF'], ['RON', 'RON'], ['TRY', 'TRY|₺'], ['RUB', 'RUB|₽'],
  ['ILS', 'ILS|₪'], ['ZAR', 'ZAR'], ['AED', 'AED'], ['SAR', 'SAR'], ['QAR', 'QAR'], ['KWD', 'KWD'], ['BHD', 'BHD'],
  ['OMR', 'OMR'], ['MYR', 'MYR|RM'], ['THB', 'THB|฿'], ['IDR', 'IDR|Rp\\.?'], ['PHP', '₱'], ['VND', 'VND|₫'],
  ['KRW', 'KRW|₩'], ['TWD', 'TWD|NT\\$'], ['BDT', 'BDT|৳|Tk\\.?'], ['PKR', 'PKR'], ['LKR', 'LKR'], ['NPR', 'NPR'],
  ['MUR', 'MUR'], ['SCR', 'SCR'], ['EGP', 'EGP'], ['NGN', 'NGN|₦'], ['KES', 'KES'],
];
const DOLLARS = ['AUD', 'CAD', 'SGD', 'HKD', 'NZD', 'MXN', 'TWD'];

function money(code: string, symbols: string): Money {
  return { code, symbol: `(?:${symbols})`, number: foreignNumber, parse: anyGrouping };
}

function hasAmount(text: string, symbols: string, flags = 'g') {
  // Codes must stand alone ("USD", not "USDT"); symbols may touch the number ("$10").
  const symbol = `(?<![A-Za-z])(?:${symbols})(?![A-Za-z])`;
  return new RegExp(`${symbol}[ \\t]*${foreignNumber}|${foreignNumber}[ \\t]*${symbol}`, flags).test(text);
}

/** Any non-INR currency named or symbolised anywhere, even without an amount beside it. */
export function mentionsForeignCurrency(text: string) {
  return new RegExp(`(?<![A-Za-z])(?:${FOREIGN.map(item => item[1]).join('|')}|\\$|¥)(?![A-Za-z])`).test(text);
}

/**
 * The currency a document's amounts are written in. INR wins whenever INR amounts are present,
 * since that is what was charged; a document with no currency marks is read as INR, as before.
 */
export function detectCurrency(text: string): { money: Money } | { reason: string } {
  if (hasAmount(text, '\\bINR|\\bRs\\.?|₹', 'gi')) return { money: INR };
  const found = new Map<string, string>();
  for (const [code, symbols] of FOREIGN) if (hasAmount(text, symbols)) found.set(code, symbols);
  if (hasAmount(text, '\\$')) {
    // "$" on its own is US dollars unless the document names another dollar.
    const named = DOLLARS.filter(code => new RegExp(`\\b${code}\\b`).test(text));
    const code = !/\bUSD\b/.test(text) && named.length === 1 ? named[0] : 'USD';
    found.set(code, `${found.get(code) ?? FOREIGN.find(item => item[0] === code)![1]}|\\$`);
  }
  if (hasAmount(text, '¥')) {
    const code = /\b(?:CNY|RMB)\b/.test(text) ? 'CNY' : 'JPY';
    found.set(code, `${found.get(code) ?? FOREIGN.find(item => item[0] === code)![1]}|¥`);
  }
  if (found.size > 1) return { reason: `Amounts in more than one currency (${[...found.keys()].join(', ')}); review the original email manually.` };
  const [entry] = found;
  return { money: entry ? money(entry[0], entry[1]) : INR };
}

export type Rate = { rate: number; date: string; source: string };
export type RateLookup = (code: string, date: string) => Promise<Rate>;

export class RateUnavailableError extends Error {}

const rateCache = new Map<string, Promise<Rate>>();

async function json(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal: signal ?? AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Rate lookup failed (${response.status})`);
  return response.json() as Promise<Record<string, unknown>>;
}

/**
 * INR per unit of `code` on `date`: the ECB reference rate (Frankfurter) where it exists, otherwise the
 * open currency-api snapshot for that day. Only the currency code and the date are sent.
 */
export const fetchInrRate: RateLookup = (code, date) => {
  const key = `${code}:${date}`;
  const cached = rateCache.get(key);
  if (cached) return cached;
  const lookup = (async (): Promise<Rate> => {
    try {
      const body = await json(`https://api.frankfurter.dev/v1/${date}?base=${code}&symbols=INR`);
      const rate = (body.rates as Record<string, number> | undefined)?.INR;
      if (typeof rate === 'number' && rate > 0) return { rate, date: String(body.date ?? date), source: 'European Central Bank reference rate' };
    } catch { /* fall through to the second source */ }
    const lower = code.toLowerCase();
    for (const url of [
      `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/${lower}.min.json`,
      `https://${date}.currency-api.pages.dev/v1/currencies/${lower}.min.json`,
    ]) {
      try {
        const body = await json(url);
        const rate = (body[lower] as Record<string, number> | undefined)?.inr;
        if (typeof rate === 'number' && rate > 0) return { rate, date: String(body.date ?? date), source: 'currency-api daily rate' };
      } catch { /* try the next mirror */ }
    }
    throw new RateUnavailableError(`No ${code}→INR rate available for ${date}.`);
  })();
  rateCache.set(key, lookup);
  lookup.catch(() => rateCache.delete(key));
  return lookup;
};

const formatRate = (rate: number) => rate >= 1 ? rate.toFixed(2) : rate.toPrecision(4);

/**
 * Converts foreign-currency expenses to INR paise at the rate for their transaction date.
 * `email.originalAmount` keeps the amount as printed (in the source currency) so duplicates still match.
 */
export async function convertToInr(expenses: EmailExpense[], rateFor: RateLookup = fetchInrRate, today = new Date().toISOString().slice(0, 10)): Promise<EmailExpense[]> {
  return Promise.all(expenses.map(async expense => {
    const code = expense.email.currency;
    if (!code || code === 'INR') return expense;
    // A future-dated due date has no rate yet; use the latest one.
    const { rate, date, source } = await rateFor(code, expense.date > today ? today : expense.date);
    const inr = (value: number) => Math.round(value * rate);
    const amount = inr(expense.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new RateUnavailableError(`Converted ${code} amount is not usable.`);
    const payment = expense.email.payment && {
      ...expense.email.payment,
      ...(expense.email.payment.amountPaid !== undefined ? { amountPaid: inr(expense.email.payment.amountPaid) } : {}),
      ...(expense.email.payment.balanceDue !== undefined ? { balanceDue: inr(expense.email.payment.balanceDue) } : {}),
    };
    const conversion = `Converted from ${code} ${(expense.amount / 100).toFixed(2)} at 1 ${code} = INR ${formatRate(rate)} (${source}, ${date}).`;
    return { ...expense, amount, note: `${expense.note} ${conversion}`, email: { ...expense.email, payment, exchangeRate: rate, rateDate: date, rateSource: source } };
  }));
}
