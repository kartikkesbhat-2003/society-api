import { model, Schema } from 'mongoose';
import { DAY } from '../../config/constants';
import { SESSION_CLIENTS } from '../auth/auth.types';
import {
  DEVICE_PLATFORMS,
  NOTIFICATION_TYPES,
  PUSH_STATUSES,
  type Device,
  type Notification,
  type PushTicket,
} from './notifications.types';

const notificationSchema = new Schema<Notification>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    client: { type: String, enum: SESSION_CLIENTS, required: true },
    societyId: { type: Schema.Types.ObjectId, required: true },
    membershipId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
    readAt: { type: Date },
    pushStatus: { type: String, enum: PUSH_STATUSES, required: true },
    pushAttempts: { type: Number, required: true, default: 0 },
    pushClaimId: { type: Schema.Types.ObjectId },
    pushLockedUntil: { type: Date },
    pushBefore: { type: Date, required: true },
  },
  { timestamps: true },
);
notificationSchema.index({ userId: 1, client: 1, _id: -1 });
notificationSchema.index({ userId: 1, client: 1, readAt: 1 });
notificationSchema.index({ pushStatus: 1, _id: 1 });
notificationSchema.index({ pushClaimId: 1 }, { sparse: true });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: (90 * DAY) / 1000 });

export const NotificationModel = model('Notification', notificationSchema, 'notifications');

const deviceSchema = new Schema<Device>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    sessionId: { type: Schema.Types.ObjectId, required: true },
    client: { type: String, enum: SESSION_CLIENTS, required: true },
    pushToken: { type: String, required: true, unique: true },
    platform: { type: String, enum: DEVICE_PLATFORMS, required: true },
  },
  { timestamps: true },
);
deviceSchema.index({ userId: 1 });

export const DeviceModel = model('Device', deviceSchema, 'devices');

const pushTicketSchema = new Schema<PushTicket>(
  { _id: { type: String, required: true }, pushToken: { type: String, required: true } },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
// Expo keeps receipts for a day.
pushTicketSchema.index({ createdAt: 1 }, { expireAfterSeconds: DAY / 1000 });

export const PushTicketModel = model('PushTicket', pushTicketSchema, 'pushTickets');
