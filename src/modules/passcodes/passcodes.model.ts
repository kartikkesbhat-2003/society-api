import { model, Schema } from 'mongoose';
import { PASSCODE_STATUSES, type Passcode } from './passcodes.types';

const passcodeSchema = new Schema<Passcode>(
  {
    societyId: { type: Schema.Types.ObjectId, required: true },
    flatId: { type: Schema.Types.ObjectId, required: true },
    createdBy: { type: Schema.Types.ObjectId, required: true },
    guestName: { type: String, required: true },
    codeHash: { type: String, required: true },
    codeEncrypted: { type: String, required: true },
    validFrom: { type: Date, required: true },
    validUntil: { type: Date, required: true },
    maxEntries: { type: Number, required: true },
    usedEntries: { type: Number, required: true, default: 0 },
    status: { type: String, enum: PASSCODE_STATUSES, required: true, default: 'ACTIVE' },
  },
  { timestamps: true },
);
passcodeSchema.index(
  { societyId: 1, codeHash: 1 },
  { unique: true, partialFilterExpression: { status: 'ACTIVE' } },
);
passcodeSchema.index({ societyId: 1, flatId: 1, _id: -1 });
passcodeSchema.index({ status: 1, validUntil: 1 });

export const PasscodeModel = model('Passcode', passcodeSchema, 'passcodes');
