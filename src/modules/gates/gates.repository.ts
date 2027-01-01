import type { ClientSession } from 'mongoose';
import { GateModel } from './gates.model';
import type { Gate } from './gates.types';
import type { UpdateGateBody } from './gates.validation';

export function findGates(societyId: string, onlyActive: boolean): Promise<Gate[]> {
  return GateModel.find({ societyId, ...(onlyActive && { isActive: true }) })
    .sort({ _id: 1 })
    .limit(200)
    .lean<Gate[]>()
    .exec();
}

export function findActiveGate(societyId: string, id: string): Promise<Gate | null> {
  return GateModel.findOne({ _id: id, societyId, isActive: true }).lean<Gate>().exec();
}

export async function insertGate(
  societyId: string,
  name: string,
  session: ClientSession,
): Promise<Gate> {
  const [gate] = await GateModel.create([{ societyId, name }], { session });
  if (!gate) throw new Error('Gate was not created');
  return gate.toObject<Gate>();
}

export function updateGate(
  societyId: string,
  id: string,
  { name, isActive }: UpdateGateBody,
  session: ClientSession,
): Promise<Gate | null> {
  return GateModel.findOneAndUpdate(
    { _id: id, societyId },
    { $set: { ...(name && { name }), ...(isActive !== undefined && { isActive }) } },
    { returnDocument: 'after', session },
  )
    .lean<Gate>()
    .exec();
}

export async function deleteGate(
  societyId: string,
  id: string,
  session: ClientSession,
): Promise<boolean> {
  return (await GateModel.deleteOne({ _id: id, societyId }, { session })).deletedCount === 1;
}
