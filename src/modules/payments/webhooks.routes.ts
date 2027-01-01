import express, { Router, type Request, type Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { documentRoute } from '../../config/openapi';
import { notFound } from '../../utils/AppError';
import { sendData } from '../../utils/response';
import { handleRazorpayEvent } from './webhooks.service';

/** Registered before the JSON parser, because the signature covers the exact bytes. */
export const webhooksRouter = Router();

async function postRazorpayEvent(req: Request<{ societyId: string }>, res: Response) {
  const { societyId } = req.params;
  const body: unknown = req.body;
  if (!Types.ObjectId.isValid(societyId) || !Buffer.isBuffer(body)) throw notFound();
  await handleRazorpayEvent(societyId, body, {
    signature: req.get('X-Razorpay-Signature') ?? '',
    eventId: req.get('X-Razorpay-Event-Id'),
  });
  sendData(res, null);
}

webhooksRouter.post(
  '/webhooks/payments/:societyId',
  express.raw({ type: 'application/json', limit: '100kb' }),
  postRazorpayEvent,
);

documentRoute({
  method: 'post',
  path: '/webhooks/payments/{societyId}',
  summary: 'Called by Razorpay when a payment link changes. Checked by its signature',
  params: z.object({ societyId: z.string() }),
  isPublic: true,
  response: z.null(),
});
