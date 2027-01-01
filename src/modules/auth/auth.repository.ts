import type { ClientSession } from 'mongoose';
import { OTP_MAX_ATTEMPTS, REFRESH_HISTORY_LIMIT } from '../../config/constants';
import { OtpChallengeModel, SessionModel } from './auth.model';
import type { OtpChallenge, Session, SessionClient } from './auth.types';

// ---- OTP challenges

/** A new code replaces any earlier one, so only the latest SMS works. */
export async function replaceChallenge(input: {
  phone: string;
  codeHash: string;
  expiresAt: Date;
}): Promise<string> {
  await deleteChallenges(input.phone);
  const challenge = await OtpChallengeModel.create(input);
  return challenge._id.toString();
}

export async function deleteChallenges(phone: string): Promise<void> {
  await OtpChallengeModel.deleteMany({ phone });
}

/** Counts the attempt before the code is compared, so parallel guesses cannot skip the limit. */
export function countChallengeAttempt(phone: string): Promise<OtpChallenge | null> {
  return OtpChallengeModel.findOneAndUpdate(
    {
      phone,
      consumedAt: null,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: OTP_MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: 'after' },
  )
    .lean<OtpChallenge>()
    .exec();
}

export async function consumeChallenge(id: string): Promise<boolean> {
  const result = await OtpChallengeModel.updateOne(
    { _id: id, consumedAt: null },
    { $set: { consumedAt: new Date() } },
  );
  return result.modifiedCount === 1;
}

// ---- Sessions

const active = () => ({ revokedAt: null, expiresAt: { $gt: new Date() } });

export async function insertSession(input: {
  userId: string;
  client: SessionClient;
  tokenHash: string;
  deviceName: string;
  expiresAt: Date;
}): Promise<string> {
  const session = await SessionModel.create({ ...input, rotatedAt: new Date() });
  return session._id.toString();
}

export function findActiveSession(id: string): Promise<Session | null> {
  return SessionModel.findOne({ _id: id, ...active() })
    .lean<Session>()
    .exec();
}

export async function setSessionGate(id: string, gateId: string): Promise<void> {
  await SessionModel.updateOne({ _id: id }, { $set: { gateId } });
}

export function listActiveSessions(userId: string): Promise<Session[]> {
  return SessionModel.find({ userId, ...active() })
    .sort({ rotatedAt: -1 })
    .limit(100)
    .lean<Session[]>()
    .exec();
}

/** Only one caller can rotate a given token, because the filter requires it to be current. */
export function rotateSessionToken(input: {
  currentHash: string;
  nextHash: string;
  expiresAt: Date;
}): Promise<Session | null> {
  return SessionModel.findOneAndUpdate(
    { tokenHash: input.currentHash, ...active() },
    {
      $set: { tokenHash: input.nextHash, rotatedAt: new Date(), expiresAt: input.expiresAt },
      $push: {
        previousTokenHashes: { $each: [input.currentHash], $slice: -REFRESH_HISTORY_LIMIT },
      },
    },
    { returnDocument: 'after' },
  )
    .lean<Session>()
    .exec();
}

export function findSessionByPreviousToken(hash: string): Promise<Session | null> {
  return SessionModel.findOne({ previousTokenHashes: hash, ...active() })
    .lean<Session>()
    .exec();
}

export async function revokeSession(id: string, userId: string): Promise<boolean> {
  const result = await SessionModel.updateOne(
    { _id: id, userId, ...active() },
    { $set: { revokedAt: new Date() } },
  );
  return result.modifiedCount === 1;
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await SessionModel.updateMany({ userId, ...active() }, { $set: { revokedAt: new Date() } });
}

export async function deleteAllSessions(userId: string, session: ClientSession): Promise<void> {
  await SessionModel.deleteMany({ userId }, { session });
}

export async function countUsersActiveSince(date: Date): Promise<number> {
  const [result] = await SessionModel.aggregate<{ count: number }>([
    { $match: { rotatedAt: { $gte: date } } },
    { $group: { _id: '$userId' } },
    { $count: 'count' },
  ]);
  return result?.count ?? 0;
}
