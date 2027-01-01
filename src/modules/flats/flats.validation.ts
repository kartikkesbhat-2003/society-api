import { z } from 'zod';
import { objectIdSchema, pageQuerySchema } from '../../utils/validation';

export const MAX_BULK_FLATS = 1000;

const numberSchema = z.string().trim().min(1, 'Enter the flat number').max(20);
const floorSchema = z.number().int().min(-5).max(200);
const areaSchema = z.number().positive().max(100_000);

export const flatBodySchema = z.object({
  towerId: objectIdSchema,
  number: numberSchema,
  floor: floorSchema,
  areaSqft: areaSchema.optional(),
});
export type FlatBody = z.output<typeof flatBodySchema>;

export const updateFlatSchema = z
  .object({
    number: numberSchema.optional(),
    floor: floorSchema.optional(),
    areaSqft: areaSchema.nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type UpdateFlatBody = z.output<typeof updateFlatSchema>;

export const bulkFlatsSchema = z
  .object({
    towerId: objectIdSchema,
    fromFloor: z.number().int().min(0).max(200),
    toFloor: z.number().int().min(0).max(200),
    flatsPerFloor: z.number().int().min(1).max(50),
    areaSqft: areaSchema.optional(),
  })
  .refine((body) => body.toFloor >= body.fromFloor, {
    path: ['toFloor'],
    error: 'Must not be below the first floor',
  })
  .refine(
    (body) => (body.toFloor - body.fromFloor + 1) * body.flatsPerFloor <= MAX_BULK_FLATS,
    `Create at most ${MAX_BULK_FLATS} flats at a time`,
  );
export type BulkFlatsBody = z.output<typeof bulkFlatsSchema>;

export const flatQuerySchema = pageQuerySchema.extend({ towerId: objectIdSchema.optional() });
export type FlatQuery = z.output<typeof flatQuerySchema>;

export const flatSchema = z.object({
  id: z.string(),
  towerId: z.string(),
  number: z.string(),
  floor: z.number().int(),
  areaSqft: z.number().nullable(),
  residentCount: z.number().int(),
});
export type FlatView = z.infer<typeof flatSchema>;

export const bulkFlatsResultSchema = z.object({
  created: z.number().int(),
  skipped: z.number().int().describe('Flats that already existed'),
});
export type BulkFlatsResult = z.infer<typeof bulkFlatsResultSchema>;
