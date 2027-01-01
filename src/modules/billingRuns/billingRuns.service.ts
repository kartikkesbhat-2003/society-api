import type { Types } from 'mongoose';
import { emit, rooms } from '../../sockets/events';
import { AppError, conflict, notFound } from '../../utils/AppError';
import { takeNumbers } from '../../utils/counters';
import { toFinancialYear, todayIn } from '../../utils/dates';
import { formatPaise } from '../../utils/money';
import { toObjectId, transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { toCursorPage, type CursorPage, type CursorQuery } from '../../utils/validation';
import { recordAudit } from '../audit/audit.service';
import * as billsRepository from '../bills/bills.repository';
import type { LineItem } from '../bills/bills.types';
import { findChargeHeads } from '../chargeHeads/chargeHeads.repository';
import type { ChargeHead } from '../chargeHeads/chargeHeads.types';
import { findAllFlats } from '../flats/flats.repository';
import type { Flat } from '../flats/flats.types';
import { findRecipients, type Recipient } from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import { notifyBatch } from '../notifications/notifications.service';
import type { NotificationType } from '../notifications/notifications.types';
import { cancelOpenPayments } from '../payments/payments.service';
import { getTimeZone } from '../societies/societies.repository';
import { findTowers } from '../towers/towers.repository';
import * as runsRepository from './billingRuns.repository';
import type { BillingRun } from './billingRuns.types';
import type {
  BillingRunView,
  CreateRunBody,
  PreviewRunBody,
  RunPreview,
} from './billingRuns.validation';

interface PlannedBill {
  flat: Flat;
  towerName: string;
  lineItems: LineItem[];
  totalPaise: number;
}

const sum = (items: LineItem[]) => items.reduce((total, item) => total + item.amountPaise, 0);
const alreadyIssued = () =>
  conflict('PERIOD_ISSUED', 'The bills for this month have already been issued.');

function toLineItem({ name, method, amountPaise }: ChargeHead, areaSqft: number): LineItem {
  // An area can have decimals, so only the result is rounded to a whole paisa.
  return {
    name,
    amountPaise: method === 'FIXED' ? amountPaise : Math.round(amountPaise * areaSqft),
  };
}

async function findCharges(societyId: string, ids: string[]): Promise<ChargeHead[]> {
  const charges = (await findChargeHeads(societyId)).filter(
    ({ _id, isActive }) => isActive && ids.includes(_id.toString()),
  );
  if (charges.length < ids.length) throw notFound('A charge is no longer available.');
  return charges;
}

/** Works out every bill without saving anything. Bills are in order of tower and flat. */
async function planBills(societyId: string, chargeHeadIds: string[]) {
  const [charges, flats, towers] = await Promise.all([
    findCharges(societyId, chargeHeadIds),
    findAllFlats(societyId),
    findTowers(societyId),
  ]);
  const usesArea = charges.some(({ method }) => method === 'PER_SQFT');
  const byNumber = new Intl.Collator('en', { numeric: true });
  const bills = towers.flatMap((tower) =>
    flats
      .filter(({ towerId }) => towerId.equals(tower._id))
      .sort((a, b) => byNumber.compare(a.number, b.number))
      .map((flat): PlannedBill => {
        const lineItems = charges.map((charge) => toLineItem(charge, flat.areaSqft ?? 0));
        return { flat, towerName: tower.name, lineItems, totalPaise: sum(lineItems) };
      }),
  );
  const totalPaise = bills.reduce((total, bill) => total + bill.totalPaise, 0);
  if (!Number.isSafeInteger(totalPaise)) {
    throw conflict('AMOUNT_TOO_LARGE', 'The total is too large. Check the charges and flat areas.');
  }
  return {
    charges,
    bills,
    totalPaise,
    flatsWithoutArea: usesArea ? bills.filter(({ flat }) => !flat.areaSqft) : [],
  };
}

export async function previewRun(
  { societyId }: MembershipContext,
  { period, chargeHeadIds }: PreviewRunBody,
): Promise<RunPreview> {
  const [plan, isAlreadyIssued] = await Promise.all([
    planBills(societyId, chargeHeadIds),
    runsRepository.isPeriodIssued(societyId, period),
  ]);
  return {
    billCount: plan.bills.length,
    totalPaise: plan.totalPaise,
    charges: plan.charges.map(({ name }, index) => ({
      name,
      totalPaise: sum(plan.bills.flatMap(({ lineItems }) => lineItems[index] ?? [])),
    })),
    flatsWithoutArea: plan.flatsWithoutArea.map(({ flat, towerName }) => ({
      id: flat._id.toString(),
      number: flat.number,
      towerName,
    })),
    isAlreadyIssued,
  };
}

async function toViews(societyId: string, runs: BillingRun[]): Promise<BillingRunView[]> {
  const totals = await billsRepository.sumByRun(
    societyId,
    runs.map(({ _id }) => _id),
  );
  return runs.map((run) => {
    const total = totals.get(run._id.toString());
    return {
      id: run._id.toString(),
      period: run.period,
      dueDate: run.dueDate,
      status: run.status,
      billCount: total?.billCount ?? 0,
      totalPaise: total?.totalPaise ?? 0,
      paidPaise: total?.paidPaise ?? 0,
      createdAt: run.createdAt.toISOString(),
    };
  });
}

async function toView(societyId: string, run: BillingRun): Promise<BillingRunView> {
  const [view] = await toViews(societyId, [run]);
  if (!view) throw notFound();
  return view;
}

export async function listRuns(
  { societyId }: MembershipContext,
  { cursor, limit }: CursorQuery,
): Promise<CursorPage<BillingRunView>> {
  const rows = await runsRepository.findRuns(societyId, { cursor, limit: limit + 1 });
  const { items, nextCursor } = toCursorPage(rows, limit, (row) => row);
  return { items: await toViews(societyId, items), nextCursor };
}

/** Tells every resident about the bill of their own flat. */
async function announce(
  societyId: string,
  bills: { _id: Types.ObjectId; flatId: Types.ObjectId; totalPaise: number }[],
  type: NotificationType,
  describe: (totalPaise: number) => { title: string; body: string },
): Promise<void> {
  const flatIds = bills.map(({ flatId }) => flatId);
  emit(
    [rooms.admins(societyId), ...flatIds.map((id) => rooms.flat(id.toString()))],
    'billing.changed',
  );
  const residents = new Map<string, Recipient[]>();
  for (const person of await findRecipients(societyId, { role: 'RESIDENT', flatIds })) {
    const { flatId = '' } = person;
    residents.set(flatId, [...(residents.get(flatId) ?? []), person]);
  }
  await notifyBatch(
    bills.map(({ _id, flatId, totalPaise }) => ({
      ...describe(totalPaise),
      societyId,
      type,
      recipients: residents.get(flatId.toString()) ?? [],
      entityId: _id.toString(),
    })),
  );
}

export async function createRun(
  { societyId, userId, membershipId }: MembershipContext,
  { period, dueDate, chargeHeadIds, expectedTotalPaise }: CreateRunBody,
  meta: RequestMeta,
): Promise<BillingRunView> {
  const today = todayIn(await getTimeZone(societyId));
  if (dueDate < today) throw new AppError(400, 'DUE_DATE_PASSED', 'Choose today or a later day.');
  const plan = await planBills(societyId, chargeHeadIds);
  if (plan.bills.length === 0) throw conflict('NO_FLATS', 'Add flats before issuing bills.');
  if (plan.flatsWithoutArea.length > 0) {
    throw conflict('FLATS_WITHOUT_AREA', 'Some flats have no area. Add it first.');
  }
  if (plan.totalPaise !== expectedTotalPaise) {
    throw conflict('PREVIEW_CHANGED', 'The charges or flats have changed. Check the total again.');
  }

  const { run, bills } = await transact(async (session) => {
    const created = await runsRepository.insertRun(
      { societyId, period, dueDate, createdBy: membershipId },
      session,
    );
    const year = toFinancialYear(today);
    const first = await takeNumbers(`${societyId}:bill:${year}`, plan.bills.length, session);
    const saved = await billsRepository.insertBills(
      plan.bills.map(({ flat, lineItems, totalPaise }, index) => ({
        societyId: toObjectId(societyId),
        runId: created._id,
        flatId: flat._id,
        number: `BILL/${year}/${String(first + index).padStart(5, '0')}`,
        period,
        lineItems,
        totalPaise,
        paidPaise: 0,
        balancePaise: totalPaise,
        dueDate,
        status: 'UNPAID',
      })),
      session,
    );
    await recordAudit(
      {
        action: 'billing_run.created',
        actorUserId: userId,
        societyId,
        entityType: 'billingRun',
        entityId: created._id.toString(),
        changes: { period, dueDate, billCount: saved.length, totalPaise: plan.totalPaise },
        meta,
      },
      session,
    );
    return { run: created, bills: saved };
  }, alreadyIssued());

  await announce(societyId, bills, 'BILL_ISSUED', (totalPaise) => ({
    title: `New bill of ${formatPaise(totalPaise)}`,
    body: `Please pay it by ${dueDate.split('-').reverse().join('/')}.`,
  }));
  return toView(societyId, run);
}

/** Cancels every bill of the month, so that it can be billed again. */
export async function voidRun(
  { societyId, userId }: MembershipContext,
  id: string,
  reason: string,
  meta: RequestMeta,
): Promise<BillingRunView> {
  const { run, bills } = await transact(async (session) => {
    const voided = await runsRepository.voidRun(societyId, id, session);
    if (!voided) return { run: null, bills: [] };
    if (await billsRepository.hasPaidBills(societyId, id, session)) {
      throw conflict(
        'RUN_HAS_PAYMENTS',
        'Some of these bills have payments. Cancel the others one by one.',
      );
    }
    const unpaid = await billsRepository.findUnpaidOfRun(societyId, id, session);
    await billsRepository.voidBills(
      unpaid.map(({ _id }) => _id),
      reason,
      session,
    );
    await recordAudit(
      {
        action: 'billing_run.voided',
        actorUserId: userId,
        societyId,
        entityType: 'billingRun',
        entityId: id,
        changes: { period: voided.period, billCount: unpaid.length, reason },
        meta,
      },
      session,
    );
    return { run: voided, bills: unpaid };
  });
  if (!run) {
    // Already cancelled, for example when the button was pressed twice.
    const existing = await runsRepository.findRun(societyId, id);
    if (!existing) throw notFound('These bills were not found.');
    return toView(societyId, existing);
  }
  await cancelOpenPayments(bills.map(({ _id }) => _id));
  await announce(societyId, bills, 'BILL_VOIDED', () => ({
    title: `The bill for ${run.period.split('-').reverse().join('/')} was cancelled`,
    body: reason,
  }));
  return toView(societyId, run);
}
