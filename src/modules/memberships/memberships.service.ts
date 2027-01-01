import { Types } from 'mongoose';
import { conflict, forbidden, notFound } from '../../utils/AppError';
import { toFlatRef, transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import type { Page } from '../../utils/response';
import type { PageQuery } from '../../utils/validation';
import { disconnectRoom, emit, rooms } from '../../sockets/events';
import { recordAudit } from '../audit/audit.service';
import type { AuditAction } from '../audit/audit.types';
import * as flatsRepository from '../flats/flats.repository';
import { notify } from '../notifications/notifications.service';
import * as societiesRepository from '../societies/societies.repository';
import * as usersRepository from '../users/users.repository';
import * as membershipsRepository from './memberships.repository';
import type { NotificationType } from '../notifications/notifications.types';
import type {
  Membership,
  MembershipContext,
  MembershipStatus,
  MemberRow,
  MyMembershipRow,
  ResidentType,
  Role,
} from './memberships.types';
import type { JoinRequestBody, MemberView, MyMembershipView } from './memberships.validation';

const MAX_PENDING_REQUESTS = 5;

function toMemberView(row: MemberRow): MemberView {
  return {
    id: row._id.toString(),
    name: row.user.name ?? null,
    phone: row.user.phone,
    status: row.status,
    residentType: row.residentType ?? null,
    flat: toFlatRef(row),
    createdAt: row.createdAt.toISOString(),
  };
}

function toMyMembershipView(row: MyMembershipRow): MyMembershipView {
  return {
    id: row._id.toString(),
    role: row.role,
    status: row.status,
    residentType: row.residentType ?? null,
    society: {
      id: row.societyId.toString(),
      name: row.society.name,
      isActive: row.society.status === 'ACTIVE',
    },
    flat: toFlatRef(row),
    decisionNote: row.decisionNote ?? null,
  };
}

/** The single place where a request gains access to a society. */
export async function resolveMembershipContext(
  userId: string,
  membershipId: string,
): Promise<MembershipContext> {
  const invalid = () =>
    forbidden('MEMBERSHIP_INVALID', 'You no longer have access to this society or flat.');
  if (!Types.ObjectId.isValid(membershipId)) throw invalid();
  const membership = await membershipsRepository.findActiveMembership(membershipId, userId);
  if (!membership) throw invalid();
  const societyId = membership.societyId.toString();
  const society = await societiesRepository.findSocietyById(societyId);
  if (society?.status !== 'ACTIVE') {
    throw forbidden('SOCIETY_INACTIVE', 'This society is not active. Contact its administrator.');
  }
  return {
    userId,
    membershipId,
    societyId,
    role: membership.role,
    ...(membership.flatId && { flatId: membership.flatId.toString() }),
    ...(membership.residentType && { residentType: membership.residentType }),
  };
}

export async function listMyMemberships(userId: string): Promise<MyMembershipView[]> {
  return (await membershipsRepository.findMyMemberships(userId)).map(toMyMembershipView);
}

export async function listMembers(
  societyId: string,
  role: Role,
  query: PageQuery,
  options: { status?: MembershipStatus; flatId?: string } = {},
): Promise<Page<MemberView>> {
  const { status = 'ACTIVE', flatId } = options;
  const searchFlatIds =
    query.search && role === 'RESIDENT'
      ? await flatsRepository.findFlatIdsByNumber(societyId, query.search)
      : [];
  const { items, total } = await membershipsRepository.findMembers({
    ...query,
    societyId,
    role,
    status,
    searchFlatIds,
    ...(flatId && { flatId }),
  });
  return { items: items.map(toMemberView), total };
}

export interface AddMemberInput {
  actorUserId: string;
  societyId: string;
  role: Role;
  phone: string;
  name: string;
  flatId?: string;
  residentType?: ResidentType;
  meta?: RequestMeta;
}

/** Adds someone directly, without a join request. Creates their user account if needed. */
export async function addMember(input: AddMemberInput): Promise<{ id: string }> {
  const { actorUserId, societyId, role, phone, name, flatId, residentType, meta } = input;
  const user = await usersRepository.findOrCreateUserByPhone(phone);
  const userId = user._id.toString();
  if (!user.name) await usersRepository.setNameIfMissing(userId, name);

  const added = await transact(
    async (session) => {
      if (flatId && !(await flatsRepository.lockFlat(societyId, flatId, session))) {
        throw notFound('Flat not found.');
      }
      const membership = {
        userId,
        societyId,
        role,
        flatId,
        residentType,
        status: 'ACTIVE' as const,
        decidedBy: actorUserId,
      };
      const saved =
        (await membershipsRepository.activatePending(membership, session)) ??
        (await membershipsRepository.insertMembership(membership, session));
      const id = saved._id.toString();
      await recordAudit(
        {
          action: 'membership.added',
          actorUserId,
          societyId,
          entityType: 'membership',
          entityId: id,
          changes: { role, ...(flatId && { flatId }), ...(residentType && { residentType }) },
          ...(meta && { meta }),
        },
        session,
      );
      return { id };
    },
    conflict('ALREADY_MEMBER', 'This person has already been added.'),
  );
  emit([rooms.user(userId)], 'membership.changed');
  return added;
}

/** Shown to admins in the dashboard. */
export async function notifyAdmins(
  societyId: string,
  content: { type: NotificationType; title: string; body: string; entityId: string },
): Promise<void> {
  const recipients = await membershipsRepository.findRecipients(societyId, {
    role: 'SOCIETY_ADMIN',
  });
  await notify({ ...content, societyId, recipients });
}

export async function requestToJoin(
  userId: string,
  body: JoinRequestBody,
  meta: RequestMeta,
): Promise<{ id: string }> {
  const { flatId, residentType } = body;
  const society = await societiesRepository.findActiveSocietyByCode(body.societyCode.toUpperCase());
  if (!society) throw notFound('Society not found.');
  const societyId = society._id.toString();

  const request = await transact(
    async (session) => {
      if (!(await flatsRepository.lockFlat(societyId, flatId, session))) {
        throw notFound('Flat not found.');
      }
      const pending = await membershipsRepository.countPendingForUser(userId, session);
      if (pending >= MAX_PENDING_REQUESTS) {
        throw conflict('TOO_MANY_REQUESTS', 'Wait for a decision on your other requests first.');
      }
      await membershipsRepository.dismissRejections(userId, flatId, session);
      const created = await membershipsRepository.insertMembership(
        { userId, societyId, role: 'RESIDENT', flatId, residentType, status: 'PENDING' },
        session,
      );
      const id = created._id.toString();
      await recordAudit(
        {
          action: 'membership.requested',
          actorUserId: userId,
          societyId,
          entityType: 'membership',
          entityId: id,
          changes: { flatId, residentType },
          meta,
        },
        session,
      );
      return { id };
    },
    conflict('REQUEST_EXISTS', 'You have already joined or asked to join this flat.'),
  );
  await notifyAdmins(societyId, {
    type: 'JOIN_REQUESTED',
    title: 'New join request',
    body: 'A resident is waiting for your approval.',
    entityId: request.id,
  });
  return request;
}

interface ChangeStatusInput extends membershipsRepository.TransitionInput {
  action: AuditAction;
  actorUserId: string;
  notFoundMessage: string;
  meta: RequestMeta;
}

async function changeStatus(input: ChangeStatusInput): Promise<Membership> {
  const { action, actorUserId, notFoundMessage, meta, ...transition } = input;
  const changed = await transact(async (session) => {
    const membership = await membershipsRepository.transitionMembership(transition, session);
    if (!membership) throw notFound(notFoundMessage);
    await recordAudit(
      {
        action,
        actorUserId,
        societyId: membership.societyId.toString(),
        entityType: 'membership',
        entityId: transition.id,
        meta,
      },
      session,
    );
    return membership;
  });
  if (changed.status === 'REMOVED') disconnectRoom(rooms.membership(transition.id));
  emit([rooms.user(changed.userId.toString())], 'membership.changed');
  return changed;
}

/** Also used to clear a rejected request from the user's list. */
export async function withdrawRequest(
  userId: string,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await changeStatus({
    id,
    from: ['PENDING', 'REJECTED'],
    to: 'REMOVED',
    scope: { userId },
    action: 'membership.withdrawn',
    actorUserId: userId,
    notFoundMessage: 'This request can no longer be withdrawn.',
    meta,
  });
}

export async function decideRequest(
  ctx: MembershipContext,
  id: string,
  decision: { approve: boolean; note?: string | undefined },
  meta: RequestMeta,
): Promise<void> {
  const membership = await changeStatus({
    id,
    from: ['PENDING'],
    to: decision.approve ? 'ACTIVE' : 'REJECTED',
    scope: { societyId: ctx.societyId, role: 'RESIDENT' },
    decidedBy: ctx.userId,
    note: decision.note,
    action: decision.approve ? 'membership.approved' : 'membership.rejected',
    actorUserId: ctx.userId,
    notFoundMessage: 'This request has already been decided or withdrawn.',
    meta,
  });
  await notify({
    societyId: ctx.societyId,
    recipients: [{ userId: membership.userId.toString(), membershipId: id, role: 'RESIDENT' }],
    type: 'JOIN_DECIDED',
    title: decision.approve ? 'You can now use the app' : 'Join request not approved',
    body: decision.approve
      ? 'Your society approved your request.'
      : (decision.note ?? 'Contact your society office for details.'),
    entityId: id,
  });
}

export async function removeMember(
  actorUserId: string,
  id: string,
  scope: { societyId: string; role: Role; flatId?: string; residentType?: ResidentType },
  meta: RequestMeta,
): Promise<void> {
  await changeStatus({
    id,
    from: ['ACTIVE'],
    to: 'REMOVED',
    scope,
    decidedBy: actorUserId,
    action: 'membership.removed',
    actorUserId,
    notFoundMessage: 'This person is not a current member.',
    meta,
  });
}
