import type { Types } from 'mongoose';
import type { FlatJoin } from '../../utils/mongo';

export const ROLES = ['RESIDENT', 'GUARD', 'SOCIETY_ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const RESIDENT_TYPES = ['OWNER', 'TENANT', 'FAMILY'] as const;
export type ResidentType = (typeof RESIDENT_TYPES)[number];

export const MEMBERSHIP_STATUSES = ['PENDING', 'ACTIVE', 'REJECTED', 'REMOVED'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export interface Membership {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  societyId: Types.ObjectId;
  role: Role;
  /** Set for residents, together with residentType. */
  flatId?: Types.ObjectId;
  residentType?: ResidentType;
  status: MembershipStatus;
  decidedBy?: Types.ObjectId;
  decidedAt?: Date;
  decisionNote?: string;
  createdAt: Date;
}

/** Who is acting, where and as what. Always loaded from the database. */
export interface MembershipContext {
  userId: string;
  membershipId: string;
  societyId: string;
  role: Role;
  flatId?: string;
  residentType?: ResidentType;
}

/** For residents, who always have a flat. */
export type FlatContext = MembershipContext & { flatId: string };

/** A membership joined with the person and flat it refers to. */
export interface MemberRow extends Membership, FlatJoin {
  user: { name?: string; phone: string };
}

export interface MyMembershipRow extends Membership, FlatJoin {
  society: { name: string; status: 'ACTIVE' | 'INACTIVE' };
}
