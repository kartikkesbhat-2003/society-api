import { Types, type ClientSession } from 'mongoose';
import { DAY } from '../../config/constants';
import { emit, rooms } from '../../sockets/events';
import { conflict, notFound } from '../../utils/AppError';
import { transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { toCursorPage, type CursorPage } from '../../utils/validation';
import type { AuditAction } from '../audit/audit.types';
import { recordAudit } from '../audit/audit.service';
import { linkFile, releaseFiles } from '../files/files.repository';
import { createFileUrl } from '../files/files.service';
import { findFlatIdsOfTowers, findTowerIdOfFlat } from '../flats/flats.repository';
import { findRecipients, type Recipient } from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import { notify } from '../notifications/notifications.service';
import { findTowers } from '../towers/towers.repository';
import * as noticesRepository from './notices.repository';
import type { NoticeScope } from './notices.repository';
import type { Attachment, Notice } from './notices.types';
import type {
  CreateNoticeBody,
  NoticeQuery,
  NoticeView,
  UpdateNoticeBody,
} from './notices.validation';

const PREVIEW_LENGTH = 140;

const isAdmin = ({ role }: MembershipContext) => role === 'SOCIETY_ADMIN';

/** Guards have no tower, so they see only the notices for everyone. */
async function getReaderScope({ societyId, flatId }: MembershipContext): Promise<NoticeScope> {
  const towerId = flatId ? await findTowerIdOfFlat(societyId, flatId) : null;
  return { societyId, reader: { towerId } };
}

const getScope = (ctx: MembershipContext) =>
  isAdmin(ctx) ? Promise.resolve({ societyId: ctx.societyId }) : getReaderScope(ctx);

async function requireNotice(
  scope: NoticeScope,
  id: string,
  session?: ClientSession,
): Promise<Notice> {
  const notice = await noticesRepository.findNotice(scope, id, session);
  if (!notice) throw notFound('This notice is no longer available.');
  return notice;
}

async function toViews(ctx: MembershipContext, notices: Notice[]): Promise<NoticeView[]> {
  const usesTowers = notices.some(({ towerIds }) => towerIds.length > 0);
  const [towers, readIds] = await Promise.all([
    usesTowers ? findTowers(ctx.societyId) : [],
    isAdmin(ctx)
      ? null
      : noticesRepository.findReadIds(
          ctx.userId,
          notices.map(({ _id }) => _id),
        ),
  ]);
  return Promise.all(
    notices.map(async (notice) => ({
      id: notice._id.toString(),
      title: notice.title,
      body: notice.body,
      status: notice.status,
      isPinned: notice.isPinned,
      audience: notice.towerIds.length > 0 ? ('TOWERS' as const) : ('EVERYONE' as const),
      towers: towers
        .filter(({ _id }) => notice.towerIds.some((towerId) => towerId.equals(_id)))
        .map(({ _id, name }) => ({ id: _id.toString(), name })),
      attachments: await Promise.all(
        notice.attachments.map(async ({ fileId, storageKey, name, mimeType, size }) => ({
          id: fileId.toString(),
          name,
          mimeType,
          size,
          url: await createFileUrl(storageKey),
        })),
      ),
      publishedAt: notice.publishedAt?.toISOString() ?? null,
      expiresAt: notice.expiresAt?.toISOString() ?? null,
      isExpired: notice.expiresAt !== undefined && notice.expiresAt.getTime() <= Date.now(),
      isRead: readIds?.has(notice._id.toString()) ?? true,
      reads: null,
      createdAt: notice.createdAt.toISOString(),
    })),
  );
}

/** One entry for each person and app, even for someone with several flats. */
async function findAudience({ societyId, towerIds }: Notice): Promise<Recipient[]> {
  const society = societyId.toString();
  const isForEveryone = towerIds.length === 0;
  const [residents, guards] = await Promise.all([
    findRecipients(society, {
      role: 'RESIDENT',
      ...(!isForEveryone && { flatIds: await findFlatIdsOfTowers(society, towerIds) }),
    }),
    isForEveryone ? findRecipients(society, { role: 'GUARD' }) : [],
  ]);
  const people = new Map(
    [...residents, ...guards].map((person) => [`${person.role}:${person.userId}`, person]),
  );
  return [...people.values()];
}

export async function getNotice(ctx: MembershipContext, id: string): Promise<NoticeView> {
  const notice = await requireNotice(await getScope(ctx), id);
  const [view] = await toViews(ctx, [notice]);
  if (!view) throw notFound();
  if (!isAdmin(ctx) || notice.status !== 'PUBLISHED') return view;
  const userIds = [...new Set((await findAudience(notice)).map(({ userId }) => userId))];
  const readCount = await noticesRepository.countReads(notice._id, userIds);
  return { ...view, reads: { readCount, recipientCount: userIds.length } };
}

export async function listNotices(
  ctx: MembershipContext,
  { status, cursor, limit }: NoticeQuery,
): Promise<CursorPage<NoticeView> & { unreadCount: number }> {
  const { societyId, userId } = ctx;
  const scope = isAdmin(ctx) ? { societyId, status } : await getReaderScope(ctx);
  // Found without the reader's filters, because it may have expired since the last page.
  const after = cursor ? await requireNotice({ societyId }, cursor) : null;
  const [rows, unreadCount] = await Promise.all([
    noticesRepository.findNotices(scope, { after, limit: limit + 1 }),
    isAdmin(ctx) ? 0 : noticesRepository.countUnread(scope, userId),
  ]);
  const { items, nextCursor } = toCursorPage(rows, limit, (row) => row);
  return { items: await toViews(ctx, items), nextCursor, unreadCount };
}

export async function markRead(ctx: MembershipContext, id: string): Promise<void> {
  await noticesRepository.markRead(await requireNotice(await getScope(ctx), id), ctx.userId);
}

async function requireTowers(societyId: string, towerIds: string[]): Promise<void> {
  if (towerIds.length === 0) return;
  const known = new Set((await findTowers(societyId)).map(({ _id }) => _id.toString()));
  if (!towerIds.every((id) => known.has(id))) throw notFound('Tower not found.');
}

/** Keeps the files already attached to the notice and links the new ones to it. */
async function attachFiles(
  { societyId, userId }: MembershipContext,
  notice: { id: string; attachments: Attachment[] },
  fileIds: string[],
  session: ClientSession,
): Promise<Attachment[]> {
  const attachments: Attachment[] = [];
  // One at a time, because a transaction cannot run operations in parallel.
  for (const fileId of fileIds) {
    const current = notice.attachments.find((item) => item.fileId.equals(fileId));
    if (current) {
      attachments.push(current);
      continue;
    }
    const link = { societyId, ownerUserId: userId, linkedTo: notice.id };
    const file = await linkFile({ ...link, id: fileId, purpose: 'NOTICE_ATTACHMENT' }, session);
    if (!file) throw notFound('Attachment not found. Add it again.');
    const { _id, storageKey, name = 'Attachment', mimeType, size } = file;
    attachments.push({ fileId: _id, storageKey, name, mimeType, size });
  }
  return attachments;
}

const audit = (ctx: MembershipContext, action: AuditAction, id: string, meta: RequestMeta) => ({
  action,
  actorUserId: ctx.userId,
  societyId: ctx.societyId,
  entityType: 'notice',
  entityId: id,
  meta,
});

/** Drafts are announced to admins only. */
function emitChange({ societyId }: MembershipContext, id: string, wasDraft: boolean): void {
  const room = wasDraft ? rooms.admins(societyId) : rooms.society(societyId);
  emit([room], 'notice.changed', { noticeId: id });
}

export async function createNotice(
  ctx: MembershipContext,
  { attachmentIds, expiresAt, ...body }: CreateNoticeBody,
  meta: RequestMeta,
): Promise<NoticeView> {
  const { societyId, userId } = ctx;
  await requireTowers(societyId, body.towerIds);
  const id = new Types.ObjectId().toString();
  await transact(async (session) => {
    const attachments = await attachFiles(ctx, { id, attachments: [] }, attachmentIds, session);
    await noticesRepository.insertNotice(
      { ...body, id, societyId, attachments, createdBy: userId, ...(expiresAt && { expiresAt }) },
      session,
    );
    await recordAudit(audit(ctx, 'notice.created', id, meta), session);
  });
  emitChange(ctx, id, true);
  return getNotice(ctx, id);
}

export async function updateNotice(
  ctx: MembershipContext,
  id: string,
  { attachmentIds, title, body, towerIds, isPinned, expiresAt }: UpdateNoticeBody,
  meta: RequestMeta,
): Promise<NoticeView> {
  const { societyId } = ctx;
  if (towerIds) await requireTowers(societyId, towerIds);
  const wasDraft = await transact(async (session) => {
    const notice = await requireNotice({ societyId }, id, session);
    if (notice.status === 'ARCHIVED') {
      throw conflict('NOTICE_ARCHIVED', 'An archived notice cannot be changed.');
    }
    if (towerIds && notice.status !== 'DRAFT') {
      // Other people have already been notified, and new ones would not be.
      throw conflict('AUDIENCE_FIXED', 'The audience cannot change after publishing.');
    }
    const attachments =
      attachmentIds &&
      (await attachFiles(ctx, { id, attachments: notice.attachments }, attachmentIds, session));
    await noticesRepository.updateNotice(
      notice._id,
      {
        ...(title !== undefined && { title }),
        ...(body !== undefined && { body }),
        ...(towerIds && { towerIds }),
        ...(isPinned !== undefined && { isPinned }),
        ...(attachments && { attachments }),
        ...(expiresAt !== undefined && { expiresAt }),
      },
      session,
    );
    if (attachmentIds) {
      const removed = notice.attachments.filter(
        ({ fileId }) => !attachmentIds.includes(fileId.toString()),
      );
      await releaseFiles(
        removed.map(({ fileId }) => fileId),
        session,
      );
    }
    await recordAudit(audit(ctx, 'notice.updated', id, meta), session);
    return notice.status === 'DRAFT';
  });
  emitChange(ctx, id, wasDraft);
  return getNotice(ctx, id);
}

export async function publishNotice(
  ctx: MembershipContext,
  id: string,
  meta: RequestMeta,
): Promise<NoticeView> {
  const { societyId } = ctx;
  const notice = await noticesRepository.publishNotice(societyId, id);
  if (!notice) {
    const { status } = await requireNotice({ societyId }, id);
    if (status === 'ARCHIVED') {
      throw conflict('NOTICE_ARCHIVED', 'An archived notice cannot be published.');
    }
    if (status === 'DRAFT') {
      throw conflict('NOTICE_EXPIRED', 'The end date has passed. Choose a later one first.');
    }
    // Already published, for example when the button was pressed twice.
    return getNotice(ctx, id);
  }
  emitChange(ctx, id, false);
  await recordAudit(audit(ctx, 'notice.published', id, meta));
  const { title, body, expiresAt } = notice;
  const lifetime = expiresAt ? expiresAt.getTime() - Date.now() : DAY;
  await notify({
    societyId,
    recipients: await findAudience(notice),
    type: 'NOTICE_PUBLISHED',
    title,
    body: body.length > PREVIEW_LENGTH ? `${body.slice(0, PREVIEW_LENGTH).trimEnd()}…` : body,
    entityId: id,
    pushTtlMs: Math.min(lifetime, DAY),
  });
  return getNotice(ctx, id);
}

/** Deletes a draft. A notice that people have seen is archived instead. */
export async function removeNotice(
  ctx: MembershipContext,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  const wasDraft = await transact(async (session) => {
    const { _id, status, attachments } = await requireNotice(
      { societyId: ctx.societyId },
      id,
      session,
    );
    if (status !== 'DRAFT') {
      if (status === 'PUBLISHED') {
        await noticesRepository.archiveNotice(_id, session);
        await recordAudit(audit(ctx, 'notice.archived', id, meta), session);
      }
      return false;
    }
    await noticesRepository.deleteNotice(_id, session);
    await releaseFiles(
      attachments.map(({ fileId }) => fileId),
      session,
    );
    await recordAudit(audit(ctx, 'notice.deleted', id, meta), session);
    return true;
  });
  emitChange(ctx, id, wasDraft);
}
