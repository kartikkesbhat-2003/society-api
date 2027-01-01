import type { Types } from 'mongoose';
import type { FlatJoin } from '../../utils/mongo';

export const BILL_STATUSES = ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'VOID'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];
export const PAYABLE_STATUSES: BillStatus[] = ['UNPAID', 'PARTIALLY_PAID'];

/** Copied from the charge, so that changing it later never changes an issued bill. */
export interface LineItem {
  name: string;
  amountPaise: number;
}

export interface Bill {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  runId: Types.ObjectId;
  flatId: Types.ObjectId;
  number: string;
  /** The month it is for, such as "2027-01". */
  period: string;
  lineItems: LineItem[];
  totalPaise: number;
  paidPaise: number;
  balancePaise: number;
  /** A calendar day. The bill is overdue from the next day. */
  dueDate: string;
  status: BillStatus;
  voidReason?: string;
  createdAt: Date;
}

export type BillRow = Bill & FlatJoin;
