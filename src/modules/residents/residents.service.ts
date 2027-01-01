import { notFound } from '../../utils/AppError';
import { transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import { setResidentType } from '../memberships/memberships.repository';
import { addMember, listMembers, removeMember } from '../memberships/memberships.service';
import type { MembershipContext, ResidentType } from '../memberships/memberships.types';
import type { PageQuery } from '../../utils/validation';
import type { AddResidentBody } from './residents.validation';

export const listResidents = (ctx: MembershipContext, query: PageQuery) =>
  listMembers(ctx.societyId, 'RESIDENT', query);

export const addResident = (ctx: MembershipContext, body: AddResidentBody, meta: RequestMeta) =>
  addMember({
    ...body,
    actorUserId: ctx.userId,
    societyId: ctx.societyId,
    role: 'RESIDENT',
    meta,
  });

export async function changeResidentType(
  ctx: MembershipContext,
  id: string,
  residentType: ResidentType,
  meta: RequestMeta,
): Promise<void> {
  await transact(async (session) => {
    if (!(await setResidentType(ctx.societyId, id, residentType, session))) {
      throw notFound('Resident not found.');
    }
    await recordAudit(
      {
        action: 'membership.updated',
        actorUserId: ctx.userId,
        societyId: ctx.societyId,
        entityType: 'membership',
        entityId: id,
        changes: { residentType },
        meta,
      },
      session,
    );
  });
}

export const removeResident = (ctx: MembershipContext, id: string, meta: RequestMeta) =>
  removeMember(ctx.userId, id, { societyId: ctx.societyId, role: 'RESIDENT' }, meta);
