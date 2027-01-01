import type { Types } from 'mongoose';
import type { FlatJoin } from '../../utils/mongo';

export const COMPLAINT_CATEGORIES = [
  'PLUMBING',
  'ELECTRICAL',
  'CLEANING',
  'SECURITY',
  'LIFT',
  'PARKING',
  'NOISE',
  'OTHER',
] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

/** RESOLVED means fixed. CLOSED means it ended without a fix, for example as a duplicate. */
export const COMPLAINT_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
  'REOPENED',
] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

/** What an admin may do next. Residents can only reopen. */
export const NEXT_STATUSES: Record<ComplaintStatus, readonly ComplaintStatus[]> = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  REOPENED: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['RESOLVED', 'CLOSED'],
  RESOLVED: ['IN_PROGRESS'],
  CLOSED: ['IN_PROGRESS'],
};
export const FINISHED_STATUSES: readonly ComplaintStatus[] = ['RESOLVED', 'CLOSED'];

export interface StatusChange {
  status: ComplaintStatus;
  byMembershipId: Types.ObjectId;
  note?: string;
  at: Date;
}

export interface Complaint {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  /** Counts up within the society, so that people can refer to it. */
  number: number;
  flatId: Types.ObjectId;
  /** The resident's membership. */
  raisedBy: Types.ObjectId;
  category: ComplaintCategory;
  title: string;
  description: string;
  photos: { fileId: Types.ObjectId; storageKey: string }[];
  status: ComplaintStatus;
  /** Whoever does the work. Often a plumber or electrician without an account. */
  assignee?: string;
  history: StatusChange[];
  /** Set while it is resolved or closed. */
  finishedAt?: Date;
  idempotencyKey: string;
  createdAt: Date;
}

export type ComplaintRow = Complaint & FlatJoin;

export interface ComplaintComment {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  complaintId: Types.ObjectId;
  authorMembershipId: Types.ObjectId;
  body: string;
  createdAt: Date;
}
