import type { Request, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendData, sendPage } from '../../utils/response';
import * as flatsService from './flats.service';
import {
  flatQuerySchema,
  type BulkFlatsBody,
  type FlatBody,
  type UpdateFlatBody,
} from './flats.validation';

export async function getFlats(req: Request, res: Response): Promise<void> {
  const query = flatQuerySchema.parse(req.query);
  sendPage(res, await flatsService.listFlats(getContext(req), query), query);
}

export async function postFlat(
  req: Request<ParamsDictionary, unknown, FlatBody>,
  res: Response,
): Promise<void> {
  const flat = await flatsService.createFlat(getContext(req), req.body, getRequestMeta(req));
  sendData(res, flat, 201);
}

export async function postBulkFlats(
  req: Request<ParamsDictionary, unknown, BulkFlatsBody>,
  res: Response,
): Promise<void> {
  const result = await flatsService.createFlatsInBulk(
    getContext(req),
    req.body,
    getRequestMeta(req),
  );
  sendData(res, result, 201);
}

export async function patchFlat(
  req: Request<{ id: string }, unknown, UpdateFlatBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  sendData(res, await flatsService.updateFlat(getContext(req), id, req.body, getRequestMeta(req)));
}

export async function deleteFlat(req: Request<{ id: string }>, res: Response): Promise<void> {
  await flatsService.deleteFlat(getContext(req), req.params.id, getRequestMeta(req));
  sendData(res, null);
}
