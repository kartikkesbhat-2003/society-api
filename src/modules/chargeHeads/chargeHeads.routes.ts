import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import * as controller from './chargeHeads.controller';
import {
  chargeHeadSchema,
  createChargeHeadSchema,
  updateChargeHeadSchema,
} from './chargeHeads.validation';

export const chargeHeadsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

chargeHeadsRouter.get('/charge-heads', admin, controller.getChargeHeads);
chargeHeadsRouter.post(
  '/charge-heads',
  admin,
  validateBody(createChargeHeadSchema),
  controller.postChargeHead,
);
chargeHeadsRouter.patch(
  '/charge-heads/:id',
  validateIdParam,
  admin,
  validateBody(updateChargeHeadSchema),
  controller.patchChargeHead,
);

const ChargeHead = registerSchema('ChargeHead', chargeHeadSchema);
const base = { needsMembership: true } as const;
documentRoute({
  ...base,
  method: 'get',
  path: '/charge-heads',
  summary: 'List the charges that bills are made of',
  response: z.array(ChargeHead),
});
documentRoute({
  ...base,
  method: 'post',
  path: '/charge-heads',
  summary: 'Add a charge',
  body: createChargeHeadSchema,
  status: 201,
  response: ChargeHead,
});
documentRoute({
  ...base,
  method: 'patch',
  path: '/charge-heads/{id}',
  summary: 'Edit or disable a charge. Issued bills do not change',
  params: idParams,
  body: updateChargeHeadSchema,
  response: ChargeHead,
});
