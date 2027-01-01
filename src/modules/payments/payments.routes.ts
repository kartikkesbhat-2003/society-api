import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { cursorMetaSchema } from '../../utils/validation';
import * as controller from './payments.controller';
import {
  offlinePaymentSchema,
  paymentQuerySchema,
  paymentSchema,
  resolvePaymentSchema,
  reversePaymentSchema,
} from './payments.validation';

export const paymentsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');
const anyone = requireRole('RESIDENT', 'SOCIETY_ADMIN');

paymentsRouter.get('/payments', anyone, controller.getPayments);
paymentsRouter.get('/payments/:id', validateIdParam, anyone, controller.getPayment);
paymentsRouter.post(
  '/bills/:id/payments',
  validateIdParam,
  requireRole('RESIDENT'),
  controller.postPayment,
);
paymentsRouter.post('/payments/:id/refresh', validateIdParam, anyone, controller.postRefresh);
paymentsRouter.post(
  '/bills/:id/offline-payments',
  validateIdParam,
  admin,
  validateBody(offlinePaymentSchema),
  controller.postOfflinePayment,
);
paymentsRouter.post(
  '/payments/:id/reverse',
  validateIdParam,
  admin,
  validateBody(reversePaymentSchema),
  controller.postReverse,
);
paymentsRouter.post(
  '/payments/:id/resolve',
  validateIdParam,
  admin,
  validateBody(resolvePaymentSchema),
  controller.postResolve,
);

const Payment = registerSchema('Payment', paymentSchema);
const base = { needsMembership: true } as const;
documentRoute({
  ...base,
  method: 'get',
  path: '/payments',
  summary: 'List payments, newest first. Residents see only their flat',
  query: paymentQuerySchema,
  meta: cursorMetaSchema,
  response: z.array(Payment),
});
documentRoute({
  ...base,
  method: 'get',
  path: '/payments/{id}',
  summary: 'Get a payment',
  params: idParams,
  response: Payment,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/bills/{id}/payments',
  summary: 'Start paying the balance of a bill online, or continue an open payment',
  params: idParams,
  status: 201,
  response: Payment,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/payments/{id}/refresh',
  summary: 'Ask the payment company for the result of an online payment',
  params: idParams,
  response: Payment,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/bills/{id}/offline-payments',
  summary: 'Record a payment by cash, cheque, bank transfer or UPI',
  params: idParams,
  body: offlinePaymentSchema,
  needsIdempotencyKey: true,
  status: 201,
  response: Payment,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/payments/{id}/reverse',
  summary: 'Take a received payment off its bill and cancel the receipt',
  params: idParams,
  body: reversePaymentSchema,
  response: Payment,
});
documentRoute({
  ...base,
  method: 'post',
  path: '/payments/{id}/resolve',
  summary: 'Decide about a payment that needs review',
  params: idParams,
  body: resolvePaymentSchema,
  response: Payment,
});
