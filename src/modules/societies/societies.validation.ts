import { z } from 'zod';
import { SOCIETY_STATUSES } from './societies.types';

export const addressSchema = z.object({
  line: z.string().trim().min(3, 'Enter the address').max(200),
  city: z.string().trim().min(2, 'Enter the city').max(80),
  state: z.string().trim().min(2, 'Enter the state').max(80),
  pincode: z.string().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code'),
});

export const createSocietySchema = z.object({
  name: z.string().trim().min(3, 'Enter at least 3 characters').max(120),
  address: addressSchema,
});
export type CreateSocietyBody = z.output<typeof createSocietySchema>;

export const updateSocietySchema = createSocietySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type UpdateSocietyBody = z.output<typeof updateSocietySchema>;

export const societySchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  address: addressSchema,
  timezone: z.string(),
  status: z.enum(SOCIETY_STATUSES),
  createdAt: z.iso.datetime(),
});
export type SocietyView = z.infer<typeof societySchema>;

export const societyCountsSchema = z.object({
  flats: z.number().int(),
  residents: z.number().int(),
  guards: z.number().int(),
  pendingRequests: z.number().int(),
});
export type SocietyCounts = z.infer<typeof societyCountsSchema>;

export const societyWithCountsSchema = societySchema.extend({ counts: societyCountsSchema });
export type SocietyWithCounts = z.infer<typeof societyWithCountsSchema>;

/** What someone who only knows the code may see. */
export const societyLookupSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  towers: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type SocietyLookup = z.infer<typeof societyLookupSchema>;

export const flatOptionSchema = z.object({ id: z.string(), number: z.string() });
export type FlatOption = z.infer<typeof flatOptionSchema>;
