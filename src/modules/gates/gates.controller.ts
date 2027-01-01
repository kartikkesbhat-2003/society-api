import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as gatesService from './gates.service';
import type { CreateGateBody, UpdateGateBody } from './gates.validation';

export async function getGates(req: Request, res: Response): Promise<void> {
  sendData(res, await gatesService.listGates(getContext(req)));
}

export async function postGate(
  req: Request<ParamsDictionary, unknown, CreateGateBody>,
  res: Response,
): Promise<void> {
  const gate = await gatesService.createGate(getContext(req), req.body.name, getRequestMeta(req));
  sendData(res, gate, 201);
}

export async function patchGate(
  req: Request<{ id: string }, unknown, UpdateGateBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  sendData(res, await gatesService.updateGate(getContext(req), id, req.body, getRequestMeta(req)));
}

export async function deleteGate(req: Request<{ id: string }>, res: Response): Promise<void> {
  await gatesService.deleteGate(getContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}
