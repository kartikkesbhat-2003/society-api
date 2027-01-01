import { z } from 'zod';
import { daySchema } from '../../utils/dates';
import { paiseSchema } from '../../utils/money';
import { cursorQuerySchema, flatRefSchema, objectIdSchema } from '../../utils/validation';
import { paymentSchema } from '../payments/payments.validation';
import { BILL_STATUSES } from './bills.types';

export const periodSchema = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/, 'Choose a month');

export const billQuerySchema = cursorQuerySchema.extend({
  status: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(z.enum(BILL_STATUSES)))
    .meta({ type: 'string', description: `Comma-separated: ${BILL_STATUSES.join(', ')}` })
    .optional(),
  period: periodSchema.optional(),
  flatId: objectIdSchema.optional(),
  /** Only bills that are past their due date and not fully paid. */
  overdue: z.literal('true').optional(),
  /** Matches the bill number or the flat number. */
  search: z.string().trim().max(80).optional(),
});
export type BillQuery = z.output<typeof billQuerySchema>;

export const voidSchema = z.object({
  /** Shown to the resident. */
  reason: z.string().trim().min(3, 'Enter a reason').max(200),
});
export type VoidBody = z.output<typeof voidSchema>;

export const billSchema = z.object({
  id: z.string(),
  number: z.string(),
  period: z.string(),
  flat: flatRefSchema.nullable(),
  totalPaise: paiseSchema,
  paidPaise: paiseSchema,
  balancePaise: paiseSchema,
  dueDate: daySchema,
  status: z.enum(BILL_STATUSES),
  isOverdue: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type BillView = z.infer<typeof billSchema>;

export const billDetailSchema = billSchema.extend({
  lineItems: z.array(z.object({ name: z.string(), amountPaise: paiseSchema })),
  voidReason: z.string().nullable(),
  /** Without failed attempts. Newest first. */
  payments: z.array(paymentSchema),
  /** Whether the society accepts online payment and this bill can be paid that way. */
  canPayOnline: z.boolean(),
});
export type BillDetailView = z.infer<typeof billDetailSchema>;
