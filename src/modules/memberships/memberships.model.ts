import { model, Schema } from 'mongoose';
import { MEMBERSHIP_STATUSES, RESIDENT_TYPES, ROLES, type Membership } from './memberships.types';

const membershipSchema = new Schema<Membership>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    societyId: { type: Schema.Types.ObjectId, required: true },
    role: { type: String, enum: ROLES, required: true },
    flatId: { type: Schema.Types.ObjectId },
    residentType: { type: String, enum: RESIDENT_TYPES },
    status: { type: String, enum: MEMBERSHIP_STATUSES, required: true },
    decidedBy: { type: Schema.Types.ObjectId },
    decidedAt: { type: Date },
    decisionNote: { type: String },
  },
  { timestamps: true },
);
// A person holds each role once per flat, but may have past memberships for the same flat.
membershipSchema.index(
  { userId: 1, societyId: 1, role: 1, flatId: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['PENDING', 'ACTIVE'] } } },
);
membershipSchema.index({ userId: 1, status: 1 });
membershipSchema.index({ societyId: 1, role: 1, status: 1, _id: -1 });
membershipSchema.index({ societyId: 1, flatId: 1, status: 1 });

export const MembershipModel = model('Membership', membershipSchema, 'memberships');
