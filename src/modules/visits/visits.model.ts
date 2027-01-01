import { model, Schema } from 'mongoose';
import { DECISION_CHANNELS, VISIT_STATUSES, VISIT_TYPES, type Visit } from './visits.types';

const decisionSchema = new Schema<NonNullable<Visit['decision']>>(
  {
    byMembershipId: { type: Schema.Types.ObjectId, required: true },
    via: { type: String, enum: DECISION_CHANNELS, required: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const visitSchema = new Schema<Visit>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    flatId: { type: Schema.Types.ObjectId, required: true },
    gateId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: VISIT_TYPES, required: true },
    name: { type: String, required: true },
    phone: { type: String },
    vehicleNumber: { type: String },
    photoKey: { type: String },
    status: { type: String, enum: VISIT_STATUSES, required: true },
    passcodeId: { type: Schema.Types.ObjectId },
    decision: { type: decisionSchema },
    callPromptAt: { type: Date },
    callPromptedAt: { type: Date },
    expiresAt: { type: Date },
    entryAt: { type: Date },
    exitAt: { type: Date },
    collectedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    idempotencyKey: { type: String, required: true },
  },
  { timestamps: true },
);
visitSchema.index({ societyId: 1, _id: -1 });
visitSchema.index({ societyId: 1, status: 1, _id: -1 });
visitSchema.index({ societyId: 1, flatId: 1, _id: -1 });
visitSchema.index({ status: 1, callPromptAt: 1 });
visitSchema.index({ status: 1, expiresAt: 1 });
// A repeated request on poor signal finds the first visit instead of adding a second.
visitSchema.index({ societyId: 1, createdBy: 1, idempotencyKey: 1 }, { unique: true });

export const VisitModel = model('Visit', visitSchema, 'visits');
