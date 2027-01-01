import type { ClientSession, UpdateQuery } from 'mongoose';
import { containsText, lookupFlat, toObjectId } from '../../utils/mongo';
import type { CursorQuery } from '../../utils/validation';
import { ComplaintCommentModel, ComplaintModel } from './complaints.model';
import {
  FINISHED_STATUSES,
  type Complaint,
  type ComplaintCategory,
  type ComplaintComment,
  type ComplaintRow,
  type ComplaintStatus,
} from './complaints.types';

/** What the person asking may see. Residents are always limited to their flat. */
export interface ComplaintScope {
  societyId: string;
  flatId?: string | undefined;
}

export interface ComplaintFilter extends ComplaintScope {
  id?: string;
  status?: ComplaintStatus[] | undefined;
  category?: ComplaintCategory | undefined;
  search?: string | undefined;
}

function toSearch(search: string) {
  const number = /^#?(\d{1,9})$/.exec(search)?.[1];
  const title = { title: containsText(search) };
  return number ? { $or: [title, { number: Number(number) }] } : title;
}

export function findComplaints(
  { societyId, flatId, id, status, category, search }: ComplaintFilter,
  { cursor, limit }: CursorQuery,
): Promise<ComplaintRow[]> {
  return ComplaintModel.aggregate<ComplaintRow>([
    {
      $match: {
        societyId: toObjectId(societyId),
        ...(flatId && { flatId: toObjectId(flatId) }),
        ...(id && { _id: toObjectId(id) }),
        ...(cursor && { _id: { $lt: toObjectId(cursor) } }),
        ...(status && { status: { $in: status } }),
        ...(category && { category }),
        ...(search && toSearch(search)),
      },
    },
    { $sort: { _id: -1 } },
    { $limit: limit },
    ...lookupFlat,
  ]);
}

export async function findIdByKey(
  raisedBy: string,
  idempotencyKey: string,
  session: ClientSession,
): Promise<string | null> {
  const found = await ComplaintModel.exists({ raisedBy, idempotencyKey }).session(session);
  return found?._id.toString() ?? null;
}

export interface NewComplaint {
  id: string;
  societyId: string;
  number: number;
  flatId: string;
  raisedBy: string;
  category: ComplaintCategory;
  title: string;
  description: string;
  photos: Complaint['photos'];
  idempotencyKey: string;
}

export async function insertComplaint(
  { id, ...complaint }: NewComplaint,
  session: ClientSession,
): Promise<void> {
  const history = [{ status: 'OPEN' as const, byMembershipId: complaint.raisedBy, at: new Date() }];
  await ComplaintModel.create([{ ...complaint, _id: id, status: 'OPEN', history }], { session });
}

export interface StatusUpdate {
  id: string;
  /** Another person may have changed it since. Then nothing happens. */
  from: ComplaintStatus[];
  to: ComplaintStatus;
  byMembershipId: string;
  note?: string | undefined;
  finishedAfter?: Date;
}

/** Changes the status and adds it to the history in one step. */
export function updateStatus(
  { societyId, flatId }: ComplaintScope,
  { id, from, to, byMembershipId, note, finishedAfter }: StatusUpdate,
  session: ClientSession,
): Promise<Complaint | null> {
  const now = new Date();
  const isFinished = FINISHED_STATUSES.includes(to);
  const update: UpdateQuery<Complaint> = {
    $set: { status: to, ...(isFinished && { finishedAt: now }) },
    ...(!isFinished && { $unset: { finishedAt: 1 } }),
    $push: { history: { status: to, byMembershipId, at: now, ...(note && { note }) } },
  };
  return ComplaintModel.findOneAndUpdate(
    {
      _id: id,
      societyId,
      ...(flatId && { flatId }),
      status: { $in: from },
      ...(finishedAfter && { finishedAt: { $gt: finishedAfter } }),
    },
    update,
    { returnDocument: 'after', session },
  )
    .lean<Complaint>()
    .exec();
}

/** Does nothing once the complaint is resolved or closed. */
export function setAssignee(
  societyId: string,
  id: string,
  assignee: string | null,
  session: ClientSession,
): Promise<Complaint | null> {
  return ComplaintModel.findOneAndUpdate(
    { _id: id, societyId, status: { $nin: FINISHED_STATUSES } },
    assignee ? { $set: { assignee } } : { $unset: { assignee: 1 } },
    { returnDocument: 'after', session },
  )
    .lean<Complaint>()
    .exec();
}

export async function insertComment(input: {
  societyId: string;
  complaintId: string;
  authorMembershipId: string;
  body: string;
}): Promise<ComplaintComment> {
  return (await ComplaintCommentModel.create(input)).toObject<ComplaintComment>();
}

/** Newest first. */
export function findComments(
  societyId: string,
  complaintId: string,
  { cursor, limit }: CursorQuery,
): Promise<ComplaintComment[]> {
  return ComplaintCommentModel.find({
    societyId,
    complaintId,
    ...(cursor && { _id: { $lt: cursor } }),
  })
    .sort({ _id: -1 })
    .limit(limit)
    .lean<ComplaintComment[]>()
    .exec();
}
