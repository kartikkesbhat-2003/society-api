import type { Request, Response } from 'express';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData } from '../../utils/response';
import { cursorQuerySchema } from '../../utils/validation';
import type { VoidBody } from '../bills/bills.validation';
import * as runsService from './billingRuns.service';
import type { CreateRunBody, PreviewRunBody } from './billingRuns.validation';

type NoParams = Record<string, string>;

export async function postPreview(
  req: Request<NoParams, unknown, PreviewRunBody>,
  res: Response,
): Promise<void> {
  sendData(res, await runsService.previewRun(getContext(req), req.body));
}

export async function getRuns(req: Request, res: Response): Promise<void> {
  const query = cursorQuerySchema.parse(req.query);
  const { items, nextCursor } = await runsService.listRuns(getContext(req), query);
  sendCursorPage(res, items, nextCursor);
}

export async function postRun(
  req: Request<NoParams, unknown, CreateRunBody>,
  res: Response,
): Promise<void> {
  const meta = getRequestMeta(req);
  sendData(res, await runsService.createRun(getContext(req), req.body, meta), 201);
}

export async function postVoid(
  req: Request<{ id: string }, unknown, VoidBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const { reason } = req.body;
  sendData(res, await runsService.voidRun(getContext(req), id, reason, getRequestMeta(req)));
}
