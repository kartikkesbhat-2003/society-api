import { z } from 'zod';
import { daySchema } from '../../utils/dates';
import { paiseSchema } from '../../utils/money';
import { flatRefSchema, objectIdSchema } from '../../utils/validation';
import { periodSchema } from '../bills/bills.validation';
import { RUN_STATUSES } from './billingRuns.types';

export const previewRunSchema = z.object({
  period: periodSchema,
  dueDate: daySchema,
  chargeHeadIds: z
    .array(objectIdSchema)
    .min(1, 'Choose at least one charge')
    .max(100)
    .transform((ids) => [...new Set(ids)])
    .meta({ type: 'array', items: { type: 'string' } }),
});
export type PreviewRunBody = z.output<typeof previewRunSchema>;

/** The total that the admin has seen. Nothing is issued if it has changed since. */
export const createRunSchema = previewRunSchema.extend({ expectedTotalPaise: paiseSchema });
export type CreateRunBody = z.output<typeof createRunSchema>;

export const runPreviewSchema = z.object({
  billCount: z.number().int(),
  totalPaise: paiseSchema,
  charges: z.array(z.object({ name: z.string(), totalPaise: paiseSchema })),
  /** These need an area before a charge per square foot can be billed. */
  flatsWithoutArea: z.array(flatRefSchema),
  isAlreadyIssued: z.boolean(),
});
export type RunPreview = z.infer<typeof runPreviewSchema>;

export const billingRunSchema = z.object({
  id: z.string(),
  period: z.string(),
  dueDate: daySchema,
  status: z.enum(RUN_STATUSES),
  /** These leave out cancelled bills. */
  billCount: z.number().int(),
  totalPaise: paiseSchema,
  paidPaise: paiseSchema,
  createdAt: z.iso.datetime(),
});
export type BillingRunView = z.infer<typeof billingRunSchema>;
