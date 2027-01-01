import type { Request, Response } from 'express';
import { getContext, getFlatContext } from '../../middlewares/membership';
import { getIdempotencyKey } from '../../utils/idempotency';
import { getRequestMeta } from '../../utils/requestMeta';
import { sendCursorPage, sendData } from '../../utils/response';
import * as paymentsService from './payments.service';
import {
  paymentQuerySchema,
  type OfflinePaymentBody,
  type ResolvePaymentBody,
  type ReversePaymentBody,
} from './payments.validation';

type IdParams = { id: string };

export async function getPayments(req: Request, res: Response): Promise<void> {
  const query = paymentQuerySchema.parse(req.query);
  const { items, nextCursor } = await paymentsService.listPayments(getContext(req), query);
  sendCursorPage(res, items, nextCursor);
}

export async function getPayment(req: Request<IdParams>, res: Response): Promise<void> {
  sendData(res, await paymentsService.getPayment(getContext(req), req.params.id));
}

export async function postPayment(req: Request<IdParams>, res: Response): Promise<void> {
  sendData(res, await paymentsService.startPayment(getFlatContext(req), req.params.id), 201);
}

export async function postRefresh(req: Request<IdParams>, res: Response): Promise<void> {
  sendData(res, await paymentsService.refreshPayment(getContext(req), req.params.id));
}

export async function postOfflinePayment(
  req: Request<IdParams, unknown, OfflinePaymentBody>,
  res: Response,
): Promise<void> {
  const payment = await paymentsService.recordOfflinePayment(
    getContext(req),
    req.params.id,
    req.body,
    getIdempotencyKey(req),
    getRequestMeta(req),
  );
  sendData(res, payment, 201);
}

export async function postReverse(
  req: Request<IdParams, unknown, ReversePaymentBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const meta = getRequestMeta(req);
  sendData(res, await paymentsService.reversePayment(getContext(req), id, req.body.reason, meta));
}

export async function postResolve(
  req: Request<IdParams, unknown, ResolvePaymentBody>,
  res: Response,
): Promise<void> {
  const { id } = req.params;
  const meta = getRequestMeta(req);
  sendData(res, await paymentsService.resolvePayment(getContext(req), id, req.body, meta));
}
