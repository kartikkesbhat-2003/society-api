import { z } from 'zod';
import { phoneSchema } from '../../utils/phone';
import { objectIdSchema, personNameSchema } from '../../utils/validation';

export const addPersonSchema = z.object({ name: personNameSchema, phone: phoneSchema });
export type AddPersonBody = z.output<typeof addPersonSchema>;

export const chooseGateSchema = z.object({ gateId: objectIdSchema });
export type ChooseGateBody = z.output<typeof chooseGateSchema>;
