import { model, Schema } from 'mongoose';
import { PAYMENT_PROVIDERS, type PaymentAccount } from './paymentAccounts.types';

const paymentAccountSchema = new Schema<PaymentAccount>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true, unique: true },
    provider: { type: String, enum: PAYMENT_PROVIDERS, required: true },
    keyId: { type: String },
    keySecret: { type: String },
    webhookSecret: { type: String },
    isActive: { type: Boolean, required: true },
  },
  { timestamps: true },
);

export const PaymentAccountModel = model('PaymentAccount', paymentAccountSchema, 'paymentAccounts');
