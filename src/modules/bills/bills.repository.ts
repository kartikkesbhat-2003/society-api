import type { ClientSession, PipelineStage, Types } from 'mongoose';
import { containsText, lookupFlat, toObjectId } from '../../utils/mongo';
import type { CursorQuery } from '../../utils/validation';
import { BillModel } from './bills.model';
import { PAYABLE_STATUSES, type Bill, type BillRow, type BillStatus } from './bills.types';

export interface BillFilter {
  societyId: string;
  flatId?: string | undefined;
  id?: string;
  status?: BillStatus[] | undefined;
  period?: string | undefined;
  /** Unpaid bills whose due date is before this day. */
  overdueOn?: string | undefined;
  search?: { text: string; flatIds: Types.ObjectId[] } | undefined;
}

export function findBills(
  { societyId, flatId, id, status, period, overdueOn, search }: BillFilter,
  { cursor, limit }: CursorQuery,
): Promise<BillRow[]> {
  return BillModel.aggregate<BillRow>([
    {
      $match: {
        $and: [
          { societyId: toObjectId(societyId) },
          ...(flatId ? [{ flatId: toObjectId(flatId) }] : []),
          ...(id ? [{ _id: toObjectId(id) }] : []),
          ...(cursor ? [{ _id: { $lt: toObjectId(cursor) } }] : []),
          ...(status ? [{ status: { $in: status } }] : []),
          ...(period ? [{ period }] : []),
          ...(overdueOn
            ? [{ status: { $in: PAYABLE_STATUSES }, dueDate: { $lt: overdueOn } }]
            : []),
          ...(search
            ? [
                {
                  $or: [{ number: containsText(search.text) }, { flatId: { $in: search.flatIds } }],
                },
              ]
            : []),
        ],
      },
    },
    { $sort: { _id: -1 } },
    { $limit: limit },
    ...lookupFlat,
  ]);
}

export async function insertBills(
  bills: Omit<Bill, '_id' | 'createdAt'>[],
  session: ClientSession,
): Promise<Pick<Bill, '_id' | 'flatId' | 'totalPaise'>[]> {
  return BillModel.insertMany(bills, { session });
}

/** Moves money onto the bill, or off it when the amount is negative, and sets the new status. */
function movePayment(amountPaise: number): PipelineStage.Set[] {
  return [
    {
      $set: {
        paidPaise: { $add: ['$paidPaise', amountPaise] },
        balancePaise: { $subtract: ['$balancePaise', amountPaise] },
        updatedAt: '$$NOW',
      },
    },
    {
      $set: {
        status: {
          $switch: {
            branches: [
              { case: { $lte: ['$balancePaise', 0] }, then: 'PAID' },
              { case: { $gt: ['$paidPaise', 0] }, then: 'PARTIALLY_PAID' },
            ],
            default: 'UNPAID',
          },
        },
      },
    },
  ];
}

/** Does nothing if the bill has been voided or less than the amount is left to pay. */
export function addPayment(
  { societyId, id, amountPaise }: { societyId: string; id: string; amountPaise: number },
  session: ClientSession,
): Promise<Bill | null> {
  return BillModel.findOneAndUpdate(
    {
      _id: id,
      societyId,
      status: { $in: PAYABLE_STATUSES },
      balancePaise: { $gte: amountPaise },
    },
    movePayment(amountPaise),
    { returnDocument: 'after', session, updatePipeline: true },
  )
    .lean<Bill>()
    .exec();
}

export function removePayment(
  { societyId, id, amountPaise }: { societyId: string; id: string; amountPaise: number },
  session: ClientSession,
): Promise<Bill | null> {
  return BillModel.findOneAndUpdate(
    { _id: id, societyId, status: { $ne: 'VOID' }, paidPaise: { $gte: amountPaise } },
    movePayment(-amountPaise),
    { returnDocument: 'after', session, updatePipeline: true },
  )
    .lean<Bill>()
    .exec();
}

const voided = (voidReason: string) => ({
  $set: { status: 'VOID' as const, balancePaise: 0, voidReason },
});

/** Only a bill without payments can be voided. */
export function voidBill(
  societyId: string,
  id: string,
  reason: string,
  session: ClientSession,
): Promise<Bill | null> {
  return BillModel.findOneAndUpdate({ _id: id, societyId, status: 'UNPAID' }, voided(reason), {
    returnDocument: 'after',
    session,
  })
    .lean<Bill>()
    .exec();
}

export function findUnpaidOfRun(
  societyId: string,
  runId: string,
  session: ClientSession,
): Promise<Bill[]> {
  return BillModel.find({ societyId, runId, status: 'UNPAID' })
    .session(session)
    .lean<Bill[]>()
    .exec();
}

export async function hasPaidBills(
  societyId: string,
  runId: string,
  session: ClientSession,
): Promise<boolean> {
  const status = { $in: ['PARTIALLY_PAID', 'PAID'] as BillStatus[] };
  return (await BillModel.exists({ societyId, runId, status }).session(session)) !== null;
}

/** Returns how many were voided. Fewer than expected means that one was paid in the meantime. */
export async function voidBills(
  ids: Types.ObjectId[],
  reason: string,
  session: ClientSession,
): Promise<number> {
  const result = await BillModel.updateMany(
    { _id: { $in: ids }, status: 'UNPAID' },
    voided(reason),
    { session },
  );
  return result.modifiedCount;
}

export interface RunTotals {
  _id: Types.ObjectId;
  billCount: number;
  totalPaise: number;
  paidPaise: number;
}

/** Leaves out voided bills. */
export async function sumByRun(
  societyId: string,
  runIds: Types.ObjectId[],
): Promise<Map<string, RunTotals>> {
  const rows = await BillModel.aggregate<RunTotals>([
    {
      $match: {
        societyId: toObjectId(societyId),
        runId: { $in: runIds },
        status: { $ne: 'VOID' },
      },
    },
    {
      $group: {
        _id: '$runId',
        billCount: { $sum: 1 },
        totalPaise: { $sum: '$totalPaise' },
        paidPaise: { $sum: '$paidPaise' },
      },
    },
  ]);
  return new Map(rows.map((row) => [row._id.toString(), row]));
}

/** What is still to be paid, in total and past its due date. */
export async function sumUnpaid(
  societyId: string,
  today: string,
): Promise<{ outstandingPaise: number; overduePaise: number }> {
  const [row] = await BillModel.aggregate<{ outstandingPaise: number; overduePaise: number }>([
    { $match: { societyId: toObjectId(societyId), status: { $in: PAYABLE_STATUSES } } },
    {
      $group: {
        _id: null,
        outstandingPaise: { $sum: '$balancePaise' },
        overduePaise: {
          $sum: { $cond: [{ $lt: ['$dueDate', today] }, '$balancePaise', 0] },
        },
      },
    },
  ]);
  return { outstandingPaise: row?.outstandingPaise ?? 0, overduePaise: row?.overduePaise ?? 0 };
}

export interface DefaulterRow extends Pick<BillRow, 'flat' | 'tower'> {
  _id: Types.ObjectId;
  overduePaise: number;
  billCount: number;
  oldestDueDate: string;
}

/** Flats with overdue bills, those that owe the most first. */
export async function findDefaulters(
  societyId: string,
  today: string,
  { page, limit }: { page: number; limit: number },
): Promise<{ items: DefaulterRow[]; total: number }> {
  const groups: PipelineStage[] = [
    {
      $match: {
        societyId: toObjectId(societyId),
        status: { $in: PAYABLE_STATUSES },
        dueDate: { $lt: today },
      },
    },
    {
      $group: {
        _id: '$flatId',
        overduePaise: { $sum: '$balancePaise' },
        billCount: { $sum: 1 },
        oldestDueDate: { $min: '$dueDate' },
      },
    },
  ];
  const [items, counted] = await Promise.all([
    BillModel.aggregate<DefaulterRow>([
      ...groups,
      { $sort: { overduePaise: -1, _id: 1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      { $set: { flatId: '$_id' } },
      ...lookupFlat,
    ]),
    BillModel.aggregate<{ total: number }>([...groups, { $count: 'total' }]),
  ]);
  return { items, total: counted[0]?.total ?? 0 };
}

export async function hasBills(
  societyId: string,
  flatId: string,
  session: ClientSession,
): Promise<boolean> {
  return (await BillModel.exists({ societyId, flatId }).session(session)) !== null;
}
