import { conflict, notFound } from '../../utils/AppError';
import { transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import type { MembershipContext } from '../memberships/memberships.types';
import * as chargeHeadsRepository from './chargeHeads.repository';
import type { ChargeHead } from './chargeHeads.types';
import type {
  ChargeHeadView,
  CreateChargeHeadBody,
  UpdateChargeHeadBody,
} from './chargeHeads.validation';

const nameTaken = () => conflict('CHARGE_EXISTS', 'There is already a charge with this name.');

const toView = ({ _id, name, method, amountPaise, isActive }: ChargeHead): ChargeHeadView => ({
  id: _id.toString(),
  name,
  method,
  amountPaise,
  isActive,
});

export async function listChargeHeads({ societyId }: MembershipContext): Promise<ChargeHeadView[]> {
  return (await chargeHeadsRepository.findChargeHeads(societyId)).map(toView);
}

export function createChargeHead(
  { societyId, userId }: MembershipContext,
  body: CreateChargeHeadBody,
  meta: RequestMeta,
): Promise<ChargeHeadView> {
  return transact(async (session) => {
    const created = await chargeHeadsRepository.insertChargeHead(societyId, body, session);
    await recordAudit(
      {
        action: 'charge_head.created',
        actorUserId: userId,
        societyId,
        entityType: 'chargeHead',
        entityId: created._id.toString(),
        changes: body,
        meta,
      },
      session,
    );
    return toView(created);
  }, nameTaken());
}

/** Bills that have been issued keep the old name and amount. */
export function updateChargeHead(
  { societyId, userId }: MembershipContext,
  id: string,
  body: UpdateChargeHeadBody,
  meta: RequestMeta,
): Promise<ChargeHeadView> {
  return transact(async (session) => {
    const updated = await chargeHeadsRepository.updateChargeHead(societyId, id, body, session);
    if (!updated) throw notFound('Charge not found.');
    await recordAudit(
      {
        action: 'charge_head.updated',
        actorUserId: userId,
        societyId,
        entityType: 'chargeHead',
        entityId: id,
        changes: body,
        meta,
      },
      session,
    );
    return toView(updated);
  }, nameTaken());
}
