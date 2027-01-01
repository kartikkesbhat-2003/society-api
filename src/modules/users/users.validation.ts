import { z } from 'zod';

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter at least 2 characters').max(80).optional(),
    email: z.email('Enter a valid email address').max(254).nullable().optional(),
  })
  .refine((body) => body.name !== undefined || body.email !== undefined, 'Nothing to update');

export type UpdateProfileBody = z.infer<typeof updateProfileSchema>;

export const profileSchema = z.object({
  id: z.string(),
  phone: z.string(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  isPlatformAdmin: z.boolean(),
  status: z.enum(['ACTIVE', 'DELETION_PENDING']),
  privacyPolicy: z.object({ version: z.string(), url: z.string(), accepted: z.boolean() }),
});

export type Profile = z.infer<typeof profileSchema>;
