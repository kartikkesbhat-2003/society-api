import type { Types } from 'mongoose';
import type { SessionClient } from '../auth/auth.types';

export const NOTIFICATION_TYPES = [
  'VISIT_REQUEST',
  'VISIT_DECIDED',
  'VISIT_NO_RESPONSE',
  'GUEST_ARRIVED',
  'EMERGENCY',
  'JOIN_REQUESTED',
  'JOIN_DECIDED',
  'FAMILY_ADDED',
  'NOTICE_PUBLISHED',
  'COMPLAINT_RAISED',
  'COMPLAINT_UPDATED',
  'COMPLAINT_COMMENT',
  'BILL_ISSUED',
  'BILL_VOIDED',
  'PAYMENT_RECEIVED',
  'PAYMENT_REVIEW',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const PUSH_STATUSES = ['NONE', 'PENDING', 'SENT', 'FAILED'] as const;
export type PushStatus = (typeof PUSH_STATUSES)[number];

export interface Notification {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /** The app it belongs to. One person can be a guard in one app and a resident in another. */
  client: SessionClient;
  societyId: Types.ObjectId;
  membershipId: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  /** The visit, alert, membership, notice, complaint or bill it is about. */
  entityId: Types.ObjectId;
  readAt?: Date;
  pushStatus: PushStatus;
  pushAttempts: number;
  /** Set while an instance is sending it. */
  pushClaimId?: Types.ObjectId;
  pushLockedUntil?: Date;
  /** After this time a push would only confuse, so it is not sent. */
  pushBefore: Date;
  createdAt: Date;
}

export const DEVICE_PLATFORMS = ['ios', 'android'] as const;

export interface Device {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  sessionId: Types.ObjectId;
  client: SessionClient;
  pushToken: string;
  platform: (typeof DEVICE_PLATFORMS)[number];
}

/** Kept until Expo reports whether the phone received the message. */
export interface PushTicket {
  _id: string;
  pushToken: string;
  createdAt: Date;
}
