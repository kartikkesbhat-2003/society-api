import { z } from 'zod';
import { cursorMetaSchema } from '../../utils/validation';
import { DEVICE_PLATFORMS, NOTIFICATION_TYPES } from './notifications.types';

export const notificationSchema = z.object({
  id: z.string(),
  type: z.enum(NOTIFICATION_TYPES),
  title: z.string(),
  body: z.string(),
  /** The visit, alert or membership it is about. */
  entityId: z.string(),
  /** The membership to switch to before opening it. */
  membershipId: z.string(),
  isRead: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type NotificationView = z.infer<typeof notificationSchema>;

export const notificationMetaSchema = cursorMetaSchema.extend({ unreadCount: z.number().int() });

export const registerDeviceSchema = z.object({
  pushToken: z
    .string()
    .max(200)
    .regex(/^Expo(nent)?PushToken\[.+\]$/, 'Invalid push token'),
  platform: z.enum(DEVICE_PLATFORMS),
});
export type RegisterDeviceBody = z.output<typeof registerDeviceSchema>;
