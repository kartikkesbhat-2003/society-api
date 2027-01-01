import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as importsService from './imports.service';

export async function postImport(
  req: Request<ParamsDictionary, unknown, string>,
  res: Response,
): Promise<void> {
  const job = await importsService.startImport(getContext(req), req.body, getRequestMeta(req));
  sendData(res, job, 202);
}

export async function getImport(req: Request<{ id: string }>, res: Response): Promise<void> {
  sendData(res, await importsService.getImport(getContext(req), req.params.id));
}
