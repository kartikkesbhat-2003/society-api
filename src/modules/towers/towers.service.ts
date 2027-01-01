import { conflict, notFound } from '../../utils/AppError';
import { transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import * as flatsRepository from '../flats/flats.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import * as towersRepository from './towers.repository';
import type { TowerView } from './towers.validation';

const nameTaken = () => conflict('NAME_TAKEN', 'A tower with this name already exists.');
const towerNotFound = () => notFound('Tower not found.');

const auditBase = (ctx: MembershipContext, id: string, meta: RequestMeta) => ({
  actorUserId: ctx.userId,
  societyId: ctx.societyId,
  entityType: 'tower',
  entityId: id,
  meta,
});

export async function listTowers(ctx: MembershipContext): Promise<TowerView[]> {
  const [towers, counts] = await Promise.all([
    towersRepository.findTowers(ctx.societyId),
    flatsRepository.countFlatsByTower(ctx.societyId),
  ]);
  return towers.map(({ _id, name }) => {
    const id = _id.toString();
    return { id, name, flatCount: counts.get(id) ?? 0 };
  });
}

export function createTower(
  ctx: MembershipContext,
  name: string,
  meta: RequestMeta,
): Promise<TowerView> {
  return transact(async (session) => {
    const tower = await towersRepository.insertTower(ctx.societyId, name, session);
    const id = tower._id.toString();
    const base = auditBase(ctx, id, meta);
    await recordAudit({ ...base, action: 'tower.created', changes: { name } }, session);
    return { id, name, flatCount: 0 };
  }, nameTaken());
}

export async function renameTower(
  ctx: MembershipContext,
  id: string,
  name: string,
  meta: RequestMeta,
): Promise<TowerView> {
  return transact(async (session) => {
    if (!(await towersRepository.renameTower(ctx.societyId, id, name, session))) {
      throw towerNotFound();
    }
    const base = auditBase(ctx, id, meta);
    await recordAudit({ ...base, action: 'tower.updated', changes: { name } }, session);
    const flatCount = await flatsRepository.countFlatsInTower(ctx.societyId, id, session);
    return { id, name, flatCount };
  }, nameTaken());
}

export async function deleteTower(
  ctx: MembershipContext,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await transact(async (session) => {
    if ((await flatsRepository.countFlatsInTower(ctx.societyId, id, session)) > 0) {
      throw conflict('TOWER_IN_USE', 'Delete the flats in this tower first.');
    }
    if (!(await towersRepository.deleteTower(ctx.societyId, id, session))) throw towerNotFound();
    await recordAudit({ ...auditBase(ctx, id, meta), action: 'tower.deleted' }, session);
  });
}
