import { Types } from 'mongoose';
import { z } from 'zod';

export const objectIdSchema = z
  .string()
  .refine((value) => Types.ObjectId.isValid(value) && value.length === 24, 'Invalid ID');

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(80).optional(),
});
export type PageQuery = z.output<typeof pageQuerySchema>;

export const pageMetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
});

export const personNameSchema = z.string().trim().min(2, 'Enter at least 2 characters').max(80);

export const flatRefSchema = z.object({
  id: z.string(),
  number: z.string(),
  towerName: z.string(),
});

/** ObjectIds increase over time, so the last ID on a page is the cursor for the next. */
export const cursorQuerySchema = z.object({
  cursor: objectIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type CursorQuery = z.output<typeof cursorQuerySchema>;
export const cursorMetaSchema = z.object({ nextCursor: z.string().nullable() });

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

/** Expects one row more than the limit, which shows whether there is another page. */
export function toCursorPage<Row extends { _id: Types.ObjectId }, T>(
  rows: Row[],
  limit: number,
  toView: (row: Row) => T,
): CursorPage<T> {
  const visible = rows.slice(0, limit);
  const last = rows.length > limit ? visible.at(-1) : undefined;
  return { items: visible.map(toView), nextCursor: last?._id.toString() ?? null };
}
