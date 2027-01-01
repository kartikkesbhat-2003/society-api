import { model, Schema } from 'mongoose';
import { EMERGENCY_STATUSES, EMERGENCY_TYPES, type EmergencyAlert } from './emergencies.types';

const responseSchema = new Schema(
  { byUserId: { type: Schema.Types.ObjectId, required: true }, at: { type: Date, required: true } },
  { _id: false },
);

const emergencySchema = new Schema<EmergencyAlert>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    flatId: { type: Schema.Types.ObjectId },
    raisedBy: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: EMERGENCY_TYPES, required: true },
    note: { type: String },
    status: { type: String, enum: EMERGENCY_STATUSES, required: true, default: 'ACTIVE' },
    acknowledged: { type: responseSchema },
    resolved: { type: responseSchema },
  },
  { timestamps: true },
);
emergencySchema.index({ societyId: 1, status: 1, _id: -1 });
emergencySchema.index({ societyId: 1, flatId: 1, _id: -1 });

export const EmergencyModel = model('EmergencyAlert', emergencySchema, 'emergencyAlerts');
