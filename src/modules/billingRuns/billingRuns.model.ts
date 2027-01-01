import { model, Schema } from 'mongoose';
import { RUN_STATUSES, type BillingRun } from './billingRuns.types';

const billingRunSchema = new Schema<BillingRun>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    period: { type: String, required: true },
    dueDate: { type: String, required: true },
    status: { type: String, enum: RUN_STATUSES, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
// A cancelled month can be billed again.
billingRunSchema.index(
  { societyId: 1, period: 1 },
  { unique: true, partialFilterExpression: { status: 'ISSUED' } },
);
billingRunSchema.index({ societyId: 1, _id: -1 });

export const BillingRunModel = model('BillingRun', billingRunSchema, 'billingRuns');
