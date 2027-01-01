import { z } from 'zod';
import { phoneSchema } from '../../utils/phone';
import { objectIdSchema, personNameSchema } from '../../utils/validation';
import { RESIDENT_TYPES } from '../memberships/memberships.types';

export const addResidentSchema = z.object({
  name: personNameSchema,
  phone: phoneSchema,
  flatId: objectIdSchema,
  residentType: z.enum(RESIDENT_TYPES),
});
export type AddResidentBody = z.output<typeof addResidentSchema>;

export const updateResidentSchema = z.object({ residentType: z.enum(RESIDENT_TYPES) });
export type UpdateResidentBody = z.output<typeof updateResidentSchema>;
