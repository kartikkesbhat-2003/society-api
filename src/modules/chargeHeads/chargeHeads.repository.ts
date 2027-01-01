import type { ClientSession } from 'mongoose';
import { caseInsensitive } from '../../utils/mongo';
import { ChargeHeadModel } from './chargeHeads.model';
import type { ChargeHead } from './chargeHeads.types';
import type { CreateChargeHeadBody, UpdateChargeHeadBody } from './chargeHeads.validation';

export function findChargeHeads(societyId: string): Promise<ChargeHead[]> {
  return ChargeHeadModel.find({ societyId })
    .collation(caseInsensitive)
    .sort({ name: 1 })
    .lean<ChargeHead[]>()
    .exec();
}

export async function insertChargeHead(
  societyId: string,
  body: CreateChargeHeadBody,
  session: ClientSession,
): Promise<ChargeHead> {
  const [created] = await ChargeHeadModel.create([{ ...body, societyId }], { session });
  if (!created) throw new Error('Charge was not created');
  return created.toObject<ChargeHead>();
}

export function updateChargeHead(
  societyId: string,
  id: string,
  { name, amountPaise, isActive }: UpdateChargeHeadBody,
  session: ClientSession,
): Promise<ChargeHead | null> {
  return ChargeHeadModel.findOneAndUpdate(
    { _id: id, societyId },
    {
      $set: {
        ...(name !== undefined && { name }),
        ...(amountPaise !== undefined && { amountPaise }),
        ...(isActive !== undefined && { isActive }),
      },
    },
    { returnDocument: 'after', session },
  )
    .lean<ChargeHead>()
    .exec();
}
