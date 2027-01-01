import { toCsvLine } from '../../utils/csv';
import { todayIn } from '../../utils/dates';
import { toRupees } from '../../utils/money';
import type { RequestMeta } from '../../utils/requestMeta';
import type { Page } from '../../utils/response';
import { recordAudit } from '../audit/audit.service';
import { findDefaulters, sumUnpaid, type DefaulterRow } from '../bills/bills.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import { findPayments, sumCollections } from '../payments/payments.repository';
import { PAYMENT_MODES, type PaymentRow } from '../payments/payments.types';
import { getTimeZone } from '../societies/societies.repository';
import type { CollectionQuery, CollectionReport, DefaulterView } from './reports.validation';

const EXPORT_BATCH = 500;
/** Makes Excel read the file as UTF-8. */
const BOM = '\uFEFF';

export async function getCollections(
  { societyId }: MembershipContext,
  { from, to }: CollectionQuery,
): Promise<CollectionReport> {
  const today = todayIn(await getTimeZone(societyId));
  const [totals, unpaid] = await Promise.all([
    sumCollections(societyId, from, to),
    sumUnpaid(societyId, today),
  ]);
  return {
    collectedPaise: totals.reduce((sum, { totalPaise }) => sum + totalPaise, 0),
    paymentCount: totals.reduce((sum, { count }) => sum + count, 0),
    byMode: PAYMENT_MODES.map((mode) => {
      const total = totals.find(({ _id }) => _id === mode);
      return { mode, count: total?.count ?? 0, totalPaise: total?.totalPaise ?? 0 };
    }),
    ...unpaid,
  };
}

const auditExport = (
  { societyId, userId }: MembershipContext,
  action: 'payments.exported' | 'defaulters.exported',
  meta: RequestMeta,
  changes?: CollectionQuery,
) =>
  recordAudit({
    action,
    actorUserId: userId,
    societyId,
    entityType: 'society',
    entityId: societyId,
    meta,
    ...(changes && { changes }),
  });

const toPaymentLine = (row: PaymentRow) =>
  toCsvLine([
    row.receivedOn ?? '',
    row.tower?.name ?? '',
    row.flat?.number ?? '',
    row.bill?.number ?? '',
    row.mode,
    row.reference ?? '',
    toRupees(row.amountPaise),
  ]);

/** Yields the file in parts, so a long period does not have to fit in memory. */
export async function* exportCollections(
  ctx: MembershipContext,
  query: CollectionQuery,
  meta: RequestMeta,
): AsyncGenerator<string> {
  const { societyId } = ctx;
  await auditExport(ctx, 'payments.exported', meta, query);
  const header = ['Received on', 'Tower', 'Flat', 'Bill', 'Paid through', 'Reference', 'Amount'];
  yield `${BOM}${toCsvLine(header)}`;
  let cursor: string | undefined;
  do {
    const rows = await findPayments(
      { ...query, societyId, status: 'CAPTURED' },
      { cursor, limit: EXPORT_BATCH },
    );
    if (rows.length > 0) yield rows.map(toPaymentLine).join('');
    cursor = rows.length === EXPORT_BATCH ? rows.at(-1)?._id.toString() : undefined;
  } while (cursor);
}

const toDefaulter = (row: DefaulterRow): DefaulterView => ({
  id: row._id.toString(),
  number: row.flat?.number ?? '',
  towerName: row.tower?.name ?? '',
  overduePaise: row.overduePaise,
  billCount: row.billCount,
  oldestDueDate: row.oldestDueDate,
});

export async function listDefaulters(
  { societyId }: MembershipContext,
  { page, limit }: { page: number; limit: number },
): Promise<Page<DefaulterView>> {
  const today = todayIn(await getTimeZone(societyId));
  const { items, total } = await findDefaulters(societyId, today, { page, limit });
  return { items: items.map(toDefaulter), total };
}

export async function* exportDefaulters(
  ctx: MembershipContext,
  meta: RequestMeta,
): AsyncGenerator<string> {
  await auditExport(ctx, 'defaulters.exported', meta);
  yield `${BOM}${toCsvLine(['Tower', 'Flat', 'Overdue', 'Unpaid bills', 'Oldest due date'])}`;
  let items: DefaulterView[];
  let page = 1;
  do {
    ({ items } = await listDefaulters(ctx, { page, limit: EXPORT_BATCH }));
    page += 1;
    yield items
      .map(({ towerName, number, overduePaise, billCount, oldestDueDate }) =>
        toCsvLine([towerName, number, toRupees(overduePaise), String(billCount), oldestDueDate]),
      )
      .join('');
  } while (items.length === EXPORT_BATCH);
}
