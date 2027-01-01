import { conflict, notFound } from '../../utils/AppError';
import { transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import type { Page } from '../../utils/response';
import { recordAudit } from '../audit/audit.service';
import { hasBills } from '../bills/bills.repository';
import * as membershipsRepository from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import * as towersRepository from '../towers/towers.repository';
import * as flatsRepository from './flats.repository';
import type { Flat } from './flats.types';
import type {
  BulkFlatsBody,
  BulkFlatsResult,
  FlatBody,
  FlatQuery,
  FlatView,
  UpdateFlatBody,
} from './flats.validation';

const numberTaken = () => conflict('NUMBER_TAKEN', 'This flat number already exists in the tower.');
const flatNotFound = () => notFound('Flat not found.');

function toView(flat: Flat, residentCount: number): FlatView {
  return {
    id: flat._id.toString(),
    towerId: flat.towerId.toString(),
    number: flat.number,
    floor: flat.floor,
    areaSqft: flat.areaSqft ?? null,
    residentCount,
  };
}

const auditBase = (ctx: MembershipContext, id: string, meta: RequestMeta) => ({
  actorUserId: ctx.userId,
  societyId: ctx.societyId,
  entityType: 'flat',
  entityId: id,
  meta,
});

export async function listFlats(ctx: MembershipContext, query: FlatQuery): Promise<Page<FlatView>> {
  const { items, total } = await flatsRepository.findFlats(ctx.societyId, query);
  const counts = await membershipsRepository.countResidentsByFlat(
    ctx.societyId,
    items.map((flat) => flat._id),
  );
  return { items: items.map((f) => toView(f, counts.get(f._id.toString()) ?? 0)), total };
}

export function createFlat(
  ctx: MembershipContext,
  body: FlatBody,
  meta: RequestMeta,
): Promise<{ id: string }> {
  const { towerId, ...flat } = body;
  return transact(async (session) => {
    if (!(await towersRepository.lockTower(ctx.societyId, towerId, session))) {
      throw notFound('Tower not found.');
    }
    const [id = ''] = await flatsRepository.insertFlats(ctx.societyId, towerId, [flat], session);
    await recordAudit(
      { ...auditBase(ctx, id, meta), action: 'flat.created', changes: body },
      session,
    );
    return { id };
  }, numberTaken());
}

/** Floor 12, third flat becomes "1203". */
export function planFlats(body: BulkFlatsBody): Omit<FlatBody, 'towerId'>[] {
  const { fromFloor, toFloor, flatsPerFloor, areaSqft } = body;
  const flats: Omit<FlatBody, 'towerId'>[] = [];
  for (let floor = fromFloor; floor <= toFloor; floor += 1) {
    for (let unit = 1; unit <= flatsPerFloor; unit += 1) {
      const number = `${floor}${String(unit).padStart(2, '0')}`;
      flats.push({ number, floor, ...(areaSqft !== undefined && { areaSqft }) });
    }
  }
  return flats;
}

export function createFlatsInBulk(
  ctx: MembershipContext,
  body: BulkFlatsBody,
  meta: RequestMeta,
): Promise<BulkFlatsResult> {
  const { towerId } = body;
  const planned = planFlats(body);
  return transact(async (session) => {
    if (!(await towersRepository.lockTower(ctx.societyId, towerId, session))) {
      throw notFound('Tower not found.');
    }
    const existing = await flatsRepository.findFlatsOfTower(ctx.societyId, towerId);
    const taken = new Set(existing.map((flat) => flat.number));
    const missing = planned.filter((flat) => !taken.has(flat.number));
    if (missing.length > 0) {
      await flatsRepository.insertFlats(ctx.societyId, towerId, missing, session);
    }
    const result = { created: missing.length, skipped: planned.length - missing.length };
    await recordAudit(
      {
        ...auditBase(ctx, towerId, meta),
        entityType: 'tower',
        action: 'flat.bulk_created',
        changes: result,
      },
      session,
    );
    return result;
  }, numberTaken());
}

export async function updateFlat(
  ctx: MembershipContext,
  id: string,
  body: UpdateFlatBody,
  meta: RequestMeta,
): Promise<FlatView> {
  const flat = await transact(async (session) => {
    const updated = await flatsRepository.updateFlat(ctx.societyId, id, body, session);
    if (!updated) throw flatNotFound();
    await recordAudit(
      { ...auditBase(ctx, id, meta), action: 'flat.updated', changes: body },
      session,
    );
    return updated;
  }, numberTaken());
  const counts = await membershipsRepository.countResidentsByFlat(ctx.societyId, [flat._id]);
  return toView(flat, counts.get(id) ?? 0);
}

export async function deleteFlat(
  ctx: MembershipContext,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await transact(async (session) => {
    if (await membershipsRepository.isFlatInUse(ctx.societyId, id, session)) {
      throw conflict('FLAT_IN_USE', 'Remove its residents and join requests first.');
    }
    if (await hasBills(ctx.societyId, id, session)) {
      throw conflict('FLAT_HAS_BILLS', 'A flat that has been billed cannot be deleted.');
    }
    if (!(await flatsRepository.deleteFlat(ctx.societyId, id, session))) throw flatNotFound();
    await recordAudit({ ...auditBase(ctx, id, meta), action: 'flat.deleted' }, session);
  });
}
