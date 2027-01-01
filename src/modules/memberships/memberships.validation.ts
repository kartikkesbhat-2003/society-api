import { z } from 'zod';
import { flatRefSchema, objectIdSchema } from '../../utils/validation';
import { MEMBERSHIP_STATUSES, RESIDENT_TYPES, ROLES } from './memberships.types';

export const memberSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  phone: z.string(),
  status: z.enum(MEMBERSHIP_STATUSES),
  residentType: z.enum(RESIDENT_TYPES).nullable(),
  flat: flatRefSchema.nullable(),
  createdAt: z.iso.datetime(),
});
export type MemberView = z.infer<typeof memberSchema>;

export const myMembershipSchema = z.object({
  id: z.string(),
  role: z.enum(ROLES),
  status: z.enum(MEMBERSHIP_STATUSES),
  residentType: z.enum(RESIDENT_TYPES).nullable(),
  society: z.object({ id: z.string(), name: z.string(), isActive: z.boolean() }),
  flat: flatRefSchema.nullable(),
  decisionNote: z.string().nullable(),
});
export type MyMembershipView = z.infer<typeof myMembershipSchema>;

export const joinRequestSchema = z.object({
  societyCode: z.string().trim().min(4).max(12),
  flatId: objectIdSchema,
  residentType: z.enum(RESIDENT_TYPES),
});
export type JoinRequestBody = z.output<typeof joinRequestSchema>;

export const rejectRequestSchema = z.object({ note: z.string().trim().max(200).optional() });
export type RejectRequestBody = z.output<typeof rejectRequestSchema>;
