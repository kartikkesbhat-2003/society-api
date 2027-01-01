import type { Request, Response } from 'express';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as noticesService from './notices.service';
import {
  noticeQuerySchema,
  type CreateNoticeBody,
  type UpdateNoticeBody,
} from './notices.validation';

type IdParam = { id: string };

export async function getNotices(req: Request, res: Response): Promise<void> {
  const query = noticeQuerySchema.parse(req.query);
  const { items, ...meta } = await noticesService.listNotices(getContext(req), query);
  res.status(200).json({ success: true, data: items, meta });
}

export async function getNotice(req: Request<IdParam>, res: Response): Promise<void> {
  sendData(res, await noticesService.getNotice(getContext(req), req.params.id));
}

export async function postRead(req: Request<IdParam>, res: Response): Promise<void> {
  await noticesService.markRead(getContext(req), req.params.id);
  sendData(res, null);
}

export async function postNotice(
  req: Request<Record<string, string>, unknown, CreateNoticeBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await noticesService.createNotice(getContext(req), req.body, meta), 201);
}

export async function patchNotice(
  req: Request<IdParam, unknown, UpdateNoticeBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const meta = getRequestMeta(req);
  sendData(res, await noticesService.updateNotice(getContext(req), id, req.body, meta));
}

export async function postPublish(req: Request<IdParam>, res: Response): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await noticesService.publishNotice(getContext(req), req.params.id, meta));
}

export async function deleteNotice(req: Request<IdParam>, res: Response): Promise<void> {
  await noticesService.removeNotice(getContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}
