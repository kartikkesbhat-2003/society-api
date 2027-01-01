import { ImportJobModel } from './imports.model';
import type { ImportError, ImportJob, ImportRow } from './imports.types';

const UNFINISHED = ['PENDING', 'PROCESSING'] as const;

export async function insertImport(input: {
  societyId: string;
  createdBy: string;
  totalRows: number;
  rows: ImportRow[];
  rowErrors: ImportError[];
}): Promise<ImportJob> {
  return (await ImportJobModel.create(input)).toObject<ImportJob>();
}

export function findImport(societyId: string, id: string): Promise<ImportJob | null> {
  return ImportJobModel.findOne({ _id: id, societyId }, { rows: 0 }).lean<ImportJob>().exec();
}

export async function hasUnfinishedImport(societyId: string): Promise<boolean> {
  return (await ImportJobModel.exists({ societyId, status: { $in: UNFINISHED } })) !== null;
}

/** Includes imports interrupted by a restart, which continue with their remaining rows. */
export function startNextImport(): Promise<ImportJob | null> {
  return ImportJobModel.findOneAndUpdate(
    { status: { $in: UNFINISHED } },
    { $set: { status: 'PROCESSING' } },
    { sort: { createdAt: 1 }, returnDocument: 'after' },
  )
    .lean<ImportJob>()
    .exec();
}

export async function saveBatchResult(
  id: string,
  lines: number[],
  errors: ImportError[],
): Promise<void> {
  await ImportJobModel.updateOne(
    { _id: id },
    {
      $pull: { rows: { line: { $in: lines } } },
      $push: { rowErrors: { $each: errors } },
      $inc: { successRows: lines.length - errors.length },
    },
  );
}

export async function completeImport(id: string): Promise<void> {
  await ImportJobModel.updateOne({ _id: id }, { $set: { status: 'COMPLETED', rows: [] } });
}
