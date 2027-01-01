import { z } from 'zod';
import { daySchema } from '../../utils/dates';
import { paiseSchema } from '../../utils/money';
import { cursorQuerySchema, flatRefSchema, objectIdSchema } from '../../utils/validation';
import { OFFLINE_MODES, PAYMENT_MODES, PAYMENT_STATUSES, REVIEW_REASONS } from './payments.types';

const note = z.string().trim().max(300);

export const paymentQuerySchema = cursorQuerySchema.extend({
  status: z.enum(PAYMENT_STATUSES).optional(),
  mode: z.enum(PAYMENT_MODES).optional(),
  flatId: objectIdSchema.optional(),
  /** Days on which the money was received. */
  from: daySchema.optional(),
  to: daySchema.optional(),
});
export type PaymentQuery = z.output<typeof paymentQuerySchema>;

export const offlinePaymentSchema = z
  .object({
    amountPaise: paiseSchema.min(1, 'Enter an amount'),
    mode: z.enum(OFFLINE_MODES),
    /** Cheque number or transaction ID. */
    reference: z.string().trim().max(60).optional(),
    receivedOn: daySchema,
    /** Seen only by admins. */
    note: note.optional(),
  })
  .refine(({ mode, reference }) => mode === 'CASH' || !!reference, {
    path: ['reference'],
    error: 'Enter the cheque number or transaction ID',
  });
export type OfflinePaymentBody = z.output<typeof offlinePaymentSchema>;

export const reversePaymentSchema = z.object({ reason: note.min(3, 'Enter a reason') });
export type ReversePaymentBody = z.output<typeof reversePaymentSchema>;

export const resolvePaymentSchema = z.object({
  /** APPLY counts the money in the bill. CLOSE does not, for example after a refund. */
  action: z.enum(['APPLY', 'CLOSE']),
  note: note.min(3, 'Enter a note'),
});
export type ResolvePaymentBody = z.output<typeof resolvePaymentSchema>;

export const paymentSchema = z.object({
  id: z.string(),
  billId: z.string(),
  billNumber: z.string(),
  flat: flatRefSchema.nullable(),
  amountPaise: paiseSchema,
  mode: z.enum(PAYMENT_MODES),
  status: z.enum(PAYMENT_STATUSES),
  reference: z.string().nullable(),
  receivedOn: daySchema.nullable(),
  /** Only for admins. */
  reviewReason: z.enum(REVIEW_REASONS).nullable(),
  note: z.string().nullable(),
  receiptId: z.string().nullable(),
  /** Where the resident pays, while an online payment is open. May be relative to the API. */
  payUrl: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type PaymentView = z.infer<typeof paymentSchema>;
