import type { Request, Response } from 'express';
import { getContext } from '../../middlewares/membership';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData } from '../../utils/response';
import * as billsService from './bills.service';
import { billQuerySchema, type VoidBody } from './bills.validation';

export async function getBills(req: Request, res: Response): Promise<void> {
  const query = billQuerySchema.parse(req.query);
  const { items, nextCursor } = await billsService.listBills(getContext(req), query);
  sendCursorPage(res, items, nextCursor);
}

export async function getBill(req: Request<{ id: string }>, res: Response): Promise<void> {
  sendData(res, await billsService.getBill(getContext(req), req.params.id));
}

export async function postVoid(
  req: Request<{ id: string }, unknown, VoidBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const { reason } = req.body;
  sendData(res, await billsService.voidBill(getContext(req), id, reason, getRequestMeta(req)));
}
