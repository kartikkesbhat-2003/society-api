import { Types, type ClientSession } from 'mongoose';
import { DAY, HOUR, MINUTE } from '../../config/constants';
import { logger } from '../../config/logger';
import { emit, rooms } from '../../sockets/events';
import { AppError, conflict, notFound, tooManyRequests } from '../../utils/AppError';
import { todayIn } from '../../utils/dates';
import { formatPaise } from '../../utils/money';
import {
  isDuplicateKey,
  retryOnDuplicateKey,
  toFlatRef,
  toObjectId,
  transact,
} from '../../utils/mongo';
import { hitRateLimit } from '../../utils/rateLimitStore';
import type { RequestMeta } from '../../utils/requestMeta';
import { toCursorPage, type CursorPage } from '../../utils/validation';
import { recordAudit } from '../audit/audit.service';
import { addPayment, findBills, removePayment } from '../bills/bills.repository';
import { PAYABLE_STATUSES, type BillRow } from '../bills/bills.types';
import { findRecipients } from '../memberships/memberships.repository';
import { notifyAdmins } from '../memberships/memberships.service';
import type { FlatContext, MembershipContext } from '../memberships/memberships.types';
import { notify } from '../notifications/notifications.service';
import { findPaymentAccount } from '../paymentAccounts/paymentAccounts.repository';
import { getProvider, providerFailed } from '../paymentAccounts/paymentAccounts.service';
import { cancelReceipt, createReceipt } from '../receipts/receipts.service';
import { getTimeZone } from '../societies/societies.repository';
import * as paymentsRepository from './payments.repository';
import {
  MIN_ONLINE_PAISE,
  type Payment,
  type PaymentRow,
  type PaymentStatus,
  type ReviewReason,
} from './payments.types';
import type {
  OfflinePaymentBody,
  PaymentQuery,
  PaymentView,
  ResolvePaymentBody,
} from './payments.validation';

/** Razorpay accepts at least 15 minutes. */
const LINK_TTL_MS = 20 * MINUTE;
/** A link this close to its end is replaced instead of being shown again. */
const LINK_MIN_LEFT_MS = 2 * MINUTE;
/** A link that has not been created by then will never be. */
const LINK_CREATION_MS = 2 * MINUTE;
const CHECK_INTERVAL_MS = 2 * MINUTE;
/** After the link has ended, an unanswered check is repeated less often. */
const LATE_CHECK_INTERVAL_MS = 15 * MINUTE;
const GIVE_UP_AFTER_MS = DAY;
const CHECK_BATCH = 50;
const STARTS_PER_HOUR = 20;
const REFRESHES_PER_HOUR = 120;

const paymentNotFound = () => notFound('Payment not found.');
const notPayable = () =>
  conflict('BILL_NOT_PAYABLE', 'The bill has been paid or cancelled, or less is left to pay.');

async function limitRate(key: string, max: number): Promise<void> {
  const { count, retryAfterSeconds } = await hitRateLimit(key, HOUR);
  if (count > max) throw tooManyRequests(retryAfterSeconds);
}

function toView({ role }: Pick<MembershipContext, 'role'>, row: PaymentRow): PaymentView {
  const { status, link } = row;
  const isAdmin = role === 'SOCIETY_ADMIN';
  const canPay =
    !isAdmin && status === 'CREATED' && !!link && link.expiresAt.getTime() > Date.now();
  return {
    id: row._id.toString(),
    billId: row.billId.toString(),
    billNumber: row.bill?.number ?? '',
    flat: toFlatRef(row),
    amountPaise: row.amountPaise,
    mode: row.mode,
    status,
    reference: row.reference ?? null,
    receivedOn: row.receivedOn ?? null,
    reviewReason: (isAdmin && row.reviewReason) || null,
    note: (isAdmin && row.note) || null,
    // A receipt has the ID of its payment.
    receiptId: status === 'CAPTURED' || status === 'REVERSED' ? row._id.toString() : null,
    payUrl: canPay ? link.url : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listPayments(
  ctx: MembershipContext,
  { cursor, limit, flatId, ...filter }: PaymentQuery,
): Promise<CursorPage<PaymentView>> {
  const rows = await paymentsRepository.findPayments(
    {
      ...filter,
      societyId: ctx.societyId,
      // A resident's own flat always replaces the requested one.
      flatId: ctx.flatId ?? flatId,
    },
    { cursor, limit: limit + 1 },
  );
  return toCursorPage(rows, limit, (row) => toView(ctx, row));
}

export async function listBillPayments(
  ctx: MembershipContext,
  billId: string,
): Promise<PaymentView[]> {
  const { societyId } = ctx;
  const rows = await paymentsRepository.findPayments(
    { societyId, billId, status: { $ne: 'FAILED' } },
    { limit: 100 },
  );
  return rows.map((row) => toView(ctx, row));
}

export async function getPayment(ctx: MembershipContext, id: string): Promise<PaymentView> {
  const { societyId, flatId } = ctx;
  const [row] = await paymentsRepository.findPayments({ societyId, flatId, id }, { limit: 1 });
  if (!row) throw paymentNotFound();
  return toView(ctx, row);
}

const emitChange = (societyId: string, flatId: Types.ObjectId) => {
  emit([rooms.flat(flatId.toString()), rooms.admins(societyId)], 'billing.changed');
};

async function notifyReceived({ societyId, flatId, billId, amountPaise }: Payment): Promise<void> {
  const society = societyId.toString();
  await notify({
    societyId: society,
    recipients: await findRecipients(society, { role: 'RESIDENT', flatId: flatId.toString() }),
    type: 'PAYMENT_RECEIVED',
    title: `Payment of ${formatPaise(amountPaise)} received`,
    body: 'The receipt is in the app.',
    entityId: billId.toString(),
  });
}

const notifyReview = ({ societyId, billId, amountPaise }: Payment) =>
  notifyAdmins(societyId.toString(), {
    type: 'PAYMENT_REVIEW',
    title: 'A payment needs your decision',
    body: `An online payment of ${formatPaise(amountPaise)} could not be added to its bill.`,
    entityId: billId.toString(),
  });

const auditBase = ({ _id, societyId, amountPaise, mode }: Payment) => ({
  societyId: societyId.toString(),
  entityType: 'payment',
  entityId: _id.toString(),
  changes: { amountPaise, mode },
});

// ---- Online payment

/** An unconfirmed payment is still waiting for the payment company, even though it is in review. */
const waitingStatus = ({ reviewReason }: Payment): PaymentStatus =>
  reviewReason === 'UNCONFIRMED' ? 'NEEDS_REVIEW' : 'CREATED';

/** Records money that the payment company has received. Calling it again changes nothing. */
async function settle(
  payment: Payment,
  { providerPaymentId, amountPaise }: { providerPaymentId: string; amountPaise: number },
): Promise<void> {
  const societyId = payment.societyId.toString();
  const receivedOn = todayIn(await getTimeZone(societyId));
  const details = { providerPaymentId, amountPaise, receivedOn, reference: providerPaymentId };
  const settled = await transact(async (session) => {
    const captured = await paymentsRepository.changeStatus(
      payment._id,
      [waitingStatus(payment), 'FAILED'],
      { ...details, status: 'CAPTURED' },
      session,
    );
    if (!captured) return null;
    const isExpected = amountPaise === payment.amountPaise;
    const bill = isExpected && (await addPaymentToBill(captured, session));
    if (!bill) {
      const reviewReason: ReviewReason = isExpected ? 'BILL_CLOSED' : 'AMOUNT_MISMATCH';
      return paymentsRepository.changeStatus(
        payment._id,
        ['CAPTURED'],
        { status: 'NEEDS_REVIEW', reviewReason },
        session,
      );
    }
    await createReceipt(captured, bill, session);
    await recordAudit({ ...auditBase(captured), action: 'payment.captured' }, session);
    return captured;
  });
  if (!settled) return;
  emitChange(societyId, settled.flatId);
  await (settled.status === 'CAPTURED' ? notifyReceived(settled) : notifyReview(settled));
}

const addPaymentToBill = (payment: Payment, session: ClientSession) =>
  addPayment(
    {
      societyId: payment.societyId.toString(),
      id: payment.billId.toString(),
      amountPaise: payment.amountPaise,
    },
    session,
  );

async function fail(payment: Payment): Promise<void> {
  const failed = await paymentsRepository.changeStatus(payment._id, [waitingStatus(payment)], {
    status: 'FAILED',
  });
  if (failed) emitChange(failed.societyId.toString(), failed.flatId);
}

/**
 * Asks the payment company what happened and records the answer. This is the only way an online
 * payment is ever accepted: neither the app nor the content of a webhook is trusted.
 */
async function syncPayment(payment: Payment): Promise<'OPEN' | 'FINISHED'> {
  if (!payment.link) return 'OPEN';
  const account = await findPaymentAccount(payment.societyId.toString());
  if (!account) throw new Error('The payment account is missing');
  const state = await getProvider(account).getLink(payment.link.id);
  if (state.status === 'OPEN') return 'OPEN';
  if (state.status === 'PAID') await settle(payment, state);
  else await fail(payment);
  return 'FINISHED';
}

async function cancelLink(payment: Payment): Promise<void> {
  const account = await findPaymentAccount(payment.societyId.toString());
  if (account && payment.link) await getProvider(account).cancelLink(payment.link.id);
}

const logFailure = (error: unknown, payment: Payment, message: string) => {
  logger.warn({ err: error, paymentId: payment._id.toString() }, message);
};

/**
 * Stops payments for bills that no longer need them. If this fails and the resident still pays,
 * the money is put before an admin.
 */
export async function cancelOpenPayments(billIds: Types.ObjectId[]): Promise<void> {
  for (const payment of await paymentsRepository.findOpenPayments(billIds)) {
    try {
      await cancelLink(payment);
      await syncPayment(payment);
    } catch (error) {
      logFailure(error, payment, 'Open payment could not be cancelled');
    }
  }
}

/** Decides what to do with a payment that was started earlier. Returns it if it can go on. */
async function finishEarlier(payment: Payment, bill: BillRow): Promise<Payment | null> {
  if (!payment.link) {
    if (Date.now() - payment.createdAt.getTime() < LINK_CREATION_MS) {
      throw conflict('PAYMENT_STARTING', 'The payment is being started. Try again in a moment.');
    }
    await fail(payment);
    return null;
  }
  if ((await syncPayment(payment)) === 'FINISHED') return null;
  const isUsable =
    payment.amountPaise === bill.balancePaise &&
    payment.link.expiresAt.getTime() - Date.now() > LINK_MIN_LEFT_MS;
  if (isUsable) return payment;
  await cancelLink(payment);
  if ((await syncPayment(payment)) === 'OPEN') throw providerFailed();
  return null;
}

async function requirePayableBill(
  { societyId, flatId }: FlatContext,
  id: string,
): Promise<BillRow> {
  const [bill] = await findBills({ societyId, flatId, id }, { limit: 1 });
  if (!bill) throw notFound('Bill not found.');
  if (!PAYABLE_STATUSES.includes(bill.status) || bill.balancePaise < MIN_ONLINE_PAISE) {
    throw notPayable();
  }
  return bill;
}

/** Starts paying the full balance, or continues a payment that is already open. */
export async function startPayment(ctx: FlatContext, billId: string): Promise<PaymentView> {
  const { societyId, membershipId } = ctx;
  await limitRate(`payment-start:${membershipId}`, STARTS_PER_HOUR);
  let bill = await requirePayableBill(ctx, billId);
  const account = await findPaymentAccount(societyId);
  if (!account?.isActive) {
    throw conflict('ONLINE_PAYMENT_OFF', 'Your society does not accept online payment.');
  }

  const [earlier] = await paymentsRepository.findOpenPayments([bill._id]);
  if (earlier) {
    const open = await finishEarlier(earlier, bill).catch((error: unknown) => {
      if (error instanceof AppError) throw error;
      logFailure(error, earlier, 'Earlier payment could not be checked');
      throw providerFailed();
    });
    if (open) return getPayment(ctx, open._id.toString());
    // It may have paid the bill.
    bill = await requirePayableBill(ctx, billId);
  }

  const now = Date.now();
  const amountPaise = bill.balancePaise;
  const payment = await paymentsRepository
    .insertPayment({
      _id: new Types.ObjectId(),
      societyId: bill.societyId,
      billId: bill._id,
      flatId: bill.flatId,
      amountPaise,
      mode: 'ONLINE',
      status: 'CREATED',
      createdBy: toObjectId(membershipId),
      nextCheckAt: new Date(now + LINK_CREATION_MS),
    })
    .catch((error: unknown) => {
      if (!isDuplicateKey(error)) throw error;
      throw conflict('PAYMENT_STARTING', 'The payment is being started. Try again in a moment.');
    });

  try {
    const expiresAt = new Date(now + LINK_TTL_MS);
    const { linkId, url } = await getProvider(account).createLink({
      paymentId: payment._id.toString(),
      amountPaise,
      description: `Bill ${bill.number}`,
      expiresAt,
    });
    await paymentsRepository.setLink(payment._id, { id: linkId, url, expiresAt });
  } catch (error) {
    logFailure(error, payment, 'Payment link could not be created');
    await fail(payment);
    throw providerFailed();
  }
  emitChange(societyId, bill.flatId);
  return getPayment(ctx, payment._id.toString());
}

/** Lets the app and the dashboard ask for the result at once, without waiting for the webhook. */
export async function refreshPayment(ctx: MembershipContext, id: string): Promise<PaymentView> {
  const { societyId, membershipId } = ctx;
  await limitRate(`payment-refresh:${membershipId}`, REFRESHES_PER_HOUR);
  // Also checks that the caller may see it.
  const view = await getPayment(ctx, id);
  const payment = await paymentsRepository.findPayment(societyId, id);
  const isWaiting = view.status === 'CREATED' || payment?.reviewReason === 'UNCONFIRMED';
  if (!payment || !isWaiting) return view;
  try {
    await syncPayment(payment);
  } catch (error) {
    logFailure(error, payment, 'Payment could not be checked');
    throw providerFailed();
  }
  return getPayment(ctx, id);
}

/** Finds the payment behind a webhook and asks the payment company about it. */
export async function syncByLink(societyId: string, linkId: string): Promise<'OPEN' | 'FINISHED'> {
  const payment = await paymentsRepository.findByLinkId(societyId, linkId);
  // The society may use the same account for payments outside this app.
  return payment ? syncPayment(payment) : 'FINISHED';
}

async function checkPayment(payment: Payment): Promise<void> {
  const age = Date.now() - payment.createdAt.getTime();
  if (!payment.link) {
    await fail(payment);
    return;
  }
  try {
    if ((await syncPayment(payment)) === 'FINISHED') return;
  } catch (error) {
    logFailure(error, payment, 'Payment could not be checked');
  }
  if (age < GIVE_UP_AFTER_MS) {
    const wait = age < 2 * LINK_TTL_MS ? CHECK_INTERVAL_MS : LATE_CHECK_INTERVAL_MS;
    await paymentsRepository.setNextCheck(payment._id, new Date(Date.now() + wait));
    return;
  }
  const unconfirmed = await paymentsRepository.changeStatus(payment._id, ['CREATED'], {
    status: 'NEEDS_REVIEW',
    reviewReason: 'UNCONFIRMED',
  });
  if (!unconfirmed) return;
  emitChange(unconfirmed.societyId.toString(), unconfirmed.flatId);
  await notifyReview(unconfirmed);
}

/** Catches payments whose webhook never arrived. */
export async function checkOpenPayments(): Promise<void> {
  for (const payment of await paymentsRepository.findDuePayments(new Date(), CHECK_BATCH)) {
    await checkPayment(payment);
  }
}

// ---- Decisions by admins

export async function recordOfflinePayment(
  ctx: MembershipContext,
  billId: string,
  { amountPaise, mode, reference, receivedOn, note }: OfflinePaymentBody,
  idempotencyKey: string,
  meta: RequestMeta,
): Promise<PaymentView> {
  const { societyId, membershipId, userId } = ctx;
  if (receivedOn > todayIn(await getTimeZone(societyId))) {
    throw new AppError(400, 'DATE_IN_FUTURE', 'Choose today or an earlier day.');
  }
  const { payment, isNew } = await retryOnDuplicateKey(() =>
    transact(async (session) => {
      const existing = await paymentsRepository.findByKey(societyId, idempotencyKey, session);
      if (existing) {
        if (existing.billId.toString() !== billId || existing.amountPaise !== amountPaise) {
          throw conflict('KEY_REUSED', 'This payment was already recorded with other details.');
        }
        return { payment: existing, isNew: false };
      }
      const bill = await addPayment({ societyId, id: billId, amountPaise }, session);
      if (!bill) throw notPayable();
      const created = await paymentsRepository.insertPayment(
        {
          _id: new Types.ObjectId(),
          societyId: bill.societyId,
          billId: bill._id,
          flatId: bill.flatId,
          amountPaise,
          mode,
          status: 'CAPTURED',
          createdBy: toObjectId(membershipId),
          receivedOn,
          idempotencyKey,
          ...(reference && { reference }),
          ...(note && { note }),
        },
        session,
      );
      await createReceipt(created, bill, session);
      await recordAudit(
        { ...auditBase(created), action: 'payment.recorded', actorUserId: userId, meta },
        session,
      );
      return { payment: created, isNew: true };
    }),
  );
  if (isNew) {
    // An open online payment is now for the wrong amount.
    await cancelOpenPayments([payment.billId]);
    emitChange(societyId, payment.flatId);
    await notifyReceived(payment);
  }
  return getPayment(ctx, payment._id.toString());
}

/**
 * Takes a payment off its bill, for example when a cheque bounced. An online payment must be
 * refunded with the payment company; this only corrects the bill.
 */
export async function reversePayment(
  ctx: MembershipContext,
  id: string,
  reason: string,
  meta: RequestMeta,
): Promise<PaymentView> {
  const { societyId, userId } = ctx;
  if ((await getPayment(ctx, id)).status === 'REVERSED') return getPayment(ctx, id);
  const payment = await transact(async (session) => {
    const reversed = await paymentsRepository.changeStatus(
      toObjectId(id),
      ['CAPTURED'],
      { status: 'REVERSED', note: reason },
      session,
    );
    if (!reversed) throw conflict('PAYMENT_NOT_REVERSIBLE', 'This payment was not received.');
    const { billId, amountPaise } = reversed;
    const bill = await removePayment({ societyId, id: billId.toString(), amountPaise }, session);
    if (!bill) throw new Error('A payment does not match its bill');
    await cancelReceipt(reversed._id, session);
    await recordAudit(
      {
        ...auditBase(reversed),
        action: 'payment.reversed',
        actorUserId: userId,
        changes: { amountPaise, reason },
        meta,
      },
      session,
    );
    return reversed;
  });
  // An open online payment is now for less than the balance.
  await cancelOpenPayments([payment.billId]);
  emitChange(societyId, payment.flatId);
  return getPayment(ctx, id);
}

export async function resolvePayment(
  ctx: MembershipContext,
  id: string,
  { action, note }: ResolvePaymentBody,
  meta: RequestMeta,
): Promise<PaymentView> {
  const { societyId, userId } = ctx;
  await getPayment(ctx, id);
  const receivedOn = todayIn(await getTimeZone(societyId));
  const payment = await transact(async (session) => {
    const resolved = await paymentsRepository.changeStatus(
      toObjectId(id),
      ['NEEDS_REVIEW'],
      { note, ...(action === 'APPLY' ? { status: 'CAPTURED', receivedOn } : { status: 'CLOSED' }) },
      session,
    );
    if (!resolved) throw conflict('PAYMENT_NOT_IN_REVIEW', 'This payment needs no decision.');
    if (action === 'APPLY') {
      const bill = await addPaymentToBill(resolved, session);
      if (!bill) throw notPayable();
      await createReceipt(resolved, bill, session);
    }
    await recordAudit(
      {
        ...auditBase(resolved),
        action: 'payment.resolved',
        actorUserId: userId,
        changes: { decision: action, amountPaise: resolved.amountPaise, note },
        meta,
      },
      session,
    );
    return resolved;
  });
  emitChange(societyId, payment.flatId);
  if (action === 'APPLY') await notifyReceived(payment);
  return getPayment(ctx, id);
}
