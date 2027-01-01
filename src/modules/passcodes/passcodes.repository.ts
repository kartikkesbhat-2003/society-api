import type { ClientSession } from 'mongoose';
import { lookupFlat, toObjectId } from '../../utils/mongo';
import type { CursorQuery } from '../../utils/validation';
import { PasscodeModel } from './passcodes.model';
import type { Passcode, PasscodeRow } from './passcodes.types';

const usable = () => {
  const now = new Date();
  return {
    status: 'ACTIVE' as const,
    validFrom: { $lte: now },
    validUntil: { $gt: now },
    $expr: { $lt: ['$usedEntries', '$maxEntries'] },
  };
};

export async function insertPasscode(input: {
  societyId: string;
  flatId: string;
  createdBy: string;
  guestName: string;
  codeHash: string;
  codeEncrypted: string;
  validFrom: Date;
  validUntil: Date;
  maxEntries: number;
}): Promise<Passcode> {
  return (await PasscodeModel.create(input)).toObject<Passcode>();
}

export function countActivePasscodes(societyId: string, flatId: string): Promise<number> {
  return PasscodeModel.countDocuments({ societyId, flatId, status: 'ACTIVE' }).exec();
}

export function findPasscodes(
  societyId: string,
  flatId: string,
  { cursor, limit }: CursorQuery,
): Promise<Passcode[]> {
  return PasscodeModel.find({ societyId, flatId, ...(cursor && { _id: { $lt: cursor } }) })
    .sort({ _id: -1 })
    .limit(limit)
    .lean<Passcode[]>()
    .exec();
}

export async function findUsablePasscode(
  societyId: string,
  codeHash: string,
): Promise<PasscodeRow | null> {
  const [passcode] = await PasscodeModel.aggregate<PasscodeRow>([
    { $match: { societyId: toObjectId(societyId), codeHash, ...usable() } },
    ...lookupFlat,
  ]);
  return passcode ?? null;
}

/** Counts one entry. The limit is part of the filter, so simultaneous entries cannot exceed it. */
export function consumeEntry(
  societyId: string,
  id: string,
  session: ClientSession,
): Promise<Passcode | null> {
  return PasscodeModel.findOneAndUpdate(
    { _id: id, societyId, ...usable() },
    { $inc: { usedEntries: 1 } },
    { returnDocument: 'after', session },
  )
    .lean<Passcode>()
    .exec();
}

export async function revokePasscode(
  societyId: string,
  flatId: string,
  id: string,
): Promise<boolean> {
  const result = await PasscodeModel.updateOne(
    { _id: id, societyId, flatId, status: 'ACTIVE' },
    { $set: { status: 'REVOKED' } },
  );
  return result.modifiedCount === 1;
}

/** Frees the codes of finished passcodes, so that they can be given out again. */
export async function expirePasscodes(): Promise<void> {
  await PasscodeModel.updateMany(
    { status: 'ACTIVE', validUntil: { $lte: new Date() } },
    { $set: { status: 'EXPIRED' } },
  );
}
