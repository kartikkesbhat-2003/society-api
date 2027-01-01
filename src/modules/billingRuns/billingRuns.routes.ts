import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorMetaSchema, cursorQuerySchema } from '../../utils/validation';
import { voidSchema } from '../bills/bills.validation';
import * as controller from './billingRuns.controller';
import {
  billingRunSchema,
  createRunSchema,
  previewRunSchema,
  runPreviewSchema,
} from './billingRuns.validation';

export const billingRunsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

billingRunsRouter.post(
  '/billing-runs/preview',
  admin,
  validateBody(previewRunSchema),
  controller.postPreview,
);
billingRunsRouter.get('/billing-runs', admin, controller.getRuns);
billingRunsRouter.post('/billing-runs', admin, validateBody(createRunSchema), controller.postRun);
billingRunsRouter.post(
  '/billing-runs/:id/void',
  validateIdParam,
  admin,
  validateBody(voidSchema),
  controller.postVoid,
);

const BillingRun = registerSchema('BillingRun', billingRunSchema);
const base = { needsMembership: true } as const;
documentRoute({
  ...base,
  method: 'post',
  path: '/billing-runs/preview',
  summary: 'Work out the bills of a month without issuing them',
  body: previewRunSchema,
  response: registerSchema('BillingRunPreview', runPreviewSchema),
});
documentRoute({
  ...base,
  method: 'get',
  path: '/billing-runs',
  summary: 'List the months that have been billed, newest first',
  query: cursorQuerySchema,
  meta: cursorMetaSchema,
  response: z.array(BillingRun),
});
documentRoute({
  ...base,
  method: 'post',
  path: '/billing-runs',
  summary: 'Issue one bill to every flat and notify its residents',
  body: createRunSchema,
  status: 201,
  response: BillingRun,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/billing-runs/{id}/void',
  summary: 'Cancel all bills of a month, if none has been paid',
  params: idParams,
  body: voidSchema,
  response: BillingRun,
});
