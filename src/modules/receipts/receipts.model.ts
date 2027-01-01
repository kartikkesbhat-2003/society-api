import { model, Schema } from 'mongoose';
import { PAYMENT_MODES } from '../payments/payments.types';
import type { Receipt } from './receipts.types';

const text = { type: String, required: true };
const paise = { type: Number, required: true, validate: Number.isSafeInteger };

const receiptSchema = new Schema<Receipt>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    flatId: { type: Schema.Types.ObjectId, required: true },
    number: text,
    issuedOn: text,
    societyName: text,
    societyAddress: text,
    flatLabel: text,
    payerName: { type: String },
    billNumber: text,
    period: text,
    amountPaise: paise,
    balancePaise: paise,
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    reference: { type: String },
    receivedOn: text,
    cancelledAt: { type: Date },
  },
  { timestamps: true },
);
receiptSchema.index({ societyId: 1, number: 1 }, { unique: true });

export const ReceiptModel = model('Receipt', receiptSchema, 'receipts');
