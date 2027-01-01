import PDFDocument from 'pdfkit';
import { formatPaise } from '../../utils/money';
import type { PaymentMode } from '../payments/payments.types';
import type { Receipt } from './receipts.types';

const MODE_TEXT: Record<PaymentMode, string> = {
  ONLINE: 'Online',
  CASH: 'Cash',
  CHEQUE: 'Cheque',
  BANK_TRANSFER: 'Bank transfer',
  UPI: 'UPI',
};
const MARGIN = 50;
const LABEL_WIDTH = 150;

/** The built-in fonts have only Western letters and no rupee sign. */
const toPrintable = (text: string) => text.replace(/[^\x20-\x7e\xa1-\xff]/g, '?');
const toAmount = (paise: number) => formatPaise(paise).replace('₹', 'Rs. ');
const toDate = (day: string) => day.split('-').reverse().join('/');

function toRows(receipt: Receipt): [label: string, value: string][] {
  const { payerName, reference } = receipt;
  return [
    ['Receipt number', receipt.number],
    ['Receipt date', toDate(receipt.issuedOn)],
    ['Flat', receipt.flatLabel],
    ...(payerName ? [['Paid by', payerName] as [string, string]] : []),
    ['Bill', `${receipt.billNumber} for ${toDate(receipt.period)}`],
    ['Received on', toDate(receipt.receivedOn)],
    ['Paid through', MODE_TEXT[receipt.mode]],
    ...(reference ? [['Reference', reference] as [string, string]] : []),
    ['Amount received', toAmount(receipt.amountPaise)],
    ['Left to pay on this bill', toAmount(receipt.balancePaise)],
  ];
}

/** Returns a stream that has already been ended. */
export function createReceiptPdf(receipt: Receipt): PDFKit.PDFDocument {
  const doc = new PDFDocument({
    size: 'A5',
    layout: 'landscape',
    margin: MARGIN,
    info: { Title: `Receipt ${receipt.number}` },
  });
  doc.font('Helvetica-Bold').fontSize(16).text(toPrintable(receipt.societyName));
  doc.font('Helvetica').fontSize(9).text(toPrintable(receipt.societyAddress));
  doc.moveDown().font('Helvetica-Bold').fontSize(13);
  doc.text(receipt.cancelledAt ? 'Payment receipt - CANCELLED' : 'Payment receipt');
  doc.moveDown(0.5).fontSize(10);
  for (const [label, value] of toRows(receipt)) {
    const top = doc.y;
    doc.font('Helvetica').text(label, MARGIN, top, { width: LABEL_WIDTH });
    doc.font('Helvetica-Bold').text(toPrintable(value), MARGIN + LABEL_WIDTH, top);
    doc.moveDown(0.35);
  }
  doc.moveDown().font('Helvetica').fontSize(8);
  doc.text('This receipt was made by a computer and needs no signature.', MARGIN);
  doc.end();
  return doc;
}
