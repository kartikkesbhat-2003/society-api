import { model, Schema } from 'mongoose';
import { DELETION_STATUSES, type DeletionRequest } from './accountDeletion.types';

const deletionRequestSchema = new Schema<DeletionRequest>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    status: { type: String, enum: DELETION_STATUSES, required: true, default: 'PENDING' },
    reason: { type: String },
    scheduledFor: { type: Date, required: true },
  },
  { timestamps: true },
);
deletionRequestSchema.index({ status: 1, scheduledFor: 1 });
deletionRequestSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { status: 'PENDING' } },
);

export const DeletionRequestModel = model(
  'DeletionRequest',
  deletionRequestSchema,
  'deletionRequests',
);
