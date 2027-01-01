import type { ClientSession, PipelineStage, Types } from 'mongoose';
import { containsText, lookupFlat, lookupOne, toObjectId } from '../../utils/mongo';
import type { Page } from '../../utils/response';
import { MembershipModel } from './memberships.model';
import type {
  Membership,
  MembershipStatus,
  MemberRow,
  MyMembershipRow,
  ResidentType,
  Role,
} from './memberships.types';

export interface NewMembership {
  userId: string;
  societyId: string;
  role: Role;
  status: 'PENDING' | 'ACTIVE';
  flatId?: string | undefined;
  residentType?: ResidentType | undefined;
  decidedBy?: string | undefined;
}

const lookupUser = lookupOne('users', 'userId', 'user');

export function findActiveMembership(id: string, userId: string): Promise<Membership | null> {
  return MembershipModel.findOne({ _id: id, userId, status: 'ACTIVE' }).lean<Membership>().exec();
}

export function findMyMemberships(userId: string): Promise<MyMembershipRow[]> {
  return MembershipModel.aggregate<MyMembershipRow>([
    {
      $match: {
        userId: toObjectId(userId),
        status: { $in: ['PENDING', 'ACTIVE', 'REJECTED'] },
      },
    },
    { $sort: { _id: 1 } },
    { $limit: 100 },
    ...lookupOne('societies', 'societyId', 'society'),
    ...lookupFlat,
  ]);
}

export interface Recipient {
  userId: string;
  membershipId: string;
  role: Role;
  /** Set for residents. */
  flatId?: string;
}

/** Everyone active in a role, or only in some flats. */
export async function findRecipients(
  societyId: string,
  { role, flatId, flatIds }: { role: Role; flatId?: string; flatIds?: Types.ObjectId[] },
): Promise<Recipient[]> {
  const members = await MembershipModel.find(
    {
      societyId,
      role,
      status: 'ACTIVE',
      ...(flatId && { flatId }),
      ...(flatIds && { flatId: { $in: flatIds } }),
    },
    { userId: 1, role: 1, flatId: 1 },
  )
    .lean<Pick<Membership, '_id' | 'userId' | 'role' | 'flatId'>[]>()
    .exec();
  return members.map(({ _id, userId, role, flatId }) => ({
    userId: userId.toString(),
    membershipId: _id.toString(),
    role,
    ...(flatId && { flatId: flatId.toString() }),
  }));
}

export interface Person {
  name?: string;
  role: Role;
}

/** The people behind these memberships, by membership ID. Includes those who have left. */
export async function findPeople(
  societyId: string,
  ids: Types.ObjectId[],
): Promise<Map<string, Person>> {
  const rows = await MembershipModel.aggregate<Membership & { user?: { name?: string } }>([
    { $match: { _id: { $in: ids }, societyId: toObjectId(societyId) } },
    ...lookupUser,
  ]);
  return new Map(
    rows.map(({ _id, role, user }) => [
      _id.toString(),
      { role, ...(user?.name && { name: user.name }) },
    ]),
  );
}

export async function isActiveMembership(societyId: string, id: string): Promise<boolean> {
  return (await MembershipModel.exists({ _id: id, societyId, status: 'ACTIVE' })) !== null;
}

export interface MemberFilter {
  societyId: string;
  role: Role;
  status: MembershipStatus;
  flatId?: string;
  search?: string | undefined;
  /** Flats whose number matches the search text. */
  searchFlatIds?: Types.ObjectId[];
  page: number;
  limit: number;
}

export async function findMembers(filter: MemberFilter): Promise<Page<MemberRow>> {
  const { societyId, role, status, flatId, search, searchFlatIds = [], page, limit } = filter;
  const match: PipelineStage = {
    $match: {
      societyId: toObjectId(societyId),
      role,
      status,
      ...(flatId && { flatId: toObjectId(flatId) }),
    },
  };
  // People are joined before paging only when their details are being searched.
  const searchStages: PipelineStage[] = search
    ? [
        ...lookupUser,
        {
          $match: {
            $or: [
              { 'user.name': containsText(search) },
              { 'user.phone': containsText(search) },
              { flatId: { $in: searchFlatIds } },
            ],
          },
        },
      ]
    : [];
  const [items, counted] = await Promise.all([
    MembershipModel.aggregate<MemberRow>([
      match,
      ...searchStages,
      { $sort: { _id: -1 } },
      { $skip: (page - 1) * limit },
      { $limit: limit },
      ...(search ? [] : lookupUser),
      ...lookupFlat,
    ]),
    MembershipModel.aggregate<{ total: number }>([match, ...searchStages, { $count: 'total' }]),
  ]);
  return { items, total: counted[0]?.total ?? 0 };
}

/** Turns a waiting join request into a membership when an admin adds the same person. */
export function activatePending(
  input: NewMembership,
  session: ClientSession,
): Promise<Membership | null> {
  const { userId, societyId, role, flatId, residentType, decidedBy } = input;
  return MembershipModel.findOneAndUpdate(
    { userId, societyId, role, flatId: flatId ?? null, status: 'PENDING' },
    {
      $set: {
        status: 'ACTIVE',
        decidedAt: new Date(),
        ...(decidedBy && { decidedBy }),
        ...(residentType && { residentType }),
      },
    },
    { returnDocument: 'after', session },
  )
    .lean<Membership>()
    .exec();
}

export async function insertMembership(
  input: NewMembership,
  session: ClientSession,
): Promise<Membership> {
  const { flatId, residentType, decidedBy, ...required } = input;
  const [created] = await MembershipModel.create(
    [
      {
        ...required,
        ...(flatId && { flatId }),
        ...(residentType && { residentType }),
        ...(decidedBy && { decidedBy, decidedAt: new Date() }),
      },
    ],
    { session },
  );
  if (!created) throw new Error('Membership was not created');
  return created.toObject<Membership>();
}

export interface TransitionInput {
  id: string;
  from: MembershipStatus[];
  to: MembershipStatus;
  /** Limits what may be changed. At least one of society or user is always given. */
  scope: ({ societyId: string } | { userId: string }) & {
    role?: Role;
    flatId?: string;
    residentType?: ResidentType;
  };
  decidedBy?: string;
  note?: string | undefined;
}

/** Changes status only from an expected one, so two admins cannot both decide a request. */
export function transitionMembership(
  { id, from, to, scope, decidedBy, note }: TransitionInput,
  session: ClientSession,
): Promise<Membership | null> {
  return MembershipModel.findOneAndUpdate(
    { ...scope, _id: id, status: { $in: from } },
    {
      $set: {
        status: to,
        ...(decidedBy && { decidedBy, decidedAt: new Date() }),
        ...(note && { decisionNote: note }),
      },
    },
    { returnDocument: 'after', session },
  )
    .lean<Membership>()
    .exec();
}

export function setResidentType(
  societyId: string,
  id: string,
  residentType: ResidentType,
  session: ClientSession,
): Promise<Membership | null> {
  return MembershipModel.findOneAndUpdate(
    { _id: id, societyId, role: 'RESIDENT', status: 'ACTIVE' },
    { $set: { residentType } },
    { returnDocument: 'after', session },
  )
    .lean<Membership>()
    .exec();
}

export async function dismissRejections(
  userId: string,
  flatId: string,
  session: ClientSession,
): Promise<void> {
  await MembershipModel.updateMany(
    { userId, flatId, status: 'REJECTED' },
    { $set: { status: 'REMOVED' } },
    { session },
  );
}

export function countPendingForUser(userId: string, session: ClientSession): Promise<number> {
  return MembershipModel.countDocuments({ userId, status: 'PENDING' }).session(session).exec();
}

export async function isFlatInUse(
  societyId: string,
  flatId: string,
  session: ClientSession,
): Promise<boolean> {
  const found = await MembershipModel.exists({
    societyId,
    flatId,
    status: { $in: ['PENDING', 'ACTIVE'] },
  }).session(session);
  return found !== null;
}

export async function countResidentsByFlat(
  societyId: string,
  flatIds: Types.ObjectId[],
): Promise<Map<string, number>> {
  const rows = await MembershipModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { societyId: toObjectId(societyId), flatId: { $in: flatIds }, status: 'ACTIVE' } },
    { $group: { _id: '$flatId', count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [row._id.toString(), row.count]));
}

/** Keys have the form "societyId:role:status". */
export async function countMembersBySociety(ids: Types.ObjectId[]): Promise<Map<string, number>> {
  const rows = await MembershipModel.aggregate<{
    _id: { societyId: Types.ObjectId; role: Role; status: MembershipStatus };
    count: number;
  }>([
    { $match: { societyId: { $in: ids }, status: { $in: ['PENDING', 'ACTIVE'] } } },
    {
      $group: {
        _id: { societyId: '$societyId', role: '$role', status: '$status' },
        count: { $sum: 1 },
      },
    },
  ]);
  return new Map(
    rows.map(({ _id, count }) => [`${_id.societyId.toString()}:${_id.role}:${_id.status}`, count]),
  );
}

export function countActiveMembers(role: Role): Promise<number> {
  return MembershipModel.countDocuments({ role, status: 'ACTIVE' }).exec();
}

export async function removeUserMemberships(userId: string, session: ClientSession): Promise<void> {
  await MembershipModel.updateMany(
    { userId, status: { $ne: 'REMOVED' } },
    { $set: { status: 'REMOVED' } },
    { session },
  );
}
