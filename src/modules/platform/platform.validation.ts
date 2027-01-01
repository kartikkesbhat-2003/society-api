import { z } from 'zod';
import { objectIdSchema } from '../../utils/validation';
import { memberSchema } from '../memberships/memberships.validation';
import { societyWithCountsSchema } from '../societies/societies.validation';

export const societyDetailSchema = societyWithCountsSchema.extend({
  admins: z.array(memberSchema),
});
export type SocietyDetail = z.infer<typeof societyDetailSchema>;

export const usageSchema = z.object({
  activeSocieties: z.number().int(),
  inactiveSocieties: z.number().int(),
  residents: z.number().int(),
  guards: z.number().int(),
  activeUsersLast30Days: z.number().int(),
});
export type Usage = z.infer<typeof usageSchema>;

export const auditQuerySchema = z.object({
  societyId: objectIdSchema.optional(),
  action: z.string().max(60).optional(),
  cursor: objectIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AuditQuery = z.output<typeof auditQuerySchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  societyId: z.string().nullable(),
  actor: z.object({ name: z.string().nullable(), phone: z.string() }).nullable(),
  changes: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.iso.datetime(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;
