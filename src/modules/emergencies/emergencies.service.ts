import { MINUTE } from '../../config/constants';
import { emit, rooms } from '../../sockets/events';
import { notFound, tooManyRequests } from '../../utils/AppError';
import { toFlatRef } from '../../utils/mongo';
import { hitRateLimit } from '../../utils/rateLimitStore';
import type { RequestMeta } from '../../utils/requestMeta';
import { toCursorPage, type CursorPage } from '../../utils/validation';
import { recordAudit } from '../audit/audit.service';
import { findRecipients } from '../memberships/memberships.repository';
import type { MembershipContext } from '../memberships/memberships.types';
import { notify } from '../notifications/notifications.service';
import * as emergenciesRepository from './emergencies.repository';
import type { EmergencyRow, EmergencyType } from './emergencies.types';
import type { AlertQuery, AlertView, RaiseAlertBody } from './emergencies.validation';

/** Generous, because a real emergency may need more than one alert. */
const ALERTS_PER_10_MINUTES = 5;

const TITLES: Record<EmergencyType, string> = {
  MEDICAL: 'Medical emergency',
  FIRE: 'Fire',
  SECURITY: 'Security emergency',
  OTHER: 'Emergency',
};
const STEPS = {
  acknowledge: { from: ['ACTIVE'], to: 'ACKNOWLEDGED', action: 'emergency.acknowledged' },
  resolve: { from: ['ACTIVE', 'ACKNOWLEDGED'], to: 'RESOLVED', action: 'emergency.resolved' },
} as const;
export type AlertStep = keyof typeof STEPS;

function toView(row: EmergencyRow): AlertView {
  const { acknowledged, resolved, raiser } = row;
  return {
    id: row._id.toString(),
    type: row.type,
    status: row.status,
    note: row.note ?? null,
    flat: toFlatRef(row),
    raisedBy: { name: raiser?.name ?? null, phone: raiser?.phone ?? '' },
    acknowledged: acknowledged
      ? { byName: row.acknowledger?.name ?? null, at: acknowledged.at.toISOString() }
      : null,
    resolved: resolved
      ? { byName: row.resolver?.name ?? null, at: resolved.at.toISOString() }
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

async function getAlert(ctx: MembershipContext, id: string): Promise<AlertView> {
  const { societyId, flatId } = ctx;
  const [row] = await emergenciesRepository.findAlerts({ societyId, flatId, id, limit: 1 });
  if (!row) throw notFound('Alert not found.');
  return toView(row);
}

export async function raiseAlert(
  ctx: MembershipContext,
  { type, note }: RaiseAlertBody,
  meta: RequestMeta,
): Promise<AlertView> {
  const { societyId, flatId, userId } = ctx;
  const { count, retryAfterSeconds } = await hitRateLimit(`emergency:${userId}`, 10 * MINUTE);
  if (count > ALERTS_PER_10_MINUTES) throw tooManyRequests(retryAfterSeconds);

  const id = await emergenciesRepository.insertAlert({
    societyId,
    type,
    raisedBy: userId,
    ...(flatId && { flatId }),
    ...(note && { note }),
  });
  emit([rooms.guards(societyId), rooms.admins(societyId)], 'emergency.raised', { alertId: id });

  const [alert, guards, admins] = await Promise.all([
    getAlert(ctx, id),
    findRecipients(societyId, { role: 'GUARD' }),
    findRecipients(societyId, { role: 'SOCIETY_ADMIN' }),
  ]);
  const place = alert.flat ? `Flat ${alert.flat.towerName} ${alert.flat.number}` : 'At the gate';
  await notify({
    societyId,
    recipients: [...guards, ...admins].filter((person) => person.userId !== userId),
    type: 'EMERGENCY',
    title: TITLES[type],
    body: note ? `${place}: ${note}` : place,
    entityId: id,
  });
  await recordAudit({
    action: 'emergency.raised',
    actorUserId: userId,
    societyId,
    entityType: 'emergencyAlert',
    entityId: id,
    changes: { type },
    meta,
  });
  return alert;
}

export async function listAlerts(
  { societyId, flatId }: MembershipContext,
  { open, cursor, limit }: AlertQuery,
): Promise<CursorPage<AlertView>> {
  const filter = { societyId, flatId, cursor, onlyOpen: open, limit: limit + 1 };
  return toCursorPage(await emergenciesRepository.findAlerts(filter), limit, toView);
}

export async function respondToAlert(
  ctx: MembershipContext,
  id: string,
  step: AlertStep,
  meta: RequestMeta,
): Promise<AlertView> {
  const { from, to, action } = STEPS[step];
  const { societyId, userId } = ctx;
  const alert = await emergenciesRepository.transitionAlert({
    societyId,
    id,
    from: [...from],
    to,
    byUserId: userId,
  });
  // When two people respond at once, the second simply sees the current state.
  if (alert) {
    const flat = alert.flatId ? [rooms.flat(alert.flatId.toString())] : [];
    const audience = [rooms.guards(societyId), rooms.admins(societyId), ...flat];
    emit(audience, 'emergency.updated', { alertId: id });
    await recordAudit({
      action,
      actorUserId: userId,
      societyId,
      entityType: 'emergencyAlert',
      entityId: id,
      meta,
    });
  }
  return getAlert(ctx, id);
}
