import { z } from 'zod';

export const requestDeletionSchema = z.object({ reason: z.string().trim().max(500).optional() });

export type RequestDeletionBody = z.infer<typeof requestDeletionSchema>;

export const deletionRequestSchema = z.object({
  requestedAt: z.iso.datetime(),
  scheduledFor: z.iso.datetime(),
});

export type DeletionRequestView = z.infer<typeof deletionRequestSchema>;
