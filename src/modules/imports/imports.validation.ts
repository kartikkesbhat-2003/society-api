import { z } from 'zod';
import { phoneSchema } from '../../utils/phone';
import { personNameSchema } from '../../utils/validation';
import { RESIDENT_TYPES } from '../memberships/memberships.types';
import { IMPORT_STATUSES } from './imports.types';

export const MAX_IMPORT_ROWS = 2000;
export const IMPORT_COLUMNS = ['name', 'phone', 'tower', 'flat', 'type'] as const;

export const importRowSchema = z.object({
  name: personNameSchema,
  phone: phoneSchema,
  tower: z.string().trim().min(1, 'Tower is missing'),
  flat: z.string().trim().min(1, 'Flat is missing'),
  type: z
    .string()
    .trim()
    .toUpperCase()
    .pipe(z.enum(RESIDENT_TYPES, 'Type must be OWNER, TENANT or FAMILY')),
});

export const csvBodySchema = z
  .string('Send the file as text/csv')
  .min(1, 'The file is empty')
  .describe(`CSV with the columns ${IMPORT_COLUMNS.join(', ')}`);

export const importJobSchema = z.object({
  id: z.string(),
  status: z.enum(IMPORT_STATUSES),
  totalRows: z.number().int(),
  successRows: z.number().int(),
  errors: z.array(z.object({ line: z.number().int(), message: z.string() })),
});
export type ImportJobView = z.infer<typeof importJobSchema>;
