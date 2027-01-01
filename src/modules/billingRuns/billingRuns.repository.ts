import type { ClientSession } from 'mongoose';
import type { CursorQuery } from '../../utils/validation';
import { BillingRunModel } from './billingRuns.model';
import type { BillingRun } from './billingRuns.types';

export async function isPeriodIssued(societyId: string, period: string): Promise<boolean> {
  return (await BillingRunModel.exists({ societyId, period, status: 'ISSUED' })) !== null;
}

export async function insertRun(
  input: { societyId: string; period: string; dueDate: string; createdBy: string },
  session: ClientSession,
): Promise<BillingRun> {
  const [run] = await BillingRunModel.create([{ ...input, status: 'ISSUED' }], { session });
  if (!run) throw new Error('Billing run was not created');
  return run.toObject<BillingRun>();
}

export function findRuns(societyId: string, { cursor, limit }: CursorQuery): Promise<BillingRun[]> {
  return BillingRunModel.find({ societyId, ...(cursor && { _id: { $lt: cursor } }) })
    .sort({ _id: -1 })
    .limit(limit)
    .lean<BillingRun[]>()
    .exec();
}

export function findRun(societyId: string, id: string): Promise<BillingRun | null> {
  return BillingRunModel.findOne({ _id: id, societyId }).lean<BillingRun>().exec();
}

export function voidRun(
  societyId: string,
  id: string,
  session: ClientSession,
): Promise<BillingRun | null> {
  return BillingRunModel.findOneAndUpdate(
    { _id: id, societyId, status: 'ISSUED' },
    { $set: { status: 'VOID' } },
    { returnDocument: 'after', session },
  )
    .lean<BillingRun>()
    .exec();
}
