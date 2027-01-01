import { Router } from 'express';
import { z } from 'zod';
import { documentRoute, idParams, registerSchema } from '../../config/openapi';
import { requireRole } from '../../middlewares/membership';
import { validateBody, validateIdParam } from '../../middlewares/validate';
import * as controller from './gates.controller';
import { createGateSchema, gateSchema, updateGateSchema } from './gates.validation';

export const gatesRouter = Router();
const admin = requireRole('SOCIETY_ADMIN');

gatesRouter.get('/gates', requireRole('SOCIETY_ADMIN', 'GUARD'), controller.getGates);
gatesRouter.post('/gates', admin, validateBody(createGateSchema), controller.postGate);
gatesRouter.patch(
  '/gates/:id',
  validateIdParam,
  admin,
  validateBody(updateGateSchema),
  controller.patchGate,
);
gatesRouter.delete('/gates/:id', validateIdParam, admin, controller.deleteGate);

const Gate = registerSchema('Gate', gateSchema);
documentRoute({
  method: 'get',
  path: '/gates',
  summary: 'List gates. Guards see only active ones',
  needsMembership: true,
  response: z.array(Gate),
});
documentRoute({
  method: 'post',
  path: '/gates',
  summary: 'Create a gate',
  body: createGateSchema,
  status: 201,
  needsMembership: true,
  response: Gate,
});
documentRoute({
  method: 'patch',
  path: '/gates/{id}',
  summary: 'Rename, open or close a gate',
  body: updateGateSchema,
  needsMembership: true,
  params: idParams,
  response: Gate,
});
documentRoute({
  method: 'delete',
  path: '/gates/{id}',
  summary: 'Delete a gate',
  needsMembership: true,
  params: idParams,
  response: z.null(),
});
