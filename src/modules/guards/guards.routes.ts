import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import { pageMetaSchema, pageQuerySchema } from '../../utils/validation';
import { gateSchema } from '../gates/gates.validation';
import { memberSchema } from '../memberships/memberships.validation';
import * as controller from './guards.controller';
import { addPersonSchema, chooseGateSchema } from './guards.validation';

export const guardsRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');
const guard = requireRole('GUARD');

guardsRouter.get('/guards', admin, controller.getGuards);
guardsRouter.post('/guards', admin, validateBody(addPersonSchema), controller.postGuard);
guardsRouter.delete('/guards/:id', validateIdParam, admin, controller.deleteGuard);
guardsRouter.get('/guards/me/gate', guard, controller.getMyGate);
guardsRouter.put('/guards/me/gate', guard, validateBody(chooseGateSchema), controller.putMyGate);

documentRoute({
  method: 'get',
  path: '/guards',
  summary: 'List guards',
  query: pageQuerySchema,
  meta: pageMetaSchema,
  needsMembership: true,
  response: z.array(memberSchema),
});
documentRoute({
  method: 'post',
  path: '/guards',
  summary: 'Add a guard',
  body: addPersonSchema,
  status: 201,
  needsMembership: true,
  response: idParams,
});
documentRoute({
  method: 'delete',
  path: '/guards/{id}',
  summary: 'Remove a guard',
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
documentRoute({
  method: 'get',
  path: '/guards/me/gate',
  summary: 'Get the gate I am working at',
  needsMembership: true,
  response: gateSchema.nullable(),
});
documentRoute({
  method: 'put',
  path: '/guards/me/gate',
  summary: 'Choose the gate I am working at',
  body: chooseGateSchema,
  needsMembership: true,
  response: gateSchema,
});
