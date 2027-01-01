import { conflict, notFound } from '../../utils/AppError';
import { transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import type { MembershipContext } from '../memberships/memberships.types';
import * as gatesRepository from './gates.repository';
import type { Gate } from './gates.types';
import type { GateView, UpdateGateBody } from './gates.validation';

const nameTaken = () => conflict('NAME_TAKEN', 'A gate with this name already exists.');
const gateNotFound = () => notFound('Gate not found.');

export const toGateView = ({ _id, name, isActive }: Gate): GateView => ({
  id: _id.toString(),
  name,
  isActive,
});

const auditBase = (ctx: MembershipContext, id: string, meta: RequestMeta) => ({
  actorUserId: ctx.userId,
  societyId: ctx.societyId,
  entityType: 'gate',
  entityId: id,
  meta,
});

/** Guards see only gates they can choose. */
export async function listGates(ctx: MembershipContext): Promise<GateView[]> {
  const gates = await gatesRepository.findGates(ctx.societyId, ctx.role === 'GUARD');
  return gates.map(toGateView);
}

export function createGate(
  ctx: MembershipContext,
  name: string,
  meta: RequestMeta,
): Promise<GateView> {
  return transact(async (session) => {
    const gate = toGateView(await gatesRepository.insertGate(ctx.societyId, name, session));
    const base = auditBase(ctx, gate.id, meta);
    await recordAudit({ ...base, action: 'gate.created', changes: { name } }, session);
    return gate;
  }, nameTaken());
}

export function updateGate(
  ctx: MembershipContext,
  id: string,
  body: UpdateGateBody,
  meta: RequestMeta,
): Promise<GateView> {
  return transact(async (session) => {
    const gate = await gatesRepository.updateGate(ctx.societyId, id, body, session);
    if (!gate) throw gateNotFound();
    const base = auditBase(ctx, id, meta);
    await recordAudit({ ...base, action: 'gate.updated', changes: body }, session);
    return toGateView(gate);
  }, nameTaken());
}

export async function deleteGate(
  ctx: MembershipContext,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await transact(async (session) => {
    if (!(await gatesRepository.deleteGate(ctx.societyId, id, session))) throw gateNotFound();
    await recordAudit({ ...auditBase(ctx, id, meta), action: 'gate.deleted' }, session);
  });
}
