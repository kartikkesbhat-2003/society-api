import type { Types } from 'mongoose';
import type { FlatJoin } from '../../utils/mongo';

export const VISIT_TYPES = ['GUEST', 'DELIVERY', 'CAB', 'SERVICE'] as const;
export type VisitType = (typeof VISIT_TYPES)[number];

export const VISIT_STATUSES = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'LEAVE_AT_GATE',
  'EXPIRED',
  'CANCELLED',
  'INSIDE',
  'EXITED',
  'COLLECTED',
] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export const VISIT_DECISIONS = ['APPROVED', 'REJECTED', 'LEAVE_AT_GATE'] as const;
export type VisitDecision = (typeof VISIT_DECISIONS)[number];

export const DECISION_CHANNELS = ['APP', 'PHONE_CALL', 'PASSCODE'] as const;
export type DecisionChannel = (typeof DECISION_CHANNELS)[number];

export interface Visit {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  flatId: Types.ObjectId;
  gateId: Types.ObjectId;
  type: VisitType;
  name: string;
  phone?: string;
  vehicleNumber?: string;
  photoKey?: string;
  status: VisitStatus;
  passcodeId?: Types.ObjectId;
  /** For a phone call, this is the guard who recorded the answer. */
  decision?: { byMembershipId: Types.ObjectId; via: DecisionChannel; at: Date };
  callPromptAt?: Date;
  callPromptedAt?: Date;
  /** When a request or an unused approval stops being valid. */
  expiresAt?: Date;
  entryAt?: Date;
  exitAt?: Date;
  collectedAt?: Date;
  /** The guard's membership. */
  createdBy: Types.ObjectId;
  idempotencyKey: string;
  createdAt: Date;
}

export interface VisitRow extends Visit, FlatJoin {
  gate?: { name: string };
  decider?: { name?: string };
}
