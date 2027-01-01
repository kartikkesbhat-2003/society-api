import type { ClientSession, PipelineStage } from 'mongoose';
import { containsText, lookupFlat, lookupOne, toObjectId } from '../../utils/mongo';
import { VisitModel } from './visits.model';
import type { DecisionChannel, Visit, VisitRow, VisitStatus, VisitType } from './visits.types';

export interface NewVisit {
  id: string;
  societyId: string;
  flatId: string;
  gateId: string;
  type: VisitType;
  name: string;
  phone?: string | undefined;
  vehicleNumber?: string | undefined;
  photoKey?: string | undefined;
  createdBy: string;
  idempotencyKey: string;
  status: 'PENDING' | 'INSIDE';
  callPromptAt?: Date;
  expiresAt?: Date;
  entryAt?: Date;
  passcodeId?: string;
  decision?: { byMembershipId: string; via: DecisionChannel; at: Date };
}

export async function insertVisit(
  { id, phone, vehicleNumber, photoKey, ...rest }: NewVisit,
  session: ClientSession,
): Promise<void> {
  await VisitModel.create(
    [
      {
        ...rest,
        _id: id,
        ...(phone && { phone }),
        ...(vehicleNumber && { vehicleNumber }),
        ...(photoKey && { photoKey }),
      },
    ],
    { session },
  );
}

export async function findVisitIdByKey(
  societyId: string,
  createdBy: string,
  idempotencyKey: string,
): Promise<string | null> {
  const visit = await VisitModel.exists({ societyId, createdBy, idempotencyKey });
  return visit?._id.toString() ?? null;
}

export interface VisitFilter {
  societyId: string;
  flatId?: string | undefined;
  status?: VisitStatus[] | undefined;
  type?: VisitType | undefined;
  from?: string | undefined;
  to?: string | undefined;
  search?: string | undefined;
}

function toMatch({ societyId, flatId, status, type, from, to, search }: VisitFilter) {
  const text = search && containsText(search);
  return {
    societyId: toObjectId(societyId),
    ...(flatId && { flatId: toObjectId(flatId) }),
    ...(status && { status: { $in: status } }),
    ...(type && { type }),
    ...((from ?? to) && {
      createdAt: { ...(from && { $gte: new Date(from) }), ...(to && { $lt: new Date(to) }) },
    }),
    ...(text && { $or: [{ name: text }, { phone: text }, { vehicleNumber: text }] }),
  };
}

const joinDetails: PipelineStage[] = [
  ...lookupFlat,
  ...lookupOne('gates', 'gateId', 'gate'),
  ...lookupOne('memberships', 'decision.byMembershipId', 'deciderMembership'),
  ...lookupOne('users', 'deciderMembership.userId', 'decider'),
];

export function findVisits(
  filter: VisitFilter,
  { cursor, limit }: { cursor?: string | undefined; limit: number },
): Promise<VisitRow[]> {
  return VisitModel.aggregate<VisitRow>([
    { $match: { ...toMatch(filter), ...(cursor && { _id: { $lt: toObjectId(cursor) } }) } },
    { $sort: { _id: -1 } },
    { $limit: limit },
    ...joinDetails,
  ]);
}

export async function findVisit(
  societyId: string,
  id: string,
  flatId?: string,
): Promise<VisitRow | null> {
  const [visit] = await VisitModel.aggregate<VisitRow>([
    {
      $match: {
        _id: toObjectId(id),
        societyId: toObjectId(societyId),
        ...(flatId && { flatId: toObjectId(flatId) }),
      },
    },
    ...joinDetails,
  ]);
  return visit ?? null;
}

export interface VisitTransition {
  societyId: string;
  id: string;
  flatId?: string | undefined;
  type?: VisitType | undefined;
  from: VisitStatus[];
  to: VisitStatus;
  /** Refuses a request or an approval that has run out. */
  mustBeValid?: boolean;
  set?: Partial<Pick<Visit, 'entryAt' | 'exitAt' | 'collectedAt' | 'expiresAt'>> & {
    decision?: { byMembershipId: string; via: DecisionChannel; at: Date };
  };
}

/**
 * The only way a visit changes status. It is a single atomic operation, so when two people answer
 * at the same moment, exactly one of them gets the visit back.
 */
export function transitionVisit(input: VisitTransition): Promise<Visit | null> {
  const { societyId, id, flatId, type, from, to, mustBeValid, set } = input;
  return VisitModel.findOneAndUpdate(
    {
      _id: id,
      societyId,
      status: { $in: from },
      ...(flatId && { flatId }),
      ...(type && { type }),
      ...(mustBeValid && { expiresAt: { $gt: new Date() } }),
    },
    { $set: { ...set, status: to } },
    { returnDocument: 'after' },
  )
    .lean<Visit>()
    .exec();
}

/** Marks one unanswered visit as prompted. Null when none is waiting. */
export function claimCallPrompt(): Promise<Visit | null> {
  const now = new Date();
  return VisitModel.findOneAndUpdate(
    { status: 'PENDING', callPromptAt: { $lte: now }, callPromptedAt: null },
    { $set: { callPromptedAt: now } },
    { returnDocument: 'after' },
  )
    .lean<Visit>()
    .exec();
}

export function expireNextVisit(): Promise<Visit | null> {
  return VisitModel.findOneAndUpdate(
    { status: { $in: ['PENDING', 'APPROVED'] }, expiresAt: { $lte: new Date() } },
    { $set: { status: 'EXPIRED' } },
    { returnDocument: 'after' },
  )
    .lean<Visit>()
    .exec();
}

export interface VisitCount {
  _id: { type: VisitType; status: VisitStatus };
  count: number;
}

export function countVisits(filter: VisitFilter): Promise<VisitCount[]> {
  return VisitModel.aggregate<VisitCount>([
    { $match: toMatch(filter) },
    { $group: { _id: { type: '$type', status: '$status' }, count: { $sum: 1 } } },
  ]);
}
