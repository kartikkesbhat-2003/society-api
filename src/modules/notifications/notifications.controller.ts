import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { sendData } from '../../utils/response';
import { cursorQuerySchema } from '../../utils/validation';
import * as notificationsService from './notifications.service';
import type { RegisterDeviceBody } from './notifications.validation';

export async function getNotifications(req: Request, res: Response): Promise<void> {
  const query = cursorQuerySchema.parse(req.query);
  const { items, ...meta } = await notificationsService.listNotifications(getAuth(req), query);
  res.json({ success: true, data: items, meta });
}

export async function readNotification(req: Request<{ id: string }>, res: Response): Promise<void> {
  await notificationsService.markRead(getAuth(req), req.params.id);
  sendData(res, null);
}

export async function readAllNotifications(req: Request, res: Response): Promise<void> {
  await notificationsService.markRead(getAuth(req));
  sendData(res, null);
}

export async function postDevice(
  req: Request<ParamsDictionary, unknown, RegisterDeviceBody>,
  res: Response,
): Promise<void> {
  await notificationsService.registerDevice(getAuth(req), req.body);
  sendData(res, null);
}
