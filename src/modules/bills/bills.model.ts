import { model, Schema } from 'mongoose';
import { BILL_STATUSES, type Bill, type LineItem } from './bills.types';

const paise = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };

const lineItemSchema = new Schema<LineItem>(
  { name: { type: String, required: true }, amountPaise: paise },
  { _id: false },
);

const billSchema = new Schema<Bill>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    runId: { type: Schema.Types.ObjectId, required: true },
    flatId: { type: Schema.Types.ObjectId, required: true },
    number: { type: String, required: true },
    period: { type: String, required: true },
    lineItems: { type: [lineItemSchema], required: true },
    totalPaise: paise,
    paidPaise: paise,
    balancePaise: paise,
    dueDate: { type: String, required: true },
    status: { type: String, enum: BILL_STATUSES, required: true },
    voidReason: { type: String },
  },
  { timestamps: true },
);
billSchema.index({ societyId: 1, runId: 1, flatId: 1 }, { unique: true });
billSchema.index({ societyId: 1, number: 1 }, { unique: true });
billSchema.index({ societyId: 1, _id: -1 });
billSchema.index({ societyId: 1, flatId: 1, _id: -1 });
billSchema.index({ societyId: 1, status: 1, dueDate: 1 });

export const BillModel = model('Bill', billSchema, 'bills');
