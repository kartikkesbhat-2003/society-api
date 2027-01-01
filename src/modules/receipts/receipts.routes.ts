import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateIdParam } from '../../middlewares/validate';
import { signatureQuerySchema } from '../../utils/signedPath';
import * as controller from './receipts.controller';
import { receiptSchema } from './receipts.validation';

export const receiptsRouter = Router();

receiptsRouter.get(
  '/receipts/:id',
  validateIdParam,
  requireRole('RESIDENT', 'SOCIETY_ADMIN'),
  controller.getReceipt,
);
receiptsRouter.get('/receipts/:id/pdf', validateIdParam, controller.getReceiptPdf);

documentRoute({
  method: 'get',
  path: '/receipts/{id}',
  summary: 'Get a receipt with a link to its PDF',
  params: idParams,
  needsMembership: true,
  response: registerSchema('Receipt', receiptSchema),
});
documentRoute({
  method: 'get',
  path: '/receipts/{id}/pdf',
  summary: 'Download the PDF through a signed link',
  params: idParams,
  query: signatureQuerySchema,
  isPublic: true,
  responseType: 'application/pdf',
  response: z.string(),
});
