import { Types, type ClientSession } from 'mongoose';
import { COMPLAINT_REOPEN_MS, HOUR } from '../../config/constants';
import { emit, rooms } from '../../sockets/events';
import { conflict, notFound, tooManyRequests } from '../../utils/AppError';
import { nextNumber } from '../../utils/counters';
import { retryOnDuplicateKey, toFlatRef, transact } from '../../utils/mongo';
import { hitRateLimit } from '../../utils/rateLimitStore';
import type { RequestMeta } from '../../utils/requestMeta';
import { toCursorPage, type CursorPage, type CursorQuery } from '../../utils/validation';
import { recordAudit } from '../audit/audit.service';
import type { AuditAction } from '../audit/audit.types';
import { linkFile } from '../files/files.repository';
import { createFileUrl } from '../files/files.service';
import { findPeople, findRecipients, type Person } from '../memberships/memberships.repository';
import { notifyAdmins } from '../memberships/memberships.service';
import type { FlatContext, MembershipContext } from '../memberships/memberships.types';
import { notify } from '../notifications/notifications.service';
import type { NotificationType } from '../notifications/notifications.types';
import * as complaintsRepository from './complaints.repository';
import {
  COMPLAINT_STATUSES,
  FINISHED_STATUSES,
  NEXT_STATUSES,
  type Complaint,
  type ComplaintComment,
  type ComplaintRow,
  type ComplaintStatus,
} from './complaints.types';
import type {
  ChangeStatusBody,
  CommentBody,
  CommentView,
  ComplaintDetailView,
  ComplaintQuery,
  ComplaintView,
  CreateComplaintBody,
} from './complaints.validation';

const COMPLAINTS_PER_HOUR = 10;
const COMMENTS_PER_HOUR = 60;
const PREVIEW_LENGTH = 140;
const STATUS_TEXT: Record<ComplaintStatus, string> = {
  OPEN: 'is open',
  IN_PROGRESS: 'is being worked on',
  RESOLVED: 'is resolved',
  CLOSED: 'was closed',
  REOPENED: 'was reopened',
};

const isAdmin = ({ role }: MembershipContext) => role === 'SOCIETY_ADMIN';
const complaintNotFound = () => notFound('Complaint not found.');
const nameOf = (people: Map<string, Person>, id: Types.ObjectId) =>
  people.get(id.toString())?.name ?? null;

async function limitRate(key: string, max: number): Promise<void> {
  const { count, retryAfterSeconds } = await hitRateLimit(key, HOUR);
  if (count > max) throw tooManyRequests(retryAfterSeconds);
}

async function requireComplaint(ctx: MembershipContext, id: string): Promise<ComplaintRow> {
  const { societyId, flatId } = ctx;
  const [row] = await complaintsRepository.findComplaints({ societyId, flatId, id }, { limit: 1 });
  if (!row) throw complaintNotFound();
  return row;
}

const toView = (row: ComplaintRow, people: Map<string, Person>): ComplaintView => ({
  id: row._id.toString(),
  number: row.number,
  category: row.category,
  title: row.title,
  status: row.status,
  flat: toFlatRef(row),
  raisedByName: nameOf(people, row.raisedBy),
  assignee: row.assignee ?? null,
  createdAt: row.createdAt.toISOString(),
});

function getReopenUntil({ finishedAt }: Complaint): string | null {
  const until = finishedAt && new Date(finishedAt.getTime() + COMPLAINT_REOPEN_MS);
  return until && until.getTime() > Date.now() ? until.toISOString() : null;
}

export async function listComplaints(
  { societyId, flatId }: MembershipContext,
  { cursor, limit, ...filter }: ComplaintQuery,
): Promise<CursorPage<ComplaintView>> {
  const scope = { ...filter, societyId, flatId };
  const rows = await complaintsRepository.findComplaints(scope, { cursor, limit: limit + 1 });
  const people = await findPeople(
    societyId,
    rows.map(({ raisedBy }) => raisedBy),
  );
  return toCursorPage(rows, limit, (row) => toView(row, people));
}

export async function getComplaint(
  ctx: MembershipContext,
  id: string,
): Promise<ComplaintDetailView> {
  const row = await requireComplaint(ctx, id);
  const [people, photos] = await Promise.all([
    findPeople(ctx.societyId, [
      row.raisedBy,
      ...row.history.map(({ byMembershipId }) => byMembershipId),
    ]),
    Promise.all(
      row.photos.map(async ({ fileId, storageKey }) => ({
        id: fileId.toString(),
        url: await createFileUrl(storageKey),
      })),
    ),
  ]);
  return {
    ...toView(row, people),
    description: row.description,
    photos,
    history: row.history.map(({ status, byMembershipId, note, at }) => ({
      status,
      byName: nameOf(people, byMembershipId),
      note: note ?? null,
      at: at.toISOString(),
    })),
    nextStatuses: isAdmin(ctx) ? [...NEXT_STATUSES[row.status]] : [],
    reopenUntil: getReopenUntil(row),
  };
}

const audit = (
  ctx: MembershipContext,
  action: AuditAction,
  id: string,
  meta: RequestMeta,
  changes?: Record<string, unknown>,
) => ({
  action,
  actorUserId: ctx.userId,
  societyId: ctx.societyId,
  entityType: 'complaint',
  entityId: id,
  meta,
  ...(changes && { changes }),
});

function emitChange(societyId: string, flatId: Types.ObjectId | string, id: string): void {
  emit([rooms.flat(flatId.toString()), rooms.admins(societyId)], 'complaint.changed', {
    complaintId: id,
  });
}

const preview = (text: string) =>
  text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH).trimEnd()}…` : text;

async function notifyFlat(
  societyId: string,
  { _id, flatId }: Pick<Complaint, '_id' | 'flatId'>,
  content: { type: NotificationType; title: string; body: string },
): Promise<void> {
  const recipients = await findRecipients(societyId, {
    role: 'RESIDENT',
    flatId: flatId.toString(),
  });
  await notify({ ...content, societyId, recipients, entityId: _id.toString() });
}

/** Links the photos one at a time, because a transaction cannot run operations in parallel. */
async function linkPhotos(
  { societyId, userId }: MembershipContext,
  complaintId: string,
  photoIds: string[],
  session: ClientSession,
): Promise<Complaint['photos']> {
  const photos: Complaint['photos'] = [];
  for (const id of photoIds) {
    const link = { id, societyId, ownerUserId: userId, linkedTo: complaintId };
    const file = await linkFile({ ...link, purpose: 'COMPLAINT_PHOTO' }, session);
    if (!file) throw notFound('Photo not found. Add it again.');
    photos.push({ fileId: file._id, storageKey: file.storageKey });
  }
  return photos;
}

export async function createComplaint(
  ctx: FlatContext,
  { photoIds, ...body }: CreateComplaintBody,
  idempotencyKey: string,
  meta: RequestMeta,
): Promise<ComplaintDetailView> {
  const { societyId, flatId, membershipId } = ctx;
  await limitRate(`complaint:${membershipId}`, COMPLAINTS_PER_HOUR);

  const { id, isNew } = await retryOnDuplicateKey(() =>
    transact(async (session) => {
      const existing = await complaintsRepository.findIdByKey(
        membershipId,
        idempotencyKey,
        session,
      );
      if (existing) return { id: existing, isNew: false };
      const newId = new Types.ObjectId().toString();
      // Comes before the photos: a repeated request waits here, then finds the first complaint.
      const number = await nextNumber(`${societyId}:complaint`, session);
      const photos = await linkPhotos(ctx, newId, photoIds, session);
      await complaintsRepository.insertComplaint(
        {
          ...body,
          id: newId,
          societyId,
          flatId,
          number,
          photos,
          raisedBy: membershipId,
          idempotencyKey,
        },
        session,
      );
      await recordAudit(audit(ctx, 'complaint.created', newId, meta), session);
      return { id: newId, isNew: true };
    }),
  );

  const complaint = await getComplaint(ctx, id);
  if (!isNew) return complaint;
  const { flat, number, title } = complaint;
  emitChange(societyId, flatId, id);
  await notifyAdmins(societyId, {
    type: 'COMPLAINT_RAISED',
    title: `New complaint #${String(number)}`,
    body: flat ? `${flat.towerName} ${flat.number}: ${title}` : title,
    entityId: id,
  });
  return complaint;
}

export async function changeStatus(
  ctx: MembershipContext,
  id: string,
  { status, note }: ChangeStatusBody,
  meta: RequestMeta,
): Promise<ComplaintDetailView> {
  const { societyId, membershipId } = ctx;
  const complaint = await transact(async (session) => {
    const changed = await complaintsRepository.updateStatus(
      { societyId },
      {
        id,
        from: COMPLAINT_STATUSES.filter((from) => NEXT_STATUSES[from].includes(status)),
        to: status,
        byMembershipId: membershipId,
        note,
      },
      session,
    );
    if (changed) {
      await recordAudit(audit(ctx, 'complaint.status_changed', id, meta, { status }), session);
    }
    return changed;
  });
  if (!complaint) {
    const current = await requireComplaint(ctx, id);
    throw conflict('STATUS_CHANGED', `This complaint ${STATUS_TEXT[current.status]} already.`);
  }
  emitChange(societyId, complaint.flatId, id);
  await notifyFlat(societyId, complaint, {
    type: 'COMPLAINT_UPDATED',
    title: `Complaint #${String(complaint.number)} ${STATUS_TEXT[status]}`,
    body: note ? preview(note) : complaint.title,
  });
  return getComplaint(ctx, id);
}

export async function reopenComplaint(
  ctx: FlatContext,
  id: string,
  note: string,
  meta: RequestMeta,
): Promise<ComplaintDetailView> {
  const { societyId, flatId, membershipId } = ctx;
  const complaint = await transact(async (session) => {
    const changed = await complaintsRepository.updateStatus(
      { societyId, flatId },
      {
        id,
        from: [...FINISHED_STATUSES],
        to: 'REOPENED',
        byMembershipId: membershipId,
        note,
        finishedAfter: new Date(Date.now() - COMPLAINT_REOPEN_MS),
      },
      session,
    );
    if (changed) await recordAudit(audit(ctx, 'complaint.reopened', id, meta), session);
    return changed;
  });
  if (!complaint) {
    const { finishedAt } = await requireComplaint(ctx, id);
    throw finishedAt
      ? conflict('REOPEN_EXPIRED', 'It is too late to reopen this. Raise a new complaint instead.')
      : conflict('STATUS_CHANGED', 'This complaint is already open.');
  }
  emitChange(societyId, complaint.flatId, id);
  await notifyAdmins(societyId, {
    type: 'COMPLAINT_UPDATED',
    title: `Complaint #${String(complaint.number)} was reopened`,
    body: preview(note),
    entityId: id,
  });
  return getComplaint(ctx, id);
}

export async function assignComplaint(
  ctx: MembershipContext,
  id: string,
  assignee: string | null,
  meta: RequestMeta,
): Promise<ComplaintDetailView> {
  const { societyId } = ctx;
  const complaint = await transact(async (session) => {
    const changed = await complaintsRepository.setAssignee(societyId, id, assignee, session);
    if (changed) {
      await recordAudit(audit(ctx, 'complaint.assigned', id, meta, { assignee }), session);
    }
    return changed;
  });
  if (!complaint) {
    await requireComplaint(ctx, id);
    throw conflict('COMPLAINT_FINISHED', 'A finished complaint cannot be assigned.');
  }
  emitChange(societyId, complaint.flatId, id);
  if (assignee) {
    await notifyFlat(societyId, complaint, {
      type: 'COMPLAINT_UPDATED',
      title: `Complaint #${String(complaint.number)} was assigned`,
      body: `${assignee} will look into it.`,
    });
  }
  return getComplaint(ctx, id);
}

const toCommentView = (
  { _id, body, authorMembershipId, createdAt }: ComplaintComment,
  { membershipId }: MembershipContext,
  people: Map<string, Person>,
): CommentView => ({
  id: _id.toString(),
  body,
  authorName: nameOf(people, authorMembershipId),
  authorRole: people.get(authorMembershipId.toString())?.role ?? 'RESIDENT',
  isMine: authorMembershipId.equals(membershipId),
  createdAt: createdAt.toISOString(),
});

export async function listComments(
  ctx: MembershipContext,
  id: string,
  { cursor, limit }: CursorQuery,
): Promise<CursorPage<CommentView>> {
  await requireComplaint(ctx, id);
  const { societyId } = ctx;
  const rows = await complaintsRepository.findComments(societyId, id, { cursor, limit: limit + 1 });
  const people = await findPeople(
    societyId,
    rows.map(({ authorMembershipId }) => authorMembershipId),
  );
  return toCursorPage(rows, limit, (row) => toCommentView(row, ctx, people));
}

export async function addComment(
  ctx: MembershipContext,
  id: string,
  { body }: CommentBody,
): Promise<CommentView> {
  const { societyId, membershipId } = ctx;
  const complaint = await requireComplaint(ctx, id);
  await limitRate(`complaint-comment:${membershipId}`, COMMENTS_PER_HOUR);
  const comment = await complaintsRepository.insertComment({
    societyId,
    complaintId: id,
    authorMembershipId: membershipId,
    body,
  });
  emitChange(societyId, complaint.flatId, id);
  const message = {
    type: 'COMPLAINT_COMMENT' as const,
    title: `New comment on complaint #${String(complaint.number)}`,
    body: preview(body),
  };
  if (isAdmin(ctx)) await notifyFlat(societyId, complaint, message);
  else await notifyAdmins(societyId, { ...message, entityId: id });
  return toCommentView(comment, ctx, await findPeople(societyId, [comment.authorMembershipId]));
}
