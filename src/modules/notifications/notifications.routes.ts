import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { authenticate } from '../../middlewares/authenticate';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorQuerySchema } from '../../utils/validation';
import * as controller from './notifications.controller';
import {
  notificationMetaSchema,
  notificationSchema,
  registerDeviceSchema,
} from './notifications.validation';

export const notificationsRouter = Router();

notificationsRouter.get('/notifications', authenticate, controller.getNotifications);
notificationsRouter.post('/notifications/read-all', authenticate, controller.readAllNotifications);
notificationsRouter.post(
  '/notifications/:id/read',
  validateIdParam,
  authenticate,
  controller.readNotification,
);
notificationsRouter.post(
  '/devices',
  authenticate,
  validateBody(registerDeviceSchema),
  controller.postDevice,
);

documentRoute({
  method: 'get',
  path: '/notifications',
  summary: 'List my notifications for the app I am signed in to',
  query: cursorQuerySchema,
  meta: notificationMetaSchema,
  response: z.array(registerSchema('Notification', notificationSchema)),
});
documentRoute({
  method: 'post',
  path: '/notifications/{id}/read',
  summary: 'Mark one notification as read',
  params: idParams,
  response: z.null(),
});
documentRoute({
  method: 'post',
  path: '/notifications/read-all',
  summary: 'Mark all notifications as read',
  response: z.null(),
});
documentRoute({
  method: 'post',
  path: '/devices',
  summary: 'Register this phone for push messages. Signing out removes it',
  body: registerDeviceSchema,
  response: z.null(),
});
