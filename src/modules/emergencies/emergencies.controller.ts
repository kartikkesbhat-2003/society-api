import type { Request, RequestHandler, Response } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData } from '../../utils/response';
import * as emergenciesService from './emergencies.service';
import { alertQuerySchema, type RaiseAlertBody } from './emergencies.validation';

export async function postAlert(
  req: Request<ParamsDictionary, unknown, RaiseAlertBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await emergenciesService.raiseAlert(getContext(req), req.body, meta), 201);
}

export async function getAlerts(req: Request, res: Response): Promise<void> {
  const query = alertQuerySchema.parse(req.query);
  const { items, nextCursor } = await emergenciesService.listAlerts(getContext(req), query);
  sendCursorPage(res, items, nextCursor);
}

export const postResponse =
  (step: emergenciesService.AlertStep): RequestHandler<{ id: string }> =>
  async (req, res) => {
    const { id } = req.params;
    const meta = getRequestMeta(req);
    sendData(res, await emergenciesService.respondToAlert(getContext(req), id, step, meta));
  };
