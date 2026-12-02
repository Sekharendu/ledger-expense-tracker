import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forwardedSender, mergeEmailExpenses, parseBillingMessage, type BillingMessage } from './parser.ts';

const message = (text: string, extras: Partial<BillingMessage> = {}): BillingMessage => ({
  id: 'message-1', accountKey: 'account-1', threadId: 'thread-1', subject: 'Your invoice',
  from: 'Example Store <billing@example.com>', receivedAt: '2026-11-23T12:00:00Z', documents: [{ text }], ...extras,
});

test('extracts INR total over line items, a reference, date and provenance', () => {
  const result = parseBillingMessage(message('Invoice No: INV-123\nInvoice date: 2026-11-21\nSubtotal INR 1,000\nGST INR 180\nGrand Total INR 1,180.50\nPayment successful'));
  assert.equal(result.expenses.length, 1);
  const expense = result.expenses[0];
  assert.equal(expense.amount, 118050);
  assert.equal(expense.date, '2026-11-21');
  assert.equal(expense.status, 'paid');
  assert.equal(expense.email.suggestedStatus, 'paid');
  assert.equal(expense.email.invoiceNumber, 'INV-123');
  assert.equal(expense.email.invoiceLabel, 'invoice');
  assert.equal(expense.email.messageId, 'message-1');
  assert.ok(expense.email.sourceUrl.startsWith('https://mail.google.com/'));
});
test('handles Indian grouping and a due date without counting an unpaid invoice', () => {
  const result = parseBillingMessage(message('Invoice No: BILL-17\nAmount due: ₹1,25,000.00\nDue date: 28/11/2026'));
  assert.equal(result.expenses[0].amount, 12500000);
  assert.equal(result.expenses[0].date, '2026-11-28');
  assert.equal(result.expenses[0].email.suggestedStatus, 'unpaid');
  assert.equal(result.expenses[0].status, 'review');
});
test('refunds are separate records and cannot be treated as unpaid expenses', () => {
  const result = parseBillingMessage(message('Refund amount: INR 85.00\nRefund processed\nDate: 6 November 2026', { subject: 'Your refund' }));
  assert.equal(result.expenses[0].kind, 'refund');
  assert.equal(result.expenses[0].date, '2026-11-06');
  assert.equal(result.expenses[0].email.suggestedStatus, 'paid');
  assert.equal(result.expenses[0].status, 'review');
  const partial = parseBillingMessage(message('Grand Total INR 100\nRefund amount INR 10\nRefund completed\nDate: 2026-11-10', { subject: 'Partial refund' })).expenses[0];
  assert.equal(partial.amount, 1000);
  assert.equal(partial.status, 'review');
});
test('mixed currencies, ambiguous totals and bad monetary grouping are skipped', () => {
  for (const text of ['Total: USD 25\nTotal: EUR 20', 'Total: INR 100\nTotal: INR 200', 'Items: ₹100 and ₹200', 'Total: Rs 1,2,3.00', 'Total: INR 1.234', 'Total: 100']) {
    assert.equal(parseBillingMessage(message(text)).expenses.length, 0, text);
  }
});
test('statements and failed payments do not turn into expenses', () => {
  for (const text of ['Credit card statement\nTotal: INR 1000', 'Payment failed\nTotal: INR 250']) assert.equal(parseBillingMessage(message(text)).expenses.length, 0);
});
test('missing dates are explicit in the review note', () => {
  const expense = parseBillingMessage(message('Total: ₹499')).expenses[0];
  assert.equal(expense.date, '2026-11-23');
  assert.equal(expense.email.confidence, 'medium');
  assert.match(expense.note, /inferred from email delivery/);
});
test('same-message resync and invoice/receipt pairs preserve corrected existing records', () => {
  const first = parseBillingMessage(message('Invoice No: INV-001\nTotal: INR 500')).expenses[0];
  const corrected = { ...first, merchant: 'My corrected vendor', amount: 45000, status: 'paid' as const };
  const receipt = parseBillingMessage(message('Invoice No: INV-001\nTotal: INR 500', { id: 'message-2', subject: 'Payment receipt' })).expenses[0];
  const result = mergeEmailExpenses([corrected], [first, receipt]);
  assert.equal(result.added, 0);
  assert.equal(result.duplicates, 2);
  assert.deepEqual(result.expenses, [corrected]);
});
test('different accounts and refund transactions remain distinct', () => {
  const first = parseBillingMessage(message('Invoice No: INV-001\nTotal: INR 500')).expenses[0];
  const second = parseBillingMessage(message('Invoice No: INV-001\nTotal: INR 500', { accountKey: 'another-account' })).expenses[0];
  const refund = parseBillingMessage(message('Refund amount: INR 500', { id: 'refund', subject: 'Refund' })).expenses[0];
  assert.equal(mergeEmailExpenses([first], [second, refund]).added, 2);
});

test('a body summary and attached invoice are one purchase', () => {
  const text = 'Invoice No: INV-101\nTotal: INR 499';
  const result = parseBillingMessage(message(text, { documents: [{ text }, { text, filename: 'invoice.pdf' }] }));
  assert.equal(result.expenses.length, 1);
  assert.equal(result.expenses[0].email.attachment, 'invoice.pdf');
});
test('small unpaid balances and changed invoice amounts are not silently discarded', () => {
  const first = parseBillingMessage(message('Invoice No: INV-102\nAmount due: INR 0.01')).expenses[0];
  assert.equal(first.email.suggestedStatus, 'unpaid');
  const second = parseBillingMessage(message('Invoice No: INV-102\nAmount due: INR 20', { id: 'other-message' })).expenses[0];
  assert.equal(mergeEmailExpenses([first], [second]).added, 1);
});

test('Indian GST PDF totals use rupee context without requiring an inline currency symbol', () => {
  const text = 'Invoice No. : TEST-123\nInvoice Date : 10-11-2026\nSub Total 1.000 10.00 0.00 10.00\nTotal Invoice Amount in Words:\nTen Rupees Only Total Amount Before Tax 10.00\nTotal CGST 0.00\nTotal SGST/UTGST 0.00\nTotal Amount After Tax 10.00\nTotal Invoice Amount 10.00\nPetty Cash Payment 10.00';
  const result = parseBillingMessage(message('', { subject: 'Fwd: Invoice', documents: [{ text: 'Please find the attached invoice.' }, { text, filename: 'invoice.pdf' }] }));
  assert.equal(result.expenses.length, 1);
  const expense = result.expenses[0];
  assert.equal(expense.amount, 1000);
  assert.equal(expense.date, '2026-11-10');
  assert.equal(expense.email.invoiceNumber, 'TEST-123');
  assert.equal(expense.email.attachment, 'invoice.pdf');
  assert.equal(expense.email.confidence, 'medium');
  assert.equal(expense.status, 'paid');
  assert.equal(expense.email.payment?.method, 'cash');
  assert.equal(expense.email.payment?.amountPaid, 1000);
  assert.match(expense.email.payment?.evidence ?? '', /Petty Cash Payment/);
  assert.match(expense.note, /verify the currency/);
  assert.equal(mergeEmailExpenses([expense], result.expenses).added, 0);
});

test('contextual totals exclude subtotal and tax rows, and reject conflicting final amounts', () => {
  const context = 'Currency: INR\nSub Total 100.00\nTotal CGST 9.00\nTotal SGST 9.00\n';
  assert.equal(parseBillingMessage(message(`${context}Total Amount After Tax 118.00\nTotal Invoice Amount 118.00`)).expenses[0].amount, 11800);
  assert.equal(parseBillingMessage(message(`${context}Total Invoice Amount\n118.00`)).expenses[0].amount, 11800);
  assert.equal(parseBillingMessage(message(`${context}Grand Total 118.00\nTotal Invoice Amount 119.00`)).expenses.length, 0);
  assert.equal(parseBillingMessage(message(context)).expenses.length, 0);
});

test('bare totals and non-Indian rupees are not inferred as INR', () => {
  for (const text of ['Total Invoice Amount 10.00', 'Ten Rupees Only\nTotal Invoice Amount 10.00', 'CGST 0.00\nSGST 0.00\nTotal Invoice Amount 10.00', 'Ten Rupees Only\nCGST 0.00\nSGST 0.00\nTotal Invoice Amount 1,2,3.00', 'PKR\nTen Rupees Only\nCGST 0.00\nSGST 0.00\nTotal Invoice Amount 10.00']) {
    assert.equal(parseBillingMessage(message(text)).expenses.length, 0, text);
  }
});

test('payment facts preserve final invoice totals and partial payments stay in review', () => {
  const expense = parseBillingMessage(message('Invoice No: TEST-PARTIAL\nInvoice date: 2026-11-10\nGrand Total INR 100.00\nAmount Paid INR 50.00\nBalance Due INR 50.00\nPayment successful')).expenses[0];
  assert.equal(expense.amount, 10000);
  assert.equal(expense.status, 'review');
  assert.equal(expense.email.payment?.amountPaid, 5000);
  assert.equal(expense.email.payment?.balanceDue, 5000);
  assert.notEqual(expense.email.suggestedStatus, 'paid');
});

test('automatic paid status needs payment evidence and a document date', () => {
  const expense = parseBillingMessage(message('Total INR 100.00\nPayment successful')).expenses[0];
  assert.equal(expense.status, 'review');
  assert.equal(expense.email.suggestedStatus, 'paid');
  const invoice = parseBillingMessage(message('Invoice date: 2026-11-10\nTotal INR 100.00')).expenses[0];
  assert.equal(invoice.status, 'review');
  const receipt = parseBillingMessage(message('Receipt date: 2026-11-10\nTotal INR 100.00')).expenses[0];
  assert.equal(receipt.status, 'review');
  const paid = parseBillingMessage(message('Invoice date: 2026-11-10\nPayment date: 2026-11-12\nTotal INR 100.00\nPayment status: paid')).expenses[0];
  assert.equal(paid.status, 'paid');
  assert.equal(paid.date, '2026-11-12');
  const dueFirst = parseBillingMessage(message('Due date: 2026-12-01\nInvoice date: 2026-11-10\nTotal INR 100.00\nPayment status: paid')).expenses[0];
  assert.equal(dueFirst.date, '2026-11-10');
  const dueOnly = parseBillingMessage(message('Due date: 2026-12-01\nTotal INR 100.00\nPayment status: paid')).expenses[0];
  assert.equal(dueOnly.status, 'review');
});

test('body payment evidence transfers only to an attachment with the same invoice and amount', () => {
  const body = 'Invoice No: TEST-0042\nPayment date: 2026-11-12\nTotal INR 100.00\nPayment received';
  const pdf = 'Invoice No: TEST-0042\nInvoice date: 2026-11-10\nGrand Total INR 100.00';
  const result = parseBillingMessage(message('', { documents: [{ text: body }, { text: pdf, filename: 'invoice.pdf' }] }));
  assert.equal(result.expenses.length, 1);
  assert.equal(result.expenses[0].status, 'paid');
  assert.equal(result.expenses[0].date, '2026-11-12');
  assert.equal(result.expenses[0].email.paymentSource, 'email');
  const unrelated = parseBillingMessage(message('', { subject: 'Payment successful', documents: [{ text: pdf, filename: 'invoice.pdf' }] }));
  assert.equal(unrelated.expenses[0].status, 'review');
  const pending = parseBillingMessage(message('', { documents: [{ text: body }, { text: pdf + '\nPayment pending', filename: 'invoice.pdf' }] }));
  assert.equal(pending.expenses[0].status, 'review');
});

test('PDF date layouts are read so paid receipts are not held back by an inferred date', () => {
  for (const [line, expected] of [
    ['Invoice Date: 12-Mar-2026', '2026-03-12'], ['Bill Date : 12.03.2026', '2026-03-12'], ['Order Date: Mar 12, 2026', '2026-03-12'],
    ['Customer: A Kumar Date: 12th March 2026', '2026-03-12'], ['Invoice Dt. 12/03/26', '2026-03-12'], ['Date & Time: 12 Mar 2026, 10:30 AM', '2026-03-12'],
  ]) {
    const expense = parseBillingMessage(message(`Tax Invoice\n${line}\nGrand Total ₹590.00\nPaid via UPI`)).expenses[0];
    assert.equal(expense.date, expected, line);
    assert.equal(expense.status, 'paid', line);
  }
  const delivery = parseBillingMessage(message('Invoice\nDelivery date: 12 Mar 2026\nGrand Total ₹590.00\nPaid via UPI')).expenses[0];
  assert.equal(delivery.status, 'review');
});

test('unpaid bills use the due date, then the printed issue date, before the received date', () => {
  const due = parseBillingMessage(message('Electricity Bill\nBill Date: 20/11/2026\nAmount Payable INR 1,642.00\nDue Date: 05/12/2026')).expenses[0];
  assert.equal(due.date, '2026-12-05');
  const partial = parseBillingMessage(message('Tax Invoice\nInvoice Date: 08 Nov 2026\nGrand Total INR 18,000.00\nAmount Paid INR 12,000.00\nBalance Due INR 6,000.00')).expenses[0];
  assert.equal(partial.date, '2026-11-08');
  assert.equal(partial.status, 'review');
});

test('a forwarded invoice takes its merchant from the original sender, not the person who forwarded it', () => {
  const body = 'Hi,\n\n---------- Forwarded message ---------\nFrom: *X Corp* <receipts@x.com>\nDate: Fri, 14 Nov 2026\nSubject: Your receipt from X #2144-2516-2529\nTo: Me <me@gmail.com>\n\nReceipt number: 2144-2516-2529\nDate paid: 2026-11-14\nAmount paid INR 427.00\nPayment successful';
  const result = parseBillingMessage(message(body, { subject: 'Fwd: Your receipt from X #2144-2516-2529', from: 'Sekharendu Dey <me@gmail.com>' }));
  assert.equal(result.expenses.length, 1);
  assert.equal(result.expenses[0].merchant, 'X Corp');
  assert.match(result.expenses[0].email!.invoiceKey!, /receipts@x\.com/);
  // Apple Mail and Outlook forwards, and an address with no name.
  assert.equal(forwardedSender('Fwd: Bill', [{ text: 'Begin forwarded message:\n\nFrom: Airtel <ebill@airtel.com>\nSubject: Bill' }]), 'Airtel <ebill@airtel.com>');
  assert.equal(forwardedSender('FW: Invoice', [{ text: '-----Original Message-----\nFrom: Adobe [mailto:mail@adobe.com]\nSent: Monday' }]), 'Adobe <mail@adobe.com>');
  assert.equal(forwardedSender('Fwd: Order', [{ text: 'From: orders@swiggy.in\nOrder summary' }]), 'orders@swiggy.in');
  // A normal email keeps its own sender.
  assert.equal(forwardedSender('Your invoice', [{ text: 'From: someone quoted in the body' }]), null);
  assert.equal(parseBillingMessage(message('Invoice date: 2026-11-21\nGrand Total INR 1,180.50\nPayment successful')).expenses[0].merchant, 'Example Store');
});

test('an invoice reference must contain a digit, and records which label it followed', () => {
  const junk = parseBillingMessage(message('Receipt ID: see below\nTotal paid INR 427.00\nPayment successful\nDate: 2026-11-21'));
  assert.equal(junk.expenses[0].email.invoiceNumber, undefined);
  assert.equal(junk.expenses[0].email.invoiceKey, undefined);
  const receipt = parseBillingMessage(message('Receipt number: R-2041\nTotal paid INR 427.00\nPayment successful\nDate: 2026-11-21'));
  assert.equal(receipt.expenses[0].email.invoiceNumber, 'R-2041');
  assert.equal(receipt.expenses[0].email.invoiceLabel, 'receipt');
});
test('total labels may carry a bracketed note, quantities are not currency amounts, and "Date paid" is the payment date', () => {
  const aud = parseBillingMessage(message('Tax invoice CB-118\nDate: 26/11/2026\n\nGroup lesson x2       A$130.00\nTotal (incl. GST)     A$130.00\n\nPaid in full.')).expenses;
  assert.equal(aud.length, 1);
  assert.equal(aud[0].email.currency, 'AUD');
  assert.equal(aud[0].email.originalAmount, 13000);
  const usd = parseBillingMessage(message('Receipt #NW-48213\nDate paid: November 27, 2026\n\nPro plan      $49.00\nTotal         $49.00\nAmount paid   $49.00', { receivedAt: '2026-12-01T10:00:00Z' })).expenses;
  assert.equal(usd[0].date, '2026-11-27');
});

test('a kitchen or cafe is food even when its name says "cloud"', () => {
  const [expense] = parseBillingMessage(message('Receipt #CK-2201\nDate: 28/11/2026\nTotal: INR 638\nPaid via UPI', { from: 'Chaiwala Cloud Kitchen <orders@chaiwala.example>' })).expenses;
  assert.equal(expense.category, 'Food');
});
