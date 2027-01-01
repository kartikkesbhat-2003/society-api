import { parse } from 'csv-parse/sync';
import { logger } from '../../config/logger';
import { AppError, conflict, notFound } from '../../utils/AppError';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import * as flatsRepository from '../flats/flats.repository';
import { addMember } from '../memberships/memberships.service';
import type { MembershipContext } from '../memberships/memberships.types';
import * as towersRepository from '../towers/towers.repository';
import * as importsRepository from './imports.repository';
import type { ImportError, ImportJob, ImportRow } from './imports.types';
import {
  IMPORT_COLUMNS,
  importRowSchema,
  MAX_IMPORT_ROWS,
  type ImportJobView,
} from './imports.validation';

const BATCH_SIZE = 10;
const invalidFile = (message: string) => new AppError(400, 'INVALID_CSV', message);

function parseCsv(csv: string): { line: number; record: Record<string, string> }[] {
  let columns: string[] = [];
  let rows: { info: { lines: number }; record: Record<string, string> }[];
  try {
    rows = parse(csv, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      info: true,
      columns: (header: string[]) => {
        columns = header.map((name) => name.toLowerCase());
        return columns;
      },
    }) as unknown as typeof rows;
  } catch {
    throw invalidFile('The file could not be read. Save it as CSV and check for uneven rows.');
  }
  const missing = IMPORT_COLUMNS.filter((name) => !columns.includes(name));
  if (missing.length > 0) throw invalidFile(`Missing columns: ${missing.join(', ')}.`);
  if (rows.length === 0) throw invalidFile('The file has no residents.');
  if (rows.length > MAX_IMPORT_ROWS) {
    throw invalidFile(`Import at most ${MAX_IMPORT_ROWS} residents at a time.`);
  }
  return rows.map(({ info, record }) => ({ line: info.lines, record }));
}

function validateRows(csv: string): { rows: ImportRow[]; rowErrors: ImportError[]; total: number } {
  const rows: ImportRow[] = [];
  const rowErrors: ImportError[] = [];
  const parsed = parseCsv(csv);
  for (const { line, record } of parsed) {
    const result = importRowSchema.safeParse(record);
    if (result.success) {
      const { type, ...row } = result.data;
      rows.push({ line, ...row, residentType: type });
    } else {
      rowErrors.push({ line, message: result.error.issues.map((i) => i.message).join('. ') });
    }
  }
  return { rows, rowErrors, total: parsed.length };
}

function toView(job: ImportJob): ImportJobView {
  return {
    id: job._id.toString(),
    status: job.status,
    totalRows: job.totalRows,
    successRows: job.successRows,
    errors: job.rowErrors
      .map(({ line, message }) => ({ line, message }))
      .sort((a, b) => a.line - b.line),
  };
}

export async function startImport(
  ctx: MembershipContext,
  csv: string,
  meta: RequestMeta,
): Promise<ImportJobView> {
  const { rows, rowErrors, total } = validateRows(csv);
  if (await importsRepository.hasUnfinishedImport(ctx.societyId)) {
    throw conflict('IMPORT_RUNNING', 'Wait for the current import to finish.');
  }
  const job = await importsRepository.insertImport({
    societyId: ctx.societyId,
    createdBy: ctx.userId,
    totalRows: total,
    rows,
    rowErrors,
  });
  await recordAudit({
    action: 'residents.import_started',
    actorUserId: ctx.userId,
    societyId: ctx.societyId,
    entityType: 'import',
    entityId: job._id.toString(),
    changes: { totalRows: total },
    meta,
  });
  return toView(job);
}

export async function getImport(ctx: MembershipContext, id: string): Promise<ImportJobView> {
  const job = await importsRepository.findImport(ctx.societyId, id);
  if (!job) throw notFound('Import not found.');
  return toView(job);
}

const flatKey = (tower: string, flat: string) => `${tower}\n${flat}`.toLowerCase();

async function loadFlatIds(societyId: string): Promise<Map<string, string>> {
  const [towers, flats] = await Promise.all([
    towersRepository.findTowers(societyId),
    flatsRepository.findAllFlats(societyId),
  ]);
  const towerNames = new Map(towers.map((tower) => [tower._id.toString(), tower.name]));
  return new Map(
    flats.map((flat) => [
      flatKey(towerNames.get(flat.towerId.toString()) ?? '', flat.number),
      flat._id.toString(),
    ]),
  );
}

async function importRow(
  job: ImportJob,
  row: ImportRow,
  flatIds: Map<string, string>,
): Promise<ImportError | null> {
  const flatId = flatIds.get(flatKey(row.tower, row.flat));
  if (!flatId) return { line: row.line, message: `No flat ${row.flat} in tower ${row.tower}` };
  try {
    await addMember({
      actorUserId: job.createdBy.toString(),
      societyId: job.societyId.toString(),
      role: 'RESIDENT',
      name: row.name,
      phone: row.phone,
      flatId,
      residentType: row.residentType,
    });
    return null;
  } catch (error) {
    if (error instanceof AppError) return { line: row.line, message: error.message };
    logger.error({ err: error, importId: job._id.toString() }, 'Import row failed');
    return { line: row.line, message: 'Could not be saved. Import this row again.' };
  }
}

/** Handles one import per call. Progress is saved after each batch, so a restart can continue. */
export async function processNextImport(): Promise<boolean> {
  const job = await importsRepository.startNextImport();
  if (!job) return false;
  const id = job._id.toString();
  const flatIds = await loadFlatIds(job.societyId.toString());
  for (let start = 0; start < job.rows.length; start += BATCH_SIZE) {
    const batch = job.rows.slice(start, start + BATCH_SIZE);
    const results = await Promise.all(batch.map((row) => importRow(job, row, flatIds)));
    await importsRepository.saveBatchResult(
      id,
      batch.map((row) => row.line),
      results.filter((error) => error !== null),
    );
  }
  await importsRepository.completeImport(id);
  return true;
}
