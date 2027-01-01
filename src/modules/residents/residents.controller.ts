import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData, sendPage } from '../../utils/response';
import { pageQuerySchema } from '../../utils/validation';
import * as residentsService from './residents.service';
import type { AddResidentBody, UpdateResidentBody } from './residents.validation';

export async function getResidents(req: Request, res: Response): Promise<void> {
  const query = pageQuerySchema.parse(req.query);
  sendPage(res, await residentsService.listResidents(getContext(req), query), query);
}

export async function postResident(
  req: Request<ParamsDictionary, unknown, AddResidentBody>,
  res: Response,
): Promise<void> {
  const added = await residentsService.addResident(getContext(req), req.body, getRequestMeta(req));
  sendData(res, added, 201);
}

export async function patchResident(
  req: Request<{ id: string }, unknown, UpdateResidentBody>,
  res: Response,
): Promise<void> {
  const { residentType } = req.body;
  const meta = getRequestMeta(req);
  await residentsService.changeResidentType(getContext(req), req.params.id, residentType, meta);
  sendData(res, null);
}

export async function deleteResident(req: Request<{ id: string }>, res: Response): Promise<void> {
  await residentsService.removeResident(getContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}
