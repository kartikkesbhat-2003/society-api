import type { Types } from 'mongoose';

export const SOCIETY_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type SocietyStatus = (typeof SOCIETY_STATUSES)[number];

export interface Address {
  line: string;
  city: string;
  state: string;
  pincode: string;
}

export interface Society {
  _id: Types.ObjectId;
  name: string;
  /** Shared with residents so they can find the society. */
  code: string;
  address: Address;
  timezone: string;
  status: SocietyStatus;
  createdAt: Date;
}
