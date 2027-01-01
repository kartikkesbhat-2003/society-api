import { conflict, forbidden } from '../../utils/AppError';
import type { RequestMeta } from '../../utils/requestMeta';
import type { AddPersonBody } from '../guards/guards.validation';
import {
  addMember,
  listMembers,
  notifyAdmins,
  removeMember,
} from '../memberships/memberships.service';
import type { MembershipContext } from '../memberships/memberships.types';
import type { MemberView } from '../memberships/memberships.validation';

/** Also the most that are ever returned, so the list needs no paging. */
const MAX_PEOPLE_PER_FLAT = 20;

type FlatContext = MembershipContext & { flatId: string };

function assertCanManage(ctx: FlatContext): void {
  if (ctx.residentType === 'FAMILY') {
    throw forbidden('PRIMARY_ONLY', 'Only the owner or tenant can manage family members.');
  }
}

/** Everyone in the flat, so family members can see who else has access. */
export async function listFlatMembers(ctx: FlatContext): Promise<MemberView[]> {
  const page = { page: 1, limit: MAX_PEOPLE_PER_FLAT };
  return (await listMembers(ctx.societyId, 'RESIDENT', page, { flatId: ctx.flatId })).items;
}

export async function addFamilyMember(
  ctx: FlatContext,
  body: AddPersonBody,
  meta: RequestMeta,
): Promise<{ id: string }> {
  assertCanManage(ctx);
  if ((await listFlatMembers(ctx)).length >= MAX_PEOPLE_PER_FLAT) {
    throw conflict('FLAT_FULL', `A flat can have at most ${MAX_PEOPLE_PER_FLAT} people.`);
  }
  const added = await addMember({
    ...body,
    actorUserId: ctx.userId,
    societyId: ctx.societyId,
    role: 'RESIDENT',
    flatId: ctx.flatId,
    residentType: 'FAMILY',
    meta,
  });
  await notifyAdmins(ctx.societyId, {
    type: 'FAMILY_ADDED',
    title: 'Family member added',
    body: `${body.name} was added to a flat by its resident.`,
    entityId: added.id,
  });
  return added;
}

export async function removeFamilyMember(
  ctx: FlatContext,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  assertCanManage(ctx);
  const { societyId, flatId } = ctx;
  await removeMember(
    ctx.userId,
    id,
    { societyId, flatId, role: 'RESIDENT', residentType: 'FAMILY' },
    meta,
  );
}
