import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as societiesService from './societies.service';
import type { UpdateSocietyBody } from './societies.validation';

export async function getSociety(req: Request, res: Response): Promise<void> {
  sendData(res, await societiesService.getSociety(getContext(req).societyId));
}

export async function patchSociety(
  req: Request<ParamsDictionary, unknown, UpdateSocietyBody>,
  res: Response,
): Promise<void> {
  sendData(
    res,
    await societiesService.updateSociety(getContext(req), req.body, getRequestMeta(req)),
  );
}

export async function getLookup(req: Request<{ code: string }>, res: Response): Promise<void> {
  sendData(res, await societiesService.lookupSociety(req.params.code));
}

export async function getLookupFlats(
  req: Request<{ code: string; id: string }>,
  res: Response,
): Promise<void> {
  sendData(res, await societiesService.lookupFlats(req.params.code, req.params.id));
}
