import mongoose, { Types, type ClientSession, type PipelineStage } from 'mongoose';
import type { AppError } from './AppError';

export const toObjectId = (id: string) => new Types.ObjectId(id);

export function isDuplicateKey(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 11000;
}

/** Two upserts can race to insert the same key. The loser finds the record on its second try. */
export async function retryOnDuplicateKey<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isDuplicateKey(error)) return operation();
    throw error;
  }
}

/** Runs the work in a transaction and turns a unique-index violation into the given error. */
export async function transact<T>(
  work: (session: ClientSession) => Promise<T>,
  onDuplicate?: AppError,
): Promise<T> {
  try {
    return await mongoose.connection.transaction(work);
  } catch (error) {
    if (onDuplicate && isDuplicateKey(error)) throw onDuplicate;
    throw error;
  }
}

/** For case-insensitive unique names: "Tower A" and "tower a" are the same. */
export const caseInsensitive = { locale: 'en', strength: 2 } as const;

/** Builds a "contains" filter from user input, treating every character literally. */
export function containsText(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

/** Joins a single related document. The field is absent when nothing matches. */
export const lookupOne = (from: string, localField: string, as: string): PipelineStage[] => [
  { $lookup: { from, localField, foreignField: '_id', as } },
  { $unwind: { path: `$${as}`, preserveNullAndEmptyArrays: true } },
];

export const lookupFlat = [
  ...lookupOne('flats', 'flatId', 'flat'),
  ...lookupOne('towers', 'flat.towerId', 'tower'),
];

/** Fields added by lookupFlat. */
export interface FlatJoin {
  flat?: { _id: Types.ObjectId; number: string };
  tower?: { name: string };
}

export const toFlatRef = ({ flat, tower }: FlatJoin) =>
  flat ? { id: flat._id.toString(), number: flat.number, towerName: tower?.name ?? '' } : null;
