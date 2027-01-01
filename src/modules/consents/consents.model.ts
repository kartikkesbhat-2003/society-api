import { model, Schema } from 'mongoose';
import { SESSION_CLIENTS } from '../auth/auth.types';
import type { Consent } from './consents.types';

const consentSchema = new Schema<Consent>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    policyVersion: { type: String, required: true },
    acceptedAt: { type: Date, required: true },
    client: { type: String, enum: SESSION_CLIENTS, required: true },
  },
  { timestamps: true },
);
consentSchema.index({ userId: 1, policyVersion: 1 }, { unique: true });

export const ConsentModel = model('Consent', consentSchema, 'consents');
