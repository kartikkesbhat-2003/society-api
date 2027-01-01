import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as usersService from './users.service';
import type { UpdateProfileBody } from './users.validation';

export async function getMe(req: Request, res: Response): Promise<void> {
  sendData(res, await usersService.getProfile(getAuth(req).userId));
}

export async function patchMe(
  req: Request<ParamsDictionary, unknown, UpdateProfileBody>,
  res: Response,
): Promise<void> {
  const { userId } = getAuth(req);
  sendData(res, await usersService.updateProfile(userId, req.body, getRequestMeta(req)));
}
