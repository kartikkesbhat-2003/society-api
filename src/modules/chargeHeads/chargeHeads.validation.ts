import { z } from 'zod';
import { paiseSchema } from '../../utils/money';
import { CHARGE_METHODS } from './chargeHeads.types';

/** One crore rupees. */
const MAX_AMOUNT_PAISE = 1_000_000_000;

const fields = {
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(60),
  amountPaise: paiseSchema.min(1, 'Enter an amount').max(MAX_AMOUNT_PAISE),
};

export const createChargeHeadSchema = z.object({ ...fields, method: z.enum(CHARGE_METHODS) });
export type CreateChargeHeadBody = z.output<typeof createChargeHeadSchema>;

export const updateChargeHeadSchema = z
  .object({ ...fields, isActive: z.boolean() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type UpdateChargeHeadBody = z.output<typeof updateChargeHeadSchema>;

export const chargeHeadSchema = z.object({
  id: z.string(),
  name: z.string(),
  method: z.enum(CHARGE_METHODS),
  amountPaise: paiseSchema,
  isActive: z.boolean(),
});
export type ChargeHeadView = z.infer<typeof chargeHeadSchema>;
