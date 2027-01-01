import { Router } from 'express';
import { documentRoute, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody } from '../../middlewares/validate';
import * as controller from './paymentAccounts.controller';
import {
  paymentAccountSchema,
  saveAccountSchema,
  updateAccountSchema,
} from './paymentAccounts.validation';

export const paymentAccountsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

paymentAccountsRouter.get('/payment-account', admin, controller.getAccount);
paymentAccountsRouter.put(
  '/payment-account',
  admin,
  validateBody(saveAccountSchema),
  controller.putAccount,
);
paymentAccountsRouter.patch(
  '/payment-account',
  admin,
  validateBody(updateAccountSchema),
  controller.patchAccount,
);

const PaymentAccount = registerSchema('PaymentAccount', paymentAccountSchema);
const base = { needsMembership: true, path: '/payment-account' } as const;
documentRoute({
  ...base,
  method: 'get',
  summary: 'Get how the society receives online payments. Secrets are never returned',
  response: PaymentAccount,
});
documentRoute({
  ...base,
  method: 'put',
  summary: 'Check and save the keys of the society’s own Razorpay account',
  body: saveAccountSchema,
  response: PaymentAccount,
});
documentRoute({
  ...base,
  method: 'patch',
  summary: 'Turn online payment on or off',
  body: updateAccountSchema,
  response: PaymentAccount,
});
