import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getAuth } from '../../middlewares/authenticate';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData, sendPage } from '../../utils/response';
import { pageQuerySchema } from '../../utils/validation';
import * as guardsService from './guards.service';
import type { AddPersonBody, ChooseGateBody } from './guards.validation';

export async function getGuards(req: Request, res: Response): Promise<void> {
  const query = pageQuerySchema.parse(req.query);
  sendPage(res, await guardsService.listGuards(getContext(req), query), query);
}

export async function postGuard(
  req: Request<ParamsDictionary, unknown, AddPersonBody>,
  res: Response,
): Promise<void> {
  const added = await guardsService.addGuard(getContext(req), req.body, getRequestMeta(req));
  sendData(res, added, 201);
}

export async function deleteGuard(req: Request<{ id: string }>, res: Response): Promise<void> {
  await guardsService.removeGuard(getContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}

export async function getMyGate(req: Request, res: Response): Promise<void> {
  sendData(res, await guardsService.getMyGate(getContext(req), getAuth(req).sessionId));
}

export async function putMyGate(
  req: Request<ParamsDictionary, unknown, ChooseGateBody>,
  res: Response,
): Promise<void> {
  const { sessionId } = getAuth(req);
  sendData(res, await guardsService.chooseGate(getContext(req), sessionId, req.body.gateId));
}
