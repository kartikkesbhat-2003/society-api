import { z } from 'zod';
import { phoneSchema } from '../../utils/phone';
import {
  cursorQuerySchema,
  flatRefSchema,
  objectIdSchema,
  personNameSchema,
} from '../../utils/validation';
import {
  DECISION_CHANNELS,
  VISIT_DECISIONS,
  VISIT_STATUSES,
  VISIT_TYPES,
  type VisitStatus,
} from './visits.types';

export const vehicleNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((value) => value.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^[A-Z0-9]{4,12}$/, 'Enter a valid vehicle number'));

export const createVisitSchema = z.object({
  flatId: objectIdSchema,
  type: z.enum(VISIT_TYPES),
  name: personNameSchema,
  phone: phoneSchema.optional(),
  vehicleNumber: vehicleNumberSchema.optional(),
  photoFileId: objectIdSchema.optional(),
});
export type CreateVisitBody = z.output<typeof createVisitSchema>;

export const decisionBodySchema = z.object({ decision: z.enum(VISIT_DECISIONS) });
export type DecisionBody = z.output<typeof decisionBodySchema>;

const statusListSchema = z
  .string()
  .transform((value) => value.split(','))
  .pipe(z.array(z.enum(VISIT_STATUSES)))
  .meta({ type: 'string', description: `Comma-separated: ${VISIT_STATUSES.join(', ')}` });

const visitFilters = {
  type: z.enum(VISIT_TYPES).optional(),
  flatId: objectIdSchema.optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
};

export const visitQuerySchema = cursorQuerySchema.extend({
  ...visitFilters,
  status: statusListSchema.optional(),
  /** Matches the visitor's name, phone or vehicle. */
  search: z.string().trim().max(80).optional(),
});
export type VisitQuery = z.output<typeof visitQuerySchema>;

export const visitSchema = z.object({
  id: z.string(),
  type: z.enum(VISIT_TYPES),
  status: z.enum(VISIT_STATUSES),
  name: z.string(),
  phone: z.string().nullable(),
  vehicleNumber: z.string().nullable(),
  /** Valid for a few minutes. Relative to the API address when it starts with a slash. */
  photoUrl: z.string().nullable(),
  flat: flatRefSchema.nullable(),
  gateName: z.string().nullable(),
  decision: z
    .object({
      via: z.enum(DECISION_CHANNELS),
      byName: z.string().nullable(),
      at: z.iso.datetime(),
    })
    .nullable(),
  callPromptAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  entryAt: z.iso.datetime().nullable(),
  exitAt: z.iso.datetime().nullable(),
  collectedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type VisitView = z.infer<typeof visitSchema>;

export const contactSchema = z.object({ name: z.string().nullable(), phone: z.string() });
export type ContactView = z.infer<typeof contactSchema>;

export const FINISHED_STATUSES: VisitStatus[] = [
  'REJECTED',
  'EXPIRED',
  'CANCELLED',
  'EXITED',
  'COLLECTED',
];
