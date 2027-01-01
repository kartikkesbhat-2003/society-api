import type { Types } from 'mongoose';
import type { FlatJoin } from '../../utils/mongo';

export const EMERGENCY_TYPES = ['MEDICAL', 'FIRE', 'SECURITY', 'OTHER'] as const;
export type EmergencyType = (typeof EMERGENCY_TYPES)[number];

export const EMERGENCY_STATUSES = ['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type EmergencyStatus = (typeof EMERGENCY_STATUSES)[number];

interface Response {
  byUserId: Types.ObjectId;
  at: Date;
}

export interface EmergencyAlert {
  _id: Types.ObjectId;
  societyId: Types.ObjectId;
  flatId?: Types.ObjectId;
  raisedBy: Types.ObjectId;
  type: EmergencyType;
  note?: string;
  status: EmergencyStatus;
  acknowledged?: Response;
  resolved?: Response;
  createdAt: Date;
}

interface Person {
  name?: string;
  phone: string;
}

export interface EmergencyRow extends EmergencyAlert, FlatJoin {
  raiser?: Person;
  acknowledger?: Person;
  resolver?: Person;
}
