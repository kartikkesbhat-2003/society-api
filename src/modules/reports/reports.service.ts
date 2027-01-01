import { toCsvLine } from '../../utils/csv';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import type { MembershipContext } from '../memberships/memberships.types';
import { getTimeZone } from '../societies/societies.repository';
import { countVisits, findVisits } from '../visits/visits.repository';
import { VISIT_STATUSES, VISIT_TYPES, type VisitRow } from '../visits/visits.types';
import type { ReportQuery, VisitReport } from './reports.validation';

const EXPORT_BATCH = 500;
const CSV_HEADER = [
  'Added',
  'Type',
  'Visitor',
  'Phone',
  'Vehicle',
  'Tower',
  'Flat',
  'Gate',
  'Status',
  'Answered by',
  'Answered through',
  'Entry',
  'Exit',
];

export async function getVisitReport(
  { societyId }: MembershipContext,
  query: ReportQuery,
): Promise<VisitReport> {
  const rows = await countVisits({ ...query, societyId });
  const sum = (matches: (row: (typeof rows)[number]) => boolean) =>
    rows.filter(matches).reduce((total, row) => total + row.count, 0);
  return {
    total: sum(() => true),
    byType: VISIT_TYPES.map((type) => ({ type, count: sum((row) => row._id.type === type) })),
    byStatus: VISIT_STATUSES.map((status) => ({
      status,
      count: sum((row) => row._id.status === status),
    })),
  };
}

/** Yields the file in parts, so a long period does not have to fit in memory. */
export async function* exportVisits(
  { societyId, userId }: MembershipContext,
  query: ReportQuery,
  meta: RequestMeta,
): AsyncGenerator<string> {
  await recordAudit({
    action: 'visits.exported',
    actorUserId: userId,
    societyId,
    entityType: 'society',
    entityId: societyId,
    changes: query,
    meta,
  });
  const timeZone = await getTimeZone(societyId);
  // The Swedish format is the ISO order, which every spreadsheet reads as a date.
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  const time = (date: Date | undefined) => (date ? format.format(date) : '');
  const toLine = (row: VisitRow) =>
    toCsvLine([
      time(row.createdAt),
      row.type,
      row.name,
      // Without the plus sign, which spreadsheets would treat as a formula.
      row.phone?.replace('+', '') ?? '',
      row.vehicleNumber ?? '',
      row.tower?.name ?? '',
      row.flat?.number ?? '',
      row.gate?.name ?? '',
      row.status,
      row.decider?.name ?? '',
      row.decision?.via ?? '',
      time(row.entryAt),
      time(row.exitAt),
    ]);

  // The marker makes Excel read the file as UTF-8.
  yield `\uFEFF${toCsvLine(CSV_HEADER)}`;
  let cursor: string | undefined;
  do {
    const rows = await findVisits({ ...query, societyId }, { cursor, limit: EXPORT_BATCH });
    if (rows.length > 0) yield rows.map(toLine).join('');
    cursor = rows.length === EXPORT_BATCH ? rows.at(-1)?._id.toString() : undefined;
  } while (cursor);
}
