import { z } from 'zod';
import { cursorQuerySchema, flatRefSchema, objectIdSchema } from '../../utils/validation';
import { ROLES } from '../memberships/memberships.types';
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUSES } from './complaints.types';

const MAX_PHOTOS = 5;
const NOTE_LENGTH = 500;

export const createComplaintSchema = z.object({
  category: z.enum(COMPLAINT_CATEGORIES),
  title: z.string().trim().min(3, 'Enter at least 3 characters').max(120),
  description: z.string().trim().min(1, 'Describe the problem').max(2000),
  photoIds: z
    .array(objectIdSchema)
    .max(MAX_PHOTOS, `Add at most ${MAX_PHOTOS} photos`)
    .transform((ids) => [...new Set(ids)])
    .meta({ type: 'array', items: { type: 'string' } }),
});
export type CreateComplaintBody = z.output<typeof createComplaintSchema>;

export const changeStatusSchema = z
  .object({
    status: z.enum(['IN_PROGRESS', 'RESOLVED', 'CLOSED']),
    /** Shown to the resident. */
    note: z.string().trim().min(1).max(NOTE_LENGTH).optional(),
  })
  .refine(({ status, note }) => status !== 'CLOSED' || note, {
    path: ['note'],
    error: 'Tell the resident why it is being closed',
  });
export type ChangeStatusBody = z.output<typeof changeStatusSchema>;

/** Null removes the assignee. */
export const assigneeSchema = z.object({
  assignee: z.string().trim().min(2, 'Enter at least 2 characters').max(80).nullable(),
});
export type AssigneeBody = z.output<typeof assigneeSchema>;

export const reopenSchema = z.object({
  note: z.string().trim().min(1, 'Tell us what is still wrong').max(NOTE_LENGTH),
});
export type ReopenBody = z.output<typeof reopenSchema>;

export const commentBodySchema = z.object({
  body: z.string().trim().min(1, 'Enter a comment').max(1000),
});
export type CommentBody = z.output<typeof commentBodySchema>;

export const complaintQuerySchema = cursorQuerySchema.extend({
  status: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(z.enum(COMPLAINT_STATUSES)))
    .meta({ type: 'string', description: `Comma-separated: ${COMPLAINT_STATUSES.join(', ')}` })
    .optional(),
  category: z.enum(COMPLAINT_CATEGORIES).optional(),
  /** Matches the title, or the number when it is a whole number. */
  search: z.string().trim().max(80).optional(),
});
export type ComplaintQuery = z.output<typeof complaintQuerySchema>;

export const complaintSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  category: z.enum(COMPLAINT_CATEGORIES),
  title: z.string(),
  status: z.enum(COMPLAINT_STATUSES),
  flat: flatRefSchema.nullable(),
  raisedByName: z.string().nullable(),
  assignee: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type ComplaintView = z.infer<typeof complaintSchema>;

export const complaintDetailSchema = complaintSchema.extend({
  description: z.string(),
  photos: z.array(
    z.object({
      id: z.string(),
      /** Valid for a few minutes. Relative to the API address when it starts with a slash. */
      url: z.string(),
    }),
  ),
  /** Oldest first. It starts with the complaint being raised. */
  history: z.array(
    z.object({
      status: z.enum(COMPLAINT_STATUSES),
      byName: z.string().nullable(),
      note: z.string().nullable(),
      at: z.iso.datetime(),
    }),
  ),
  /** The statuses the person asking may choose. Empty for residents. */
  nextStatuses: z.array(z.enum(COMPLAINT_STATUSES)),
  /** Until when a resident can reopen it. Null when that is not possible. */
  reopenUntil: z.iso.datetime().nullable(),
});
export type ComplaintDetailView = z.infer<typeof complaintDetailSchema>;

export const commentSchema = z.object({
  id: z.string(),
  body: z.string(),
  authorName: z.string().nullable(),
  authorRole: z.enum(ROLES),
  isMine: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type CommentView = z.infer<typeof commentSchema>;
