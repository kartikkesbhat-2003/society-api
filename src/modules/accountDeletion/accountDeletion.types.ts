import type { Types } from 'mongoose';

export const DELETION_STATUSES = ['PENDING', 'CANCELLED', 'COMPLETED'] as const;

export interface DeletionRequest {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  status: (typeof DELETION_STATUSES)[number];
  reason?: string;
  scheduledFor: Date;
  createdAt: Date;
}
