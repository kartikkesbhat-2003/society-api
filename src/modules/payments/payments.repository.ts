import type { ClientSession, Types } from 'mongoose';
import { lookupFlat, lookupOne, toObjectId } from '../../utils/mongo';
import type { CursorQuery } from '../../utils/validation';
import { PaymentModel, WebhookEventModel } from './payments.model';
import type { Payment, PaymentMode, PaymentRow, PaymentStatus } from './payments.types';

export interface PaymentFilter {
  societyId: string;
  id?: string;
  billId?: string;
  flatId?: string | undefined;
  status?: PaymentStatus | { $ne: PaymentStatus } | undefined;
  mode?: PaymentMode | undefined;
  from?: string | undefined;
  to?: string | undefined;
}

export function findPayments(
  { societyId, id, billId, flatId, status, mode, from, to }: PaymentFilter,
  { cursor, limit }: CursorQuery,
): Promise<PaymentRow[]> {
  return PaymentModel.aggregate<PaymentRow>([
    {
      $match: {
        $and: [
          { societyId: toObjectId(societyId) },
          ...(id ? [{ _id: toObjectId(id) }] : []),
          ...(cursor ? [{ _id: { $lt: toObjectId(cursor) } }] : []),
          ...(billId ? [{ billId: toObjectId(billId) }] : []),
          ...(flatId ? [{ flatId: toObjectId(flatId) }] : []),
          ...(status ? [{ status }] : []),
          ...(mode ? [{ mode }] : []),
          ...(from ? [{ receivedOn: { $gte: from } }] : []),
          ...(to ? [{ receivedOn: { $lte: to } }] : []),
        ],
      },
    },
    { $sort: { _id: -1 } },
    { $limit: limit },
    ...lookupFlat,
    ...lookupOne('bills', 'billId', 'bill'),
  ]);
}

export async function insertPayment(
  payment: Omit<Payment, 'createdAt'>,
  session?: ClientSession,
): Promise<Payment> {
  const [created] = await PaymentModel.create([payment], { ...(session && { session }) });
  if (!created) throw new Error('Payment was not created');
  return created.toObject<Payment>();
}

export function findByKey(
  societyId: string,
  idempotencyKey: string,
  session: ClientSession,
): Promise<Payment | null> {
  return PaymentModel.findOne({ societyId, idempotencyKey })
    .session(session)
    .lean<Payment>()
    .exec();
}

export function findOpenPayments(billIds: Types.ObjectId[]): Promise<Payment[]> {
  return PaymentModel.find({ billId: { $in: billIds }, status: 'CREATED' })
    .lean<Payment[]>()
    .exec();
}

export function findPayment(societyId: string, id: string): Promise<Payment | null> {
  return PaymentModel.findOne({ _id: id, societyId }).lean<Payment>().exec();
}

export function findByLinkId(societyId: string, linkId: string): Promise<Payment | null> {
  return PaymentModel.findOne({ societyId, 'link.id': linkId }).lean<Payment>().exec();
}

export async function findOpenLinkId(societyId: string): Promise<string | null> {
  const payment = await PaymentModel.findOne(
    { societyId, status: 'CREATED', 'link.id': { $exists: true } },
    { link: 1 },
  )
    .lean<Pick<Payment, 'link'>>()
    .exec();
  return payment?.link?.id ?? null;
}

export async function setLink(
  id: Types.ObjectId,
  link: NonNullable<Payment['link']>,
): Promise<void> {
  await PaymentModel.updateOne({ _id: id }, { $set: { link } });
}

/** Changes the payment only if it still has one of the expected statuses. */
export function changeStatus(
  id: Types.ObjectId,
  from: PaymentStatus[],
  {
    status,
    ...details
  }: Pick<Payment, 'status'> &
    Partial<
      Pick<
        Payment,
        'amountPaise' | 'note' | 'receivedOn' | 'providerPaymentId' | 'reviewReason' | 'reference'
      >
    >,
  session?: ClientSession,
): Promise<Payment | null> {
  return PaymentModel.findOneAndUpdate(
    { _id: id, status: { $in: from } },
    {
      $set: { status, ...details },
      $unset: { nextCheckAt: 1, ...(status === 'CAPTURED' && { reviewReason: 1 }) },
    },
    { returnDocument: 'after', ...(session && { session }) },
  )
    .lean<Payment>()
    .exec();
}

export function findDuePayments(now: Date, limit: number): Promise<Payment[]> {
  return PaymentModel.find({ nextCheckAt: { $lte: now } })
    .sort({ nextCheckAt: 1 })
    .limit(limit)
    .lean<Payment[]>()
    .exec();
}

export async function setNextCheck(id: Types.ObjectId, nextCheckAt: Date): Promise<void> {
  await PaymentModel.updateOne({ _id: id, status: 'CREATED' }, { $set: { nextCheckAt } });
}

export interface ModeTotal {
  _id: PaymentMode;
  count: number;
  totalPaise: number;
}

/** What was received on these days, without payments that were taken back. */
export function sumCollections(societyId: string, from: string, to: string): Promise<ModeTotal[]> {
  return PaymentModel.aggregate<ModeTotal>([
    {
      $match: {
        societyId: toObjectId(societyId),
        status: 'CAPTURED',
        receivedOn: { $gte: from, $lte: to },
      },
    },
    { $group: { _id: '$mode', count: { $sum: 1 }, totalPaise: { $sum: '$amountPaise' } } },
  ]);
}

export async function isEventHandled(id: string): Promise<boolean> {
  return (await WebhookEventModel.exists({ _id: id })) !== null;
}

export async function saveEvent(id: string, type: string): Promise<void> {
  await WebhookEventModel.updateOne(
    { _id: id },
    { $setOnInsert: { type, createdAt: new Date() } },
    { upsert: true },
  );
}
