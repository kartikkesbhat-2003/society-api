import type { Types } from 'mongoose';

export const PAYMENT_PROVIDERS = ['RAZORPAY', 'TEST'] as const;
export type PaymentProviderName = (typeof PAYMENT_PROVIDERS)[number];

/** Where a society receives online payments. Each society has its own account. */
export interface PaymentAccount {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  provider: PaymentProviderName;
  /** These three are set for Razorpay. The secrets are encrypted and never leave the API. */
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
  isActive: boolean;
}
