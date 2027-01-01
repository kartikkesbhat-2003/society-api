import { notFound } from '../../utils/AppError';
import type { RequestMeta } from '../../utils/requestMeta';
import { recordAudit } from '../audit/audit.service';
import * as flatsRepository from '../flats/flats.repository';
import * as membershipsRepository from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import * as towersRepository from '../towers/towers.repository';
import * as societiesRepository from './societies.repository';
import type { Society } from './societies.types';
import type {
  FlatOption,
  SocietyCounts,
  SocietyLookup,
  SocietyView,
  SocietyWithCounts,
  UpdateSocietyBody,
} from './societies.validation';

const societyNotFound = () => notFound('Society not found.');

export function toSocietyView(society: Society): SocietyView {
  return {
    id: society._id.toString(),
    name: society.name,
    code: society.code,
    address: society.address,
    timezone: society.timezone,
    status: society.status,
    createdAt: society.createdAt.toISOString(),
  };
}

/** Counts for many societies in a fixed number of queries. */
export async function withCounts(societies: Society[]): Promise<SocietyWithCounts[]> {
  const ids = societies.map((society) => society._id);
  const [flats, members] = await Promise.all([
    flatsRepository.countFlatsBySociety(ids),
    membershipsRepository.countMembersBySociety(ids),
  ]);
  return societies.map((society) => {
    const id = society._id.toString();
    const count = (role: string, status: string) => members.get(`${id}:${role}:${status}`) ?? 0;
    const counts: SocietyCounts = {
      flats: flats.get(id) ?? 0,
      residents: count('RESIDENT', 'ACTIVE'),
      guards: count('GUARD', 'ACTIVE'),
      pendingRequests: count('RESIDENT', 'PENDING'),
    };
    return { ...toSocietyView(society), counts };
  });
}

export async function getSociety(societyId: string): Promise<SocietyWithCounts> {
  const society = await societiesRepository.findSocietyById(societyId);
  const [view] = society ? await withCounts([society]) : [];
  if (!view) throw societyNotFound();
  return view;
}

export async function updateSociety(
  actor: Pick<MembershipContext, 'userId' | 'societyId'>,
  body: UpdateSocietyBody,
  meta: RequestMeta,
): Promise<SocietyWithCounts> {
  const { userId, societyId } = actor;
  if (!(await societiesRepository.updateSociety(societyId, body))) throw societyNotFound();
  await recordAudit({
    action: 'society.updated',
    actorUserId: userId,
    societyId,
    entityType: 'society',
    entityId: societyId,
    changes: body,
    meta,
  });
  return getSociety(societyId);
}

async function findByCode(code: string): Promise<Society> {
  const society = await societiesRepository.findActiveSocietyByCode(code.trim().toUpperCase());
  if (!society) throw notFound('No society matches this code. Check it with your society office.');
  return society;
}

export async function lookupSociety(code: string): Promise<SocietyLookup> {
  const society = await findByCode(code);
  const id = society._id.toString();
  const towers = await towersRepository.findTowers(id);
  return {
    id,
    name: society.name,
    city: society.address.city,
    towers: towers.map((tower) => ({ id: tower._id.toString(), name: tower.name })),
  };
}

export async function lookupFlats(code: string, towerId: string): Promise<FlatOption[]> {
  const society = await findByCode(code);
  const flats = await flatsRepository.findFlatsOfTower(society._id.toString(), towerId);
  return flats.map((flat) => ({ id: flat._id.toString(), number: flat.number }));
}
