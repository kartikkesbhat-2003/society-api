import { randomUUID } from 'node:crypto';
import { FILE_URL_TTL_MS, HOUR, UNUSED_FILE_TTL_MS } from '../../config/constants';
import { logger } from '../../config/logger';
import { storage } from '../../integrations/storage';
import { AppError, forbidden, tooManyRequests } from '../../utils/AppError';
import { hitRateLimit } from '../../utils/rateLimitStore';
import type { MembershipContext, Role } from '../memberships/memberships.types';
import * as filesRepository from './files.repository';
import type { FilePurpose } from './files.types';
import type { UploadedFile, UploadQuery } from './files.validation';

const CLEANUP_BATCH = 100;

const JPEG = { start: Buffer.from('ffd8ff', 'hex'), mimeType: 'image/jpeg', extension: 'jpg' };
const PNG = {
  start: Buffer.from('89504e470d0a1a0a', 'hex'),
  mimeType: 'image/png',
  extension: 'png',
};
const PDF = { start: Buffer.from('%PDF-'), mimeType: 'application/pdf', extension: 'pdf' };

interface UploadRule {
  role: Role;
  types: (typeof JPEG)[];
  hint: string;
  maxPerHour?: number;
}

/** Who may upload what. */
const RULES: Record<FilePurpose, UploadRule> = {
  VISITOR_PHOTO: { role: 'GUARD', types: [JPEG, PNG], hint: 'Send a JPEG or PNG image.' },
  NOTICE_ATTACHMENT: {
    role: 'SOCIETY_ADMIN',
    types: [JPEG, PNG, PDF],
    hint: 'Choose a JPEG, PNG or PDF file.',
  },
  // Any resident can upload these, so one person must not be able to fill the storage.
  COMPLAINT_PHOTO: {
    role: 'RESIDENT',
    types: [JPEG, PNG],
    hint: 'Choose a JPEG or PNG image.',
    maxPerHour: 40,
  },
};

export async function uploadFile(
  ctx: MembershipContext,
  { purpose, name }: UploadQuery,
  content: unknown,
): Promise<UploadedFile> {
  const { role, types, hint, maxPerHour } = RULES[purpose];
  if (ctx.role !== role) throw forbidden();
  if (maxPerHour) {
    const { count, retryAfterSeconds } = await hitRateLimit(`upload:${ctx.userId}`, HOUR);
    if (count > maxPerHour) throw tooManyRequests(retryAfterSeconds);
  }
  // Decided by the content, because the type sent by the client cannot be trusted.
  const type = Buffer.isBuffer(content)
    ? types.find(({ start }) => content.subarray(0, start.length).equals(start))
    : undefined;
  if (!Buffer.isBuffer(content) || !type) throw new AppError(400, 'INVALID_FILE', hint);
  const { mimeType, extension } = type;
  const storageKey = `${ctx.societyId}/${purpose.toLowerCase()}/${randomUUID()}.${extension}`;
  // Recorded first, so that a crash can never leave a stored file that nothing would delete.
  const id = await filesRepository.insertFile({
    societyId: ctx.societyId,
    ownerUserId: ctx.userId,
    purpose,
    storageKey,
    mimeType,
    ...(name && { name }),
    size: content.length,
    deleteAfter: new Date(Date.now() + UNUSED_FILE_TTL_MS),
  });
  await storage.save(storageKey, content, mimeType);
  return { id };
}

export const createFileUrl = (storageKey: string) => storage.createUrl(storageKey, FILE_URL_TTL_MS);

/** Run by the job runner. Deletes expired photos and uploads that were never used. */
export async function deleteExpiredFiles(): Promise<void> {
  const files = await filesRepository.findExpiredFiles(CLEANUP_BATCH);
  for (const file of files) {
    try {
      await storage.remove(file.storageKey);
      await filesRepository.deleteFile(file._id.toString());
    } catch (error) {
      logger.error({ err: error, fileId: file._id }, 'File could not be deleted');
    }
  }
}
