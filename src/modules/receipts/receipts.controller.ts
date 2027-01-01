import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { getContext } from '../../middlewares/membership';
import { sendData } from '../../utils/response';
import { signatureQuerySchema } from '../../utils/signedPath';
import { createReceiptPdf } from './receipts.pdf';
import * as receiptsService from './receipts.service';

export async function getReceipt(req: Request<{ id: string }>, res: Response): Promise<void> {
  sendData(res, await receiptsService.getReceipt(getContext(req), req.params.id));
}

export async function getReceiptPdf(req: Request<{ id: string }>, res: Response): Promise<void> {
  const signature = signatureQuerySchema.parse(req.query);
  const receipt = await receiptsService.getSignedReceipt(req.params.id, signature);
  const fileName = `${receipt.number.replaceAll('/', '-')}.pdf`;
  res.set('Cache-Control', 'private, no-store');
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `inline; filename="${fileName}"`);
  await pipeline(createReceiptPdf(receipt), res);
}
