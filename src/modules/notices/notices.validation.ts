import { z } from 'zod';
import { cursorMetaSchema, cursorQuerySchema, objectIdSchema } from '../../utils/validation';
import { NOTICE_STATUSES } from './notices.types';

const MAX_ATTACHMENTS = 5;

const expirySchema = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .refine((value) => value.getTime() > Date.now(), 'Choose a later end date')
  .meta({ type: 'string', format: 'date-time' });

const uniqueIds = (max: number, message: string) =>
  z
    .array(objectIdSchema)
    .max(max, message)
    .transform((ids) => [...new Set(ids)])
    .meta({ type: 'array', items: { type: 'string' } });

const fields = {
  title: z.string().trim().min(3, 'Enter at least 3 characters').max(120),
  body: z.string().trim().min(1, 'Enter the message').max(5000),
  /** Empty means everyone in the society. */
  towerIds: uniqueIds(500, 'Choose fewer towers'),
  isPinned: z.boolean(),
  attachmentIds: uniqueIds(MAX_ATTACHMENTS, `Attach at most ${MAX_ATTACHMENTS} files`),
};

export const createNoticeSchema = z.object({ ...fields, expiresAt: expirySchema.optional() });
export type CreateNoticeBody = z.output<typeof createNoticeSchema>;

/** Attachments are replaced as a whole. The audience can change only while it is a draft. */
export const updateNoticeSchema = z
  .object({ ...fields, expiresAt: expirySchema.nullable() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Nothing to update');
export type UpdateNoticeBody = z.output<typeof updateNoticeSchema>;

export const noticeQuerySchema = cursorQuerySchema.extend({
  /** Only for admins. Everyone else sees published notices. */
  status: z.enum(NOTICE_STATUSES).default('PUBLISHED'),
});
export type NoticeQuery = z.output<typeof noticeQuerySchema>;

export const noticeMetaSchema = cursorMetaSchema.extend({ unreadCount: z.number().int() });

export const noticeSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  status: z.enum(NOTICE_STATUSES),
  isPinned: z.boolean(),
  audience: z.enum(['EVERYONE', 'TOWERS']),
  towers: z.array(z.object({ id: z.string(), name: z.string() })),
  attachments: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      mimeType: z.string(),
      size: z.number().int(),
      /** Valid for a few minutes. Relative to the API address when it starts with a slash. */
      url: z.string(),
    }),
  ),
  publishedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime().nullable(),
  isExpired: z.boolean(),
  /** Whether the person asking has read it. Always true for admins. */
  isRead: z.boolean(),
  /** Only for admins, and only when one published notice is loaded. */
  reads: z.object({ readCount: z.number().int(), recipientCount: z.number().int() }).nullable(),
  createdAt: z.iso.datetime(),
});
export type NoticeView = z.infer<typeof noticeSchema>;
