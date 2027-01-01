import type { Types } from 'mongoose';

export const RUN_STATUSES = ['ISSUED', 'VOID'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** One month's bills for the whole society. */
export interface BillingRun {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  period: string;
  dueDate: string;
  status: RunStatus;
  createdBy: Types.ObjectId;
  createdAt: Date;
}
