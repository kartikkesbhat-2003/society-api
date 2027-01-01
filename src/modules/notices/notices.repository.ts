import type { ClientSession, QueryFilter, Types } from 'mongoose';
import { retryOnDuplicateKey } from '../../utils/mongo';
import { NoticeModel, NoticeReadModel } from './notices.model';
import type { Attachment, Notice, NoticeStatus } from './notices.types';

/** Admins see one status at a time. Readers see what is published for them and still current. */
export type NoticeScope =
  | { societyId: string; status?: NoticeStatus }
  | { societyId: string; reader: { towerId: string | null } };

function toFilter(scope: NoticeScope): QueryFilter<Notice> {
  const { societyId } = scope;
  if (!('reader' in scope)) {
    return { societyId, ...(scope.status && { status: scope.status }) };
  }
  const { towerId } = scope.reader;
  return {
    societyId,
    status: 'PUBLISHED',
    $and: [
      { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
      { $or: [{ towerIds: { $size: 0 } }, ...(towerId ? [{ towerIds: towerId }] : [])] },
    ],
  };
}

export function findNotice(
  scope: NoticeScope,
  id: string,
  session: ClientSession | null = null,
): Promise<Notice | null> {
  return NoticeModel.findOne({ $and: [{ _id: id }, toFilter(scope)] })
    .session(session)
    .lean<Notice>()
    .exec();
}

/** Pinned notices first, then the newest. The cursor is the last notice already shown. */
export function findNotices(
  scope: NoticeScope,
  { after, limit }: { after: Notice | null; limit: number },
): Promise<Notice[]> {
  const conditions: QueryFilter<Notice>[] = [toFilter(scope)];
  if (after) {
    const { isPinned, listedAt, _id } = after;
    conditions.push({
      $or: [
        ...(isPinned ? [{ isPinned: false }] : []),
        { isPinned, listedAt: { $lt: listedAt } },
        { isPinned, listedAt, _id: { $lt: _id } },
      ],
    });
  }
  return NoticeModel.find({ $and: conditions })
    .sort({ isPinned: -1, listedAt: -1, _id: -1 })
    .limit(limit)
    .lean<Notice[]>()
    .exec();
}

export async function insertNotice(
  input: {
    id: string;
    societyId: string;
    title: string;
    body: string;
    towerIds: string[];
    isPinned: boolean;
    attachments: Attachment[];
    createdBy: string;
    expiresAt?: Date;
  },
  session: ClientSession,
): Promise<void> {
  const { id, ...notice } = input;
  await NoticeModel.create([{ ...notice, _id: id, listedAt: new Date() }], { session });
}

export interface NoticeChanges {
  title?: string;
  body?: string;
  towerIds?: string[];
  isPinned?: boolean;
  attachments?: Attachment[];
  /** Null removes the end date. */
  expiresAt?: Date | null;
}

export async function updateNotice(
  id: Types.ObjectId,
  { expiresAt, ...changes }: NoticeChanges,
  session: ClientSession,
): Promise<void> {
  await NoticeModel.updateOne(
    { _id: id },
    {
      $set: { ...changes, ...(expiresAt && { expiresAt }) },
      ...(expiresAt === null && { $unset: { expiresAt: 1 } }),
    },
    { session },
  );
}

/** Succeeds once, so that a repeated request cannot notify everyone again. */
export function publishNotice(societyId: string, id: string): Promise<Notice | null> {
  const now = new Date();
  return NoticeModel.findOneAndUpdate(
    {
      _id: id,
      societyId,
      status: 'DRAFT',
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    },
    { $set: { status: 'PUBLISHED', publishedAt: now, listedAt: now } },
    { returnDocument: 'after' },
  )
    .lean<Notice>()
    .exec();
}

export async function archiveNotice(id: Types.ObjectId, session: ClientSession): Promise<void> {
  await NoticeModel.updateOne({ _id: id }, { $set: { status: 'ARCHIVED' } }, { session });
}

export async function deleteNotice(id: Types.ObjectId, session: ClientSession): Promise<void> {
  await NoticeModel.deleteOne({ _id: id }, { session });
}

export async function markRead(notice: Notice, userId: string): Promise<void> {
  const { _id: noticeId, societyId } = notice;
  await retryOnDuplicateKey(() =>
    NoticeReadModel.updateOne(
      { noticeId, userId },
      { $setOnInsert: { societyId, readAt: new Date() } },
      { upsert: true },
    ),
  );
}

/** Which of these notices the person has read. */
export async function findReadIds(userId: string, ids: Types.ObjectId[]): Promise<Set<string>> {
  const reads = await NoticeReadModel.find({ userId, noticeId: { $in: ids } }, { noticeId: 1 })
    .lean<{ noticeId: Types.ObjectId }[]>()
    .exec();
  return new Set(reads.map(({ noticeId }) => noticeId.toString()));
}

export async function countUnread(scope: NoticeScope, userId: string): Promise<number> {
  const visible = await NoticeModel.find(toFilter(scope), { _id: 1 })
    .lean<Pick<Notice, '_id'>[]>()
    .exec();
  const ids = visible.map(({ _id }) => _id);
  return ids.length - (await NoticeReadModel.countDocuments({ userId, noticeId: { $in: ids } }));
}

export function countReads(noticeId: Types.ObjectId, userIds: string[]): Promise<number> {
  return NoticeReadModel.countDocuments({ noticeId, userId: { $in: userIds } }).exec();
}
