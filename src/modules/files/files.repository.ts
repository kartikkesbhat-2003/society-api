import type { ClientSession, Types } from 'mongoose';
import { FileModel } from './files.model';
import type { FilePurpose, StoredFile } from './files.types';

export async function insertFile(input: {
  societyId: string;
  ownerUserId: string;
  purpose: FilePurpose;
  storageKey: string;
  mimeType: string;
  name?: string;
  size: number;
  deleteAfter: Date;
}): Promise<string> {
  return (await FileModel.create(input))._id.toString();
}

/** Attaches a file once, and only for the person who uploaded it. */
export async function linkFile(
  input: {
    id: string;
    societyId: string;
    ownerUserId: string;
    purpose: FilePurpose;
    linkedTo: string;
    /** Without it, the file is kept until it is released. */
    deleteAfter?: Date;
  },
  session: ClientSession,
): Promise<StoredFile | null> {
  const { id, societyId, ownerUserId, purpose, linkedTo, deleteAfter } = input;
  return FileModel.findOneAndUpdate(
    { _id: id, societyId, ownerUserId, purpose, linkedTo: null },
    deleteAfter
      ? { $set: { linkedTo, deleteAfter } }
      : { $set: { linkedTo }, $unset: { deleteAfter: 1 } },
    { session },
  )
    .lean<StoredFile>()
    .exec();
}

/** Hands files that are no longer used to the cleanup job. */
export async function releaseFiles(ids: Types.ObjectId[], session: ClientSession): Promise<void> {
  if (ids.length === 0) return;
  await FileModel.updateMany(
    { _id: { $in: ids } },
    { $set: { deleteAfter: new Date() } },
    { session },
  );
}

export function findExpiredFiles(limit: number): Promise<StoredFile[]> {
  return FileModel.find({ deleteAfter: { $lte: new Date() } })
    .sort({ deleteAfter: 1 })
    .limit(limit)
    .lean<StoredFile[]>()
    .exec();
}

export async function deleteFile(id: string): Promise<void> {
  await FileModel.deleteOne({ _id: id });
}
