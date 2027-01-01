import { MINUTE } from '../../config/constants';
import { logger } from '../../config/logger';
import { pushProvider } from '../../integrations/push';
import type { PushMessage } from '../../integrations/push/types';
import * as notificationsRepository from './notifications.repository';
import type { Device, Notification, NotificationType } from './notifications.types';

const BATCH = 200;
const LOCK_MS = MINUTE;
const MAX_ATTEMPTS = 5;
/** Expo needs some time before it can report on a message. */
const RECEIPT_DELAY_MS = 15 * MINUTE;

/** The apps create a sound channel for each of these on Android. */
const CHANNELS: Partial<Record<NotificationType, string>> = {
  VISIT_REQUEST: 'visitors',
  VISIT_NO_RESPONSE: 'visitors',
  EMERGENCY: 'emergency',
};

function toMessage(item: Notification, device: Device, now: number): PushMessage {
  return {
    to: device.pushToken,
    title: item.title,
    body: item.body,
    data: {
      type: item.type,
      entityId: item.entityId.toString(),
      membershipId: item.membershipId.toString(),
    },
    channelId: CHANNELS[item.type] ?? 'default',
    ttlSeconds: Math.max(1, Math.floor((item.pushBefore.getTime() - now) / 1000)),
    ...(item.type === 'VISIT_REQUEST' && { categoryId: 'visit-request' }),
  };
}

async function sendBatch(items: Notification[]): Promise<void> {
  const now = Date.now();
  const devices = await notificationsRepository.findDevices(items.map((item) => item.userId));
  const outgoing = items.flatMap((item) =>
    item.pushBefore.getTime() <= now
      ? []
      : devices
          .filter((d) => d.userId.equals(item.userId) && d.client === item.client)
          .map((device) => toMessage(item, device, now)),
  );
  const results = outgoing.length > 0 ? await pushProvider.send(outgoing) : [];

  const unregistered: string[] = [];
  const tickets: { _id: string; pushToken: string }[] = [];
  outgoing.forEach(({ to }, index) => {
    const result = results[index];
    if (result?.status === 'unregistered') unregistered.push(to);
    if (result?.status === 'sent' && result.ticketId) {
      tickets.push({ _id: result.ticketId, pushToken: to });
    }
    if (result?.status === 'failed') logger.warn({ reason: result.reason }, 'Push was refused');
  });
  await notificationsRepository.deleteDevices(unregistered);
  await notificationsRepository.insertTickets(tickets);
}

/** Sends waiting messages. If sending fails, they stay claimed and are retried after a minute. */
export async function deliverPushes(): Promise<void> {
  for (;;) {
    const items = await notificationsRepository.claimPendingPushes(BATCH, LOCK_MS);
    if (items.length === 0) return;
    const ids = items.map((item) => item._id);
    try {
      await sendBatch(items);
      await notificationsRepository.setPushStatus(ids, 'SENT');
    } catch (error) {
      logger.error({ err: error, count: items.length }, 'Push batch failed');
      const givenUp = items.filter((item) => item.pushAttempts >= MAX_ATTEMPTS);
      await notificationsRepository.setPushStatus(
        givenUp.map((item) => item._id),
        'FAILED',
      );
    }
  }
}

/** Forgets phones on which the app was removed. */
export async function checkPushReceipts(): Promise<void> {
  const readyBefore = new Date(Date.now() - RECEIPT_DELAY_MS);
  const tickets = await notificationsRepository.findTicketsBefore(readyBefore, 1000);
  if (tickets.length === 0) return;
  const ids = tickets.map((ticket) => ticket._id);
  const unregistered = new Set(await pushProvider.findUnregistered(ids));
  await notificationsRepository.deleteDevices(
    tickets.filter(({ _id }) => unregistered.has(_id)).map(({ pushToken }) => pushToken),
  );
  await notificationsRepository.deleteTickets(ids);
}
