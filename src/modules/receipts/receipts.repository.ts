import type { ClientSession, Types } from 'mongoose';
import { ReceiptModel } from './receipts.model';
import type { Receipt } from './receipts.types';

export async function insertReceipt(receipt: Receipt, session: ClientSession): Promise<void> {
  await ReceiptModel.create([receipt], { session });
}

export async function markCancelled(id: Types.ObjectId, session: ClientSession): Promise<void> {
  await ReceiptModel.updateOne({ _id: id }, { $set: { cancelledAt: new Date() } }, { session });
}

export function findReceipt(
  id: string,
  scope: { societyId?: string; flatId?: string | undefined } = {},
): Promise<Receipt | null> {
  const { societyId, flatId } = scope;
  return ReceiptModel.findOne({
    _id: id,
    ...(societyId && { societyId }),
    ...(flatId && { flatId }),
  })
    .lean<Receipt>()
    .exec();
}
