import type { Types } from 'mongoose';

export const CHARGE_METHODS = ['FIXED', 'PER_SQFT'] as const;
export type ChargeMethod = (typeof CHARGE_METHODS)[number];

export interface ChargeHead {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  name: string;
  method: ChargeMethod;
  /** For each flat, or for each square foot of it. */
  amountPaise: number;
  isActive: boolean;
}
