import { randomInt } from 'node:crypto';
import { DAY } from '../../config/constants';
import { conflict, notFound } from '../../utils/AppError';
import { isDuplicateKey, transact } from '../../utils/mongo';
import type { RequestMeta } from '../../utils/requestMeta';
import type { Page } from '../../utils/response';
import type { PageQuery } from '../../utils/validation';
import { findAuditLogs } from '../audit/audit.repository';
import { disconnectRoom, rooms } from '../../sockets/events';
import { recordAudit } from '../audit/audit.service';
import { countUsersActiveSince } from '../auth/auth.repository';
import type { AddPersonBody } from '../guards/guards.validation';
import { countActiveMembers } from '../memberships/memberships.repository';
import { addMember, listMembers, removeMember } from '../memberships/memberships.service';
import * as societiesRepository from '../societies/societies.repository';
import { getSociety, withCounts } from '../societies/societies.service';
import type { Society } from '../societies/societies.types';
import type { CreateSocietyBody, SocietyWithCounts } from '../societies/societies.validation';
import { findUsersByIds } from '../users/users.repository';
import type { AuditEntry, AuditQuery, SocietyDetail, Usage } from './platform.validation';

/** Leaves out characters that are easily confused, such as 0/O and 1/I. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const MAX_ADMINS = 50;

const randomCode = () =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(
    '',
  );

async function insertWithUniqueCode(body: CreateSocietyBody, attempts = 5): Promise<Society> {
  try {
    return await societiesRepository.insertSociety({ ...body, code: randomCode() });
  } catch (error) {
    if (isDuplicateKey(error) && attempts > 1) return insertWithUniqueCode(body, attempts - 1);
    throw error;
  }
}

export async function listSocieties(query: PageQuery): Promise<Page<SocietyWithCounts>> {
  const { items, total } = await societiesRepository.findSocieties(query);
  return { items: await withCounts(items), total };
}

export async function getSocietyDetail(id: string): Promise<SocietyDetail> {
  const society = await getSociety(id);
  const admins = await listMembers(id, 'SOCIETY_ADMIN', { page: 1, limit: MAX_ADMINS });
  return { ...society, admins: admins.items };
}

export async function createSociety(
  actorUserId: string,
  body: CreateSocietyBody,
  meta: RequestMeta,
): Promise<SocietyDetail> {
  const society = await insertWithUniqueCode(body);
  const id = society._id.toString();
  await recordAudit({
    action: 'society.created',
    actorUserId,
    societyId: id,
    entityType: 'society',
    entityId: id,
    changes: { name: body.name },
    meta,
  });
  return getSocietyDetail(id);
}

/** Deactivation blocks everyone in the society on their next request. No data is deleted. */
export async function setSocietyActive(
  actorUserId: string,
  id: string,
  isActive: boolean,
  meta: RequestMeta,
): Promise<SocietyDetail> {
  await transact(async (session) => {
    const status = isActive ? 'ACTIVE' : 'INACTIVE';
    if (!(await societiesRepository.setSocietyStatus(id, status, session))) {
      throw conflict('STATUS_UNCHANGED', `This society is already ${status.toLowerCase()}.`);
    }
    await recordAudit(
      {
        action: isActive ? 'society.activated' : 'society.deactivated',
        actorUserId,
        societyId: id,
        entityType: 'society',
        entityId: id,
        meta,
      },
      session,
    );
  });
  if (!isActive) disconnectRoom(rooms.society(id));
  return getSocietyDetail(id);
}

export async function assignAdmin(
  actorUserId: string,
  societyId: string,
  body: AddPersonBody,
  meta: RequestMeta,
): Promise<{ id: string }> {
  if (!(await societiesRepository.findSocietyById(societyId))) throw notFound('Society not found.');
  return addMember({ ...body, actorUserId, societyId, role: 'SOCIETY_ADMIN', meta });
}

export const removeAdmin = (
  actorUserId: string,
  societyId: string,
  membershipId: string,
  meta: RequestMeta,
) => removeMember(actorUserId, membershipId, { societyId, role: 'SOCIETY_ADMIN' }, meta);

export async function getUsage(): Promise<Usage> {
  const [activeSocieties, inactiveSocieties, residents, guards, activeUsersLast30Days] =
    await Promise.all([
      societiesRepository.countSocieties('ACTIVE'),
      societiesRepository.countSocieties('INACTIVE'),
      countActiveMembers('RESIDENT'),
      countActiveMembers('GUARD'),
      countUsersActiveSince(new Date(Date.now() - 30 * DAY)),
    ]);
  return { activeSocieties, inactiveSocieties, residents, guards, activeUsersLast30Days };
}

export async function listAuditLogs(
  query: AuditQuery,
): Promise<{ items: AuditEntry[]; nextCursor: string | null }> {
  const { limit } = query;
  // One extra row shows whether there is another page.
  const rows = await findAuditLogs({ ...query, limit: limit + 1 });
  const visible = rows.slice(0, limit);
  const actorIds = visible.flatMap((row) => (row.actorUserId ? [row.actorUserId.toString()] : []));
  const users = await findUsersByIds([...new Set(actorIds)]);
  const actors = new Map(users.map((user) => [user._id.toString(), user]));
  const items = visible.map((row): AuditEntry => {
    const actor = row.actorUserId && actors.get(row.actorUserId.toString());
    return {
      id: row._id.toString(),
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId.toString(),
      societyId: row.societyId?.toString() ?? null,
      actor: actor ? { name: actor.name ?? null, phone: actor.phone } : null,
      changes: row.changes ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  });
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null };
}
