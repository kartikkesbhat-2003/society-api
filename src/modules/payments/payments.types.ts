import type { Types } from 'mongoose';
import type { FlatJoin } from '../../utils/mongo';

export const OFFLINE_MODES = ['CASH', 'CHEQUE', 'BANK_TRANSFER', 'UPI'] as const;
export const PAYMENT_MODES = ['ONLINE', ...OFFLINE_MODES] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const PAYMENT_STATUSES = [
  /** Online payment has been started. At most one for each bill. */
  'CREATED',
  /** Received, counted in the bill, and has a receipt. */
  'CAPTURED',
  'FAILED',
  /** Not counted in the bill until an admin decides. */
  'NEEDS_REVIEW',
  /** Reviewed and not counted, for example because it was refunded. */
  'CLOSED',
  /** Was counted, but has been taken back, for example because a cheque bounced. */
  'REVERSED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REVIEW_REASONS = [
  /** The money arrived after the bill was paid in another way or cancelled. */
  'BILL_CLOSED',
  'AMOUNT_MISMATCH',
  /** The payment company has not said for a day whether it was paid. */
  'UNCONFIRMED',
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

/** Razorpay refuses less than one rupee. */
export const MIN_ONLINE_PAISE = 100;

export interface Payment {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  billId: Types.ObjectId;
  flatId: Types.ObjectId;
  amountPaise: number;
  mode: PaymentMode;
  status: PaymentStatus;
  /** The membership of the resident who paid online or the admin who recorded the payment. */
  createdBy: Types.ObjectId;
  /** Cheque number or transaction ID. */
  reference?: string;
  /** The calendar day the money was received. */
  receivedOn?: string;
  note?: string;
  reviewReason?: ReviewReason;
  /** Where to pay online. Absent until the payment company has created it. */
  link?: { id: string; url: string; expiresAt: Date };
  providerPaymentId?: string;
  /** When the background job asks the payment company again. */
  nextCheckAt?: Date;
  idempotencyKey?: string;
  createdAt: Date;
}

export interface PaymentRow extends Payment, FlatJoin {
  bill?: { number: string };
}
