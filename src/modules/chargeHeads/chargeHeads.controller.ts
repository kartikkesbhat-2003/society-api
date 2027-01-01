import type { Request, Response } from 'express';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData } from '../../utils/response';
import * as chargeHeadsService from './chargeHeads.service';
import type { CreateChargeHeadBody, UpdateChargeHeadBody } from './chargeHeads.validation';

export async function getChargeHeads(req: Request, res: Response): Promise<void> {
  sendData(res, await chargeHeadsService.listChargeHeads(getContext(req)));
}

export async function postChargeHead(
  req: Request<Record<string, string>, unknown, CreateChargeHeadBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await chargeHeadsService.createChargeHead(getContext(req), req.body, meta), 201);
}

export async function patchChargeHead(
  req: Request<{ id: string }, unknown, UpdateChargeHeadBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const meta = getRequestMeta(req);
  sendData(res, await chargeHeadsService.updateChargeHead(getContext(req), id, req.body, meta));
}
