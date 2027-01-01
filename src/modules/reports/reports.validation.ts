import { z } from 'zod';
import { DAY } from '../../config/constants';
import { daySchema } from '../../utils/dates';
import { paiseSchema } from '../../utils/money';
import { flatRefSchema } from '../../utils/validation';
import { PAYMENT_MODES } from '../payments/payments.types';
import { VISIT_STATUSES, VISIT_TYPES } from '../visits/visits.types';

const MAX_RANGE_MS = 93 * DAY;

export const reportQuerySchema = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    type: z.enum(VISIT_TYPES).optional(),
  })
  .refine(({ from, to }) => Date.parse(to) > Date.parse(from), {
    path: ['to'],
    error: 'Choose a later end date',
  })
  .refine(({ from, to }) => Date.parse(to) - Date.parse(from) <= MAX_RANGE_MS, {
    path: ['to'],
    error: 'Choose at most 3 months',
  });
export type ReportQuery = z.output<typeof reportQuerySchema>;

export const visitReportSchema = z.object({
  total: z.number().int(),
  byType: z.array(z.object({ type: z.enum(VISIT_TYPES), count: z.number().int() })),
  byStatus: z.array(z.object({ status: z.enum(VISIT_STATUSES), count: z.number().int() })),
});
export type VisitReport = z.infer<typeof visitReportSchema>;

const MAX_COLLECTION_MS = 366 * DAY;

/** Both days are included. */
export const collectionQuerySchema = z
  .object({ from: daySchema, to: daySchema })
  .refine(({ from, to }) => to >= from, { path: ['to'], error: 'Choose a later end date' })
  .refine(({ from, to }) => Date.parse(to) - Date.parse(from) <= MAX_COLLECTION_MS, {
    path: ['to'],
    error: 'Choose at most one year',
  });
export type CollectionQuery = z.output<typeof collectionQuerySchema>;

export const collectionReportSchema = z.object({
  collectedPaise: paiseSchema,
  paymentCount: z.number().int(),
  byMode: z.array(
    z.object({
      mode: z.enum(PAYMENT_MODES),
      count: z.number().int(),
      totalPaise: paiseSchema,
    }),
  ),
  /** Of all unpaid bills today, whatever the period. */
  outstandingPaise: paiseSchema,
  /** The part of it whose due date has passed. */
  overduePaise: paiseSchema,
});
export type CollectionReport = z.infer<typeof collectionReportSchema>;

/** A flat with overdue bills. */
export const defaulterSchema = flatRefSchema.extend({
  overduePaise: paiseSchema,
  billCount: z.number().int(),
  oldestDueDate: daySchema,
});
export type DefaulterView = z.infer<typeof defaulterSchema>;
