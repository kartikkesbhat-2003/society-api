import { model, Schema } from 'mongoose';
import { DAY } from '../../config/constants';
import { PAYMENT_MODES, PAYMENT_STATUSES, REVIEW_REASONS, type Payment } from './payments.types';

const paymentSchema = new Schema<Payment>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    billId: { type: Schema.Types.ObjectId, required: true },
    flatId: { type: Schema.Types.ObjectId, required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    status: { type: String, enum: PAYMENT_STATUSES, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    reference: { type: String },
    receivedOn: { type: String },
    note: { type: String },
    reviewReason: { type: String, enum: REVIEW_REASONS },
    link: {
      type: new Schema(
        {
          id: { type: String, required: true },
          url: { type: String, required: true },
          expiresAt: { type: Date, required: true },
        },
        { _id: false },
      ),
    },
    providerPaymentId: { type: String },
    nextCheckAt: { type: Date },
    idempotencyKey: { type: String },
  },
  { timestamps: true },
);
paymentSchema.index(
  { billId: 1 },
  { unique: true, partialFilterExpression: { status: 'CREATED' }, name: 'one_open_per_bill' },
);
paymentSchema.index(
  { 'link.id': 1 },
  { unique: true, partialFilterExpression: { 'link.id': { $exists: true } } },
);
paymentSchema.index(
  { providerPaymentId: 1 },
  { unique: true, partialFilterExpression: { providerPaymentId: { $exists: true } } },
);
paymentSchema.index(
  { societyId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $exists: true } } },
);
paymentSchema.index({ societyId: 1, billId: 1, _id: -1 });
paymentSchema.index({ societyId: 1, flatId: 1, _id: -1 });
paymentSchema.index({ societyId: 1, status: 1, receivedOn: 1 });
paymentSchema.index(
  { nextCheckAt: 1 },
  { partialFilterExpression: { nextCheckAt: { $exists: true } } },
);

export const PaymentModel = model('Payment', paymentSchema, 'payments');

/** Remembers which messages from the payment company have been handled. Holds no payer details. */
interface WebhookEvent {
  _id: string;
  type: string;
  createdAt: Date;
}

const webhookEventSchema = new Schema<WebhookEvent>(
  {
    _id: { type: String, required: true },
    type: { type: String, required: true },
    createdAt: { type: Date, required: true, expires: (90 * DAY) / 1000 },
  },
  { versionKey: false },
);

export const WebhookEventModel = model('WebhookEvent', webhookEventSchema, 'webhookEvents');
