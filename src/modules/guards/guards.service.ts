import { notFound } from '../../utils/AppError';
import type { RequestMeta } from '../../utils/requestMeta';
import type { PageQuery } from '../../utils/validation';
import * as authRepository from '../auth/auth.repository';
import { findActiveGate } from '../gates/gates.repository';
import { toGateView } from '../gates/gates.service';
import type { GateView } from '../gates/gates.validation';
import { addMember, listMembers, removeMember } from '../memberships/memberships.service';
import type { MembershipContext } from '../memberships/memberships.types';
import type { AddPersonBody } from './guards.validation';

export const listGuards = (ctx: MembershipContext, query: PageQuery) =>
  listMembers(ctx.societyId, 'GUARD', query);

export const addGuard = (ctx: MembershipContext, body: AddPersonBody, meta: RequestMeta) =>
  addMember({ ...body, actorUserId: ctx.userId, societyId: ctx.societyId, role: 'GUARD', meta });

export const removeGuard = (ctx: MembershipContext, id: string, meta: RequestMeta) =>
  removeMember(ctx.userId, id, { societyId: ctx.societyId, role: 'GUARD' }, meta);

/** Null when no gate was chosen, or when the chosen one was closed or belongs elsewhere. */
export async function getMyGate(
  ctx: MembershipContext,
  sessionId: string,
): Promise<GateView | null> {
  const session = await authRepository.findActiveSession(sessionId);
  if (!session?.gateId) return null;
  const gate = await findActiveGate(ctx.societyId, session.gateId.toString());
  return gate && toGateView(gate);
}

export async function chooseGate(
  ctx: MembershipContext,
  sessionId: string,
  gateId: string,
): Promise<GateView> {
  const gate = await findActiveGate(ctx.societyId, gateId);
  if (!gate) throw notFound('Gate not found.');
  await authRepository.setSessionGate(sessionId, gateId);
  return toGateView(gate);
}
