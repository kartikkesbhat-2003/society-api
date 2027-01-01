import type { Types } from 'mongoose';

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'DELETION_PENDING', 'DELETED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface User {
  _id: Types.ObjectId;
  phone: string;
  name?: string;
  email?: string;
  isPlatformAdmin: boolean;
  status: UserStatus;
}

export interface ProfileUpdate {
  name?: string | undefined;
  email?: string | null | undefined;
}
