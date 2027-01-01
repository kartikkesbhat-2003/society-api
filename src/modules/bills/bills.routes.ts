import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorMetaSchema } from '../../utils/validation';
import * as controller from './bills.controller';
import { billDetailSchema, billQuerySchema, billSchema, voidSchema } from './bills.validation';

export const billsRouter = Router();
const anyone = requireRole('RESIDENT', 'SOCIETY_ADMIN');

billsRouter.get('/bills', anyone, controller.getBills);
billsRouter.get('/bills/:id', validateIdParam, anyone, controller.getBill);
billsRouter.post(
  '/bills/:id/void',
  validateIdParam,
  requireRole('SOCIETY_ADMIN'),
  validateBody(voidSchema),
  controller.postVoid,
);

const Bill = registerSchema('Bill', billSchema);
const BillDetail = registerSchema('BillDetail', billDetailSchema);
const base = { needsMembership: true } as const;
documentRoute({
  ...base,
  method: 'get',
  path: '/bills',
  summary: 'List bills, newest first. Residents see only their flat',
  query: billQuerySchema,
  meta: cursorMetaSchema,
  response: z.array(Bill),
});
documentRoute({
  ...base,
  method: 'get',
  path: '/bills/{id}',
  summary: 'Get a bill with its charges and payments',
  params: idParams,
  response: BillDetail,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/bills/{id}/void',
  summary: 'Cancel a bill that has no payments',
  params: idParams,
  body: voidSchema,
  response: BillDetail,
});
