import { DAY, MINUTE } from '../../config/constants';
import { logger } from '../../config/logger';
import { emit, rooms } from '../../sockets/events';
import { toCursorPage, type CursorPage, type CursorQuery } from '../../utils/validation';
import type { AuthContext, SessionClient } from '../auth/auth.types';
import type { Recipient } from '../memberships/memberships.repository';
import type { Role } from '../memberships/memberships.types';
import * as notificationsRepository from './notifications.repository';
import type { Notification, NotificationType } from './notifications.types';
import type { NotificationView, RegisterDeviceBody } from './notifications.validation';
import { deliverPushes } from './push.service';

const CLIENT_OF_ROLE: Record<Role, SessionClient> = {
  RESIDENT: 'RESIDENT',
  GUARD: 'GUARD',
  SOCIETY_ADMIN: 'DASHBOARD',
};

interface NotifyInput {
  societyId: string;
  recipients: Recipient[];
  type: NotificationType;
  title: string;
  body: string;
  entityId: string;
  /** How long the message stays useful. */
  pushTtlMs?: number;
}

/**
 * Tells people about something that has already been saved. A failure here is logged, because it
 * must not make the finished action look as if it failed.
 */
export const notify = (input: NotifyInput) => notifyBatch([input]);

/** For many different messages at once, such as one for each flat. */
export async function notifyBatch(inputs: NotifyInput[]): Promise<void> {
  const items = inputs.flatMap(({ recipients, pushTtlMs = DAY, ...content }) =>
    recipients.map(({ userId, membershipId, role }) => ({
      ...content,
      userId,
      membershipId,
      client: CLIENT_OF_ROLE[role],
      // The dashboard shows notifications but does not receive push messages.
      pushStatus: role === 'SOCIETY_ADMIN' ? ('NONE' as const) : ('PENDING' as const),
      pushBefore: new Date(Date.now() + Math.max(pushTtlMs, MINUTE)),
    })),
  );
  if (items.length === 0) return;
  try {
    await notificationsRepository.insertNotifications(items);
    emit(
      items.map(({ userId }) => rooms.user(userId)),
      'notification.created',
    );
  } catch (error) {
    logger.error({ err: error, type: inputs[0]?.type }, 'Notification failed');
    return;
  }
  // Not awaited, so that a slow push service does not slow down the request. The job retries.
  deliverPushes().catch((error: unknown) => {
    logger.error({ err: error }, 'Push delivery failed');
  });
}

const toView = (item: Notification): NotificationView => ({
  id: item._id.toString(),
  type: item.type,
  title: item.title,
  body: item.body,
  entityId: item.entityId.toString(),
  membershipId: item.membershipId.toString(),
  isRead: item.readAt !== undefined,
  createdAt: item.createdAt.toISOString(),
});

export async function listNotifications(
  auth: AuthContext,
  query: CursorQuery,
): Promise<CursorPage<NotificationView> & { unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    notificationsRepository.findNotifications(auth, { ...query, limit: query.limit + 1 }),
    notificationsRepository.countUnread(auth),
  ]);
  return { ...toCursorPage(rows, query.limit, toView), unreadCount };
}

export const markRead = (auth: AuthContext, id?: string) =>
  notificationsRepository.markRead(auth, id);

export const registerDevice = (auth: AuthContext, body: RegisterDeviceBody) =>
  notificationsRepository.saveDevice(auth, body);
