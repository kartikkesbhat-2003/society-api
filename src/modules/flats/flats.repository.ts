import type { ClientSession, Types } from 'mongoose';
import {
  caseInsensitive,
  containsText,
  lookupFlat,
  toObjectId,
  type FlatJoin,
} from '../../utils/mongo';
import type { Page } from '../../utils/response';
import { FlatModel } from './flats.model';
import type { Flat } from './flats.types';
import type { FlatBody, FlatQuery, UpdateFlatBody } from './flats.validation';

const naturalOrder = { ...caseInsensitive, numericOrdering: true };
const byId = (rows: { _id: Types.ObjectId; count: number }[]) =>
  new Map(rows.map((row) => [row._id.toString(), row.count]));

export async function findFlats(societyId: string, query: FlatQuery): Promise<Page<Flat>> {
  const { page, limit, search, towerId } = query;
  const filter = {
    societyId,
    ...(towerId && { towerId }),
    ...(search && { number: containsText(search) }),
  };
  const [items, total] = await Promise.all([
    FlatModel.find(filter)
      .collation(naturalOrder)
      .sort({ towerId: 1, number: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean<Flat[]>()
      .exec(),
    FlatModel.countDocuments(filter),
  ]);
  return { items, total };
}

export function findFlatsOfTower(societyId: string, towerId: string): Promise<Flat[]> {
  return FlatModel.find({ societyId, towerId })
    .collation(naturalOrder)
    .sort({ number: 1 })
    .lean<Flat[]>()
    .exec();
}

export function findAllFlats(societyId: string): Promise<Flat[]> {
  return FlatModel.find({ societyId }).lean<Flat[]>().exec();
}

export async function findFlatIdsByNumber(
  societyId: string,
  search: string,
): Promise<Types.ObjectId[]> {
  const flats = await FlatModel.find({ societyId, number: containsText(search) }, { _id: 1 })
    .limit(500)
    .lean<Pick<Flat, '_id'>[]>()
    .exec();
  return flats.map((flat) => flat._id);
}

export async function findFlatIdsOfTowers(
  societyId: string,
  towerIds: Types.ObjectId[],
): Promise<Types.ObjectId[]> {
  const flats = await FlatModel.find({ societyId, towerId: { $in: towerIds } }, { _id: 1 })
    .lean<Pick<Flat, '_id'>[]>()
    .exec();
  return flats.map((flat) => flat._id);
}

export async function findTowerIdOfFlat(societyId: string, id: string): Promise<string | null> {
  const flat = await FlatModel.findOne({ _id: id, societyId }, { towerId: 1 })
    .lean<Pick<Flat, 'towerId'>>()
    .exec();
  return flat?.towerId.toString() ?? null;
}

/** Such as "A 101". */
export async function findFlatLabel(societyId: string, id: Types.ObjectId): Promise<string> {
  const [row] = await FlatModel.aggregate<FlatJoin>([
    { $match: { _id: id, societyId: toObjectId(societyId) } },
    { $set: { flatId: '$_id' } },
    ...lookupFlat,
  ]);
  return `${row?.tower?.name ?? ''} ${row?.flat?.number ?? ''}`.trim();
}

export async function countFlatsByTower(societyId: string): Promise<Map<string, number>> {
  return byId(
    await FlatModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { societyId: toObjectId(societyId) } },
      { $group: { _id: '$towerId', count: { $sum: 1 } } },
    ]),
  );
}

export async function countFlatsBySociety(ids: Types.ObjectId[]): Promise<Map<string, number>> {
  return byId(
    await FlatModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { societyId: { $in: ids } } },
      { $group: { _id: '$societyId', count: { $sum: 1 } } },
    ]),
  );
}

export function countFlatsInTower(
  societyId: string,
  towerId: string,
  session: ClientSession,
): Promise<number> {
  return FlatModel.countDocuments({ societyId, towerId }).session(session).exec();
}

export async function insertFlats(
  societyId: string,
  towerId: string,
  flats: Omit<FlatBody, 'towerId'>[],
  session: ClientSession,
): Promise<string[]> {
  const created = await FlatModel.insertMany(
    flats.map(({ number, floor, areaSqft }) => ({
      societyId,
      towerId,
      number,
      floor,
      ...(areaSqft !== undefined && { areaSqft }),
    })),
    { session },
  );
  return created.map((flat) => flat._id.toString());
}

export function updateFlat(
  societyId: string,
  id: string,
  { number, floor, areaSqft }: UpdateFlatBody,
  session: ClientSession,
): Promise<Flat | null> {
  return FlatModel.findOneAndUpdate(
    { _id: id, societyId },
    {
      $set: {
        ...(number !== undefined && { number }),
        ...(floor !== undefined && { floor }),
        ...(areaSqft && { areaSqft }),
      },
      ...(areaSqft === null && { $unset: { areaSqft: 1 } }),
    },
    { returnDocument: 'after', session },
  )
    .lean<Flat>()
    .exec();
}

export async function deleteFlat(
  societyId: string,
  id: string,
  session: ClientSession,
): Promise<boolean> {
  return (await FlatModel.deleteOne({ _id: id, societyId }, { session })).deletedCount === 1;
}

/** Same purpose as lockTower: joining a flat and deleting it must conflict. */
export async function lockFlat(
  societyId: string,
  id: string,
  session: ClientSession,
): Promise<boolean> {
  const result = await FlatModel.updateOne(
    { _id: id, societyId },
    { $currentDate: { updatedAt: true } },
    { session },
  );
  return result.matchedCount === 1;
}
