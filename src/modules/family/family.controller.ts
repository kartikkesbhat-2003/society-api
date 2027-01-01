import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getFlatContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import type { AddPersonBody } from '../guards/guards.validation';
import * as familyService from './family.service';

export async function getFamily(req: Request, res: Response): Promise<void> {
  sendData(res, await familyService.listFlatMembers(getFlatContext(req)));
}

export async function postFamilyMember(
  req: Request<ParamsDictionary, unknown, AddPersonBody>,
  res: Response,
): Promise<void> {
  const added = await familyService.addFamilyMember(
    getFlatContext(req),
    req.body,
    getRequestMeta(req),
  );
  sendData(res, added, 201);
}

export async function deleteFamilyMember(
  req: Request<{ id: string }>,
  res: Response,
): Promise<void> {
  await familyService.removeFamilyMember(getFlatContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}
