import { conflict, notFound } from '../../utils/AppError';
import { todayIn } from '../../utils/dates';
import { toFlatRef, transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { toCursorPage, type CursorPage } from '../../utils/validation';
import { emit, rooms } from '../../sockets/events';
import { recordAudit } from '../audit/audit.service';
import { findFlatIdsByNumber } from '../flats/flats.repository';
import { findRecipients } from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import { notify } from '../notifications/notifications.service';
import { findPaymentAccount } from '../paymentAccounts/paymentAccounts.repository';
import { cancelOpenPayments, listBillPayments } from '../payments/payments.service';
import { MIN_ONLINE_PAISE } from '../payments/payments.types';
import { getTimeZone } from '../societies/societies.repository';
import * as billsRepository from './bills.repository';
import { PAYABLE_STATUSES, type BillRow } from './bills.types';
import type { BillDetailView, BillQuery, BillView } from './bills.validation';

export function toBillView(row: BillRow, today: string): BillView {
  const { status, dueDate } = row;
  return {
    id: row._id.toString(),
    number: row.number,
    period: row.period,
    flat: toFlatRef(row),
    totalPaise: row.totalPaise,
    paidPaise: row.paidPaise,
    balancePaise: row.balancePaise,
    dueDate,
    status,
    isOverdue: PAYABLE_STATUSES.includes(status) && dueDate < today,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listBills(
  ctx: MembershipContext,
  { cursor, limit, search, overdue, flatId, ...filter }: BillQuery,
): Promise<CursorPage<BillView>> {
  const { societyId } = ctx;
  const [timeZone, flatIds] = await Promise.all([
    getTimeZone(societyId),
    search ? findFlatIdsByNumber(societyId, search) : [],
  ]);
  const today = todayIn(timeZone);
  const rows = await billsRepository.findBills(
    {
      ...filter,
      societyId,
      // A resident's own flat always replaces the requested one.
      flatId: ctx.flatId ?? flatId,
      ...(overdue && { overdueOn: today }),
      ...(search && { search: { text: search, flatIds } }),
    },
    { cursor, limit: limit + 1 },
  );
  return toCursorPage(rows, limit, (row) => toBillView(row, today));
}

export async function getBill(ctx: MembershipContext, id: string): Promise<BillDetailView> {
  const { societyId, flatId } = ctx;
  const [row] = await billsRepository.findBills({ societyId, flatId, id }, { limit: 1 });
  if (!row) throw notFound('Bill not found.');
  const [timeZone, payments, account] = await Promise.all([
    getTimeZone(societyId),
    listBillPayments(ctx, id),
    findPaymentAccount(societyId),
  ]);
  return {
    ...toBillView(row, todayIn(timeZone)),
    lineItems: row.lineItems.map(({ name, amountPaise }) => ({ name, amountPaise })),
    voidReason: row.voidReason ?? null,
    payments,
    canPayOnline:
      account?.isActive === true &&
      PAYABLE_STATUSES.includes(row.status) &&
      row.balancePaise >= MIN_ONLINE_PAISE,
  };
}

export async function voidBill(
  ctx: MembershipContext,
  id: string,
  reason: string,
  meta: RequestMeta,
): Promise<BillDetailView> {
  const { societyId, userId } = ctx;
  const bill = await transact(async (session) => {
    const voided = await billsRepository.voidBill(societyId, id, reason, session);
    if (voided) {
      await recordAudit(
        {
          action: 'bill.voided',
          actorUserId: userId,
          societyId,
          entityType: 'bill',
          entityId: id,
          changes: { number: voided.number, reason },
          meta,
        },
        session,
      );
    }
    return voided;
  });
  if (!bill) {
    await getBill(ctx, id);
    throw conflict('BILL_NOT_VOIDABLE', 'Only a bill without payments can be cancelled.');
  }
  await cancelOpenPayments([bill._id]);
  const flatId = bill.flatId.toString();
  emit([rooms.flat(flatId), rooms.admins(societyId)], 'billing.changed');
  await notify({
    societyId,
    recipients: await findRecipients(societyId, { role: 'RESIDENT', flatId }),
    type: 'BILL_VOIDED',
    title: `Bill ${bill.number} was cancelled`,
    body: reason,
    entityId: id,
  });
  return getBill(ctx, id);
}
