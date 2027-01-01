import { z } from 'zod';
import { daySchema } from '../../utils/dates';
import { paiseSchema } from '../../utils/money';

export const receiptSchema = z.object({
  id: z.string(),
  number: z.string(),
  issuedOn: daySchema,
  amountPaise: paiseSchema,
  isCancelled: z.boolean(),
  /** Relative to the API. Works without signing in, for a few minutes. */
  pdfUrl: z.string(),
});
export type ReceiptView = z.infer<typeof receiptSchema>;
