import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as deletionService from './accountDeletion.service';
import type { RequestDeletionBody } from './accountDeletion.validation';

export async function getRequest(req: Request, res: Response): Promise<void> {
  sendData(res, await deletionService.getDeletionRequest(getAuth(req).userId));
}

export async function postRequest(
  req: Request<ParamsDictionary, unknown, RequestDeletionBody>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  const view = await deletionService.requestDeletion(userId, req.body.reason, getRequestMeta(req));
  sendData(res, view, 201);
}

export async function deleteRequest(req: Request, res: Response): Promise<void> {
  await deletionService.cancelDeletion(getAuth(req).userId, getRequestMeta(req));
  sendData(res, null);
}
