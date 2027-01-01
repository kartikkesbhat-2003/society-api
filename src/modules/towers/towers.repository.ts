import type { ClientSession } from 'mongoose';
import { caseInsensitive } from '../../utils/mongo';
import { TowerModel } from './towers.model';
import type { Tower } from './towers.types';

export function findTowers(societyId: string): Promise<Tower[]> {
  return TowerModel.find({ societyId })
    .collation({ ...caseInsensitive, numericOrdering: true })
    .sort({ name: 1 })
    .limit(500)
    .lean<Tower[]>()
    .exec();
}

export async function insertTower(
  societyId: string,
  name: string,
  session: ClientSession,
): Promise<Tower> {
  const [tower] = await TowerModel.create([{ societyId, name }], { session });
  if (!tower) throw new Error('Tower was not created');
  return tower.toObject<Tower>();
}

export function renameTower(
  societyId: string,
  id: string,
  name: string,
  session: ClientSession,
): Promise<Tower | null> {
  return TowerModel.findOneAndUpdate(
    { _id: id, societyId },
    { $set: { name } },
    { returnDocument: 'after', session },
  )
    .lean<Tower>()
    .exec();
}

export async function deleteTower(
  societyId: string,
  id: string,
  session: ClientSession,
): Promise<boolean> {
  return (await TowerModel.deleteOne({ _id: id, societyId }, { session })).deletedCount === 1;
}

/**
 * Checks that the tower exists and writes to it, so adding a flat and deleting its tower at the same
 * moment conflict instead of leaving a flat without a tower.
 */
export async function lockTower(
  societyId: string,
  id: string,
  session: ClientSession,
): Promise<boolean> {
  const result = await TowerModel.updateOne(
    { _id: id, societyId },
    { $currentDate: { updatedAt: true } },
    { session },
  );
  return result.matchedCount === 1;
}
