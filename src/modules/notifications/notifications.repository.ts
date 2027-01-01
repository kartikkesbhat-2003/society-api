import { Types, type ClientSession } from 'mongoose';
import { retryOnDuplicateKey, toObjectId } from '../../utils/mongo';
import type { CursorQuery } from '../../utils/validation';
import type { AuthContext, SessionClient } from '../auth/auth.types';
import { DeviceModel, NotificationModel, PushTicketModel } from './notifications.model';
import type { Device, Notification, NotificationType, PushTicket } from './notifications.types';
import type { RegisterDeviceBody } from './notifications.validation';

type Owner = Pick<AuthContext, 'userId' | 'client'>;

export interface NewNotification {
  userId: string;
  client: SessionClient;
  societyId: string;
  membershipId: string;
  type: NotificationType;
  title: string;
  body: string;
  entityId: string;
  pushStatus: 'NONE' | 'PENDING';
  pushBefore: Date;
}

export async function insertNotifications(items: NewNotification[]): Promise<void> {
  await NotificationModel.insertMany(items);
}

export function findNotifications(
  { userId, client }: Owner,
  { cursor, limit }: CursorQuery,
): Promise<Notification[]> {
  return NotificationModel.find({ userId, client, ...(cursor && { _id: { $lt: cursor } }) })
    .sort({ _id: -1 })
    .limit(limit)
    .lean<Notification[]>()
    .exec();
}

export function countUnread({ userId, client }: Owner): Promise<number> {
  return NotificationModel.countDocuments({ userId, client, readAt: null }).exec();
}

export async function markRead({ userId, client }: Owner, id?: string): Promise<void> {
  await NotificationModel.updateMany(
    { userId, client, readAt: null, ...(id && { _id: id }) },
    { $set: { readAt: new Date() } },
  );
}

// ---- Devices

/** A token identifies one app on one phone, so it always belongs to the latest person signed in. */
export async function saveDevice(
  { userId, sessionId, client }: AuthContext,
  { pushToken, platform }: RegisterDeviceBody,
): Promise<void> {
  await retryOnDuplicateKey(() =>
    DeviceModel.updateOne(
      { pushToken },
      { $set: { userId, sessionId, client, platform } },
      { upsert: true },
    ),
  );
}

/** Only devices that are still signed in. */
export function findDevices(userIds: Types.ObjectId[]): Promise<Device[]> {
  return DeviceModel.aggregate<Device>([
    { $match: { userId: { $in: userIds } } },
    { $lookup: { from: 'sessions', localField: 'sessionId', foreignField: '_id', as: 'session' } },
    { $match: { session: { $elemMatch: { revokedAt: null, expiresAt: { $gt: new Date() } } } } },
  ]);
}

export async function deleteDevices(pushTokens: string[]): Promise<void> {
  if (pushTokens.length > 0) await DeviceModel.deleteMany({ pushToken: { $in: pushTokens } });
}

// ---- Push delivery

/** Reserves waiting messages, so that two API instances never send the same one. */
export async function claimPendingPushes(limit: number, lockMs: number): Promise<Notification[]> {
  const now = new Date();
  const isFree = { pushStatus: 'PENDING' as const, pushLockedUntil: { $not: { $gt: now } } };
  const waiting = await NotificationModel.find(isFree, { _id: 1 })
    .sort({ _id: 1 })
    .limit(limit)
    .lean<Pick<Notification, '_id'>[]>()
    .exec();
  if (waiting.length === 0) return [];
  const pushClaimId = new Types.ObjectId();
  await NotificationModel.updateMany(
    { ...isFree, _id: { $in: waiting.map((item) => item._id) } },
    {
      $set: { pushClaimId, pushLockedUntil: new Date(now.getTime() + lockMs) },
      $inc: { pushAttempts: 1 },
    },
  );
  return NotificationModel.find({ pushClaimId }).lean<Notification[]>().exec();
}

export async function setPushStatus(
  ids: Types.ObjectId[],
  pushStatus: 'SENT' | 'FAILED',
): Promise<void> {
  if (ids.length > 0) {
    await NotificationModel.updateMany({ _id: { $in: ids } }, { $set: { pushStatus } });
  }
}

export async function insertTickets(tickets: Pick<PushTicket, '_id' | 'pushToken'>[]) {
  if (tickets.length > 0) await PushTicketModel.insertMany(tickets, { ordered: false });
}

export function findTicketsBefore(date: Date, limit: number): Promise<PushTicket[]> {
  return PushTicketModel.find({ createdAt: { $lte: date } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean<PushTicket[]>()
    .exec();
}

export async function deleteTickets(ids: string[]): Promise<void> {
  await PushTicketModel.deleteMany({ _id: { $in: ids } });
}

export async function deleteUserNotifications(
  userId: string,
  session: ClientSession,
): Promise<void> {
  const filter = { userId: toObjectId(userId) };
  await NotificationModel.deleteMany(filter, { session });
  await DeviceModel.deleteMany(filter, { session });
}
