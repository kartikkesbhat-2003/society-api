import { z } from 'zod';

const nameSchema = z.string().trim().min(1, 'Enter a name').max(40);

export const createGateSchema = z.object({ name: nameSchema });
export type CreateGateBody = z.output<typeof createGateSchema>;

export const updateGateSchema = z
  .object({ name: nameSchema.optional(), isActive: z.boolean().optional() })
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type UpdateGateBody = z.output<typeof updateGateSchema>;

export const gateSchema = z.object({ id: z.string(), name: z.string(), isActive: z.boolean() });
export type GateView = z.infer<typeof gateSchema>;
