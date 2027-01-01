import { z } from 'zod';
import { cursorQuerySchema, flatRefSchema } from '../../utils/validation';
import { EMERGENCY_STATUSES, EMERGENCY_TYPES } from './emergencies.types';

export const raiseAlertSchema = z.object({
  type: z.enum(EMERGENCY_TYPES),
  note: z.string().trim().max(200).optional(),
});
export type RaiseAlertBody = z.output<typeof raiseAlertSchema>;

export const alertQuerySchema = cursorQuerySchema.extend({
  /** Leaves out alerts that are resolved. */
  open: z.stringbool().default(false).meta({ type: 'boolean' }),
});
export type AlertQuery = z.output<typeof alertQuerySchema>;

const responseSchema = z.object({ byName: z.string().nullable(), at: z.iso.datetime() }).nullable();

export const alertSchema = z.object({
  id: z.string(),
  type: z.enum(EMERGENCY_TYPES),
  status: z.enum(EMERGENCY_STATUSES),
  note: z.string().nullable(),
  flat: flatRefSchema.nullable(),
  raisedBy: z.object({ name: z.string().nullable(), phone: z.string() }),
  acknowledged: responseSchema,
  resolved: responseSchema,
  createdAt: z.iso.datetime(),
});
export type AlertView = z.infer<typeof alertSchema>;
