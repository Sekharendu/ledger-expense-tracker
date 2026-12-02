import type { Expense } from '../expenses';
import type { PaymentClassification } from './payment';

export type EmailEvidence = {
  provider: 'gmail';
  accountKey: string;
  messageId: string;
  threadId: string;
  subject: string;
  sender: string;
  sourceUrl: string;
  invoiceNumber?: string;
  /** Which label the number followed. An invoice and a receipt for one payment carry different numbers. */
  invoiceLabel?: 'invoice' | 'receipt';
  invoiceKey?: string;
  suggestedStatus: 'paid' | 'unpaid' | 'review';
  confidence: 'high' | 'medium';
  /** Amount as printed on the document, in hundredths of `currency` (INR when absent). */
  originalAmount: number;
  /** ISO code of the document's currency when it is not INR. The expense amount is then converted to INR. */
  currency?: string;
  /** INR per unit of `currency`, and the date and source of that rate. */
  exchangeRate?: number;
  rateDate?: string;
  rateSource?: string;
  attachment?: string;
  payment?: PaymentClassification;
  paymentSource?: 'email' | 'attachment';
  /** Processor version that wrote this record; a newer version may refresh it. */
  processorVersion?: string;
  /** Fields as the scanner wrote them. A record that still matches is treated as unedited. */
  imported?: Pick<Expense, 'merchant' | 'amount' | 'date' | 'category' | 'status' | 'kind' | 'note'>;
};

export type EmailExpense = Expense & { email: EmailEvidence };
export type SkippedEmail = { messageId: string; subject: string; reason: string };
export type SyncResult = {
  expenses: EmailExpense[];
  skipped: SkippedEmail[];
  scanned: number;
  hasMore: boolean;
  nextPageToken?: string;
  completedAt: string;
};
export type Connection = {
  connected: boolean;
  email?: string;
  error?: string;
  lastSync?: string;
  status?: string;
  hasMore?: boolean;
  backgroundTracking?: boolean;
  scanSchedule?: string;
  watchConnected?: boolean;
  trackingMode?: 'push' | 'polling';
};

export function isEmailEvidence(value: unknown): value is EmailEvidence {
  if (!value || typeof value !== 'object') return false;
  const evidence = value as EmailEvidence;
  return evidence.provider === 'gmail' &&
    ['accountKey', 'messageId', 'threadId', 'subject', 'sender', 'sourceUrl'].every(key => typeof (evidence as unknown as Record<string, unknown>)[key] === 'string') &&
    /^https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/[A-Za-z0-9%_-]+$/.test(evidence.sourceUrl) &&
    ['high', 'medium'].includes(evidence.confidence) && ['paid', 'unpaid', 'review'].includes(evidence.suggestedStatus) &&
    Number.isSafeInteger(evidence.originalAmount) && evidence.originalAmount > 0 &&
    // A foreign amount is only valid once it carries the rate it was converted at.
    (evidence.currency === undefined || (/^[A-Z]{3}$/.test(evidence.currency) && evidence.currency !== 'INR' &&
      typeof evidence.exchangeRate === 'number' && Number.isFinite(evidence.exchangeRate) && evidence.exchangeRate > 0 &&
      typeof evidence.rateDate === 'string' && typeof evidence.rateSource === 'string')) &&
    (evidence.invoiceKey === undefined || typeof evidence.invoiceKey === 'string') &&
    (evidence.invoiceNumber === undefined || typeof evidence.invoiceNumber === 'string') &&
    (evidence.invoiceLabel === undefined || ['invoice', 'receipt'].includes(evidence.invoiceLabel)) &&
    (evidence.attachment === undefined || typeof evidence.attachment === 'string') &&
    (evidence.paymentSource === undefined || ['email', 'attachment'].includes(evidence.paymentSource)) &&
    (evidence.payment === undefined || isPayment(evidence.payment));
}

function isPayment(value: unknown): value is PaymentClassification {
  if (!value || typeof value !== 'object') return false;
  const payment = value as PaymentClassification;
  return ['paid', 'unpaid', 'review'].includes(payment.status) && typeof payment.confirmed === 'boolean' &&
    (!payment.confirmed || payment.status === 'paid') &&
    (payment.evidence === undefined || typeof payment.evidence === 'string') &&
    (payment.method === undefined || ['cash', 'card', 'upi', 'bank_transfer'].includes(payment.method)) &&
    (payment.amountPaid === undefined || (Number.isSafeInteger(payment.amountPaid) && payment.amountPaid >= 0)) &&
    (payment.balanceDue === undefined || (Number.isSafeInteger(payment.balanceDue) && payment.balanceDue >= 0));
}
