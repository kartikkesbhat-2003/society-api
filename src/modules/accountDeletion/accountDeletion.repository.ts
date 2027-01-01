import type { ClientSession } from 'mongoose';
import { DeletionRequestModel } from './accountDeletion.model';
import type { DeletionRequest } from './accountDeletion.types';

export function findPendingRequest(userId: string): Promise<DeletionRequest | null> {
  return DeletionRequestModel.findOne({ userId, status: 'PENDING' }).lean<DeletionRequest>().exec();
}

export async function insertRequest(
  input: { userId: string; scheduledFor: Date; reason: string | undefined },
  session: ClientSession,
): Promise<DeletionRequest> {
  const { userId, scheduledFor, reason } = input;
  const [created] = await DeletionRequestModel.create(
    [{ userId, scheduledFor, ...(reason && { reason }) }],
    { session },
  );
  if (!created) throw new Error('Deletion request was not created');
  return created.toObject<DeletionRequest>();
}

export async function cancelPendingRequest(
  userId: string,
  session: ClientSession,
): Promise<boolean> {
  const result = await DeletionRequestModel.updateOne(
    { userId, status: 'PENDING' },
    { $set: { status: 'CANCELLED' } },
    { session },
  );
  return result.modifiedCount === 1;
}

/** Claims one due request. The free-text reason is dropped with the personal data. */
export function completeNextDueRequest(session: ClientSession): Promise<DeletionRequest | null> {
  return DeletionRequestModel.findOneAndUpdate(
    { status: 'PENDING', scheduledFor: { $lte: new Date() } },
    { $set: { status: 'COMPLETED' }, $unset: { reason: 1 } },
    { sort: { scheduledFor: 1 }, returnDocument: 'after', session },
  )
    .lean<DeletionRequest>()
    .exec();
}
