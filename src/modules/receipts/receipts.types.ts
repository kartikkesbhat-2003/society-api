import type { Types } from 'mongoose';
import type { PaymentMode } from '../payments/payments.types';

/** Everything is copied, so that a receipt never changes after it has been given out. */
export interface Receipt {
  /** The same ID as its payment, so a payment can never have two receipts. */
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  flatId: Types.ObjectId;
  number: string;
  /** A calendar day. */
  issuedOn: string;
  societyName: string;
  societyAddress: string;
  flatLabel: string;
  /** The person who paid online. Unknown for other payments. */
  payerName?: string;
  billNumber: string;
  period: string;
  amountPaise: number;
  balancePaise: number;
  mode: PaymentMode;
  reference?: string;
  receivedOn: string;
  cancelledAt?: Date;
}
