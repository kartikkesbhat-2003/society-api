import type { ClientSession, Types } from 'mongoose';
import type { z } from 'zod';
import { API_PREFIX, FILE_URL_TTL_MS } from '../../config/constants';
import { notFound } from '../../utils/AppError';
import { nextNumber } from '../../utils/counters';
import { toFinancialYear, todayIn } from '../../utils/dates';
import { createSignedPath, isSignedPath, type signatureQuerySchema } from '../../utils/signedPath';
import type { Bill } from '../bills/bills.types';
import { findFlatLabel } from '../flats/flats.repository';
import { findPeople } from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import type { Payment } from '../payments/payments.types';
import { findSocietyById } from '../societies/societies.repository';
import * as receiptsRepository from './receipts.repository';
import type { Receipt } from './receipts.types';
import type { ReceiptView } from './receipts.validation';

/** The bill must already include the payment. */
export async function createReceipt(
  payment: Payment,
  bill: Bill,
  session: ClientSession,
): Promise<void> {
  const societyId = payment.societyId.toString();
  const society = await findSocietyById(societyId);
  if (!society) throw new Error('The society of the payment is missing');
  const isOnline = payment.mode === 'ONLINE';
  const people = isOnline ? await findPeople(societyId, [payment.createdBy]) : null;
  const payerName = people?.get(payment.createdBy.toString())?.name;
  const { line, city, state, pincode } = society.address;
  const issuedOn = todayIn(society.timezone);
  const year = toFinancialYear(issuedOn);
  const number = await nextNumber(`${societyId}:receipt:${year}`, session);
  await receiptsRepository.insertReceipt(
    {
      _id: payment._id,
      societyId: payment.societyId,
      flatId: payment.flatId,
      number: `RCPT/${year}/${String(number).padStart(5, '0')}`,
      issuedOn,
      societyName: society.name,
      societyAddress: `${line}, ${city}, ${state} ${pincode}`,
      flatLabel: await findFlatLabel(societyId, payment.flatId),
      billNumber: bill.number,
      period: bill.period,
      amountPaise: payment.amountPaise,
      balancePaise: bill.balancePaise,
      mode: payment.mode,
      receivedOn: payment.receivedOn ?? issuedOn,
      ...(payerName && { payerName }),
      ...(payment.reference && { reference: payment.reference }),
    },
    session,
  );
}

export const cancelReceipt = (paymentId: Types.ObjectId, session: ClientSession) =>
  receiptsRepository.markCancelled(paymentId, session);

const toPdfPath = (id: string) => `${API_PREFIX}/receipts/${id}/pdf`;

export async function getReceipt(
  { societyId, flatId }: MembershipContext,
  id: string,
): Promise<ReceiptView> {
  const receipt = await receiptsRepository.findReceipt(id, { societyId, flatId });
  if (!receipt) throw notFound('Receipt not found.');
  return {
    id,
    number: receipt.number,
    issuedOn: receipt.issuedOn,
    amountPaise: receipt.amountPaise,
    isCancelled: receipt.cancelledAt !== undefined,
    pdfUrl: createSignedPath(toPdfPath(id), FILE_URL_TTL_MS),
  };
}

/** The signature replaces signing in, because a browser opens the file. */
export async function getSignedReceipt(
  id: string,
  signature: z.output<typeof signatureQuerySchema>,
): Promise<Receipt> {
  const receipt = isSignedPath(toPdfPath(id), signature)
    ? await receiptsRepository.findReceipt(id)
    : null;
  if (!receipt) throw notFound('This link has expired. Open the receipt again.');
  return receipt;
}
