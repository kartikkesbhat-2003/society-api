import { model, Schema } from 'mongoose';
import { SESSION_CLIENTS, type OtpChallenge, type Session } from './auth.types';

const otpChallengeSchema = new Schema<OtpChallenge>(
  {
    phone: { type: String, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date },
  },
  { timestamps: true },
);
otpChallengeSchema.index({ phone: 1, createdAt: -1 });
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpChallengeModel = model('OtpChallenge', otpChallengeSchema, 'otpChallenges');

const sessionSchema = new Schema<Session>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    client: { type: String, enum: SESSION_CLIENTS, required: true },
    tokenHash: { type: String, required: true, unique: true },
    previousTokenHashes: { type: [String], required: true, default: [] },
    rotatedAt: { type: Date, required: true },
    deviceName: { type: String, required: true },
    gateId: { type: Schema.Types.ObjectId },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
  },
  { timestamps: true },
);
sessionSchema.index({ previousTokenHashes: 1 });
sessionSchema.index({ userId: 1, rotatedAt: -1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = model('Session', sessionSchema, 'sessions');
